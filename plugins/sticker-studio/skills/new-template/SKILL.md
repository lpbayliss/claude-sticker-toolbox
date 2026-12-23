---
name: new-template
description: Add a new reusable design (template) to the library and prove it works before any order uses it - sticker, sticker sheet, greeting card, postcard, bookmark or shaped bookmark. Use when she wants a new design, a new product look, or a new style for the pets.
---

# New template (workflow)

Adds a design to the library and tests it end to end. A template is an SVG with named slots (pet, text) plus a small spec. Templates are reused for every order, which is what keeps text spelled right and layouts identical.

## Steps

1. **Understand the design.** Ask what product it's for and what it should look like, in one or two questions at most. If she has an example (a photo of a past card, an SVG exported from Figma, a PNG), ask for the file. Call `product_list` to see the sizes, bleed and cut route for each product.
2. **Style.** Ask whether the pets on this design use one of her styles (`style_list`). If she wants a new look, make the style with her now (see "Making a style" below).
3. **create-template** (task skill): draft the SVG and spec and save it as a new template (not yet current).
4. **Test render.** `template_save` already returns a preview with the placeholder pet, sample text and guide lines. If she has a real pet image handy, also run `template_preview` with `pet_image` and some real text.
5. **Her check.** Open the preview with `open`. Explain the lines in plain words: black is where it gets cut, red dashed is the bleed edge (colour must reach it), blue dashed is the safe zone (keep words and faces inside), green is the fold. Ask what to change.
6. Changes go through **modify-template** until she's happy.
7. **Approve.** Call `template_set_current` for the version she approved. Tell her its name so she can use it in orders ("birthday-confetti").

## Making a style

A style is a short visual description plus 2-3 example images. Ask her to describe the look and point to 2-3 images she likes (her past designs are best). Write a prompt of 2-4 sentences about medium, line, colour and finish, nothing about the pet itself. Save it with `style_save` (name in lowercase-with-dashes). If she has an OpenAI key set up, offer to try it on one pet photo with `subject_prepare` on a test order.
