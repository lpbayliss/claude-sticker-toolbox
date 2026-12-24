---
name: design-in-figma
description: Draw a new design (template) in her Figma file from a brief - a card, postcard, bookmark, sticker or sticker page - yourself, with the Figma connector, organised in a numbered, labelled section like every other template, then check it there and bring it into the toolbox. Also for changing a design. Use whenever a new design or a design change is needed, including "make me a new thank you card", "design a Christmas card", "a sticker sheet for Easter", "change the font on the birthday card".
---

# Design in Figma (task)

Every design lives in her Figma file, and you draw it there yourself from her brief. She doesn't need to draw anything; she looks at it in Figma, asks for changes, and you make them in Figma. There is no other route: never draw a design as SVG instead, and never reuse a bundled sample in place of a new design. Only make an SVG template without Figma if she explicitly asks for that.

## 1. Figma connector

You need the Figma connector's tools: `use_figma`, `whoami`, `create_new_file`, `create_session` (search your tools for `use_figma`; the full name depends on how it's connected). If they aren't there, stop and say so plainly, then help her connect it:

- In the Claude app: **Settings > Connectors**, find **Figma**, **Connect**, and sign in to Figma in the browser. Then start a new conversation here.
- If the tools still don't appear in this Code tab, install Figma's own plugin: type `/plugin install figma@claude-plugins-official`, then `/plugin`, choose **figma** on the Installed tab and sign in. Restart the app.

Don't carry on without it, and don't fall back to drawing SVG.

Before your first `use_figma` call, load the Figma skill **figma-use** and follow its Plugin API rules: use the `/figma-use` skill if Figma's plugin is installed (it costs no Figma call); otherwise read `skill://figma/figma-use/SKILL.md` once with the connector's `get_figma_skill`. Its advice for app screens doesn't apply to these designs: there's no design system, library, variables or components to look for (figma-generate-design), and no need for `generate_vector_illustration` or `generate_image`, which spend Figma AI credits. Draw the shapes yourself (`figma.createNodeFromSvg` is fine for flowers, leaves and other paths), keep the kit's section and frames exactly as the place script makes them, and pass the Figma skill names it asks for in `skillNames`.

**Figma calls are limited.** On Figma's free (Starter) plan the connector allows about 20 calls a month, and `use_figma` counts; paid plans allow far more. So make every call count:

- Do a whole design in **one** `use_figma` call with the kit's `one_call_script` (step 5): it sets up the section, runs your drawing code and checks the result, and shows you a screenshot.
- Plan the design fully before that call, and fix what the check finds in one more call.
- Don't use `get_screenshot`, `get_metadata` or `get_design_context`; the combined script already returns a screenshot.
- Several designs: one call each, then one import for all of them.

If Figma says the limit is reached, stop and tell her plainly: Claude can't draw in Figma again until the limit resets (monthly on the free plan) or her Figma plan allows more. Offer the choices: wait, change her Figma plan, or draw it herself in Figma following the labelled layout and you import it. Don't fall back to drawing SVG.

## 2. Her file

`studio_config_get` shows `figma.file_url`. If it's empty, ask her for the link to her templates file; if she has none, `whoami` for her plan, `create_new_file` named "Sticker Studio templates", and save the link with `studio_settings_save` (`figma_file_url`). Then `create_session` with the file key and a one-line description.

Call `studio_doctor` too. If the Figma token is missing, tell her now: the design can be drawn, but bringing it into the toolbox needs the token (setup shows how to add it, without pasting it into the chat). Templates go on her file's page called "Templates" if there is one, otherwise its first page.

## 3. The brief

