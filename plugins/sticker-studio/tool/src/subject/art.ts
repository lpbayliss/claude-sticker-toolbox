import fs from "node:fs";
import path from "node:path";
import { type Config, studio } from "../core/config.js";
import { within } from "../core/paths.js";
import { orderDir, readOrder, writeOrder } from "../order/store.js";
import { loadTemplate, loadBaseSpec, type Template } from "../template/store.js";
import type { ArtSlotT } from "../template/spec.js";
import { slotBox } from "../template/svg.js";
import { loadStyle } from "../style/store.js";
import { decodeImage, toReadableImage, writePng } from "../raster/image.js";
import { bestSize, openaiEdit, openaiGenerate } from "./apis.js";
import { contactSheet } from "./prepare.js";
import type { FontLibrary } from "../text/fonts.js";

export interface ArtInput {
  /** Where the art goes: an order item, or a template (for its sample art). */
  order_id?: string;
  item?: number;
  kind?: string;
  name?: string;
  field: string;
  /** Overrides the slot's brief. */
  brief?: string;
  extra_prompt?: string;
  style?: string;
  /** Her inspiration or reference images (full paths). */
  reference_files?: string[];
  /** Refine an earlier variant (full path) instead of starting fresh. */
  from_variant?: string;
  variants?: number;
}

export interface ArtResult {
  round: number;
  size: string;
  variants: string[];
  contact_sheet: string;
  prompt: string;
  notes: string[];
}

function findArtSlot(t: Template, field: string): { id: string; slot: ArtSlotT; side: string } {
  for (const [id, slot] of Object.entries(t.spec.slots)) {
    if (slot.type !== "art" || slot.field !== field) continue;
    const side = t.spec.sides.find((s) => new RegExp(`\\bid\\s*=\\s*["']${id}["']`).test(t.svgs[s.id]));
    if (side) return { id, slot, side: side.id };
  }
  const fields = Object.values(t.spec.slots).filter((s) => s.type === "art").map((s) => (s as ArtSlotT).field);
  throw new Error(`Template ${t.name} has no art slot "${field}"${fields.length ? ` (it has: ${fields.join(", ")})` : "; add an art slot to the template first"}`);
}

function where(box: { x: number; y: number; width: number; height: number }, area: { x: number; y: number; width: number; height: number }): string {
  const cx = (box.x + box.width / 2 - area.x) / area.width;
  const cy = (box.y + box.height / 2 - area.y) / area.height;
  const h = cx < 0.36 ? "left" : cx > 0.64 ? "right" : "middle";
  const v = cy < 0.36 ? "top" : cy > 0.64 ? "bottom" : "centre";
  return v === "centre" && h === "middle" ? "centre" : `${v} ${h}`.replace("centre middle", "centre");
}

/** Plain words about where the pet and the words sit, so the artwork keeps those areas calm. */
function layoutNotes(t: Template, sideId: string, artId: string): string[] {
  const svg = t.svgs[sideId];
  const u = t.spec.units_per_mm;
  const art = slotBox(svg, artId);
  const notes: string[] = [];
  for (const [id, slot] of Object.entries(t.spec.slots)) {
    if (id === artId || !new RegExp(`\\bid\\s*=\\s*["']${id}["']`).test(svg)) continue;
    const b = slotBox(svg, id);
    const sizeShare = Math.round(((b.width * b.height) / (art.width * art.height)) * 100);
    if (slot.type === "subject") notes.push(`a pet illustration will be placed over the ${where(b, art)} (about ${sizeShare}% of the area), so keep that area simple and uncluttered`);
    if (slot.type === "text") notes.push(`words will be set over the ${where(b, art)}, so keep that area light and quiet for legibility`);
  }
  if (t.spec.fold) {
    const f = t.spec.fold;
    const [w] = [art.width / u];
    if (f.axis === "x" && Math.abs(art.width / u - t.spec.trim_mm[0] - 2 * t.spec.bleed_mm) < 1) notes.push(`the image is a folded card spread: the left half is the back, the right half (from ${Math.round((f.at_mm / (w - 2 * t.spec.bleed_mm)) * 100)}% across) is the front cover`);
  }
  return notes;
}

export function buildArtPrompt(opts: { product: string; widthMm: number; heightMm: number; brief: string; theme?: string; style?: string; layout: string[]; extra?: string; refining: boolean; hasRefs: boolean }): string {
  const lines: string[] = [];
  if (opts.refining) {
    lines.push(`Edit the first image, artwork for a printed ${opts.product}.`);
    lines.push(opts.extra?.trim() ? `Change: ${opts.extra.trim()}` : "Improve the quality and finish.");
    lines.push("Keep everything else the same.");
  } else {
    lines.push(`Create artwork for a printed ${opts.product}, ${Math.round(opts.widthMm)} x ${Math.round(opts.heightMm)} mm.`);
    lines.push(`Brief: ${opts.brief.trim() || "a pleasing decorative background"}`);
    if (opts.theme) lines.push(`Occasion or theme: ${opts.theme}.`);
    if (opts.style) lines.push(`Style: ${opts.style.trim()}`);
    if (opts.hasRefs) lines.push("The images show the look to aim for; don't copy them exactly.");
    if (opts.extra?.trim()) lines.push(`Also: ${opts.extra.trim()}`);
  }
  if (opts.layout.length) lines.push(`Layout: ${opts.layout.join("; ")}.`);
  lines.push("No text, letters, numbers or logos anywhere. No animals or people unless the brief asks for them.");
  lines.push("Fill the whole image edge to edge; the outer few millimetres may be trimmed. High detail, print quality.");
  return lines.join("\n");
}

