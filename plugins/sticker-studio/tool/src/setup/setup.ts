import fs from "node:fs";
import path from "node:path";
import { configExists, defaultStudioDir, loadConfig, newConfig, saveConfig, studio, type Config } from "../core/config.js";
import { configPath, dataDir, expandHome, pluginRoot } from "../core/paths.js";
import { secretSource } from "../core/secrets.js";
import { renderSvg } from "../raster/resvg.js";
import { FontLibrary } from "../text/fonts.js";
import { listTemplates } from "../template/store.js";
import { listStyles } from "../style/store.js";
import { openaiKeyWorks } from "../subject/apis.js";
import { figmaReadsThisMonth } from "../template/figma.js";

export interface DoctorCheck {
  name: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
  fix?: string;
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
    const hers = templates.filter((t) => t.source !== "sample");
    checks.push({ name: "Templates", ok: true, optional: true, detail: hers.length ? `${hers.length} of her templates (${hers.filter((t) => t.source === "figma").length} from Figma)` : "None yet: new designs are drawn in her Figma file (design-in-figma)" });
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

  const figma = secretSource("figma");
  const reads = cfg ? figmaReadsThisMonth(cfg) : 0;
  checks.push({ name: "Figma connector", ok: true, optional: true, detail: "Checked by Claude, not by this tool: the Figma connector's tools (use_figma, whoami) must be available in Claude to draw her designs" });
  checks.push({
    name: "Figma token",
    ok: figma !== "missing",
    detail: figma === "missing" ? "Not set: needed to bring templates in from her Figma file" : `Found (from ${figma}); ${reads} Figma API read${reads === 1 ? "" : "s"} used this month (each import uses 2, however many templates it brings in)`,
    fix: figma === "missing" ? "Make a personal access token in Figma (Settings > Security) and add it in the plugin settings; see the README" : undefined,
  });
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
export function studioInit(opts: { studio_dir?: string; samples?: boolean } = {}): InitResult {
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
  // Her templates are designed in Figma. The bundled samples are only copied in when asked (tests, demos).
  const samples = path.join(root, "sample-templates");
  for (const kind of opts.samples ? fs.readdirSync(samples) : []) {
    for (const name of fs.readdirSync(path.join(samples, kind))) {
      copyDirNoOverwrite(path.join(samples, kind, name), path.join(cfg.studio_dir, "templates", kind, name), templatesAdded, `${kind}/${name}`);
    }
  }
  return { studio_dir: cfg.studio_dir, config: configPath(), created, fonts_added: fontsAdded, templates_added: templatesAdded };
}

export function dataLocation(): string {
  return dataDir();
}
