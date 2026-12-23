import fs from "node:fs";
import path from "node:path";
import { type Config } from "../core/config.js";
import { getSecret } from "../core/secrets.js";
import { within } from "../core/paths.js";
import { orderDir, readOrder, writeOrder } from "../order/store.js";
import { loadStyle } from "../style/store.js";
import { decodeImage, encodePng, hasTransparency, removePlainBackground, sniffSize, toReadableImage, trimToContent, writePng, dataUri, type RGBA } from "../raster/image.js";
import { renderSvg } from "../raster/resvg.js";
import { falImage, openaiEdit } from "./apis.js";
import type { FontLibrary } from "../text/fonts.js";
import { statusIndex } from "../order/schema.js";

export interface PrepareInput {
  order_id: string;
  subject: string;
  /** Photo to use, relative to the order folder. Defaults to the subject's first photo. */
  photo?: string;
  variants?: number;
  /** Override the subject's style for this round. */
  style?: string;
  /** Extra words for this round, e.g. "make the ears floppier". */
  extra_prompt?: string;
  /** Pose, expression, outfit or props for this round; defaults to the subject's pose. */
  pose?: string;
  /** Refine an earlier variant (path relative to the order folder) instead of starting from the photo alone. */
  from_variant?: string;
}

export interface PrepareResult {
  round: number;
  variants: string[];
  contact_sheet: string;
  notes: string[];
}

function subjectDir(cfg: Config, orderId: string, subject: string) {
  return path.join(orderDir(cfg, orderId), "subjects", subject);
}

function nextRound(dir: string): number {
  if (!fs.existsSync(dir)) return 1;
  const rounds = fs.readdirSync(dir).map((d) => /^round-(\d+)$/.exec(d)?.[1]).filter(Boolean).map(Number);
  return (rounds.length ? Math.max(...rounds) : 0) + 1;
}

async function shrinkForUpload(buf: Uint8Array, maxEdge = 2048): Promise<Uint8Array> {
  const { width, height } = sniffSize(buf);
  if (Math.max(width, height) <= maxEdge && buf.length < 8_000_000) return buf;
  return encodePng(await decodeImage(buf, maxEdge));
}

/** Make sure the image has a clear background; returns the image and a note about how. */
async function ensureCutout(cfg: Config, img: RGBA, orderId: string): Promise<{ img: RGBA; note?: string }> {
  if (hasTransparency(img)) return { img };
  if (getSecret("fal")) {
    try {
      const out = await falImage(cfg, cfg.fal.cutout_endpoint, encodePng(img), {}, orderId);
      return { img: await decodeImage(out), note: "background removed with fal" };
    } catch (e) {
      // fall through to the local method
      const local = removePlainBackground(img);
      if (local) return { img: local, note: `fal cut-out failed (${(e as Error).message}); used the plain-background method` };
    }
  }
  const local = removePlainBackground(img);
  if (local) return { img: local, note: "background removed with the plain-background method; check the edges" };
  return { img, note: "the image still has a background (it isn't plain enough to remove here); check it before using it on a sticker" };
}

export function buildPrompt(kind: string, stylePrompt: string, keep: string[], extra?: string, hasStyleRefs = false, pose?: string, refining = false): string {
  const lines = refining
    ? [
        `Edit the first image, an illustration of a ${kind} for a printed sticker or card.`,
        extra?.trim() ? `Change: ${extra.trim()}` : "Improve the quality and finish.",
        "Keep everything else the same: style, colours, pose and composition.",
        `The second image is a photo of the actual animal; keep the likeness true to it${keep.length ? `, especially: ${keep.join("; ")}` : ""}.`,
      ]
    : [
        `Illustrate this ${kind} for a printed sticker or card, as a single subject.`,
        `Style: ${stylePrompt.trim()}`,
        `Pose: ${pose?.trim() || `a natural, friendly pose that suits the ${kind}`}.`,
        keep.length ? `It must keep these details exactly, so the owner recognises their ${kind}: ${keep.join("; ")}.` : `Keep the ${kind}'s markings, colours and proportions true to the photo.`,
        "The first image is a photo of the actual animal" + (hasStyleRefs ? "; the other images only show the style to copy, not the subject." : "."),
      ];
  if (refining && pose?.trim()) lines.push(`Pose: ${pose.trim()}.`);
  lines.push("Transparent background. No ground, no shadow, no border, no frame, no text or lettering of any kind.");
  lines.push("Show the whole subject with a little space around it, nothing cut off at the edges. High detail, crisp clean edges, print quality.");
  if (!refining && extra?.trim()) lines.push(`Also: ${extra.trim()}`);
  return lines.join("\n");
}

