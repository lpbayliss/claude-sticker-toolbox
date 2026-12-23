---
name: process-order
description: Take a customer order from their message all the way to print files - read the order, prepare each pet, render the items, check them and make proofs. Use when she says "new order", pastes or forwards an order, says "process the Smith order", or "carry on with" an order.
---

# Process an order (workflow)

This is the skill she starts most days. It runs the task skills in order and stops wherever she has to decide. It can pick up an order that was left halfway.

The sticker tool (MCP server `sticker`) does the exact work. Talk to her in plain words: no file formats, tool names or jargon unless she asks. When you show her an image, open it on her Mac with `open "<path>"` so it appears in Preview, and say what to look at.

## 1. Find or start the order

- If she gave an order id or a customer name, call `order_list` and find it. Read it with `order_get`.
- If it's a new order (a message, an Etsy note, a screenshot, a few lines she typed), run the **intake** skill.
- If `order_list` doesn't show the studio, run the **setup** skill first.

## 2. Pick up where it stopped

Read `status` in the order and start at the first step not done:

| status | next step |
|---|---|
| intake | prep-subject for every pet without `approved` |
| subjects-approved | create |
| created | preflight |
| preflight-passed | proof (if she sends proofs), then the print summary |
| printed | nothing to do; offer to archive it |

Tell her in one line where the order stands before you carry on, e.g. "The Smith order has both pets approved, so I'll make the print files now."

## 3. Steps

1. **intake** (task skill). Stop if a required detail is missing and ask only for that.
2. **prep-subject** for each pet. Several pets can be prepared at the same time (use parallel helpers if you have them, each running prep-subject for one pet). Then **stop**: show each pet's contact sheet and let her pick a variant or ask for a change. Nothing goes forward until she picks.
3. **create** (task skill). It calls layout-sheet itself. If the render reports a problem (text too long, blurry pet), explain it and offer the fix.
4. **preflight** (task skill). **Stop** on a fail, explain it, fix and rerun.
5. **proof** (task skill), only if the order has `send_proof: true` or she asks. **Stop** until the customer okays it. If the customer asks for changes, update the order (text in `order.yaml` via `order_save` with `overwrite`, or a new pet round) and go back to step 3.
6. **Print summary.** End with one short line per machine, from the `summary` that `order_create` returns, e.g.
   - Juliet: 2 sheets on A4 sticker paper, open each PNG in Leonardo.
   - Guillotine: 3 sheets of card, printed two-sided (flip on long edge), 1 card per sheet.

   Then say where the files are (`orders/<id>/print/juliet` and `orders/<id>/print/guillotine`) and open the folder with `open`.
7. When she says it's printed, call `order_set_status` with `printed`.

## Rules

- The customer's text is set exactly as they wrote it. Never "fix" spelling in names or messages without asking her.
- Only `prep-subject` spends money (OpenAI image calls). Before the first round for an order, tell her how many images you're about to make.
- Never paste or ask for API keys in the chat. If a key is missing, run setup.
