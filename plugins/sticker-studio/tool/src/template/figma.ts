/**
 * Templates live in Figma. A frame becomes a template side: everything drawn in it is kept as is,
 * and layers named slot-... become the places the pet, the customer's words and generated art go.
 *
 * Figma limits API reads on some plans, so an import makes exactly two reads (the frames' layers,
 * then their SVG export) however many sides and however many templates it brings in at once
 * (figma_import_many), and orders never touch Figma.
 */
import fs from "node:fs";
import path from "node:path";
import { type Config } from "../core/config.js";
import { requireSecret } from "../core/secrets.js";
import { logCall } from "../subject/apis.js";
import { loadBaseSpec, loadTemplate, saveTemplateVersion, templateVersions, type Problem, type Template } from "./store.js";
import { canvasMm, type BaseSpec } from "./spec.js";
import { findElement, replaceElement, parseAttrs, viewBox, ids as svgIds } from "./svg.js";
import type { FontLibrary } from "../text/fonts.js";

export interface FigmaRef { file_key: string; node_id?: string }

export function parseFigmaUrl(url: string): FigmaRef {
  const m = /figma\.com\/(?:file|design|proto|board)\/([A-Za-z0-9]+)/.exec(url);
  if (!m) throw new Error(`Not a Figma file link: ${url}`);
  const q = /[?&]node-id=([^&#]+)/.exec(url);
  const node_id = q ? decodeURIComponent(q[1]).replace("-", ":") : undefined;
  return { file_key: m[1], node_id };
}

async function figmaGet(cfg: Config, apiPath: string, what: string): Promise<unknown> {
  const token = requireSecret("figma");
  const res = await fetch(`https://api.figma.com/v1/${apiPath}`, { headers: { "X-Figma-Token": token }, signal: AbortSignal.timeout(120000) });
  logCall(cfg, { api: `figma:${what}`, ok: res.ok, status: res.status });
  const text = await res.text();
  if (res.status === 429) {
    const retry = res.headers.get("retry-after");
    throw new Error(`Figma's limit on API reads has been reached${retry ? ` (it says to try again in ${Math.ceil(Number(retry) / 3600)} hours)` : ""}. Import several templates together next time (figma_import_many uses 2 reads for all of them). Until then she can export the frames from Figma by hand (figma_import_svg), which doesn't count.`);
  }
  if (res.status === 403) throw new Error("Figma refused the token. Check the personal access token, and that it can read this file.");
  if (res.status === 404) throw new Error("Figma couldn't find that file or frame. Check the link.");
  if (!res.ok) throw new Error(`Figma ${what} failed (${res.status}): ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** How many Figma reads this studio made this calendar month (from the API log). */
export function figmaReadsThisMonth(cfg: Config): number {
  const f = path.join(cfg.studio_dir, "logs", "api-calls.jsonl");
  if (!fs.existsSync(f)) return 0;
  const month = new Date().toISOString().slice(0, 7);
  return fs.readFileSync(f, "utf8").split("\n").filter((l) => l.includes('"api":"figma:') && l.includes(`"at":"${month}`)).length;
}

interface FNode {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  children?: FNode[];
  fills?: { type: string; visible?: boolean; color?: { r: number; g: number; b: number; a: number } }[];
  characters?: string;
  style?: {
    fontFamily?: string; fontWeight?: number; italic?: boolean; fontStyle?: string; fontSize?: number;
    textAlignHorizontal?: string; textAlignVertical?: string; lineHeightPx?: number; letterSpacing?: number; textCase?: string;
  };
}

export function normaliseLayerName(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "");
}

type SlotKind = { type: "subject"; index: number } | { type: "text"; field: string } | { type: "art"; field: string };

export function slotKind(normalised: string): SlotKind | null {
  let m = /^slot-subject(?:-(\d+))?$/.exec(normalised);
  if (m) return { type: "subject", index: m[1] ? Math.max(0, Number(m[1]) - 1) : 0 };
  m = /^slot-text-([a-z0-9-]+)$/.exec(normalised);
  if (m) return { type: "text", field: m[1] };
  m = /^slot-art-([a-z0-9-]+)$/.exec(normalised);
  if (m) return { type: "art", field: m[1] };
  return null;
}

function walk(n: FNode, out: FNode[] = []): FNode[] {
  for (const c of n.children ?? []) {
    if (c.visible === false) continue;
    out.push(c);
    walk(c, out);
  }
  return out;
}

const WEIGHTS: Record<number, string> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };

function hex(c?: { r: number; g: number; b: number }): string {
  if (!c) return "#222222";
  const h = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** Text slot settings read from a Figma text layer: font, size, colour, alignment and its text as the sample. */
export function textSlotFromNode(n: FNode, field: string, upm: number, boxHeight: number): Record<string, unknown> {
  const st = n.style ?? {};
  const sizePx = st.fontSize ?? boxHeight / 2;
  const sizePt = Math.round(((sizePx / upm) * 72 / 25.4) * 10) / 10;
  let fontStyle = st.fontStyle?.replace(/\s+/g, "") || WEIGHTS[Math.round((st.fontWeight ?? 400) / 100) * 100] || "Regular";
  if (st.italic && !/italic/i.test(fontStyle)) fontStyle = fontStyle === "Regular" ? "Italic" : `${fontStyle}Italic`;
  const lineHeight = st.lineHeightPx && sizePx ? Math.round((st.lineHeightPx / sizePx) * 100) / 100 : 1.15;
  const fill = n.fills?.find((f) => f.type === "SOLID" && f.visible !== false);
  return {
    type: "text",
    field,
    font: st.fontFamily ?? "Poppins",
    font_style: fontStyle,
    size_pt: sizePt,
    min_size_pt: Math.max(6, Math.round(sizePt * 0.6 * 2) / 2),
    color: hex(fill?.color),
    align: st.textAlignHorizontal === "LEFT" ? "start" : st.textAlignHorizontal === "RIGHT" ? "end" : "middle",
    valign: st.textAlignVertical === "TOP" ? "top" : st.textAlignVertical === "BOTTOM" ? "bottom" : "middle",
    line_height: lineHeight,
    max_lines: Math.max(1, Math.round(boxHeight / (st.lineHeightPx || sizePx * 1.2))),
    uppercase: st.textCase === "UPPER",
    letter_spacing_em: st.letterSpacing && sizePx ? Math.round((st.letterSpacing / sizePx) * 1000) / 1000 : 0,
    ...(n.characters ? { sample: n.characters } : {}),
  };
}

/** Find a Figma layer in its SVG export (Figma writes the layer name as the id, sometimes adjusted). */
function findLayerId(svg: string, name: string): string | null {
  const all = svgIds(svg);
  const candidates = [name, name.replace(/\s/g, "_"), name.replace(/\s/g, "-"), normaliseLayerName(name)];
  for (const c of candidates) if (all.includes(c)) return c;
  const loose = all.find((id) => normaliseLayerName(id) === normaliseLayerName(name));
  return loose ?? null;
}

interface SideBuild {
  svg: string;
  slots: Record<string, Record<string, unknown>>;
  notes: string[];
}

/** Turn one exported frame into a template side: slot layers become plain slot rectangles in place. */
function buildSide(svg: string, frame: FNode, upm: number, cut: BaseSpec["cut"]): SideBuild {
  const notes: string[] = [];
  const slots: Record<string, Record<string, unknown>> = {};
  const fb = frame.absoluteBoundingBox!;
  for (const n of walk(frame)) {
    const id = normaliseLayerName(n.name);
    const kind = slotKind(id);
    if (!kind || !n.absoluteBoundingBox) continue;
    if (slots[id]) throw new Error(`Two layers are called ${n.name}; slot names must be unique`);
    const b = n.absoluteBoundingBox;
    const box = { x: b.x - fb.x, y: b.y - fb.y, width: b.width, height: b.height };
    const svgId = findLayerId(svg, n.name);
    const rect = `<rect id="${id}" x="${box.x.toFixed(3)}" y="${box.y.toFixed(3)}" width="${box.width.toFixed(3)}" height="${box.height.toFixed(3)}" fill="#cccccc"/>`;
    if (svgId) svg = replaceElement(svg, svgId, rect);
    else {
      svg = svg.replace(/<\/svg>\s*$/, `${rect}</svg>`);
      notes.push(`couldn't find layer "${n.name}" in the export, so its slot is drawn on top of everything`);
    }
    if (kind.type === "subject") {
      // a pet slot drawn to the frame's edge is meant to run into the bleed (e.g. a head-and-shoulders photo)
      const tol = 0.5 * upm;
      const toEdge = box.x <= tol || box.y <= tol || box.x + box.width >= fb.width - tol || box.y + box.height >= fb.height - tol;
      slots[id] = { type: "subject", subject: kind.index, fit: "contain", align: "bottom", ...(toEdge ? { allow_bleed: true } : {}) };
    }
    else if (kind.type === "art") slots[id] = { type: "art", field: kind.field, fit: "cover" };
    else if (n.type === "TEXT") slots[id] = textSlotFromNode(n, kind.field, upm, box.height);
    else {
      slots[id] = { type: "text", field: kind.field, font: "Poppins", size_pt: Math.round(((box.height / upm / 2) * 72 / 25.4) * 10) / 10 };
      notes.push(`${n.name} isn't a text layer, so its font is a default (Poppins); make it a text layer in Figma to set the font there`);
    }
  }
  if (cut === "contour" && frame.fills?.some((f) => f.visible !== false && (f.color?.a ?? 1) > 0)) {
    // the frame's own fill would turn the whole rectangle into the sticker
    const m = new RegExp(`<rect[^>]*\\bwidth="${fb.width}"[^>]*\\bheight="${fb.height}"[^>]*/>`).exec(svg);
    if (m) {
      svg = svg.replace(m[0], "");
      notes.push("removed the frame's background colour, so the cut follows the artwork; clear the frame's fill in Figma to keep it that way");
    } else notes.push("the frame has a background colour, which would make the sticker a rectangle; clear the frame's fill in Figma");
  }
  return { svg, slots, notes };
}

function unitsFor(base: { trim_mm: [number, number]; bleed_mm: number }, widthPx: number, heightPx: number, label: string): number {
  const [cw, ch] = canvasMm(base);
  const upm = widthPx / cw;
  if (Math.abs(heightPx / upm - ch) > Math.max(0.6, ch * 0.01)) {
    throw new Error(`${label} is ${Math.round(widthPx)} x ${Math.round(heightPx)}, but this product needs a frame in the proportions ${cw} x ${ch} (trim plus bleed), for example ${cw} x ${ch} px at 1 px per mm or ${cw * 4} x ${ch * 4} px at 4 px per mm`);
  }
  return upm;
}

export interface FigmaImportInput {
  kind: string;
  name: string;
  /** Figma link per side, e.g. { outside: "https://www.figma.com/design/KEY/...?node-id=1-2", inside: "...node-id=1-9" }. */
  sides: Record<string, string>;
  /** Spec fields to set or override (slot settings, description, style, trim). */
  spec?: Record<string, unknown>;
  change_note?: string;
  make_current?: boolean;
}

export interface FigmaImportResult {
  template: Template;
  problems: Problem[];
  notes: string[];
  figma_reads_this_month: number;
}

function mergeSlots(fromFigma: Record<string, Record<string, unknown>>, previous: Record<string, Record<string, unknown>> | undefined, overrides: Record<string, Record<string, unknown>> | undefined) {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [id, s] of Object.entries(fromFigma)) {
    const prev = previous?.[id];
    // keep what Claude or she tuned earlier that Figma doesn't say: fit rules, minimum size, briefs
    const keep = prev && prev.type === s.type ? Object.fromEntries(Object.entries(prev).filter(([k]) => ["min_size_pt", "max_lines", "optional", "brief", "sample", "fit", "align", "allow_bleed"].includes(k))) : {};
    out[id] = { ...s, ...keep, ...(overrides?.[id] ?? {}) };
  }
  return out;
}

async function saveFromSides(cfg: Config, fonts: FontLibrary, input: { kind: string; name: string; spec?: Record<string, unknown>; change_note?: string; make_current?: boolean }, built: Record<string, SideBuild>, upm: number, figma?: Record<string, unknown>): Promise<{ template: Template; problems: Problem[]; notes: string[] }> {
  const base = loadBaseSpec(input.kind, cfg);
  const prev = templateVersions(cfg, input.kind, input.name).length ? loadTemplate(cfg, input.kind, input.name) : null;
  const allSlots: Record<string, Record<string, unknown>> = {};
  const notes: string[] = [];
  for (const [side, b] of Object.entries(built)) {
    Object.assign(allSlots, b.slots);
    for (const n of b.notes) notes.push(`${side}: ${n}`);
  }
  const overrides = (input.spec?.slots ?? {}) as Record<string, Record<string, unknown>>;
  const slots = mergeSlots(allSlots, prev?.spec.slots as Record<string, Record<string, unknown>> | undefined, overrides);
  const sides = base.sides.map((s) => ({ ...s, file: `${s.id}.svg` }));
  const spec = { ...(input.spec ?? {}), sides, slots, units_per_mm: upm, ...(figma ? { figma } : {}) };
  const svgs = Object.fromEntries(Object.entries(built).map(([k, v]) => [k, v.svg]));
  const res = saveTemplateVersion(cfg, { kind: input.kind, name: input.name, spec, svgs, change_note: input.change_note ?? (prev ? "updated from Figma" : "imported from Figma") }, fonts, !!input.make_current);
  return { ...res, notes };
}

interface Fetched {
  fileKey: string;
  fileName: string;
  lastModified: string;
  frames: Record<string, FNode>;
  svgs: Record<string, string>;
}

/** Two Figma reads for any number of frames in one file: their layers, then their SVG export. */
async function fetchFrames(cfg: Config, fileKey: string, nodeIds: string[]): Promise<Fetched> {
  const ids = [...new Set(nodeIds)];
  const nodes = (await figmaGet(cfg, `files/${fileKey}/nodes?ids=${encodeURIComponent(ids.join(","))}`, "nodes")) as { name: string; lastModified: string; nodes: Record<string, { document: FNode } | null> };
  const images = (await figmaGet(cfg, `images/${fileKey}?ids=${encodeURIComponent(ids.join(","))}&format=svg&svg_include_id=true&svg_outline_text=true&svg_simplify_stroke=true`, "images")) as { err?: string; images: Record<string, string | null> };
  if (images.err) throw new Error(`Figma couldn't export the frames: ${images.err}`);
  const frames: Record<string, FNode> = {};
  const svgs: Record<string, string> = {};
  for (const id of ids) {
    const frame = nodes.nodes[id]?.document;
    if (!frame?.absoluteBoundingBox) throw new Error(`Figma has no frame ${id} in this file`);
    const url = images.images[id];
    if (!url) throw new Error(`Figma didn't export frame "${frame.name}"; is it empty or hidden?`);
    const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`Couldn't download the export of "${frame.name}" (${r.status})`);
    frames[id] = frame;
    svgs[id] = await r.text();
  }
  return { fileKey, fileName: nodes.name, lastModified: nodes.lastModified, frames, svgs };
}

