import fs from "node:fs";
import path from "node:path";
import type { Template } from "./store.js";
import { renderSide, sampleValues, type FillValues, type SlotReport } from "../render/compose.js";
import { dataUri, encodePng, writePng } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";
import type { FontLibrary } from "../text/fonts.js";

/**
 * Render every side with the placeholder pet and sample text (or given values), with trim, bleed,
 * safe and fold lines drawn on, side by side in one image.
 */
export async function templatePreview(t: Template, fonts: FontLibrary, out: string, opts: { dpi?: number; values?: FillValues; guides?: boolean } = {}): Promise<{ file: string; slots: SlotReport[] }> {
  const dpi = opts.dpi ?? 150;
  const values = opts.values ?? sampleValues(t);
  const renders = [];
  for (const side of t.spec.sides) renders.push({ side, r: await renderSide(t, side.id, values, fonts, dpi, { guides: opts.guides ?? true }) });
  const gap = 8;
  const label = 9;
  const totalW = renders.reduce((s, x) => s + x.r.size_mm[0], 0) + gap * (renders.length + 1);
  const maxH = Math.max(...renders.map((x) => x.r.size_mm[1])) + 2 * gap + label;
  let x = gap;
  const parts: string[] = [];
  for (const { side, r } of renders) {
    const [w, h] = r.size_mm;
    parts.push(`<rect x="${x}" y="${gap}" width="${w}" height="${h}" fill="url(#check)"/>`);
    parts.push(`<image x="${x}" y="${gap}" width="${w}" height="${h}" preserveAspectRatio="none" xlink:href="${dataUri(encodePng(r.image))}"/>`);
    parts.push(`<text x="${x + w / 2}" y="${gap + h + label - 2}" font-family="Poppins" font-size="5" text-anchor="middle" fill="#333">${side.label ?? side.id}</text>`);
    x += w + gap;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${totalW}mm" height="${maxH}mm" viewBox="0 0 ${totalW} ${maxH}"><defs><pattern id="check" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#fff"/><rect width="2" height="2" fill="#ececf0"/><rect x="2" y="2" width="2" height="2" fill="#ececf0"/></pattern></defs><rect width="${totalW}" height="${maxH}" fill="#f7f7f8"/>${parts.join("")}</svg>`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const px = Math.min(2400, Math.round((totalW / 25.4) * dpi));
  writePng(out, await renderSvg(svg, { width: px, fontBuffers: fonts.buffers() }));
  return { file: out, slots: renders.flatMap((x) => x.r.slots) };
}
