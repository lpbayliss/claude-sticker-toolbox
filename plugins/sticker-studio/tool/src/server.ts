#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { loadConfig, saveConfig, PageSchema, page as pagePreset } from "./core/config.js";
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
import { sheetArea, packSheets, pieceSize, writeSheets } from "./layout/sheet.js";
import { importFromFigma, importManyFromFigma, importFigmaSvgFiles, reimportFromFigma, reimportInput, figmaReadsThisMonth } from "./template/figma.js";
import { figmaDesignKit } from "./template/figmakit.js";
import { loadTemplateFromDir } from "./template/store.js";
import { pluginRoot } from "./core/paths.js";
import { generateArt, approveArt } from "./subject/art.js";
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

async function previewAfterSave(template: import("./template/store.js").Template, problems: import("./template/store.js").Problem[], notes: string[], lib: FontLibrary, extra: Record<string, unknown>): Promise<Content[]> {
  if (problems.some((p) => p.level === "error")) return [text({ saved: false, problems, notes, ...extra })];
  const prev = await templatePreview(template, lib, path.join(template.dir, "preview.png"));
  return [text({ saved: true, version: template.version, dir: template.dir, preview: prev.file, problems, notes, slots: Object.keys(template.spec.slots), ...extra }), await look(prev.file, 1400)];
}

// ---------------- setup ----------------

tool("studio_doctor", "Check that everything the toolbox needs is in place: Node, the renderer, the studio folder, fonts, templates, styles, the OpenAI key, the Figma token and Figma reads used this month. Each check says how to fix it.", {
  check_key_online: z.boolean().optional().describe("Also ask OpenAI whether the key works (free)"),
}, async ({ check_key_online }) => [text(await doctor({ check_key_online }))]);

tool("studio_init", "Create or repair the studio folder (orders, templates, styles, fonts, archive), the config and the starter open-licence fonts. Never overwrites her files. Her templates are designed in her Figma file (design-in-figma), so no sample templates are added unless she asks for them.", {
  studio_dir: z.string().optional().describe("Where the studio folder goes; default ~/StickerStudio"),
  samples: z.boolean().optional().describe("Also copy in the bundled sample templates (only if she asks for them)"),
}, ({ studio_dir, samples }) => [text(studioInit({ studio_dir, samples }))]);

tool("studio_config_get", "Show the studio settings: folder, dpi, page presets, sheet and grid settings, image model, Figma file.", {}, () => [text(loadConfig())]);

tool("studio_page_save", "Add or update a page preset for output files (page size, description, margins).", {
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe("e.g. a4 or a3-wide-margin"),
  page: PageSchema,
  make_default: z.boolean().optional(),
}, ({ name, page, make_default }) => {
  const cfg = loadConfig();
  cfg.pages[name] = page;
  if (make_default) cfg.default_page = name;
  saveConfig(cfg);
  return [text({ saved: name, pages: Object.keys(cfg.pages), default_page: cfg.default_page })];
});

