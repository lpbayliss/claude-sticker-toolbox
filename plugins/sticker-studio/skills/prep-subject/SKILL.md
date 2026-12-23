---
name: prep-subject
description: Make one clean, approved image of a pet in the order's style - picks the best photo, has the image model draw 2-3 variants with a transparent background, checks the likeness, and records her pick. The only step that calls an image model (paid). Use for each pet in an order, or when she asks to redo or change a pet.
---

# Prep subject (task)

Produces one approved, transparent PNG per pet. Nothing is laid out until she picks.

## Steps

1. **Read the order** (`order_get`) and the pet's entry: photos, `kind`, `keep` list, `style`.
2. **Pick the best photo.** Look at each photo (`image_look`). Prefer sharp, well-lit, face clearly visible, whole pet in frame. If all are poor (blurry, dark, tiny), tell her before spending anything, and say what would help.
3. **Style.** If the pet has no style, ask which of her styles to use (`style_list`), or offer `photo` to use the cut-out photo as is (free). If she has no styles yet, offer to make one (see the new-template skill).
4. **Make variants.** Tell her you're about to make N images (default 3) with the OpenAI image model. Call `subject_prepare` with the order, the pet and the chosen photo. Put any change she asked for in `extra_prompt` in plain visual words ("ears floppier", "less pink"). It returns the variants and a numbered contact sheet.
5. **Likeness check.** Compare each variant with the photo against the `keep` list (use `image_look` on the photo and on each variant). Point out anything that slipped, for example "number 2 lost the white patch over the left eye". Also flag extra legs, text in the image, cut-off ears or tails, or a background that wasn't removed.
6. **Stop for her pick.** Open the contact sheet with `open` and ask which number she wants, or what to change. If she wants changes, run step 4 again with `extra_prompt` (that makes a new round; older rounds stay in the folder).
7. **Approve.** Call `subject_approve` with the chosen variant path (relative to the order folder, e.g. `subjects/biscuit/round-2/variant-1.png`). When every pet is approved the order moves on by itself.

## If she already has the artwork

If she made the pet image elsewhere (ChatGPT, by hand), use `subject_import` with the file instead of step 4. It removes a plain background if there is one. Then check and approve as above.

## Notes

- Text is never drawn by the model. Names and greetings come from the template, so they're always spelled right.
- Small photos: without a fal key the result may be soft; say so.
- Each call is logged in `logs/api-calls.jsonl` in the studio.