interface Planned { input: FigmaImportInput; refs: Record<string, FigmaRef>; base: BaseSpec }

function planImport(cfg: Config, input: FigmaImportInput): Planned {
  const base = { ...loadBaseSpec(input.kind, cfg), ...(input.spec ?? {}) } as BaseSpec;
  const wanted = base.sides.map((s) => s.id);
  const given = Object.keys(input.sides);
  const missing = wanted.filter((s) => !given.includes(s));
  if (missing.length) throw new Error(`${input.kind}/${input.name}: a ${base.label} has the sides ${wanted.join(" and ")}; give a Figma frame link for ${missing.join(" and ")}`);
  const refs = Object.fromEntries(given.map((s) => [s, parseFigmaUrl(input.sides[s])]));
  for (const [s, r] of Object.entries(refs)) if (!r.node_id) throw new Error(`${input.kind}/${input.name}: the link for ${s} points at the file, not a frame. In Figma, right-click the frame > Copy link to selection`);
  return { input, refs, base };
}

async function buildFromFetched(cfg: Config, p: Planned, f: Fetched, fonts: FontLibrary): Promise<FigmaImportResult> {
  const built: Record<string, SideBuild> = {};
  let upm = 0;
  for (const [side, ref] of Object.entries(p.refs)) {
    const frame = f.frames[ref.node_id!];
    const u = unitsFor(p.base, frame.absoluteBoundingBox!.width, frame.absoluteBoundingBox!.height, `The ${side} frame "${frame.name}"`);
    if (upm && Math.abs(u - upm) / upm > 0.01) throw new Error("All sides must be drawn at the same scale (frames of the same size)");
    upm = u;
    built[side] = buildSide(f.svgs[ref.node_id!], frame, u, p.base.cut);
  }
  const figma = { file_key: f.fileKey, nodes: Object.fromEntries(Object.entries(p.refs).map(([s, r]) => [s, r.node_id!])), file_name: f.fileName, last_modified: f.lastModified, imported_at: new Date().toISOString() };
  const res = await saveFromSides(cfg, fonts, p.input, built, upm, figma);
  return { ...res, figma_reads_this_month: figmaReadsThisMonth(cfg) };
}

