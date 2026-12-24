// Figma import and art generation, with Figma and OpenAI replaced by stubs (no tokens or network needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-figma-"));
process.env.STICKER_DATA_DIR = path.join(tmp, "data");
process.env.STICKER_FIGMA_TOKEN = "figd_test";
process.env.STICKER_OPENAI_API_KEY = "test-key";

const { studioInit, fontDirs } = await import("../src/setup/setup.js");
const { loadConfig } = await import("../src/core/config.js");
const { FontLibrary } = await import("../src/text/fonts.js");
const { importFromFigma, importManyFromFigma, reimportFromFigma, reimportInput, importFigmaSvgFiles, parseFigmaUrl, figmaReadsThisMonth } = await import("../src/template/figma.js");
const { figmaDesignKit } = await import("../src/template/figmakit.js");
const { loadTemplate } = await import("../src/template/store.js");
const { templatePreview } = await import("../src/template/preview.js");
const { generateArt, buildArtPrompt } = await import("../src/subject/art.js");
const { bestSize } = await import("../src/subject/apis.js");
const { renderSvg } = await import("../src/raster/resvg.js");
const { encodePng } = await import("../src/raster/image.js");

studioInit({ studio_dir: path.join(tmp, "studio"), samples: true });
const cfg = loadConfig();
const fonts = new FontLibrary(fontDirs(cfg));

// A postcard front drawn in Figma at 4 px per mm: 154 x 111 mm -> 616 x 444 px.
const W = 616, H = 444;
const figmaSvg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
<g clip-path="url(#clip0)"><rect width="${W}" height="${H}" fill="#FFF4E0"/>
<circle id="Sun" cx="500" cy="80" r="50" fill="#FFD43B"/>
<rect id="slot-art-sky" x="0" y="0" width="${W}" height="200" fill="#9CC9F5"/>
<g id="slot-subject"><path d="M60 120h200v280H60z" fill="#D9D9D9"/></g>
<g id="slot-text-front"><path d="M330 180h240v80H330z" fill="#333"/></g>
</g><defs><clipPath id="clip0"><rect width="${W}" height="${H}" fill="white"/></clipPath></defs></svg>`;
const backSvg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="white"/><line x1="308" y1="60" x2="308" y2="380" stroke="#ccc"/></svg>`;

const frame = (id: string, name: string, x: number, children: unknown[]) => ({ id, name, type: "FRAME", absoluteBoundingBox: { x, y: 100, width: W, height: H }, fills: [{ type: "SOLID", color: { r: 1, g: 0.96, b: 0.88, a: 1 } }], children });
const nodesJson = {
  name: "Shop templates",
  lastModified: "2026-12-23T10:00:00Z",
  nodes: {
    "1:2": { document: frame("1:2", "postcard/front", 1000, [
      { id: "1:3", name: "Sun", type: "ELLIPSE", absoluteBoundingBox: { x: 1450, y: 130, width: 100, height: 100 } },
      { id: "1:4", name: "slot-art-sky", type: "RECTANGLE", absoluteBoundingBox: { x: 1000, y: 100, width: W, height: 200 } },
      { id: "1:5", name: "slot-subject", type: "RECTANGLE", absoluteBoundingBox: { x: 1060, y: 220, width: 200, height: 280 } },
      { id: "1:6", name: "slot-text-front", type: "TEXT", characters: "Hello from Biscuit", absoluteBoundingBox: { x: 1330, y: 280, width: 240, height: 80 },
        fills: [{ type: "SOLID", color: { r: 0.17, g: 0.54, b: 0.24, a: 1 } }],
        style: { fontFamily: "Lobster", fontWeight: 400, fontSize: 48, textAlignHorizontal: "CENTER", textAlignVertical: "CENTER", lineHeightPx: 52 } },
    ]) },
    "1:9": { document: frame("1:9", "postcard/back", 2000, []) },
  },
};

function stubFetch() {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    calls.push(u);
    if (u.includes("api.figma.com/v1/files/")) return new Response(JSON.stringify(nodesJson), { status: 200 });
    if (u.includes("api.figma.com/v1/images/")) return new Response(JSON.stringify({ images: { "1:2": "https://s3.example/front.svg", "1:9": "https://s3.example/back.svg" } }), { status: 200 });
    if (u.endsWith("front.svg")) return new Response(figmaSvg, { status: 200 });
    if (u.endsWith("back.svg")) return new Response(backSvg, { status: 200 });
    throw new Error(`unexpected fetch ${u}`);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

test("parses Figma links", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123/Shop?node-id=12-34&t=x"), { file_key: "AbC123", node_id: "12:34" });
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/file/AbC123/Shop"), { file_key: "AbC123", node_id: undefined });
});

