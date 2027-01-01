# Letterpause

Read a letter one part at a time, with reminders about common tricks.

Letterpause is a Windows 11 app for adults who have trouble reading a letter, bill, or message. It shows the letter in its own words, one part at a time. It reads aloud only when you press a button.

## This is a beta

**Please use made-up letters, or letters where a mistake would not matter.** Always check an important letter with someone you trust before you pay, sign, send, or ignore anything.

Letterpause can show things in the wrong place or miss something. It cannot tell if a letter is real. It is not legal, medical, or financial advice.

## Install it

1. Download `Letterpause-Setup-0.1.0-beta.2.exe` from the [GitHub Releases page](https://github.com/TheHensStuffCo/letterpause/releases).
2. Open it. It asks no questions, and Letterpause opens when it finishes.

The app and installer are code-signed with a Certum open source certificate. Windows may still show a warning at first, because the app is new. The publisher shown there starts with "Open Source Developer". `SHA256SUMS.txt` is on the release page to check the download.

## Use it

1. Copy a letter or message, then press **Paste a letter**. You can also open a `.txt` file or the example.
   For a paper letter, put it in your scanner and press **Import from scanner**, or press **Select an image** for a JPG or PNG picture of it.
2. Press **Next** to go through the letter. Press **Read it to me** to hear a part.
3. Press **Keep this part** for anything you want to see again at the end.
4. Answer the questions in **Could this be a trick?**

## Paper letters

- **Import from scanner** scans the page and opens the letter. It is made for scanners that Windows can use (WIA), but it has not been tried with a real scanner yet. If it is not clear which one to use, it asks. A document feeder is read until it is empty. On a flat scanner, press **Add another page** for the next page.
- **Select an image** opens one or more JPG or PNG pictures. Use a sharp picture of the whole page, flat and in good light.
- Each part shows the same piece of the paper under the words. Words that may be wrong have a dashed line under them.
- It can read a word or a number wrong, and it does not always notice. **Check every number and date on the paper.** It cannot read handwriting.

## The AI fraud check

This is off until you turn it on in **Settings**. Letterpause then asks before it downloads an AI model (2.5 GB, once). The AI runs on your computer and looks for signs of fraud.

It can be wrong. In our test with 140 letters it missed 4 of 70 scams and flagged 2 of 70 genuine letters. Many of those letters were made up, so real letters may give other results. If the AI finds nothing, the letter can still be a scam.

## What it needs

- Windows 11.
- A Windows voice, if you want letters read aloud.
- For the AI fraud check: about 3 GB of free disk space, the internet once, and a PC with 8 GB of memory or more. It is slower on older PCs.

## Privacy

- Your letters never leave your computer, and they are not saved. A scan is a temporary file, deleted as soon as it is read. Your own pictures are only read, never changed or copied.
- There are no accounts, no tracking, and no update checks.
- The internet is used only to download the AI model from `huggingface.co`, after you press the button. Like any download, that shows the site your internet address.

## Remove it

Uninstall Letterpause in Windows Settings. That also removes the AI model. Your Letterpause settings stay in `%APPDATA%\Letterpause`; they never contain letters.

## Report a problem

Open an issue at `https://github.com/TheHensStuffCo/letterpause/issues`. **Do not include a real letter or anyone's private details.** Describe the problem, or show it with a made-up letter.

For security problems, follow `SECURITY.md`.

Publisher: The HensStuff Co · devrequest@thekacklinghens.com

## Technical details

### What it does

- Opens a `.txt` file (UTF-8, Windows-1252 or UTF-16), reads the clipboard only when **Paste a letter** is pressed, or uses a built-in example. PDF reading is off in this version: choosing a PDF is refused with “I can't read PDF files yet. Ask someone to help you copy the letter.”
- Splits the letter into blocks and uses one line-break rule for wrapped lines, lists and tables. A block with a line starting with a small letter is joined as a wrapped paragraph unless the line before ends a sentence. Spaces and “>” marks at the start of a line are ignored when measuring the line but are still shown. A block that starts with a small letter can join across a blank line, and a letter that is mostly one-line blocks with a small-letter block treats blank lines as ordinary line breaks. A valid list marker always starts a new part; list items use the same sentence rules, and a line without a marker joins the line above only under the normal line-break rules. A line ending with a joining word also joins across a blank line. Wrapped lines never split a sentence; joined parts may differ between widths. Every part is shown exactly once, in order, in the letter's own words. Nothing is rewritten, shortened or summarized.
- The screen says: “This letter has 8 parts. I will show you one part at a time.” If some pages could not be read, the warning names them on the introduction and on every part.
- Each part has a heading such as “Part 3 of 8”, the letter's words in large text, and a **Help** area only when it applies (at most three lines at a time, with a fixed **More help** button that opens its own Help screen and a **Back to the letter** button). Long parts scroll with large **More** and **Up** buttons; the text is never made smaller.
- Marks above the text are only possible clues: **May ask you to do something**, **Has a 'not' in it. Read with care.**, **Date or time**, **Money**, and **Phone or fax**. A part can have several. The exact words that caused a mark are bold. A missing mark never means nothing is there. **Date or time** also marks forms such as January 5, 12/31, 1/31/27, 5th of January 2027, 31/12/2026 and 01.05.2027 without date help; 3.2.10, 1/2 tablet, Room 1/2 and Step 2/5 get no Date or time mark.
- **Help** shows a full valid date with its weekday and “in 10 days”, “today” or “This day has passed.” only for the four full-date forms with a four-digit year from 2000 to 2099. It does not add or subtract days from a date in the letter; a phrase such as “within 30 days” gets a Date or time mark and no date sum. It gives short meanings using “can mean” for the 35 safe phrase and single-word entries left. The letter's words stay unchanged. Nothing about money is added except the bold amount.
- Under a part that clearly asks for one of these, one general fact line appears and is read with the part: gift cards (Google Play and Steam cards, and Apple, Amazon, Visa and Mastercard cards when the sentence says gift), cryptocurrency, cash to a courier or driver, moving money to a “safe”, “secure” or “protected” account, or letting someone into the computer. Clear warnings against scams get no line. The line uses the same text size as the help, at least 24 px, and grows with the text size setting.
- **Keep this part** can be pressed again to undo. After the last part, **Parts you kept** shows kept parts again, one at a time. If none were kept, that screen is skipped. When **AI fraud check (beta)** is on, its result screen comes next. Then **Could this be a trick?** asks four questions, one per screen, with **Yes**, **No**, **I'm not sure**, **Read it to me**, **Back** and **Skip**. **Back** keeps earlier answers so a wrong press can be changed. If any answer is Yes or I'm not sure, it says to stop for now and ask someone you trust. If all are No, it says it cannot tell if a letter is real and to ask someone if anything feels wrong. Answers are never saved or logged; **Start over** clears them.
- Buttons in fixed places: **Back**, **Read it to me**, **Stop**, **Keep this part**, **Whole letter**, and **Next**. **Whole letter** keeps the letter's line breaks, shows all the text, and highlights the current part, including the right copy when a sentence appears twice. **Read it to me** reads the part number, the marks, the letter's words, the sign line when present, then the help. It is also on the introduction, More help, the trick questions, All done, and Whole letter screens.
- Settings: voice, speed (slower than normal by default), volume, text size, high contrast, repeated-press delay, and **AI fraud check (beta)**. The AI fraud check is off at first. It uses a small AI model on this computer. It can be wrong: it misses some scams and flags some real letters. The app never calls a letter safe, genuine, checked or a scam. Turning it on the first time asks: “This downloads an AI model once (2.5 GB). Your letters are never sent.” with **Download** and **Not now**. Settings then shows the progress, with **Pause**, **Carry on**, **Cancel the download** and **Try again**, and **Remove the AI model** once it is there. Letters can be read the whole time.
- When **AI fraud check (beta)** is on, after the last part and **Parts you kept**, and before **Could this be a trick?**, a screen says whether the AI flagged the letter, did not flag it, could not check it, or is still checking. It never moves the screen or reads aloud by itself. The trick questions still follow every time. Only settings are saved.

### Start it

Requires Windows 11, Node.js, and the project folder. In PowerShell:

```powershell
npm install --omit=optional
npx --no install-electron
npm run get:engine
npm run get:reader
npm start
```

`npm run get:reader` puts the page reader into `vendor/reader`: two files and the English data from the pinned npm packages, checked with SHA-256, and a small helper program built from `helper\letterpause-picture-helper.cs` with the C# compiler that is part of Windows. Without it everything works except paper letters.

`npm run get:engine` puts the AI engine into `vendor/engine`. It downloads two fixed files and checks their SHA-256. Without it everything works except the AI fraud check. `npm start` opens the desktop window.

### Windows installer

```powershell
npm ci
npx --no install-electron
npm run dist:win
```

`npm run dist:win` makes an unsigned build at `dist\Letterpause-Setup-0.1.0-beta.2.exe`. It gets the AI engine and the page reader first. The result is an x64 one-click installer for the current user. It does not need administrator rights, and it creates Start menu and desktop shortcuts.

The signed release is built locally into `dist-signed` with `scripts\electron-builder.signed.js`, which requires signing to succeed. `scripts\sign-release.ps1` checks the local certificate, builds the signed app, AI engine, picture helper, uninstaller, and installer, verifies their signatures, and writes `SHA256SUMS.txt`.

The AI engine is in `resources\engine` and the page reader in `resources\reader`, with their licenses. `app.asar` contains only `src`, `package.json`, and `LICENSE`.

The installer and uninstaller delete only the unused updater copy at `%LOCALAPPDATA%\letterpause-updater\installer.exe`, and remove that folder only when it is empty. Uninstalling also removes the AI model. Installing a newer version keeps the model.

### Privacy and network

- Letters never leave this PC. There is no cloud service, no accounts, no telemetry, and no update check.
- The internet is used for one thing: downloading the AI model, once, from `huggingface.co`, and only after **Download**, **Carry on** or **Try again** is pressed. Like any download, that shows the site the PC's internet address. Redirects are followed only to `huggingface.co` and `hf.co` over HTTPS. The file is used only after its size and SHA-256 match.
- With **AI fraud check (beta)** off, the app makes no connection of any kind and works offline. The app's window blocks all network requests and runs the Electron session offline; only local `file://` pages are allowed.
- With **AI fraud check (beta)** on, the main process gives the whole letter to the AI engine, a second program that comes with Letterpause. The engine listens only on 127.0.0.1, on a free port, and answers only requests that carry a random key made for that start. It runs in offline mode, without its web page and without logs. It starts with the first letter, uses the graphics chip if it can and the processor if not, and stops when the setting is turned off or Letterpause closes, also after a crash. While it runs it uses about 4 to 5 GB of memory.
- The AI model is stored in `%LOCALAPPDATA%\Letterpause\models`. **Remove the AI model** in Settings deletes it.
- The letter is never saved or logged, and the AI reply and result are never saved or logged. Only settings, including the AI fraud check choice, and the AI model stay on disk. While a page is scanned, the picture is in a folder named `letterpause-scan-…` in the Windows temporary folder. The folder is deleted when the page has been read, when scanning is cancelled, or, after a crash, when Letterpause next starts. The pictures of the pages are then kept in memory until the next letter or **Start over**.
- The window uses context isolation, sandbox, Node off, a strict content security policy, sender checks on every IPC call, and blocked navigation, new windows, downloads, and permission requests. The spellchecker is off.
- Letter text is displayed as plain text, never HTML. The letter's own words are kept unchanged.

### Limits

- Files: plain `.txt` files, and JPG or PNG pictures of a printed page in English. PDFs, handwriting, Word files, other languages, reply letters, calendar reminders, and saved letters are not in this version.
- Paper letters: the page is read by Tesseract, in its own process, and a second time by the reader that is part of Windows. A word is marked when Tesseract was unsure or when the two do not agree on a number. Both can make the same mistake, so an unmarked word can still be wrong. A page that is turned or upside down is put right. A page that cannot be read well enough is refused.
- Size: up to 10 pages, 20,000 characters, and 25 MB. Longer input is refused with a message.
- Dates get help only in four full forms with a four-digit year from 2000 to 2099: January 5, 2027; 5 January 2027; 1/5/2027; or 2027-01-05. Two-digit years, missing years, dotted numbers and ranges get no date help. Missing-year forms such as January 5 and 12/31 and two-digit-year forms such as 1/31/27 get a Date or time mark only.
- This app is not legal, medical or financial advice, and it cannot tell if a letter is real. The optional AI fraud check can be wrong: it misses some scams and flags some real letters. The final screen says: “Check this with someone you trust before you pay, sign or send anything. I can't tell if a letter is real.”
- The AI fraud check needs about 3 GB of disk space and works best with 8 GB of memory or more. The engine reads at most 4,096 tokens at once, which is about 2,200 words of ordinary English and fewer when the letter has many numbers. It counts them itself and refuses a longer letter, which gets “could not check”; a letter is never cut. A check stops after 3 minutes, counting the time to start the engine. If the engine stops during a check, it is started once more on the processor.
- An unfinished download does not start again by itself when Letterpause opens. Press **Carry on** in Settings.

### Tests and command line

```powershell
npm test
npm run explain -- <file> --today YYYY-MM-DD
```

- `npm test` uses `node --test` with a fake voice and hidden tests; it opens no visible windows and makes no sound. The AI fraud check tests use a pretend engine and a pretend download server on this PC. They never need the real engine, the model or the internet.
- `npm run explain` prints the parts, marks and help as JSON without opening a window. It requires `--today`.
- Test letters are invented and live under `tests/fixtures/letters`: 46 letters in all (36 kept, plus 10 in new styles). Tests build 2,000 random letters to prove rule 1, wrap every text letter at several widths, compare every part, mark and help line with `expected.json`, and check hand-marked line-break styles, date marks, PDF messages, 60 ordinary sentences with no fraud sign line, and the trick question wording.
- `npx electron tests/helpers/electron-smoke.js` opens a hidden 1280×720 window, checks every part of every readable letter at all five text sizes for clipped controls, tries a blocked network request, and removes its temporary settings folder.

### License and packages

- App license: **AGPL-3.0-only** (see `LICENSE`).
- Runtime package: **pdfjs-dist 6.5.438** — Apache-2.0. Its optional `@napi-rs/canvas` dependency is not installed or used. PDF reading is off, so the installer does not include this package.
- AI engine: `llama-server` from llama.cpp, build b13874 — MIT. Its notices, and those for the other files beside it, are in `third-party` and are copied into `vendor/engine`.
- Page reader: **tesseract.js-core 7.0.0** and **@tesseract.js-data/eng 1.0.0**, which hold Tesseract and its English data — Apache-2.0. The licenses of the libraries inside it are in `third-party\LICENSE-page-reader.txt`.
- AI model: `Qwen3-4B-Thinking-2507-Q4_K_M.gguf`, made by Qwen and converted by Unsloth — Apache-2.0. It is downloaded by the person, not shipped with the app.
- **Electron 45.8.2** — MIT. Its license and Chromium's are installed beside the app.
- Build package: **electron-builder 26.18.0** — MIT. It is not part of the app.
