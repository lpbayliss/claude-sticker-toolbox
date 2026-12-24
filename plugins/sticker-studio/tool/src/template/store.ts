import fs from "node:fs";
import path from "node:path";
import { BaseSpec, TemplateSpec, canvasMm } from "./spec.js";
import { assertSegment, pluginRoot, within } from "../core/paths.js";
import { type Config, studio } from "../core/config.js";
import { ids, slotBox, viewBox, findElement } from "./svg.js";
import type { FontLibrary } from "../text/fonts.js";

export interface Template {
  kind: string;
  name: string;
  version: number;
  dir: string;
  spec: TemplateSpec;
  svgs: Record<string, string>;
}

export function baseSpecDirs(cfg?: Config): string[] {
  const dirs = [path.join(pluginRoot(), "base-specs")];
  if (cfg) dirs.unshift(path.join(cfg.studio_dir, "base-specs"));
  return dirs;
}

export function listBaseSpecs(cfg?: Config): BaseSpec[] {
  const seen = new Map<string, BaseSpec>();
  for (const dir of baseSpecDirs(cfg).reverse()) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const spec = BaseSpec.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
      seen.set(spec.kind, spec);
    }
  }
  return [...seen.values()];
}

export function loadBaseSpec(kind: string, cfg?: Config): BaseSpec {
  assertSegment(kind, "product kind");
  for (const dir of baseSpecDirs(cfg)) {
    const p = path.join(dir, `${kind}.json`);
    if (fs.existsSync(p)) return BaseSpec.parse(JSON.parse(fs.readFileSync(p, "utf8")));
  }
  throw new Error(`Unknown product kind "${kind}". Known: ${listBaseSpecs(cfg).map((b) => b.kind).join(", ")}`);
}

/** Template spec on disk may leave out anything the base spec of its kind already says. */
export function mergeSpec(raw: Record<string, unknown>, cfg?: Config): TemplateSpec {
  const kind = String(raw.kind ?? "");
  const base = loadBaseSpec(kind, cfg);
  return TemplateSpec.parse({ ...base, ...raw });
}

function templateRoot(cfg: Config, kind: string, name: string): string {
  return path.join(studio.templates(cfg), assertSegment(kind, "kind"), assertSegment(name, "template name"));
}

export function templateVersions(cfg: Config, kind: string, name: string): number[] {
  const root = templateRoot(cfg, kind, name);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .map((d) => /^v(\d+)$/.exec(d)?.[1])
    .filter((v): v is string => !!v)
    .map(Number)
    .sort((a, b) => a - b);
}

export function currentVersion(cfg: Config, kind: string, name: string): number {
  const root = templateRoot(cfg, kind, name);
  const pointer = path.join(root, "current.json");
  if (fs.existsSync(pointer)) return JSON.parse(fs.readFileSync(pointer, "utf8")).version;
  const all = templateVersions(cfg, kind, name);
  if (!all.length) throw new Error(`No template "${name}" for ${kind}`);
  return all[all.length - 1];
}

export function loadTemplateFromDir(dir: string, cfg?: Config): Template {
  const raw = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
  const spec = mergeSpec(raw, cfg);
  const svgs: Record<string, string> = {};
  for (const side of spec.sides) svgs[side.id] = fs.readFileSync(within(dir, side.file), "utf8");
  return { kind: spec.kind, name: spec.name, version: spec.version, dir, spec, svgs };
}

export function loadTemplate(cfg: Config, kind: string, name: string, version?: number): Template {
  const v = version ?? currentVersion(cfg, kind, name);
  const dir = path.join(templateRoot(cfg, kind, name), `v${v}`);
  if (!fs.existsSync(dir)) throw new Error(`Template ${kind}/${name} has no version ${v}`);
  return loadTemplateFromDir(dir, cfg);
}

