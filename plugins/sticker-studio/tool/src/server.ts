#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { loadConfig, saveConfig, PaperSchema, paper as paperPreset } from "./core/config.js";
import { within } from "./core/paths.js";
import { FontLibrary } from "./text/fonts.js";
import { doctor, studioInit, fontDirs } from "./setup/setup.js";
import { Order, STATUSES } from "./order/schema.js";
import { addPhotos, listOrders, orderDir, parseOrder, readOrder, setStatus, validateOrder, writeOrder } from "./order/store.js";
import { approveSubject, importSubjectImage, prepareSubject } from "./subject/prepare.js";
import { listStyles, loadStyle, saveStyle } from "./style/store.js";
import { listBaseSpecs, listTemplates, loadTemplate, saveTemplateVersion, setCurrentVersion, validateTemplate } from "./template/store.js";
import { templatePreview } from "./template/preview.js";
import { createOrder } from "./render/order.js";
import { preflightFile, preflightOrder } from "./preflight/run.js";
import { makeProofs } from "./proof/make.js";
import { calibrationSheet, julietArea, packSheets, pieceSize, writeJulietSheets } from "./layout/juliet.js";
import { readImage, resize, encodePng } from "./raster/image.js";
import { canvasMm } from "./template/spec.js";
import { VERSION } from "./version.js";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const server = new McpServer({ name: "sticker", version: VERSION });

function fonts() {
  return new FontLibrary(fontDirs(loadConfig()));
}

function text(v: unknown): Content {
  return { type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) };
}

/** A small copy of an image so Claude can look at it (likeness checks, previews). */
async function look(file: string, maxPx = 900): Promise<Content> {
  const img = await readImage(file);
  const small = img.width > maxPx ? await resize(img, maxPx) : img;
  return { type: "image", data: encodePng(small).toString("base64"), mimeType: "image/png" };
}

function tool<S extends z.ZodRawShape>(name: string, description: string, shape: S, fn: (args: z.objectOutputType<S, z.ZodTypeAny>) => Promise<Content[]> | Content[]) {
  const handler = async (args: z.objectOutputType<S, z.ZodTypeAny>) => {
    try {
      return { content: await fn(args) };
    } catch (e) {
      return { content: [text(`Error: ${(e as Error).message}`)], isError: true };
    }
  };
  // The SDK's generic types don't follow a shape passed through a helper; the runtime contract is the same.
  (server.registerTool as unknown as (n: string, c: object, h: typeof handler) => void).call(server, name, { description, inputSchema: shape }, handler);
}

// ---------------- setup ----------------

tool("studio_doctor", "Check that everything the toolbox needs is in place: Node, the renderer, the studio folder, fonts, templates, styles, API keys, the Epson printer and Leonardo. Each check says how to fix it.", {
  check_key_online: z.boolean().optional().describe("Also ask OpenAI whether the key works (free)"),
}, async ({ check_key_online }) => [text(await doctor({ check_key_online }))]);

tool("studio_init", "Create or repair the studio folder (orders, templates, styles, fonts, archive), the config, the starter open-licence fonts and the sample templates. Never overwrites her files.", {
  studio_dir: z.string().optional().describe("Where the studio folder goes; default ~/StickerStudio"),
}, ({ studio_dir }) => [text(studioInit({ studio_dir }))]);

tool("studio_config_get", "Show the studio settings: folder, dpi, papers, Juliet and guillotine settings, image model.", {}, () => [text(loadConfig())]);

tool("studio_paper_save", "Add or update a paper preset (page size, description, printer margins, measured Juliet print-and-cut area).", {
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe("e.g. a4-matte-sticker"),
  paper: PaperSchema,
  make_default: z.boolean().optional(),
}, ({ name, paper, make_default }) => {
  const cfg = loadConfig();
  cfg.papers[name] = paper;
  if (make_default) cfg.default_paper = name;
  saveConfig(cfg);
  return [text({ saved: name, papers: Object.keys(cfg.papers), default_paper: cfg.default_paper })];
});

