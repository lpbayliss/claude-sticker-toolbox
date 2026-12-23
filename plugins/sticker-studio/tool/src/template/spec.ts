import { z } from "zod";

export const SubjectSlot = z.object({
  type: z.literal("subject"),
  /** Which of the item's subjects goes here (0 = first). */
  subject: z.number().int().min(0).default(0),
  fit: z.enum(["contain", "cover"]).default("contain"),
  align: z.enum(["center", "top", "bottom"]).default("center"),
  /** Subject may run into the bleed (backgrounds); otherwise it must sit in the safe zone. */
  allow_bleed: z.boolean().default(false),
});

export const TextSlot = z.object({
  type: z.literal("text"),
  /** Key in the order item's text map, e.g. "front" or "inside". */
  field: z.string(),
  font: z.string(),
  font_style: z.string().default("Regular"),
  size_pt: z.number().positive(),
  min_size_pt: z.number().positive().optional(),
  color: z.string().default("#222222"),
  align: z.enum(["start", "middle", "end"]).default("middle"),
  valign: z.enum(["top", "middle", "bottom"]).default("middle"),
  max_lines: z.number().int().min(1).default(2),
  line_height: z.number().positive().default(1.15),
  uppercase: z.boolean().default(false),
  letter_spacing_em: z.number().default(0),
  /** If true, an empty value is fine and the slot is left blank. */
  optional: z.boolean().default(false),
  /** Placeholder used for test renders and previews. */
  sample: z.string().optional(),
});

export const ArtSlot = z.object({
  type: z.literal("art"),
  /** Key in the order item's art map, e.g. "backdrop". */
  field: z.string(),
  fit: z.enum(["contain", "cover"]).default("cover"),
  align: z.enum(["center", "top", "bottom"]).default("center"),
  allow_bleed: z.boolean().default(true),
  /** What the artwork should be, used when generating it, e.g. "soft watercolour confetti border, clear centre for the pet". */
  brief: z.string().default(""),
  /** Image in the template folder used for previews and when an order has no art of its own. */
  sample: z.string().optional(),
  /** Leave blank if the order has no art and there's no sample. */
  optional: z.boolean().default(false),
});

export const Slot = z.discriminatedUnion("type", [SubjectSlot, TextSlot, ArtSlot]);
export type Slot = z.infer<typeof Slot>;
export type TextSlotT = z.infer<typeof TextSlot>;
export type SubjectSlotT = z.infer<typeof SubjectSlot>;
export type ArtSlotT = z.infer<typeof ArtSlot>;


/** The product rules shared by every template of a kind (base-specs/<kind>.json). */
export const BaseSpec = z.object({
  kind: z.string(),
  label: z.string(),
  trim_mm: z.tuple([z.number().positive(), z.number().positive()]),
  bleed_mm: z.number().min(0),
  safe_mm: z.number().min(0),
  /** contour: cut around the shape (transparent PNG with a border). straight: cut on straight lines (PDF with bleed and crop marks). */
  cut: z.enum(["contour", "straight"]),
  /** contour: solid border added around the shape so the cut line is smooth. */
  border_mm: z.number().min(0).default(0),
  border_color: z.string().default("#ffffff"),
  border_smooth_mm: z.number().min(0).default(1.5),
  /** sticker-sheet: one sticker per subject, `quantity` copies of each. */
  repeat: z.enum(["per-item", "per-subject"]).default("per-item"),
  /** pack: pieces are packed onto pages. page: the design is already a whole page (a sheet designed in Figma). */
  layout: z.enum(["pack", "page"]).default("pack"),
  /** Fill subject slots by going round the item's pets again (slot 4 with 3 pets gets the first pet). */
  cycle_subjects: z.boolean().default(false),
  sides: z.array(z.object({ id: z.string(), file: z.string(), label: z.string().optional() })).min(1),
  fold: z.object({ axis: z.enum(["x", "y"]), at_mm: z.number() }).optional(),
  duplex: z.enum(["long-edge", "short-edge"]).optional(),
  default_page: z.string().optional(),
  notes: z.string().optional(),
});
export type BaseSpec = z.infer<typeof BaseSpec>;

export const TemplateSpec = BaseSpec.extend({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "use lowercase words joined by dashes"),
  label: z.string().optional(),
  version: z.number().int().min(1).default(1),
  description: z.string().default(""),
  /** Style preset used for the pets on this template, if it has a usual one. */
  style: z.string().optional(),
  slots: z.record(z.string().regex(/^slot-[a-z0-9-]+$/), Slot),
  /** SVG units per millimetre. 1 for templates drawn in mm; Figma frames keep their own pixel units. */
  units_per_mm: z.number().positive().default(1),
  /** Where the design came from in Figma, so it can be pulled again after a change. */
  figma: z
    .object({
      file_key: z.string(),
      nodes: z.record(z.string(), z.string()),
      file_name: z.string().optional(),
      last_modified: z.string().optional(),
      imported_at: z.string().optional(),
    })
    .optional(),
  created_at: z.string().optional(),
  change_note: z.string().optional(),
});
export type TemplateSpec = z.infer<typeof TemplateSpec>;

export function canvasMm(spec: Pick<BaseSpec, "trim_mm" | "bleed_mm">): [number, number] {
  return [spec.trim_mm[0] + 2 * spec.bleed_mm, spec.trim_mm[1] + 2 * spec.bleed_mm];
}