/** Import (or re-import) a template from Figma frames: two Figma reads, whatever the number of sides. */
export async function importFromFigma(cfg: Config, input: FigmaImportInput, fonts: FontLibrary): Promise<FigmaImportResult> {
  return (await importManyFromFigma(cfg, [input], fonts))[0];
}

/**
 * Import several templates from one Figma file with two reads in all. Each template is checked and
 * saved on its own; one with errors comes back with its problems and isn't saved.
 */
export async function importManyFromFigma(cfg: Config, inputs: FigmaImportInput[], fonts: FontLibrary): Promise<FigmaImportResult[]> {
  if (!inputs.length) throw new Error("Give at least one template to import");
  const plans = inputs.map((i) => planImport(cfg, i));
  const keys = new Set(plans.flatMap((p) => Object.values(p.refs).map((r) => r.file_key)));
  if (keys.size !== 1) throw new Error("All frames must come from the same Figma file (import each file separately)");
  const fetched = await fetchFrames(cfg, [...keys][0], plans.flatMap((p) => Object.values(p.refs).map((r) => r.node_id!)));
  const out: FigmaImportResult[] = [];
  for (const p of plans) out.push(await buildFromFetched(cfg, p, fetched, fonts));
  return out;
}

/** The import input that pulls an existing Figma-made template again, keeping its settings. */
export function reimportInput(cfg: Config, kind: string, name: string, opts: { make_current?: boolean; change_note?: string } = {}): FigmaImportInput {
  const t = loadTemplate(cfg, kind, name);
  if (!t.spec.figma) throw new Error(`${kind}/${name} didn't come from Figma`);
  const sides = Object.fromEntries(Object.entries(t.spec.figma.nodes).map(([s, id]) => [s, `https://www.figma.com/design/${t.spec.figma!.file_key}/x?node-id=${id.replace(":", "-")}`]));
  const raw = JSON.parse(fs.readFileSync(path.join(t.dir, "spec.json"), "utf8"));
  const keep = Object.fromEntries(Object.entries(raw).filter(([k]) => ["description", "label", "style", "trim_mm", "bleed_mm", "safe_mm", "border_mm", "border_color", "fold", "repeat", "layout", "cycle_subjects", "default_page"].includes(k)));
  return { kind, name, sides, spec: keep, make_current: opts.make_current, change_note: opts.change_note };
}

