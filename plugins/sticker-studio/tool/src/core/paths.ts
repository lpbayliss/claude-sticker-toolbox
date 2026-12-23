import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** Folder of the installed plugin (holds base-specs, sample templates, starter fonts). */
export function pluginRoot(): string {
  if (process.env.CLAUDE_PLUGIN_ROOT) return process.env.CLAUDE_PLUGIN_ROOT;
  // dist/server.mjs or src/core/paths.ts -> walk up until we find base-specs/
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "base-specs"))) return dir;
    dir = path.dirname(dir);
  }
  throw new Error("Could not find the plugin folder (no base-specs/ above the tool).");
}

/** Folder the tool can write to that survives plugin updates (config lives here). */
export function dataDir(): string {
  const dir = process.env.STICKER_DATA_DIR || process.env.CLAUDE_PLUGIN_DATA || path.join(os.homedir(), ".sticker-studio");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function configPath(): string {
  return path.join(dataDir(), "config.json");
}

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/** Safe single path segment: lowercase words joined by dashes. */
export function slug(s: string): string {
  const out = s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!out) throw new Error(`"${s}" can't be turned into a file name`);
  return out;
}

/** Refuse ids that could climb out of a folder. */
export function assertSegment(s: string, what: string): string {
  if (!s || s.includes("/") || s.includes("\\") || s === "." || s === ".." || s.startsWith(".")) {
    throw new Error(`Invalid ${what}: "${s}"`);
  }
  return s;
}

/** Resolve p relative to base, and refuse anything outside base. */
export function within(base: string, p: string): string {
  const full = path.resolve(base, expandHome(p));
  const rel = path.relative(base, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`${p} is outside ${base}`);
  return full;
}
