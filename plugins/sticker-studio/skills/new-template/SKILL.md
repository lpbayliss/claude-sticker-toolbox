---
name: new-template
description: Add a new reusable design (template) to the library - a card, postcard, bookmark, sticker or a whole sticker sheet - designed in her Figma file and proved before any order uses it. Use when she wants a new design or product look ("make me a new thank you card"), when an order needs a design she doesn't have, or when she has drawn one in Figma herself.
---

# New template (workflow)

Every template is designed in **her Figma file** and organised there in a numbered, labelled section, like the ones already in it. The toolbox pulls the frames in and fills them for each order, which keeps the layout identical and the words spelled right. Templates are never drawn any other way unless she explicitly asks.

## 1. Design it in Figma

- **You draw it** (the usual case): follow **design-in-figma**. It sets up the section, draws the frames from her brief, checks them inside Figma and imports them.
- **She drew it herself:** ask for the frame links (right-click a frame > Copy/Paste as > Copy link to selection). Her frames need the standard place in the file: call `figma_design_kit` with the product, a template name, a title and style, and in one `use_figma` call run its `one_call_script` with drawing code that moves her layers into the new frames (or, if her frames are already in a numbered section and named `<template-name> / <side>`, just run the `check_script`). Fix what the check reports, then import as in design-in-figma step 7.

The rules every frame follows (the kit gives the exact numbers for each product):

- One frame per side, named `<template-name> / <side>`, at the trim size plus bleed, 4 px per mm (a folded A6 card's outside is 864 x 616).
- Words and faces stay inside the safe margin (32 px on cards and postcards); colour runs to the frame edge. The fold of a card's outside is the middle line: back left, front right.
- Slot layers: `slot-subject` (pet), `slot-text-<field>` (a Fixed size text layer in a studio font, with sample text), `slot-art-<field>` (generated art). Everything else is kept as drawn, in layer order.
- Cut-to-shape products (stickers, shaped bookmarks, sticker pages): the frame has no fill, so the cut follows the artwork.
- Labels and notes go outside the frames, in the section.

## 2. Import

design-in-figma step 7: `figma_import` with the frame links (2 Figma API reads), or `figma_import_many` for several templates at once (2 reads in all). It checks the template again and returns a preview with guide lines. Anything it reports is fixed in Figma, then import again.

Only if the Figma token is missing or Figma's API limit is reached: she can export each frame by hand (select it, Export panel, SVG, tick "Include id attribute" in the export settings) and you call `figma_import_svg` with the files. Slots must be rectangles this way, and text fonts go in `spec.slots`.

## 3. Test

- Open the preview with `open`. Explain the lines: black is the trim, red dashed the bleed edge (colour must reach it), blue dashed the safe zone (keep words and faces inside), green the fold.
- If she has a real pet image handy, also run `template_preview` with `pet_image` and real words.
- For art slots, offer to make sample art (design-art, template mode) so previews look real.

## 4. Approve

`template_set_current` for the version she approved. Tell her its name so she can use it in orders.

## Making a style

A style is a short visual description plus 2-3 example images, for pet illustrations. Ask her to describe the look and point to 2-3 images she likes (her past work is best). Write a prompt of 2-4 sentences about medium, line, colour and finish, nothing about the pet itself. Save with `style_save`.