export async function contactSheet(files: string[], fonts: FontLibrary, out: string): Promise<void> {
  const cell = 600;
  const gap = 30;
  const w = files.length * cell + (files.length + 1) * gap;
  const h = cell + 2 * gap + 60;
  const parts: string[] = [];
  const check = `<pattern id="c" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#ffffff"/><rect width="20" height="20" fill="#e8e8ec"/><rect x="20" y="20" width="20" height="20" fill="#e8e8ec"/></pattern>`;
  files.forEach((f, i) => {
    const buf = fs.readFileSync(f);
    const { width, height } = sniffSize(buf);
    const s = Math.min(cell / width, cell / height);
    const x = gap + i * (cell + gap);
    parts.push(`<rect x="${x}" y="${gap}" width="${cell}" height="${cell}" fill="url(#c)"/>`);
    parts.push(`<image x="${x + (cell - width * s) / 2}" y="${gap + (cell - height * s) / 2}" width="${width * s}" height="${height * s}" xlink:href="${dataUri(buf)}"/>`);
    parts.push(`<text x="${x + cell / 2}" y="${gap + cell + 48}" font-family="Poppins" font-size="40" text-anchor="middle" fill="#222">${i + 1}</text>`);
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${check}</defs><rect width="${w}" height="${h}" fill="#fafafa"/>${parts.join("")}</svg>`;
  writePng(out, await renderSvg(svg, { width: w, fontBuffers: fonts.buffers() }));
}

export async function prepareSubject(cfg: Config, input: PrepareInput, fonts: FontLibrary): Promise<PrepareResult> {
  const order = readOrder(cfg, input.order_id);
  const subj = order.subjects[input.subject];
  if (!subj) throw new Error(`Order ${order.id} has no subject "${input.subject}". Subjects: ${Object.keys(order.subjects).join(", ")}`);
  const odir = orderDir(cfg, order.id);
  const photoRel = input.photo ?? subj.photos[0];
  if (!photoRel) throw new Error(`Subject ${input.subject} has no photos yet`);
  const notes: string[] = [];
  let photo = await shrinkForUpload(toReadableImage(within(odir, photoRel)));

  const { width, height } = sniffSize(photo);
  if (Math.min(width, height) < 1024) {
    if (getSecret("fal")) {
      photo = await shrinkForUpload(await falImage(cfg, cfg.fal.upscale_endpoint, photo, cfg.fal.upscale_input, order.id));
      notes.push(`the photo was small (${width} x ${height}), so it was enlarged first`);
    } else {
      notes.push(`the photo is small (${width} x ${height}); the result may be soft. A larger photo, or a fal key for enlarging, would help`);
    }
  }

  const sdir = subjectDir(cfg, order.id, input.subject);
  const round = nextRound(sdir);
  const rdir = path.join(sdir, `round-${round}`);
  fs.mkdirSync(rdir, { recursive: true });
  const styleName = input.style ?? subj.style;
  const variants: string[] = [];

  if (!styleName || styleName === "photo") {
    const { img, note } = await ensureCutout(cfg, await decodeImage(photo), order.id);
    if (note) notes.push(note);
    const out = path.join(rdir, "variant-1.png");
    writePng(out, trimToContent(img));
    variants.push(out);
    if (!styleName) notes.push("no style is set for this subject, so this is the cut-out photo");
  } else {
    const style = loadStyle(cfg, styleName);
    const pose = input.pose ?? subj.pose;
    let images: Uint8Array[];
    let prompt: string;
    if (input.from_variant) {
      const base = fs.readFileSync(within(odir, input.from_variant));
      images = [base, photo];
      prompt = buildPrompt(subj.kind, style.spec.prompt, subj.keep, input.extra_prompt, false, input.pose, true);
    } else {
      const refs = style.exampleFiles.slice(0, 4).map((f) => fs.readFileSync(f));
      images = [photo, ...refs];
      prompt = buildPrompt(subj.kind, style.spec.prompt, subj.keep, input.extra_prompt, refs.length > 0, pose);
    }
    fs.writeFileSync(path.join(rdir, "prompt.txt"), prompt + "\n");
    const n = input.variants ?? cfg.openai.variants;
    const results = await Promise.allSettled(
      Array.from({ length: n }, () =>
        openaiEdit(cfg, { prompt, images, model: style.spec.model ?? cfg.openai.model, quality: style.spec.quality ?? cfg.openai.quality, size: cfg.openai.size, transparent: true }, order.id),
      ),
    );
    let i = 0;
    for (const r of results) {
      if (r.status === "rejected") { notes.push(String(r.reason?.message ?? r.reason)); continue; }
      const { img, note } = await ensureCutout(cfg, await decodeImage(r.value), order.id);
      if (note) notes.push(`variant ${i + 1}: ${note}`);
      const out = path.join(rdir, `variant-${++i}.png`);
      writePng(out, trimToContent(img));
      variants.push(out);
    }
    if (!variants.length) throw new Error(`No variants came back. ${notes.join(" ")}`);
  }
  const sheet = path.join(rdir, "contact-sheet.png");
  await contactSheet(variants, fonts, sheet);
  return { round, variants, contact_sheet: sheet, notes };
}

/** Bring in a finished image she already has (from ChatGPT, say) as a variant. */
export async function importSubjectImage(cfg: Config, orderId: string, subject: string, file: string): Promise<{ variant: string; notes: string[] }> {
  const order = readOrder(cfg, orderId);
  if (!order.subjects[subject]) throw new Error(`Order ${orderId} has no subject "${subject}"`);
  const sdir = subjectDir(cfg, orderId, subject);
  const round = nextRound(sdir);
  const rdir = path.join(sdir, `round-${round}`);
  const { img, note } = await ensureCutout(cfg, await decodeImage(toReadableImage(file)), orderId);
  const out = path.join(rdir, "variant-1.png");
  writePng(out, trimToContent(img));
  return { variant: out, notes: note ? [note] : [] };
}

/** Her pick. Copies the chosen variant to approved.png and moves the order on when every pet is approved. */
export function approveSubject(cfg: Config, orderId: string, subject: string, variantPath: string): { approved: string; all_approved: boolean } {
  const order = readOrder(cfg, orderId);
  const subj = order.subjects[subject];
  if (!subj) throw new Error(`Order ${orderId} has no subject "${subject}"`);
  const odir = orderDir(cfg, orderId);
  const src = within(odir, variantPath);
  if (!fs.existsSync(src)) throw new Error(`No such variant: ${variantPath}`);
  const dest = path.join(subjectDir(cfg, orderId, subject), "approved.png");
  fs.copyFileSync(src, dest);
  subj.approved = path.relative(odir, dest);
  const all = Object.values(order.subjects).every((s) => s.approved);
  if (all && statusIndex(order.status) < statusIndex("subjects-approved")) {
    order.status = "subjects-approved";
    order.history.push({ at: new Date().toISOString(), status: "subjects-approved", note: "every pet approved" });
  }
  writeOrder(cfg, order);
  return { approved: dest, all_approved: all };
}
