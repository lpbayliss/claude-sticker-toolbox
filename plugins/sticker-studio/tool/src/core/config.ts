import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { z } from "zod";
import { configPath, expandHome, ensureDir } from "./paths.js";

export const PAGE_SIZES_MM: Record<string, [number, number]> = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};

const Margins = z.object({
  top: z.number().min(0),
  right: z.number().min(0),
  bottom: z.number().min(0),
  left: z.number().min(0),
});

export const PaperSchema = z.object({
  page: z.enum(["A3", "A4", "A5", "Letter"]).default("A4"),
  /** What the paper is, in her words, e.g. "Matte sticker vinyl". */
  description: z.string().default(""),
  /** Area the printer can't print on, per edge. */
  margins_mm: Margins.default({ top: 5, right: 5, bottom: 5, left: 5 }),
  /** Juliet only: the largest print-and-cut area Leonardo allows on this page, if measured. */
  print_and_cut_mm: z
    .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
    .optional(),
});
export type Paper = z.infer<typeof PaperSchema>;

export const ConfigSchema = z.object({
  studio_dir: z.string(),
  dpi: z.number().int().min(150).max(1200).default(300),
  printer: z
    .object({ name: z.string().default("Epson ET-8550"), system_name: z.string().optional() })
    .default({ name: "Epson ET-8550" }),
  default_paper: z.string().default("a4-plain"),
  papers: z.record(z.string(), PaperSchema).default({
    "a4-plain": { page: "A4", description: "A4 plain or card stock", margins_mm: { top: 5, right: 5, bottom: 5, left: 5 } },
    "a3-plain": { page: "A3", description: "A3 plain or card stock", margins_mm: { top: 5, right: 5, bottom: 5, left: 5 } },
    "a4-sticker": { page: "A4", description: "A4 sticker paper for the Juliet", margins_mm: { top: 5, right: 5, bottom: 5, left: 5 } },
  }),
  juliet: z
    .object({
      /** Square kept clear in each corner for Leonardo's registration marks. */
      corner_keepout_mm: z.number().default(20),
      /** Space kept clear inside the paper margins for the reg-mark frame. */
      edge_margin_mm: z.number().default(10),
      /** Gap between stickers so the blade has room. */
      gap_mm: z.number().default(3),
    })
    .default({}),
  guillotine: z
    .object({
      crop_mark_length_mm: z.number().default(5),
      crop_mark_offset_mm: z.number().default(2),
      /** "bleed": pieces sit 2x bleed apart (two cuts between). "shared": pieces butt together (one cut). */
      gutter: z.enum(["bleed", "shared"]).default("bleed"),
    })
    .default({}),
  openai: z
    .object({
      model: z.string().default("gpt-image-2.6-sunburst"),
      quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]).default("high"),
      size: z.string().default("2048x2048"),
      variants: z.number().int().min(1).max(10).default(3),
    })
    .default({}),
  fal: z
    .object({
      cutout_endpoint: z.string().default("fal-ai/bria/background/remove"),
      upscale_endpoint: z.string().default("fal-ai/topaz/upscale/image"),
      upscale_input: z.record(z.string(), z.unknown()).default({ upscale_factor: 2 }),
    })
    .default({}),
});
export type Config = z.infer<typeof ConfigSchema>;

export function defaultStudioDir(): string {
  return path.join(os.homedir(), "StickerStudio");
}

export function configExists(): boolean {
  return fs.existsSync(configPath());
}

export function loadConfig(): Config {
  const p = configPath();
  if (!fs.existsSync(p)) {
    throw new Error("The studio isn't set up yet. Run the setup skill first (it creates the studio folder and config).");
  }
  const raw = JSON.parse(fs.readFileSync(p, "utf8"));
  const cfg = ConfigSchema.parse(raw);
  cfg.studio_dir = expandHome(cfg.studio_dir);
  return cfg;
}

export function saveConfig(cfg: Config): void {
  const parsed = ConfigSchema.parse(cfg);
  fs.writeFileSync(configPath(), JSON.stringify(parsed, null, 2) + "\n");
}

export function newConfig(studioDir: string): Config {
  return ConfigSchema.parse({ studio_dir: studioDir });
}

export function paper(cfg: Config, name?: string): { name: string; paper: Paper; size_mm: [number, number] } {
  const key = name ?? cfg.default_paper;
  const p = cfg.papers[key];
  if (!p) throw new Error(`No paper preset called "${key}". Known: ${Object.keys(cfg.papers).join(", ")}`);
  return { name: key, paper: p, size_mm: PAGE_SIZES_MM[p.page] };
}

export const studio = {
  root: (c: Config) => c.studio_dir,
  orders: (c: Config) => ensureDir(path.join(c.studio_dir, "orders")),
  templates: (c: Config) => ensureDir(path.join(c.studio_dir, "templates")),
  styles: (c: Config) => ensureDir(path.join(c.studio_dir, "styles")),
  fonts: (c: Config) => ensureDir(path.join(c.studio_dir, "fonts")),
  archive: (c: Config) => ensureDir(path.join(c.studio_dir, "archive")),
  logs: (c: Config) => ensureDir(path.join(c.studio_dir, "logs")),
  scratch: (c: Config) => ensureDir(path.join(c.studio_dir, "scratch")),
};
