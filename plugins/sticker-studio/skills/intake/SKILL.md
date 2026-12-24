---
name: intake
description: Turn an order message (Etsy note, Instagram or email message, screenshot, or a few lines she types) into a valid order.yaml and an order folder with the customer's photos copied in, including each pet's pose and the design ideas. Use at the start of a new order, or alone when she says "log this order".
---

# Intake (task)

Turns whatever arrives into one `order.yaml`. Every later step reads only that file, so get it right here, including the design ideas: they drive the pet poses and the artwork.

## Steps

1. **Read the message.** It may be pasted text, a screenshot (read it), or a file path. Note: customer, due date, each product and quantity, every pet (name, kind, photos), the exact text for each item, the occasion or theme, any design ideas (pose, outfit, props, colours, scene), and whether she sends proofs.
2. **Map to products and templates.** Call `product_list` and `template_list`. Products: `die-cut-sticker`, `sticker-sheet`, `sticker-page` (a whole designed sheet), `greeting-card`, `postcard`, `bookmark`, `shaped-bookmark`. Pick one of her templates that fits (`source` `figma`; never a `sample`, which is a bundled example). If more than one fits, suggest one and say why in a few words. If none fits, say so and offer to design one in her Figma file now (new-template); the order waits for it.
3. **Text fields.** `template_get` shows which text fields a template needs (`front`, `inside`, `name`...). Copy the customer's words exactly. If something looks like a typo, ask her rather than changing it.
4. **Design notes.** For each pet: a `keep` list of what makes it recognisable (markings, ear shape, eye colour) and a `pose` if the order or occasion suggests one ("sitting, wearing a Santa hat"). For each item: a `theme`, which design-art uses for backdrops. Set a `style` for each pet if she has a usual one (`style_list`).
5. **Write the YAML.** `order_schema` has the format. The id is `<yyyy-mm-dd>-<customer-surname>-<occasion>`, lowercase with dashes, today's date. Example:

   ```yaml
   id: 2026-12-23-smith-birthday
   customer: Jo Smith
   due: 2027-01-05
   send_proof: true
   items:
     - product: greeting-card
       template: painted-backdrop
       quantity: 3
       theme: a garden party birthday in spring
       subjects: [biscuit]
       text:
         front: Happy Birthday!
         inside: Love from Biscuit
   subjects:
     biscuit:
       kind: dog
       keep: [white patch over left eye, curly ears]
       pose: sitting up, head tilted, wearing a little party hat
       style: watercolour
   status: intake
   ```
6. **Save** with `order_save`, then add photos with `order_add_photos` (full paths; they're copied into the order folder). iPhone HEIC photos are fine.
7. **Validate** with `order_validate`. Ask her only about what you can't settle. Warnings about artwork still to make are expected at this point.
8. Tell her in two or three lines what the order holds and what you'll design next.
