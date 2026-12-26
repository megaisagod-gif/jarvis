# J.A.R.V.I.S. v2

Voice assistant powered by Google Gemini, built as an installable web app (PWA).

## 1. Get a Gemini API key
https://aistudio.google.com/apikey → **Create API key**.
Paste it in the app: **gear icon (top right) → Gemini API key → TEST**.
The key is stored only in that browser. Do not paste it into chats or commit it to GitHub.

## 2a. Run on your computer
Double-click `start.bat` (Windows) or `start.command` (Mac; the first time, right-click → Open to get past Gatekeeper), or run `python3 serve.py` → opens http://localhost:8765.

**Mac, easiest:** you don't need to run anything locally. Open the GitHub Pages link in Safari → File → Add to Dock (macOS Sonoma or newer), or in Chrome click the install icon in the address bar. Chrome on Mac is more reliable for the "Jarvis" wake word.
To install as an app: in Chrome/Edge click the **install icon** in the address bar (or menu → *Install J.A.R.V.I.S.*).
You get a desktop / Start menu icon that opens it in its own window. The server (`start.bat`) must be running.

## 2b. Put it on your phone's home screen (needs HTTPS hosting)
The microphone only works over HTTPS, so the app has to be hosted. Free option, GitHub Pages:
1. Create a GitHub account → **New repository** (e.g. `jarvis`), public.
2. **Add file → Upload files** → drag in everything from this folder → Commit.
3. **Settings → Pages → Source: Deploy from a branch → main / root** → Save.
4. After ~1 min it's live at `https://<your-username>.github.io/jarvis/`.
5. On the phone open that link:
   - **Android (Chrome):** menu ⋮ → *Add to Home screen* / *Install app*.
   - **iPhone (Safari):** Share → *Add to Home Screen*.
6. Open the app from the home screen and enter your API key once (each device/browser needs it separately).

## Vision (live camera)
Tap **VISION** (or say "turn on the camera"). JARVIS sees through the camera: every question you ask while it's on is sent with the current frame.
Ask "what do you see?", "why isn't my LED lighting up?", "is this wired right?". **FLIP** switches front/back camera. Tap VISION again (or "turn off the camera") to stop.
The camera stops automatically when the app goes to the background.

## Workshop (build things like Tony Stark)
- "Let's build an Iron Man helmet with LED eyes" → JARVIS designs the project: parts list with RON prices and Romanian shops, tools, wiring, step-by-step build, safety notes, Mark II ideas. Shown in the WORKSHOP panel and saved on the device.
- "Next step" / "Done" → reads the next step. "Repeat", "Previous step", "Step 4", "Parts list", "Tools", "Safety".
- Any question while a project is active is answered in its context ("what resistor do I need?"). Code and wiring appear on screen with a COPY button.
- Camera button (or "look at this", then tap the camera) → send a photo of your build; JARVIS checks it against the current step.
- "List projects", "Switch to <name>", NEW / DEL buttons in the panel.

## Hand control (HANDS button, or say "hand control")
Uses the front camera. Google's MediaPipe model finds 21 points on your hand (bundled in the app, Apache 2.0, see `vendor/mediapipe/LICENSE`); the gesture logic on top is custom (`hands.js`): 3D joint angles, so it works with the hand tilted; One Euro smoothing for a steady cursor; a 5-frame vote so one bad frame can't trigger anything.

| Gesture | Action |
|---|---|
| ☝️ Point (index finger) | moves the cursor |
| 🤏 Quick pinch (thumb + index) | tap whatever is under the cursor |
| 🤏 Pinch, hold and move | scroll |
| ✋ Open palm, hold still ~1 s | TALK |
| ✋ Open palm, fast sideways swipe | switch panels |
| ✊ Fist, hold | silence |
| 👍 Thumbs up, hold | next workshop step |
| ✌️ Peace sign, hold | next suit theme |

Say **"calibrate my hands"** to tune the pinch to your hand. "Hand control off" stops it. Hand control and VISION share the camera, so turning one on pauses the other. First start downloads ~23 MB (model + engine), then it is cached.

## Fun stuff
- **Boot sequence**: tap INITIALIZE on start; it checks the real status of every system, then greets you (also unlocks sound on iPad). Turn off in settings.
- **Suit themes**: "red theme", "gold theme", "switch to war machine", "stealth mode", "green theme", "blue theme" (or ⚙️ → Suit theme).
- **"House party protocol"**: the interface cycles colours with a little synth riff. "Stop" ends it.
- **"Good morning"** / "daily briefing": weather, your project, 3 headlines and a tip for the day.
- **"Run diagnostics"**: real status of network, AI, voice, mic, camera, battery (where the browser allows), memory, projects, timers.
- HUD sound effects (toggle in settings) and a few easter eggs: try "I am Iron Man", "are you there?", "self destruct".

## Commands
Anything you say goes to Gemini, except these, which are instant:
- "What time is it?", "What's the date?"
- "Weather" (default city: Suceava) / "Weather in London"
- "Set a timer for 10 minutes"
- "Open YouTube", "Play Daft Punk", "Google best pizza near me"
- "News" / "Give me the headlines": Gemini searches Google and briefs you; sources appear in the INTEL panel
- "Stop", "Help", "Forget everything"

**WAKE WORD** = always listening; say "Jarvis, ..." before each command. **Ctrl+Space** = talk, **Esc** = silence.

## ElevenLabs voice (optional, realistic British voice)
1. Account at https://elevenlabs.io (free tier: ~10,000 credits/month; Flash uses fewer credits per character).
2. Profile → **API Keys** → create a key (enable Text to Speech + Voices read).
3. In JARVIS: ⚙️ → Voice engine **ElevenLabs** → paste key → **TEST** (shows your voices and credits left) → pick a voice → **PLAY**.
- Presets: **Daniel** (deep, composed British) and **George** (warm, mature British).
- More options: browse ElevenLabs' **Voice Library**, filter *English · British · male* (try "butler", "narrator", "AI assistant"), add a voice to *My Voices*, press TEST again.
- No celebrity or actor voice clones: only voices from ElevenLabs' library.
- If the key fails or credits run out, JARVIS switches to the browser voice automatically.

## Settings
Model (`gemini-flash-latest` by default; **TEST** lists every model your key can use), Google Search grounding on/off,
how JARVIS addresses you, home city, news region, speech language (English / Romanian), voice, speed.
Best British "JARVIS" voices: **Microsoft Ryan / Thomas (Natural)** in Edge, **Google UK English Male** in Chrome, **Daniel** on iPhone/Mac.
