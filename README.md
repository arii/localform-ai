# LocalForm AI

I fill web forms from facts you saved in my vault. I show every suggestion so you can accept, edit, or reject it, and I never save anything to the vault until you approve it.

I keep your data on your device: the model runs locally through Chrome's built-in AI, and nothing leaves your machine unless you switch on an optional cloud or Drive feature, which always asks first. I learn only from what you approve: after you submit a form I record whether you kept, edited, or cleared each fill (never the values), and I use a learned rule only after you confirm it or three submissions agree.

![LocalForm AI asking permission before sending form context to the optional cloud service](video/remotion-v9/public/ff/consent.png)

Watch the [launch demo](https://youtu.be/liAf86oV9n0); the [v9 render and capture guide](video/remotion-v9/README.md) covers the demo pipeline.

## Start here

You need desktop Google Chrome and Node.js. Filling short fields from saved facts needs no model download or Google sign-in. For on-device drafting and extraction, you also need [Gemini Nano in desktop Chrome](#on-device-ai-optional).

1. Install and build (verified with `npm ci` and `npm run check`):
   ```bash
   npm ci && npm run check
   ```
   This writes the loadable extension to `dist/`.
2. Open `chrome://extensions`, turn on Developer mode, click Load unpacked, and select `dist/`.
3. Serve a practice form and open it (fill outcomes only record on real hostnames, not `file://`):
   ```bash
   python3 -m http.server 8000 --directory tests/fixtures
   ```
   Then open `http://localhost:8000/greenhouse-form.html`.
4. Open the LocalForm AI side panel, add a few fictional facts in Vault (for example `Alex Rivera`, `alex@example.com`, `555-0142`), and press Auto-Fill. Short fields that match your vault fill at once with no model; without a ready model the AI badge reads AI Unavailable, long-form fields stay blank with a note, and nothing is sent anywhere.
5. Submit the practice form to see learning: the Fill tab reports how many fills you kept, edited, or cleared, and the Learned section holds corrections for you to confirm.

## What runs where

Unpacked `dist/` in desktop Chrome is the real extension. Deterministic fill needs nothing else; essays and extraction need on-device Gemini Nano (Chrome 138+ desktop), which the AI Model tab reports as available, downloadable, or unavailable. `npm run harness` serves a web-first simulator at `http://127.0.0.1:4173/` for UI testing without installing the extension (use Reset Storage to clear). `npm run test:e2e` builds, then runs Playwright Chromium against the unpacked extension and the simulator; it needs `npx playwright install chromium`.

## On-device AI (optional)

Only needed for essay drafting, source extraction, or Ask. I report each model in the AI Model tab as `available`, `downloadable`, `downloading`, or `unavailable`; a downloadable model needs your click and an unmetered connection, and an unavailable one means checking `chrome://on-device-internals` for device status. You need desktop Chrome 138 or newer, and Writer is still a developer-trial API so it may be missing even when Prompt works. The machine needs 22 GB free on the Chrome profile volume and either more than 4 GB GPU VRAM or 16 GB RAM with at least 4 CPU cores; a successful cloud request does not prove Gemini Nano is available locally.

## Cloud hybrid mode (optional)

Off by default and never an automatic fallback: with it off, a prompt that cannot run on-device stops with a message and nothing is sent. To enable it, copy `extension/lib/firebase-config.example.js` to `extension/lib/firebase-config.js` (gitignored, never commit it), fill in your own Firebase project, and rebuild; full setup notes live in the example file. Turning on Allow cloud AI still asks before every send, naming what leaves the device (a page excerpt up to 2500 characters, the question, the vault facts used), and each response is capped at 4096 output tokens. Every draft fills only after you accept it.

## Building and checking

```bash
npm run check          # syntax check + build into dist/
npm run build:preview  # shareable artifact without local config
npm run eval           # offline fill-accuracy eval, writes eval/last-run.json
npm test               # unit tests, including the raw matcher baseline
npm run test:e2e       # packaged Chromium tests against the unpacked extension
```

`npm run build` validates `manifest.json`, checks referenced scripts and icons, writes `dist/`, and packages `dist/localform-ai-extension.zip`. For a shareable preview, run `npm ci && npm run build:preview` from a clean checkout, inspect the archive (`manifest.json` at the archive root, no local config or debug token), unzip to a fresh folder, and load it unpacked for a smoke check. Publish by attaching `dist/preview/localform-ai-v<version>-preview.zip` (version from `extension/manifest.json`) to a GitHub Release.

## Drive and backup (optional)

JSON backup in Vault stays on your machine. Google Drive source import reads files you pick (read-only) into the paste box for review, and Vault sync keeps a merged copy of your vault in your Drive app folder; pending unapproved items are never uploaded. Drive needs your own OAuth client while Google's consent screen is in Testing mode, and the UI names each failure instead of failing silently.

## License

The MIT license in LICENSE covers this repository. The extension was originally developed inside the larger arii/remote-server repository; that repository's other contents are not part of this license grant. Third-party dependencies keep their own licenses.
