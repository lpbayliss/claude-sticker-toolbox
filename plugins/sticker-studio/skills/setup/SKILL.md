---
name: setup
description: Get the sticker studio ready on this computer, or fix it when something breaks - checks Node, the studio folder, fonts, the Figma connector, her Figma file, the OpenAI key and the Figma token, creates what's missing, and proves it works. Use the first time, or when anything in the toolbox says it isn't set up or fails oddly.
---

# Setup (workflow)

Checks everything the toolbox needs, fixes what it can, and proves it works. She isn't comfortable with a terminal: do any commands yourself, say what each step does in plain words first, and ask before installing anything.

## 1. Check

Call `studio_doctor` with `check_key_online: true`. If the sticker tools can't be reached at all, Node is usually missing: see "Node" below. Report the result as a short list: what's ready, what needs doing. Then fix in this order.

## 2. Fix

- **Node.** Check with `node --version`. If it's missing or older than 18, ask her first, then download the current LTS macOS installer (`.pkg`) from nodejs.org and open it with `open` so the normal installer guides her. Afterwards she quits and reopens the Claude app.
- **Studio folder.** Call `studio_init`. The default is `~/StickerStudio`; ask whether she'd like it elsewhere before the first run. It adds the folders and starter open-licence fonts, and never overwrites her files. Her templates come from her Figma file, so it adds no sample templates.
- **OpenAI API key.** Never ask her to paste a key into the chat. Claude asks for it in a settings dialog when the plugin is first turned on. To add or change it later: type `/plugin`, pick **sticker-studio** and choose to configure it. If that isn't available, store it in the Mac Keychain from Terminal: `security add-generic-password -s sticker-studio -a openai -w` (it asks for the key; nothing is shown or saved in a file). Keys come from platform.openai.com > API keys; the API is billed separately from ChatGPT, so suggest a monthly limit. Restart the app after adding it.
- **Figma connector** (so you can draw and change her designs in Figma): look for the Figma connector's tools (search your tools for `use_figma`) and call `whoami`. If they're missing, help her connect it as design-in-figma step 1 says. Designs can't be made without it.
- **Figma token** (so the toolbox can bring her Figma frames in): in Figma, Settings > Security > Personal access tokens, create one with read access to files. Add it the same way as the OpenAI key (Keychain account `figma`). Each import uses 2 Figma API reads, however many templates it brings in.
- **fal key** (optional; cleaner fur cut-outs, enlarging small photos): same places, Keychain account `fal`.
- **Her Figma file.** Ask for the link to the Figma file her templates live in and save it with `studio_settings_save` (`figma_file_url`). If she has none yet, make one with the connector (design-in-figma step 2).

## 3. Pages

Finished files are laid out on pages. A4 and A3 presets with 10 mm margins exist already. If she wants other margins or sizes, save them with `studio_page_save`.

## 4. First style (optional)

Styles start fresh. Offer to make her first one together (new-template, "Making a style").

## 5. Prove it works

Call `template_preview` with `bundled_sample: true` for `greeting-card` / `painted-backdrop` and open it: it proves the renderer and fonts work (it's an example, not one of her designs). Tell her setup is done and she can say things like "new order", "make me a new thank you card" (drawn in her Figma file) or "design a backdrop for the Smith card".
