// Pets cut off by the photo's edge (head-and-shoulders crops): the cut must line up with the edge of the card.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-edges-"));
process.env.STICKER_DATA_DIR = path.join(tmp, "data");

const { studioInit, fontDirs } = await import("../src/setup/setup.js");
const { loadConfig } = await import("../src/core/config.js");
const { FontLibrary } = await import("../src/text/fonts.js");
const { loadTemplate, saveTemplateVersion } = await import("../src/template/store.js");
const { fillSide } = await import("../src/render/compose.js");
const { blank, cutEdges, encodePng, trimToContent } = await import("../src/raster/image.js");

studioInit({ studio_dir: path.join(tmp, "studio"), samples: true });
const cfg = loadConfig();
const fonts = new FontLibrary(fontDirs(cfg));

/** A blob whose lower half runs off the bottom of the image, like a photo cut across the chest. */
function bust(w = 200, h = 240) {
  const img = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inHead = (x - w / 2) ** 2 + (y - 80) ** 2 < 60 ** 2;
    const inBody = y > 120 && Math.abs(x - w / 2) < 30 + (y - 120) * 0.5 && x > 10 && x < w - 10;
    if (inHead || inBody) img.data.set([150, 90, 40, 255], (y * w + x) * 4);
  }
  return img;
}

test("finds a cut-off edge and keeps it flush when trimming", () => {
  const img = bust();
  assert.deepEqual(cutEdges(img), ["bottom"]);
  const t = trimToContent(img);
  assert.deepEqual(cutEdges(t), ["bottom"], "trimming must not add a transparent strip under the cut");
  // the free sides still get their margin
  assert.ok(t.data[3] === 0);
});

test("a cut-off pet must reach the canvas edge on a card", () => {
  const pet = encodePng(trimToContent(bust()));
  const base = loadTemplate(cfg, "greeting-card", "birthday-confetti");
  const values = { subjects: [pet], text: { front: "Happy Birthday!", inside: "Love" } };
  const shown = fillSide(base, "outside", values, fonts).slots.find((s) => s.type === "subject")!;
  assert.ok(shown.visible_cut_edges?.[0]?.startsWith("bottom"), JSON.stringify(shown));

  // move the pet slot down so its bottom is the bottom of the canvas (154 mm with bleed)
  const svg = base.svgs.outside.replace(/<rect id="slot-subject"[^>]*\/>/, '<rect id="slot-subject" x="130" y="64" width="70" height="90" fill="#ddd"/>');
  const res = saveTemplateVersion(cfg, { kind: "greeting-card", name: "birthday-confetti", spec: { slots: { "slot-subject": { type: "subject", subject: 0, fit: "contain", align: "bottom", allow_bleed: true } } }, svgs: { outside: svg } }, fonts, false);
  assert.deepEqual(res.problems.filter((p) => p.level === "error"), []);
  const flush = fillSide(res.template, "outside", values, fonts).slots.find((s) => s.type === "subject")!;
  assert.equal(flush.visible_cut_edges, undefined, JSON.stringify(flush));
});
