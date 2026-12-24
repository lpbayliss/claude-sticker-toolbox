// Sticker Studio: set up a template's place in her Figma file (run with the Figma connector's use_figma).
// Makes one numbered section for the template, in the row of its product, with an empty frame per side
// at the exact size and locked labels around the frames. Labels are notes only and are never imported.
// Running it again for the same template finds the existing frames instead of making new ones.
// CONFIG comes from the sticker tool's figma_design_kit.
const C = __CONFIG__;

await Promise.all([figma.loadFontAsync({ family: "Poppins", style: "Bold" }), figma.loadFontAsync({ family: "Poppins", style: "Regular" })]);
const hex = (h) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });

// Templates live on a page called "Templates" if there is one, otherwise on the first page.
let page = figma.currentPage;
const named = figma.root.children.find((p) => p.name.trim().toLowerCase() === "templates");
if (named && named.id !== page.id) { await figma.setCurrentPageAsync(named); page = named; }

const isTemplateSection = (n) => n.type === "SECTION" && /^\d{2,}\s/.test(n.name);
const sections = page.children.filter(isTemplateSection);
const detailsOf = (s) => { const d = s.children.find((c) => c.type === "TEXT" && c.name === "label / details"); return d ? d.characters : ""; };

// Already set up? Reuse it.
for (const s of sections) {
  const frames = s.children.filter((c) => c.type === "FRAME" && C.sides.some((side) => c.name === `${C.name} / ${side.id}`));
  if (frames.length) {
    const ids = Object.fromEntries(frames.map((f) => [f.name.split(" / ").pop(), f.id]));
    const links = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, `https://www.figma.com/design/${C.file_key || figma.fileKey}/x?node-id=${id.replace(":", "-")}`]));
    return { existing: true, page: page.name, section: s.id, section_name: s.name, frames: ids, links, note: "This template already has a section; draw in these frames." };
  }
}

const num = sections.reduce((m, s) => Math.max(m, parseInt(s.name, 10) || 0), 0) + 1;
const NN = String(num).padStart(2, "0");
const GAP = 60, PAD = 40, TOP = 144, BETWEEN = 84;
const maxW = Math.max(...C.sides.map((s) => s.w));
const secW = maxW + 2 * PAD;
let y = TOP; const ys = [];
for (const s of C.sides) { ys.push(y); y += s.h + BETWEEN; }
const secH = y - BETWEEN + 50;

// Its row: the sections of the same product. A new product starts a new row below everything.
const row = sections.filter((s) => detailsOf(s).includes(`template: ${C.kind} /`));
let x, top;
if (row.length) {
  x = Math.max(...row.map((s) => s.x + s.width)) + GAP;
  top = Math.min(...row.map((s) => s.y));
} else {
  const bottom = page.children.reduce((m, n) => Math.max(m, n.y + n.height), -Infinity);
  x = 0; top = Number.isFinite(bottom) ? bottom + 200 : 0;
}

const created = [];
const sec = figma.createSection(); page.appendChild(sec);
sec.name = `${NN} ${C.title} · ${C.style}`; sec.x = x; sec.y = top; sec.resizeWithoutConstraints(secW, secH);
sec.fills = [{ type: "SOLID", color: hex("#F7F7F8") }]; created.push(sec.id);

const label = (name, chars, style, size, col, lx, ly, opts = {}) => {
  const t = figma.createText(); t.fontName = { family: "Poppins", style }; t.characters = chars; t.fontSize = size;
  t.fills = [{ type: "SOLID", color: hex(col) }];
  if (opts.ls) t.letterSpacing = { unit: "PERCENT", value: opts.ls };
  sec.appendChild(t);
  if (opts.w) { t.textAutoResize = "HEIGHT"; t.resize(opts.w, t.height); t.textAlignHorizontal = opts.align ?? "LEFT"; }
  t.x = opts.center ? lx - t.width / 2 : lx; t.y = ly; t.name = `label / ${name}`; t.locked = true; created.push(t.id); return t;
};
if (!row.length) {
  // first template of this product: a row heading above the section
  const h = figma.createText(); h.fontName = { family: "Poppins", style: "Bold" }; h.characters = C.product_label; h.fontSize = 28;
  h.fills = [{ type: "SOLID", color: hex("#1C1C1F") }]; page.appendChild(h); h.x = x; h.y = top - 60; h.name = `label / row / ${C.kind}`; h.locked = true; created.push(h.id);
}
label("title", `${NN}  ${C.title}`, "Bold", 32, "#1C1C1F", PAD, 28);
label("details", `${C.style}  ·  template: ${C.kind} / ${C.name}  ·  fonts: set when checked`, "Regular", 15, "#62636C", PAD, 76, { w: maxW });

