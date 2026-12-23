import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { configExists, defaultStudioDir, loadConfig, newConfig, saveConfig, studio, type Config } from "../core/config.js";
import { configPath, dataDir, expandHome, pluginRoot } from "../core/paths.js";
import { secretSource } from "../core/secrets.js";
import { renderSvg } from "../raster/resvg.js";
import { FontLibrary } from "../text/fonts.js";
import { listTemplates } from "../template/store.js";
import { listStyles } from "../style/store.js";
import { openaiKeyWorks } from "../subject/apis.js";

export interface DoctorCheck {
  name: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
  fix?: string;
}

function run(cmd: string, args: string[]): string | null {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000 }).trim();
  } catch {
    return null;
  }
}

export function fontDirs(cfg?: Config): string[] {
  return cfg ? [studio.fonts(cfg)] : [path.join(pluginRoot(), "starter-fonts")];
}

export async function doctor(opts: { check_key_online?: boolean } = {}): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({ name: "Node", ok: major >= 18, detail: `Node ${process.versions.node}`, fix: major >= 18 ? undefined : "Install the current Node LTS from nodejs.org" });

  try {
    await renderSvg('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>');
    checks.push({ name: "Render engine", ok: true, detail: "SVG renderer works" });
  } catch (e) {
    checks.push({ name: "Render engine", ok: false, detail: (e as Error).message, fix: "Reinstall the plugin" });
  }

  let cfg: Config | null = null;
  if (!configExists()) {
    checks.push({ name: "Studio", ok: false, detail: "Not set up yet", fix: "Run studio_init" });
  } else {
    try {
      cfg = loadConfig();
      const ok = fs.existsSync(cfg.studio_dir);
      checks.push({ name: "Studio", ok, detail: ok ? `Studio folder: ${cfg.studio_dir}` : `Studio folder ${cfg.studio_dir} is missing`, fix: ok ? undefined : "Run studio_init again" });
    } catch (e) {
      checks.push({ name: "Studio", ok: false, detail: (e as Error).message, fix: `Check ${configPath()}` });
    }
  }

  if (cfg) {
    const lib = new FontLibrary(fontDirs(cfg));
    const fams = lib.families();
    const unlicensed = fams.filter((f) => !f.licensed).map((f) => f.family);
    checks.push({
      name: "Fonts",
      ok: fams.length > 0 && unlicensed.length === 0,
      detail: `${fams.length} font families${unlicensed.length ? `; no licence file for ${unlicensed.join(", ")}` : ", all with licence files"}`,
      fix: fams.length === 0 ? "Run studio_init to install the starter fonts" : unlicensed.length ? "Add each font's licence file (OFL.txt) beside it, or remove the font" : undefined,
    });
    const templates = listTemplates(cfg);
    checks.push({ name: "Templates", ok: templates.length > 0, detail: `${templates.length} templates`, fix: templates.length ? undefined : "Run studio_init to add the sample templates" });
    const styles = listStyles(cfg);
    checks.push({ name: "Styles", ok: true, optional: true, detail: styles.length ? `${styles.length} styles: ${styles.map((s) => s.name).join(", ")}` : "No styles yet; setup can make the first one with her" });
  }

  const openai = secretSource("openai");
  if (openai === "missing") {
    checks.push({ name: "OpenAI key", ok: false, detail: "No OpenAI API key found", fix: "Add it in the plugin's settings (sticker-studio > Configure), or to the Keychain; see the README" });
  } else if (opts.check_key_online) {
    const r = await openaiKeyWorks();
    checks.push({ name: "OpenAI key", ok: r.ok, detail: `${r.message} (from ${openai})` });
  } else {
    checks.push({ name: "OpenAI key", ok: true, detail: `Found (from ${openai})` });
  }
  const fal = secretSource("fal");
  checks.push({ name: "fal key", ok: fal !== "missing", optional: true, detail: fal === "missing" ? "Not set (optional: better fur cut-outs and enlarging small photos)" : `Found (from ${fal})` });

  if (process.platform === "darwin") {
    const def = run("lpstat", ["-d"]);
    const printers = run("lpstat", ["-p"]) ?? "";
    const epson = /8550/.test(printers);
    checks.push({ name: "Printer", ok: epson, optional: true, detail: `${def ?? "No default printer"}${epson ? "; the ET-8550 is installed" : "; no ET-8550 found"}`, fix: epson ? undefined : "Add the Epson ET-8550 in System Settings > Printers & Scanners" });
    const apps = fs.existsSync("/Applications") ? fs.readdirSync("/Applications").filter((a) => /leonardo|siser/i.test(a)) : [];
    checks.push({ name: "Leonardo", ok: apps.length > 0, optional: true, detail: apps.length ? `Found ${apps.join(", ")}` : "Leonardo Design Studio isn't in Applications", fix: apps.length ? undefined : "Install Leonardo Design Studio from Siser" });
  } else {
    checks.push({ name: "Computer", ok: true, optional: true, detail: `${process.platform}: printer and Leonardo checks only run on a Mac` });
  }
  return checks;
}