test("imports a two-sided postcard from Figma frames with two reads", async () => {
  const f = stubFetch();
  try {
    const res = await importFromFigma(cfg, {
      kind: "postcard",
      name: "figma-hello",
      sides: { front: "https://www.figma.com/design/KEY1/Shop?node-id=1-2", back: "https://www.figma.com/design/KEY1/Shop?node-id=1-9" },
      spec: { description: "From Figma", slots: { "slot-art-sky": { brief: "a soft summer sky with fluffy clouds" } } },
      make_current: true,
    }, fonts);
    assert.deepEqual(res.problems.filter((p) => p.level === "error"), []);
    assert.equal(f.calls.filter((c) => c.includes("api.figma.com")).length, 2);
    assert.equal(figmaReadsThisMonth(cfg), 2);
    const t = loadTemplate(cfg, "postcard", "figma-hello");
    assert.equal(t.spec.units_per_mm, 4);
    assert.equal(t.spec.figma?.file_key, "KEY1");
    const text = t.spec.slots["slot-text-front"];
    assert.equal(text.type, "text");
    if (text.type === "text") {
      assert.equal(text.font, "Lobster");
      assert.equal(text.color, "#2b8a3d");
      assert.equal(text.sample, "Hello from Biscuit");
      assert.ok(Math.abs(text.size_pt - 34) < 0.2, `48 px at 4 px/mm is 12 mm, about 34 pt (got ${text.size_pt})`);
    }
    const art = t.spec.slots["slot-art-sky"];
    assert.equal(art.type === "art" && art.brief, "a soft summer sky with fluffy clouds");
    // slot layers replaced by plain rectangles in place; her own drawing kept
    assert.match(t.svgs.front, /<rect id="slot-subject" x="60.000" y="120.000" width="200.000" height="280.000"/);
    assert.match(t.svgs.front, /id="Sun"/);
    const prev = await templatePreview(t, fonts, path.join(tmp, "figma-preview.png"));
    assert.ok(prev.slots.find((s) => s.slot === "slot-text-front" && !s.overflow));
  } finally {
    f.restore();
  }
});

test("re-importing keeps tuned slot settings and makes a new version", async () => {
  const f = stubFetch();
  try {
    const res = await reimportFromFigma(cfg, "postcard", "figma-hello", fonts, { make_current: true });
    assert.equal(res.template.version, 2);
    const art = res.template.spec.slots["slot-art-sky"];
    assert.equal(art.type === "art" && art.brief, "a soft summer sky with fluffy clouds");
    assert.equal(res.template.spec.description, "From Figma");
  } finally {
    f.restore();
  }
});

test("rejects a frame in the wrong proportions", async () => {
  const bad = structuredClone(nodesJson);
  bad.nodes["1:2"].document.absoluteBoundingBox.height = 600;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes("/files/")) return new Response(JSON.stringify(bad), { status: 200 });
    if (String(url).includes("/images/")) return new Response(JSON.stringify({ images: { "1:2": "https://s3.example/front.svg", "1:9": "https://s3.example/back.svg" } }), { status: 200 });
    return new Response(figmaSvg, { status: 200 });
  }) as typeof fetch;
  try {
    await assert.rejects(importFromFigma(cfg, { kind: "postcard", name: "bad", sides: { front: "https://www.figma.com/design/K/x?node-id=1-2", back: "https://www.figma.com/design/K/x?node-id=1-9" } }, fonts), /proportions 154 x 111/);
  } finally {
    globalThis.fetch = real;
  }
});

test("imports several templates with two Figma reads in all", async () => {
  const f = stubFetch();
  try {
    const before = figmaReadsThisMonth(cfg);
    const res = await importManyFromFigma(cfg, [
      { kind: "postcard", name: "batch-one", sides: { front: "https://www.figma.com/design/KEY1/Shop?node-id=1-2", back: "https://www.figma.com/design/KEY1/Shop?node-id=1-9" } },
      { kind: "postcard", name: "batch-two", sides: { front: "https://www.figma.com/design/KEY1/Shop?node-id=1-2", back: "https://www.figma.com/design/KEY1/Shop?node-id=1-9" } },
      reimportInput(cfg, "postcard", "figma-hello"),
    ], fonts);
    assert.equal(res.length, 3);
    for (const r of res) assert.deepEqual(r.problems.filter((p) => p.level === "error"), []);
    assert.equal(figmaReadsThisMonth(cfg) - before, 2);
    assert.equal(f.calls.filter((c) => c.includes("api.figma.com")).length, 2);
    assert.match(f.calls.find((c) => c.includes("/nodes?"))!, /ids=1%3A2%2C1%3A9$/, "each frame asked for once");
  } finally {
    f.restore();
  }
});

