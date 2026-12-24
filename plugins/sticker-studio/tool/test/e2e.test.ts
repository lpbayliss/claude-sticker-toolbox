// End to end: set up a studio, take an order for every sample product through to print files and proofs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-e2e-"));
process.env.STICKER_DATA_DIR = path.join(tmp, "data");
delete process.env.CLAUDE_PLUGIN_DATA;
const studioDir = path.join(tmp, "StickerStudio");

const { studioInit, doctor, fontDirs } = await import("../src/setup/setup.js");
const { loadConfig } = await import("../src/core/config.js");
const { FontLibrary } = await import("../src/text/fonts.js");
const { writeOrder, readOrder, validateOrder, addPhotos } = await import("../src/order/store.js");
const { importSubjectImage, approveSubject } = await import("../src/subject/prepare.js");
const { approveArt } = await import("../src/subject/art.js");
const { createOrder } = await import("../src/render/order.js");
const { preflightOrder } = await import("../src/preflight/run.js");
const { makeProofs } = await import("../src/proof/make.js");
const { listTemplates, loadTemplate, validateTemplate } = await import("../src/template/store.js");
const { templatePreview } = await import("../src/template/preview.js");
const { pluginRoot } = await import("../src/core/paths.js");

const pet = path.join(pluginRoot(), "assets", "placeholder-pet.png");
export const OUT = process.env.STICKER_TEST_OUT;

test("studio init creates folders, fonts and sample templates", () => {
  const res = studioInit({ studio_dir: studioDir, samples: true });
  assert.equal(res.studio_dir, studioDir);
  for (const d of ["orders", "templates", "styles", "fonts", "archive"]) assert.ok(fs.existsSync(path.join(studioDir, d)), d);
  assert.ok(res.fonts_added.length >= 5);
  assert.equal(listTemplates(loadConfig()).length, 8);
  // running it again changes nothing
  const again = studioInit();
  assert.deepEqual(again.fonts_added, []);
  assert.deepEqual(again.templates_added, []);
});

test("every sample template validates and previews", async () => {
  const cfg = loadConfig();
  const fonts = new FontLibrary(fontDirs(cfg));
  for (const t of listTemplates(cfg)) {
    const tpl = loadTemplate(cfg, t.kind, t.name);
    const errors = validateTemplate(tpl, fonts).filter((p) => p.level === "error");
    assert.deepEqual(errors, [], `${t.kind}/${t.name}`);
    const out = path.join(OUT ?? tmp, "previews", `${t.kind}-${t.name}.png`);
    const res = await templatePreview(tpl, fonts, out);
    assert.ok(fs.statSync(res.file).size > 1000);
    assert.ok(res.slots.every((s) => !s.overflow), `${t.name} sample text overflows`);
  }
});

test("doctor reports the studio and a missing key", async () => {
  delete process.env.OPENAI_API_KEY;
  delete process.env.STICKER_OPENAI_API_KEY;
  const checks = await doctor();
  const byName = Object.fromEntries(checks.map((c) => [c.name, c]));
  assert.ok(byName["Studio"].ok);
  assert.ok(byName["Fonts"].ok, byName["Fonts"].detail);
  assert.ok(byName["Render engine"].ok);
  if (process.platform !== "darwin") assert.equal(byName["OpenAI key"].ok, false);
});

test("an order for every product goes from intake to proofs", async () => {
  const cfg = loadConfig();
  const fonts = new FontLibrary(fontDirs(cfg));
  const id = "2026-12-23-smith-birthday";
  writeOrder(cfg, {
    id,
    customer: "Jo Smith",
    due: "2027-01-05",
    status: "intake",
    history: [],
    subjects: {
      biscuit: { kind: "dog", photos: [], keep: ["white patch over left eye", "curly ears"] },
      pepper: { kind: "dog", photos: [], keep: [] },
    },
    items: [
      { product: "greeting-card", template: "birthday-confetti", quantity: 3, theme: "happy birthday", subjects: ["biscuit"], text: { front: "Happy Birthday!", inside: "Love from Biscuit" }, art: {} },
      { product: "sticker-sheet", template: "pet-portrait", quantity: 6, subjects: ["biscuit", "pepper"], text: {}, art: {} },
      { product: "die-cut-sticker", template: "pet-name-badge", quantity: 4, subjects: ["biscuit"], text: { name: "Biscuit" }, art: {} },
      { product: "postcard", template: "pet-hello", quantity: 5, subjects: ["pepper"], text: { front: "Hello from Pepper", message: "Thanks for the treats! See you at the park on Sunday." }, art: {} },
      { product: "bookmark", template: "pet-bookmark", quantity: 4, subjects: ["biscuit"], text: { name: "Biscuit" }, art: {} },
      { product: "shaped-bookmark", template: "pet-topper", quantity: 2, subjects: ["pepper"], text: { name: "Pepper" }, art: {} },
      { product: "greeting-card", template: "painted-backdrop", quantity: 1, theme: "winter holidays", subjects: ["pepper"], text: { front: "Merry Christmas", inside: "From Pepper, with love" }, art: {} },
      { product: "sticker-page", template: "pet-sticker-page", quantity: 2, subjects: ["biscuit", "pepper"], text: { title: "Biscuit & Pepper" }, art: {} },
    ],
  });
  const { added } = addPhotos(cfg, id, "biscuit", [pet], "dog");
  assert.deepEqual(added, ["photos/biscuit-1.png"]);
  assert.deepEqual(readOrder(cfg, id).subjects.biscuit.photos, ["photos/biscuit-1.png"]);

  let v = validateOrder(cfg, readOrder(cfg, id));
  assert.deepEqual(v.errors, []);

  // stand-in for prep-subject: bring in the placeholder as each pet's variant and approve it
  for (const s of ["biscuit", "pepper"]) {
    const res = await importSubjectImage(cfg, id, s, pet);
    const rel = path.relative(path.join(cfg.studio_dir, "orders", id), res.variant);
    approveSubject(cfg, id, s, rel);
  }
  assert.equal(readOrder(cfg, id).status, "subjects-approved");
  approveArt(cfg, id, 7, "backdrop", path.join(pluginRoot(), "assets", "placeholder-art.png"));
  assert.equal(readOrder(cfg, id).items[6].art.backdrop, "art/item7-backdrop/approved.png");

  const created = await createOrder(cfg, id, fonts);
  assert.deepEqual(created.problems, []);
  assert.equal(readOrder(cfg, id).status, "created");
  assert.ok(created.contour.length >= 1);
  assert.equal(created.straight.length, 4);
  for (const g of created.straight) assert.ok(fs.existsSync(g.pdf));
  const page = created.contour.find((c) => c.sheets.some((f) => f.includes("sticker-page")))!;
  assert.equal(page.sheets.length, 2, "two copies of the designed sheet");
  const card = created.straight.find((g) => g.label.startsWith("greeting-card"))!;
  assert.equal(card.two_sided, true);
  assert.equal(card.sheets_to_print, 3);

  const pf = await preflightOrder(cfg, id, fonts);
  const fails = pf.checks.filter((c) => !c.ok);
  assert.deepEqual(fails, []);
  assert.equal(readOrder(cfg, id).status, "preflight-passed");
  assert.equal(readOrder(cfg, id).items[0].template_version, 1);

  const proofs = await makeProofs(cfg, id, fonts);
  assert.ok(proofs.files.some((f) => f.includes("front-panel")));

  if (OUT) {
    fs.cpSync(path.join(cfg.studio_dir, "orders", id), path.join(OUT, "order"), { recursive: true });
    console.log(`copied the sample order to ${OUT}/order`);
  }
  console.log(created.summary);
});
