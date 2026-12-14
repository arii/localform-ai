# LocalForm AI — Chrome Extension Suite (Manifest V3)

LocalForm AI is a Chrome side panel that fills web forms from facts you saved, shows each suggestion for you to accept, edit or reject, and learns from the corrections you make. Facts come from sources you choose, and nothing is saved to your vault until you approve it.

How a first run goes: add a few facts (name, email, phone), open a form, press Auto-Fill, review the suggestions, then submit. Yes/no answers such as work authorization or sponsorship stay marked Unverified until you confirm that answer, and answers the vault cannot support are left empty. Watch that flow in the [v9 launch demo](https://youtu.be/liAf86oV9n0) (fixture data only; sources: [`video/remotion-v9/`](video/remotion-v9/)).

Privacy: by default the model runs on your device through Chrome's built-in Gemini Nano APIs. Fetching source pages and the optional Google Drive import use the network. Optional Firebase AI Logic configuration (see the hybrid mode section) can send prompt text to a cloud model, so read that section before enabling it.

How it improves: after you submit, it records per field whether you kept, edited or cleared the fill (never the values). A learned rule is used only after you confirm it or three submissions agree.

## Developer smoke test (about five minutes)

For the automated Chromium smoke test, run `npm ci`, `npx playwright install chromium`,
then `npm run test:e2e`. It builds and loads the unpacked extension, serves a local
form, and checks vault persistence, form filling, and behavior without the Prompt API.

1. `npm run build` — validates the manifest and referenced assets, writes the ready-to-load extension to `dist/` and packages `dist/localform-ai-extension.zip`.
2. Load `dist/` into a supported desktop Chrome (see **Loading into Google Chrome** below). Prompt API support and model readiness are separate: eligible devices may still need to download Gemini Nano before local inference works.
3. Serve the test fixtures over HTTP (fill outcomes only record on real hostnames, not `file://`): `python3 -m http.server 8000` from the repo root, then open `http://localhost:8000/tests/fixtures/greenhouse-form.html`.
4. Open the LocalForm AI side panel, press **Start observing localhost**, and add 3 vault facts (for example your name, email and phone number).
5. Fill the form, edit one filled field to a corrected value, then submit. The Fill tab records the outcome: `Last fill: N kept, M edited, K cleared`.
6. In the Learned section, press **Confirm** on the new quarantined mapping and fill the form again: the corrected value is used and the kept-rate over recent fills goes up.

### Web-first sidepanel harness (no extension install)

To run the side panel next to `tests/fixtures/greenhouse-form.html` in a plain Chrome tab without loading the MV3 extension:

1. Run `npm run harness` (serves `http://127.0.0.1:4173/`, or pass `PORT=4174`).
2. Open `http://127.0.0.1:4173/` — the fixture form sits on the left and the real `extension/sidepanel.html` sits on the right, backed by a harness-only `localStorage` shim in `harness/chrome-shim.js`.
3. Run the same vault → observe → Auto-Fill → edit & submit → Confirm mapping → Reload Form → refill loop directly in the tab (use **Reset Storage** to clear harness state).
4. `npm run test:e2e` verifies both the unpacked MV3 extension and this web harness end-to-end.

---

## Architecture & Phases

1. **Phase 1: Built-in AI Readiness & Model Manager**
   - Detects `LanguageModel`, `Summarizer`, and `Writer` APIs.
   - Monitors Gemini Nano weight downloads with live progress callbacks.
   - Built-in diagnostic sandbox for testing local prompts.

2. **Phase 2: Form-Export (v1)**
   - Scans DOM across inputs, textareas, selects, and contenteditable elements.
   - Resolves human-readable labels via waterfall: `aria-labelledby` → `aria-label` → `<label for="...">` → wrapping `<label>` → `placeholder` → container text → `name`/`id`.
   - Coalesces radio groups and extracts constraints.
   - One-click export to portable JSON schema.

3. **Phase 3: Form-Import (v1)**
   - Upload any exported JSON schema file.
   - Bypasses React/Vue synthetic event suppression via native property setters (`prototypeSetter.call(el, value)`).
   - Generates execution summary (filled count, skipped, and failure diagnostics).

4. **Phase 4: Form-Export++ (v2)**
   - Enriches exported schemas with page URL, title, meta description, and heading hierarchy.
   - Generates on-device page digests using Chrome's native `Summarizer` API.
   - Inactive/ambiguous fields receive inferred semantic categories (`identity.full_name`, `contact.email`, etc.).

5. **Phase 5: User-Context Vault**
   - Local on-device personal profile and custom knowledge facts (`chrome.storage.local`).
   - Categorization (`identity`, `contact`, `location`, `professional`, `social`, `preferences`, `custom`).
   - Real-time search, category filtering, inline editing, and JSON export/import backup.

6. **Phase 6: Form-Import++ (Autonomous 1-Click Auto-Fill)**
   - Fast deterministic pass (matching `autocomplete` standard tokens and aliases).
   - Fills matching short fields from the saved vault without a model. For long-form fields with no matching saved answer, the available model drafts one answer at a time for you to review.
   - Populates page forms and applies visual confidence outlines (green $\ge 80\%$, amber $< 80\%$).

7. **Phase 7: Observer (Knowledge Collector & Diff Approval Queue)**
   - **Active snapshot**: Captures filled form fields and page text on demand.
   - **Passive submit observer**: Detects form submissions and compares values against the vault. Turn it on per site with the **Start observing <site>** button (it becomes **Stop observing <site>**).
   - Zero silent overwrites: presents proposed updates in the **Review & Merge Queue** with approve/discard actions and toolbar badge counters.
   - **Learn from my sources**: add your website, GitHub, public LinkedIn page or portfolio URLs (kept in `profileSources`), paste resume text or load a `.txt`/`.md`/`.html`/`.json` file (PDFs are not parsed; paste their text), optionally follow profile links one level (max 5 pages), then press **Learn from all**. Text is split into chunks, each chunk gets a fresh on-device session with a schema-constrained prompt asking for every distinct fact, and results go to the Review & Merge Queue only. The same pipeline backs **Learn from this page** on the active tab. Paste, file and Drive inputs sit in a collapsed section of the card.
   - **Correction learning**: repeated approved corrections for the same field label become alias proposals in a "Learned" section (on-device, aliases only, verified before promotion).
   - **Fill outcomes**: on allowlisted domains, submitting a filled form records per field whether it was kept, edited or cleared (never the values). The Fill tab shows `Last fill: N kept, M edited, K cleared` and the kept-rate over the last 20 fills.
   - **Learned mappings**: when you correct a fill to another vault entry's value, the field is remembered as a quarantined mapping. It is only used after 3 agreeing submissions (you keep or re-enter that entry) or your Confirm click, and the first time you overwrite it, it is deleted. The Learned section lists aliases and mappings in one flat list with Delete (and Confirm for unconfirmed rows). Never stores values.
   - **Prompt guidance**: on the AI Model tab (inside the collapsed **Prompt tuning (advanced)** card, together with **Test a prompt**; all prompt cards stay hidden until the Prompt model is ready), add global or per-prompt guidance (max 800 characters each). It is inserted into every on-device prompt (profile extraction, form answers, target context, ask, system) under a "User guidance" heading, always before the format instructions, so it cannot replace the output schema. **Revert last** undoes the latest edit (20-step history). **Suggest improvements** asks the on-device model for guidance lines based on fill outcomes and approve/discard counts; each suggestion is checked (known prompt id, short, no URLs, emails, phone numbers or vault values) and only applied when you press Accept.

   - **Import from Google Drive**: in the same card, pick Google Docs, `.txt`, `.md`, `.html` or `.json` files (500KB max each, 5 per run). Their text is added to the text box and then follows the same path as pasted text into the Review & Merge Queue. Read-only (`drive.readonly`); nothing is written to Drive or the vault. The button is disabled until a Google OAuth client is configured (below).
   - **Model status**: once all three on-device models are available the download button and progress rows give way to one ready line. The raw status JSON is under **How it works and diagnostics**. When shown, **Open chrome://on-device-internals** is a separate button above that section.
   - **Ask**: on the AI Model tab, type any question and the on-device model answers using only the sources you tick: the current page, other open tabs (each ticked individually; tabs the browser does not let the extension read are counted in one muted line, and raw or empty tab titles fall back to the site name), relevant vault facts (keyword ranked, sensitive entries never included) and the captured target context (shown only once one is captured). Output streams and can be stopped. **Save answer as fact** sends the answer to the Review & Merge Queue; Ask never writes to the vault.

---

## Firebase AI Logic hybrid mode (#BuildHybridAI)

Model inference runs on-device by default via Chrome's built-in Gemini Nano APIs. Source fetching and optional Drive features still use their own network connections. As an optional hybrid mode (built during the November 2026 #BuildHybridAI hackathon), the extension routes prompts through Firebase AI Logic. On-device Gemini Nano is the default and the only path unless you turn on "Allow cloud AI" in the AI Model tab. Cloud is never an automatic fallback: with the option off, a prompt that cannot run on-device stops with a message and nothing is sent.



- Setup: copy `extension/lib/firebase-config.example.js` to `extension/lib/firebase-config.js` (gitignored), fill in your own Firebase project's web config, then `npm run build` (this also bundles the vendored Firebase SDK). Full setup steps: `extension/lib/firebase-config.example.js`.
- App Check: the build supports only the Firebase web debug-token flow. With `appCheckDebugToken` set in your local `firebase-config.js`, `lib/hybrid-session.js` sets the token and calls `initializeAppCheck` with a custom provider that refuses to attest on its own (an extension cannot load the reCAPTCHA scripts a real provider needs), so the SDK sends your debug token. Without a debug token App Check is off (`appCheckActive` is false) and a cloud request may be rejected if your Firebase project enforces App Check for AI Logic. This path is covered by unit and SDK contract tests and by one manual run: on 2026-11-29 a private build with the lab project's config completed the debug-token exchange and returned one cloud draft for a single fictional test page. That is one fixture, not a systematic test, and it does not show that answers are inferred from context (see the limits below). Keep the debug token on your machine and never commit it. On-device inference does not call the cloud API and is unaffected.
- When this config is present the AI Model tab shows the "Allow cloud AI" option, which is off by default. The hybrid status line says whether cloud is on because you chose it. Without the config file the extension behaves exactly as before: built-in APIs only, no keys, no cloud calls.

### For reviewers and judges

Setup and requirements:

- **Installable without any config:** `npm install && npm run build`, then load `dist/` unpacked (steps below). This build has no Firebase config, no keys and no cloud calls. It uses Chrome's built-in Gemini Nano only. When Gemini Nano is unavailable, the AI Model badge shows "AI Unavailable". Auto-Fill still fills fields that match saved facts and reports a model error if it tries to draft an answer; nothing is sent anywhere.
- **Optional cloud setup.** The cloud path uses your own Firebase project and config; the lab project's web config and App Check debug token are not in the repository. To use the Firebase AI Logic path, create a Firebase project with AI Logic enabled, copy `extension/lib/firebase-config.example.js` to `extension/lib/firebase-config.js`, fill in your own web config (and optionally your own App Check debug token), then rebuild. Do not commit that file. Billing depends on your provider and models; see https://firebase.google.com/docs/ai-logic/pricing.
- **Cloud is opt-in, then asks every time.** Cloud requests happen only when you turn on "Allow cloud AI" in the AI Model tab (stored locally, off by default). Even then, drafting an essay answer shows a notice and waits for "Send and draft". The notice names what leaves the device: an excerpt of the page text (up to 2500 characters), the question, and the vault facts used. Each cloud response is capped at 4096 output tokens. The only request made before that choice is the App Check token exchange, which carries no page text or prompt. If one essay field fails, the drafts for the other fields are still shown.
- **Answer guard.** Drafted sentences about the organization or the user are kept only if their words overlap the page text or the saved vault. First-person sentences must be covered by a single vault line, and "we/our/us" sentences are dropped. Every draft is shown for review and is filled only after you accept it.

---

## Building the Extension

No website or web simulator required. Everything builds directly from the command line:

```bash
# Syntax verification & build into dist/
npm run check

# Direct developer build (uses local extension/lib/firebase-config.js if present)
npm run build

# Config-free distributable preview package (excludes local firebase-config.js & dotfiles)
npm run build:preview

# Offline fill-accuracy eval (writes eval/last-run.json)
npm run eval
```

`npm run eval` runs the shared matcher over the Ashby, Greenhouse and Lever fixtures plus synthetic ambiguous (billing vs shipping), mismatched-control, multi-step and abstain fixtures against a sample vault (`eval/eval-vault.json`). It scores correct fill, wrong fill, correct abstain and wrong abstain, and prints accuracy per fixture, per case type and in total. It makes no network or model calls. `npm test` fails if accuracy drops below the committed `eval/last-run.json`; after an intended improvement, rerun `npm run eval` and commit the new file.

`npm run build` validates `manifest.json`, checks all referenced scripts and icons, outputs the ready-to-load developer extension in `dist/`, and packages `dist/localform-ai-extension.zip` using Node's built-in `zlib` (no Python or external `zip` binary required; fails loudly on error).

### Distributable preview package (for sharing / GitHub Releases)

Use `npm run build:preview` whenever producing a shareable artifact. Unlike `npm run build`, preview mode deliberately excludes `extension/lib/firebase-config.js` (and dotfiles / `*.local.*` / backup files), always substitutes the clean `extension/lib/firebase-config.example.js` template, and fails if `manifest.json` or any referenced asset is missing from the archive root.

- **Outputs:** `dist/preview/unpacked/` and `dist/preview/localform-ai-v<version>-preview.zip` (version taken from `extension/manifest.json`).
- **Owner verification before publishing:**
  1. Run `npm ci && npm run build:preview` from a clean checkout.
  2. Inspect the archive file list (`python3 -m zipfile -l dist/preview/localform-ai-v<version>-preview.zip` or `unzip -l`) and confirm `manifest.json` is at the archive root and no local config or debug token is present.
  3. Unzip to a fresh folder and load it unpacked in `chrome://extensions` for a quick deterministic-fill smoke check.
- **Manual publication:** Create a GitHub Release tagged `v<version>` (or `v<version>-preview.N`) and attach `dist/preview/localform-ai-v<version>-preview.zip`.
- **Preview install:** Download and unzip the release archive, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder containing `manifest.json`.
- **Still private / experimental:** Local Firebase web configs and App Check debug tokens (developer-only, never packaged), Google Drive OAuth setup for external users (unverified Testing-mode client), and Chrome Web Store publishing.

---

## Loading into Google Chrome

1. Use an up-to-date **desktop Google Chrome**. The Prompt API is stable for extensions from **Chrome 138**; the web-page API has a separate Chrome 148 baseline. No experimental flags are required for the stable extension Prompt API. Writer is still a developer-trial API and may be unavailable even when Prompt works.
2. Run `npm install` and `npm run build` from the repository root. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select `dist/`. Load the built directory, not the source `extension/`, so the optional Firebase SDK bundle is present.
3. Open the **LocalForm AI Side Panel**, then the **AI Model** tab. Check each model separately:
   - `available`: ready for local use.
   - `downloadable` or `downloading`: click **Download models** if the download has not started, then wait for completion. Initial download needs a user click and an unmetered connection. API support alone does not mean the model has downloaded.
   - `unavailable`: Chrome cannot use that model with the current device/options. This does not identify the exact cause. Check `chrome://on-device-internals` for model status and logs; do not bypass hardware requirements.
4. For Gemini Nano, Chrome currently requires Windows 10/11, macOS 13+, Linux, or a supported Chromebook Plus; at least **22 GB free** on the Chrome-profile volume; and either **more than 4 GB GPU VRAM** or **16 GB RAM with at least 4 CPU cores**. Mobile Chrome and non-Plus Chromebooks are not supported. Chrome removes the model if free space falls below 10 GB after download, so a later download may be needed. Initial download needs network access; local model inference after download does not. Other extension features can still use the network.

Optional Firebase hybrid mode needs its own configuration and cloud connection. A successful cloud request does not prove Gemini Nano is available locally, and a model initialization failure does not establish cloud reliance.

Requirements checked against Chrome's [Prompt API documentation](https://developer.chrome.com/docs/ai/prompt-api) and [model-download guidance](https://developer.chrome.com/docs/ai/inform-users-of-model-download). Model availability also depends on the requested language/options. Other built-in APIs have their own [release status](https://developer.chrome.com/docs/ai/built-in-apis).

---

## Directory Structure

```text
localform-ai/
├── package.json               # Build and syntax test scripts
├── eval/                      # Offline fill-accuracy eval (run-eval.mjs, eval-vault.json, last-run.json)
├── scripts/
│   └── build.mjs             # Validation, asset packaging, and zip builder
├── extension/                 # Source extension files (Manifest V3)
│   ├── manifest.json         # Extension manifest
│   ├── service-worker.js     # Background worker, badge updates, observation relay
│   ├── content-script.js     # DOM scanner, React-safe hydrator, submit observer
│   ├── sidepanel.html        # Clean tabbed Side Panel UI
│   ├── sidepanel.css         # Modern dark theme styles
│   ├── sidepanel.js          # Controller connecting Prompt & Summarizer APIs
│   └── icons/
│       ├── icon16.png
│       ├── icon48.png
│       └── icon128.png
├── dist/                     # Built and validated unpacked extension + zip
└── technical_specs.md        # Complete PRD and technical design document
```

## Google Drive import setup

Drive import uses `chrome.identity.getAuthToken`, which reads the client from `oauth2.client_id` in `extension/manifest.json`. The repo ships the placeholder `YOUR_CLIENT_ID.apps.googleusercontent.com`, which the extension treats as unset (the Drive button stays disabled). To enable it, reuse your existing Chrome OAuth client or create one:

1. In Google Cloud Console, open the project that owns the client and enable the **Google Drive API** (APIs & Services, Library).
2. Under APIs & Services, Credentials, create (or reuse) an OAuth client of type **Chrome Extension** and set its **Item ID** to this extension's ID (shown at `chrome://extensions`). Load the extension with a stable ID, for example by adding a `key` to the manifest, so the ID does not change between installs.
3. On the OAuth consent screen, add the `https://www.googleapis.com/auth/drive.readonly` scope. While the app is in Testing, add your Google account under **Test users**.
4. Put the client ID in `oauth2.client_id` in `extension/manifest.json` and rebuild with `npm run check`.

An OAuth client of type Web or Desktop will not work with `getAuthToken`; it must be the Chrome Extension type bound to the extension ID.

## License

The MIT license in `LICENSE` covers this repository. The extension was originally developed inside the larger arii/remote-server repository; that repository's other contents are not part of this license grant. Third-party dependencies keep their own licenses.