tool("studio_settings_save", "Change other studio settings. Pass only what changes.", {
  dpi: z.number().int().min(150).max(1200).optional(),
  printer_name: z.string().optional(),
  juliet: z.object({ corner_keepout_mm: z.number(), edge_margin_mm: z.number(), gap_mm: z.number() }).partial().optional(),
  guillotine: z.object({ crop_mark_length_mm: z.number(), crop_mark_offset_mm: z.number(), gutter: z.enum(["bleed", "shared"]) }).partial().optional(),
  openai: z.object({ model: z.string(), quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]), size: z.string(), variants: z.number().int().min(1).max(10) }).partial().optional(),
}, (a) => {
  const cfg = loadConfig();
  if (a.dpi) cfg.dpi = a.dpi;
  if (a.printer_name) cfg.printer.name = a.printer_name;
  if (a.juliet) Object.assign(cfg.juliet, a.juliet);
  if (a.guillotine) Object.assign(cfg.guillotine, a.guillotine);
  if (a.openai) Object.assign(cfg.openai, a.openai);
  saveConfig(cfg);
  return [text(loadConfig())];
});

tool("studio_calibration_sheet", "Make a page with millimetre rulers and nested boxes to print once, to measure the printer margins and the largest print-and-cut area Leonardo accepts.", {
  paper: z.string().optional().describe("Paper preset name; default is the studio default"),
}, async ({ paper }) => {
  const cfg = loadConfig();
  const pp = paperPreset(cfg, paper);
  const out = path.join(cfg.studio_dir, "calibration", `calibration-${pp.paper.page}.png`);
  await calibrationSheet(pp.size_mm, cfg.dpi, out, fonts().buffers());
  return [text({ file: out, page: pp.paper.page })];
});

tool("fonts_list", "List the fonts in the studio's fonts folder, their styles, and whether each has its licence file.", {}, () => [text(fonts().families())]);

tool("fonts_add", "Copy a font into the studio's fonts folder together with its licence file. Only open-licence fonts (with a licence file) are accepted.", {
  font_files: z.array(z.string()).min(1).describe("Full paths of .ttf or .otf files of one family"),
  licence_file: z.string().describe("Full path of the licence file, usually OFL.txt"),
  family_folder: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe("Folder name, e.g. patrick-hand"),
}, ({ font_files, licence_file, family_folder }) => {
  const cfg = loadConfig();
  if (!fs.existsSync(licence_file)) throw new Error("Licence file not found; only fonts with a licence file can be added");
  const lic = fs.readFileSync(licence_file, "utf8");
  if (!/open font license|apache license|ubuntu font licence/i.test(lic)) throw new Error("That licence doesn't look like the SIL Open Font License or Apache License; check the font is free to use commercially");
  const dir = path.join(cfg.studio_dir, "fonts", family_folder);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of font_files) {
    if (!/\.(ttf|otf)$/i.test(f)) throw new Error(`${f} isn't a .ttf or .otf file`);
    fs.copyFileSync(f, path.join(dir, path.basename(f)));
  }
  fs.copyFileSync(licence_file, path.join(dir, path.basename(licence_file)));
  return [text({ added: dir, families: new FontLibrary([dir]).families() })];
});

// ---------------- orders ----------------

tool("order_schema", "The order.yaml format as JSON Schema, plus the list of statuses.", {}, () => [text({ statuses: STATUSES, schema: zodToJsonSchema(Order, "Order") })]);

tool("order_list", "List the orders in the studio with their status.", {}, () => [text(listOrders(loadConfig()))]);

tool("order_get", "Read an order (order.yaml) and list the files in its folder.", { order_id: z.string() }, ({ order_id }) => {
  const cfg = loadConfig();
  const order = readOrder(cfg, order_id);
  const dir = orderDir(cfg, order_id);
  const files: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(path.relative(dir, p)); } };
  walk(dir);
  return [text({ folder: dir, order, files })];
});

