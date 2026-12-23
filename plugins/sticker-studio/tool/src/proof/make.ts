import fs from "node:fs";
import path from "node:path";
import type { Config } from "../core/config.js";
import { orderDir, readOrder } from "../order/store.js";
import { loadTemplate } from "../template/store.js";
import { canvasMm } from "../template/spec.js";
import { dataUri, writePng } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";
import type { FontLibrary } from "../text/fonts.js";
import type { CreateResult } from "../render/order.js";
import { escapeXml } from "../template/svg.js";

function watermark(w: number, h: number, text: string): string {
  const size = Math.max(w, h) / 14;
  const rows: string[] = [];
  for (let y = -h; y < 2 * h; y += size * 3) {
    for (let x = -w; x < 2 * w; x += size * text.length * 0.9) {
      rows.push(`<text x="${x}" y="${y}" font-family="Poppins" font-weight="bold" font-size="${size}" fill="#000" fill-opacity="0.13">${escapeXml(text)}</text>`);
    }
  }
  return `<g transform="rotate(-30 ${w / 2} ${h / 2})">${rows.join("")}</g>`;
}

async function proofImage(src: string, viewMm: [number, number, number, number], canvas: [number, number], out: string, fonts: FontLibrary, text: string, maxPx: number) {
  const [vx, vy, vw, vh] = viewMm;
  const uri = dataUri(fs.readFileSync(src));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${vw}mm" height="${vh}mm" viewBox="${vx} ${vy} ${vw} ${vh}"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#ffffff"/><image x="0" y="0" width="${canvas[0]}" height="${canvas[1]}" preserveAspectRatio="none" xlink:href="${uri}"/><g transform="translate(${vx} ${vy})">${watermark(vw, vh, text)}</g></svg>`;
  const width = vw >= vh ? maxPx : Math.round((maxPx * vw) / vh);
  writePng(out, await renderSvg(svg, { width, fontBuffers: fonts.buffers() }));
}

/** Small watermarked images, trimmed to what the customer will get, safe to send. */
export async function makeProofs(cfg: Config, orderId: string, fonts: FontLibrary, opts: { text?: string; max_px?: number } = {}): Promise<{ files: string[] }> {
  const order = readOrder(cfg, orderId);
  const odir = orderDir(cfg, order.id);
  const rr = JSON.parse(fs.readFileSync(path.join(odir, "render-report.json"), "utf8")) as CreateResult;
  const outDir = path.join(odir, "proof");
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const text = opts.text ?? "PROOF";
  const maxPx = opts.max_px ?? 1200;
  const files: string[] = [];
  for (const piece of rr.pieces) {
    const item = order.items[piece.item - 1];
    const t = loadTemplate(cfg, item.product, item.template!, item.template_version);
    const base = path.basename(piece.file, ".png");
    if (piece.cut === "contour") {
      const out = path.join(outDir, `${base}-proof.png`);
      await proofImage(piece.file, [0, 0, piece.size_mm[0], piece.size_mm[1]], piece.size_mm, out, fonts, text, maxPx);
      files.push(out);
      continue;
    }
    const canvas = canvasMm(t.spec);
    const b = t.spec.bleed_mm;
    const [tw, th] = t.spec.trim_mm;
    const out = path.join(outDir, `${base}-proof.png`);
    await proofImage(piece.file, [b, b, tw, th], canvas, out, fonts, text, maxPx);
    files.push(out);
    // folded card: the front panel on its own, as the customer first sees it
    if (t.spec.fold && piece.side === t.spec.sides[0].id) {
      const f = t.spec.fold;
      const view: [number, number, number, number] = f.axis === "x" ? [b + f.at_mm, b, tw - f.at_mm, th] : [b, b + f.at_mm, tw, th - f.at_mm];
      const front = path.join(outDir, `${base}-front-panel-proof.png`);
      await proofImage(piece.file, view, canvas, front, fonts, text, maxPx);
      files.push(front);
    }
  }
  return { files };
}
