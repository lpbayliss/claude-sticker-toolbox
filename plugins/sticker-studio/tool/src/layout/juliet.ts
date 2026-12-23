import fs from "node:fs";
import path from "node:path";
import type { Config, Paper } from "../core/config.js";
import { dataUri, mmToPx, sniffSize, pxToMm, writePng } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";
import { setPixelSize } from "../template/svg.js";

export interface Piece {
  file: string;
  label: string;
  /** Defaults to the PNG's own size at the studio dpi. */
  width_mm?: number;
  height_mm?: number;
}

export interface Placement {
  label: string;
  file: string;
  x_mm: number;
  y_mm: number;
  width_mm: number;
  height_mm: number;
}

export interface Rect { x: number; y: number; width: number; height: number }

export interface SheetPlan {
  page_mm: [number, number];
  area: Rect;
  keepouts: Rect[];
  sheets: Placement[][];
  unplaced: string[];
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Where stickers may go: inside the print-and-cut area, away from the reg-mark corners. */
export function julietArea(cfg: Config, paper: Paper, pageMm: [number, number]): { area: Rect; keepouts: Rect[] } {
  let area: Rect;
  if (paper.print_and_cut_mm) area = { ...paper.print_and_cut_mm };
  else {
    const m = paper.margins_mm;
    const e = cfg.juliet.edge_margin_mm;
    area = { x: m.left + e, y: m.top + e, width: pageMm[0] - m.left - m.right - 2 * e, height: pageMm[1] - m.top - m.bottom - 2 * e };
  }
  const k = cfg.juliet.corner_keepout_mm;
  const keepouts = [
    { x: area.x, y: area.y, width: k, height: k },
    { x: area.x + area.width - k, y: area.y, width: k, height: k },
    { x: area.x, y: area.y + area.height - k, width: k, height: k },
    { x: area.x + area.width - k, y: area.y + area.height - k, width: k, height: k },
  ];
  return { area, keepouts };
}

/**
 * Bottom-left packing: each sticker goes at the highest, then leftmost, spot where it fits without
 * touching another sticker (plus the gap) or a reg-mark corner. Earlier sheets are filled first.
 */
export function packSheets(pieces: (Piece & { width_mm: number; height_mm: number })[], area: Rect, keepouts: Rect[], gap: number, pageMm: [number, number]): SheetPlan {
  type P = Piece & { width_mm: number; height_mm: number };
  const orders: ((a: P, b: P) => number)[] = [
    (a, b) => b.height_mm * b.width_mm - a.height_mm * a.width_mm || b.height_mm - a.height_mm,
    (a, b) => b.height_mm - a.height_mm || b.width_mm - a.width_mm,
    (a, b) => b.width_mm - a.width_mm || b.height_mm - a.height_mm,
  ];
  let best: SheetPlan | null = null;
  for (const order of orders) {
    const plan = packOnce([...pieces].sort(order), area, keepouts, gap, pageMm);
    const score = (pl: SheetPlan) => pl.unplaced.length * 1000 + pl.sheets.length * 100 - (pl.sheets.at(-1)?.length ?? 0) / 100;
    if (!best || score(plan) < score(best)) best = plan;
  }
  return best!;
}

function packOnce(sorted: (Piece & { width_mm: number; height_mm: number })[], area: Rect, keepouts: Rect[], gap: number, pageMm: [number, number]): SheetPlan {
  const sheets: Placement[][] = [];
  const unplaced: string[] = [];
  const inArea = (r: Rect) => r.x >= area.x - 1e-6 && r.y >= area.y - 1e-6 && r.x + r.width <= area.x + area.width + 1e-6 && r.y + r.height <= area.y + area.height + 1e-6;
  const grow = (r: Rect, g: number): Rect => ({ x: r.x - g, y: r.y - g, width: r.width + 2 * g, height: r.height + 2 * g });

  const tryPlace = (sheet: Placement[], w: number, h: number): Rect | null => {
    const placed = sheet.map((p) => ({ x: p.x_mm, y: p.y_mm, width: p.width_mm, height: p.height_mm }));
    const obstacles = [...placed, ...keepouts];
    const xs = new Set([area.x, ...obstacles.map((o) => o.x + o.width + gap), ...keepouts.map((k) => k.x + k.width + gap)]);
    const ys = new Set([area.y, ...obstacles.map((o) => o.y + o.height + gap)]);
    const cands: Rect[] = [];
    for (const y of ys) for (const x of xs) cands.push({ x, y, width: w, height: h });
    cands.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const r of cands) {
      if (!inArea(r)) continue;
      if (placed.some((p) => overlaps(grow(r, gap - 1e-6), p))) continue;
      if (keepouts.some((k) => overlaps(r, k))) continue;
      return r;
    }
    return null;
  };

