import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { type Config, studio } from "../core/config.js";
import { assertSegment } from "../core/paths.js";

export const StyleSpec = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  label: z.string().optional(),
  version: z.number().int().min(1),
  /** How the pet should look, in plain words. Kept short and visual. */
  prompt: z.string().min(10),
  /** Example images in this folder that show the look. */
  examples: z.array(z.string()).default([]),
  /** Optional overrides for the image model. */
  model: z.string().optional(),
  quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]).optional(),
  created_at: z.string().optional(),
  change_note: z.string().optional(),
});
export type StyleSpec = z.infer<typeof StyleSpec>;

export interface Style {
  spec: StyleSpec;
  dir: string;
  exampleFiles: string[];
}

function root(cfg: Config, name: string) {
  return path.join(studio.styles(cfg), assertSegment(name, "style name"));
}

function versions(cfg: Config, name: string): number[] {
  const r = root(cfg, name);
  if (!fs.existsSync(r)) return [];
  return fs.readdirSync(r).map((d) => /^v(\d+)$/.exec(d)?.[1]).filter((v): v is string => !!v).map(Number).sort((a, b) => a - b);
}

function current(cfg: Config, name: string): number {
  const p = path.join(root(cfg, name), "current.json");
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8")).version;
  const v = versions(cfg, name);
  if (!v.length) throw new Error(`No style called "${name}". Styles: ${listStyles(cfg).map((s) => s.name).join(", ") || "none yet"}`);
  return v[v.length - 1];
}

export function loadStyle(cfg: Config, name: string, version?: number): Style {
  const v = version ?? current(cfg, name);
  const dir = path.join(root(cfg, name), `v${v}`);
  const spec = StyleSpec.parse(JSON.parse(fs.readFileSync(path.join(dir, "style.json"), "utf8")));
  return { spec, dir, exampleFiles: spec.examples.map((e) => path.join(dir, path.basename(e))) };
}

export function listStyles(cfg: Config): { name: string; current: number; versions: number[]; prompt: string; examples: number }[] {
  const r = studio.styles(cfg);
  return fs
    .readdirSync(r)
    .filter((n) => versions(cfg, n).length)
    .map((n) => {
      const s = loadStyle(cfg, n);
      return { name: n, current: s.spec.version, versions: versions(cfg, n), prompt: s.spec.prompt, examples: s.exampleFiles.length };
    });
}

/** Save a new version of a style. Earlier versions stay, so reorders can match. */
export function saveStyle(
  cfg: Config,
  input: { name: string; label?: string; prompt?: string; example_files?: string[]; keep_examples?: boolean; model?: string; quality?: StyleSpec["quality"]; change_note?: string },
): Style {
  const name = assertSegment(input.name, "style name");
  const all = versions(cfg, name);
  const prev = all.length ? loadStyle(cfg, name, all[all.length - 1]) : null;
  const version = (all[all.length - 1] ?? 0) + 1;
  const dir = path.join(root(cfg, name), `v${version}`);
  fs.mkdirSync(dir, { recursive: true });
  const examples: string[] = [];
  if (prev && input.keep_examples !== false) {
    for (const f of prev.exampleFiles) {
      fs.copyFileSync(f, path.join(dir, path.basename(f)));
      examples.push(path.basename(f));
    }
  }
  for (const [i, f] of (input.example_files ?? []).entries()) {
    const base = `example-${examples.length + 1}${path.extname(f).toLowerCase() || ".png"}`;
    if (!fs.existsSync(f)) throw new Error(`Example image not found: ${f}`);
    fs.copyFileSync(f, path.join(dir, base));
    examples.push(base);
    void i;
  }
  const spec = StyleSpec.parse({
    name,
    label: input.label ?? prev?.spec.label,
    version,
    prompt: input.prompt ?? prev?.spec.prompt,
    examples,
    model: input.model ?? prev?.spec.model,
    quality: input.quality ?? prev?.spec.quality,
    created_at: new Date().toISOString(),
    change_note: input.change_note ?? (prev ? "updated" : "first version"),
  });
  fs.writeFileSync(path.join(dir, "style.json"), JSON.stringify(spec, null, 2) + "\n");
  fs.writeFileSync(path.join(root(cfg, name), "current.json"), JSON.stringify({ version }, null, 2) + "\n");
  return loadStyle(cfg, name, version);
}