From her words (or the order): the product (`product_list`), the occasion, the style, colours, what goes where, and which parts change per order (the pet, the customer's words, generated art). Settle anything that matters in one short question; otherwise choose and say what you chose. Pick a template name (lowercase with dashes, e.g. `thank-you-watercolour`) and a title ("Thank you") and style ("Soft watercolour") for its label. Several designs at once: do each in turn, then import them together (step 7).

## 4. Its place in the file

Call `figma_design_kit` with kind, name, title and style. It returns the frame sizes and rules, the fonts for text slots, and three scripts for `use_figma`. Every template gets the same place in her file:

- one section per template, named `NN <Title> · <Style>`, numbered after the last one, in the row of templates for the same product (a new product starts a new row below, with a heading), light grey, with the same padding and spacing as the others;
- one frame per side, named `<template-name> / <side>` (e.g. `thank-you-watercolour / outside`), at the exact size (4 px per mm, bleed included), white, or no fill for cut-to-shape pieces, with a blue layout grid showing the safe margin;
- locked labels around the frames, never inside them: number and title, style, template name and fonts, the side and what it is, the size in px and mm, and the fold with back and front marked.

The scripts make all of that; don't add, move or rename sections yourself, and leave the other templates alone. If the template already has a section, the scripts find it and use its frames.

## 5. Draw it, in one call

Take the kit's `one_call_script`, replace the line `/* DRAW HERE */` with your drawing code, and run it with `use_figma`. Your code gets the frames with `await figma.getNodeByIdAsync(placed.frames.outside)` (one id per side) and draws inside them. The script returns `placed` (section, frame ids and links) and `checked` (the checks, step 6), with a screenshot of the section. Keep the code under the tool's size limit: loops and small helper functions for repeated shapes, not long lists.

The kit's `rules` give the sizes; in short:

- Colour runs to the frame edge on straight-cut products (the outer 12 px is bleed). Words and faces stay inside the safe margin. On a folded card the outside is back (left) | front (right); the inside message usually goes on the right.
- Slot layers, named exactly:
  - `slot-subject` for the pet (`slot-subject-2`... for more): a grey rectangle where the pet goes. For a head-and-shoulders photo on a card or postcard, its bottom edge sits on the frame's bottom edge.
  - `slot-text-<field>` for the customer's words (`slot-text-front`, `slot-text-inside`, `slot-text-name`): a **Fixed size** text layer (`textAutoResize = "NONE"`, then `resize`) in a font from the kit's `fonts_for_text_slots`, with sample text, in the size, colour and alignment you want. The box is the space the words get; they shrink to fit. Load each font first; the starter fonts are Google Fonts, which Figma has, with the style names the kit lists.
  - `slot-art-<field>` for artwork generated per order (a painted backdrop): a rectangle.
- Everything else is kept exactly as drawn, in layer order: a layer above a slot stays in front of the pet (a blanket, a frame), one below stays behind. Fixed decorative text can use any font: the import turns it into outlines, so it prints exactly as drawn.
- Make it look designed: a clear idea from the brief, a small palette, one display font for the title, shapes and texture that suit the occasion, space around the pet and the words. Make each new design clearly different from her others unless she wants a matching set. Draw your own shapes; don't copy anyone else's artwork, characters or logos.

## 6. Check and show

The combined script's `checked` makes the import's checks inside Figma (frame sizes, slot names, fonts, Fixed size text, safe zone, fold, labels outside frames) and fills in the fonts on the section's label. If `ok` is false, fix every problem in one more `use_figma` call: your fixes followed by the kit's `check_script`. Read the warnings too.

Show her the screenshot and the frame link, say what you made in a line or two, and ask what she'd change. Make each round of changes in one call ending with the `check_script`.

## 7. Bring it into the toolbox

When she's happy, import with the links the place script returned (no need for her to copy links): `figma_import` for one template, or `figma_import_many` for several, which uses 2 Figma API reads in all. Add a `description`, and a `brief` for each art slot, in `spec`. Then carry on with new-template's Test and Approve steps.

If the import fails on Figma's token or its API limit, say so; she can add the token (setup) or, until the limit resets, export the frames by hand (new-template). The design stays in Figma either way.

## Changing a design

Find its frames (`template_list` shows `figma` with the frame ids for templates from Figma; the frame names are `<name> / <side>`). Call `figma_design_kit` with the same kind and name for its `check_script`, then make the change and check it in one `use_figma` call: your change, followed by the `check_script`. Show her, then `figma_reimport` (or `figma_import_many` with kind and name only, for several).
