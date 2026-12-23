import fs from "node:fs";
import path from "node:path";
import type { Template } from "../template/store.js";
import { canvasMm, type TextSlotT, type SubjectSlotT, type ArtSlotT } from "../template/spec.js";
import { appendToRoot, ensureXlink, escapeXml, removeById, replaceElement, setPhysicalSize, setPixelSize, slotBox, type Box } from "../template/svg.js";
import { layoutText, type FontLibrary } from "../text/fonts.js";
import { addBorder, alphaBBox, crop, cutEdgesOf, dataUri, mmToPx, sniffSize, type RGBA } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";
import { pluginRoot, within } from "../core/paths.js";

export interface FillValues {
  /** PNG (or JPEG) bytes for each of the item's subjects, in order. */
  subjects: Uint8Array[];
  /** Text by field name. */
  text: Record<string, string | undefined>;
  /** Generated artwork (PNG/JPEG bytes) by art field name. */
  art?: Record<string, Uint8Array | undefined>;
}

export interface SlotReport {
  slot: string;
  side: string;
  type: "text" | "subject" | "art";
  /** text */
  size_pt?: number;
  lines?: string[];
  overflow?: boolean;
  empty?: boolean;
  font?: string;
  /** subject: pixels per inch the pet ends up printed at. */
  effective_dpi?: number;
  /** subject: edges where the pet's picture is cut off and that cut shows on the finished piece. */
  visible_cut_edges?: string[];
}

export interface SideRender {
  side: string;
  image: RGBA;
  /** Physical size of the image in mm (includes bleed, or the sticker border). */
  size_mm: [number, number];
  slots: SlotReport[];
}

export function placeholderPet(): Uint8Array {
  return fs.readFileSync(path.join(pluginRoot(), "assets", "placeholder-pet.png"));
}

function sampleArt(t: Template, slot: ArtSlotT): Uint8Array | undefined {
  if (!slot.sample) return undefined;
  return fs.readFileSync(within(t.dir, slot.sample));
}

/** Values that make a test render: placeholder pet in every subject slot, sample text in every text slot. */
export function sampleValues(t: Template, pet?: Uint8Array): FillValues {
  const img = pet ?? placeholderPet();
  const maxSubject = Math.max(0, ...Object.values(t.spec.slots).filter((s): s is SubjectSlotT => s.type === "subject").map((s) => s.subject));
  const text: Record<string, string> = {};
  const art: Record<string, Uint8Array> = {};
  for (const s of Object.values(t.spec.slots)) {
    if (s.type === "text") text[s.field] = s.sample ?? `[${s.field}]`;
    if (s.type === "art" && !s.sample) art[s.field] = fs.readFileSync(path.join(pluginRoot(), "assets", "placeholder-art.png"));
  }
  return { subjects: Array.from({ length: maxSubject + 1 }, () => img), text, art };
}

function inlineAssets(svg: string, dir: string): string {
  return svg.replace(/((?:xlink:)?href\s*=\s*)(["'])([^"'#][^"']*)\2/g, (all, attr: string, q: string, href: string) => {
    if (href.startsWith("data:") || /^[a-z]+:/i.test(href)) return all;
    const file = within(dir, href);
    return `${attr}${q}${dataUri(fs.readFileSync(file))}${q}`;
  });
}

/**
 * Where a cut-off edge of the picture (a photo cropped across the chest, say) lands on a straight-cut
 * piece. It only hides if it reaches the canvas edge (the outer bleed edge). Returns the cut edges that
 * would show. Cut-to-shape pieces are left alone: a flat-bottomed bust is a normal sticker shape.
 */
function visibleCutEdges(img: Uint8Array, placed: Box, canvas: { w: number; h: number }, upm: number, contour: boolean): string[] {
  const tol = 0.5 * upm; // half a millimetre
  const out: string[] = [];
  for (const e of cutEdgesOf(img)) {
    const mm = (v: number) => Math.round((v / upm) * 10) / 10;
    if (contour) continue;
    if (e === "bottom" && placed.y + placed.height < canvas.h - tol) out.push(`bottom, ${mm(canvas.h - placed.y - placed.height)} mm above the bottom edge of the canvas`);
    if (e === "top" && placed.y > tol) out.push(`top, ${mm(placed.y)} mm below the top edge of the canvas`);
    if (e === "left" && placed.x > tol) out.push(`left, ${mm(placed.x)} mm in from the left edge of the canvas`);
    if (e === "right" && placed.x + placed.width < canvas.w - tol) out.push(`right, ${mm(canvas.w - placed.x - placed.width)} mm in from the right edge of the canvas`);
  }
  return out;
}

