---
name: create
description: Render an order's items at full print resolution from the approved pets, approved art and templates, and lay them out as finished files - contour-cut pieces on transparent PNG pages, straight-cut pieces as PDFs with bleed and crop marks. Use after the designs are approved, when she asks to "make the files", or to re-render after a change.
---

# Create (task)

## Steps

1. **Check it's ready.** `order_get`: every pet used needs `approved`, every item needs a `template`, and every art slot without a sample needs its `art`. If something's missing, say what (usually a pick) and stop.
2. **Render.** Call `order_create`. It:
   - fills each template: the pet fitted to its slot, the art to its slot, the customer's words set in the template's font and shrunk to fit;
   - renders every side at 300 dpi with bleed, and adds the cut border around contour-cut pieces;
   - lays pieces out on pages: contour-cut pieces packed onto transparent PNG pages, straight-cut pieces in a grid on PDF pages with crop marks (and matching back pages for two-sided pieces); a whole sticker page designed in Figma comes out as one page per copy;
   - records the template version used, so a reorder looks the same;
   - writes `render-report.json` and moves the order to `created` if nothing failed. It clears and rewrites the order's `print/` and `render/` folders.
3. **Problems.** Explain each in plain words and offer the fix: text too long (shorten it, asking her, as it's the customer's wording; or give the slot more room in Figma); a pet or art that would print blurry (a bigger photo, or a new round); a piece bigger than the page (scale the design down); a pet picture that is cut off (a head-and-shoulders photo) with the straight cut showing on a card (move the pet slot in Figma so its bottom sits on the frame's bottom edge, then re-import).
4. **Show it.** Open the previews (`print/contour/previews`, `print/straight/previews`) with `open`, and summarise with the `summary` lines.