tool("studio_settings_save", "Change other studio settings. Pass only what changes.", {
  dpi: z.number().int().min(150).max(1200).optional(),
  sheet: z.object({ gap_mm: z.number() }).partial().optional(),
  grid: z.object({ crop_mark_length_mm: z.number(), crop_mark_offset_mm: z.number(), gutter: z.enum(["bleed", "shared"]) }).partial().optional(),
  openai: z.object({ model: z.string(), quality: z.enum(["auto", "low", "medium", "high", "xhigh", "max"]), size: z.string(), variants: z.number().int().min(1).max(10) }).partial().optional(),
  figma_file_url: z.string().optional().describe("Her main Figma file of templates"),
}, (a) => {
  const cfg = loadConfig();
  if (a.dpi) cfg.dpi = a.dpi;
  if (a.sheet) Object.assign(cfg.sheet, a.sheet);
  if (a.grid) Object.assign(cfg.grid, a.grid);
  if (a.openai) Object.assign(cfg.openai, a.openai);
  if (a.figma_file_url) cfg.figma.file_url = a.figma_file_url;
  saveConfig(cfg);
  return [text(loadConfig())];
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

tool("subject_prepare", "Design one pet: 2-3 variants drawn from its photo by the OpenAI image model (paid), in the chosen style and pose, each on a transparent background, plus a numbered contact sheet. Give from_variant to refine a variant she liked instead of starting again. Style 'photo' (or no style) just cuts out the photo.", {
  order_id: z.string(),
  subject: z.string(),
  photo: z.string().optional().describe("Photo path relative to the order folder; default is the subject's first photo"),
  variants: z.number().int().min(1).max(6).optional(),
  style: z.string().optional().describe("Override the subject's style for this round"),
  extra_prompt: z.string().optional().describe("Her change request for this round, in plain visual words"),
  pose: z.string().optional().describe("Pose, expression, outfit or props, e.g. 'sitting, head tilted, wearing a party hat'"),
  from_variant: z.string().optional().describe("Refine this earlier variant (path relative to the order folder)"),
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

tool("subject_approve", "Record her pick of a pet design: copies the chosen variant to approved.png for the pet. When every pet is approved the order moves to subjects-approved.", {
  order_id: z.string(),
  subject: z.string(),
  variant: z.string().describe("Variant path relative to the order folder, e.g. subjects/biscuit/round-1/variant-2.png"),
}, ({ order_id, subject, variant }) => [text(approveSubject(loadConfig(), order_id, subject, variant))]);

tool("image_look", "Show Claude a small copy of an image file (to compare a variant with the photo, or check a preview).", {
  file: z.string(),
  max_px: z.number().int().min(200).max(1600).optional(),
}, async ({ file, max_px }) => [await look(file, max_px)]);

tool("art_generate", "Design artwork for a template's art slot (a card backdrop, a scene, a sticker background): 2-3 variants from the OpenAI image model (paid), sized to the slot at the model's best resolution, with the pet and text areas kept calm. For an order item, or for a template's sample art. Give from_variant to refine one she liked. Shows a contact sheet.", {
  order_id: z.string().optional(),
  item: z.number().int().min(1).optional().describe("Item number in the order, from 1"),
  kind: z.string().optional().describe("Template kind, when making a template's sample art"),
  name: z.string().optional().describe("Template name, when making a template's sample art"),
  field: z.string().describe("The art slot's field, e.g. backdrop"),
  brief: z.string().optional().describe("What the art should be; defaults to the slot's brief"),
  extra_prompt: z.string().optional(),
  style: z.string().optional().describe("Style preset to use"),
  reference_files: z.array(z.string()).optional().describe("Her inspiration images (full paths)"),
  from_variant: z.string().optional().describe("Full path of a variant to refine"),
  variants: z.number().int().min(1).max(6).optional(),
}, async (a) => {
  const res = await generateArt(loadConfig(), a, fonts());
  return [text(res), await look(res.contact_sheet, 1400)];
});

tool("art_approve", "Record her pick of artwork for an order item's art slot.", {
  order_id: z.string(),
  item: z.number().int().min(1),
  field: z.string(),
  variant: z.string().describe("Path of the chosen image (relative to the order folder, or full path, e.g. her own artwork)"),
}, ({ order_id, item, field, variant }) => [text(approveArt(loadConfig(), order_id, item, field, variant))]);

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

tool("product_list", "List the product kinds (base specs): trim size, bleed, safe zone, cut (contour or straight), sides and fold. To design a template for one, call figma_design_kit.", {}, () => [text(listBaseSpecs(loadConfig()))]);

tool("figma_design_kit", "Start a new design (or a change) in her Figma file. Returns the exact frame sizes in Figma pixels (4 px per mm), the safe margin and fold, the fonts text slots may use, and scripts to run with the Figma connector's use_figma tool. one_call_script does a whole design in one Figma call: it sets up the template's numbered, labelled section with empty frames in the right row of her file, runs the drawing code put in place of its /* DRAW HERE */ line, checks the frames the way the import will, and returns a screenshot. place_script and check_script do those steps alone. The free Figma plan allows about 20 connector calls a month, so use one call per design.", {
  kind: z.string().describe("Product kind from product_list, e.g. greeting-card"),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).describe("Template name, lowercase with dashes, e.g. thank-you-watercolour"),
  title: z.string().describe("What it's for, as a heading: 'Thank you', 'Merry Christmas'"),
  style: z.string().describe("The look in a few words: 'Soft watercolour', 'Pop art'"),
  trim_mm: z.tuple([z.number(), z.number()]).optional().describe("Size override, e.g. [254, 178] for a 5 x 7 inch card"),
}, (a) => [text(figmaDesignKit(loadConfig(), fonts(), a))]);

tool("template_list", "List templates, optionally for one product kind, with their current version, preview and source (figma: from her Figma file; sample: a bundled example, never for a real order; svg: drawn without Figma).", { kind: z.string().optional() }, ({ kind }) => [text(listTemplates(loadConfig(), kind))]);

tool("template_get", "Read a template: its merged spec, SVG text per side and folder.", {
  kind: z.string(),
  name: z.string(),
  version: z.number().int().optional(),
}, ({ kind, name, version }) => {
  const t = loadTemplate(loadConfig(), kind, name, version);
  return [text({ dir: t.dir, version: t.version, canvas_mm: canvasMm(t.spec), spec: t.spec, svgs: t.svgs })];
});

tool("template_save", "Save a new version of a template with changed settings (slot settings, art briefs, sample art) and nothing else changed, e.g. after a Figma import. New designs and design changes are made in her Figma file instead (figma_design_kit, then figma_import); only save SVG drawn without Figma when she has explicitly asked for a template made without Figma. Spec fields left out come from the previous version; sides not given carry over. It is checked, and saved only if it has no errors.", {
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
  return previewAfterSave(template, problems, [], lib, { current: !!a.make_current });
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
  bundled_sample: z.boolean().optional().describe("Render one of the plugin's bundled samples (e.g. greeting-card/painted-backdrop) instead of her template, to prove rendering works"),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const t = a.bundled_sample ? loadTemplateFromDir(within(path.join(pluginRoot(), "sample-templates"), path.join(a.kind, a.name, "v1")), cfg) : loadTemplate(cfg, a.kind, a.name, a.version);
  const { sampleValues } = await import("./render/compose.js");
  const values = sampleValues(t, a.pet_image ? fs.readFileSync(a.pet_image) : undefined);
  if (a.text) Object.assign(values.text, a.text);
  const out = path.join(cfg.studio_dir, "scratch", `${a.kind}-${a.name}-v${t.version}-preview.png`);
  const res = await templatePreview(t, lib, out, { values, guides: a.guides });
  return [text(res), await look(res.file, 1400)];
});

tool("figma_import", "Make a template from Figma frames, one per side (e.g. a card's outside and inside). Everything drawn in the frame is kept; layers named slot-subject, slot-subject-2, slot-text-<field> and slot-art-<field> become the places for pets, the customer's words (font, size and colour come from the Figma text layer) and generated art. Uses 2 Figma API reads; for several templates use figma_import_many, which uses 2 for all of them. Check the frames with the design kit's scripts first. Saves a new version and returns a preview.", {
  kind: z.string(),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  sides: z.record(z.string(), z.string()).describe("Figma frame link per side id, from Copy link to selection"),
  spec: z.record(z.string(), z.unknown()).optional().describe("Spec fields to set: description, style, slot settings by slot id (e.g. a brief for an art slot)"),
  change_note: z.string().optional(),
  make_current: z.boolean().optional(),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const res = await importFromFigma(cfg, a, lib);
  return previewAfterSave(res.template, res.problems, res.notes, lib, { figma_reads_this_month: res.figma_reads_this_month, current: !!a.make_current });
});

tool("figma_import_many", "Import several templates from the same Figma file at once, with 2 Figma API reads in all (instead of 2 each). Each entry is a new template (kind, name, sides as frame links) or an existing Figma template to pull again after a change (kind and name only; its settings are kept). Each is checked and saved on its own; returns what was saved and any problems, with a preview of each.", {
  templates: z.array(z.object({
    kind: z.string(),
    name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    sides: z.record(z.string(), z.string()).optional().describe("Figma frame link per side id; leave out to pull an existing Figma template again"),
    spec: z.record(z.string(), z.unknown()).optional(),
    change_note: z.string().optional(),
  })).min(1),
  make_current: z.boolean().optional(),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const inputs = a.templates.map((t) => t.sides
    ? { kind: t.kind, name: t.name, sides: t.sides, spec: t.spec, change_note: t.change_note, make_current: a.make_current }
    : { ...reimportInput(cfg, t.kind, t.name, { make_current: a.make_current, change_note: t.change_note }), ...(t.spec ? { spec: { ...reimportInput(cfg, t.kind, t.name).spec, ...t.spec } } : {}) });
  const results = await importManyFromFigma(cfg, inputs, lib);
  const out: Content[] = [];
  const summary = [];
  for (const r of results) {
    const failed = r.problems.some((p) => p.level === "error");
    let preview: string | null = null;
    if (!failed) {
      preview = (await templatePreview(r.template, lib, path.join(r.template.dir, "preview.png"))).file;
      out.push(await look(preview, 1000));
    }
    summary.push({ kind: r.template.kind, name: r.template.name, saved: !failed, version: failed ? null : r.template.version, preview, problems: r.problems, notes: r.notes });
  }
  return [text({ templates: summary, figma_reads_this_month: figmaReadsThisMonth(cfg), current: !!a.make_current }), ...out];
});

tool("figma_reimport", "Pull a Figma-made template again after it changed in Figma, as a new version (2 Figma API reads; for several, use figma_import_many). Slot settings tuned earlier (minimum text size, briefs) are kept.", {
  kind: z.string(),
  name: z.string(),
  change_note: z.string().optional(),
  make_current: z.boolean().optional(),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const res = await reimportFromFigma(cfg, a.kind, a.name, lib, a);
  return previewAfterSave(res.template, res.problems, res.notes, lib, { figma_reads_this_month: res.figma_reads_this_month, current: !!a.make_current });
});

tool("figma_import_svg", "Make a template from Figma frames she exported by hand (Export > SVG with 'Include id attribute' ticked), for when the Figma token is missing or Figma's API limit is reached. Costs no Figma API reads. Slot layers must be rectangles named slot-...; set text fonts in spec.slots.", {
  kind: z.string(),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  files: z.record(z.string(), z.string()).describe("SVG file path per side id"),
  spec: z.record(z.string(), z.unknown()).optional(),
  change_note: z.string().optional(),
  make_current: z.boolean().optional(),
}, async (a) => {
  const cfg = loadConfig();
  const lib = fonts();
  const res = await importFigmaSvgFiles(cfg, a, lib);
  return previewAfterSave(res.template, res.problems, res.notes, lib, { current: !!a.make_current });
});

// ---------------- production ----------------

tool("order_create", "Render every item of an order at full print resolution from its approved pets, approved art and templates, and lay the results out as finished files: contour-cut pieces (stickers, shaped bookmarks) as transparent PNG sheets with a cut border in print/contour, straight-cut pieces (cards, postcards, bookmarks) as PDFs with bleed and crop marks in print/straight. Moves the order to 'created' when nothing failed.", {
  order_id: z.string(),
}, async ({ order_id }) => {
  const cfg = loadConfig();
  const res = await createOrder(cfg, order_id, fonts());
  const previews = [...res.contour.flatMap((c) => c.previews), ...res.straight.flatMap((g) => g.previews)].slice(0, 4);
  return [text(res), ...(await Promise.all(previews.map((p) => look(p, 900))))];
});

tool("layout_sheet", "Pack loose transparent PNGs (stickers with their cut border) onto page-size sheets, outside of an order.", {
  files: z.array(z.object({ file: z.string(), copies: z.number().int().min(1).default(1) })).min(1),
  page: z.string().optional().describe("Page preset; default is the studio default"),
  out_dir: z.string().describe("Folder for the sheets"),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
}, async ({ files, page, out_dir, name }) => {
  const cfg = loadConfig();
  const pp = pagePreset(cfg, page);
  const pieces = files.flatMap((f) => Array.from({ length: f.copies }, (_, i) => ({ file: f.file, label: `${path.basename(f.file)} #${i + 1}`, ...pieceSize(f.file, cfg.dpi) })));
  const { area, keepouts } = sheetArea(pp.page, pp.size_mm);
  const plan = packSheets(pieces, area, keepouts, cfg.sheet.gap_mm, pp.size_mm);
  const res = await writeSheets(plan, cfg.dpi, out_dir, name);
  return [text({ ...res, unplaced: plan.unplaced }), ...(await Promise.all(res.previews.slice(0, 2).map((p) => look(p))))];
});

tool("preflight_order", "Check an order's finished files: sizes at 300 dpi, bleed, clear edges around contour-cut pieces, text fits, pets and art sharp enough, fonts licensed, sheets inside the page margins, PDF page sizes. Writes preflight.md and moves the order to 'preflight-passed' if all pass.", {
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
