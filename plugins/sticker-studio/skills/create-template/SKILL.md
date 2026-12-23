---
name: create-template
description: Make a reusable template for a product - preferably by importing her Figma frames, otherwise by drawing an SVG directly from a description or an example - with slots for the pet, the customer's words and generated art. Used inside new-template.
---

# Create template (task)

A template is a folder `templates/<product>/<name>/v<N>/` with one SVG per side, `spec.json` and `preview.png`. Every save is a new version.

## Routes, best first

1. **From Figma by link** (`figma_import`): she designs it in Figma, names the slot layers, and pastes frame links. Fonts, sizes, colours and alignment come from her Figma text layers. 2 Figma reads per import. See new-template for the naming rules.
2. **From a hand export** (`figma_import_svg`): the same frames exported as SVG with "Include id attribute" ticked. No Figma reads. Slots must be rectangles; set text fonts in `spec.slots`.
3. **Drawn directly** (`template_save`): when she has no Figma design, you draw the SVG in millimetres from her description or an example image (`image_look`). Don't copy anyone else's artwork, characters or logos; her own designs are fine. Read `reference.md` in this folder first.

For any route:

- `product_list` gives the size, bleed, safe zone, sides and fold. Folded A6 cards are 210 x 148 mm flat; 5 x 7 inch cards set `trim_mm: [254, 178]` and `fold: { "axis": "x", "at_mm": 127 }`.
- Fonts must be installed and open-licence (`fonts_list`; add one with `fonts_add`, with its `OFL.txt`).
- Give each text slot a `sample` and each art slot a `brief` (what the art should be, and where it should stay calm).
- Save with `make_current: false`; the tool checks it and refuses errors, saying what's wrong. On success it returns a preview with guide lines. Hand back to new-template for her check.
