---
name: modify-template
description: Change an existing template or style without starting over - move or resize a slot, swap a font or colour, change sample text, or soften a pet style. Keeps every previous version so orders already printed can be remade exactly. Use when she asks to tweak a design or a style.
---

# Modify template (task)

## A template

1. Find it (`template_list`) and read it (`template_get`). If she sent a marked-up screenshot, look at it (`image_look`).
2. Make the change in the SVG and/or spec. Keep everything else as it was. Follow the rules in `../create-template/reference.md`.
3. Save with `template_save` (same kind and name, `make_current: false`, a short `change_note` in plain words). Only pass what changed: the spec fields that change, and the SVG of the sides that change. Everything else carries over from the previous version. Spec fields are replaced whole, so to change one slot, pass the whole `slots` object with that slot changed. A new version folder is made; old ones are never touched.
4. Open the returned preview with `open` and ask her to check it. Repeat until she's happy.
5. Call `template_set_current` with the new version. Orders keep the version they were made with (`template_version` in the order), so a reorder of an old order still looks the same. To use the new design on an old order, remove `template_version` from that item.
6. To go back, `template_set_current` with the older version.

## A style

Call `style_get`, then `style_save` with the same name and only what changes (`prompt`, new `example_files`, `keep_examples: false` to drop old examples). Earlier versions stay. If she wants to see the difference, run prep-subject on one pet with the new style.
