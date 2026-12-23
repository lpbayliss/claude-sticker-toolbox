import { z } from "zod";

export const STATUSES = ["intake", "subjects-approved", "created", "preflight-passed", "printed"] as const;
export type Status = (typeof STATUSES)[number];

export const Item = z.object({
  /** Template kind, e.g. greeting-card, sticker-sheet. */
  product: z.string(),
  /** Template name; optional so a vague order still parses (intake suggests one). */
  template: z.string().optional(),
  /** Set by create: the template version used, so a reorder looks the same. */
  template_version: z.number().int().optional(),
  quantity: z.number().int().min(1).default(1),
  theme: z.string().optional(),
  subjects: z.array(z.string()).default([]),
  /** Exactly as the customer wrote it. Set as real type, never drawn by the image model. */
  text: z.record(z.string(), z.string()).default({}),
  /** Generated artwork (backdrops, scenes) by the template's art field, path relative to the order folder. Set by art_approve. */
  art: z.record(z.string(), z.string()).default({}),
  /** Page preset name from config; defaults to the template's or the studio default. */
  page: z.string().optional(),
  notes: z.string().optional(),
});
export type Item = z.infer<typeof Item>;

export const Subject = z.object({
  kind: z.string().default("pet"),
  /** Paths relative to the order folder. */
  photos: z.array(z.string()).default([]),
  /** Details the likeness must keep. */
  keep: z.array(z.string()).default([]),
  /** How to draw it: pose, expression, outfit, props, e.g. "sitting, head tilted, wearing a party hat". */
  pose: z.string().optional(),
  /** Style preset name, or "photo" to use the cut-out photo as is. */
  style: z.string().optional(),
  /** Set by prep-subject once she picks a variant: path relative to the order folder. */
  approved: z.string().optional(),
  notes: z.string().optional(),
});
export type Subject = z.infer<typeof Subject>;

export const Order = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "use lowercase words joined by dashes, e.g. 2026-12-23-smith-birthday"),
  customer: z.string().optional(),
  source: z.string().optional(),
  due: z.union([z.string(), z.date()]).transform((d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d)).optional(),
  items: z.array(Item).min(1),
  subjects: z.record(z.string().regex(/^[a-z0-9][a-z0-9-]*$/), Subject).default({}),
  status: z.enum(STATUSES).default("intake"),
  /** Whether she sends the customer a proof before printing. */
  send_proof: z.boolean().optional(),
  notes: z.string().optional(),
  history: z.array(z.object({ at: z.string(), status: z.string(), note: z.string().optional() })).default([]),
});
export type Order = z.infer<typeof Order>;

/** Cross-field checks Zod can't express on its own. Returns human-readable problems. */
export function orderProblems(o: Order): string[] {
  const out: string[] = [];
  o.items.forEach((item, i) => {
    for (const s of item.subjects) if (!o.subjects[s]) out.push(`Item ${i + 1} (${item.product}) uses subject "${s}", which isn't listed under subjects`);
  });
  return out;
}

export function statusIndex(s: Status): number {
  return STATUSES.indexOf(s);
}
