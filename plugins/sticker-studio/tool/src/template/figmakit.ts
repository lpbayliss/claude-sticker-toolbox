/**
 * What Claude needs to draw a template in her Figma file with the Figma connector: the exact frame
 * sizes, safe zone and fold in Figma pixels, the fonts the studio has, and scripts for use_figma: one
 * sets up the template's numbered, labelled section, one checks the frames before importing, and a
 * combined one does both around her drawing code, so a whole design takes a single Figma call (the
 * free Figma plan allows only about 20 connector calls a month).
 */
import fs from "node:fs";
import path from "node:path";
import { type Config } from "../core/config.js";
import { pluginRoot } from "../core/paths.js";
import type { FontLibrary } from "../text/fonts.js";
import { loadBaseSpec } from "./store.js";
import { canvasMm } from "./spec.js";
import { parseFigmaUrl } from "./figma.js";

/** Figma pixels per millimetre for frames Claude draws: enough detail, easy numbers. */
export const FIGMA_PX_PER_MM = 4;

export interface DesignKitInput {
  kind: string;
  /** Template name, lowercase with dashes, e.g. thank-you-watercolour. */
  name: string;
  /** What it's for, as a heading: "Thank you", "Merry Christmas", "Pet portrait stickers". */
  title: string;
  /** The look in a few words: "Soft watercolour", "Pop art". */
  style: string;
  /** Optional size override, e.g. [254, 178] for a 5 x 7 inch card. */
  trim_mm?: [number, number];
}

/** A script from figma-scripts/ with its config filled in, wrapped so its result lands in a variable. */
function wrapped(file: string, variable: string, config: unknown): string {
  const src = fs.readFileSync(path.join(pluginRoot(), "figma-scripts", file), "utf8").replace("__CONFIG__", JSON.stringify(config));
  return `const ${variable} = await (async () => {\n${src}\n})();\n`;
}

export const DRAW_MARKER = "/* DRAW HERE */";

export function figmaDesignKit(cfg: Config, fonts: FontLibrary, input: DesignKitInput) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(input.name)) throw new Error("The template name must be lowercase letters, numbers and dashes, e.g. thank-you-watercolour");
  const base = { ...loadBaseSpec(input.kind, cfg), ...(input.trim_mm ? { trim_mm: input.trim_mm } : {}) };
  const u = FIGMA_PX_PER_MM;
  const [cw, ch] = canvasMm(base);
  const w = Math.round(cw * u), h = Math.round(ch * u);
  const bleed = Math.round(base.bleed_mm * u);
  const safe = Math.round((base.bleed_mm + base.safe_mm) * u);
  const fold = base.fold && base.fold.axis === "x" ? Math.round((base.bleed_mm + base.fold.at_mm) * u) : null;
  const panels = (id: string): string[] | undefined => {
    if (fold == null) return undefined;
    if (id === "outside") return ["back", "front"];
    if (id === "inside") return ["left", "right (message)"];
    return ["left", "right"];
  };
  const sides = base.sides.map((s) => ({ id: s.id, label: s.label ?? s.id, w, h, panels: panels(s.id) }));
  const fontMap = Object.fromEntries(fonts.families().filter((f) => f.licensed).map((f) => [f.family, f.styles]));
  let fileKey = "";
  if (cfg.figma?.file_url) { try { fileKey = parseFigmaUrl(cfg.figma.file_url).file_key; } catch { /* ignore */ } }
  const sizeLabel = base.cut === "contour"
    ? `${w} × ${h} px  ·  ${cw} × ${ch} mm, cut to shape (no bleed)`
    : `${w} × ${h} px  ·  ${cw} × ${ch} mm incl. ${base.bleed_mm} mm bleed`;
  const common = { kind: input.kind, name: input.name, cut: base.cut, sides, safe_px: base.cut === "contour" ? Math.round(base.safe_mm * u) : safe, fold_px: fold, file_key: fileKey };
  const place = wrapped("place.js", "placed", { ...common, title: input.title, style: input.style, product_label: base.label, size_label: sizeLabel });
  const check = wrapped("check.js", "checked", { ...common, fonts: fontMap });
  return {
    figma_file: cfg.figma?.file_url ?? null,
    product: base.label,
    px_per_mm: u,
    frames: sides.map((s) => ({ side: s.id, name: `${input.name} / ${s.id}`, width_px: s.w, height_px: s.h, what_it_is: s.label })),
    bleed_px: base.cut === "contour" ? 0 : bleed,
    safe_margin_px: common.safe_px,
    fold_x_px: fold,
    cut: base.cut,
    rules: [
      base.cut === "contour"
        ? "Cut to shape: leave the frame without a fill; the cut follows everything drawn, with a border added around it."
        : `Colour runs to the frame edge (the outer ${bleed} px is bleed, trimmed off). Words and faces stay ${safe} px in from the frame edge (the blue layout grid).`,
      ...(fold != null ? [`The fold is at x = ${fold} px. Outside: back panel on the left, front panel on the right. Inside: the message usually goes on the right panel. Nothing important across the fold.`] : []),
      "Name the layers that change per order: slot-subject (the pet; slot-subject-2... for more), slot-text-<field> (the customer's words: a Fixed size text layer in a studio font, with sample text), slot-art-<field> (art generated per order). Everything else is kept as drawn, in layer order.",
      "For a head-and-shoulders pet photo on a card or postcard, put the slot-subject box's bottom edge on the frame's bottom edge.",
      "Draw only inside the frames; labels and notes go outside them.",
    ],
    fonts_for_text_slots: fontMap,
    one_call_script: `${place}\n// Draw the design here. The frames: ${sides.map((sd) => `placed.frames[${JSON.stringify(sd.id)}]`).join(", ")} (ids; get each with figma.getNodeByIdAsync).\n${DRAW_MARKER}\n\n${check}return { placed, checked };\n`,
    place_script: `${place}return placed;\n`,
    check_script: `${check}return checked;\n`,
  };
}
