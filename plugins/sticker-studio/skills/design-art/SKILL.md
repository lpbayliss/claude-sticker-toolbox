---
name: design-art
description: Design the artwork a template needs besides the pet - a card's painted backdrop, a scene, a pattern behind a sticker - with the image model, sized and composed for the template's art slot, and record her pick. Paid (OpenAI). Use for each art slot in an order, to make a template's sample art, or when she asks for a new backdrop.
---

# Design art (task)

Templates can have art slots (layers named `slot-art-<field>` in Figma, e.g. `slot-art-backdrop`). Each order fills them with artwork made for it: the backdrop of a card, a scene behind the pet, a pattern. The tool sizes the image to the slot's shape at the image model's best resolution, and tells the model where the pet and the words will sit so those areas stay calm.

## Steps

1. **Find the slots.** `order_get`, then `template_get` for the item's template: look for slots with `"type": "art"`. Each has a `field` (e.g. `backdrop`) and usually a `brief` (what the art is for).
2. **Agree the idea** with her in a sentence, from the item's `theme`, the slot's brief, the pet design (look at the approved pet with `image_look`) and anything the customer asked for. Good art briefs are visual: setting, mood, palette, medium, what goes where. Ask if she has inspiration images (`reference_files`) or wants one of her styles (`style`).
3. **First round.** Tell her how many images you're making (default 3), then call `art_generate` with `order_id`, `item` (from 1), `field`, and `brief` if it differs from the slot's.
4. **Check them.** Look at the contact sheet. Point out any lettering or logos (there should be none), anything busy where the pet or words go, and anything that doesn't suit the pet.
5. **Stop for her.** Open the contact sheet with `open`. She can pick one, refine one (`from_variant` with the full path of the variant and her change in `extra_prompt`), or start again with a new brief.
6. **Approve** with `art_approve` (`order_id`, `item`, `field`, the chosen file). Her own artwork works too: pass its full path.
7. If she wants to see it in place before carrying on, run `template_preview` with `pet_image` set to the approved pet; the art in the preview is the template's sample, so say that the real art appears when create runs.

## For a template's sample art

Use `art_generate` with `kind`, `name` and `field` instead of an order. Once she picks one, save it into the template as the slot's sample: `template_save` with the same kind and name, the file in `assets`, and `spec.slots` set to the template's whole slots object with this slot's `sample` set to the file's name. It carries over when the template is pulled from Figma again. Orders then use the sample unless they get art of their own.
