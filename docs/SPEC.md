# How the sticker toolbox fits together

The toolbox's job is the design work for a custom pet sticker and card business, ending at finished, full-resolution files. What happens to the files afterwards (printing, cutting) is outside it.

## Pieces

- **Skills** (`plugins/sticker-studio/skills/`) hold the order of steps and the judgement: what to ask, when to stop for her, how to check a likeness, how to brief artwork. Workflow skills (`process-order`, `new-template`, `setup`) run task skills in order; task skills (`intake`, `prep-subject`, `design-art`, `create`, `layout-sheet`, `preflight`, `proof`, `create-template`, `modify-template`) each do one job and can be run alone.
- **The sticker MCP server** (`tool/`) does everything that must be exact: schemas, Figma import, image model calls, rendering, layout, checks.
- **Figma** is where templates are designed. The toolbox imports frames from it and never needs it per order.
- **The studio folder** (`~/StickerStudio` by default, set in `config.json` inside the plugin's data folder) holds all of her data. The repo holds none.

## Order flow

```
message --intake--> order.yaml (pets with keep list and pose; items with theme, template, words)
  --prep-subject (per pet, OpenAI edit)--> subjects/<pet>/round-N/variant-*.png
        refine: from_variant + change --> next round       her pick --> approved.png
  --design-art (per art slot, OpenAI)--> art/item<N>-<field>/round-N/variant-*.png --her pick--> approved
  --create--> render/*.png (every side at 300 dpi, bleed or cut border)
              print/contour/*.png     (cut-to-shape pieces packed onto transparent pages, or a designed sticker page)
              print/straight/*.pdf    (grid, bleed, crop marks, back pages for two-sided pieces)
  --preflight--> preflight.md
  --proof--> proof/*.png (watermarked, trimmed)
```

`order.yaml` is the only state, so an order can be resumed at any point. `create` records each item's `template_version`, so a reorder renders the same design even after the template changes.

## Templates

`templates/<kind>/<name>/v<N>/` holds `spec.json`, one SVG per side, any images, and `preview.png`; `current.json` points at the version new orders use. Every save is a new version.

A template's spec is merged over its product's base spec (`base-specs/<kind>.json`): trim, bleed, safe zone, cut (`contour` or `straight`), sides, fold, two-sided arrangement, cut border, `layout` (`pack`, or `page` for a design that is already a whole sheet) and `cycle_subjects`.

Slots are `<rect id="slot-...">` in the SVG plus an entry in `spec.slots`:

- `subject`: a pet, placed by `fit` and `align`;
- `text`: the customer's words for a field, wrapped and shrunk to fit with opentype.js and written as outlines;
- `art`: generated artwork for a field, with a `brief` and optional `sample`.

### From Figma

Every template is designed in her Figma file. Claude draws new designs there itself with the Figma connector (`use_figma`), following the `design-in-figma` skill:

1. `figma_design_kit` returns the frame sizes in Figma pixels (4 px per mm, bleed included), the safe margin and fold, the studio's fonts, and two scripts from `figma-scripts/` with their config filled in.
2. `place.js` (run with `use_figma`) finds the templates page (one named "Templates", else the first page), continues the section numbering, and adds a section `NN <Title> · <Style>` in the row of sections for the same product (found from the sections' `label / details` text; a new product starts a new row with a heading). It makes one frame per side named `<template-name> / <side>` with a safe-margin layout grid, and locked `label / ...` text around the frames: title, details (style, template, fonts), side and size, fold and panels. If frames with those names exist, it returns them instead.
3. Claude draws in the frames. The kit's `one_call_script` wraps `place.js` and `check.js` around her drawing code, so a whole design is one `use_figma` call (the connector allows about 20 calls a month on Figma's free plan, `use_figma` included). `check.js` makes the import's checks inside Figma (sizes, slot names and export ids, fonts, Fixed size, safe zone, fold, fills, labels outside frames), updates the fonts on the label, and screenshots the section. It uses no REST reads.

`figma_import` takes a frame link per side; `figma_import_many` takes several templates (new, or existing ones to pull again) from one file. Either makes two Figma API reads in all: `GET /v1/files/:key/nodes` (layer names, boxes, text styles) and `GET /v1/images/:key?format=svg&svg_include_id=true&svg_outline_text=true` (the artwork), each with every frame id. Layers named `slot-subject[-N]`, `slot-text-<field>` and `slot-art-<field>` become slot rectangles in place, so stacking order is kept; text slots take their font, weight, size, colour, alignment, line height and sample from the Figma text layer. A pet slot drawn to the frame's edge may run into the bleed. The SVG stays in Figma's pixel units and the spec records `units_per_mm`; the frame must have the proportions of trim plus bleed. For cut-to-shape products the frame's own fill is removed. The spec records the file and node ids, and `figma_reimport` pulls the same frames again as a new version, keeping tuned slot settings.

Figma limits these endpoints on some plans (20 a month for View and Collab seats on the Starter plan), and limits the Figma MCP server's calls too, so Claude avoids its read tools and gets screenshots from the combined script. `figma_import_svg` takes hand-exported SVGs (with ids) and makes no reads, for when the token is missing or the limit is reached. Each read is logged in `logs/api-calls.jsonl`, and the doctor shows the month's count.

The bundled `sample-templates/` are for tests and the setup check (`template_preview` with `bundled_sample`); `studio_init` copies them into a studio only with `samples: true`, and `template_list` marks any it finds as `source: sample`.

## Design generation

- **Pets:** `subject_prepare` sends the chosen photo (plus up to four style examples) to OpenAI's image edit endpoint, one request per variant run together, with the style, pose and keep list in the prompt and a transparent background. With `from_variant`, the chosen variant and the photo are sent instead, asking for only the requested change. Opaque results are cut out by fal (if set up) or a local plain-background method.
- **Art:** `art_generate` sizes the image to the art slot's shape at the largest size the model accepts (edges multiples of 16, at most 3840, at most 8.29 MP), describes where the pet and the words sit so those areas stay calm, and bans lettering. It uses the generate endpoint, or the edit endpoint when there are references, a style or a variant to refine.

## Rendering and layout

1. Slots are filled; resvg (WebAssembly) renders each side at the studio dpi (300) to exact pixel sizes.
2. Cut-to-shape pieces get a border: a distance-transform dilation of the artwork's alpha, rounded so fur doesn't make a jagged line, then trimmed to a 0.5 mm margin (a whole designed page keeps its size).
3. Cut-to-shape pieces are packed bottom-left onto page-size transparent PNGs inside the page margins. Straight-cut pieces go in a PDF grid (rotated if more fit), with crop marks and back pages placed for a long-edge flip.

## Secrets

The OpenAI key, Figma token and fal key come from the plugin's `userConfig` (sensitive, kept in Claude's credential store and passed to the server as environment variables) or the macOS Keychain (service `sticker-studio`, accounts `openai`, `figma`, `fal`). They are never written to the studio or the repo.

## MCP tools

Setup: `studio_doctor`, `studio_init`, `studio_config_get`, `studio_page_save`, `studio_settings_save`, `fonts_list`, `fonts_add`.
Orders: `order_schema`, `order_list`, `order_get`, `order_save`, `order_validate`, `order_add_photos`, `order_set_status`, `order_paths`.
Design: `subject_prepare`, `subject_import`, `subject_approve`, `art_generate`, `art_approve`, `image_look`, `style_list`, `style_get`, `style_save`.
Templates: `product_list`, `figma_design_kit`, `template_list`, `template_get`, `figma_import`, `figma_import_many`, `figma_reimport`, `figma_import_svg`, `template_save`, `template_set_current`, `template_validate`, `template_preview`.
Output: `order_create`, `layout_sheet`, `preflight_order`, `preflight_file`, `proof_make`.

## Not in v1

Writing to Figma from the toolbox (her free seat can't; the Figma connector can be used in chat where a seat allows), CMYK/PDF-X, cost totals per order (the log is there), reorder and style-from-past-designs skills.
