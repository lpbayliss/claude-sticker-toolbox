import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { Order, orderProblems, STATUSES, statusIndex, type Status } from "./schema.js";
import { type Config, studio } from "../core/config.js";
import { assertSegment, within } from "../core/paths.js";
import { listBaseSpecs, loadTemplate, listTemplates } from "../template/store.js";

export function orderDir(cfg: Config, id: string): string {
  return path.join(studio.orders(cfg), assertSegment(id, "order id"));
}

export function orderFile(cfg: Config, id: string): string {
  return path.join(orderDir(cfg, id), "order.yaml");
}

export function parseOrder(text: string): Order {
  const raw = YAML.parse(text);
  return Order.parse(raw);
}

export function readOrder(cfg: Config, id: string): Order {
  const f = orderFile(cfg, id);
  if (!fs.existsSync(f)) throw new Error(`No order "${id}". Orders: ${listOrders(cfg).map((o) => o.id).join(", ") || "none yet"}`);
  return parseOrder(fs.readFileSync(f, "utf8"));
}

export function writeOrder(cfg: Config, order: Order): string {
  const parsed = Order.parse(order);
  const dir = orderDir(cfg, parsed.id);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, "order.yaml");
  const doc = new YAML.Document(parsed);
  fs.writeFileSync(f, `# Order ${parsed.id}. Skills read and update this file; edit with care.\n` + doc.toString({ lineWidth: 0 }));
  return f;
}

export function listOrders(cfg: Config): { id: string; status: string; customer?: string; due?: string; items: number }[] {
  const root = studio.orders(cfg);
  const out = [];
  for (const id of fs.readdirSync(root)) {
    const f = path.join(root, id, "order.yaml");
    if (!fs.existsSync(f)) continue;
    try {
      const o = parseOrder(fs.readFileSync(f, "utf8"));
      out.push({ id: o.id, status: o.status, customer: o.customer, due: o.due, items: o.items.length });
    } catch {
      out.push({ id, status: "unreadable", items: 0 });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Full check of an order against the studio: products, templates, text fields, photos. */
export function validateOrder(cfg: Config, order: Order): { errors: string[]; warnings: string[] } {
  const errors = orderProblems(order);
  const warnings: string[] = [];
  const kinds = new Set(listBaseSpecs(cfg).map((b) => b.kind));
  const dir = orderDir(cfg, order.id);
  order.items.forEach((item, i) => {
    const label = `Item ${i + 1} (${item.product})`;
    if (!kinds.has(item.product)) { errors.push(`${label}: unknown product. Known: ${[...kinds].join(", ")}`); return; }
    if (!item.template) {
      const options = listTemplates(cfg, item.product).map((t) => t.name);
      warnings.push(`${label}: no template chosen yet${options.length ? ` (options: ${options.join(", ")})` : " and there are no templates for this product yet"}`);
      return;
    }
    let t;
    try {
      t = loadTemplate(cfg, item.product, item.template, item.template_version);
    } catch (e) {
      errors.push(`${label}: ${(e as Error).message}`);
      return;
    }
    for (const [id, slot] of Object.entries(t.spec.slots)) {
      if (slot.type === "text" && !slot.optional && !item.text[slot.field]?.trim()) errors.push(`${label}: template ${t.name} needs text "${slot.field}" (${id})`);
      if (slot.type === "art" && !slot.optional && !slot.sample && !item.art[slot.field]) warnings.push(`${label}: needs artwork "${slot.field}" before create (design-art)`);
      if (slot.type === "subject" && !t.spec.cycle_subjects && slot.subject >= item.subjects.length) errors.push(`${label}: template ${t.name} needs ${slot.subject + 1} subject(s), the item lists ${item.subjects.length}`);
    }
    if (t.spec.cycle_subjects && Object.values(t.spec.slots).some((s) => s.type === "subject") && !item.subjects.length) errors.push(`${label}: template ${t.name} needs at least one pet`);
    const used = new Set(Object.values(t.spec.slots).filter((s) => s.type === "text").map((s) => (s as { field: string }).field));
    for (const k of Object.keys(item.text)) if (!used.has(k)) warnings.push(`${label}: text "${k}" isn't used by template ${t.name}`);
  });
  for (const [name, s] of Object.entries(order.subjects)) {
    if (!s.photos.length && !s.approved) warnings.push(`Subject ${name}: no photos yet`);
    for (const p of s.photos) {
      try {
        if (!fs.existsSync(within(dir, p))) errors.push(`Subject ${name}: photo ${p} is missing from the order folder`);
      } catch {
        errors.push(`Subject ${name}: photo ${p} must be inside the order folder`);
      }
    }
  }
  return { errors, warnings };
}

/** Copy photos into orders/<id>/photos/ and return their order-relative paths. */
export function importPhotos(cfg: Config, id: string, files: string[], subject: string): string[] {
  const dir = path.join(orderDir(cfg, id), "photos");
  fs.mkdirSync(dir, { recursive: true });
  const existing = new Set(fs.readdirSync(dir));
  return files.map((src, i) => {
    if (!fs.existsSync(src)) throw new Error(`Photo not found: ${src}`);
    const ext = path.extname(src).toLowerCase() || ".jpg";
    let n = i + 1;
    let name = `${subject}-${n}${ext}`;
    while (existing.has(name)) name = `${subject}-${++n}${ext}`;
    existing.add(name);
    fs.copyFileSync(src, path.join(dir, name));
    return `photos/${name}`;
  });
}

/** Copy photos in and list them under the subject (creating the subject if it's new). */
export function addPhotos(cfg: Config, id: string, subject: string, files: string[], kind?: string): { added: string[]; subject: Order["subjects"][string] } {
  const order = readOrder(cfg, id);
  const added = importPhotos(cfg, id, files, subject);
  const s = order.subjects[subject] ?? { kind: kind ?? "pet", photos: [], keep: [] };
  if (kind) s.kind = kind;
  s.photos = [...s.photos, ...added];
  order.subjects[subject] = s;
  writeOrder(cfg, order);
  return { added, subject: s };
}

export function setStatus(cfg: Config, id: string, status: Status, note?: string, allowBackwards = false): Order {
  const o = readOrder(cfg, id);
  if (!STATUSES.includes(status)) throw new Error(`Unknown status ${status}`);
  if (!allowBackwards && statusIndex(status) < statusIndex(o.status)) {
    throw new Error(`Order is at "${o.status}"; moving back to "${status}" needs allow_backwards`);
  }
  o.status = status;
  o.history.push({ at: new Date().toISOString(), status, note });
  writeOrder(cfg, o);
  return o;
}