/** Kind/name pairs of the samples bundled with the plugin (not her designs). */
function bundledSamples(): Set<string> {
  const root = path.join(pluginRoot(), "sample-templates");
  const out = new Set<string>();
  if (!fs.existsSync(root)) return out;
  for (const k of fs.readdirSync(root)) for (const n of fs.readdirSync(path.join(root, k))) out.add(`${k}/${n}`);
  return out;
}

export function listTemplates(cfg: Config, kind?: string): { kind: string; name: string; current: number; versions: number[]; description: string; preview: string | null; source: "figma" | "sample" | "svg"; figma?: { file_key: string; nodes: Record<string, string> } }[] {
  const root = studio.templates(cfg);
  const samples = bundledSamples();
  const out = [];
  for (const k of fs.readdirSync(root)) {
    if (kind && k !== kind) continue;
    const kdir = path.join(root, k);
    if (!fs.statSync(kdir).isDirectory()) continue;
    for (const n of fs.readdirSync(kdir)) {
      const versions = templateVersions(cfg, k, n);
      if (!versions.length) continue;
      const current = currentVersion(cfg, k, n);
      const dir = path.join(kdir, n, `v${current}`);
      let description = "";
      let figma: { file_key: string; nodes: Record<string, string> } | undefined;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
        description = raw.description ?? "";
        if (raw.figma?.file_key) figma = { file_key: raw.figma.file_key, nodes: raw.figma.nodes ?? {} };
      } catch { /* ignore */ }
      const preview = path.join(dir, "preview.png");
      const source: "figma" | "sample" | "svg" = figma ? "figma" : samples.has(`${k}/${n}`) ? "sample" : "svg";
      out.push({ kind: k, name: n, current, versions, description, preview: fs.existsSync(preview) ? preview : null, source, ...(figma ? { figma } : {}) });
    }
  }
  return out;
}

export interface Problem {
  level: "error" | "warning";
  message: string;
}

