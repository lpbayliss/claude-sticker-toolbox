---
name: layout-sheet
description: Pack stickers onto A4 or A3 sheets for the Siser Juliet (keeping Leonardo's registration-mark corners and a cutting gap clear), or lay identical straight-edged pieces out in a grid with crop marks for the guillotine. Called by create; use alone to make a sheet from loose sticker files or to change paper.
---

# Layout sheet (task)

`order_create` already does this for orders. Use this skill on its own when she has loose sticker PNGs, or wants a different paper or gap.

## Juliet sheets

- Each sticker is a transparent PNG with its white border (from create, or her own file with a clear background).
- Call `layout_sheet` with the files and how many of each, the paper preset, an output folder and a name. It packs them biggest first, keeps a gap between stickers (default 3 mm), keeps the reg-mark corners clear and stays inside the print-and-cut area. It writes one full-page transparent PNG per sheet at 300 dpi, a preview with the cut area drawn on, and a list of which sticker went where.
- She opens each sheet PNG in Leonardo and runs print and cut.
- If the print-and-cut area hasn't been measured, a safe default is used. The setup skill measures it once with a calibration sheet.
- Settings (`studio_settings_save`, `juliet`): `gap_mm`, `corner_keepout_mm`, `edge_margin_mm`.

## Guillotine pages

- Done by `order_create`: identical pieces go in a grid on the page, turned sideways if more fit that way, with bleed around each and crop marks outside the grid so each cut runs edge to edge.
- Two-sided pieces get a matching back page, arranged for printing two-sided with a flip on the long edge.
- With `guillotine.gutter` set to `shared` (`studio_settings_save`), pieces butt together and share cuts, which saves cuts but is less forgiving. The default leaves a bleed gap between pieces (two cuts between each).

## Paper

Paper presets live in the config (`studio_config_get`): page size, printer margins, and the measured print-and-cut area. A4 is the default; A3 works the same way. Add one with `studio_paper_save`.