const frames = {};
C.sides.forEach((side, i) => {
  const f = figma.createFrame(); sec.appendChild(f);
  f.name = `${C.name} / ${side.id}`; f.resize(side.w, side.h); f.x = PAD; f.y = ys[i]; f.clipsContent = true;
  f.fills = C.cut === "contour" ? [] : [{ type: "SOLID", color: hex("#FFFFFF") }];
  // safe-zone guide: layout grids show in Figma but are never exported
  if (C.safe_px > 0) f.layoutGrids = [
    { pattern: "COLUMNS", alignment: "STRETCH", count: 1, gutterSize: 0, offset: C.safe_px, visible: true, color: { r: 0.24, g: 0.39, b: 0.87, a: 0.08 } },
    { pattern: "ROWS", alignment: "STRETCH", count: 1, gutterSize: 0, offset: C.safe_px, visible: true, color: { r: 0.24, g: 0.39, b: 0.87, a: 0.08 } },
  ];
  frames[side.id] = f.id; created.push(f.id);
  const tag = side.id.toLowerCase();
  label(`${tag} side`, `${side.id.toUpperCase()}${side.panels ? "   " + side.panels.join("  |  ") : ""}`, "Bold", 13, "#1C1C1F", PAD, f.y - 26, { ls: 8 });
  label(`${tag} size`, C.size_label, "Regular", 13, "#62636C", PAD, f.y - 26, { w: maxW, align: "RIGHT" });
  if (C.fold_px != null) {
    const r = figma.createRectangle(); r.resize(2, 14); r.x = PAD + C.fold_px - 1; r.y = f.y + side.h + 4;
    r.fills = [{ type: "SOLID", color: hex("#30A46C") }]; sec.appendChild(r); r.name = `label / ${tag} fold mark`; r.locked = true; created.push(r.id);
    label(`${tag} fold`, "fold", "Regular", 12, "#30A46C", PAD + C.fold_px, f.y + side.h + 20, { center: true });
    if (side.panels) {
      label(`${tag} left panel`, side.panels[0].split(" ")[0], "Regular", 12, "#62636C", PAD + C.fold_px / 2, f.y + side.h + 6, { center: true });
      label(`${tag} right panel`, side.panels[1].split(" ")[0], "Regular", 12, "#62636C", PAD + C.fold_px + (side.w - C.fold_px) / 2, f.y + side.h + 6, { center: true });
    }
  }
});

// A page title the first time the file gets a template
if (!page.children.some((n) => n.name === "label / page title")) {
  const left = Math.min(0, ...page.children.filter((n) => n.id !== sec.id).map((n) => n.x));
  const t = figma.createText(); t.fontName = { family: "Poppins", style: "Bold" }; t.characters = "Sticker Studio  ·  Templates"; t.fontSize = 48;
  t.fills = [{ type: "SOLID", color: hex("#1C1C1F") }]; page.appendChild(t); t.x = Math.min(left, x); t.y = Math.min(top, ...page.children.map((n) => n.y)) - 220;
  t.name = "label / page title"; t.locked = true; created.push(t.id);
}

const links = Object.fromEntries(Object.entries(frames).map(([k, id]) => [k, `https://www.figma.com/design/${C.file_key || figma.fileKey}/x?node-id=${id.replace(":", "-")}`]));
return { existing: false, page: page.name, section: sec.id, section_name: sec.name, number: num, frames, links, createdNodeIds: created };
