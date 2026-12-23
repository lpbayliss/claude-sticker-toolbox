import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFImage } from "pdf-lib";
import type { Config, Paper } from "../core/config.js";
import { encodePng, readPngRaw, dataUri, writePng, type RGBA } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";

export interface GuillotineJob {
  label: string;
  trim_mm: [number, number];
  bleed_mm: number;
  /** PNG of the front with bleed (canvas = trim + 2 x bleed). */
  front: string;
  /** PNG of the back with bleed, for two-sided pieces. */
  back?: string;
  duplex?: "long-edge" | "short-edge";
  quantity: number;
}

export interface Grid {
  rotated: boolean;
  cols: number;
  rows: number;
  /** Piece size on the page (after rotation), mm. */
  piece_mm: [number, number];
  gutter_mm: number;
  /** Top-left of the first piece's trim box, mm from the page's top-left. */
  origin_mm: [number, number];
  per_page: number;
  pages: number;
  mark_start_mm: number;
}

export function planGrid(cfg: Config, paper: Paper, pageMm: [number, number], job: GuillotineJob): Grid {
  const m = paper.margins_mm;
  const g = cfg.guillotine;
  const gutter = g.gutter === "shared" ? 0 : 2 * job.bleed_mm;
  const markStart = Math.max(g.crop_mark_offset_mm, job.bleed_mm + 0.5);
  const markSpace = markStart + g.crop_mark_length_mm;
  const availW = pageMm[0] - m.left - m.right - 2 * markSpace;
  const availH = pageMm[1] - m.top - m.bottom - 2 * markSpace;
  let best: Omit<Grid, "pages" | "origin_mm" | "mark_start_mm"> | null = null;
  for (const rotated of [false, true]) {
    const [pw, ph] = rotated ? [job.trim_mm[1], job.trim_mm[0]] : job.trim_mm;
    const cols = Math.floor((availW + gutter + 1e-6) / (pw + gutter));
    const rows = Math.floor((availH + gutter + 1e-6) / (ph + gutter));
    const per = Math.max(0, cols) * Math.max(0, rows);
    if (per > 0 && (!best || per > best.per_page)) best = { rotated, cols, rows, piece_mm: [pw, ph], gutter_mm: gutter, per_page: per };
  }
  if (!best) throw new Error(`${job.label}: a ${job.trim_mm.join(" x ")} mm piece with crop marks doesn't fit on ${paper.page} (${pageMm.join(" x ")} mm) with these margins`);
  const gridW = best.cols * best.piece_mm[0] + (best.cols - 1) * best.gutter_mm;
  const gridH = best.rows * best.piece_mm[1] + (best.rows - 1) * best.gutter_mm;
  const ox = m.left + markSpace + (availW - gridW) / 2;
  const oy = m.top + markSpace + (availH - gridH) / 2;
  return { ...best, origin_mm: [ox, oy], pages: Math.ceil(job.quantity / best.per_page), mark_start_mm: markStart };
}

function rotate(img: RGBA, deg: 0 | 90 | 180 | 270): RGBA {
  if (deg === 0) return img;
  const { width: w, height: h, data } = img;
  const ow = deg === 180 ? w : h;
  const oh = deg === 180 ? h : w;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx: number, ny: number;
      if (deg === 90) { nx = h - 1 - y; ny = x; }
      else if (deg === 180) { nx = w - 1 - x; ny = h - 1 - y; }
      else { nx = y; ny = w - 1 - x; }
      const s = (y * w + x) * 4, d = (ny * ow + nx) * 4;
      out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
    }
  }
  return { width: ow, height: oh, data: out };
}

interface Cell { col: number; row: number; x: number; y: number }

function cells(grid: Grid): Cell[] {
  const out: Cell[] = [];
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      out.push({ col, row, x: grid.origin_mm[0] + col * (grid.piece_mm[0] + grid.gutter_mm), y: grid.origin_mm[1] + row * (grid.piece_mm[1] + grid.gutter_mm) });
    }
  }
  return out;
}