tool("order_save", "Create or replace an order from YAML (the order.yaml format). Validates it against the products and templates, creates orders/<id>/ and writes order.yaml. Use order_add_photos for photos.", {
  yaml: z.string().describe("The whole order in YAML"),
  overwrite: z.boolean().optional().describe("Replace an existing order with the same id"),
}, ({ yaml, overwrite }) => {
  const cfg = loadConfig();
  const order = parseOrder(yaml);
  if (!overwrite && fs.existsSync(path.join(orderDir(cfg, order.id), "order.yaml"))) throw new Error(`Order ${order.id} already exists; pass overwrite to replace it`);
  const file = writeOrder(cfg, order);
  const check = validateOrder(cfg, order);
  return [text({ saved: file, ...check })];
});

tool("order_validate", "Check an order against the schema, the products, its templates' text fields and its photos.", {
  order_id: z.string().optional(),
  yaml: z.string().optional().describe("Check YAML that isn't saved yet"),
}, ({ order_id, yaml }) => {
  const cfg = loadConfig();
  if (!order_id && !yaml) throw new Error("Give order_id or yaml");
  const order = yaml ? parseOrder(yaml) : readOrder(cfg, order_id!);
  return [text(validateOrder(cfg, order))];
});

tool("order_add_photos", "Copy customer photos into the order's photos/ folder and add them to a subject in order.yaml (creating the subject if needed).", {
  order_id: z.string(),
  subject: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe("Pet's short name, e.g. biscuit"),
  files: z.array(z.string()).min(1).describe("Full paths of the photos"),
  kind: z.string().optional().describe("dog, cat, rabbit, ..."),
}, ({ order_id, subject, files, kind }) => [text(addPhotos(loadConfig(), order_id, subject, files, kind))]);

tool("order_set_status", "Move an order's status (intake, subjects-approved, created, preflight-passed, printed). Going backwards needs allow_backwards.", {
  order_id: z.string(),
  status: z.enum(STATUSES),
  note: z.string().optional(),
  allow_backwards: z.boolean().optional(),
}, ({ order_id, status, note, allow_backwards }) => [text(setStatus(loadConfig(), order_id, status, note, allow_backwards))]);

// ---------------- pets ----------------

tool("subject_prepare", "Make 2-3 styled variants of one pet from its photo with the OpenAI image edit API (paid), each with a transparent background, plus a numbered contact sheet. Style 'photo' (or no style) just cuts out the photo. Returns the files and shows the contact sheet.", {
  order_id: z.string(),
  subject: z.string(),
  photo: z.string().optional().describe("Photo path relative to the order folder; default is the subject's first photo"),
  variants: z.number().int().min(1).max(6).optional(),
  style: z.string().optional().describe("Override the subject's style for this round"),
  extra_prompt: z.string().optional().describe("Her change request for this round, in plain words"),
}, async (a) => {
  const cfg = loadConfig();
  const res = await prepareSubject(cfg, a, fonts());
  return [text(res), await look(res.contact_sheet, 1400)];
});

tool("subject_import", "Use an image she already has (e.g. made in ChatGPT) as a variant for a pet. Removes a plain background if needed.", {
  order_id: z.string(),
  subject: z.string(),
  file: z.string().describe("Full path of the image"),
}, async ({ order_id, subject, file }) => {
  const res = await importSubjectImage(loadConfig(), order_id, subject, file);
  return [text(res), await look(res.variant)];
});

tool("subject_approve", "Record her pick: copies the chosen variant to approved.png for the pet. When every pet is approved the order moves to subjects-approved.", {
  order_id: z.string(),
  subject: z.string(),
  variant: z.string().describe("Variant path relative to the order folder, e.g. subjects/biscuit/round-1/variant-2.png"),
}, ({ order_id, subject, variant }) => [text(approveSubject(loadConfig(), order_id, subject, variant))]);

tool("image_look", "Show Claude a small copy of an image file (to compare a variant with the photo, or check a preview).", {
  file: z.string(),
  max_px: z.number().int().min(200).max(1600).optional(),
}, async ({ file, max_px }) => [await look(file, max_px)]);

