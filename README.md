# Sticker Studio for Claude

A Claude plugin for a small custom pet sticker and card business. It does the slow part: the design work.

You chat with Claude in the Claude desktop app. From a customer's order and their pet photos, it:

- **draws the pet** in your style and the pose the order needs (sitting, sleeping, wearing a party hat), with an AI image model, checks it still looks like their pet, and refines the version you like until it's right;
- **designs the backdrop or scene** a card needs, shaped to fit the card and keeping the areas for the pet and the words calm;
- **puts it all into your Figma templates**: the layout, decorations and fonts come from your Figma design, and the customer's words are set as real type, so they're always spelled right;
- **hands you finished files** at full resolution, ready to print or pass on however you like.

The output is the design, not the printing: what happens to the files afterwards is up to you.

---

## Getting started

Do this once, on the computer that will run it. It takes about 15 minutes. You only need Terminal in step 1 and maybe step 3; after that everything happens in the Claude app's chat.

### What you need

- The [Claude desktop app](https://claude.ai/download), signed in.
- An **OpenAI API key** (step 4). This is separate from a ChatGPT subscription and billed per image.
- A **Figma personal access token** (step 4), so templates can come straight from Figma links. Optional: you can also export frames from Figma by hand.

### Step 1. Install Node

The toolbox runs on Node, a free program that runs in the background. You never use it directly.

1. Go to [nodejs.org](https://nodejs.org) and download the **LTS** version for your computer (on a Mac, the `.pkg` installer).
2. Open the downloaded file and click through the installer.
3. To check it worked, open **Terminal** (on a Mac: Cmd+Space, type Terminal, Enter), type `node --version` and press Enter. You should see something like `v22.x.x`.

### Step 2. Make the studio folder and open it in Claude

1. In Finder, go to your home folder (Go > Home) and make a new folder called **StickerStudio**. Orders, designs and finished files all live here.
2. Open the Claude desktop app and switch to the **Code** tab.
3. Start a new session and choose the **StickerStudio** folder as the folder to work in.

### Step 3. Install the plugin

This repository is private, so the computer needs to be able to read it. Pick one:

- **Option A (simplest):** make the repository public on GitHub (Settings > General > Danger Zone > Change visibility). It holds no customer data, only code, sample designs and open-licence fonts.
- **Option B:** keep it private and sign this computer in to GitHub once, following GitHub's guide to [caching your GitHub credentials](https://docs.github.com/en/get-started/getting-started-with-git/caching-your-github-credentials-in-git), with an account that can see the repository.

Then, in the Claude chat in the Code tab, type these two lines one at a time, pressing Enter after each:

```
/plugin marketplace add lpbayliss/claude-sticker-toolbox
```

```
/plugin install sticker-studio@sticker-toolbox
```

If the app doesn't recognise `/plugin`, do the same from Terminal with Claude Code: install it with `npm install -g @anthropic-ai/claude-code`, then run `claude plugin marketplace add lpbayliss/claude-sticker-toolbox` and `claude plugin install sticker-studio@sticker-toolbox`.

### Step 4. Add the OpenAI key and the Figma token

1. **OpenAI:** at [platform.openai.com](https://platform.openai.com), sign in, open **API keys** and create a secret key. While you're there, set a monthly spending limit under Billing.
2. **Figma:** in Figma, open Settings > Security > Personal access tokens and create a token that can read files.
3. When the plugin is installed, Claude asks for both in a settings dialog. Paste them there. To change them later, type `/plugin`, pick **sticker-studio** and choose to configure it.

**Never paste a key or token into the chat itself.** If the settings dialog doesn't appear, on a Mac you can store them in the Keychain instead. In Terminal run the line below, paste the key when it asks, and press Enter (nothing shows while you paste, which is normal):

```
security add-generic-password -s sticker-studio -a openai -w
```

For the Figma token, use `-a figma` instead of `-a openai`. A **fal** key is optional (cleaner cut-outs of fluffy pets, enlarging small photos): `-a fal`.

### Step 5. Restart and run setup

1. Quit the Claude app completely and open it again, then open the Code tab in the StickerStudio folder.
2. Type: **Set up the sticker studio**

Claude checks everything, creates the folders, installs starter fonts and a sample template for every product, asks for the link to your Figma file of templates, and makes a test design to prove it works. If anything is missing, it tells you what to do in plain words.

You're done.

---

## Everyday use

Open the Claude app, go to the Code tab, open the StickerStudio folder, and say what you want. For example:

| Say | What happens |
|---|---|
| *New order:* then paste the customer's message, or drag in a screenshot and their photos | Claude reads the order, designs each pet (you pick from 3 and can refine), designs any backdrops, fills your templates and hands you the finished files |
| *Draw Biscuit sleeping in a basket for the Smith order* | A new round for that pet in that pose |
| *I like number 2, but make the hat red* | Refines just that version, keeping the rest |
| *Design a snowy village backdrop for the Smith card* | A few backdrop options shaped to the card |
| *Import my new birthday card from Figma* | Pulls your Figma frames in as a template and shows a preview |
| *I changed the sticker sheet in Figma* | Pulls the new version in; old orders keep the old one |
| *Make a new style: soft watercolour* | Saves a pet art style from your description and examples |
| *Make a proof for the Smith order* | Small watermarked images to send the customer |
| *Carry on with the Smith order* | Picks up wherever that order stopped |

You can also start a step by name: type `/` in the chat and look for the `sticker-studio:` skills.

### Designing templates in Figma

Your templates live in Figma. Each product side is one frame:

- **Size:** the frame has the proportions of the finished size **plus 3 mm bleed** on each side (cut-to-shape stickers have no bleed). For example a folded A6 card's outside is 216 x 154 mm, so a frame of 864 x 616 (4 pixels per mm). Claude tells you the size for any product.
- **Safe zone:** keep words and faces 8 mm in from the frame's edge (3 mm bleed plus 5 mm safe), which is 32 px at 4 px per mm. On a folded card's outside the fold is the middle line (x = 432 on an 864 frame): back on the left, front on the right. A Figma layout grid of 32 px margins makes this easy to see.
- **Slots:** name the layers that change for each order.
  - `slot-subject` for the pet (`slot-subject-2`, `slot-subject-3`... for more pets).
  - `slot-text-front`, `slot-text-inside`, `slot-text-name`... for the customer's words. Make these real text layers with sample text in the font, size, colour and alignment you want, and set the layer to **Fixed size**: the box you draw is the space the words get. Only open-licence fonts installed in the studio work (the starter fonts are all Google Fonts, so Figma has them).
  - `slot-art-backdrop` (or any `slot-art-` name) for artwork designed for each order.
- **Everything else** in the frame (shapes, patterns, your own illustrations, fixed words) is kept as you drew it.
- **Stickers and other cut-to-shape pieces:** leave the frame's background empty, so the cut follows the artwork. A whole sheet of stickers can be designed as one A4 frame (the "sticker page" product).

To import, right-click the frame > Copy/Paste as > Copy link to selection, and paste the link into the chat.

**Figma's free plan** allows only about 20 reads a month through its API, and each import uses 2, so imports happen only when a template is new or changed, never per order. If you run out, export the frame by hand instead: select it, choose SVG in the Export panel, tick "Include id attribute" in the export settings, and drag the file into the chat. That uses no reads.

### Finished files

Each order folder has:

- `print/contour/`: pieces cut to shape (stickers, shaped bookmarks, sticker pages) as transparent PNG pages, each piece with a border to cut around.
- `print/straight/`: cards, postcards and bookmarks as PDFs with bleed and crop marks, several to a page where they fit; two-sided ones say so. Print at actual size (100%).
- `render/`: every design on its own at full resolution, if you'd rather lay pages out yourself.
- `proof/`: small watermarked previews for the customer.

### Where things are

```
StickerStudio/
  orders/      one folder per order: order.yaml, photos, pet designs, art, finished files, proofs
  templates/   templates, one folder per product and template, every version kept
  styles/      pet art styles, every version kept
  fonts/       open-licence fonts, each with its licence file
  inbox/       a handy place to drop customer photos
  archive/     finished orders
  logs/        a record of each paid image call and each Figma read
```

Customer photos and orders stay in this folder. Photos are sent to OpenAI (and fal, if set up) only while a pet is being drawn.

### Products included

Each comes with a sample template to start from.

| Product | Size | Cut |
|---|---|---|
| Die-cut sticker | per design (sample 60 x 70 mm) | to shape |
| Sticker sheet | one sticker per pet, about 50 mm, packed onto pages | to shape |
| Sticker page | a whole A4 sheet designed in Figma | to shape |
| Greeting card | folded A6 (A5 flat); 5 x 7 in by changing the size | straight |
| Postcard | A6, two-sided | straight |
| Bookmark | 50 x 150 mm | straight |
| Shaped bookmark | 50 x 170 mm, follows the artwork | to shape |

Pages are A4 by default; A3 works too.

---

## Updating

When the plugin changes, type `/plugin marketplace update sticker-toolbox` in the chat (or `claude plugin marketplace update sticker-toolbox` in Terminal), then restart the app. Orders, templates, styles and fonts in the StickerStudio folder are never touched by an update.

## Troubleshooting

- **Claude doesn't seem to know about orders or templates.** Check the plugin is installed (`/plugin`), then restart the app. Make sure you're in the Code tab.
- **"The studio isn't set up yet"**: say *Set up the sticker studio*.
- **The sticker tools don't start**: Node is probably missing, or the app was opened before Node was installed. Install Node (step 1) and restart the app.
- **"No OpenAI API key found"** or **"No Figma personal access token found"**: see step 4, then restart the app.
- **Figma says the limit on reads has been reached**: export the frame by hand as SVG (see above).
- **A Figma import says the frame is the wrong size**: make the frame the proportions Claude gives (finished size plus bleed).
- **A font is missing**: only open-licence fonts work. Say *add the font X* and Claude will install it with its licence, or pick one from *list the fonts*.

---

## For developers

```
.claude-plugin/marketplace.json     the marketplace (one plugin)
plugins/sticker-studio/
  .claude-plugin/plugin.json        manifest; asks for the OpenAI key, Figma token and optional fal key
  .mcp.json                         starts the sticker MCP server from tool/dist
  skills/                           3 workflow skills + 9 task skills
  tool/                             the sticker MCP server (TypeScript)
    src/                            orders, Figma import, templates, styles, pet and art generation, render, layout, preflight, proof
    dist/                           bundled server + renderer, committed so the computer needs only Node
    test/                           tests (Figma and OpenAI are stubbed)
  base-specs/                       product rules: size, bleed, safe zone, cut, sides, fold
  sample-templates/                 one working template per product
  starter-fonts/                    open-licence fonts with their licence files (SIL OFL)
  assets/                           placeholder pet and art for previews and tests
docs/SPEC.md                        how it fits together
```

The server has no native dependencies: rendering uses resvg compiled to WebAssembly, text is laid out with opentype.js and turned into outlines, PDFs are written with pdf-lib.

```
cd plugins/sticker-studio/tool
npm install
npm test            # an order for every product to finished files, plus Figma import and art generation
npm run typecheck
npm run build       # rebuild dist/ - commit dist/ with every change to src/
```

To try the plugin from a checkout: `claude plugin marketplace add ./` then `claude plugin install sticker-studio@sticker-toolbox` (a local marketplace runs the plugin from your clone, so edits show up after a restart), or `claude --plugin-dir ./plugins/sticker-studio`.

Fonts in `starter-fonts/` are under the SIL Open Font License; each family's licence is beside it.
