# Archive: not part of the v9 LocalForm AI render

These files were moved out of the render directory during the #26 cleanup
because they are unrelated to the v9 cut or no longer run. Kept for
reference; nothing here is read by `src/index9.ts`.

- `rec.mjs`–`rec7.mjs`: Playwright captures for a posture/exercise demo
  (`http://localhost:8765/app/`, `posture-guard` localStorage), not LocalForm AI.
- `sf.mjs`, `sf2.mjs`: captures of the SF Promises site
  (`https://arii.github.io/sf-promises/`), not LocalForm AI.
- `index2.ts`: imports `./sample`, which does not exist.
- `index_v62.ts`: imports `./sample_v62try`, which does not exist.
- `tr.py`: transcribes `public/a/*.wav`, which is not checked in.
- `tr2.py`: transcribes the absolute path
  `/downloads/speech-20261130-024745-29eb9d0c.wav`, outside the repo.
- `formai-v5-narration-plan.txt`, `formai-v8-plan-and-copy.txt`: narration
  plans for older cuts, superseded by the v9 captions in
  `../src/fwords8c.json`.
