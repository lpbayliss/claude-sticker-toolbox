// Sticker Studio: check a template's frames in Figma before importing (run with use_figma).
// The same checks the import makes, done inside Figma so they cost no API reads, plus a screenshot.
// CONFIG comes from the sticker tool's figma_design_kit.
const C = __CONFIG__;

let page = figma.currentPage;
const named = figma.root.children.find((p) => p.name.trim().toLowerCase() === "templates");
if (named && named.id !== page.id) { await figma.setCurrentPageAsync(named); page = named; }

const problems = [], warnings = [], fontsUsed = new Set();
const slotRe = /^slot-(subject(-\d+)?|text-[a-z0-9-]+|art-[a-z0-9-]+)$/;
const seen = new Map();
let section = null;
const frames = {};
for (const side of C.sides) {
  const f = page.findOne((n) => n.type === "FRAME" && n.name === `${C.name} / ${side.id}`);
  if (!f) { problems.push(`No frame called "${C.name} / ${side.id}" on page ${page.name}`); continue; }
  frames[side.id] = f.id;
  if (f.parent && f.parent.type === "SECTION") section = f.parent;
  const sideName = side.id;
  if (Math.abs(f.width - side.w) > 0.5 || Math.abs(f.height - side.h) > 0.5) problems.push(`${sideName}: the frame is ${Math.round(f.width)} x ${Math.round(f.height)}; it must be ${side.w} x ${side.h}`);
  const hasFill = Array.isArray(f.fills) && f.fills.some((p) => p.visible !== false && (p.opacity ?? 1) > 0);
  if (C.cut === "contour" && hasFill) problems.push(`${sideName}: a cut-to-shape piece needs a frame with no fill, so the cut follows the artwork`);
  if (C.cut !== "contour" && !hasFill && !f.children.some((c) => c.x <= 0 && c.y <= 0 && c.x + c.width >= f.width && c.y + c.height >= f.height)) warnings.push(`${sideName}: no background fill; colour must reach the frame edge (the bleed)`);
  if (f.findAll((n) => n.name.startsWith("label /")).length) problems.push(`${sideName}: has label layers inside the frame; labels belong outside`);
  const svg = await f.exportAsync({ format: "SVG_STRING", svgIdAttribute: true, svgOutlineText: true });
  const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const n of f.findAll((n) => n.name.trim().toLowerCase().startsWith("slot"))) {
    const name = n.name.trim();
    if (!slotRe.test(name)) { problems.push(`${sideName}: layer "${n.name}" looks like a slot but isn't named slot-subject, slot-subject-2, slot-text-<field> or slot-art-<field> (lowercase, dashes)`); continue; }
    if (seen.has(name)) problems.push(`Two layers are called ${name}`); seen.set(name, sideName);
    if (!ids.has(name)) problems.push(`${sideName}: ${name} doesn't show in the export (hidden, empty or inside a mask?)`);
    const b = n.absoluteBoundingBox, fb = f.absoluteBoundingBox;
    const x = b.x - fb.x, y = b.y - fb.y, w = b.width, h = b.height;
    const inSafe = x >= C.safe_px - 0.5 && y >= C.safe_px - 0.5 && x + w <= side.w - C.safe_px + 0.5 && y + h <= side.h - C.safe_px + 0.5;
    if (name.startsWith("slot-text-")) {
      if (n.type !== "TEXT") { problems.push(`${sideName}: ${name} must be a text layer`); continue; }
      const fn = n.fontName;
      if (fn === figma.mixed) problems.push(`${sideName}: ${name} mixes fonts; use one font and style`);
      else { fontsUsed.add(fn.style === "Regular" ? fn.family : `${fn.family} ${fn.style}`); if (!(C.fonts[fn.family] || []).includes(fn.style)) problems.push(`${sideName}: ${name} uses ${fn.family} ${fn.style}, which isn't in the studio; use one of: ${Object.entries(C.fonts).map(([k, v]) => `${k} (${v.join(", ")})`).join("; ")}`); }
      if (n.textAutoResize !== "NONE") problems.push(`${sideName}: ${name} must be Fixed size, so its box is the space the words get`);
      if (!n.characters.trim()) warnings.push(`${sideName}: ${name} has no sample text`);
      if (!inSafe && C.cut !== "contour") {
        const over = [["left", C.safe_px - x], ["high", C.safe_px - y], ["right", x + w - (side.w - C.safe_px)], ["low", y + h - (side.h - C.safe_px)]].filter(([, v]) => v > 0.5).map(([d, v]) => `${Math.ceil(v)} px too far ${d}`);
        problems.push(`${sideName}: ${name} is outside the safe zone (${over.join(", ")}); keep words ${C.safe_px} px in from the frame edge`);
      }
    }
    if (name.startsWith("slot-subject")) {
      const toEdge = x <= 0.5 || y <= 0.5 || x + w >= side.w - 0.5 || y + h >= side.h - 0.5;
      if (!inSafe && !toEdge && C.cut !== "contour") warnings.push(`${sideName}: ${name} reaches past the safe zone without touching the frame edge; a face there could be trimmed`);
      if (C.cut !== "contour" && y + h < side.h - 0.5) warnings.push(`${sideName}: ${name} stops ${Math.round(side.h - y - h)} px above the bottom edge; a head-and-shoulders photo will show its cut there (fine for a whole pet)`);
    }
    if (C.fold_px != null && (name.startsWith("slot-text") || name.startsWith("slot-subject")) && x < C.fold_px && x + w > C.fold_px) problems.push(`${sideName}: ${name} crosses the fold`);
  }
}
if (!seen.size) problems.push("No slot layers: name at least one layer slot-subject or slot-text-<field>");
// keep the section's details label up to date with the fonts the slots use
if (section) {
  const d = section.children.find((c) => c.type === "TEXT" && c.name === "label / details");
  if (d && fontsUsed.size) {
    await figma.loadFontAsync(d.fontName); d.locked = false;
    d.characters = d.characters.replace(/fonts: .*$/, `fonts: ${[...fontsUsed].join(", ")}`);
    // keep it on one line so it never runs into the side labels below
    for (const size of [15, 14, 13, 12, 11]) { d.fontSize = size; if (d.height <= size * 1.6) break; }
    d.locked = true;
  }
  await section.screenshot({ scale: 0.5 });
}
return { ok: problems.length === 0, problems, warnings, slots: Object.fromEntries(seen), frames, section: section ? section.id : null };