/** Everything a template must get right before an order can use it. */
export function validateTemplate(t: Template, fonts: FontLibrary): Problem[] {
  const problems: Problem[] = [];
  const err = (message: string) => problems.push({ level: "error", message });
  const warn = (message: string) => problems.push({ level: "warning", message });
  const { spec } = t;
  const [cw, ch] = canvasMm(spec);
  const u = spec.units_per_mm;
  const b = spec.bleed_mm;
  const safe = { x: b + spec.safe_mm, y: b + spec.safe_mm, w: spec.trim_mm[0] - 2 * spec.safe_mm, h: spec.trim_mm[1] - 2 * spec.safe_mm };
  const slotSide = new Map<string, string>();

  for (const side of spec.sides) {
    const svg = t.svgs[side.id];
    let vb: number[];
    try {
      vb = viewBox(svg);
    } catch (e) {
      err(`${side.file}: ${(e as Error).message}`);
      continue;
    }
    const ew = cw * u, eh = ch * u;
    if (Math.abs(vb[0]) > 0.01 * u || Math.abs(vb[1]) > 0.01 * u || Math.abs(vb[2] - ew) > 0.5 * u || Math.abs(vb[3] - eh) > 0.5 * u) {
      err(`${side.file}: the design is ${(vb[2] / u).toFixed(1)} x ${(vb[3] / u).toFixed(1)} mm but should be ${cw} x ${ch} mm (trim ${spec.trim_mm.join(" x ")} mm plus ${b} mm bleed each side)`);
    }
    const all = ids(svg);
    const dupes = all.filter((id, i) => all.indexOf(id) !== i);
    if (dupes.length) err(`${side.file}: repeated ids ${[...new Set(dupes)].join(", ")}`);
    for (const id of all.filter((i) => i.startsWith("slot-"))) {
      if (!spec.slots[id]) warn(`${side.file}: ${id} is in the SVG but not in spec.json, so it will be left as drawn`);
      slotSide.set(id, side.id);
    }
    for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*["']([^"'#][^"']*)["']/g)) {
      const href = m[1];
      if (href.startsWith("data:")) continue;
      if (/^[a-z]+:/i.test(href)) { err(`${side.file}: links to ${href}; templates must use files inside the template folder`); continue; }
      try {
        if (!fs.existsSync(within(t.dir, href))) err(`${side.file}: image ${href} is missing from the template folder`);
      } catch {
        err(`${side.file}: image ${href} is outside the template folder`);
      }
    }
    for (const m of svg.matchAll(/font-family\s*[:=]\s*["']?([^;"'>]+)/g)) {
      const fam = m[1].split(",")[0].trim().replace(/^['"]|['"]$/g, "");
      if (fam && !fonts.has(fam)) err(`${side.file}: uses font "${fam}", which isn't in the fonts folder`);
    }
  }

  for (const [id, slot] of Object.entries(spec.slots)) {
    const sideId = slotSide.get(id);
    if (!sideId) { err(`${id} is in spec.json but in none of the SVG files`); continue; }
    let box;
    try {
      const raw = slotBox(t.svgs[sideId], id);
      box = { x: raw.x / u, y: raw.y / u, width: raw.width / u, height: raw.height / u };
      const el = findElement(t.svgs[sideId], id);
      if (el && el.tag !== "rect") err(`${id} must be a <rect>, found <${el.tag}>`);
    } catch (e) {
      err((e as Error).message);
      continue;
    }
    const inCanvas = box.x >= -0.01 && box.y >= -0.01 && box.x + box.width <= cw + 0.01 && box.y + box.height <= ch + 0.01;
    if (!inCanvas) err(`${id} runs off the canvas`);
    const inSafe = box.x >= safe.x - 0.01 && box.y >= safe.y - 0.01 && box.x + box.width <= safe.x + safe.w + 0.01 && box.y + box.height <= safe.y + safe.h + 0.01;
    // say how far over, in Figma pixels too when the template came from Figma, so she knows what to move
    const overBy = () => {
      const px = (mm: number) => (Math.abs(u - 1) > 1e-6 ? ` (${Math.ceil(mm * u)} px in Figma)` : "");
      const parts = ([
        ["left", safe.x - box.x],
        ["high", safe.y - box.y],
        ["right", box.x + box.width - (safe.x + safe.w)],
        ["low", box.y + box.height - (safe.y + safe.h)],
      ] as [string, number][]).filter(([, mm]) => mm > 0.01).map(([dir, mm]) => `${Math.round(mm * 10) / 10} mm${px(mm)} too far ${dir}`);
      return `${parts.join(", ")}; keep it ${Math.round(safe.x * 10) / 10} mm${px(safe.x)} in from the edge of the canvas`;
    };
    if (slot.type === "text") {
      if (!inSafe && spec.cut === "straight") err(`${id} (text) is outside the safe zone, so it could be cut off: ${overBy()}`);
      if (!inSafe && spec.cut === "contour") warn(`${id} (text) is outside the safe zone: ${overBy()}`);
      if (!fonts.has(slot.font)) err(`${id} uses font "${slot.font}", which isn't in the fonts folder`);
      else {
        const face = fonts.find(slot.font, slot.font_style);
        if (!face.licence) err(`${id} uses font "${slot.font}", which has no licence file beside it (only open-licence fonts are allowed)`);
        if (face.style.toLowerCase() !== slot.font_style.toLowerCase()) warn(`${id}: "${slot.font}" has no ${slot.font_style} style; ${face.style} will be used`);
      }
      if (!slot.sample) warn(`${id} has no sample text, so previews show the field name`);
    } else if (slot.type === "art") {
      if (slot.sample) {
        try { if (!fs.existsSync(within(t.dir, slot.sample))) err(`${id}: sample art ${slot.sample} is missing from the template folder`); } catch { err(`${id}: sample art must be inside the template folder`); }
      }
      if (!slot.brief) warn(`${id} (art) has no brief, so each order's artwork needs describing from scratch`);
    } else if (!slot.allow_bleed && !inSafe && spec.cut === "straight") {
      warn(`${id} (pet) reaches outside the safe zone; set allow_bleed if that's on purpose`);
    }
  }
  if (spec.fold) {
    const max = spec.fold.axis === "x" ? spec.trim_mm[0] : spec.trim_mm[1];
    if (spec.fold.at_mm <= 0 || spec.fold.at_mm >= max) err(`fold.at_mm must be inside the trim (0 to ${max})`);
  }
  if (spec.cut === "contour" && spec.bleed_mm > 0) warn("Contour-cut templates normally have no bleed; the border around the shape does that job");
  return problems;
}

export interface SaveInput {
  kind: string;
  name: string;
  /** Spec fields; anything left out comes from the base spec, or from the previous version when modifying. */
  spec: Record<string, unknown>;
  /** SVG text per side id. */
  svgs?: Record<string, string>;
  /** Or SVG files per side id. */
  svg_files?: Record<string, string>;
  /** Extra files (background images) to copy into the template folder. */
  assets?: string[];
  change_note?: string;
}

/**
 * Write a new version. Earlier versions are never touched, so orders that used them can be re-rendered.
 * Returns the new template (not yet marked current unless `makeCurrent`).
 */
export function saveTemplateVersion(cfg: Config, input: SaveInput, fonts: FontLibrary, makeCurrent: boolean): { template: Template; problems: Problem[] } {
  const kind = assertSegment(input.kind, "kind");
  const name = assertSegment(input.name, "template name");
  loadBaseSpec(kind, cfg);
  const versions = templateVersions(cfg, kind, name);
  const prev = versions.length ? loadTemplate(cfg, kind, name, versions[versions.length - 1]) : null;
  const version = (versions[versions.length - 1] ?? 0) + 1;
  const root = templateRoot(cfg, kind, name);
  const dir = path.join(root, `v${version}`);

  const prevRaw = prev ? JSON.parse(fs.readFileSync(path.join(prev.dir, "spec.json"), "utf8")) : {};
  const raw = { ...prevRaw, ...input.spec, kind, name, version, created_at: new Date().toISOString(), change_note: input.change_note ?? (prev ? "updated" : "first version") };
  const spec = mergeSpec(raw, cfg);

  const svgs: Record<string, string> = {};
  for (const side of spec.sides) {
    if (input.svgs?.[side.id]) svgs[side.id] = input.svgs[side.id];
    else if (input.svg_files?.[side.id]) svgs[side.id] = fs.readFileSync(input.svg_files[side.id], "utf8");
    else if (prev?.svgs[side.id]) svgs[side.id] = prev.svgs[side.id];
    else throw new Error(`No SVG given for side "${side.id}"`);
  }

  fs.mkdirSync(dir, { recursive: true });
  try {
    if (prev) {
      for (const f of fs.readdirSync(prev.dir)) {
        if (f === "spec.json" || f === "preview.png" || f.endsWith(".svg")) continue;
        fs.cpSync(path.join(prev.dir, f), path.join(dir, f), { recursive: true });
      }
    }
    for (const a of input.assets ?? []) fs.copyFileSync(a, path.join(dir, path.basename(a)));
    for (const side of spec.sides) fs.writeFileSync(within(dir, side.file), svgs[side.id]);
    fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(raw, null, 2) + "\n");
    const template: Template = { kind, name, version, dir, spec, svgs };
    const problems = validateTemplate(template, fonts);
    if (problems.some((p) => p.level === "error")) {
      fs.rmSync(dir, { recursive: true, force: true });
      return { template, problems };
    }
    if (makeCurrent) setCurrentVersion(cfg, kind, name, version);
    return { template, problems };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

export function setCurrentVersion(cfg: Config, kind: string, name: string, version: number): void {
  if (!templateVersions(cfg, kind, name).includes(version)) throw new Error(`${kind}/${name} has no version ${version}`);
  fs.writeFileSync(path.join(templateRoot(cfg, kind, name), "current.json"), JSON.stringify({ version }, null, 2) + "\n");
}