export interface InitResult {
  studio_dir: string;
  config: string;
  created: string[];
  fonts_added: string[];
  templates_added: string[];
}

function copyDirNoOverwrite(src: string, dest: string, added: string[], label: string) {
  if (fs.existsSync(dest)) return;
  fs.cpSync(src, dest, { recursive: true });
  added.push(label);
}

/** Create (or repair) the studio folder and config. Never deletes or overwrites her files. */
export function studioInit(opts: { studio_dir?: string } = {}): InitResult {
  let cfg: Config;
  if (configExists()) {
    cfg = loadConfig();
    if (opts.studio_dir && expandHome(opts.studio_dir) !== cfg.studio_dir) {
      cfg.studio_dir = expandHome(opts.studio_dir);
    }
  } else {
    cfg = newConfig(expandHome(opts.studio_dir ?? defaultStudioDir()));
  }
  saveConfig(cfg);
  const created: string[] = [];
  for (const sub of ["orders", "templates", "styles", "fonts", "archive", "logs", "base-specs", "inbox"]) {
    const p = path.join(cfg.studio_dir, sub);
    if (!fs.existsSync(p)) { fs.mkdirSync(p, { recursive: true }); created.push(sub); }
  }
  const readme = path.join(cfg.studio_dir, "README.txt");
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, [
      "Sticker Studio",
      "",
      "orders/     one folder per order: order.yaml, photos, pets, print files, proofs",
      "templates/  your designs, one folder per product and template, every version kept",
      "styles/     your pet art styles, every version kept",
      "fonts/      open-licence fonts, each with its licence file",
      "inbox/      drop customer photos here if that's easiest",
      "archive/    finished orders",
      "logs/       a record of image API calls, for costs",
      "base-specs/ optional overrides for product sizes",
      "",
    ].join("\n"));
  }
  const root = pluginRoot();
  const fontsAdded: string[] = [];
  const starter = path.join(root, "starter-fonts");
  for (const fam of fs.readdirSync(starter)) copyDirNoOverwrite(path.join(starter, fam), path.join(cfg.studio_dir, "fonts", fam), fontsAdded, fam);
  const templatesAdded: string[] = [];
  const samples = path.join(root, "sample-templates");
  for (const kind of fs.readdirSync(samples)) {
    for (const name of fs.readdirSync(path.join(samples, kind))) {
      copyDirNoOverwrite(path.join(samples, kind, name), path.join(cfg.studio_dir, "templates", kind, name), templatesAdded, `${kind}/${name}`);
    }
  }
  return { studio_dir: cfg.studio_dir, config: configPath(), created, fonts_added: fontsAdded, templates_added: templatesAdded };
}

export function dataLocation(): string {
  return dataDir();
}
