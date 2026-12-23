---
name: create
description: Render an order's items at print resolution from the approved pets and templates, and lay them out for printing - sticker sheets for the Juliet and crop-marked PDFs for the guillotine. Use after the pets are approved, when she asks to "make the print files", or to re-render after a change.
---

# Create (task)

## Steps

1. **Check it's ready.** `order_get`: every pet used by an item needs `approved`, and every item needs a `template`. If not, say what's missing (usually a pet pick) and stop.
2. **Render.** Call `order_create`. It:
   - fills each template (pet fitted to its box, the customer's text set in the template's font and shrunk to fit),
   - renders every side at 300 dpi with bleed, and adds the white cut border to Juliet pieces,
   - packs Juliet pieces onto sheets (the layout-sheet step) and imposes guillotine pieces into PDFs with crop marks,
   - records the template version used, so a reorder looks the same,
   - writes `render-report.json` and moves the order to `created` if nothing failed.

   Rendering clears and rewrites the order's `print/` and `render/` folders.
3. **Problems.** If `problems` isn't empty, explain each in plain words and offer the fix:
   - text doesn't fit: shorten it (ask her; it's the customer's wording) or use modify-template to give the slot more room;
   - pet would print blurry: a larger photo or a new round in prep-subject;
   - a sticker doesn't fit on the sheet: it's bigger than the cut area; scale the template down with modify-template.
4. **Show it.** Open the sheet and page previews (in `print/juliet/previews` and `print/guillotine/previews`) with `open`, and summarise with the `summary` lines: what to print, on which paper, on which machine, and whether it's two-sided.

## Products

- Sticker sheets and die-cut stickers go to the Juliet as transparent PNGs with a white border, so Leonardo traces a clean cut line.
- Folded cards come out as an outside spread (back | front) and an inside spread, printed two-sided.
- Postcards and bookmarks are one or two sides, several to a page where they fit, cut on the guillotine.
- Shaped bookmarks go to the Juliet like stickers.
