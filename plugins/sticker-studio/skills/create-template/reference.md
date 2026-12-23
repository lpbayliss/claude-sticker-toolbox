# Template rules

## Coordinates

- The SVG's `viewBox` is in millimetres and covers the whole canvas **including bleed**: `0 0 (trim width + 2 x bleed) (trim height + 2 x bleed)`. A postcard (148 x 105 trim, 3 mm bleed) is `viewBox="0 0 154 111"`.
- The trimmed edge is `bleed` mm in from each side. The safe zone is a further `safe_mm` in.
- Juliet products (stickers, sticker sheets, shaped bookmarks) have no bleed: the canvas is the design. The tool adds the white cut border around everything that's drawn, so leave the background empty (transparent) and draw only the sticker's shapes.
- No `width`/`height` needed on the root; the tool sets them. No transforms on slots.

## Slots

A slot is a plain `<rect>` with an id starting `slot-` and `x`, `y`, `width`, `height` in mm. The tool replaces it when rendering; its fill doesn't matter (use grey so the draft is readable). Draw order matters: a slot is drawn where it sits in the SVG.

```xml
<rect id="slot-subject" x="12" y="10" width="80" height="91" fill="#ddd"/>
<rect id="slot-text-front" x="94" y="28" width="50" height="54" fill="#bbb"/>
```

In `spec.json`:

```json
"slots": {
  "slot-subject": { "type": "subject", "subject": 0, "fit": "contain", "align": "bottom" },
  "slot-text-front": { "type": "text", "field": "front", "font": "Lobster", "size_pt": 30, "min_size_pt": 14, "color": "#2b8a3e", "max_lines": 3, "sample": "Hello from Biscuit" }
}
```

- Subject slots: `subject` is which of the item's pets (0 = first). `fit`: `contain` (whole pet visible) or `cover` (fills the box, cropping). `align`: `center`, `top`, `bottom` (bottom suits a sitting pet). `allow_bleed: true` if the pet may run off the edge on purpose.
- Text slots: `field` is the key in the order item's `text`. The text is wrapped and shrunk in half-point steps from `size_pt` down to `min_size_pt` to fit `max_lines` in the box. Options: `font_style` (e.g. `Bold`, must exist in `fonts_list`), `align` (`start`, `middle`, `end`), `valign` (`top`, `middle`, `bottom`), `line_height`, `uppercase`, `letter_spacing_em`, `optional` (blank allowed), `sample` (for previews).
- Text slots must sit inside the safe zone on guillotine products.

## Other content

- Static text in the SVG (`<text font-family="Poppins">`) is allowed if the font is installed; anything the customer writes must be a slot.
- Background images: put the file in the template folder (pass it in `assets` to `template_save`) and refer to it by file name. No web links.
- Elements with an id starting `guide` are removed when rendering, so she can keep her own guide layers.

## Spec fields

Anything the product's base spec says can be left out. Common fields: `name`, `label`, `description`, `trim_mm`, `bleed_mm`, `safe_mm`, `sides` (`[{ "id": "front", "file": "front.svg" }]`), `fold`, `duplex` (`long-edge` or `short-edge`), `border_mm` (Juliet), `repeat` (`per-subject` makes one sticker per pet), `default_paper`, `style`, `slots`.
