import fs from "node:fs";
import path from "node:path";
import { type Config, paper as paperPreset } from "../core/config.js";
import { within } from "../core/paths.js";
import { orderDir, readOrder, validateOrder, writeOrder } from "../order/store.js";
import { statusIndex } from "../order/schema.js";
import { loadTemplate, type Template } from "../template/store.js";
import { renderSide, type FillValues, type SlotReport } from "./compose.js";
import { writePng } from "../raster/image.js";
import { julietArea, packSheets, pieceSize, writeJulietSheets } from "../layout/juliet.js";
import { imposeGuillotine, type GuillotineJob } from "../layout/guillotine.js";
import type { FontLibrary } from "../text/fonts.js";

export interface RenderedPiece {
  item: number;
  label: string;
  side: string;
  file: string;
  copies: number;
  cut: "juliet" | "guillotine";
  size_mm: [number, number];
}

export interface CreateResult {
  order_id: string;
  pieces: RenderedPiece[];
  juliet: { paper: string; sheets: string[]; previews: string[]; unplaced: string[] }[];
  guillotine: { item: number; label: string; paper: string; pdf: string; previews: string[]; sheets_to_print: number; two_sided: boolean; per_page: number }[];
  slots: (SlotReport & { item: number; label: string })[];
  problems: string[];
  summary: string;
  report: string;
}

function julietPaperFor(cfg: Config, t: Template, item: { paper?: string }): string {
  return item.paper ?? t.spec.default_paper ?? (cfg.papers["a4-sticker"] ? "a4-sticker" : cfg.default_paper);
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
  const guillotine: CreateResult["guillotine"] = [];
  const julietByPaper = new Map<string, { file: string; label: string; width_mm: number; height_mm: number }[]>();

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
    const groups: { label: string; values: FillValues }[] = [];
    if (t.spec.repeat === "per-subject") {
      for (const s of item.subjects) groups.push({ label: `${item.product} ${s}`, values: { subjects: [approvedImage(s)], text: item.text } });
    } else {
      groups.push({ label: `${item.product}${item.subjects.length ? ` (${item.subjects.join(", ")})` : ""}`, values: { subjects: needsSubjects ? item.subjects.map(approvedImage) : [], text: item.text } });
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
        }
      }
      if (t.spec.cut === "juliet") {
        const paperName = julietPaperFor(cfg, t, item);
        const list = julietByPaper.get(paperName) ?? [];
        for (const f of Object.values(sideFiles)) {
          const size = pieceSize(f, cfg.dpi);
          for (let c = 0; c < item.quantity; c++) list.push({ file: f, label: `${g.label} #${c + 1}`, ...size });
        }
        julietByPaper.set(paperName, list);
      } else {
        const paperName = item.paper ?? t.spec.default_paper ?? cfg.default_paper;
        const pp = paperPreset(cfg, paperName);
        const ids = t.spec.sides.map((s) => s.id);
        const job: GuillotineJob = {
          label: g.label,
          trim_mm: t.spec.trim_mm,
          bleed_mm: t.spec.bleed_mm,
          front: sideFiles[ids[0]],
          back: ids[1] ? sideFiles[ids[1]] : undefined,
          duplex: t.spec.duplex ?? "long-edge",
          quantity: item.quantity,
        };
        if (ids.length > 2) problems.push(`Item ${n}: template has ${ids.length} sides; only the first two are imposed`);
        const res = await imposeGuillotine(cfg, pp.paper, pp.size_mm, job, path.join(printDir, "guillotine"), tag);
        guillotine.push({ item: n, label: g.label, paper: paperName, pdf: res.pdf, previews: res.previews, sheets_to_print: res.sheets_to_print, two_sided: res.two_sided, per_page: res.grid.per_page });
      }
    }
  }

  const juliet: CreateResult["juliet"] = [];
  for (const [paperName, list] of julietByPaper) {
    const pp = paperPreset(cfg, paperName);
    const { area, keepouts } = julietArea(cfg, pp.paper, pp.size_mm);
    const plan = packSheets(list, area, keepouts, cfg.juliet.gap_mm, pp.size_mm);
    const res = await writeJulietSheets(plan, cfg.dpi, path.join(printDir, "juliet"), `${order.id}-${paperName}`);
    juliet.push({ paper: paperName, sheets: res.sheets, previews: res.previews, unplaced: plan.unplaced });
    for (const u of plan.unplaced) problems.push(`Couldn't fit ${u} on ${paperName}`);
  }

  const lines: string[] = [];
  for (const j of juliet) lines.push(`Juliet: ${j.sheets.length} sheet${j.sheets.length === 1 ? "" : "s"} on ${cfg.papers[j.paper]?.description || j.paper}, opened in Leonardo for print and cut.`);
  for (const g of guillotine) lines.push(`Guillotine: ${g.label}, ${g.sheets_to_print} sheet${g.sheets_to_print === 1 ? "" : "s"} of ${cfg.papers[g.paper]?.description || g.paper}${g.two_sided ? ", printed two-sided" : ""}, ${g.per_page} per sheet.`);
  const summary = lines.join("\n");

  const report = path.join(odir, "render-report.json");
  fs.writeFileSync(report, JSON.stringify({ created_at: new Date().toISOString(), pieces, juliet, guillotine, slots, problems, summary }, null, 2) + "\n");

  if (!problems.length && statusIndex(order.status) < statusIndex("created")) {
    order.status = "created";
    order.history.push({ at: new Date().toISOString(), status: "created", note: summary.replace(/\n/g, " ") });
  }
  writeOrder(cfg, order);
  return { order_id: order.id, pieces, juliet, guillotine, slots, problems, summary, report };
}
