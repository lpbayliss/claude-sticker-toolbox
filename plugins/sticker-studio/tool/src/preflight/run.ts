import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { type Config, page as pagePreset } from "../core/config.js";
import { orderDir, readOrder, writeOrder } from "../order/store.js";
import { statusIndex } from "../order/schema.js";
import { alphaBBox, edgeIsClear, mmToPx, pngDpi, readPngRaw, sniffKind, sniffSize } from "../raster/image.js";
import { sheetArea } from "../layout/sheet.js";
import { loadTemplate } from "../template/store.js";
import { canvasMm } from "../template/spec.js";
import type { FontLibrary } from "../text/fonts.js";
import type { CreateResult } from "../render/order.js";

export interface Check {
  ok: boolean;
  level: "fail" | "warn" | "pass";
  check: string;
  detail: string;
}

export interface PreflightResult {
  passed: boolean;
  checks: Check[];
  report: string;
}

export async function preflightOrder(cfg: Config, orderId: string, fonts: FontLibrary): Promise<PreflightResult> {
  const order = readOrder(cfg, orderId);
  const odir = orderDir(cfg, order.id);
  const checks: Check[] = [];
  const add = (level: Check["level"], check: string, detail: string) => checks.push({ ok: level !== "fail", level, check, detail });
  const reportFile = path.join(odir, "render-report.json");
  if (!fs.existsSync(reportFile)) {
    add("fail", "Files made", "No print files yet; run create first");
    return finish(cfg, order.id, checks);
  }
  const rr = JSON.parse(fs.readFileSync(reportFile, "utf8")) as CreateResult;

  for (const p of rr.problems) add("fail", "Render", p);

  // each rendered piece
  for (const piece of rr.pieces) {
    const name = path.basename(piece.file);
    if (!fs.existsSync(piece.file)) { add("fail", "Files made", `${name} is missing`); continue; }
    if (!name.startsWith(order.id)) add("fail", "File names", `${name} doesn't start with the order id`);
    const buf = fs.readFileSync(piece.file);
    const dpi = pngDpi(buf);
    if (dpi !== cfg.dpi) add("fail", "Resolution", `${name} is marked ${dpi ?? "no"} dpi, expected ${cfg.dpi}`);
    const item = order.items[piece.item - 1];
    const t = loadTemplate(cfg, item.product, item.template!, item.template_version);
    const { width, height } = sniffSize(buf);
    if (piece.cut === "straight") {
      const [cw, ch] = canvasMm(t.spec);
      const ew = mmToPx(cw, cfg.dpi), eh = mmToPx(ch, cfg.dpi);
      if (Math.abs(width - ew) > 1 || Math.abs(height - eh) > 1) add("fail", "Size", `${name} is ${width} x ${height} px; trim plus bleed at ${cfg.dpi} dpi is ${ew} x ${eh} px`);
      else add("pass", "Size", `${name}: ${t.spec.trim_mm.join(" x ")} mm plus ${t.spec.bleed_mm} mm bleed`);
    } else {
      const img = readPngRaw(piece.file);
      if (t.spec.layout === "page") add("pass", "Sheet design", `${name}: whole-page design`);
      else if (!edgeIsClear(img, 2)) add("fail", "Cut edge", `${name} has colour touching its edge, so there's no clean line to cut around`);
      else add("pass", "Cut edge", `${name}: clear all round, with a ${t.spec.border_mm} mm border`);
    }
  }

  // text and pets
  for (const s of rr.slots) {
    if (s.type === "text" && !s.empty) {
      if (s.overflow) add("fail", "Text fits", `Item ${s.item} ${s.slot}: text doesn't fit`);
      else add("pass", "Text fits", `Item ${s.item} ${s.slot}: "${(s.lines ?? []).join(" / ")}" at ${s.size_pt} pt`);
    }
    if (s.type === "subject" && s.effective_dpi !== undefined) {
      if (s.effective_dpi < 150) add("fail", "Pet sharpness", `Item ${s.item} ${s.slot}: ${s.effective_dpi} dpi, will look blurry`);
      else if (s.effective_dpi < 250) add("warn", "Pet sharpness", `Item ${s.item} ${s.slot}: ${s.effective_dpi} dpi, may look slightly soft up close`);
      else add("pass", "Pet sharpness", `Item ${s.item} ${s.slot}: ${s.effective_dpi} dpi`);
      if (s.visible_cut_edges?.length) add("fail", "Pet edges", `Item ${s.item} ${s.slot}: the picture is cut off at the ${s.visible_cut_edges.join("; ")}, and that straight cut shows`);
      else add("pass", "Pet edges", `Item ${s.item} ${s.slot}: no cut-off edge shows`);
    }
  }

  // fonts and licences
  const usedFonts = new Set<string>();
  for (const item of order.items) {
    if (!item.template) continue;
    const t = loadTemplate(cfg, item.product, item.template, item.template_version);
    for (const s of Object.values(t.spec.slots)) if (s.type === "text") usedFonts.add(`${s.font}|${s.font_style}`);
  }
  for (const key of usedFonts) {
    const [fam, style] = key.split("|");
    try {
      const f = fonts.find(fam, style);
      if (!f.licence) add("fail", "Font licence", `${fam} has no licence file beside it`);
      else add("pass", "Font licence", `${fam}: ${path.basename(f.licence)}`);
    } catch (e) {
      add("fail", "Font", (e as Error).message);
    }
  }

  // contour sheets
  for (const c of rr.contour) {
    const pp = pagePreset(cfg, c.page);
    const { area } = sheetArea(pp.page, pp.size_mm);
    for (const sheet of [...new Set(c.sheets)]) {
      const name = path.basename(sheet);
      if (!fs.existsSync(sheet)) { add("fail", "Files made", `${name} is missing`); continue; }
      const buf = fs.readFileSync(sheet);
      if (pngDpi(buf) !== cfg.dpi) add("fail", "Resolution", `${name} isn't marked ${cfg.dpi} dpi`);
      const img = readPngRaw(sheet);
      const ew = mmToPx(pp.size_mm[0], cfg.dpi), eh = mmToPx(pp.size_mm[1], cfg.dpi);
      if (Math.abs(img.width - ew) > 1 || Math.abs(img.height - eh) > 1) add("fail", "Sheet size", `${name} is ${img.width} x ${img.height} px, a ${pp.page.page} page is ${ew} x ${eh} px`);
      const box = alphaBBox(img);
      const ax = mmToPx(area.x, cfg.dpi), ay = mmToPx(area.y, cfg.dpi), aw = mmToPx(area.width, cfg.dpi), ah = mmToPx(area.height, cfg.dpi);
      if (box && (box.x < ax - 2 || box.y < ay - 2 || box.x + box.width > ax + aw + 2 || box.y + box.height > ay + ah + 2)) add("warn", "Page margins", `${name}: artwork reaches into the page margins`);
      else add("pass", "Page margins", `${name}: everything inside the margins`);
    }
  }

  // straight-cut PDFs
  for (const g of rr.straight) {
    const name = path.basename(g.pdf);
    if (!fs.existsSync(g.pdf)) { add("fail", "Files made", `${name} is missing`); continue; }
    const pdf = await PDFDocument.load(fs.readFileSync(g.pdf));
    const pp = pagePreset(cfg, g.page);
    const bad = pdf.getPages().filter((p) => {
      const { width, height } = p.getSize();
      return Math.abs(width - (pp.size_mm[0] * 72) / 25.4) > 1 || Math.abs(height - (pp.size_mm[1] * 72) / 25.4) > 1;
    });
    if (bad.length) add("fail", "Page size", `${name}: ${bad.length} page(s) aren't ${pp.page.page}`);
    else add("pass", "Page size", `${name}: ${pdf.getPageCount()} page(s), ${pp.page.page}${g.two_sided ? ", two-sided" : ""}`);
  }

  return finish(cfg, order.id, checks);
}

