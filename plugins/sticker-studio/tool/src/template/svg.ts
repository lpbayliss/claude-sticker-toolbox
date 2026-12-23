/** Small, dependency-free helpers for the SVG conventions templates use. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Find the element with this id; returns its full text and attributes. */
export function findElement(svg: string, id: string): { start: number; end: number; tag: string; attrs: Record<string, string> } | null {
  const re = new RegExp(`<([a-zA-Z][\\w:-]*)\\b[^>]*\\bid\\s*=\\s*["']${escapeRe(id)}["'][^>]*?(/?)>`, "s");
  const m = re.exec(svg);
  if (!m) return null;
  const tag = m[1];
  const attrs = parseAttrs(m[0]);
  let end = m.index + m[0].length;
  if (!m[2]) {
    // not self-closing: find the matching close tag (same tag, counting nesting)
    const open = new RegExp(`<${tag}\\b[^>]*?(/?)>|</${tag}\\s*>`, "g");
    open.lastIndex = end;
    let depth = 1;
    let mm: RegExpExecArray | null;
    while ((mm = open.exec(svg))) {
      if (mm[0].startsWith("</")) depth--;
      else if (!mm[1]) depth++;
      if (depth === 0) { end = mm.index + mm[0].length; break; }
    }
  }
  return { start: m.index, end, tag, attrs };
}

export function parseAttrs(tagText: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagText))) out[m[1]] = m[3] ?? m[4];
  return out;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Box of a slot element. Slots must be <rect> elements with x, y, width and height (no transforms). */
export function slotBox(svg: string, id: string): Box {
  const el = findElement(svg, id);
  if (!el) throw new Error(`Slot ${id} isn't in the SVG`);
  const num = (k: string, def?: number) => {
    const v = el.attrs[k];
    if (v === undefined) {
      if (def !== undefined) return def;
      throw new Error(`Slot ${id} needs a ${k} attribute`);
    }
    const n = parseFloat(v);
    if (!Number.isFinite(n)) throw new Error(`Slot ${id} has a bad ${k}: ${v}`);
    return n;
  };
  if (el.attrs.transform) throw new Error(`Slot ${id} has a transform; slots must be plain rectangles`);
  return { x: num("x", 0), y: num("y", 0), width: num("width"), height: num("height") };
}

export function replaceElement(svg: string, id: string, replacement: string): string {
  const el = findElement(svg, id);
  if (!el) throw new Error(`Element ${id} isn't in the SVG`);
  return svg.slice(0, el.start) + replacement + svg.slice(el.end);
}

/** Remove every element whose id starts with a prefix (e.g. "guide"). */
export function removeById(svg: string, prefix: string): string {
  for (let i = 0; i < 100; i++) {
    const m = new RegExp(`\\bid\\s*=\\s*["'](${escapeRe(prefix)}[^"']*)["']`).exec(svg);
    if (!m) break;
    svg = replaceElement(svg, m[1], "");
  }
  return svg;
}

export function viewBox(svg: string): [number, number, number, number] {
  const root = /<svg\b[^>]*>/s.exec(svg);
  if (!root) throw new Error("Not an SVG file");
  const vb = parseAttrs(root[0]).viewBox;
  if (!vb) throw new Error("The SVG has no viewBox; templates use a viewBox in millimetres");
  const n = vb.trim().split(/[\s,]+/).map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) throw new Error(`Bad viewBox: ${vb}`);
  return n as [number, number, number, number];
}

/** Set the root's width/height to millimetres so physical size is explicit. */
export function setPhysicalSize(svg: string, wMm: number, hMm: number): string {
  return svg.replace(/<svg\b([^>]*)>/s, (_all, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, "");
    return `<svg${cleaned} width="${wMm}mm" height="${hMm}mm">`;
  });
}

/** Exact pixel size for rendering: the viewBox stays in mm, stretched by well under a pixel to hit whole pixels. */
export function setPixelSize(svg: string, wPx: number, hPx: number): string {
  return svg.replace(/<svg\b([^>]*)>/s, (_all, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/g, "");
    return `<svg${cleaned} width="${wPx}" height="${hPx}" preserveAspectRatio="none">`;
  });
}

export function ids(svg: string): string[] {
  return [...svg.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

/** Add content just before </svg>. */
export function appendToRoot(svg: string, content: string): string {
  const i = svg.lastIndexOf("</svg>");
  if (i < 0) throw new Error("Not an SVG file");
  return svg.slice(0, i) + content + svg.slice(i);
}

/** Make sure xlink is declared when we add xlink:href images. */
export function ensureXlink(svg: string): string {
  if (/xmlns:xlink=/.test(svg)) return svg;
  return svg.replace(/<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
}
