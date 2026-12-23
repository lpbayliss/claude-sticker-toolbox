---
name: setup
description: Get the sticker studio ready on this Mac, or fix it when something breaks - checks Node, the studio folder, fonts, API keys, the Epson ET-8550 and Leonardo, creates what's missing, and makes a first test print file. Use the first time, or when anything in the toolbox says it isn't set up or fails oddly.
---

# Setup (workflow)

Checks everything the toolbox needs, fixes what it can, and proves it works. She isn't comfortable with a terminal: do any commands yourself, say what each step does in plain words before you do it, and ask before installing anything.

## 1. Check

Call `studio_doctor` with `check_key_online: true`. If the tool itself can't be reached (the sticker tools are missing), the usual cause is that Node isn't installed: go to "Node" below.

Report the result as a short list: what's ready, and what needs doing. Then work through the fixes in this order.

## 2. Fix

- **Node.** Check with `node --version` in Bash. If it's missing or older than 18, ask her first, then download the macOS installer for the current LTS from nodejs.org (the `.pkg`) and open it with `open`, so the normal Mac installer guides her. After it finishes she needs to quit and reopen the Claude app.
- **Studio folder.** Call `studio_init`. The default is `~/StickerStudio`; ask if she'd like it somewhere else (e.g. in iCloud Drive) before running it the first time. It adds the folders, the starter fonts with their licence files and a sample template for every product. It never overwrites her files, so it's safe to run again.
- **OpenAI API key.** Never ask her to paste a key into the chat. Claude asks for the key in a settings dialog when the plugin is first turned on. To add or change it later, type `/plugin` in the chat, pick **sticker-studio**, and choose the option to configure it. If that isn't available in her app, she (or Luke) can store it in the Mac Keychain instead: open Terminal, run `security add-generic-password -s sticker-studio -a openai -w`, and paste the key when it asks (nothing is shown, and nothing is saved in a file). Make a key at platform.openai.com under API keys. A ChatGPT subscription doesn't include API use; the API is billed separately, so suggest setting a monthly spending limit there. Restart the Claude app after adding a key, then rerun the doctor.
- **fal key** (optional): the same two places (Keychain account `fal` instead of `openai`). Only needed for better fur cut-outs and enlarging small photos.
- **Printer.** If the ET-8550 isn't found, ask her to add it in System Settings > Printers & Scanners.
- **Leonardo.** If it isn't in Applications, point her to Siser's download page for Leonardo Design Studio.

## 3. Paper presets

Ask which papers she uses (e.g. A4 matte sticker vinyl, A4 300gsm card, A3 card). Save each with `studio_paper_save`: a short name, the page size, a description in her words, and the printer margins (5 mm is a safe start for the ET-8550). Set the one she uses most for stickers as `a4-sticker` or tell her which name to use.

## 4. Measure the Juliet's print-and-cut area (once)

Call `studio_calibration_sheet` for A4 (and A3 if she uses it). Open it and ask her to open it in Leonardo as a print-and-cut job and tell you the largest blue box Leonardo accepts. Save that into the paper preset's `print_and_cut_mm` (x, y, width, height from the top-left of the page). Until then a safe default is used and preflight reminds her.

## 5. First style (optional)

Styles start fresh. Offer to make her first style together (see the new-template skill, "Making a style").

## 6. Prove it works

Call `template_preview` for `sticker-sheet` / `pet-portrait` and open the image. Tell her setup is done and that she can now say things like "new order" or "make a new card design".