/** Where a front cell's back lands after the sheet is turned over. */
function backCell(grid: Grid, c: Cell, duplex: "long-edge" | "short-edge", pageMm: [number, number]): Cell {
  const portrait = pageMm[1] >= pageMm[0];
  // long-edge on a portrait page (and short-edge on landscape) flips left-right; otherwise top-bottom
  const flipX = (duplex === "long-edge") === portrait;
  const col = flipX ? grid.cols - 1 - c.col : c.col;
  const row = flipX ? c.row : grid.rows - 1 - c.row;
  return { col, row, x: grid.origin_mm[0] + col * (grid.piece_mm[0] + grid.gutter_mm), y: grid.origin_mm[1] + row * (grid.piece_mm[1] + grid.gutter_mm) };
}

function backRotation(front: 0 | 90, duplex: "long-edge" | "short-edge", pageMm: [number, number]): 0 | 90 | 180 | 270 {
  const portrait = pageMm[1] >= pageMm[0];
  const flipX = (duplex === "long-edge") === portrait;
  if (flipX) return front === 0 ? 0 : 270;
  return front === 0 ? 180 : 90;
}

function cropMarks(grid: Grid, markLen: number): [number, number, number, number][] {
  const lines: [number, number, number, number][] = [];
  const [ox, oy] = grid.origin_mm;
  const [pw, ph] = grid.piece_mm;
  const gw = grid.cols * pw + (grid.cols - 1) * grid.gutter_mm;
  const gh = grid.rows * ph + (grid.rows - 1) * grid.gutter_mm;
  const xs = new Set<number>(), ys = new Set<number>();
  for (let c = 0; c < grid.cols; c++) { const x = ox + c * (pw + grid.gutter_mm); xs.add(+x.toFixed(4)); xs.add(+(x + pw).toFixed(4)); }
  for (let r = 0; r < grid.rows; r++) { const y = oy + r * (ph + grid.gutter_mm); ys.add(+y.toFixed(4)); ys.add(+(y + ph).toFixed(4)); }
  const s = grid.mark_start_mm;
  for (const x of xs) { lines.push([x, oy - s, x, oy - s - markLen]); lines.push([x, oy + gh + s, x, oy + gh + s + markLen]); }
  for (const y of ys) { lines.push([ox - s, y, ox - s - markLen, y]); lines.push([ox + gw + s, y, ox + gw + s + markLen, y]); }
  return lines;
}

const PT = 72 / 25.4;

export interface ImposeResult {
  pdf: string;
  previews: string[];
  grid: Grid;
  sheets_to_print: number;
  two_sided: boolean;
}