function subjectMarkup(id: string, slot: Pick<SubjectSlotT, "fit" | "align">, box: Box, img: Uint8Array, upm: number): { markup: string; dpi: number; placed: Box } {
  const { width: iw, height: ih } = sniffSize(img);
  const scale = slot.fit === "cover" ? Math.max(box.width / iw, box.height / ih) : Math.min(box.width / iw, box.height / ih);
  const w = iw * scale;
  const h = ih * scale;
  const x = box.x + (box.width - w) / 2;
  const y = slot.align === "top" ? box.y : slot.align === "bottom" ? box.y + box.height - h : box.y + (box.height - h) / 2;
  const placed = slot.fit === "cover" ? box : { x, y, width: w, height: h };
  const dpi = Math.round(iw / (w / upm / 25.4));
  const image = `<image x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" preserveAspectRatio="none" xlink:href="${dataUri(img)}"/>`;
  if (slot.fit === "cover") {
    const clip = `${id}-clip`;
    return {
      markup: `<g id="${id}"><clipPath id="${clip}"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"/></clipPath><g clip-path="url(#${clip})">${image}</g></g>`,
      dpi,
      placed,
    };
  }
  return { markup: `<g id="${id}">${image}</g>`, dpi, placed };
}

function textMarkup(id: string, slot: TextSlotT, box: Box, value: string, fonts: FontLibrary, upm: number) {
  const face = fonts.find(slot.font, slot.font_style);
  // lay out in millimetres, then scale into the template's own units
  const mmBox = { x: box.x / upm, y: box.y / upm, width: box.width / upm, height: box.height / upm };
  const res = layoutText(face.font, value, mmBox, slot);
  const t = upm === 1 ? "" : ` transform="scale(${upm})"`;
  return { markup: `<g id="${id}"><path${t} fill="${escapeXml(slot.color)}" d="${res.d}"/></g>`, res };
}

export interface GuideOptions {
  slots?: boolean;
}

