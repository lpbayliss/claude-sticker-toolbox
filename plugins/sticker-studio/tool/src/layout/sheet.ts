import fs from "node:fs";
import path from "node:path";
import type { Config, Page } from "../core/config.js";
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

/** Where pieces may go: the page inside its margins. */
export function sheetArea(page: Page, pageMm: [number, number]): { area: Rect; keepouts: Rect[] } {
  const m = page.margins_mm;
  return { area: { x: m.left, y: m.top, width: pageMm[0] - m.left - m.right, height: pageMm[1] - m.top - m.bottom }, keepouts: [] };
}

/**
 * Bottom-left packing: each piece goes at the highest, then leftmost, spot where it fits without
 * touching another piece (plus the gap) or a keep-out area. Earlier sheets are filled first.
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
    if (p.width_mm > area.width || p.height_mm > area.height) { unplaced.push(`${p.label} (${p.width_mm.toFixed(0)} x ${p.height_mm.toFixed(0)} mm is bigger than the page area)`); continue; }
    let done = false;
    for (const sheet of [...sheets, []]) {
      const r = tryPlace(sheet, p.width_mm, p.height_mm);
      if (!r) continue;
      sheet.push({ label: p.label, file: p.file, x_mm: r.x, y_mm: r.y, width_mm: p.width_mm, height_mm: p.height_mm });
      if (!sheets.includes(sheet)) sheets.push(sheet);
      done = true;
      break;
    }
    if (!done) unplaced.push(`${p.label} (doesn't fit on the page)`);
  }
  return { page_mm: pageMm, area, keepouts, sheets, unplaced };
}

/** Write one transparent, full-page PNG per sheet, plus a small preview with the usable area drawn on. */
export async function writeSheets(plan: SheetPlan, dpi: number, outDir: string, baseName: string): Promise<{ sheets: string[]; previews: string[]; manifest: string }> {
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
    JSON.stringify({ page_mm: plan.page_mm, area_mm: plan.area, sheets: plan.sheets.map((s, i) => ({ file: path.basename(sheets[i]), pieces: s.map((p) => ({ label: p.label, x_mm: +p.x_mm.toFixed(2), y_mm: +p.y_mm.toFixed(2), width_mm: +p.width_mm.toFixed(2), height_mm: +p.height_mm.toFixed(2) })) })), unplaced: plan.unplaced }, null, 2) + "\n",
  );
  return { sheets, previews, manifest };
}

export function pieceSize(file: string, dpi: number): { width_mm: number; height_mm: number } {
  const { width, height } = sniffSize(fs.readFileSync(file));
  return { width_mm: pxToMm(width, dpi), height_mm: pxToMm(height, dpi) };
}
