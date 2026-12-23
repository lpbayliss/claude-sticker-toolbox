// Bundles the MCP server into one file so her Mac needs only Node: no npm install.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const out = path.join(root, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: [path.join(root, "src/server.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  outfile: path.join(out, "server.mjs"),
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: "eof",
  logLevel: "warning",
});
fs.copyFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm"), path.join(out, "resvg.wasm"));
const size = (f) => (fs.statSync(path.join(out, f)).size / 1024 / 1024).toFixed(1) + " MB";
console.log(`dist/server.mjs ${size("server.mjs")}, dist/resvg.wasm ${size("resvg.wasm")}`);
