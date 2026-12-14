# Formai v9 demo video - Remotion source

The cut on YouTube at https://youtu.be/liAf86oV9n0. Narrator voice is Aoede
(Gemini TTS). Render from a clean checkout of this repo:

```bash
cd video/remotion-v9
npm ci
npx remotion render src/index9.ts Formai out/formai-v9.mp4
```

Verified 2026-12-14: 1048 frames, ~3 MB mp4. No network access beyond npm
is needed; `public/` footage, captions and audio are checked in.

## Asset map (what the v9 composition actually uses)

| File | Role |
|---|---|
| `src/index9.ts` | Entry point, registers the `Formai` composition |
| `src/formai9.tsx` | Scenes, captions, footage layout (25 fps, 41.9 s) |
| `src/fwords8c.json` | Word timings for the caption track (faster-whisper output) |
| `public/fa8.wav` | Final narration mix |
| `public/v/fui.mp4`, `public/v/oe.mp4` | Live UI footage (muted, framed into scenes) |
| `public/ff/cloud.png`, `public/ff/consent.png` | Still panels for the cloud/consent scenes |

Older compositions (`formai.tsx`, `formai8.tsx`, `index*.ts`) and caption
sets (`fwords*.json`, `words.json`) are kept for reference; only the files
above affect the v9 render. Unrelated capture scripts and broken entries
live in [`archive/`](archive/README.md), not in the render path.

## Regenerating footage and captions with fictional inputs

The checked-in footage shows the extension filling a fixture form with a
fictional identity. To re-capture it (never use real accounts, vaults, or
forms for footage):

```bash
# From the repo root: build the unpacked extension first.
npm run build
cd video/remotion-v9
node capture-formai-footage.mjs --out out/capture
```

The script loads `dist/` into Chromium via Playwright, serves the repo's
own fixtures over localhost, adds only the fictional Fiona Example vault
(`Fiona Example`, `fiona@example.test`, `555-0100`, …), runs Auto-Fill on
`tests/fixtures/mv3-form.html`, and saves page video plus panel/form
screenshots under the output dir. Verified 2026-12-14: "Filled 4 of 6
fields" (the essay field needs on-device AI, unavailable headless, and
stays empty by design).

Captions: play the new narration clip and run faster-whisper with word
timings, then point `formai9.tsx` at the new `fwords*.json`:

```bash
python3 - <<'EOF'
from faster_whisper import WhisperModel
import json
m = WhisperModel("base.en", compute_type="int8")
segs, _ = m.transcribe("my-narration.wav", word_timestamps=True)
ws = [{"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2)}
      for s in segs for w in s.words]
json.dump(ws, open("src/fwords-new.json", "w"))
EOF
```

## What the v9 cut shows (and what it does not)

Shown with real UI footage: vault facts, one-click Auto-Fill of atomic
fields, per-field review, the unverified-answer treatment for
work-authorization questions, and the empty essay held for on-device AI.
Available in the product but not in this cut: observer learning, Drive
import/sync, Ask, and the Firebase cloud fallback (opt-in, off by default).
The narration and captions describe only shipped behavior.