function nextRound(dir: string): number {
  if (!fs.existsSync(dir)) return 1;
  const r = fs.readdirSync(dir).map((d) => /^round-(\d+)$/.exec(d)?.[1]).filter(Boolean).map(Number);
  return (r.length ? Math.max(...r) : 0) + 1;
}

/** Generate 2-3 candidate artworks (backdrops, scenes) for an art slot, sized to the slot at the model's best resolution. */
export async function generateArt(cfg: Config, input: ArtInput, fonts: FontLibrary): Promise<ArtResult> {
  let t: Template;
  let outRoot: string;
  let theme: string | undefined;
  let orderId: string | undefined;
  if (input.order_id) {
    const order = readOrder(cfg, input.order_id);
    orderId = order.id;
    const idx = (input.item ?? 1) - 1;
    const item = order.items[idx];
    if (!item) throw new Error(`Order ${order.id} has no item ${idx + 1}`);
    if (!item.template) throw new Error(`Item ${idx + 1} has no template yet`);
    t = loadTemplate(cfg, item.product, item.template, item.template_version);
    theme = item.theme;
    outRoot = path.join(orderDir(cfg, order.id), "art", `item${idx + 1}-${input.field}`);
  } else if (input.kind && input.name) {
    t = loadTemplate(cfg, input.kind, input.name);
    outRoot = path.join(studio.scratch(cfg), "art", `${t.kind}-${t.name}-${input.field}`);
  } else {
    throw new Error("Give an order (order_id and item) or a template (kind and name)");
  }
  const { id, slot, side } = findArtSlot(t, input.field);
  const box = slotBox(t.svgs[side], id);
  const u = t.spec.units_per_mm;
  const wMm = box.width / u, hMm = box.height / u;
  const size = bestSize(wMm / hMm);
  const notes: string[] = [];
  const longPx = Math.max(...size.split("x").map(Number));
  const printedDpi = Math.round(longPx / (Math.max(wMm, hMm) / 25.4));
  if (printedDpi < 250) notes.push(`at ${size} the art prints at about ${printedDpi} dpi; fine for a backdrop, a little soft up close`);

  const style = input.style ? loadStyle(cfg, input.style) : t.spec.style ? (() => { try { return loadStyle(cfg, t.spec.style!); } catch { return null; } })() : null;
  const refs: Uint8Array[] = [];
  if (input.from_variant) refs.push(fs.readFileSync(input.from_variant));
  for (const f of input.reference_files ?? []) refs.push(toReadableImage(f));
  if (!input.from_variant && style) for (const f of style.exampleFiles.slice(0, 3)) refs.push(fs.readFileSync(f));

  const label = loadBaseSpec(t.kind, cfg).label.toLowerCase();
  const prompt = buildArtPrompt({
    product: label,
    widthMm: wMm,
    heightMm: hMm,
    brief: input.brief ?? slot.brief,
    theme,
    style: style?.spec.prompt,
    layout: layoutNotes(t, side, id),
    extra: input.extra_prompt,
    refining: !!input.from_variant,
    hasRefs: refs.length > (input.from_variant ? 1 : 0),
  });
  const round = nextRound(outRoot);
  const rdir = path.join(outRoot, `round-${round}`);
  fs.mkdirSync(rdir, { recursive: true });
  fs.writeFileSync(path.join(rdir, "prompt.txt"), prompt + "\n");
  const n = input.variants ?? cfg.openai.variants;
  const model = style?.spec.model ?? cfg.openai.model;
  const quality = style?.spec.quality ?? cfg.openai.quality;
  const results = await Promise.allSettled(
    Array.from({ length: n }, () =>
      refs.length
        ? openaiEdit(cfg, { prompt, images: refs.slice(0, 16), model, quality, size, transparent: false }, orderId)
        : openaiGenerate(cfg, { prompt, model, quality, size, transparent: false }, orderId),
    ),
  );
  const variants: string[] = [];
  for (const r of results) {
    if (r.status === "rejected") { notes.push(String(r.reason?.message ?? r.reason)); continue; }
    const out = path.join(rdir, `variant-${variants.length + 1}.png`);
    writePng(out, await decodeImage(r.value, 4000));
    variants.push(out);
  }
  if (!variants.length) throw new Error(`No artwork came back. ${notes.join(" ")}`);
  const sheet = path.join(rdir, "contact-sheet.png");
  await contactSheet(variants, fonts, sheet);
  return { round, size, variants, contact_sheet: sheet, prompt, notes };
}

/** Her pick for an order item's art slot. */
export function approveArt(cfg: Config, orderId: string, item: number, field: string, variant: string): { approved: string } {
  const order = readOrder(cfg, orderId);
  const it = order.items[item - 1];
  if (!it) throw new Error(`Order ${orderId} has no item ${item}`);
  const odir = orderDir(cfg, orderId);
  const src = path.isAbsolute(variant) ? variant : within(odir, variant);
  if (!fs.existsSync(src)) throw new Error(`No such file: ${variant}`);
  const dir = path.join(odir, "art", `item${item}-${field}`);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `approved${path.extname(src).toLowerCase() || ".png"}`);
  fs.copyFileSync(src, dest);
  it.art[field] = path.relative(odir, dest);
  writeOrder(cfg, order);
  return { approved: dest };
}