test("the design kit gives Figma frame sizes and runnable scripts", () => {
  const kit = figmaDesignKit(cfg, fonts, { kind: "greeting-card", name: "thank-you-test", title: "Thank you", style: "Soft watercolour" });
  assert.deepEqual(kit.frames.map((fr) => [fr.name, fr.width_px, fr.height_px]), [["thank-you-test / outside", 864, 616], ["thank-you-test / inside", 864, 616]]);
  assert.equal(kit.safe_margin_px, 32);
  assert.equal(kit.fold_x_px, 432);
  assert.ok(kit.fonts_for_text_slots["Lobster"]);
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  for (const code of [kit.place_script, kit.check_script]) {
    assert.ok(!code.includes("__CONFIG__"));
    assert.doesNotThrow(() => new AsyncFunction("figma", code), "script must be valid JavaScript");
  }
  const sticker = figmaDesignKit(cfg, fonts, { kind: "die-cut-sticker", name: "x", title: "Name badge", style: "Bold" });
  assert.equal(sticker.cut, "contour");
  assert.equal(sticker.bleed_px, 0);
  assert.deepEqual([sticker.frames[0].width_px, sticker.frames[0].height_px], [240, 240]);
});

test("imports hand-exported SVGs without touching Figma", async () => {
  const front = path.join(tmp, "front.svg");
  const back = path.join(tmp, "back.svg");
  fs.writeFileSync(front, figmaSvg.replace('<g id="slot-subject"><path d="M60 120h200v280H60z" fill="#D9D9D9"/></g>', '<rect id="slot-subject" x="60" y="120" width="200" height="280" fill="#D9D9D9"/>').replace('<g id="slot-text-front"><path d="M330 180h240v80H330z" fill="#333"/></g>', '<rect id="slot-text-front" x="330" y="180" width="240" height="80"/>'));
  fs.writeFileSync(back, backSvg);
  const res = await importFigmaSvgFiles(cfg, { kind: "postcard", name: "hand-export", files: { front, back }, spec: { slots: { "slot-text-front": { font: "Lobster", size_pt: 30, sample: "Hi" } } } }, fonts);
  assert.deepEqual(res.problems.filter((p) => p.level === "error"), []);
  assert.equal(res.template.spec.units_per_mm, 4);
});

test("best image size follows the slot's shape within the model's limits", () => {
  for (const [a, expect] of [[1, "2880x2880"], [108 / 154, "2400x3424"], [3, "3840x1280"]] as const) {
    const [w, h] = bestSize(a).split("x").map(Number);
    assert.ok(w % 16 === 0 && h % 16 === 0 && w <= 3840 && h <= 3840 && w * h <= 8_294_400, bestSize(a));
    assert.equal(bestSize(a), expect);
  }
});

test("art prompt keeps the pet and words areas calm and bans lettering", () => {
  const p = buildArtPrompt({ product: "greeting card", widthMm: 108, heightMm: 154, brief: "snowy village at dusk", theme: "Christmas", layout: ["a pet illustration will be placed over the bottom middle"], refining: false, hasRefs: false });
  assert.match(p, /snowy village/);
  assert.match(p, /bottom middle/);
  assert.match(p, /No text, letters, numbers/);
});

test("art for a template's sample is generated at the slot's shape", async () => {
  const png = encodePng(await renderSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="430"><rect width="300" height="430" fill="#9cc9f5"/></svg>`, { width: 300 }));
  const bodies: Record<string, unknown>[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    assert.equal(String(url), "https://api.openai.com/v1/images/generations");
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString("base64") }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await generateArt(cfg, { kind: "greeting-card", name: "painted-backdrop", field: "backdrop", variants: 2 }, fonts);
    assert.equal(res.variants.length, 2);
    assert.equal(bodies[0].size, "2400x3424");
    assert.match(String(bodies[0].prompt), /greeting/i);
    assert.match(String(bodies[0].prompt), /pet illustration/);
  } finally {
    globalThis.fetch = real;
  }
});
