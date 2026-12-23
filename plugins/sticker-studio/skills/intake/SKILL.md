---
name: intake
description: Turn an order message (Etsy note, Instagram or email message, screenshot, or a few lines she types) into a valid order.yaml and an order folder with the customer's photos copied in. Use at the start of a new order, or alone when she says "log this order".
---

# Intake (task)

Turns whatever arrives into one `order.yaml`. Every later step reads only that file, so get it right here.

## Steps

1. **Read the message.** It may be pasted text, a screenshot (read it), or a file path. Note: customer name, due date, each product and quantity, every pet (name, kind, which photos), the exact text for each item, any style or theme, whether she sends proofs.
2. **Map to products and templates.** Call `product_list` and `template_list`. Products are: `die-cut-sticker`, `sticker-sheet`, `greeting-card`, `postcard`, `bookmark`, `shaped-bookmark`. Pick the template that fits; if more than one does, suggest one and say why in a few words. If none fits, say so and offer the new-template workflow.
3. **Text fields.** Call `template_get` for each chosen template to see which text fields it needs (`front`, `inside`, `name`, `message`...). Copy the customer's words exactly, spelling and punctuation included. If they wrote something that looks like a typo, ask her rather than changing it.
4. **Write the YAML.** Call `order_schema` if you need the format. The id is `<yyyy-mm-dd>-<customer-surname>-<occasion>` in lowercase with dashes, using today's date. Pets are `subjects` with short lowercase names (`biscuit`), a `kind`, a `keep` list of the details that make the pet recognisable (markings, ear shape, eye colour) and a `style` if one was chosen (`style_list`). Example:

   ```yaml
   id: 2026-12-23-smith-birthday
   customer: Jo Smith
   due: 2027-01-05
   send_proof: true
   items:
     - product: greeting-card
       template: birthday-confetti
       quantity: 3
       subjects: [biscuit]
       text:
         front: Happy Birthday!
         inside: Love from Biscuit
   subjects:
     biscuit:
       kind: dog
       keep: [white patch over left eye, curly ears]
       style: watercolour
   status: intake
   ```
5. **Save** with `order_save`. Then add photos with `order_add_photos` (full paths; they're copied into the order folder). Photos may be in Downloads, the studio's `inbox/` folder, or attached in the chat. iPhone HEIC photos are fine.
6. **Validate** with `order_validate`. Fix what you can. Ask her only about errors you can't settle (a missing name, which pet goes on which item). Warnings about a template not chosen yet need a pick before create.
7. Tell her in two or three lines what the order holds and what happens next.

## Where orders come from

If she always gets orders from one place (email, Etsy), and Claude has a connector for it, you can read the order straight from there when she points to it.
