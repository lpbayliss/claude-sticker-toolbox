---
name: prep-subject
description: Design one pet from the customer's photo - in her style and the pose the order needs - with the image model, check the likeness, refine the one she likes, and record her pick. Paid (OpenAI). Use for each pet in an order, or when she asks to redo, re-pose or tweak a pet.
---

# Design a pet (task)

This is the heart of the toolbox: a customer's photo in, a high-quality illustration of their pet out, on a transparent background, ready to drop into any template.

## Steps

1. **Read the order** (`order_get`): the pet's photos, `kind`, `keep` list, `pose` and `style`.
2. **Pick the best photo.** Look at each (`image_look`). Prefer sharp, well-lit, face clearly visible, whole pet in frame. If all are poor (blurry, dark, tiny), tell her before spending anything and say what would help.
3. **Style and pose.** If there's no style, ask which of hers to use (`style_list`), or offer `photo` to use the cut-out photo as is (free). If she has no styles yet, make one with her (new-template skill, "Making a style"). Agree the pose in a few words if the order suggests one: pose, expression, outfit, props.
4. **First round.** Tell her you're about to make N images (default 3). Call `subject_prepare` with the order, pet, photo and `pose`. It returns the variants and a numbered contact sheet.
5. **Likeness check.** Compare each variant with the photo against the `keep` list (`image_look` on both). Point out what slipped ("number 2 lost the white patch over the left eye"), and anything wrong: extra legs, text in the image, cut-off ears or tails, a background that wasn't removed.
6. **Stop for her.** Open the contact sheet with `open`. She can:
   - **pick one**: go to step 8;
   - **refine one**: run `subject_prepare` with `from_variant` (e.g. `subjects/biscuit/round-1/variant-2.png`) and her change in `extra_prompt` ("make the hat red", "less fluffy tail"). This keeps everything else about that variant;
   - **start again**: run `subject_prepare` with a new `pose` or `extra_prompt`.
   Each round is a new folder; earlier ones stay.
7. Put her change requests in plain visual words. Never put names, greetings or other words into the image: text is always set by the template.
8. **Approve.** Call `subject_approve` with the chosen variant (relative to the order folder). When every pet is approved the order moves on by itself.

## If she already has the artwork

If she made the pet elsewhere (ChatGPT, by hand, or a photo she cut out herself), use `subject_import` with the file. It removes a plain background if there is one, and keeps an edge where the picture is cut off (e.g. across the chest) flush, so the template can line it up with the edge of the card. Check and approve as above, or refine it with `from_variant`.

## Notes

- Small photos: without a fal key the result may be soft; say so.
- Every call is logged in `logs/api-calls.jsonl` in the studio.
