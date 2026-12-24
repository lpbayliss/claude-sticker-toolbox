// The Figma scripts the design kit hands Claude, run against a small stand-in for Figma's plugin API.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-kit-"));
process.env.STICKER_DATA_DIR = path.join(tmp, "data");
const { studioInit, fontDirs } = await import("../src/setup/setup.js");
const { loadConfig } = await import("../src/core/config.js");
const { FontLibrary } = await import("../src/text/fonts.js");
const { figmaDesignKit, DRAW_MARKER } = await import("../src/template/figmakit.js");
studioInit({ studio_dir: path.join(tmp, "studio") });
const cfg = loadConfig();
const fonts = new FontLibrary(fontDirs(cfg));

let nextId = 1;
class Node {
  id = `1:${nextId++}`; name = ""; x = 0; y = 0; width = 100; height = 100; parent: Node | null = null; children: Node[] = [];
  fills: unknown[] = []; locked = false; characters = ""; fontName: unknown = { family: "Poppins", style: "Regular" }; fontSize = 12;
  textAutoResize = "WIDTH_AND_HEIGHT"; textAlignHorizontal = "LEFT"; letterSpacing: unknown; layoutGrids: unknown[] = []; clipsContent = false;
  constructor(public type: string) {}
  appendChild(n: Node) { if (n.parent) n.parent.children = n.parent.children.filter((c) => c !== n); n.parent = this; this.children.push(n); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  resize(w: number, h: number) { this.width = w; this.height = h; }
  resizeWithoutConstraints(w: number, h: number) { this.resize(w, h); }
  findAll(fn: (n: Node) => boolean): Node[] { const out: Node[] = []; for (const c of this.children) { if (fn(c)) out.push(c); out.push(...c.findAll(fn)); } return out; }
  findOne(fn: (n: Node) => boolean) { return this.findAll(fn)[0] ?? null; }
  get absoluteBoundingBox() { let x = this.x, y = this.y; for (let p = this.parent; p && p.type !== "PAGE"; p = p.parent) { x += p.x; y += p.y; } return { x, y, width: this.width, height: this.height }; }
  async exportAsync() { return `<svg>${this.findAll(() => true).map((n) => `<g id="${n.name}"/>`).join("")}</svg>`; }
  async screenshot() { return; }
}
function textNode() {
  const t = new Node("TEXT");
  Object.defineProperty(t, "height", { get() { const per = t.fontSize * 0.55; const lines = t.textAutoResize === "HEIGHT" ? Math.max(1, Math.ceil((t.characters.length * per) / t.width)) : 1; return lines * t.fontSize * 1.25; }, set() {} });
  return t;
}
function mockFigma() {
  const page = new Node("PAGE"); page.name = "Page 1";
  const figma = {
    mixed: Symbol("mixed"), fileKey: "KEY", root: { children: [page] }, currentPage: page,
    async loadFontAsync() {}, async setCurrentPageAsync(p: Node) { figma.currentPage = p; },
    createSection: () => new Node("SECTION"), createFrame: () => new Node("FRAME"), createRectangle: () => new Node("RECTANGLE"),
    createEllipse: () => new Node("ELLIPSE"), createText: textNode,
    async getNodeByIdAsync(id: string) { return page.id === id ? page : page.findOne((n) => n.id === id); },
  };
  return { figma, page };
}
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const run = (figma: unknown, code: string) => new AsyncFunction("figma", code)(figma);

const draw = `
const out = await figma.getNodeByIdAsync(placed.frames.outside);
const ins = await figma.getNodeByIdAsync(placed.frames.inside);
const pet = figma.createRectangle(); out.appendChild(pet); pet.name = "slot-subject"; pet.resize(352, 396); pet.x = 472; pet.y = 220;
const title = figma.createText(); out.appendChild(title); title.name = "slot-text-front"; title.characters = "Thank you"; title.fontName = { family: "Great Vibes", style: "Regular" }; title.textAutoResize = "NONE"; title.resize(380, 110); title.x = 452; title.y = 40;
const msg = figma.createText(); ins.appendChild(msg); msg.name = "slot-text-inside"; msg.characters = "Thanks so much"; msg.fontName = { family: "Patrick Hand", style: "Regular" }; msg.textAutoResize = "NONE"; msg.resize(340, 300); msg.x = 474; msg.y = 150;
`;

test("one Figma call sets up a numbered, labelled section, draws and checks", async () => {
  const { figma, page } = mockFigma();
  const kit = figmaDesignKit(cfg, fonts, { kind: "greeting-card", name: "thank-you-test", title: "Thank you", style: "Pressed flowers on cream with a much longer description" });
  assert.ok(kit.one_call_script.includes(DRAW_MARKER));
  const res = await run(figma, kit.one_call_script.replace(DRAW_MARKER, draw));
  assert.equal(res.placed.existing, false);
  assert.equal(res.placed.section_name, "01 Thank you · Pressed flowers on cream with a much longer description");
  assert.deepEqual(res.checked.problems, []);
  assert.equal(res.checked.ok, true);
  const sec = page.findOne((n) => n.id === res.placed.section)!;
  const names = sec.children.map((c) => c.name);
  assert.ok(names.includes("thank-you-test / outside") && names.includes("thank-you-test / inside"));
  assert.ok(names.filter((n) => n.startsWith("label /")).length >= 10);
  assert.ok(sec.children.filter((c) => c.name.startsWith("label /")).every((c) => c.locked));
  const details = sec.children.find((c) => c.name === "label / details")!;
  assert.match(details.characters, /fonts: Great Vibes, Patrick Hand$/);
  assert.ok(details.height <= details.fontSize * 1.6, "details label stays on one line");
  assert.ok(page.children.some((n) => n.name === "label / page title"));
  assert.ok(page.children.some((n) => n.name === "label / row / greeting-card"));

  // the next card continues the numbering in the same row; a sticker starts a new row
  const kit2 = figmaDesignKit(cfg, fonts, { kind: "greeting-card", name: "second", title: "Get well", style: "Calm" });
  const p2 = await run(figma, kit2.place_script);
  assert.equal(p2.number, 2);
  const s1 = page.findOne((n) => n.id === res.placed.section)!, s2 = page.findOne((n) => n.id === p2.section)!;
  assert.equal(s2.y, s1.y);
  assert.equal(s2.x, s1.x + s1.width + 60);
  const kit3 = figmaDesignKit(cfg, fonts, { kind: "die-cut-sticker", name: "badge", title: "Name badge", style: "Bold" });
  const p3 = await run(figma, kit3.place_script);
  assert.equal(p3.number, 3);
  const s3 = page.findOne((n) => n.id === p3.section)!;
  assert.ok(s3.y > s1.y + s1.height, "a new product gets its own row below");
  assert.deepEqual((page.findOne((n) => n.id === p3.frames.front) as Node).fills, [], "cut-to-shape frames have no fill");

  // running it again finds the same frames
  const again = await run(figma, kit2.place_script);
  assert.equal(again.existing, true);
  assert.equal(again.section, p2.section);
});

test("the check finds what the import would refuse", async () => {
  const { figma } = mockFigma();
  const kit = figmaDesignKit(cfg, fonts, { kind: "greeting-card", name: "bad-card", title: "Bad", style: "Test" });
  const bad = draw.replace("title.x = 452", "title.x = 470").replace('{ family: "Patrick Hand", style: "Regular" }', '{ family: "Comic Sans MS", style: "Regular" }').replace('msg.textAutoResize = "NONE"; ', "");
  const res = await run(figma, kit.one_call_script.replace(DRAW_MARKER, bad));
  assert.equal(res.checked.ok, false);
  const all = res.checked.problems.join("\n");
  assert.match(all, /slot-text-front is outside the safe zone \(18 px too far right\)/);
  assert.match(all, /Comic Sans MS Regular, which isn't in the studio/);
  assert.match(all, /slot-text-inside must be Fixed size/);
});
