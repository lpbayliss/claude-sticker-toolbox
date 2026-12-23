# Sticker Studio for Claude

A Claude plugin for a small custom sticker and card business. You chat with Claude in the Claude desktop app, and it turns a customer's order into files that are ready to print:

- **Stickers, sticker sheets and shaped bookmarks** come out as transparent PNG sheets with a white cut border, ready to open in Leonardo and print-and-cut on the Siser Juliet.
- **Cards, postcards and bookmarks** come out as PDFs with bleed and crop marks, several to a page where they fit, ready for any printer and the guillotine.

Only the pet is drawn by an AI image model. Everything else (layout, the customer's words, cut lines) comes from reusable templates, so names are always spelled right and every card in an order looks the same.

---

## Getting started

Do this once, on the Mac that will run it. It takes about 15 minutes. You only need Terminal for step 1 and maybe step 3; after that everything happens in the Claude app's chat.

### What you need

- A Mac with the [Claude desktop app](https://claude.ai/download), signed in.
- An **OpenAI API key** (step 4). This is separate from a ChatGPT subscription and is billed per image.
- The Epson ET-8550 added in System Settings > Printers & Scanners, and Leonardo Design Studio installed (setup checks both, but they aren't needed to install).

### Step 1. Install Node

The toolbox runs on Node, a free program that runs in the background. You never use it directly.

1. Go to [nodejs.org](https://nodejs.org) and download the **LTS** version for macOS (the `.pkg` installer).
2. Open the downloaded file and click through the installer.
3. To check it worked, open **Terminal** (press Cmd+Space, type Terminal, press Enter), type `node --version` and press Enter. You should see something like `v22.x.x`. Close Terminal.

### Step 2. Make the studio folder and open it in Claude

1. In Finder, go to your home folder (Finder menu: Go > Home) and make a new folder called **StickerStudio**. Orders, designs and print files will all live here.
2. Open the Claude desktop app and switch to the **Code** tab.
3. Start a new session and choose the **StickerStudio** folder as the folder to work in.

### Step 3. Install the plugin

This repository is private, so the Mac needs to be able to read it. Pick one:

- **Option A (simplest):** make the repository public on GitHub (Settings > General > Danger Zone > Change visibility). It holds no customer data, only code, sample designs and open-licence fonts.
- **Option B:** keep it private and sign this Mac in to GitHub once. In Terminal, run `xcode-select --install` if git isn't installed yet, then follow GitHub's guide to [caching your GitHub credentials](https://docs.github.com/en/get-started/getting-started-with-git/caching-your-github-credentials-in-git) with the GitHub account that can see the repository.

Then, in the Claude chat in the Code tab, type these two lines one at a time and press Enter after each:

```
/plugin marketplace add lpbayliss/claude-sticker-toolbox
```

```
/plugin install sticker-studio@sticker-toolbox
```

If the app doesn't recognise `/plugin`, do the same from Terminal with Claude Code: install it with `npm install -g @anthropic-ai/claude-code`, then run `claude plugin marketplace add lpbayliss/claude-sticker-toolbox` and `claude plugin install sticker-studio@sticker-toolbox`. The desktop app's Code tab uses the same plugins.

### Step 4. Add the OpenAI API key

1. Go to [platform.openai.com](https://platform.openai.com), sign in with either of your OpenAI accounts, open **API keys** and create a new secret key. Copy it.
2. While you're there, set a monthly spending limit under Billing so there are no surprises.
3. When the plugin is installed, Claude asks for the key in a settings dialog. Paste it there. To add or change it later, type `/plugin` in the chat, pick **sticker-studio** and choose to configure it.

**Never paste the key into the chat itself.** If the settings dialog doesn't appear, store the key in the Mac Keychain instead. In Terminal, run:

```
security add-generic-password -s sticker-studio -a openai -w
```

It asks for the password: paste the key and press Enter (nothing shows while you paste, which is normal).

A **fal** key is optional (better cut-outs of fluffy pets, and enlarging small photos). Add it the same way, or with `-a fal` in the Keychain command.

### Step 5. Restart and run setup

1. Quit the Claude app completely (Cmd+Q) and open it again, then open the Code tab in the StickerStudio folder.
2. Type: **Set up the sticker studio**

Claude checks everything, creates the folders, installs the starter fonts and sample designs, asks which papers you use, and makes a test image to prove it works. If anything is missing it tells you what to do, in plain words.

3. Once, print the **calibration sheet** setup makes, open it in Leonardo as a print-and-cut job, and tell Claude the largest box Leonardo accepts. That makes sticker sheets use as much of the page as possible.

You're done.

---

## Everyday use

Open the Claude app, go to the Code tab, open the StickerStudio folder, and just say what you want. For example:

| Say | What happens |
|---|---|
| *New order:* then paste the customer's message, or drag in a screenshot and their photos | Claude reads the order, prepares each pet (you pick your favourite of 3), makes the print files, checks them and tells you what to print on which machine |
| *Carry on with the Smith order* | Picks up wherever that order stopped |
| *Redo the pet for the Smith order, make the ears floppier* | Makes new versions of just that pet |
| *Make a proof for the Smith order* | Small watermarked images to send the customer |
| *Make a new birthday card design* | Designs a new template with you and tests it |
| *Move the name lower on the name badge sticker* | Changes a design and keeps the old version |
| *Make a new style: soft watercolour* | Saves a pet art style from your description and example images |
| *Check this file before I print it* | Checks any PNG or PDF |
| *Set up the sticker studio* | Checks and repairs everything |

You can also start a step by name: type `/` in the chat and look for the `sticker-studio:` skills.

### Printing

- **Juliet** (stickers, sticker sheets, shaped bookmarks): open each sheet from `orders/<order>/print/juliet/` in Leonardo and use print and cut.
- **Guillotine** (cards, postcards, bookmarks): print the PDF from `orders/<order>/print/guillotine/` at **actual size / 100%** (not "fit to page"). If it says two-sided, print two-sided flipping on the long edge. Cut along the crop marks.

### Where things are

```
StickerStudio/
  orders/      one folder per order: order.yaml, photos, pets, print files, proofs
  templates/   designs, one folder per product and template, every version kept
  styles/      pet art styles, every version kept
  fonts/       open-licence fonts, each with its licence file
  inbox/       a handy place to drop customer photos
  archive/     finished orders
  logs/        a record of each paid image call
```

Customer photos and orders stay on the Mac in this folder. Pet photos are sent to OpenAI (and fal, if set up) only when a pet is being drawn.

### Products included

Each comes with a sample design to start from.

| Product | Size | Cut |
|---|---|---|
| Die-cut sticker | per design (sample 60 x 70 mm) | Juliet |
| Sticker sheet | one sticker per pet, about 50 mm | Juliet |
| Greeting card | folded A6 (A5 flat); 5 x 7 in by changing the size | Guillotine |
| Postcard | A6, two-sided | Guillotine |
| Bookmark | 50 x 150 mm | Guillotine |
| Shaped bookmark | 50 x 170 mm, follows the artwork | Juliet |

Pages are A4 by default; A3 works too.

---

## Updating

When the plugin changes, type `/plugin marketplace update sticker-toolbox` in the chat (or `claude plugin marketplace update sticker-toolbox` in Terminal), then restart the app. Orders, designs, styles and fonts in the StickerStudio folder are never touched by an update.

## Troubleshooting

- **Claude doesn't seem to know about stickers or orders.** Check the plugin is installed (`/plugin`), then restart the app. Make sure you're in the Code tab, not a normal chat.
- **"The studio isn't set up yet"**: say *Set up the sticker studio*.
- **The sticker tools don't start** (Claude says it can't reach them): Node is probably missing or the app was started before Node was installed. Install Node (step 1) and restart the app.
- **"No OpenAI API key found"**: see step 4, then restart the app.
- **OpenAI says the key was refused or there's no credit**: check billing on platform.openai.com.
- **A sticker sheet doesn't line up when cutting**: measure the print-and-cut area again with the calibration sheet (say *make a calibration sheet*).
- **Cards come out the wrong size**: print at 100% / actual size, not "scale to fit".

---

## For developers

```
.claude-plugin/marketplace.json     the marketplace (one plugin)
plugins/sticker-studio/
  .claude-plugin/plugin.json        plugin manifest, asks for the API keys (stored as sensitive settings)
  .mcp.json                         starts the sticker MCP server from tool/dist
  skills/                           3 workflow skills + 8 task skills
  tool/                             the sticker MCP server (TypeScript)
    src/                            orders, templates, styles, subject prep, render, layout, preflight, proof
    dist/                           bundled server + renderer, committed so the Mac needs only Node
    test/                           end-to-end tests
  base-specs/                       product rules: size, bleed, safe zone, cut route, sides, fold
  sample-templates/                 one working template per product
  starter-fonts/                    open-licence fonts with their licence files (SIL OFL)
  assets/                           placeholder pet for previews and tests
docs/SPEC.md                        how it fits together
```

The server has no native dependencies: rendering uses resvg compiled to WebAssembly, text is laid out with opentype.js and turned into outlines, PDFs are written with pdf-lib.

```
cd plugins/sticker-studio/tool
npm install
npm test            # end-to-end: an order for every product to print files and proofs
npm run typecheck
npm run build       # rebuild dist/ - commit dist/ with every change to src/
```

To try the plugin from a checkout without installing it: `claude --plugin-dir ./plugins/sticker-studio`.

Fonts in `starter-fonts/` are under the SIL Open Font License; each family's licence is beside it.
