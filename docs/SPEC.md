# How the sticker toolbox fits together

## Pieces

- **Skills** (`plugins/sticker-studio/skills/`) hold the order of steps and the judgement: what to ask, when to stop for her, how to check a likeness. Workflow skills (`process-order`, `new-template`, `setup`) run task skills in order; task skills (`intake`, `prep-subject`, `create`, `layout-sheet`, `preflight`, `proof`, `create-template`, `modify-template`) each do one job and can be run alone.
- **The sticker MCP server** (`tool/`) does everything that must be exact: schemas, file layout, rendering, packing, PDFs, checks. Skills call its tools; they never compute sizes themselves.
- **The studio folder** (`~/StickerStudio` by default, set in `config.json` inside the plugin's data folder) holds all of her data. The repo holds none.

## Order flow

```
message --intake--> order.yaml (status: intake)
        --prep-subject (per pet, OpenAI)--> subjects/<pet>/round-N/variant-*.png --her pick--> approved.png (status: subjects-approved)
        --create--> render/*.png (300 dpi, bleed or cut border)
                    print/juliet/*-sheet-N.png      (transparent A4/A3 sheets for Leonardo)
                    print/guillotine/*.pdf          (grid, bleed, crop marks, duplex backs)   (status: created)
        --preflight--> preflight.md (status: preflight-passed)
        --proof--> proof/*.png (watermarked, trimmed)
        --printed--> (status: printed)
```

`order.yaml` is the only state. Every step reads it, so an order can be resumed at any point. `create` records each item's `template_version`, so a reorder renders the same design even after the template changes.

## Templates

`templates/<kind>/<name>/v<N>/` holds `spec.json`, one SVG per side and `preview.png`; `current.json` points at the version new orders use. Saving always makes a new version. The SVG viewBox is in millimetres including bleed; slots are `<rect id="slot-...">`. See `skills/create-template/reference.md`.

A template's `spec.json` is merged over its product's base spec (`base-specs/<kind>.json`, or an override in the studio's `base-specs/`), which sets trim, bleed, safe zone, cut route (`juliet` or `guillotine`), sides, fold, duplex and the Juliet cut border.

## Rendering

1. Slots are filled: subject images are placed by `fit`/`align`; text is wrapped and shrunk to fit with opentype.js and written as outlines, so no font is needed at print time.
2. resvg (WebAssembly) renders each side at the studio dpi (300) to exact pixel sizes.
3. Juliet pieces get a white border: a distance-transform dilation of the artwork's alpha, rounded by a closing so fur doesn't make a jagged cut, then trimmed to a 0.5 mm margin.
4. Juliet pieces are packed bottom-left onto full-page transparent PNGs, inside the print-and-cut area and away from the reg-mark corners. Guillotine pieces are imposed into a PDF grid (rotated if more fit), with crop marks and back pages placed for a long-edge flip.

## Pets

`subject_prepare` sends the chosen photo plus up to four style examples to OpenAI's image edit endpoint (one request per variant, run together), asks for a transparent background, and falls back to fal's cut-out model or a local plain-background flood fill when the result is opaque. Each call is logged to `logs/api-calls.jsonl`.

## Secrets

The OpenAI and fal keys come from the plugin's `userConfig` (sensitive, kept in Claude's credential store and passed to the server as environment variables) or the macOS Keychain (service `sticker-studio`, accounts `openai` and `fal`). They are never written to the studio or the repo.

## MCP tools

Setup: `studio_doctor`, `studio_init`, `studio_config_get`, `studio_paper_save`, `studio_settings_save`, `studio_calibration_sheet`, `fonts_list`, `fonts_add`.
Orders: `order_schema`, `order_list`, `order_get`, `order_save`, `order_validate`, `order_add_photos`, `order_set_status`, `order_paths`.
Pets and styles: `subject_prepare`, `subject_import`, `subject_approve`, `image_look`, `style_list`, `style_get`, `style_save`.
Templates: `product_list`, `template_list`, `template_get`, `template_save`, `template_set_current`, `template_validate`, `template_preview`.
Production: `order_create`, `layout_sheet`, `preflight_order`, `preflight_file`, `proof_make`.

## Not in v1

Figma writing (her plan is free; an exported SVG works with create-template), CMYK/PDF-X (only if a print shop asks), cost totals per order (the log is there), reorder and style-from-past-designs skills.