function finish(cfg: Config, orderId: string, checks: Check[]): PreflightResult {
  const passed = checks.every((c) => c.ok);
  const odir = orderDir(cfg, orderId);
  const icon = { pass: "PASS", warn: "WARN", fail: "FAIL" } as const;
  const md = [
    `# Preflight for ${orderId}`,
    "",
    passed ? "Result: passed. Ready to print." : "Result: failed. Fix the FAIL lines before printing.",
    "",
    ...checks.map((c) => `- ${icon[c.level]} ${c.check}: ${c.detail}`),
    "",
  ].join("\n");
  const report = path.join(odir, "preflight.md");
  fs.writeFileSync(report, md);
  if (passed) {
    const order = readOrder(cfg, orderId);
    if (statusIndex(order.status) < statusIndex("preflight-passed")) {
      order.status = "preflight-passed";
      order.history.push({ at: new Date().toISOString(), status: "preflight-passed" });
      writeOrder(cfg, order);
    }
  }
  return { passed, checks, report };
}

/** Quick checks on any single file she points at. */
export function preflightFile(cfg: Config, file: string): Check[] {
  const checks: Check[] = [];
  const add = (level: Check["level"], check: string, detail: string) => checks.push({ ok: level !== "fail", level, check, detail });
  const buf = fs.readFileSync(file);
  const kind = sniffKind(buf);
  if (kind === "png") {
    const { width, height } = sniffSize(buf);
    const dpi = pngDpi(buf);
    add(dpi === cfg.dpi ? "pass" : "warn", "Resolution", `${dpi ?? "no"} dpi marked; at ${cfg.dpi} dpi this prints ${((width / cfg.dpi) * 25.4).toFixed(1)} x ${((height / cfg.dpi) * 25.4).toFixed(1)} mm`);
    const img = readPngRaw(file);
    add(edgeIsClear(img, 2) ? "pass" : "warn", "Transparent edge", edgeIsClear(img, 2) ? "edges are clear, good for cutting around the shape" : "colour touches the edge; fine for a straight-cut piece, not for a cut-to-shape sticker");
  } else if (file.toLowerCase().endsWith(".pdf")) {
    add("pass", "PDF", `${(buf.length / 1024).toFixed(0)} KB`);
  } else {
    add("warn", "Type", `${kind} file; print files should be PNG or PDF`);
  }
  return checks;
}