// ---------------- styles ----------------

tool("style_list", "List her style presets.", {}, () => [text(listStyles(loadConfig()))]);

tool("style_get", "Read a style preset (current version unless one is given).", { name: z.string(), version: z.number().int().optional() }, ({ name, version }) => [text(loadStyle(loadConfig(), name, version))]);

tool("style_save", "Create a style preset, or save a changed one as a new version (earlier versions are kept so reorders match).", {
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  label: z.string().optional(),
  prompt: z.string().optional().describe("How the pet should look, in a few visual sentences. Required for a new style."),
  example_files: z.array(z.string()).optional().describe("Full paths of 2-3 example images showing the look"),
  keep_examples: z.boolean().optional().describe("Keep the previous version's examples (default true)"),
  model: z.string().optional(),
  quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]).optional(),
  change_note: z.string().optional(),
}, (a) => [text(saveStyle(loadConfig(), a))]);

// ---------------- templates ----------------

tool("product_list", "List the product kinds (base specs): trim size, bleed, safe zone, cut route (Juliet or guillotine), sides and fold.", {}, () => [text(listBaseSpecs(loadConfig()))]);

tool("template_list", "List templates, optionally for one product kind, with their current version and preview.", { kind: z.string().optional() }, ({ kind }) => [text(listTemplates(loadConfig(), kind))]);

tool("template_get", "Read a template: its merged spec, SVG text per side and folder.", {
  kind: z.string(),
  name: z.string(),
  version: z.number().int().optional(),
}, ({ kind, name, version }) => {
  const t = loadTemplate(loadConfig(), kind, name, version);
  return [text({ dir: t.dir, version: t.version, canvas_mm: canvasMm(t.spec), spec: t.spec, svgs: t.svgs })];
});

tool("template_save", "Save a template as a new version (version 1 for a new one). Give the SVG per side as text or as files, and spec fields (anything left out comes from the product's base spec or the previous version). It is checked, and saved only if it has no errors. Set make_current once she approves the preview.", {
  kind: z.string(),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  spec: z.record(z.string(), z.unknown()).describe("Spec fields: description, slots, style, and any size overrides"),
  svgs: z.record(z.string(), z.string()).optional().describe("SVG text per side id"),
  svg_files: z.record(z.string(), z.string()).optional().describe("SVG file path per side id"),
  assets: z.array(z.string()).optional().describe("Background images the SVG refers to by file name"),
  change_note: z.string().optional(),
  make_current: z.boolean().optional(),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const { template, problems } = saveTemplateVersion(cfg, a, lib, !!a.make_current);
  if (problems.some((p) => p.level === "error")) return [text({ saved: false, problems })];
  const prev = await templatePreview(template, lib, path.join(template.dir, "preview.png"));
  return [text({ saved: true, version: template.version, current: !!a.make_current, dir: template.dir, preview: prev.file, problems, slots: prev.slots }), await look(prev.file, 1400)];
});

tool("template_set_current", "Make a saved version the one new orders use (after she approves it, or to go back).", {
  kind: z.string(),
  name: z.string(),
  version: z.number().int(),
}, ({ kind, name, version }) => {
  setCurrentVersion(loadConfig(), kind, name, version);
  return [text({ kind, name, current: version })];
});

tool("template_validate", "Check a saved template: viewBox matches the size, slots exist and sit in the safe zone, fonts are installed and licensed.", {
  kind: z.string(),
  name: z.string(),
  version: z.number().int().optional(),
}, ({ kind, name, version }) => {
  const t = loadTemplate(loadConfig(), kind, name, version);
  return [text({ version: t.version, problems: validateTemplate(t, fonts()) })];
});

