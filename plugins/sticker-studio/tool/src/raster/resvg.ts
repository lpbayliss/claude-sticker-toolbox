import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

let ready: Promise<void> | null = null;

function wasmPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bundled = path.join(here, "resvg.wasm");
  if (fs.existsSync(bundled)) return bundled;
  const require = createRequire(import.meta.url);
  return require.resolve("@resvg/resvg-wasm/index_bg.wasm");
}

export function initResvg(): Promise<void> {
  if (!ready) ready = initWasm(fs.readFileSync(wasmPath()));
  return ready;
}

export interface RGBA {
  width: number;
  height: number;
  /** Straight (not premultiplied) RGBA, 4 bytes per pixel. */
  data: Uint8Array;
}

export interface RenderOptions {
  /** Output width in pixels. */
  width?: number;
  fontBuffers?: Uint8Array[];
  defaultFontFamily?: string;
  background?: string;
}

/** Render an SVG string to RGBA pixels. */
export async function renderSvg(svg: string, opts: RenderOptions = {}): Promise<RGBA> {
  await initResvg();
  const r = new Resvg(svg, {
    fitTo: opts.width ? { mode: "width", value: Math.round(opts.width) } : { mode: "original" },
    background: opts.background,
    font: {
      loadSystemFonts: false,
      fontBuffers: opts.fontBuffers ?? [],
      defaultFontFamily: opts.defaultFontFamily ?? "Poppins",
    },
    imageRendering: 0,
    shapeRendering: 2,
    textRendering: 1,
  });
  const img = r.render();
  const out: RGBA = { width: img.width, height: img.height, data: new Uint8Array(img.pixels) };
  img.free();
  r.free();
  unpremultiply(out);
  return out;
}

/** resvg returns premultiplied alpha; the rest of the tool works with straight alpha. */
function unpremultiply(img: RGBA): void {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0 || a === 255) continue;
    d[i] = Math.min(255, Math.round((d[i] * 255) / a));
    d[i + 1] = Math.min(255, Math.round((d[i + 1] * 255) / a));
    d[i + 2] = Math.min(255, Math.round((d[i + 2] * 255) / a));
  }
}
