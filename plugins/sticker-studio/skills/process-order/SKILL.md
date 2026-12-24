---
name: process-order
description: Take a customer order from their message and photos to finished, high-quality design files - read the order, design each pet (pose and style), design any backdrops or scenes, put it all into her Figma templates, check it and make proofs. Use when she says "new order", pastes or forwards an order, says "process the Smith order", or "carry on with" an order.
---

# Process an order (workflow)

The point of this workflow is the design work: turning the customer's photo into a great pet illustration in the right pose, designing the backdrop or scene a card needs, and putting it into one of her templates. The end result is a set of finished, full-resolution files she picks up and prints or sends on herself.

The sticker tool (MCP server `sticker`) does the exact work. Talk to her in plain words. When you show her an image, open it on her Mac with `open "<path>"` so it appears in Preview, and say what to look at.

## 1. Find or start the order

- If she gave an order id or a customer name, call `order_list` and find it. Read it with `order_get`.
- If it's a new order (a message, an Etsy note, a screenshot, a few lines she typed), run **intake**.
- If `order_list` says the studio isn't set up, run **setup** first.

## 2. Pick up where it stopped

Read `status` and the order's items:

| where it is | next step |
|---|---|
| an item with no template, or one that needs a new design | **new-template** (designed in her Figma file) |
| a pet without `approved` | **prep-subject** for that pet |
| an item whose template has an art slot and no `art` for it | **design-art** for that item |
| everything designed, status before `created` | **create** |
| `created` | **preflight** |
| `preflight-passed` | **proof** if she sends proofs, then hand over the files |

Tell her in one line where the order stands before carrying on.

## 3. Design (most of the work happens here)

1. **Pets: prep-subject** for each pet. Agree the pose with her first if the order or the template suggests one ("sitting with a party hat", "sleeping curled up"). Several pets can be designed at once (parallel helpers if you have them, one pet each). Then **stop**: show each contact sheet, check the likeness, and let her pick, ask for a change, or ask you to refine one variant. Repeat until she's happy.
2. **Art: design-art** for every art slot (card backdrops, scenes). Do this after the pets, so the art can suit them. **Stop** for her pick the same way.
3. Nothing goes into the templates until she has picked every pet and every piece of art.

## 4. Produce

4. **create**: renders every item at full resolution and lays the pieces out on pages. If it reports a problem (text too long, a blurry pet), explain it and offer the fix.
5. **preflight**: **stop** on a fail, explain it, fix and rerun.
6. **proof**, only if the order has `send_proof: true` or she asks. **Stop** until the customer okays it; changes go back to step 3 or to the order's text.

## 5. Hand over

End with where the finished files are and what each one is, from the `summary` that `order_create` returns, then open the folder with `open`:

- `print/contour/`: pieces cut to shape (stickers, shaped bookmarks), as transparent PNG pages with a border to cut around.
- `print/straight/`: cards, postcards and bookmarks as PDFs with bleed and crop marks; two-sided ones say so.
- `render/`: every design on its own at full resolution, if she wants to lay pages out herself.

When she says it's done, call `order_set_status` with `printed`.

## Rules

- The customer's text is set exactly as they wrote it. Never "fix" spelling in names or messages without asking her.
- prep-subject and design-art spend money (OpenAI image calls). Before the first round for an order, tell her how many images you're about to make.
- Designs and design changes are made in her Figma file (design-in-figma), never drawn another way.
- Never paste or ask for API keys or tokens in the chat. If one is missing, run setup.
