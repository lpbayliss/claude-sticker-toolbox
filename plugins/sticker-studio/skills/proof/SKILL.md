---
name: proof
description: Make small watermarked preview images of an order's designs, trimmed to the finished size (plus the front panel of a folded card), safe to send the customer before printing. Use when the order has send_proof, or she asks for a proof or mock-up.
---

# Proof (task)

1. The order needs print files first (create). Call `proof_make` with the order id. A different watermark word is fine if she asks (`watermark`).
2. Proofs go in `orders/<id>/proof/`. They're small, trimmed to what the customer gets, and watermarked "PROOF" so they can't be printed as is.
3. Open the folder with `open` so she can attach the images to her reply. Don't send anything to the customer yourself.
4. Offer a short message she can paste, in her voice, asking the customer to check spelling, the pet's likeness and colours.
5. When she says the customer approved, carry on with printing. If they asked for changes, change the order or the pet and go back through create, preflight and proof.
