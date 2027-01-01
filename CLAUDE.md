# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

J.A.R.V.I.S. (shown to the user as **"ella."**, with a female voice; the repo, code and `jarvis.` storage keys keep the old name) is an Iron Man–style voice assistant built as a **static PWA**: vanilla JS, HTML and CSS. There is no build step, no package.json and no backend. It is hosted on GitHub Pages from `main`, at the repo root (`.nojekyll` is present).

- The UI text and JARVIS's spoken replies are in English.
- The owner writes in Romanian and uses an iPad and a Mac.
- `README.md` is the user-facing guide (setup, commands, gestures).

## Commands

```bash
python3 serve.py                      # local server on http://localhost:8765, opens a browser
JARVIS_NO_BROWSER=1 python3 serve.py  # same, without opening a browser (use in headless/CI)
node --check app.js && node --check hands.js   # syntax check: the only "lint" there is
```

- There is no test suite in the repo. Verify changes by driving the page with Playwright (Chromium is preinstalled in cloud sessions).
- Mock external APIs with `page.route`: Gemini (`generativelanguage.googleapis.com`), ElevenLabs, Open-Meteo. The cloud network usually blocks them.
- Use a fake camera via `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`.
- `serve.py` overrides MIME types for `.wasm`, `.mjs` and `.webmanifest`. Older Pythons (macOS system Python) serve them wrong, and Safari then refuses the module and the WebAssembly. Keep this if you touch the server.

## Deploying changes

- Pushing to `main` publishes the site.
- **On every change, bump `CACHE` in `sw.js`** (`jarvis-vX.Y.Z`). The service worker is network-first, but installed PWAs on iOS only pick up new files after the cache name changes.
- Add new shell files to `SHELL` in `sw.js`.
- Commit as `megaisagod-gif <megaisagod-gif@users.noreply.github.com>`. The repo is public, so never commit the owner's real email or any API key.

## Architecture

`index.html` loads `app.js`, then `hands.js`, as **classic scripts sharing one global scope**. `hands.js` calls many globals defined in `app.js`:
- `$`, `store`, `say`, `toast`, `pick`, `sfx`
- `showTab`, `sideTab`, `talk`, `silence`, `stopParty`
- `THEMES`, `applyTheme`, `theme`
- `handle`, `active`, `visionOn`, `stopVision`

Keep that load order. Also beware of temporal-dead-zone errors: shared mutable state is declared near the top of `app.js` for this reason.

### app.js

`app.js` is organised in `// ---…--- section` blocks.

**Settings:** stored through `store` in `localStorage`, under the `jarvis.` prefix. `cfg` getters read them. API keys (Gemini, ElevenLabs) live only there; they are entered in the Settings dialog, never in code.

**Command flow: `handle(raw)`**
1. Strips a leading "Jarvis".
2. Tries local intents in a fixed order:
   1. stop
   2. `funCommand` / `handCommand`
   3. time, date, timer, weather
   4. open site / YouTube / Google
   5. news
   6. `workshopCommand`
   7. help, forget
3. Only then falls back to `askAI`.

New voice commands go in this chain before `askAI`. Check that their regexes don't swallow normal questions; the theme regex, for example, is guarded so that "what color should the red wire be" still reaches Gemini.

**Gemini:**
- `gemini()` streams `:streamGenerateContent?alt=sse`.
- It retries transient errors and walks a model fallback chain (`modelChain()`).
- It drops `thinkingConfig` if a model rejects it.
- `systemPrompt()` defines the persona and the Workshop and Vision context.
- Replies can carry device-action tags that JARVIS parses and executes, then strips before speaking: `[[open: url]]` and `[[timer: SECONDS | label]]`.
- Code blocks are rendered on screen and not spoken.

**Voice:** `speak()` routes to ElevenLabs, played through a WebAudio `AudioContext` (which also feeds the reactor visualiser), or to `speechSynthesis` as fallback.
- iOS requires the audio context to be unlocked on the first user gesture (`unlockAudio`).
- Speech recognition uses `webkitSpeechRecognition` with an optional "Jarvis" wake word (`WAKE` regex).

**Modes:**
- **Workshop:** build projects stored in `localStorage`. Gemini returns a JSON plan; steps are navigated by voice.
- **Vision:** a camera frame is attached to every `askAI` call while it is on.

**Theming:** colours are CSS variables `--c` / `--c-hi` holding RGB triplets (`"124, 58, 237"`), used as `rgba(var(--c), a)`. Each entry in `THEMES` also has a `mode` (`light` for Lumen, the default; otherwise `dark`). `applyTheme()` sets `<html data-mode>`, the CSS vars and the JS `theme` object, which canvas drawing reads, so it must update all three.

**Stage:** the screen shows only the orb, the reply card and the action buttons.
- The orb (`#orbViz`) is a canvas blob: each state is a target shape that the blob eases toward.
- The reply card (`#reply`) mirrors the latest exchange from `#log` through a MutationObserver.
- `#commsPanel` (History) and `#workshopPanel` are sheets opened by `openSheet()`. `showTab("workshop")` opens the workshop sheet; `showTab` with any other tab closes the sheets.
- `#intelPanel` is kept off-screen because the weather, timers and sources code still writes into it.
- Motion is shape morphing (border-radius / clip-path transitions) rather than spinning or sliding.

**Cloud listening:** where built-in speech recognition doesn't work (Opera/Opera GX, Brave, Firefox, or after a `network` error), `talk()` calls `cloudListen()`.
- It records with MediaRecorder and stops on silence.
- It converts the audio to 16 kHz WAV, then transcribes with ElevenLabs Speech to Text, falling back to Gemini.

### hands.js

Gesture control on top of MediaPipe Hand Landmarker.

- **Vendored engine:** the library, wasm and model are in the repo, so nothing comes from a CDN:
  - `vendor/mediapipe/vision_bundle_esm.js`: the ESM bundle from `@mediapipe/tasks-vision@1.4.0`, renamed `.js` so that it gets a JS MIME type everywhere;
  - `vendor/mediapipe/wasm/`: the wasm engine;
  - `models/hand_landmarker.task`: the hand model.
- **Loading:** the engine is loaded with a dynamic `import()` the first time hand control starts. Delegate is GPU, with a CPU fallback.
- **Layers:**
  - `classifyHand()` is pure: 3D joint angles on world landmarks, with pinch hysteresis from the per-user calibration in `jarvis.handCal`.
  - `processHand(world, image, now)` is the decision layer, kept separate from the camera loop so that synthetic landmarks can drive it in tests. It does a 5-frame majority vote, One Euro cursor smoothing, look-back pinch taps, drag-scroll, swipes and hold gestures (`HOLDS`).
- **Shared camera:** hand control uses the front camera and VISION uses the back one. Starting either stops the other.

### ar.html (AR lab)

A standalone, Romanian-language, hand-controlled Three.js AR panel, opened from the AR button or by saying "open AR". It is an ES-module page, independent of `app.js`, and loads three.js and MediaPipe from jsDelivr (not the vendored engine).
- It shares the app's `localStorage` settings: `jarvis.key` (Gemini), `jarvis.elKey` (ElevenLabs) and `jarvis.model`. Its own state uses the `jarvis-` prefix (dash).
- Visual questions ("ce e asta?") attach a camera frame for object recognition.
- Replies are spoken with ElevenLabs (the Jessica voice), with `speechSynthesis` as fallback.
- Test hooks are exported on `window.__t`.

## Local-only files

`ar/` (standalone AR panel HTML files the owner runs locally in Opera GX) is excluded through `.git/info/exclude`. The owner does **not** want it public, so never commit or push it.
