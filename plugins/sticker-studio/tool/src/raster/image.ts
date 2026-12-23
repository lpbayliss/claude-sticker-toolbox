import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PNG } from "pngjs";
import { renderSvg, type RGBA } from "./resvg.js";

export type { RGBA };

export const MM_PER_INCH = 25.4;
export const mmToPx = (mm: number, dpi: number) => Math.round((mm / MM_PER_INCH) * dpi);
export const pxToMm = (px: number, dpi: number) => (px / dpi) * MM_PER_INCH;

// ---------- sniffing ----------

export type ImageKind = "png" | "jpeg" | "webp" | "gif" | "heic" | "unknown";

export function sniffKind(buf: Uint8Array): ImageKind {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpeg";
  const ascii = (a: number, b: number) => Buffer.from(buf.subarray(a, b)).toString("latin1");
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 3) === "GIF") return "gif";
  if (ascii(4, 8) === "ftyp" && /hei|mif|avi/.test(ascii(8, 12))) return "heic";
  return "unknown";
}

const MIME: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

/** Width and height read from the file header, without decoding. */
export function sniffSize(buf: Uint8Array): { width: number; height: number } {
  const kind = sniffKind(buf);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (kind === "png") return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (kind === "gif") return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  if (kind === "jpeg") {
    let i = 2;
    let orientation = 1;
    let size: { width: number; height: number } | null = null;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = dv.getUint16(i + 2);
      if (marker === 0xe1) orientation = exifOrientation(buf.subarray(i + 4, i + 2 + len)) ?? orientation;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        size = { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
        break;
      }
      i += 2 + len;
    }
    if (!size) throw new Error("Couldn't read the JPEG's size");
    return orientation >= 5 ? { width: size.height, height: size.width } : size;
  }
  if (kind === "webp") {
    const chunk = Buffer.from(buf.subarray(12, 16)).toString("latin1");
    if (chunk === "VP8X") return { width: 1 + (dv.getUint32(24, true) & 0xffffff), height: 1 + (dv.getUint32(27, true) & 0xffffff) };
    if (chunk === "VP8L") {
      const b = dv.getUint32(21, true);
      return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
    }
    return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
  }
  throw new Error(`Unsupported image type (${kind})`);
}

function exifOrientation(seg: Uint8Array): number | undefined {
  if (Buffer.from(seg.subarray(0, 4)).toString("latin1") !== "Exif") return undefined;
  const t = seg.subarray(6);
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const le = t[0] === 0x49;
  const ifd = dv.getUint32(4, le);
  const n = dv.getUint16(ifd, le);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (dv.getUint16(e, le) === 0x0112) return dv.getUint16(e + 8, le);
  }
  return undefined;
}

/** HEIC (iPhone photos) isn't readable here; on a Mac, convert with the built-in sips tool. */
export function toReadableImage(file: string): Buffer {
  const buf = fs.readFileSync(file);
  const kind = sniffKind(buf);
  if (kind !== "heic") return buf;
  if (process.platform !== "darwin") throw new Error(`${path.basename(file)} is HEIC; convert it to JPEG first`);
  const out = path.join(os.tmpdir(), `sticker-${process.pid}-${Date.now()}.jpg`);
  execFileSync("sips", ["-s", "format", "jpeg", file, "--out", out], { stdio: "ignore" });
  const jpg = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  return jpg;
}

export function dataUri(buf: Uint8Array): string {
  const kind = sniffKind(buf);
  const mime = MIME[kind];
  if (!mime) throw new Error(`Can't embed a ${kind} image`);
  return `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
}

// ---------- decode / encode ----------

/** Decode any supported image to RGBA by drawing it with resvg (handles JPEG orientation). */
export async function decodeImage(buf: Uint8Array, maxEdge = 6000): Promise<RGBA> {
  const { width, height } = sniffSize(buf);
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" preserveAspectRatio="none" xlink:href="${dataUri(buf)}"/></svg>`;
  return renderSvg(svg, { width: w });
}

export async function readImage(file: string, maxEdge?: number): Promise<RGBA> {
  return decodeImage(toReadableImage(file), maxEdge);
}

