---
name: new-template
description: Add a new reusable design (template) to the library from her Figma file - a card, postcard, bookmark, sticker or a whole sticker sheet - and prove it works before any order uses it. Use when she wants a new design or product look, or has made one in Figma.
---

# New template (workflow)

Her templates live in **Figma**: she designs the card, sheet or sticker there, and the toolbox pulls the frame in and fills it for each order. Templates are reused for every order, which keeps the layout identical and the words spelled right.

## 1. The design in Figma

- **Product and size.** Ask what it's for, then `product_list` gives the size. A Figma frame for each side must have the proportions of the trim **plus bleed** (e.g. a folded A6 card's outside is 216 x 154 mm with bleed: a frame of 216 x 154, or 864 x 616 at 4 px per mm; the bigger, the more detail Figma keeps). Products with two sides (cards, postcards) need one frame per side.
- **Safe zone and fold.** Words and faces stay `bleed + safe` mm in from the frame edge (8 mm on cards and postcards: 32 px at 4 px per mm); the import refuses a text slot outside it and says how many pixels to move. A folded card's outside has the fold on the middle line (back left, front right). Suggest a Figma layout grid with those margins.
- **Slots.** She names the layers that change per order:
  - `slot-subject` for the pet (`slot-subject-2`, `-3`... for more pets). Any shape; a grey rectangle is fine. The pet is fitted inside it, sitting on its bottom edge. For head-and-shoulders photos (the pet cut off across the chest) on a card or postcard, put the slot's bottom edge on the frame's bottom edge, so the cut runs into the bleed and is trimmed away.
  - `slot-text-<field>` for words, e.g. `slot-text-front`, `slot-text-inside`, `slot-text-name`. Make it a **text layer** set to **Fixed size** (its box is the space the words get) with sample text in the font, size, colour and alignment she wants: the toolbox copies those, and only open-licence fonts installed in the studio work (`fonts_list`; the starter fonts are all in Figma).
  - `slot-art-<field>` for artwork made per order, e.g. `slot-art-backdrop`.
  - Everything else in the frame (shapes, patterns, her own illustrations, fixed text) is kept exactly as drawn, in its layer order: a layer above a slot stays in front of the pet or the words (a blanket over the pet, a frame around it), a layer below stays behind.
- **Cut-to-shape products** (stickers, shaped bookmarks, sticker pages): the frame must have **no background fill**, so the cut follows the artwork.
- If the Figma connector is available to you in Claude, you can look at her frame (screenshot, design context) to help, and on a paid Figma seat you can draw or change frames with her. On her free plan, Figma allows about 20 reads a month across the connector and the toolbox, so look sparingly.

## 2. Import

- **With a link (2 Figma reads):** ask her to right-click each frame > Copy/Paste as > Copy link to selection, and paste the links. Call `figma_import` with the kind, a name (lowercase-with-dashes), and `sides` (side id to link; `product_list` shows the side ids, e.g. `outside`/`inside`). Add a `brief` for each art slot in `spec.slots` and a `description`.
- **By hand (no Figma reads):** she selects the frame, and in the Export panel picks SVG, ticks "Include id attribute" under the export settings, and exports. Call `figma_import_svg` with the files. Slots must be rectangles this way, and text fonts go in `spec.slots`.
- If there's no Figma design yet, see create-template for drawing one directly.

The import checks the template and returns a preview with guide lines. Fix anything it reports (usually a frame in the wrong proportions, a missing font, or a slot named wrongly) in Figma and import again.

## 3. Test

- Open the preview with `open`. Explain the lines: black is the trim, red dashed the bleed edge (colour must reach it), blue dashed the safe zone (keep words and faces inside), green the fold.
- If she has a real pet image handy, also run `template_preview` with `pet_image` and real words.
- For art slots, offer to make sample art (design-art, template mode) so previews look real.

## 4. Approve

`template_set_current` for the version she approved. Tell her its name so she can use it in orders.

## Making a style

A style is a short visual description plus 2-3 example images. Ask her to describe the look and point to 2-3 images she likes (her past work is best). Write a prompt of 2-4 sentences about medium, line, colour and finish, nothing about the pet itself. Save with `style_save`.