tool("template_preview", "Render a template with the placeholder pet and sample text, or with an order's real pet and text, with trim (black), bleed (red), safe zone (blue) and fold (green) lines drawn on.", {
  kind: z.string(),
  name: z.string(),
  version: z.number().int().optional(),
  pet_image: z.string().optional().describe("Full path of a pet image to use instead of the placeholder"),
  text: z.record(z.string(), z.string()).optional().describe("Text by field to use instead of the samples"),
  guides: z.boolean().optional().describe("Draw the guide lines (default true)"),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const t = loadTemplate(cfg, a.kind, a.name, a.version);
  const { sampleValues } = await import("./render/compose.js");
  const values = sampleValues(t, a.pet_image ? fs.readFileSync(a.pet_image) : undefined);
  if (a.text) Object.assign(values.text, a.text);
  const out = path.join(cfg.studio_dir, "scratch", `${a.kind}-${a.name}-v${t.version}-preview.png`);
  const res = await templatePreview(t, lib, out, { values, guides: a.guides });
  return [text(res), await look(res.file, 1400)];
});

// ---------------- production ----------------

tool("order_create", "Render every item of an order at print resolution from its approved pets and templates, then lay them out: Juliet items onto transparent sticker sheets for Leonardo, guillotine items into PDFs with bleed and crop marks. Writes orders/<id>/print/ and a render report, and moves the order to 'created' when nothing failed.", {
  order_id: z.string(),
}, async ({ order_id }) => {
  const cfg = loadConfig();
  const res = await createOrder(cfg, order_id, fonts());
  const previews = [...res.juliet.flatMap((j) => j.previews), ...res.guillotine.flatMap((g) => g.previews)].slice(0, 4);
  return [text(res), ...(await Promise.all(previews.map((p) => look(p, 900))))];
});

tool("layout_sheet", "Pack loose sticker PNGs (transparent, with their white border) onto Juliet sheets, outside of an order.", {
  files: z.array(z.object({ file: z.string(), copies: z.number().int().min(1).default(1) })).min(1),
  paper: z.string().optional(),
  out_dir: z.string().describe("Folder for the sheets"),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
}, async ({ files, paper, out_dir, name }) => {
  const cfg = loadConfig();
  const pp = paperPreset(cfg, paper);
  const pieces = files.flatMap((f) => Array.from({ length: f.copies }, (_, i) => ({ file: f.file, label: `${path.basename(f.file)} #${i + 1}`, ...pieceSize(f.file, cfg.dpi) })));
  const { area, keepouts } = julietArea(cfg, pp.paper, pp.size_mm);
  const plan = packSheets(pieces, area, keepouts, cfg.juliet.gap_mm, pp.size_mm);
  const res = await writeJulietSheets(plan, cfg.dpi, out_dir, name);
  return [text({ ...res, unplaced: plan.unplaced }), ...(await Promise.all(res.previews.slice(0, 2).map((p) => look(p))))];
});

tool("preflight_order", "Check an order's print files before printing: sizes at 300 dpi, bleed, sticker edges clear for Leonardo, text fits, pets sharp enough, fonts licensed, sheets inside the cut area, PDF page sizes. Writes preflight.md and moves the order to 'preflight-passed' if all pass.", {
  order_id: z.string(),
}, async ({ order_id }) => [text(await preflightOrder(loadConfig(), order_id, fonts()))]);

tool("preflight_file", "Quick checks on any one PNG or PDF: resolution, printed size, transparent edges.", { file: z.string() }, ({ file }) => [text(preflightFile(loadConfig(), file))]);

tool("proof_make", "Make small watermarked proof images of an order's designs, trimmed to the finished size (and the front panel of a folded card), safe to send the customer.", {
  order_id: z.string(),
  watermark: z.string().optional().describe("Default PROOF"),
}, async ({ order_id, watermark }) => {
  const res = await makeProofs(loadConfig(), order_id, fonts(), { text: watermark });
  return [text(res), ...(await Promise.all(res.files.slice(0, 3).map((f) => look(f, 700))))];
});

tool("order_paths", "Resolve a path inside an order folder (for opening files to show her).", {
  order_id: z.string(),
  relative: z.string().default(""),
}, ({ order_id, relative }) => {
  const cfg = loadConfig();
  return [text(within(orderDir(cfg, order_id), relative || "."))];
});


const transport = new StdioServerTransport();
await server.connect(transport);
