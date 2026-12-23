import fs from "node:fs";
import path from "node:path";
import { type Config, page as pagePreset } from "../core/config.js";
import { within } from "../core/paths.js";
import { orderDir, readOrder, validateOrder, writeOrder } from "../order/store.js";
import { statusIndex } from "../order/schema.js";
import { loadTemplate, type Template } from "../template/store.js";
import { renderSide, type FillValues, type SlotReport } from "./compose.js";
import { writePng } from "../raster/image.js";
import { sheetArea, packSheets, pieceSize, writeSheets } from "../layout/sheet.js";
import { imposeGrid, type GridJob } from "../layout/grid.js";
import type { FontLibrary } from "../text/fonts.js";

export interface RenderedPiece {
  item: number;
  label: string;
  side: string;
  file: string;
  copies: number;
  cut: "contour" | "straight";
  size_mm: [number, number];
}

export interface CreateResult {
  order_id: string;
  pieces: RenderedPiece[];
  contour: { page: string; sheets: string[]; previews: string[]; unplaced: string[] }[];
  straight: { item: number; label: string; page: string; pdf: string; previews: string[]; sheets_to_print: number; two_sided: boolean; per_page: number }[];
  slots: (SlotReport & { item: number; label: string })[];
  problems: string[];
  summary: string;
  report: string;
}

function pageFor(cfg: Config, t: Template, item: { page?: string }): string {
  return item.page ?? t.spec.default_page ?? cfg.default_page;
}