/** Pull a template that came from Figma again after it changed there (two Figma reads). */
export async function reimportFromFigma(cfg: Config, kind: string, name: string, fonts: FontLibrary, opts: { make_current?: boolean; change_note?: string } = {}): Promise<FigmaImportResult> {
  return importFromFigma(cfg, reimportInput(cfg, kind, name, opts), fonts);
}

/**
 * Import frames she exported from Figma by hand (Export > SVG, with "Include id attribute" ticked).
 * Costs no Figma reads. Slots must be rectangles here; text styling comes from `spec.slots` or defaults.
 */
export async function importFigmaSvgFiles(cfg: Config, input: { kind: string; name: string; files: Record<string, string>; spec?: Record<string, unknown>; change_note?: string; make_current?: boolean }, fonts: FontLibrary): Promise<{ template: Template; problems: Problem[]; notes: string[] }> {
  const base = { ...loadBaseSpec(input.kind, cfg), ...(input.spec ?? {}) } as BaseSpec;
  const built: Record<string, SideBuild> = {};
  let upm = 0;
  for (const side of base.sides) {
    const file = input.files[side.id];
    if (!file) throw new Error(`Give the SVG file for ${side.id}`);
    let svg = fs.readFileSync(file, "utf8");
    const vb = viewBox(svg);
    const u = unitsFor(base, vb[2], vb[3], `${path.basename(file)}`);
    upm = u;
    const slots: Record<string, Record<string, unknown>> = {};
    const notes: string[] = [];
    for (const rawId of svgIds(svg)) {
      const id = normaliseLayerName(rawId);
      const kind = slotKind(id);
      if (!kind) continue;
      const el = findElement(svg, rawId)!;
      if (el.tag !== "rect") {
        notes.push(`${rawId} isn't a rectangle, so it was skipped; draw slots as rectangles, or import with the Figma link instead`);
        continue;
      }
      const a = parseAttrs(svg.slice(el.start, el.end));
      const box = { x: parseFloat(a.x ?? "0"), y: parseFloat(a.y ?? "0"), width: parseFloat(a.width), height: parseFloat(a.height) };
      svg = replaceElement(svg, rawId, `<rect id="${id}" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="#cccccc"/>`);
      if (kind.type === "subject") {
        // a pet slot drawn to the frame's edge is meant to run into the bleed (e.g. a head-and-shoulders photo)
        const tol = 0.5 * upm;
        const toEdge = box.x <= tol || box.y <= tol || box.x + box.width >= vb[2] - tol || box.y + box.height >= vb[3] - tol;
        slots[id] = { type: "subject", subject: kind.index, fit: "contain", align: "bottom", ...(toEdge ? { allow_bleed: true } : {}) };
      }
      else if (kind.type === "art") slots[id] = { type: "art", field: kind.field, fit: "cover" };
      else slots[id] = { type: "text", field: kind.field, font: "Poppins", size_pt: Math.round(((box.height / u / 2) * 72 / 25.4) * 10) / 10 };
    }
    built[side.id] = { svg, slots, notes };
  }
  return saveFromSides(cfg, fonts, input, built, upm);
}