/** Scale an RGBA image to a new width (keeps aspect). */
export async function resize(img: RGBA, width: number): Promise<RGBA> {
  const png = encodePng(img);
  const h = Math.max(1, Math.round((img.height * width) / img.width));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${h}" viewBox="0 0 ${img.width} ${img.height}"><image width="${img.width}" height="${img.height}" xlink:href="${dataUri(png)}"/></svg>`;
  return renderSvg(svg, { width });
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG with a pHYs chunk so other programs read the right physical size. */
export function encodePng(img: RGBA, dpi?: number): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  const raw = PNG.sync.write(png, { colorType: 6 });
  if (!dpi) return raw;
  const ppm = Math.round(dpi / 0.0254);
  const data = Buffer.alloc(9);
  data.writeUInt32BE(ppm, 0);
  data.writeUInt32BE(ppm, 4);
  data.writeUInt8(1, 8);
  const type = Buffer.from("pHYs", "latin1");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(9);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
  const chunk = Buffer.concat([len, type, data, crc]);
  const ihdrEnd = 8 + 25; // signature + IHDR chunk
  return Buffer.concat([raw.subarray(0, ihdrEnd), chunk, raw.subarray(ihdrEnd)]);
}

export function writePng(file: string, img: RGBA, dpi?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(img, dpi));
}

/** DPI from a PNG's pHYs chunk, if it has one. */
export function pngDpi(buf: Uint8Array): number | undefined {
  let i = 8;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  while (i + 8 < buf.length) {
    const len = dv.getUint32(i);
    const type = Buffer.from(buf.subarray(i + 4, i + 8)).toString("latin1");
    if (type === "pHYs" && buf[i + 16] === 1) return Math.round(dv.getUint32(i + 8) * 0.0254);
    if (type === "IDAT") return undefined;
    i += 12 + len;
  }
  return undefined;
}

export function readPngRaw(file: string): RGBA {
  const png = PNG.sync.read(fs.readFileSync(file));
  return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
}

// ---------- alpha tools ----------

export function blank(width: number, height: number): RGBA {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function hasTransparency(img: RGBA, minShare = 0.02): boolean {
  let clear = 0;
  const n = img.width * img.height;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 16) clear++;
  return clear / n >= minShare;
}

export function alphaBBox(img: RGBA, threshold = 8): { x: number; y: number; width: number; height: number } | null {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

export function crop(img: RGBA, x: number, y: number, w: number, h: number): RGBA {
  const out = blank(w, h);
  for (let yy = 0; yy < h; yy++) {
    const sy = y + yy;
    if (sy < 0 || sy >= img.height) continue;
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx;
      if (sx < 0 || sx >= img.width) continue;
      const s = (sy * img.width + sx) * 4;
      const d = (yy * w + xx) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

export type Edge = "top" | "bottom" | "left" | "right";

/**
 * Edges where the picture is cut off by the image border (e.g. a head-and-shoulders photo cut
 * straight across the chest): solid pixels along that border, not just a wisp of fur touching it.
 */
export function cutEdges(img: RGBA, opaque = 200, minShare = 0.03): Edge[] {
  const { width: w, height: h, data } = img;
  const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3] >= opaque;
  const count = (n: number, at: (i: number) => boolean) => {
    let c = 0;
    for (let i = 0; i < n; i++) if (at(i)) c++;
    return c;
  };
  const out: Edge[] = [];
  if (count(w, (i) => solid(i, 0)) >= Math.max(3, w * minShare)) out.push("top");
  if (count(w, (i) => solid(i, h - 1)) >= Math.max(3, w * minShare)) out.push("bottom");
  if (count(h, (i) => solid(0, i)) >= Math.max(3, h * minShare)) out.push("left");
  if (count(h, (i) => solid(w - 1, i)) >= Math.max(3, h * minShare)) out.push("right");
  return out;
}

/** Cut-off edges of a PNG given as bytes (none for other formats, or if it can't be read). */
export function cutEdgesOf(buf: Uint8Array): Edge[] {
  if (sniffKind(buf) !== "png") return [];
  try {
    const png = PNG.sync.read(Buffer.from(buf));
    return cutEdges({ width: png.width, height: png.height, data: new Uint8Array(png.data) });
  } catch {
    return [];
  }
}

/**
 * Trim to the visible pixels plus a margin (fraction of the larger edge). No margin goes on an edge
 * where the picture is cut off, so that edge stays flush and can be lined up with the edge of a card.
 */
export function trimToContent(img: RGBA, marginFrac = 0.02): RGBA {
  const b = alphaBBox(img);
  if (!b) return img;
  const m = Math.round(Math.max(b.width, b.height) * marginFrac);
  const cut = cutEdges(img);
  const top = cut.includes("top") && b.y === 0 ? 0 : m;
  const bottom = cut.includes("bottom") && b.y + b.height === img.height ? 0 : m;
  const left = cut.includes("left") && b.x === 0 ? 0 : m;
  const right = cut.includes("right") && b.x + b.width === img.width ? 0 : m;
  return crop(img, b.x - left, b.y - top, b.width + left + right, b.height + top + bottom);
}

/** True if a ring of `ring` pixels around the edge is fully transparent. */
export function edgeIsClear(img: RGBA, ring = 2, threshold = 2): boolean {
  const { width: w, height: h, data } = img;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= ring && x < w - ring && y >= ring && y < h - ring) continue;
      if (data[(y * w + x) * 4 + 3] > threshold) return false;
    }
  }
  return true;
}