/** Trim (black), bleed edge (red), safe zone (blue), fold (green), slot boxes (grey). */
export function guidesMarkup(t: Template, svg: string, opts: GuideOptions = {}): string {
  const [cw, ch] = canvasMm(t.spec);
  const b = t.spec.bleed_mm;
  const s = t.spec.safe_mm;
  const [tw, th] = t.spec.trim_mm;
  const sw = Math.max(cw, ch) / 600;
  const parts = [
    `<rect x="${sw / 2}" y="${sw / 2}" width="${cw - sw}" height="${ch - sw}" fill="none" stroke="#e5484d" stroke-width="${sw}" stroke-dasharray="${sw * 6} ${sw * 4}"/>`,
    `<rect x="${b}" y="${b}" width="${tw}" height="${th}" fill="none" stroke="#111" stroke-width="${sw}"/>`,
    `<rect x="${b + s}" y="${b + s}" width="${tw - 2 * s}" height="${th - 2 * s}" fill="none" stroke="#3e63dd" stroke-width="${sw}" stroke-dasharray="${sw * 3} ${sw * 3}"/>`,
  ];
  if (t.spec.fold) {
    const f = t.spec.fold;
    parts.push(
      f.axis === "x"
        ? `<line x1="${b + f.at_mm}" y1="0" x2="${b + f.at_mm}" y2="${ch}" stroke="#30a46c" stroke-width="${sw}" stroke-dasharray="${sw * 8} ${sw * 4}"/>`
        : `<line x1="0" y1="${b + f.at_mm}" x2="${cw}" y2="${b + f.at_mm}" stroke="#30a46c" stroke-width="${sw}" stroke-dasharray="${sw * 8} ${sw * 4}"/>`,
    );
  }
  if (opts.slots) {
    for (const id of Object.keys(t.spec.slots)) {
      try {
        const raw = slotBox(svg, id);
        const box = { x: raw.x / t.spec.units_per_mm, y: raw.y / t.spec.units_per_mm, width: raw.width / t.spec.units_per_mm, height: raw.height / t.spec.units_per_mm };
        parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="none" stroke="#8b8d98" stroke-width="${sw}" stroke-dasharray="${sw} ${sw * 2}"/>`);
      } catch { /* slot on another side */ }
    }
  }
  const u = t.spec.units_per_mm;
  return `<g id="__guides"${u === 1 ? "" : ` transform="scale(${u})"`}>${parts.join("")}</g>`;
}

/** Fill one side's slots and return the finished SVG text. */
export function fillSide(t: Template, sideId: string, values: FillValues, fonts: FontLibrary, opts: { guides?: boolean } = {}): { svg: string; slots: SlotReport[] } {
  const source = t.svgs[sideId];
  if (source === undefined) throw new Error(`Template ${t.name} has no side "${sideId}"`);
  let svg = ensureXlink(removeById(source, "guide"));
  const slots: SlotReport[] = [];
  const original = svg;
  for (const [id, slot] of Object.entries(t.spec.slots)) {
    if (!new RegExp(`\\bid\\s*=\\s*["']${id}["']`).test(original)) continue;
    const box = slotBox(original, id);
    const upm = t.spec.units_per_mm;
    if (slot.type === "subject") {
      const n = values.subjects.length;
      const img = t.spec.cycle_subjects && n ? values.subjects[slot.subject % n] : values.subjects[slot.subject];
      if (!img) throw new Error(`${id} needs subject #${slot.subject + 1}, but the item has ${n}`);
      const { markup, dpi, placed } = subjectMarkup(id, slot, box, img, upm);
      svg = replaceElement(svg, id, markup);
      const [cwMm, chMm] = canvasMm(t.spec);
      const cuts = visibleCutEdges(img, placed, { w: cwMm * upm, h: chMm * upm }, upm, t.spec.cut === "contour");
      slots.push({ slot: id, side: sideId, type: "subject", effective_dpi: dpi, ...(cuts.length ? { visible_cut_edges: cuts } : {}) });
    } else if (slot.type === "art") {
      const img = values.art?.[slot.field] ?? sampleArt(t, slot);
      if (!img) {
        if (!slot.optional) throw new Error(`${id} needs artwork "${slot.field}"; make it with the design-art skill`);
        svg = replaceElement(svg, id, `<g id="${id}"/>`);
        slots.push({ slot: id, side: sideId, type: "art", empty: true });
        continue;
      }
      const { markup, dpi } = subjectMarkup(id, slot, box, img, upm);
      svg = replaceElement(svg, id, markup);
      slots.push({ slot: id, side: sideId, type: "art", effective_dpi: dpi });
    } else {
      const value = values.text[slot.field];
      if (!value || !value.trim()) {
        if (!slot.optional) throw new Error(`${id} needs text "${slot.field}", and the order has none`);
        svg = replaceElement(svg, id, `<g id="${id}"/>`);
        slots.push({ slot: id, side: sideId, type: "text", empty: true });
        continue;
      }
      const { markup, res } = textMarkup(id, slot, box, value, fonts, upm);
      svg = replaceElement(svg, id, markup);
      slots.push({ slot: id, side: sideId, type: "text", size_pt: res.size_pt, lines: res.lines, overflow: res.overflow, font: `${slot.font} ${slot.font_style}` });
    }
  }
  svg = inlineAssets(svg, t.dir);
  const [cw, ch] = canvasMm(t.spec);
  svg = setPhysicalSize(svg, cw, ch);
  if (opts.guides) svg = appendToRoot(svg, guidesMarkup(t, original, { slots: true }));
  return { svg, slots };
}

function hexColor(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Render one side at print resolution. Contour pieces get their border here. */
export async function renderSide(t: Template, sideId: string, values: FillValues, fonts: FontLibrary, dpi: number, opts: { guides?: boolean; noBorder?: boolean } = {}): Promise<SideRender> {
  const { svg, slots } = fillSide(t, sideId, values, fonts, opts);
  const [cw, ch] = canvasMm(t.spec);
  const pw = mmToPx(cw, dpi);
  let image = await renderSvg(setPixelSize(svg, pw, mmToPx(ch, dpi)), { width: pw, fontBuffers: fonts.buffers() });
  let size: [number, number] = [cw, ch];
  if (t.spec.cut === "contour" && t.spec.border_mm > 0 && !opts.noBorder) {
    image = addBorder(image, (t.spec.border_mm / 25.4) * dpi, (t.spec.border_smooth_mm / 25.4) * dpi, hexColor(t.spec.border_color));
    // keep a thin clear margin (0.5 mm) around the border, no more, so sheets pack tightly.
    // A whole-page design keeps its page size.
    const box = t.spec.layout === "page" ? null : alphaBBox(image, 0);
    if (t.spec.layout === "page") image = crop(image, Math.round((image.width - mmToPx(cw, dpi)) / 2), Math.round((image.height - mmToPx(ch, dpi)) / 2), mmToPx(cw, dpi), mmToPx(ch, dpi));
    if (box) {
      const m = Math.max(3, Math.round((0.5 / 25.4) * dpi));
      image = crop(image, box.x - m, box.y - m, box.width + 2 * m, box.height + 2 * m);
    }
    size = [(image.width / dpi) * 25.4, (image.height / dpi) * 25.4];
  }
  return { side: sideId, image, size_mm: size, slots };
}
