import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

export interface FontFace {
  family: string;
  style: string;
  file: string;
  /** Licence file found beside the font, or null if there is none. */
  licence: string | null;
  font: opentype.Font;
  buffer: Uint8Array;
}

const LICENCE_RE = /^(ofl|license|licence|ufl|apache|copying)/i;
const FONT_RE = /\.(ttf|otf)$/i;

function name(f: opentype.Font, key: string): string | undefined {
  const n = (f.names as unknown as Record<string, Record<string, Record<string, string>>>);
  for (const table of ["windows", "macintosh", "unicode"]) {
    const v = n[table]?.[key]?.en;
    if (v) return v;
  }
  const flat = (f.names as unknown as Record<string, Record<string, string>>)[key]?.en;
  return flat;
}

function findLicence(dir: string, stopAt: string): string | null {
  let d = dir;
  for (;;) {
    const hit = fs.readdirSync(d).find((f) => LICENCE_RE.test(f));
    if (hit) return path.join(d, hit);
    if (path.resolve(d) === path.resolve(stopAt)) return null;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export class FontLibrary {
  readonly faces: FontFace[] = [];

  constructor(dirs: string[]) {
    for (const root of dirs) {
      if (!fs.existsSync(root)) continue;
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(p);
          else if (FONT_RE.test(entry.name)) this.add(p, root);
        }
      };
      walk(root);
    }
  }

  private add(file: string, root: string) {
    const buf = fs.readFileSync(file);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    let font: opentype.Font;
    try {
      font = opentype.parse(ab);
    } catch {
      return; // not a usable font file
    }
    const family = name(font, "preferredFamily") ?? name(font, "typographicFamily") ?? name(font, "fontFamily") ?? path.basename(file, path.extname(file));
    const style = name(font, "preferredSubfamily") ?? name(font, "typographicSubfamily") ?? name(font, "fontSubfamily") ?? "Regular";
    this.faces.push({ family, style, file, licence: findLicence(path.dirname(file), root), font, buffer: new Uint8Array(buf) });
  }

  families(): { family: string; styles: string[]; licensed: boolean }[] {
    const map = new Map<string, { styles: string[]; licensed: boolean }>();
    for (const f of this.faces) {
      const e = map.get(f.family) ?? { styles: [], licensed: true };
      e.styles.push(f.style);
      e.licensed &&= f.licence !== null;
      map.set(f.family, e);
    }
    return [...map.entries()].map(([family, e]) => ({ family, ...e })).sort((a, b) => a.family.localeCompare(b.family));
  }

  find(family: string, style = "Regular"): FontFace {
    const fam = this.faces.filter((f) => f.family.toLowerCase() === family.toLowerCase());
    if (!fam.length) {
      throw new Error(`Font "${family}" isn't in the fonts folder. Installed: ${this.families().map((f) => f.family).join(", ") || "none"}`);
    }
    return (
      fam.find((f) => f.style.toLowerCase() === style.toLowerCase()) ??
      fam.find((f) => f.style.toLowerCase() === "regular") ??
      fam[0]
    );
  }

  has(family: string): boolean {
    return this.faces.some((f) => f.family.toLowerCase() === family.toLowerCase());
  }

  buffers(): Uint8Array[] {
    return this.faces.map((f) => f.buffer);
  }
}

// ---------- text layout ----------

export interface TextBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextStyle {
  size_pt: number;
  min_size_pt?: number;
  line_height?: number;
  align?: "start" | "middle" | "end";
  valign?: "top" | "middle" | "bottom";
  max_lines?: number;
  uppercase?: boolean;
  letter_spacing_em?: number;
}

export interface TextResult {
  /** SVG path data in the template's millimetre coordinates. */
  d: string;
  size_pt: number;
  lines: string[];
  overflow: boolean;
}

const PT_TO_MM = 25.4 / 72;

function lineWidth(font: opentype.Font, text: string, sizeMm: number, spacingEm: number): number {
  return font.getAdvanceWidth(text, sizeMm, { kerning: true }) + Math.max(0, text.length - 1) * spacingEm * sizeMm;
}

function wrap(font: opentype.Font, text: string, sizeMm: number, maxWidth: number, spacingEm: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(""); continue; }
    let cur = words[0];
    for (const w of words.slice(1)) {
      const next = `${cur} ${w}`;
      if (lineWidth(font, next, sizeMm, spacingEm) <= maxWidth) cur = next;
      else { lines.push(cur); cur = w; }
    }
    lines.push(cur);
  }
  return lines;
}

/** Fit text into a box: wrap, then shrink in half-point steps until it fits. */
export function layoutText(font: opentype.Font, raw: string, box: TextBox, style: TextStyle): TextResult {
  const text = style.uppercase ? raw.toUpperCase() : raw;
  const lh = style.line_height ?? 1.15;
  const spacing = style.letter_spacing_em ?? 0;
  const maxLines = style.max_lines ?? 3;
  const minPt = style.min_size_pt ?? Math.max(6, style.size_pt * 0.5);
  const asc = font.ascender / font.unitsPerEm;
  const desc = -font.descender / font.unitsPerEm;

  let pt = style.size_pt;
  let lines: string[] = [];
  let fits = false;
  for (; pt >= minPt - 1e-6; pt -= 0.5) {
    const size = pt * PT_TO_MM;
    lines = wrap(font, text, size, box.width, spacing);
    const widest = Math.max(...lines.map((l) => lineWidth(font, l, size, spacing)));
    const height = (lines.length - 1) * size * lh + (asc + desc) * size;
    if (lines.length <= maxLines && widest <= box.width + 1e-6 && height <= box.height + 1e-6) { fits = true; break; }
  }
  if (!fits) pt = minPt;
  const size = pt * PT_TO_MM;
  if (!fits) lines = wrap(font, text, size, box.width, spacing);

  const blockH = (lines.length - 1) * size * lh + (asc + desc) * size;
  const valign = style.valign ?? "middle";
  const top = valign === "top" ? box.y : valign === "bottom" ? box.y + box.height - blockH : box.y + (box.height - blockH) / 2;
  const parts: string[] = [];
  lines.forEach((line, i) => {
    const w = lineWidth(font, line, size, spacing);
    const align = style.align ?? "middle";
    const x = align === "start" ? box.x : align === "end" ? box.x + box.width - w : box.x + (box.width - w) / 2;
    const y = top + asc * size + i * size * lh;
    if (!spacing) {
      parts.push(font.getPath(line, x, y, size, { kerning: true }).toPathData(3));
    } else {
      let cx = x;
      for (const ch of line) {
        parts.push(font.getPath(ch, cx, y, size).toPathData(3));
        cx += font.getAdvanceWidth(ch, size) + spacing * size;
      }
    }
  });
  return { d: parts.join(" "), size_pt: Math.round(pt * 10) / 10, lines, overflow: !fits };
}