const INF = 1e20;

/** 1D squared distance transform (Felzenszwalb & Huttenlocher). */
function dt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Euclidean distance (in pixels) from each pixel to the nearest pixel where mask is true. */
export function distanceTo(mask: Uint8Array, w: number, h: number): Float32Array {
  const grid = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = mask[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    dt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    dt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(grid[i]);
  return out;
}

/**
 * Add a solid border around the visible shape, so there is a smooth line to cut around.
 * The outline is rounded (a "closing" with radius `smoothPx`) so fur and small gaps don't make a jagged cut.
 * The canvas grows so the border never touches the edge.
 */
export function addBorder(img: RGBA, borderPx: number, smoothPx = borderPx, color: [number, number, number] = [255, 255, 255]): RGBA {
  const pad = Math.ceil(borderPx + smoothPx) + 4;
  const w = img.width + 2 * pad;
  const h = img.height + 2 * pad;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] >= 128) mask[(y + pad) * w + x + pad] = 1;
    }
  }
  // dilate by border + smooth
  const dOut = distanceTo(mask, w, h);
  const grown = new Uint8Array(w * h);
  const r1 = borderPx + smoothPx;
  for (let i = 0; i < w * h; i++) grown[i] = dOut[i] <= r1 ? 1 : 0;
  // erode by smooth: distance from inside to the outside
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) outside[i] = grown[i] ? 0 : 1;
  const dIn = distanceTo(outside, w, h);
  const out = blank(w, h);
  for (let i = 0; i < w * h; i++) {
    const a = Math.max(0, Math.min(1, dIn[i] - smoothPx + 0.5));
    out.data[i * 4] = color[0];
    out.data[i * 4 + 1] = color[1];
    out.data[i * 4 + 2] = color[2];
    out.data[i * 4 + 3] = Math.round(a * 255);
  }
  // put the artwork on top
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const d = ((y + pad) * w + x + pad) * 4;
      const sa = img.data[s + 3] / 255;
      if (sa === 0) continue;
      const da = out.data[d + 3] / 255;
      const oa = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        out.data[d + c] = Math.round((img.data[s + c] * sa + out.data[d + c] * da * (1 - sa)) / oa);
      }
      out.data[d + 3] = Math.round(oa * 255);
    }
  }
  return out;
}

/**
 * Fallback background removal for an image on a plain, even background:
 * flood-fills from the edges through colours close to the edge colour.
 * Returns null if the background isn't plain enough to trust.
 */
export function removePlainBackground(img: RGBA, tolerance = 28): RGBA | null {
  const { width: w, height: h, data } = img;
  const samples: number[][] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 64))) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 64))) { push(0, y); push(w - 1, y); }
  const mean = [0, 1, 2].map((c) => samples.reduce((s, p) => s + p[c], 0) / samples.length);
  const spread = Math.sqrt(samples.reduce((s, p) => s + p.reduce((t, v, c) => t + (v - mean[c]) ** 2, 0), 0) / samples.length);
  if (spread > tolerance) return null;
  const dist = (i: number) => Math.sqrt((data[i] - mean[0]) ** 2 + (data[i + 1] - mean[1]) ** 2 + (data[i + 2] - mean[2]) ** 2);
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (x: number, y: number) => { const p = y * w + x; if (!bg[p] && dist(p * 4) <= tolerance) { bg[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w, y = (p - x) / w;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }
  const out: RGBA = { width: w, height: h, data: new Uint8Array(data) };
  const dEdge = distanceTo(bg, w, h);
  for (let p = 0; p < w * h; p++) {
    if (bg[p]) out.data[p * 4 + 3] = 0;
    else if (dEdge[p] < 2) {
      // soften the first two pixels next to the removed area by colour closeness
      const t = Math.min(1, dist(p * 4) / (tolerance * 2.5));
      out.data[p * 4 + 3] = Math.round(out.data[p * 4 + 3] * Math.max(t, dEdge[p] / 2));
    }
  }
  return out;
}
