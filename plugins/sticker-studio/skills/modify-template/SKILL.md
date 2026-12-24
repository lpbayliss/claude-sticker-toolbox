---
name: modify-template
description: Change an existing template or style without starting over - move or resize a slot, swap a font or colour, rework the design in her Figma file, or soften a pet style. Keeps every previous version so orders already made can be remade exactly. Use when she asks to tweak a design or a style.
---

# Modify template (task)

## A template from Figma

1. Make the change in her Figma file yourself with the Figma connector (design-in-figma, "Changing a design"): find the template's frames (`<name> / <side>`) and, in one `use_figma` call, make the change and run the design kit's `check_script` (`figma_design_kit` with the same kind and name). Show her the screenshot. If she made the change herself, just run the check.
2. Call `figma_reimport` with the kind and name (`make_current: false`). It pulls the same frames again (2 Figma API reads) as a new version, keeping settings tuned earlier (minimum text sizes, art briefs, sample art). Several templates changed: `figma_import_many` with kind and name only for each, 2 reads in all.
3. If the change is only a setting (a minimum text size, an art brief, how the pet sits in its slot), skip Figma: `template_get`, then `template_save` with the same kind and name and only the changed spec fields. Spec fields are replaced whole, so to change one slot, pass the whole `slots` object with that slot changed.

## A template that isn't in Figma

`template_list` shows its `source`. A `sample` is a bundled example, not hers: don't change it or use it for orders; design hers in Figma instead. An `svg` template was drawn without Figma at her request; offer to redraw it in Figma (design-in-figma) so it lives with the others, and only change the SVG directly (`template_get`, then `template_save`, following `../create-template/reference.md`) if she wants to keep it that way.

## Then

1. Open the returned preview with `open` and ask her to check it. Repeat until she's happy.
2. `template_set_current` with the new version. Orders keep the version they were made with (`template_version` in the order), so a reorder looks the same; to use the new design on an old order, remove that item's `template_version`.
3. To go back, `template_set_current` with the older version.

## A style

`style_get`, then `style_save` with the same name and only what changes (`prompt`, new `example_files`, `keep_examples: false` to drop old examples). Earlier versions stay. To see the difference, run prep-subject on one pet with the new style.
