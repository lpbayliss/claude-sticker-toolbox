// prep-subject with the OpenAI call replaced by a stub, so it runs without a key or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-prep-"));
process.env.STICKER_DATA_DIR = path.join(tmp, "data");
process.env.STICKER_OPENAI_API_KEY = "test-key";
delete process.env.FAL_KEY;
delete process.env.STICKER_FAL_KEY;

const { studioInit, fontDirs } = await import("../src/setup/setup.js");
const { loadConfig } = await import("../src/core/config.js");
const { FontLibrary } = await import("../src/text/fonts.js");
const { writeOrder, readOrder, addPhotos } = await import("../src/order/store.js");
const { prepareSubject, approveSubject, buildPrompt } = await import("../src/subject/prepare.js");
const { saveStyle, loadStyle } = await import("../src/style/store.js");
const { pluginRoot } = await import("../src/core/paths.js");
const { renderSvg } = await import("../src/raster/resvg.js");
const { encodePng, readPngRaw, hasTransparency } = await import("../src/raster/image.js");

const pet = path.join(pluginRoot(), "assets", "placeholder-pet.png");

test("style presets keep every version", () => {
  studioInit({ studio_dir: path.join(tmp, "studio"), samples: true });
  const cfg = loadConfig();
  saveStyle(cfg, { name: "watercolour", prompt: "Soft watercolour, loose wet edges, pastel colours, white paper texture.", example_files: [pet] });
  saveStyle(cfg, { name: "watercolour", prompt: "Soft watercolour with fine ink outlines, pastel colours.", change_note: "added outlines" });
  const v1 = loadStyle(cfg, "watercolour", 1);
  const v2 = loadStyle(cfg, "watercolour");
  assert.equal(v2.spec.version, 2);
  assert.match(v1.spec.prompt, /loose wet edges/);
  assert.equal(v2.exampleFiles.length, 1, "examples carry over");
});

test("prompt asks for likeness, no text and a clear background", () => {
  const p = buildPrompt("dog", "Soft watercolour", ["white patch over left eye"], "floppier ears", true);
  assert.match(p, /white patch over left eye/);
  assert.match(p, /no text/i);
  assert.match(p, /Transparent background/);
  assert.match(p, /floppier ears/);
});

test("prepare makes variants on an opaque result, cuts the background out, and approval moves the order on", async () => {
  const cfg = loadConfig();
  const fonts = new FontLibrary(fontDirs(cfg));
  writeOrder(cfg, {
    id: "test-order", status: "intake", history: [],
    subjects: { biscuit: { kind: "dog", photos: [], keep: ["white patch over left eye"], style: "watercolour" } },
    items: [{ product: "sticker-sheet", template: "pet-portrait", quantity: 1, subjects: ["biscuit"], text: {}, art: {} }],
  });
  addPhotos(cfg, "test-order", "biscuit", [pet]);

  // The stub returns the pet on a plain white square (as if the model ignored "transparent").
  const opaque = encodePng(await renderSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="512" height="512"><rect width="512" height="512" fill="#ffffff"/><image x="56" y="56" width="400" height="400" xlink:href="data:image/png;base64,${fs.readFileSync(pet).toString("base64")}"/></svg>`, { width: 512 }));
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ data: [{ b64_json: opaque.toString("base64") }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await prepareSubject(cfg, { order_id: "test-order", subject: "biscuit", variants: 2 }, fonts);
    assert.equal(res.variants.length, 2);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://api.openai.com/v1/images/edits");
    assert.equal(calls[0].body.background, "transparent");
    assert.equal((calls[0].body.images as unknown[]).length, 2, "photo plus one style example");
    assert.ok(hasTransparency(readPngRaw(res.variants[0])), "plain background removed");
    assert.ok(fs.existsSync(res.contact_sheet));
    const log = fs.readFileSync(path.join(cfg.studio_dir, "logs", "api-calls.jsonl"), "utf8").trim().split("\n");
    assert.equal(log.length, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
  approveSubject(cfg, "test-order", "biscuit", "subjects/biscuit/round-1/variant-2.png");
  const o = readOrder(cfg, "test-order");
  assert.equal(o.status, "subjects-approved");
  assert.equal(o.subjects.biscuit.approved, "subjects/biscuit/approved.png");
});