  for (const p of sorted) {
    if (p.width_mm > area.width || p.height_mm > area.height) { unplaced.push(`${p.label} (${p.width_mm.toFixed(0)} x ${p.height_mm.toFixed(0)} mm is bigger than the cut area)`); continue; }
    let done = false;
    for (const sheet of [...sheets, []]) {
      const r = tryPlace(sheet, p.width_mm, p.height_mm);
      if (!r) continue;
      sheet.push({ label: p.label, file: p.file, x_mm: r.x, y_mm: r.y, width_mm: p.width_mm, height_mm: p.height_mm });
      if (!sheets.includes(sheet)) sheets.push(sheet);
      done = true;
      break;
    }
    if (!done) unplaced.push(`${p.label} (doesn't fit around the reg-mark corners)`);
  }
  return { page_mm: pageMm, area, keepouts, sheets, unplaced };
}

/** Write one transparent, full-page PNG per sheet for Leonardo, plus a small preview with the cut area drawn on. */
export async function writeJulietSheets(plan: SheetPlan, dpi: number, outDir: string, baseName: string): Promise<{ sheets: string[]; previews: string[]; manifest: string }> {
  fs.mkdirSync(outDir, { recursive: true });
  const [pw, ph] = plan.page_mm;
  const sheets: string[] = [];
  const previews: string[] = [];
  const cache = new Map<string, string>();
  const uri = (f: string) => {
    if (!cache.has(f)) cache.set(f, dataUri(fs.readFileSync(f)));
    return cache.get(f)!;
  };
  for (const [i, sheet] of plan.sheets.entries()) {
    const images = sheet.map((p) => `<image x="${p.x_mm}" y="${p.y_mm}" width="${p.width_mm}" height="${p.height_mm}" preserveAspectRatio="none" xlink:href="${uri(p.file)}"/>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pw}mm" height="${ph}mm" viewBox="0 0 ${pw} ${ph}">${images}</svg>`;
    const name = `${baseName}-sheet-${i + 1}.png`;
    const file = path.join(outDir, name);
    writePng(file, await renderSvg(setPixelSize(svg, mmToPx(pw, dpi), mmToPx(ph, dpi)), { width: mmToPx(pw, dpi) }), dpi);
    sheets.push(file);

    const a = plan.area;
    const guide = `<rect width="${pw}" height="${ph}" fill="#e4e4ea"/><rect x="${a.x}" y="${a.y}" width="${a.width}" height="${a.height}" fill="none" stroke="#3e63dd" stroke-width="0.4" stroke-dasharray="2 2"/>${plan.keepouts.map((k) => `<rect x="${k.x}" y="${k.y}" width="${k.width}" height="${k.height}" fill="#e5484d" fill-opacity="0.15"/>`).join("")}`;
    const prevSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pw}mm" height="${ph}mm" viewBox="0 0 ${pw} ${ph}">${guide}${images}</svg>`;
    const prev = path.join(outDir, "previews", `${baseName}-sheet-${i + 1}-preview.png`);
    writePng(prev, await renderSvg(prevSvg, { width: 900 }));
    previews.push(prev);
  }
  const manifest = path.join(outDir, `${baseName}-sheets.json`);
  fs.writeFileSync(
    manifest,
    JSON.stringify({ page_mm: plan.page_mm, cut_area_mm: plan.area, sheets: plan.sheets.map((s, i) => ({ file: path.basename(sheets[i]), stickers: s.map((p) => ({ label: p.label, x_mm: +p.x_mm.toFixed(2), y_mm: +p.y_mm.toFixed(2), width_mm: +p.width_mm.toFixed(2), height_mm: +p.height_mm.toFixed(2) })) })), unplaced: plan.unplaced }, null, 2) + "\n",
  );
  return { sheets, previews, manifest };
}

