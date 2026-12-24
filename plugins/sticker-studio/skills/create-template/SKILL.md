---
name: create-template
description: How a template is stored and what its settings mean (sizes, slots, fonts, spec fields), for checking or adjusting one after it comes in from Figma. Not for making new designs - those are drawn in her Figma file (design-in-figma). Draws an SVG template directly only when she explicitly asks for one made without Figma.
---

# Create template (reference)

A template is a folder `templates/<product>/<name>/v<N>/` with one SVG per side, `spec.json` and `preview.png`. Every save is a new version. Templates come from her Figma file: **design-in-figma** draws them there and imports them with `figma_import` / `figma_import_many`, which convert the frames to this form (in Figma pixels, recorded as `units_per_mm`).

## Settings after an import

- `product_list` gives the size, bleed, safe zone, sides and fold. Folded A6 cards are 210 x 148 mm flat; 5 x 7 inch cards set `trim_mm: [254, 178]` and `fold: { "axis": "x", "at_mm": 127 }` (pass the same `trim_mm` to `figma_design_kit`).
- Fonts must be installed and open-licence (`fonts_list`; add one with `fonts_add`, with its `OFL.txt`).
- Give each art slot a `brief` (what the art should be, and where it should stay calm). Text slots take their sample from the Figma layer.
- To change only settings (minimum text size, a brief, how the pet sits in its slot), `template_save` with the same kind and name and only those spec fields. Design changes go back to Figma (design-in-figma, "Changing a design").

## Only if she asks for a template without Figma

If she explicitly asks for a template drawn without Figma, draw the SVG in millimetres and save it with `template_save` (`make_current: false`). Read `reference.md` in this folder first. Don't copy anyone else's artwork, characters or logos. Otherwise, never take this route, even when Figma isn't connected: help her connect it instead (design-in-figma step 1).