/** Lay identical pieces out in a grid with bleed and crop marks, and write a print-ready PDF. */
export async function imposeGuillotine(cfg: Config, paper: Paper, pageMm: [number, number], job: GuillotineJob, outDir: string, baseName: string): Promise<ImposeResult> {
  const grid = planGrid(cfg, paper, pageMm, job);
  const doc = await PDFDocument.create();
  doc.setTitle(`${baseName} (${job.label})`);
  doc.setCreator("sticker-studio");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const shared = grid.gutter_mm === 0 && job.bleed_mm > 0;
  const frontRot: 0 | 90 = grid.rotated ? 90 : 0;
  const duplex = job.duplex ?? "long-edge";

  const prep = (file: string, deg: 0 | 90 | 180 | 270) => rotate(readPngRaw(file), deg);
  const frontImg = prep(job.front, frontRot);
  const backImg = job.back ? prep(job.back, backRotation(frontRot, duplex, pageMm)) : null;
  const embedded = new Map<RGBA, PDFImage>();
  const embed = async (img: RGBA) => {
    if (!embedded.has(img)) embedded.set(img, await doc.embedPng(encodePng(img)));
    return embedded.get(img)!;
  };

  const previews: string[] = [];
  const cellList = cells(grid);
  const marks = cropMarks(grid, cfg.guillotine.crop_mark_length_mm);
  const [pw, ph] = grid.piece_mm;
  const b = job.bleed_mm;
  const ptY = (yMm: number) => (pageMm[1] - yMm) * PT;
  fs.mkdirSync(path.join(outDir, "previews"), { recursive: true });

  for (let p = 0; p < grid.pages; p++) {
    const count = Math.min(grid.per_page, job.quantity - p * grid.per_page);
    const used = cellList.slice(0, count);
    for (const side of backImg ? (["front", "back"] as const) : (["front"] as const)) {
      const page = doc.addPage([pageMm[0] * PT, pageMm[1] * PT]);
      const img = side === "front" ? frontImg : backImg!;
      const pdfImg = await embed(img);
      const placed = side === "front" ? used : used.map((c) => backCell(grid, c, duplex, pageMm));
      const svgParts: string[] = [];
      const uri = dataUri(encodePng(img));
      for (const c of placed) {
        const left = c.col === 0, right = c.col === grid.cols - 1, top = c.row === 0, bottom = c.row === grid.rows - 1;
        const clipBox = shared
          ? { x: c.x - (left ? b : 0), y: c.y - (top ? b : 0), w: pw + (left ? b : 0) + (right ? b : 0), h: ph + (top ? b : 0) + (bottom ? b : 0) }
          : { x: c.x - b, y: c.y - b, w: pw + 2 * b, h: ph + 2 * b };
        page.pushOperators(pushGraphicsState(), rectangle(clipBox.x * PT, ptY(clipBox.y + clipBox.h), clipBox.w * PT, clipBox.h * PT), clip(), endPath());
        page.drawImage(pdfImg, { x: (c.x - b) * PT, y: ptY(c.y + ph + b), width: (pw + 2 * b) * PT, height: (ph + 2 * b) * PT });
        page.pushOperators(popGraphicsState());
        svgParts.push(`<clipPath id="c${c.col}-${c.row}"><rect x="${clipBox.x}" y="${clipBox.y}" width="${clipBox.w}" height="${clipBox.h}"/></clipPath><image clip-path="url(#c${c.col}-${c.row})" x="${c.x - b}" y="${c.y - b}" width="${pw + 2 * b}" height="${ph + 2 * b}" preserveAspectRatio="none" xlink:href="${uri}"/>`);
      }
      if (side === "front") {
        for (const [x1, y1, x2, y2] of marks) {
          page.drawLine({ start: { x: x1 * PT, y: ptY(y1) }, end: { x: x2 * PT, y: ptY(y2) }, thickness: 0.25, color: rgb(0, 0, 0) });
          svgParts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="0.25"/>`);
        }
      }
      const note = `${baseName} - ${job.label} - sheet ${p + 1} of ${grid.pages} ${side}${backImg ? ` (print two-sided, flip on ${duplex.replace("-", " ")})` : ""}`;
      const noteY = pageMm[1] - paper.margins_mm.bottom - 1;
      if (paper.margins_mm.bottom >= 0 && grid.origin_mm[1] + grid.rows * ph + (grid.rows - 1) * grid.gutter_mm + grid.mark_start_mm + cfg.guillotine.crop_mark_length_mm < noteY - 3) {
        page.drawText(note, { x: (paper.margins_mm.left + 1) * PT, y: ptY(noteY), size: 6, font, color: rgb(0.4, 0.4, 0.4) });
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pageMm[0]}mm" height="${pageMm[1]}mm" viewBox="0 0 ${pageMm[0]} ${pageMm[1]}"><rect width="${pageMm[0]}" height="${pageMm[1]}" fill="#fff"/>${svgParts.join("")}</svg>`;
      const prev = path.join(outDir, "previews", `${baseName}-p${p + 1}-${side}.png`);
      writePng(prev, await renderSvg(svg, { width: 900 }));
      previews.push(prev);
    }
  }
  const pdfPath = path.join(outDir, `${baseName}.pdf`);
  fs.writeFileSync(pdfPath, await doc.save());
  return { pdf: pdfPath, previews, grid, sheets_to_print: grid.pages, two_sided: !!backImg };
}
