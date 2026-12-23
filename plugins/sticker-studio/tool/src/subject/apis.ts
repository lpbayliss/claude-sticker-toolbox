import fs from "node:fs";
import path from "node:path";
import { requireSecret } from "../core/secrets.js";
import { type Config, studio } from "../core/config.js";
import { dataUri } from "../raster/image.js";

/** One line per paid API call, so costs can be totalled per order later. */
export function logCall(cfg: Config, entry: Record<string, unknown>): void {
  const f = path.join(studio.logs(cfg), "api-calls.jsonl");
  fs.appendFileSync(f, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

export interface OpenAIEditInput {
  prompt: string;
  /** First image is the subject photo; the rest are style references. Max 16. */
  images: Uint8Array[];
  model: string;
  quality: string;
  size: string;
  transparent: boolean;
}

/** One call to OpenAI's image edit endpoint, returning a PNG. */
export async function openaiEdit(cfg: Config, input: OpenAIEditInput, orderId?: string): Promise<Uint8Array> {
  const key = requireSecret("openai");
  const body = {
    model: input.model,
    prompt: input.prompt,
    images: input.images.slice(0, 16).map((b) => ({ image_url: dataUri(b) })),
    size: input.size,
    quality: input.quality,
    output_format: "png",
    background: input.transparent ? "transparent" : "auto",
    n: 1,
  };
  const res = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  const text = await res.text();
  logCall(cfg, { api: "openai.images.edits", model: input.model, size: input.size, quality: input.quality, order: orderId, ok: res.ok, status: res.status });
  if (!res.ok) {
    let msg = text.slice(0, 500);
    try { msg = JSON.parse(text).error?.message ?? msg; } catch { /* keep raw */ }
    throw new Error(`OpenAI image edit failed (${res.status}): ${msg}`);
  }
  const json = JSON.parse(text);
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image");
  return new Uint8Array(Buffer.from(b64, "base64"));
}

/** Generate an image from a prompt alone (no input images). */
export async function openaiGenerate(cfg: Config, input: Omit<OpenAIEditInput, "images">, orderId?: string): Promise<Uint8Array> {
  const key = requireSecret("openai");
  const body = { model: input.model, prompt: input.prompt, size: input.size, quality: input.quality, output_format: "png", background: input.transparent ? "transparent" : "auto", n: 1 };
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  const text = await res.text();
  logCall(cfg, { api: "openai.images.generations", model: input.model, size: input.size, quality: input.quality, order: orderId, ok: res.ok, status: res.status });
  if (!res.ok) {
    let msg = text.slice(0, 500);
    try { msg = JSON.parse(text).error?.message ?? msg; } catch { /* keep raw */ }
    throw new Error(`OpenAI image generation failed (${res.status}): ${msg}`);
  }
  const b64 = JSON.parse(text).data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image");
  return new Uint8Array(Buffer.from(b64, "base64"));
}

/** Largest size the image model accepts for an aspect ratio: edges multiples of 16, at most 3840, at most 8,294,400 pixels. */
export function bestSize(aspect: number): string {
  const a = Math.min(3, Math.max(1 / 3, aspect));
  const maxPx = 8_294_400;
  let h = Math.sqrt(maxPx / a);
  let w = a * h;
  if (w > 3840) { w = 3840; h = w / a; }
  if (h > 3840) { h = 3840; w = h * a; }
  const W = Math.floor(w / 16) * 16;
  const H = Math.floor(h / 16) * 16;
  return `${W}x${H}`;
}

/** Check a key works without spending anything. */
export async function openaiKeyWorks(): Promise<{ ok: boolean; message: string }> {
  let key: string;
  try { key = requireSecret("openai"); } catch (e) { return { ok: false, message: (e as Error).message }; }
  try {
    const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
    if (res.ok) return { ok: true, message: "OpenAI key works" };
    return { ok: false, message: `OpenAI refused the key (${res.status})` };
  } catch (e) {
    return { ok: false, message: `Couldn't reach OpenAI: ${(e as Error).message}` };
  }
}

function findImageUrl(v: unknown): string | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.url === "string" && /^(https?:|data:image)/.test(o.url)) return o.url;
  for (const k of ["image", "images", "output", "data"]) {
    const inner = o[k];
    const arr = Array.isArray(inner) ? inner : [inner];
    for (const x of arr) {
      const u = findImageUrl(x);
      if (u) return u;
    }
  }
  return undefined;
}

/** Run a fal.ai image model synchronously and return the first image it produces. */
export async function falImage(cfg: Config, endpoint: string, image: Uint8Array, extra: Record<string, unknown> = {}, orderId?: string): Promise<Uint8Array> {
  const key = requireSecret("fal");
  if (!/^[\w.-]+(\/[\w.-]+)+$/.test(endpoint)) throw new Error(`Bad fal endpoint: ${endpoint}`);
  const res = await fetch(`https://fal.run/${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ image_url: dataUri(image), ...extra }),
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
  const text = await res.text();
  logCall(cfg, { api: `fal:${endpoint}`, order: orderId, ok: res.ok, status: res.status });
  if (!res.ok) throw new Error(`fal ${endpoint} failed (${res.status}): ${text.slice(0, 300)}`);
  const url = findImageUrl(JSON.parse(text));
  if (!url) throw new Error(`fal ${endpoint} returned no image`);
  if (url.startsWith("data:")) return new Uint8Array(Buffer.from(url.split(",")[1], "base64"));
  const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!img.ok) throw new Error(`Couldn't download the fal result (${img.status})`);
  return new Uint8Array(await img.arrayBuffer());
}
