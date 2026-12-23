// Renders assets/placeholder-pet.svg to the PNG the tool uses for previews and tests.
import fs from "node:fs";
import path from "node:path";
import { renderSvg } from "../src/raster/resvg.js";
import { writePng, trimToContent } from "../src/raster/image.js";
const assets = path.resolve(import.meta.dirname, "../../assets");
const svg = fs.readFileSync(path.join(assets, "placeholder-pet.svg"), "utf8");
const img = await renderSvg(svg, { width: 1400 });
writePng(path.join(assets, "placeholder-pet.png"), trimToContent(img, 0.01));
console.log("ok");
const art = fs.readFileSync(path.join(assets, "placeholder-art.svg"), "utf8");
writePng(path.join(assets, "placeholder-art.png"), await renderSvg(art, { width: 1600 }));
console.log("art ok");
