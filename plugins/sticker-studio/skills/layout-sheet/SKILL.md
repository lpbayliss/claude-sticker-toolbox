---
name: layout-sheet
description: Pack stickers and other cut-to-shape pieces onto A4 or A3 pages with a gap between them, or lay identical straight-cut pieces out in a grid with crop marks. Called by create; use alone to make pages from loose PNG files or to change the page size.
---

# Layout sheet (task)

`order_create` already does this for orders. Use this skill on its own when she has loose files, or wants another page size or gap.

## Cut-to-shape pages

- Each piece is a transparent PNG (from create's `render/` folder, or her own file with a clear background).
- Call `layout_sheet` with the files and how many of each, the page preset, an output folder and a name. It packs them biggest first with a gap between (default 3 mm), inside the page margins, and writes one full-page transparent PNG per page at 300 dpi, a preview, and a list of what went where.
- Settings: `studio_settings_save` with `sheet.gap_mm`; page margins with `studio_page_save`.
- A sticker page she designed as a whole sheet in Figma (`sticker-page`) is already laid out and isn't packed.

## Straight-cut pages

- Done by `order_create`: identical pieces go in a grid, turned sideways if more fit, with bleed around each and crop marks outside the grid so each cut runs edge to edge. Two-sided pieces get matching back pages arranged for a long-edge flip.
- With `grid.gutter` set to `shared`, pieces butt together and share cuts; the default leaves a bleed gap between them.

## Pages

Page presets (`studio_config_get`) hold the page size and margins. A4 is the default; A3 works the same way. Add one with `studio_page_save`.