export function pieceSize(file: string, dpi: number): { width_mm: number; height_mm: number } {
  const { width, height } = sniffSize(fs.readFileSync(file));
  return { width_mm: pxToMm(width, dpi), height_mm: pxToMm(height, dpi) };
}

/** A page with mm rulers and corner boxes, to print once and measure what Leonardo allows. */
export async function calibrationSheet(pageMm: [number, number], dpi: number, out: string, fontBuffers: Uint8Array[]): Promise<string> {
  const [pw, ph] = pageMm;
  const ticks: string[] = [];
  for (let x = 0; x <= pw; x += 5) {
    const l = x % 10 === 0 ? 6 : 3;
    ticks.push(`<line x1="${x}" y1="0" x2="${x}" y2="${l}" stroke="#000" stroke-width="0.2"/><line x1="${x}" y1="${ph}" x2="${x}" y2="${ph - l}" stroke="#000" stroke-width="0.2"/>`);
    if (x % 20 === 0 && x > 0 && x < pw) ticks.push(`<text x="${x}" y="10" font-size="2.6" text-anchor="middle" font-family="Poppins">${x}</text>`);
  }
  for (let y = 0; y <= ph; y += 5) {
    const l = y % 10 === 0 ? 6 : 3;
    ticks.push(`<line x1="0" y1="${y}" x2="${l}" y2="${y}" stroke="#000" stroke-width="0.2"/><line x1="${pw}" y1="${y}" x2="${pw - l}" y2="${y}" stroke="#000" stroke-width="0.2"/>`);
    if (y % 20 === 0 && y > 0 && y < ph) ticks.push(`<text x="9" y="${y + 1}" font-size="2.6" font-family="Poppins">${y}</text>`);
  }
  for (let inset = 5; inset <= 25; inset += 5) {
    ticks.push(`<rect x="${inset}" y="${inset}" width="${pw - 2 * inset}" height="${ph - 2 * inset}" fill="none" stroke="#3e63dd" stroke-width="0.2" stroke-dasharray="1 1"/>`);
    ticks.push(`<text x="${pw / 2}" y="${inset + 3}" font-size="2.4" text-anchor="middle" font-family="Poppins" fill="#3e63dd">${inset} mm</text>`);
  }
  ticks.push(`<text x="${pw / 2}" y="${ph / 2}" font-size="5" text-anchor="middle" font-family="Poppins">Calibration sheet ${pw} x ${ph} mm</text>`);
  ticks.push(`<text x="${pw / 2}" y="${ph / 2 + 8}" font-size="3.2" text-anchor="middle" font-family="Poppins">Open in Leonardo, note the largest blue box it accepts for print and cut</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}mm" height="${ph}mm" viewBox="0 0 ${pw} ${ph}"><rect width="${pw}" height="${ph}" fill="#fff"/>${ticks.join("")}</svg>`;
  writePng(out, await renderSvg(setPixelSize(svg, mmToPx(pw, dpi), mmToPx(ph, dpi)), { width: mmToPx(pw, dpi), fontBuffers }), dpi);
  return out;
}
