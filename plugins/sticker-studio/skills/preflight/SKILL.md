---
name: preflight
description: Check an order's print files before printing, to stop a bad file wasting paper and sticker vinyl - sizes at 300 dpi, bleed, clear sticker edges for Leonardo, text fitting, pet sharpness, font licences, sheets inside the cut area, PDF page sizes. Use after create, before printing, or on any single file she's unsure about.
---

# Preflight (task)

## For an order

1. Call `preflight_order`. It writes `preflight.md` in the order folder and moves the order to `preflight-passed` when nothing fails.
2. Tell her the result in one line. Passed: "Ready to print." Failed: list only the FAIL lines, each in plain words with its fix, then rerun create and preflight after fixing.
3. Mention a WARN only if it changes what she'd do (for example "the pet on the card may look slightly soft up close").
4. Also look at the previews yourself (`image_look`) for things a check can't see: a face cut by the fold, a pet's ears touching the edge of a card, text over a busy part of the pet. Say so if you see one.

## For one file

Call `preflight_file` with the path. It reports resolution, printed size and whether the edges are clear (needed for a Juliet cut, not for a guillotine piece).

## What each check means

- **Size**: the file is exactly the trimmed size plus bleed at 300 dpi.
- **Sticker edge**: nothing touches the edge of a sticker file, so Leonardo traces only the white border.
- **Text fits**: the customer's words fit the box at or above the smallest allowed size.
- **Pet sharpness**: the pet prints at 250 dpi or more (150-250 may look soft; under 150 fails).
- **Font licence**: every font used has its open licence file beside it.
- **Cut area**: everything on a Juliet sheet sits inside the print-and-cut area.
- **Page size**: every PDF page is the paper size of its preset.
