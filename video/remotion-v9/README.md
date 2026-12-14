# LocalForm AI launch demo (v9)

[Watch the published cut](https://youtu.be/liAf86oV9n0). This directory contains the inputs for a local recreation of that cut. The render does not call a model or need credentials.

## Render from a clean checkout

With Node.js 24 and npm, run from the repository root:

```sh
cd video/remotion-v9
npm ci
npx remotion render src/index9.ts Formai out/formai-v9.mp4
```

The first run may download Remotion's browser. Expect a 1280 × 720 MP4 at 25 fps, about 42 seconds long, with narration and burned-in captions. Check the opener, a form scene, and the end card. The render uses the lockfile and checked-in assets; it does not need the extension build or a recording session.

## Asset map

| Path (relative to this directory) | Role in v9 |
| --- | --- |
| `src/index9.ts` | Registers the `Formai` composition. |
| `src/formai9.tsx` | Scene order, footage offsets and crops, and word highlighting. |
| `public/ff/cloud.png` | Still in the opening scene. |
| `public/v/oe.mp4` | Form and extension footage in the middle scenes. |
| `public/fa8.wav` | Final narration; reuse it as-is for the published cut. |
| `src/fwords8c.json` | Word timings for that narration (`w` = word, `s` = start seconds, `e` = end seconds). |

Other assets and older composition sources are historical references, not inputs required for the v9 render. The unrelated BackUp and SF Promises recording scripts and unusable legacy entry points were removed.

## Record fresh, fictional footage

From the repository root, use the existing MV3 browser check to record real extension pages against a loopback-only form. Use a disposable checkout and leave Firebase and Google Drive unconfigured.

```sh
npm ci
npx playwright install chromium
LOCALFORM_RECORD_DEMO=1 npm run test:e2e -- --grep 'fills from a persisted vault'
```

Find `vault-and-autofill.webm` and `fictional-form.webm` under the matching `test-results/*/demo/` directory. The check enters fictional facts, reloads the vault, fills the local [MV3 form fixture](../../tests/fixtures/mv3-form.html), and checks that the essay remains blank and no external HTTP requests occur. It records the extension UI as its own page and the form as a second clip, not Chrome's docked side panel. To record the docked layout instead, follow the [unpacked first-run guide](../../README.md#start-here-5-minute-preview-first-run-no-model-or-cloud-config-required) in a fresh desktop Chrome profile, use the same fictional form and facts, and record the browser window with your screen recorder.

Keep new takes as separate files. To edit a new cut, trim and frame the new footage, then adjust the clip offsets and crops in `src/formai9.tsx`; do not overwrite the published cut's inputs without review. Do not record real form submissions, personal vaults, credentials, or paid/cloud model calls.

## Regenerate captions for a new take

Reuse `src/fwords8c.json` when the narration is unchanged. If the script changes, record new narration locally using fictional inputs. In a waveform editor, play the new WAV from time zero and mark each spoken word's start and end to the nearest hundredth of a second. Transcribe in speaking order (including punctuation on the preceding word), and export a JSON array in this format:

```json
[{ "w": "Example.", "s": 0.15, "e": 0.60 }]
```

Use nondecreasing start times and end times no earlier than their starts. Point the new composition at the new WAV and timing file, adjust the scene timeline to match, and review a local render for caption sync. This manual path needs no transcription service.

## Shown vs. optional

The published v9 shows filling basics from a saved profile, a cloud-consent prompt, reviewing cloud-assisted draft answers, and accepting a draft into the form. The offline recording command demonstrates deterministic filling and the unavailable-model case, not the cloud sequence. Optional on-device drafting, Drive import/sync, and other extraction or learning workflows are available separately in the [extension guide](../../README.md); they are not demonstrated in the v9 cut.