export async function createOrder(cfg: Config, orderId: string, fonts: FontLibrary): Promise<CreateResult> {
  const order = readOrder(cfg, orderId);
  const { errors } = validateOrder(cfg, order);
  if (errors.length) throw new Error(`The order isn't ready:\n- ${errors.join("\n- ")}`);
  const odir = orderDir(cfg, order.id);
  const printDir = path.join(odir, "print");
  const renderDir = path.join(odir, "render");
  fs.rmSync(printDir, { recursive: true, force: true });
  fs.rmSync(renderDir, { recursive: true, force: true });
  fs.mkdirSync(renderDir, { recursive: true });

  const pieces: RenderedPiece[] = [];
  const slots: CreateResult["slots"] = [];
  const problems: string[] = [];
  const straight: CreateResult["straight"] = [];
  const contourByPage = new Map<string, { file: string; label: string; width_mm: number; height_mm: number }[]>();
  const wholePages: { page: string; file: string; label: string; copies: number }[] = [];

  const approvedImage = (name: string): Uint8Array => {
    const s = order.subjects[name];
    if (!s?.approved) throw new Error(`Subject ${name} has no approved image yet. Run prep-subject and pick a variant first.`);
    return fs.readFileSync(within(odir, s.approved));
  };

  for (const [idx, item] of order.items.entries()) {
    const n = idx + 1;
    if (!item.template) throw new Error(`Item ${n} (${item.product}) has no template yet`);
    const t = loadTemplate(cfg, item.product, item.template, item.template_version);
    item.template_version = t.version;
    const needsSubjects = Object.values(t.spec.slots).some((s) => s.type === "subject");
    const art: Record<string, Uint8Array> = {};
    for (const [field, rel] of Object.entries(item.art)) art[field] = fs.readFileSync(within(odir, rel));
    const groups: { label: string; values: FillValues }[] = [];
    if (t.spec.repeat === "per-subject") {
      for (const s of item.subjects) groups.push({ label: `${item.product} ${s}`, values: { subjects: [approvedImage(s)], text: item.text, art } });
    } else {
      groups.push({ label: `${item.product}${item.subjects.length ? ` (${item.subjects.join(", ")})` : ""}`, values: { subjects: needsSubjects ? item.subjects.map(approvedImage) : [], text: item.text, art } });
    }

    for (const [gi, g] of groups.entries()) {
      const tag = `${order.id}-item${n}${groups.length > 1 ? `-${gi + 1}` : ""}-${item.product}`;
      const sideFiles: Record<string, string> = {};
      for (const side of t.spec.sides) {
        const r = await renderSide(t, side.id, g.values, fonts, cfg.dpi);
        const file = path.join(renderDir, `${tag}-${side.id}.png`);
        writePng(file, r.image, cfg.dpi);
        sideFiles[side.id] = file;
        pieces.push({ item: n, label: g.label, side: side.id, file, copies: item.quantity, cut: t.spec.cut, size_mm: r.size_mm });
        for (const s of r.slots) {
          slots.push({ ...s, item: n, label: g.label });
          if (s.overflow) problems.push(`Item ${n}: the text in ${s.slot} doesn't fit, even at ${s.size_pt} pt`);
          if (s.effective_dpi !== undefined && s.effective_dpi < 150) problems.push(`Item ${n}: the pet in ${s.slot} prints at only ${s.effective_dpi} dpi and will look blurry`);
          for (const e of s.visible_cut_edges ?? []) problems.push(`Item ${n} (${side.id}): the pet's picture is cut off at the ${e}, so the straight cut shows; move the ${s.slot} slot in the template so that edge reaches the canvas edge`);
        }
      }
      if (t.spec.cut === "contour" && t.spec.layout === "page") {
        for (const f of Object.values(sideFiles)) wholePages.push({ page: pageFor(cfg, t, item), file: f, label: g.label, copies: item.quantity });
      } else if (t.spec.cut === "contour") {
        const pageName = pageFor(cfg, t, item);
        const list = contourByPage.get(pageName) ?? [];
        for (const f of Object.values(sideFiles)) {
          const size = pieceSize(f, cfg.dpi);
          for (let c = 0; c < item.quantity; c++) list.push({ file: f, label: `${g.label} #${c + 1}`, ...size });
        }
        contourByPage.set(pageName, list);
      } else {
        const pageName = pageFor(cfg, t, item);
        const pp = pagePreset(cfg, pageName);
        const ids = t.spec.sides.map((s) => s.id);
        const job: GridJob = {
          label: g.label,
          trim_mm: t.spec.trim_mm,
          bleed_mm: t.spec.bleed_mm,
          front: sideFiles[ids[0]],
          back: ids[1] ? sideFiles[ids[1]] : undefined,
          duplex: t.spec.duplex ?? "long-edge",
          quantity: item.quantity,
        };
        if (ids.length > 2) problems.push(`Item ${n}: template has ${ids.length} sides; only the first two are laid out`);
        const res = await imposeGrid(cfg, pp.page, pp.size_mm, job, path.join(printDir, "straight"), tag);
        straight.push({ item: n, label: g.label, page: pageName, pdf: res.pdf, previews: res.previews, sheets_to_print: res.sheets_to_print, two_sided: res.two_sided, per_page: res.grid.per_page });
      }
    }
  }

  const contour: CreateResult["contour"] = [];
  for (const [pageName, list] of contourByPage) {
    const pp = pagePreset(cfg, pageName);
    const { area, keepouts } = sheetArea(pp.page, pp.size_mm);
    const plan = packSheets(list, area, keepouts, cfg.sheet.gap_mm, pp.size_mm);
    const res = await writeSheets(plan, cfg.dpi, path.join(printDir, "contour"), `${order.id}-${pageName}`);
    contour.push({ page: pageName, sheets: res.sheets, previews: res.previews, unplaced: plan.unplaced });
    for (const u of plan.unplaced) problems.push(`Couldn't fit ${u} on ${pageName}`);
  }
  // designs that are already a whole sheet: one file per copy needed
  for (const w of wholePages) {
    const outDir = path.join(printDir, "contour");
    fs.mkdirSync(path.join(outDir, "previews"), { recursive: true });
    const base = path.basename(w.file, ".png");
    const out = path.join(outDir, `${base}-sheet.png`);
    fs.copyFileSync(w.file, out);
    const prev = path.join(outDir, "previews", `${base}-sheet-preview.png`);
    const { resize, readPngRaw } = await import("../raster/image.js");
    writePng(prev, await resize(readPngRaw(w.file), 900));
    const existing = contour.find((c) => c.page === w.page && c.sheets.includes(out));
    if (!existing) contour.push({ page: w.page, sheets: Array(w.copies).fill(out), previews: [prev], unplaced: [] });
  }

  const lines: string[] = [];
  const pageLabel = (name: string) => cfg.pages[name]?.description || name;
  for (const c of contour) lines.push(`Cut to shape: ${c.sheets.length} sheet${c.sheets.length === 1 ? "" : "s"} (${pageLabel(c.page)}) in print/contour, transparent PNGs with a cut border.`);
  for (const g of straight) lines.push(`Straight cut: ${g.label}, ${g.sheets_to_print} sheet${g.sheets_to_print === 1 ? "" : "s"} (${pageLabel(g.page)}) in print/straight${g.two_sided ? ", two-sided" : ""}, ${g.per_page} per sheet, with crop marks.`);
  const summary = lines.join("\n");

  const report = path.join(odir, "render-report.json");
  fs.writeFileSync(report, JSON.stringify({ created_at: new Date().toISOString(), pieces, contour, straight, slots, problems, summary }, null, 2) + "\n");

  if (!problems.length && statusIndex(order.status) < statusIndex("created")) {
    order.status = "created";
    order.history.push({ at: new Date().toISOString(), status: "created", note: summary.replace(/\n/g, " ") });
  }
  writeOrder(cfg, order);
  return { order_id: order.id, pieces, contour, straight, slots, problems, summary, report };
}
