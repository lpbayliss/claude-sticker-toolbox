---
name: create-template
description: Draft a reusable template for a product from a description, an existing design image, or an SVG exported from Figma - an SVG with named slots for the pet and text, plus a spec with size, bleed, safe zone, fonts and cut route. Used inside new-template.
---

# Create template (task)

A template is a folder `templates/<product>/<name>/v<N>/` with one SVG per side, `spec.json` and `preview.png`. Read `reference.md` in this skill's folder for the exact rules before drafting.

## Steps

1. **Size and rules.** `product_list` gives the product's trim size, bleed, safe zone, sides, fold and cut route. Use those unless the design needs another size (set `trim_mm` in the spec). Folded A6 cards are 210 x 148 mm flat; 5 x 7 inch cards are `trim_mm: [254, 178]` with `fold: { "axis": "x", "at_mm": 127 }`.
2. **Fonts.** `fonts_list` shows what's installed. Use only those. To add a font she likes from Google Fonts, download the font files and its `OFL.txt`, then `fonts_add`.
3. **Draft the SVG** for each side, following `reference.md`: viewBox in millimetres including bleed, background running to the bleed edge, decorations, then the slot rectangles (`slot-subject`, `slot-text-front`, ...). Keep it simple and clean: flat shapes, a few colours.
   - From a description: draw it.
   - From her example image: look at it (`image_look`) and recreate the layout in SVG. Don't copy anyone else's artwork, characters or logos; her own designs are fine.
   - From a Figma SVG export: read the file, convert units to millimetres in the viewBox, rename the pet and text layers to slot rectangles, and remove anything Figma added that isn't needed.
4. **Write the spec**: `description`, `slots` (with a `sample` for each text slot), and `style` if the design has a usual pet style.
5. **Save** with `template_save` (`make_current: false`). It validates first and refuses errors, saying what's wrong. Fix and save again. On success it returns a preview with guide lines.
6. Hand back to new-template for her check.
