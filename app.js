"use strict";
// ===================================================================
//  J.A.R.V.I.S. — voice assistant (static PWA, Gemini-powered)
// ===================================================================

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem("jarvis." + k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("jarvis." + k, v); } catch {} },
  del(k) { try { localStorage.removeItem("jarvis." + k); } catch {} },
};
const cfg = {
  get key() { return store.get("key", ""); },
  get model() { return store.get("model", "gemini-flash-latest"); },
  get search() { return store.get("search", "1") === "1"; },
  get title() { return store.get("title", "") || "sir"; },
  get city() { return store.get("city", "") || "Suceava"; },
  get region() { return store.get("region", "") || "Romania and the world"; },
  get lang() { return store.get("lang", "en-US"); },
  get voice() { return store.get("voice", ""); },
  get rate() { return parseFloat(store.get("rate", "1")); },
  get elKey() { return store.get("elKey", ""); },
  get engine() { return store.get("engine", "eleven"); },
  get elVoice() { return store.get("elVoice", EL_PRESETS[0].id); },
  get elModel() { return store.get("elModel", "eleven_flash_v2_5"); },
  get fx() { return store.get("fx", "0") === "1"; },
};
// ElevenLabs premade voices (IDs from ElevenLabs' default library; TEST in settings shows what the account really has)
const EL_PRESETS = [
  { id: "pFZP5JQG7iQjIQuC4Bku", name: "Lily: soft, velvety British woman (recommended)" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice: clear, elegant British woman" },
  { id: "XrExE9yKIg1WjnnlVkGX", name: "Matilda: warm, gentle woman" },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel: deep, composed British man" },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George: warm, mature British" },
];

// the old default browser voice was a man (Daniel): forget a saved male voice once
if (store.get("voiceFix", "") !== "1") { store.set("voiceFix", "1"); if (/daniel|arthur|ryan|thomas|oliver|george|fred|alex\b|male/i.test(store.get("voice", ""))) store.del("voice"); }
// v3 look: champagne theme, soft female voice, natural sound (once, for everyone who had the old defaults)
if (store.get("ui", "") !== "4") {
  store.set("ui", "4"); store.set("theme", "lumen"); store.del("fx");
  if (["", "onwK4e9ZLuTAKqWW03F9", "JBFqnCBsd6RMkjVDRZzb"].includes(store.get("elVoice", ""))) store.set("elVoice", "pFZP5JQG7iQjIQuC4Bku");
}

// shared state (declared first: the clock and reactor read it right away)
const timers = [];
let theme = { c: "124,58,237", hi: "236,72,153" };   // current suit colours (set by applyTheme)
let actx = null, analyser = null, freq = null, audioPlaying = false, currentSource = null;
let wakeMode = false, state = "idle";

const pick = a => a[Math.floor(Math.random() * a.length)];
const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9\s'-]/g, " ").replace(/\s+/g, " ").trim();

// ------------------------------------------------------------------ UI helpers
function addMsg(text, who = "jarvis") {
  const d = document.createElement("div");
  d.className = "msg " + who;
  const label = { jarvis: "ella.", user: cfg.title.toUpperCase(), sys: "SYSTEM" }[who];
  d.innerHTML = `<div class="who">${label} · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div><div class="body"></div>`;
  d.querySelector(".body").textContent = text;
  $("log").appendChild(d);
  $("log").scrollTop = 1e9;
  return d;
}
let toastTimer;
function toast(html, ms = 4000) {
  const t = $("toast"); t.innerHTML = html; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
function setState(s, label) {
  state = s;
  $("reactor").className = "reactor " + s;
  $("stateLabel").textContent = label || { idle: "Tap to engage", listening: "Receiving", thinking: "Processing", speaking: "Responding" }[s];
  $("micPill").className = "pill " + (s === "listening" || (wakeMode && s !== "speaking") ? "live" : "");
  $("stopBtn").hidden = !(s === "speaking" || s === "thinking" || document.body.classList.contains("party"));
}
function setPill(id, cls) { $(id).className = "pill " + cls; }

// ------------------------------------------------------------------ HUD clock
function tick() {
  const d = new Date();
  $("hudTime").textContent = d.toLocaleTimeString("en-GB");
  $("hudDate").textContent = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
  renderTimers();
}
setInterval(tick, 1000); tick();
const updateNet = () => setPill("netPill", navigator.onLine ? "ok" : "err");
addEventListener("online", updateNet); addEventListener("offline", updateNet); updateNet();
const updateAi = () => setPill("aiPill", cfg.key ? "ok" : "warn");
updateAi();

// ------------------------------------------------------------------ the orb: a living blob that morphs with state and voice
// One canvas, two filled paths per frame. Each state is a target shape (a set of harmonic amplitudes);
// the blob eases toward it, so every change of state is a shape morph. While JARVIS speaks the harmonics follow the audio spectrum.
(function orb() {
  const cv = $("orbViz"), g = cv.getContext("2d"), K = [2, 3, 4, 5, 7], N = 90;
  const SHAPES = {          // amplitude per harmonic (fraction of the radius)
    idle:      [.016, .011, .007, .004, .002],
    hover:     [.03, .02, .012, .006, .003],
    listening: [.035, .03, .022, .014, .008],
    thinking:  [.012, .085, .01, .006, .002],      // a soft, turning three-lobed shape
    speaking:  [.025, .025, .022, .016, .01],
  };
  const SPEED = { idle: .35, hover: .6, listening: 1.1, thinking: .9, speaking: 1.4 };
  const amp = K.map(() => 0), ph = K.map((_, i) => i * 1.9), bands = K.map(() => 0);
  let W = 0, scale = 1, spin = 0, last = 0, hover = false, grad = null, gradKey = "";
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(cv.getBoundingClientRect().width * d); if (w && w !== W) { W = cv.width = cv.height = w; grad = null; } };
  (window.ResizeObserver ? new ResizeObserver(size).observe(cv) : addEventListener("resize", size)); size();
  $("reactor").addEventListener("pointerenter", () => hover = true);
  $("reactor").addEventListener("pointerleave", () => hover = false);
  const rad = (th, R, off) => { let k = 1; for (let i = 0; i < K.length; i++) k += amp[i] * Math.sin(K[i] * (th + spin) + ph[i] + off * (i + 1)); return R * k; };
  function blob(R, off) {
    const c = W / 2, pts = [];
    for (let i = 0; i < N; i++) { const th = i / N * Math.PI * 2, r = rad(th, R, off); pts.push([c + r * Math.cos(th), c + r * Math.sin(th)]); }
    g.beginPath();
    let p = pts[N - 1], q = pts[0]; g.moveTo((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    for (let i = 0; i < N; i++) { p = pts[i]; q = pts[(i + 1) % N]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    g.closePath();
  }
  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden || !W) return;
    const dt = Math.min(.05, (t - last) / 1000 || .016); last = t;
    const live = audioPlaying && analyser;
    let energy = 0;
    if (live) {
      analyser.getByteFrequencyData(freq);
      const edges = [2, 5, 10, 18, 32, 56];
      for (let i = 0; i < K.length; i++) { let s = 0; for (let b = edges[i]; b < edges[i + 1]; b++) s += freq[b]; bands[i] = s / (edges[i + 1] - edges[i]) / 255; energy += bands[i]; }
      energy /= K.length;
    }
    const st = state === "idle" && hover ? "hover" : (SHAPES[state] ? state : "idle"), base = SHAPES[st];
    const mic = state === "listening" && typeof CL !== "undefined" ? CL.level : 0;
    const ease = Math.min(1, dt * 5);
    for (let i = 0; i < K.length; i++) {
      const target = base[i] * (1 + mic * 2.5) + (live ? bands[i] * .1 : 0);
      amp[i] += (target - amp[i]) * ease;
      ph[i] += dt * SPEED[st] * (.7 + i * .3) * (i % 2 ? 1 : -1);
    }
    spin += dt * (st === "thinking" ? 1.3 : .12);
    const sTarget = (st === "listening" ? 1.05 + mic * .12 : st === "thinking" ? .93 : st === "speaking" ? 1 + energy * .22 : st === "hover" ? 1.03 : 1) + Math.sin(t / 1600) * .012;
    scale += (sTarget - scale) * Math.min(1, dt * 7);
    const key = theme.c + theme.hi + W;
    if (!grad || gradKey !== key) {
      const c = W / 2, R = W * .3;
      grad = g.createRadialGradient(c - R * .4, c - R * .5, R * .05, c, c, R * 1.25);
      grad.addColorStop(0, "rgba(255,255,255,.95)"); grad.addColorStop(.3, `rgb(${theme.hi})`); grad.addColorStop(.85, `rgb(${theme.c})`); grad.addColorStop(1, `rgb(${theme.c})`);
      gradKey = key;
    }
    g.clearRect(0, 0, W, W);
    const R = W * .3 * scale;
    blob(R * 1.16, 2.1); g.fillStyle = `rgba(${theme.hi},.14)`; g.fill();
    blob(R * 1.07, 4.3); g.fillStyle = `rgba(${theme.c},.14)`; g.fill();
    blob(R, 0); g.fillStyle = grad; g.fill();
  }
  requestAnimationFrame(frame);
})();

// ------------------------------------------------------------------ text-to-speech
let voices = [], speaking = false, speakId = 0;
function bestVoice() {
  const lang = cfg.lang.toLowerCase(), base = lang.slice(0, 2);
  const saved = voices.find(v => v.name === cfg.voice);
  if (saved) return saved;
  const pool = voices.filter(v => v.lang.toLowerCase().replace("_", "-").startsWith(base));
  // a soft female voice: neural voices first (Edge), then Google's, then Apple's
  const prefs = base === "en"
    ? [/(sonia|libby|maisie|ava|emma|jenny|aria).*(natural|online)/i, /google uk english female/i, /\b(serena|kate|stephanie|martha|flo|shelley|sandy)\b/i,
       /\b(samantha|ava|allison|susan|zoe|karen|moira|tessa|fiona|victoria)\b/i, /female|woman/i, /google us english/i]
    : base === "ro" ? [/(alina).*(natural|online)/i, /\b(ioana|alina)\b/i, /google.*rom/i] : [/natural|online/i];
  for (const re of prefs) { const v = pool.find(v => re.test(v.name + " " + v.lang)); if (v) return v; }
  return pool.find(v => v.lang.toLowerCase().replace("_", "-") === lang) || pool[0] || null;
}
function loadVoices() {
  voices = speechSynthesis.getVoices();
  const sel = $("sVoice"), base = cfg.lang.slice(0, 2);
  const list = voices.filter(v => v.lang.toLowerCase().startsWith(base));
  sel.innerHTML = "";
  sel.add(new Option("Auto (best available)", ""));
  list.forEach(v => sel.add(new Option(`${v.name} (${v.lang})`, v.name)));
  sel.value = list.some(v => v.name === cfg.voice) ? cfg.voice : "";
}
if ("speechSynthesis" in window) { speechSynthesis.onvoiceschanged = loadVoices; loadVoices(); }

function cleanForSpeech(t) {
  return t.replace(/```[\s\S]*?```/g, " ").replace(/https?:\/\/\S+/g, "")
    .replace(/[*_#`>|~]/g, "").replace(/\[(.*?)\]\(.*?\)/g, "$1").replace(/\s+/g, " ").trim();
}
function speak(text) {
  const clean = cleanForSpeech(text);
  stopAudio();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (!clean) return Promise.resolve();
  if (cfg.engine === "eleven" && cfg.elKey && navigator.onLine) {
    const id = ++speakId;
    speaking = true; pauseRec(); setState("speaking");
    return elevenSpeak(clean, id).catch(err => {
      if (id !== speakId) return;
      elevenWarn(err);
      return browserSpeak(clean);
    }).finally(() => { if (id === speakId) { speaking = false; afterSpeak(); } });
  }
  return browserSpeak(clean);
}
function browserSpeak(clean) {
  if (!("speechSynthesis" in window)) { speaking = false; afterSpeak(); return Promise.resolve(); }
  // Chrome cuts long utterances (~15s): queue sentence by sentence
  const parts = clean.match(/[^.!?;]+[.!?;]*/g) || [clean];
  const voice = bestVoice(), id = ++speakId;
  speaking = true; pauseRec(); setState("speaking");
  return new Promise(resolve => {
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.trim());
      u.lang = voice ? voice.lang : cfg.lang; if (voice) u.voice = voice;
      u.rate = cfg.rate * .94; u.pitch = 1.04;
      if (i === parts.length - 1) u.onend = u.onerror = () => { if (id === speakId) { speaking = false; afterSpeak(); } resolve(); };
      speechSynthesis.speak(u);
    });
  });
}
function say(text) { addMsg(text, "jarvis"); return speak(text); }
function silence() { speakId++; stopAudio(); if ("speechSynthesis" in window) speechSynthesis.cancel(); speaking = false; afterSpeak(); }

// ------------------------------------------------------------------ ElevenLabs voice
// Audio goes through Web Audio: it works after the first tap on iPhone/iPad, allows the HUD filter and feeds the reactor.
function audioCtx() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    analyser = actx.createAnalyser(); analyser.fftSize = 128; analyser.smoothingTimeConstant = .6;
    freq = new Uint8Array(analyser.frequencyBinCount);
    analyser.connect(actx.destination);
  }
  return actx;
}
// browsers only allow sound after a user gesture: unlock on the first tap / key
function unlockAudio() {
  const c = audioCtx(); if (!c) return;
  if (c.state !== "running") c.resume().catch(() => {});
  const b = c.createBuffer(1, 1, 22050), src = c.createBufferSource(); src.buffer = b; src.connect(c.destination); src.start(0);
}
["pointerdown", "touchend", "keydown"].forEach(ev => addEventListener(ev, unlockAudio, { passive: true }));

function fxChain(c) {
  // subtle "suit comms" colour: trim lows, lift presence, tiny short echo
  const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 110;
  const pk = c.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 3200; pk.Q.value = .9; pk.gain.value = 3;
  const dly = c.createDelay(); dly.delayTime.value = .022;
  const fb = c.createGain(); fb.gain.value = .14;
  const out = c.createGain();
  hp.connect(pk); pk.connect(out); pk.connect(dly); dly.connect(fb); fb.connect(out);
  out.connect(analyser);
  return hp;
}

const ttsCache = new Map();   // short phrases ("Yes, sir?") are reused instead of paying for them again
async function elevenAudio(text) {
  const key = `${cfg.elVoice}|${cfg.elModel}|${cfg.rate}|${text}`;
  if (ttsCache.has(key)) return ttsCache.get(key);
  const p = (async () => {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.elVoice)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": cfg.elKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text, model_id: cfg.elModel,
        voice_settings: { stability: .62, similarity_boost: .78, style: 0, use_speaker_boost: true, speed: Math.min(1.2, Math.max(.7, cfg.rate * .94)) },
      }),
    });
    if (!res.ok) {
      let detail = ""; try { const j = await res.json(); detail = j.detail?.message || j.detail?.status || JSON.stringify(j.detail || j); } catch {}
      const err = new Error(detail || res.statusText); err.status = res.status; throw err;
    }
    const buf = await res.arrayBuffer();
    return await new Promise((ok, bad) => audioCtx().decodeAudioData(buf, ok, bad));
  })();
  if (text.length <= 80) { ttsCache.set(key, p); p.catch(() => ttsCache.delete(key)); }
  return p;
}
function chunkText(t) {
  // first sentence alone so playback starts fast; the rest in larger pieces, all requested in parallel
  const sentences = t.match(/[^.!?]+[.!?]*\s*/g) || [t];
  const chunks = [sentences.shift()];
  let cur = "";
  for (const s of sentences) { if ((cur + s).length > 700 && cur) { chunks.push(cur); cur = ""; } cur += s; }
  if (cur.trim()) chunks.push(cur);
  return chunks.map(c => c.trim()).filter(Boolean);
}
async function elevenSpeak(text, id) {
  const c = audioCtx();
  if (!c) throw new Error("Web Audio isn't available");
  if (c.state !== "running") await c.resume().catch(() => {});
  const jobs = chunkText(text).map(elevenAudio);
  for (const job of jobs) {
    const buffer = await job;
    if (id !== speakId) return;
    await new Promise(resolve => {
      const src = c.createBufferSource(); src.buffer = buffer;
      src.connect(cfg.fx ? fxChain(c) : analyser);
      src.onended = () => { audioPlaying = false; currentSource = null; resolve(); };
      currentSource = src; audioPlaying = true; src.start();
    });
    if (id !== speakId) return;
  }
}
function stopAudio() {
  if (currentSource) { try { currentSource.onended = null; currentSource.stop(); } catch {} currentSource = null; }
  audioPlaying = false;
}
let elWarned = 0;
function elevenWarn(err) {
  if (Date.now() - elWarned < 60000) return;     // don't spam the log
  elWarned = Date.now();
  let msg = `ElevenLabs voice failed (${err.message}). Using the browser voice.`;
  if (err.status === 401) msg = "ElevenLabs rejected the API key (or it lacks text-to-speech permission). Using the browser voice.";
  else if (err.status === 402 || /quota|credits|limit/i.test(err.message)) msg = "ElevenLabs credits are used up for this month. Using the browser voice.";
  else if (err.status === 404 || /voice/i.test(err.message) && err.status === 400) msg = "That ElevenLabs voice isn't available on your account. Pick another in settings. Using the browser voice for now.";
  else if (err instanceof TypeError) msg = "Couldn't reach ElevenLabs. Using the browser voice.";
  addMsg(msg, "sys");
}

// ------------------------------------------------------------------ speech recognition
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recOn = false, oneShot = false, armed = false;
const WAKE = /\b(ella|ela|elle|ellah|hey ella|jarvis|jarvi|jarvus|jervis|javis|jarvys|jar vis|gervais|travis)\b/;

if (SR) {
  rec = new SR();
  rec.continuous = true; rec.interimResults = true;
  rec.onstart = () => { recOn = true; if (!speaking) setState("listening", wakeMode && !oneShot && !armed ? "SAY “ELLA”" : "LISTENING"); };
  rec.onend = () => {
    recOn = false; $("interim").textContent = "";
    if (wakeMode && !speaking) setTimeout(startRec, 250);    // browsers stop on their own; keep it alive
    else if (!speaking && state !== "thinking") setState("idle");
  };
  rec.onerror = e => {
    if ((e.error === "network" && navigator.onLine) || e.error === "service-not-allowed") {
      // the browser has the API but no working speech service (Opera, Brave): record and transcribe in the cloud instead
      store.set("stt", "cloud"); wakeMode = false; $("wakeBtn").classList.remove("on");
      const again = oneShot; oneShot = false; armed = false;
      addMsg("This browser's built-in speech service doesn't work, so I'll record you and transcribe in the cloud instead.", "sys");
      if (again) setTimeout(cloudListen, 300);
      return;
    }
    if (e.error === "not-allowed") {
      wakeMode = false; oneShot = false; $("wakeBtn").classList.remove("on");
      setPill("micPill", "err");
      addMsg("Microphone access denied. Allow the microphone for this site in your browser settings.", "sys");
    } else if (e.error === "language-not-supported") {
      addMsg(`Speech recognition does not support ${cfg.lang} in this browser.`, "sys");
    }
  };
  rec.onresult = e => {
    let interim = "", final = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]; r.isFinal ? final += r[0].transcript : interim += r[0].transcript;
    }
    $("interim").textContent = interim;
    if (!final.trim()) return;
    $("interim").textContent = "";
    final = final.trim();

    if (oneShot || armed) {
      oneShot = false; armed = false;
      if (!wakeMode) try { rec.stop(); } catch {}
      return handle(final);
    }
    const n = norm(final), m = n.match(WAKE);
    if (!m) return;
    const rest = final.slice(final.toLowerCase().indexOf(m[0]) + m[0].length).replace(/^[\s,.!?]+/, "");
    if (rest.length > 1) handle(rest);
    else { armed = true; speak(pick([`Yes, ${cfg.title}?`, "At your service.", `Listening, ${cfg.title}.`])); }
  };
} else {
  setPill("micPill", "err");
}
function startRec() {
  if (!rec || recOn) return;
  rec.lang = cfg.lang;
  try { rec.start(); } catch {}
}
function pauseRec() { if (rec && recOn) try { rec.abort(); } catch {} }
function afterSpeak() {
  if (wakeMode || oneShot || armed) startRec();
  else if (state !== "thinking") setState("idle");
}

function talk() {
  if (CLOUD_STT()) return cloudListen();
  if (!rec) { $("cmdInput").focus(); return toast("Voice input isn't supported in this browser. Use Chrome, Edge or Safari."); }
  silence(); oneShot = true; sfx("listen");
  if (recOn) setState("listening"); else startRec();
}
// ------------------------------------------------------------------ cloud listening
// Opera, Opera GX, Brave and Firefox have no working built-in speech recognition (Opera exposes the API, but it always fails).
// There JARVIS records the microphone itself and transcribes in the cloud: ElevenLabs Speech to Text, or Gemini as fallback.
const CLOUD_STT = () => !SR || store.get("stt", "") === "cloud" || /\b(OPR|OPX)\//.test(navigator.userAgent) || !!navigator.brave;
const CL = { on: false, level: 0, stop: null };
function needKeys(msg) { addMsg(msg + " Add it in Settings (the gear, top right).", "sys"); openSettings(); }
async function cloudListen() {
  if (CL.on) return CL.stop?.();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("This browser can't record audio. Type your question below.");
  if (!cfg.elKey && !cfg.key) return needKeys("To hear you in this browser I need your Gemini key.");
  silence(); sfx("listen");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { setPill("micPill", "err"); return addMsg("Microphone access is blocked. Allow the microphone for this site: click the icon at the left of the address bar, then reload.", "sys"); }
  const c = audioCtx(); c?.resume?.();
  const mr = new MediaRecorder(stream), chunks = [];
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const src = c.createMediaStreamSource(stream), an = c.createAnalyser(); an.fftSize = 1024; src.connect(an);
  const buf = new Float32Array(an.fftSize), t0 = performance.now();
  let loudFrames = 0, heard = false, lastLoud = 0;
  const finished = new Promise(res => { mr.onstop = res; });
  CL.on = true; CL.stop = () => { if (mr.state !== "inactive") mr.stop(); };
  setState("listening"); $("micPill").className = "pill live";
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / buf.length), now = performance.now();
    CL.level = Math.min(1, rms * 14);
    if (rms > .018) { if (++loudFrames >= 3) heard = true; lastLoud = now; } else loudFrames = 0;
    if ((heard && now - lastLoud > 1400) || (!heard && now - t0 > 8000) || now - t0 > 25000) CL.stop();
  }, 50);
  mr.start(250);
  await finished;
  clearInterval(timer); stream.getTracks().forEach(t => t.stop()); try { src.disconnect(); } catch {}
  CL.on = false; CL.level = 0; $("micPill").className = "pill";
  if (!heard) { setState("idle"); return toast("I didn't hear anything. Tap the orb and speak."); }
  setState("thinking", "Listening back");
  try {
    const text = await transcribe(new Blob(chunks, { type: mr.mimeType || "audio/webm" }));
    if (!text) { setState("idle"); return toast("I couldn't make that out. Tap the orb and try again."); }
    handle(text);
  } catch (e) { setState("idle"); addMsg("I couldn't understand the recording: " + e.message, "sys"); }
}
async function toWav16k(blob) {
  const dec = await new Promise((ok, bad) => blob.arrayBuffer().then(ab => audioCtx().decodeAudioData(ab, ok, bad), bad));
  const rate = 16000, off = new OfflineAudioContext(1, Math.max(1, Math.ceil(dec.duration * rate)), rate);
  const s = off.createBufferSource(); s.buffer = dec; s.connect(off.destination); s.start();
  const pcm = (await off.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const x = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Blob([v], { type: "audio/wav" });
}
const blobB64 = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = bad; r.readAsDataURL(b); });
async function transcribe(blob) {
  const wav = await toWav16k(blob), lang = cfg.lang.slice(0, 2);
  let elErr = null;
  if (cfg.elKey) {
    try {
      for (const model of ["scribe_v1", "scribe_v2"]) {
        const f = new FormData(); f.append("file", wav, "speech.wav"); f.append("model_id", model); f.append("tag_audio_events", "false");
        const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": cfg.elKey }, body: f });
        if (r.ok) return ((await r.json()).text || "").trim();
        if (r.status !== 400 && r.status !== 422) throw new Error(r.status === 401 ? "ElevenLabs refused the key (it may lack Speech to Text permission)" : "ElevenLabs error " + r.status);
      }
    } catch (e) { elErr = e; }
  }
  if (!cfg.key) throw elErr || new Error("no API key");
  const body = { contents: [{ role: "user", parts: [
    { text: `Transcribe this voice recording word for word, in the language spoken (usually ${lang === "ro" ? "Romanian" : "English"}, sometimes ${lang === "ro" ? "English" : "Romanian"}). Output only the spoken words: no quotes, labels or notes. If nobody speaks, output exactly: (silence)` },
    { inlineData: { mimeType: "audio/wav", data: await blobB64(wav) } }] }], generationConfig: { temperature: 0 } };
  let out;
  for (const m of [...new Set([cfg.model, "gemini-flash-latest"])]) {
    try { out = await callGemini(m, body); break; } catch (e) { if (m === "gemini-flash-latest" || (e.status && e.status !== 404 && e.status !== 400)) throw e; }
  }
  const t = out.text.replace(/^["“'„]+|["”']+$/g, "").trim();
  return /^\(?silence\)?\.?$/i.test(t) ? "" : t;
}

$("talkBtn").onclick = talk;
$("reactor").onclick = talk;
$("reactor").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); talk(); } };
$("wakeBtn").onclick = () => {
  if (CLOUD_STT()) return toast("The wake word needs Chrome, Edge or Safari. In this browser, tap the orb and speak.", 6000);
  wakeMode = !wakeMode; $("wakeBtn").classList.toggle("on", wakeMode);
  if (wakeMode) { startRec(); addMsg("Wake word active. Say “Ella” followed by your command.", "sys"); }
  else { pauseRec(); setState("idle"); }
};
$("stopBtn").onclick = () => { stopParty(); silence(); };
$("clearBtn").onclick = () => { $("log").innerHTML = ""; };
$("cmdForm").onsubmit = e => {
  e.preventDefault();
  const t = $("cmdInput").value.trim();
  if (t) { $("cmdInput").value = ""; handle(t); }
};
addEventListener("keydown", e => {
  if (e.key === " " && e.ctrlKey) { e.preventDefault(); talk(); }
  if (e.key === "Escape") silence();
});

// tabs: on phones one panel at a time; on wide screens comms stays and the left column flips intel <-> workshop
document.querySelectorAll("#tabs button, .ptabs button").forEach(b => b.onclick = () => showTab(b.dataset.tab));
let sideTab = store.get("sideTab", "intel");
// panels are sheets now: "workshop" opens the workshop sheet; intel / comms just clear the stage
function showTab(t) {
  if (t !== "comms") { sideTab = t; store.set("sideTab", t); }
  if (t === "workshop") { if (!$("workshopPanel").classList.contains("open")) openSheet("workshopPanel"); }
  else closeSheets();
}

// ------------------------------------------------------------------ actions
const SITES = {
  youtube: "https://www.youtube.com", google: "https://www.google.com", gmail: "https://mail.google.com",
  facebook: "https://www.facebook.com", instagram: "https://www.instagram.com", tiktok: "https://www.tiktok.com",
  netflix: "https://www.netflix.com", spotify: "https://open.spotify.com", twitter: "https://x.com", x: "https://x.com",
  whatsapp: "https://web.whatsapp.com", github: "https://github.com", reddit: "https://www.reddit.com",
  maps: "https://www.google.com/maps", "google maps": "https://www.google.com/maps", amazon: "https://www.amazon.com",
  chatgpt: "https://chatgpt.com", claude: "https://claude.ai", "ai studio": "https://aistudio.google.com",
  linkedin: "https://www.linkedin.com", twitch: "https://www.twitch.tv", wikipedia: "https://www.wikipedia.org",
  emag: "https://www.emag.ro", olx: "https://www.olx.ro", calendar: "https://calendar.google.com", drive: "https://drive.google.com",
};
function openUrl(url, label) {
  const w = window.open(url, "_blank", "noopener");
  // popup blockers (especially on phones) block opening without a tap: offer a button instead
  if (!w) {
    const m = addMsg(`Tap to open ${label || url}`, "sys");
    const a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "btn primary act"; a.textContent = "OPEN";
    a.style.textDecoration = "none";
    m.appendChild(a);
    toast(`Popup blocked — <a href="${url}" target="_blank" rel="noopener">tap here to open</a>`, 8000);
  }
}

// timers
function addTimer(seconds, label) {
  const t = { end: Date.now() + seconds * 1000, label: label || fmtDur(seconds) };
  t.h = setTimeout(() => {
    timers.splice(timers.indexOf(t), 1); beep();
    say(`${cap(cfg.title)}, your ${t.label} timer is done.`);
    if (window.Notification?.permission === "granted" && document.hidden) new Notification("ella.", { body: `Timer done: ${t.label}`, icon: "icons/icon-192.png" });
  }, seconds * 1000);
  timers.push(t); renderTimers();
  if (window.Notification && Notification.permission === "default") Notification.requestPermission().catch(() => {});
}
function renderTimers() {
  $("timerWidget").hidden = !timers.length;
  $("timerList").innerHTML = timers.map(t => {
    const s = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    return `<div class="timer"><span>${escapeHtml(t.label)}</span><b>${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}</b></div>`;
  }).join("");
  const gt = $("glanceTimers");
  while (gt.children.length > timers.length) gt.lastChild.remove();
  while (gt.children.length < timers.length) gt.appendChild(document.createElement("span"));
  [...$("timerList").children].forEach((d, i) => { const txt = `${d.firstChild.textContent} · ${d.lastChild.textContent}`; if (gt.children[i].textContent !== txt) gt.children[i].textContent = txt; });
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
const fmtDur = s => s >= 3600 ? plural(+(s / 3600).toFixed(1), "hour") : s >= 60 ? plural(Math.round(s / 60), "minute") : plural(s, "second");
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, .3, .6].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 988; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(.18, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + t + .25);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + .26);
    });
  } catch {}
}

// weather (Open-Meteo, free, no key)
const WMO = { 0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "heavy freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers",
  82: "violent showers", 85: "snow showers", 86: "heavy snow showers", 95: "thunderstorms", 96: "thunderstorms with hail", 99: "severe thunderstorms with hail" };
async function getWeather(city) {
  const geo = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=${encodeURIComponent(city)}`)).json();
  if (!geo.results?.length) throw new Error(`I couldn't find a place called ${city}.`);
  const p = geo.results[0];
  const q = new URLSearchParams({ latitude: p.latitude, longitude: p.longitude, timezone: "auto", forecast_days: 1,
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max" });
  const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?${q}`)).json();
  const c = w.current, d = w.daily;
  const wx = { city: p.name, country: p.country || "", temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature),
    desc: WMO[c.weather_code] || "unknown conditions", wind: Math.round(c.wind_speed_10m), hum: c.relative_humidity_2m,
    max: Math.round(d.temperature_2m_max[0]), min: Math.round(d.temperature_2m_min[0]), rain: d.precipitation_probability_max?.[0] };
  $("wxTemp").textContent = wx.temp + "°";
  $("wxDesc").textContent = `${wx.city} · ${wx.desc}`;
  $("wxMini").innerHTML = `<b>${wx.temp}°</b> ${escapeHtml(wx.desc)}`;
  $("wxMeta").textContent = `FEELS ${wx.feels}° · ${wx.min}°/${wx.max}° · WIND ${wx.wind}KM/H · RAIN ${wx.rain ?? "?"}%`;
  return wx;
}
getWeather(cfg.city).catch(() => {});

// ------------------------------------------------------------------ Gemini
let history = [];
try { history = JSON.parse(store.get("history", "[]")); } catch { history = []; }
const saveHistory = () => store.set("history", JSON.stringify(history.slice(-30)));

function systemPrompt() {
  const now = new Date();
  return `You are Ella (your name is written "ella."), a personal AI assistant built in the spirit of J.A.R.V.I.S. from Iron Man, with a soft, warm female voice. If asked your name, you are Ella. You serve the user, whom you address as "${cfg.title}".
Personality: calm, highly competent, loyal, warm, with dry, understated British wit. Never sycophantic.

Your replies are SPOKEN ALOUD by text-to-speech, so:
- Be brief: usually 1 to 3 sentences. Go longer only if explicitly asked for detail, or for a news briefing.
- Spoken part: plain text only. No markdown, no bullet symbols, no emojis, no URLs, no tables.
- When details must be SEEN rather than heard (code, wiring, pin maps, calculations, part lists), give the short spoken answer first, then put the details in a fenced code block (\`\`\`). Code blocks are shown on screen and never read aloud; just say they're on screen.
- Write numbers, times and units the way they should be spoken.
- Reply in English unless the user clearly speaks another language.

Context: the current local date and time is ${now.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}). The user's home city is ${cfg.city}. Preferred news region: ${cfg.region}.
${cfg.search ? "You have Google Search available: use it for anything current (news, scores, prices, events, facts that may have changed). Never invent current events." : "You do not have internet access; say so if asked about current events."}

WORKSHOP: like you do for Tony Stark, you are the user's engineering partner. Help them design and build real things: electronics (Arduino, ESP32, Raspberry Pi, sensors, LEDs, motors), robotics, 3D printing, props and cosplay (Iron Man helmets, arc reactors, repulsor lights), home automation, mechanics and code.
Be concrete and practical: exact part names, component values, pin numbers, wiring, working code. Prefer cheap, easy-to-find parts. Prices in RON; good sources for the user: Optimus Digital, Cleste.ro, Sigmanortec, Ardushop, eMAG, or AliExpress.
Safety first, briefly: flag mains voltage (230 V), lithium batteries, high current, heat, lasers and power tools.
If the user sends a photo, look carefully: identify components, read labels, check wiring against the current project, and point out problems.
${visionOn ? `VISION IS LIVE: every user message comes with a fresh frame from the user's camera, showing what is in front of them right now. Use it: identify what you see, read labels, check wiring, spot problems and give specific, practical advice. If the question isn't about what's on camera, just answer normally without describing the image. If the frame is too dark, blurry or far away to tell, say exactly what you need (closer, more light, different angle).` : ""}
${projectContext()}

Device actions: you can control the user's device by adding tags on separate lines at the very END of your reply. They are executed and hidden from speech.
[[open: https://full-url]]  opens a website (use it when asked to open, show or play something; for YouTube searches use https://www.youtube.com/results?search_query=...)
[[timer: SECONDS | short label]]  starts a countdown timer
Only use actions when the user asks for them.`;
}

async function gemini(userText, opts = {}) {
  const { image = null, json = false, remember = !json, onText = null } = opts;
  const parts = [{ text: userText }];
  if (image) parts.unshift({ inlineData: { mimeType: "image/jpeg", data: image } });
  const contents = remember ? [...history.slice(-20), { role: "user", parts }] : [{ role: "user", parts }];
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt() }] },
    contents,
    // generous limit: newer models spend part of it on internal "thinking"
    generationConfig: json ? { temperature: .4, maxOutputTokens: 16384, responseMimeType: "application/json" }
                           : { temperature: .7, maxOutputTokens: 4096 },
  };
  if (opts.useSearch ?? (cfg.search && !json)) body.tools = [{ google_search: {} }];
  // keep "thinking" short: a voice assistant must answer fast (dropped automatically if a model rejects it)
  if (store.get("noThinkCfg", "") !== "1") body.generationConfig.thinkingConfig = { thinkingLevel: "low" };

  // try the chosen model, retry transient failures, then fall back to other Flash models
  const models = modelChain();
  let lastErr;
  for (let mi = 0; mi < models.length; mi++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await callGemini(models[mi], body, onText);
        if (mi > 0) addMsg(`${cfg.model} wasn't responding, so I answered with ${models[mi]}.`, "sys");
        if (remember) {
          // photos are not kept in memory (too big for storage); just note that one was sent
          history.push({ role: "user", parts: [{ text: (image ? "[sent a photo] " : "") + userText }] }, { role: "model", parts: [{ text: out.text }] });
          saveHistory();
        }
        return out;
      } catch (e) {
        lastErr = e;
        const msg = e.message || "";
        if (e.status === 400 && body.generationConfig.thinkingConfig && /thinking/i.test(msg)) {
          delete body.generationConfig.thinkingConfig; store.set("noThinkCfg", "1"); attempt--; continue;
        }
        if (body.tools && (e.status === 400 || e.status === 429) && /search|tool|grounding|quota|exhausted/i.test(msg)) {
          delete body.tools; attempt--; continue;
        }
        if (e.status === 404) break;                      // model doesn't exist: next model
        if (!isTransient(e)) throw e;                     // bad key, safety block, etc.: no point retrying
        if (attempt === 0) await new Promise(r => setTimeout(r, 1500));
      }
    }
  }
  throw lastErr;
}
const isTransient = e => !e.status || e.status === 408 || e.status === 429 || e.status >= 500;
function modelChain() {
  let known = [];
  try { known = JSON.parse(store.get("models", "[]")); } catch {}
  const extra = known.filter(m => /flash/.test(m) && !/preview|exp|lite/.test(m)).slice(0, 1);
  return [...new Set([cfg.model, "gemini-flash-latest", ...extra, "gemini-flash-lite-latest"])];
}

// streaming call: data arrives continuously, so Safari doesn't drop slow answers, and text can appear live
async function callGemini(model, body, onText) {
  const ctrl = new AbortController();
  let timer = setTimeout(() => ctrl.abort(), 45000);       // no first byte in 45 s: give up on this try
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.key },
      body: JSON.stringify(body),
    });
  } catch (e) { clearTimeout(timer); throw netError(e); }
  if (!res.ok) {
    clearTimeout(timer);
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error?.message || res.statusText || "HTTP " + res.status); err.status = res.status; throw err;
  }
  let text = "", finish = "", grounding = null, buf = "";
  const handleEvent = line => {
    if (!line.startsWith("data:")) return;
    let d; try { d = JSON.parse(line.slice(5)); } catch { return; }
    if (d.error) { const err = new Error(d.error.message); err.status = d.error.code; throw err; }
    const c = d.candidates?.[0]; if (!c) return;
    for (const p of c.content?.parts || []) if (p.text && !p.thought) text += p.text;
    if (c.finishReason) finish = c.finishReason;
    if (c.groundingMetadata) grounding = c.groundingMetadata;
    onText?.(text);
  };
  try {
    if (res.body?.getReader) {
      const reader = res.body.getReader(), dec = new TextDecoder();
      for (;;) {
        clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), 45000);   // stalled stream
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/); buf = lines.pop();
        lines.forEach(handleEvent);
      }
      if (buf) handleEvent(buf);
    } else {
      (await res.text()).split(/\r?\n/).forEach(handleEvent);
    }
  } catch (e) { throw e.status ? e : netError(e); }
  finally { clearTimeout(timer); }
  text = text.trim();
  if (!text) {
    const err = new Error(finish === "SAFETY" ? "That request was blocked by Gemini's safety filter." : "Gemini returned an empty response.");
    if (finish !== "SAFETY") err.status = 503;              // empty answer: worth retrying
    throw err;
  }
  return { text, sources: (grounding?.groundingChunks || []).map(c => c.web).filter(Boolean) };
}
function netError(e) {
  const err = new Error(e.name === "AbortError" ? "Gemini took too long to respond" : "connection to Gemini dropped (" + e.message + ")");
  err.network = true; return err;
}

function showSources(sources, title) {
  if (!sources.length) return;
  const seen = new Set();
  const box = $("sources"); box.innerHTML = "";
  sources.forEach(s => {
    if (seen.has(s.title)) return; seen.add(s.title);
    const a = document.createElement("a");
    a.href = s.uri; a.target = "_blank"; a.rel = "noopener";
    a.innerHTML = `<small></small>`; a.prepend(s.title || "Source");
    a.querySelector("small").textContent = (title || "").toUpperCase();
    box.appendChild(a);
  });
  $("intelMeta").textContent = `${seen.size} SOURCES · ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

function runActions(text) {
  const acts = [...text.matchAll(/\[\[\s*(open|timer)\s*:\s*([^\]]+?)\s*\]\]/gi)];
  for (const [, kind, arg] of acts) {
    if (kind.toLowerCase() === "open" && /^https?:\/\//i.test(arg)) openUrl(arg.trim());
    if (kind.toLowerCase() === "timer") {
      const [sec, label] = arg.split("|").map(s => s.trim());
      if (+sec > 0) addTimer(Math.round(+sec), label);
    }
  }
  return text.replace(/\[\[[^\]]*\]\]/g, "").trim();
}

async function askAI(text, { sourceTitle, image } = {}) {
  if (!cfg.key) {
    say(`I'm afraid my higher functions are offline, ${cfg.title}. Please add your Gemini API key in settings.`);
    return openSettings();
  }
  if (!navigator.onLine) return say("We appear to be offline. I need a connection for that.");
  setState("thinking");
  const pending = addMsg("", "jarvis"); pending.classList.add("typing");
  try {
    if (!image && visionOn) image = captureFrame();
    const body = pending.querySelector(".body");
    const { text: reply, sources } = await gemini(text, { image, onText: t => { body.textContent = t.replace(/\[\[[^\]]*\]\]?/g, "").replace(/```[\s\S]*$/, ""); $("log").scrollTop = 1e9; } });
    setPill("aiPill", "ok"); sfx("done");
    const spoken = runActions(reply);
    pending.classList.remove("typing");
    renderRich(pending.querySelector(".body"), spoken);
    showSources(sources, sourceTitle || text.slice(0, 40));
    speak(spoken);
  } catch (e) {
    pending.remove();
    say(geminiError(e));
  }
}

function geminiError(e) {
    let msg = `I ran into a problem reaching Gemini: ${e.message}`;
    if (e.status === 400 && /api key/i.test(e.message)) msg = "Gemini rejected the API key. Please check it in settings.";
    else if (e.status === 403) msg = "Gemini refused the request. The API key may be restricted or disabled.";
    else if (e.status === 404) msg = `The model ${cfg.model} isn't available. Pick another one in settings.`;
    else if (e.status === 429) msg = "We've hit Gemini's rate limit. Give it a minute and try again.";
    else if (e.status >= 500) msg = "Gemini's servers are overloaded right now. I retried and tried other models. Give it a minute.";
    else if (e.network) msg = "I couldn't get through to Gemini. I retried and tried other models. Check the internet connection and try again.";
    addMsg(`Technical detail: ${e.status ? "HTTP " + e.status + ", " : ""}${e.message}`, "sys");
    setPill("aiPill", "err"); sfx("error");
    return msg;
}

// text with ``` fences -> paragraphs + copyable code blocks
function renderRich(el, text) {
  el.innerHTML = "";
  text.split(/```/).forEach((chunk, i) => {
    if (i % 2) {
      const code = chunk.replace(/^[\w+#.-]*\n/, "");
      const pre = document.createElement("pre"), c = document.createElement("code"), b = document.createElement("button");
      c.textContent = code.replace(/\n$/, "");
      b.className = "mini copy"; b.type = "button"; b.textContent = "COPY";
      b.onclick = () => navigator.clipboard?.writeText(c.textContent).then(() => { b.textContent = "COPIED"; });
      pre.append(c, b); el.appendChild(pre);
    } else if (chunk.trim()) {
      el.appendChild(document.createTextNode(chunk.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^\s*\n|\n\s*$/g, "")));
    }
  });
}

// ------------------------------------------------------------------ workshop (Stark-style build projects)
let projects = [];
try { projects = JSON.parse(store.get("projects", "[]")); } catch { projects = []; }
let activeId = store.get("activeProject", "");
let awaitingIdea = false, pendingScanQuestion = "";
const saveProjects = () => { store.set("projects", JSON.stringify(projects)); store.set("activeProject", activeId || ""); };
const active = () => projects.find(p => p.id === activeId) || null;

const IDEAS = [
  ["Arc reactor desk lamp", "LEDs · 3D print · beginner"],
  ["Iron Man helmet with glowing eyes", "Cosplay · LEDs · intermediate"],
  ["Voice-controlled RGB LED strip with an ESP32", "Wi-Fi · code · beginner"],
  ["Repulsor glove light with a palm button", "Props · Arduino · beginner"],
  ["Room weather station on a small display", "Sensors · ESP32 · beginner"],
  ["Desktop robot arm with 4 servos", "Robotics · intermediate"],
];

function projectContext() {
  const p = active();
  if (!p) return "No workshop project is active right now.";
  const step = p.steps[p.cur];
  return `ACTIVE PROJECT: "${p.name}" (codename ${p.codename}). ${p.summary}
Parts: ${p.parts.map(x => `${x.qty}x ${x.name}${x.spec ? " (" + x.spec + ")" : ""}`).join("; ")}.
Progress: ${p.steps.filter(s => s.done).length} of ${p.steps.length} steps done. ${step ? `Current step ${p.cur + 1}: ${step.title}. ${step.detail}` : "Not started yet."}
Answer questions in the context of this project unless the user clearly changes the subject.`;
}

async function createProject(idea) {
  if (!cfg.key) { say(`I'll need my Gemini link for that, ${cfg.title}. Add your API key in settings.`); return openSettings(); }
  showTab("workshop");
  setState("thinking", "DESIGNING");
  $("workshop").innerHTML = `<div class="ws-code">DESIGNING…</div><div class="ws-name"></div><div class="dim">Running the numbers. This takes a few seconds.</div>`;
  $("workshop").querySelector(".ws-name").textContent = idea;
  speak(pick(["Right away. Drawing up the schematics.", "Excellent idea. Let me run the numbers.", "On it. Pulling up the blueprints."]));
  const prompt = `Design a realistic project plan that a hobbyist can build at home for: "${idea}".
The builder lives in ${cfg.city}, Romania. Prices in RON, from Romanian shops (Optimus Digital, Cleste.ro, Sigmanortec, Ardushop, eMAG) or AliExpress. Prefer cheap, common parts.
Return ONLY JSON with exactly these keys:
{"codename": "2-3 word Stark-style codename, uppercase", "name": "short project name", "summary": "2 sentences, spoken style",
 "difficulty": "beginner|intermediate|advanced", "time": "e.g. 2 evenings", "cost": "e.g. 150-200 RON",
 "parts": [{"name": "", "qty": 1, "spec": "value/model", "price": "e.g. 25 RON", "where": "shop"}],
 "tools": ["..."],
 "wiring": [{"from": "component pin", "to": "component pin", "note": ""}],
 "steps": [{"title": "short imperative title", "detail": "2-4 concrete sentences with values, pins and checks"}],
 "safety": ["short warnings"],
 "upgrades": ["ideas for a Mark II version"]}
6 to 14 steps. Wiring may be empty if nothing is wired. Use plain text inside strings.`;
  try {
    const { text } = await gemini(prompt, { json: true });
    const d = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const p = {
      id: Date.now().toString(36), created: Date.now(), idea,
      codename: String(d.codename || "MARK I").toUpperCase(), name: d.name || idea, summary: d.summary || "",
      difficulty: d.difficulty || "", time: d.time || "", cost: d.cost || "",
      parts: Array.isArray(d.parts) ? d.parts : [], tools: Array.isArray(d.tools) ? d.tools : [],
      wiring: Array.isArray(d.wiring) ? d.wiring : [], safety: Array.isArray(d.safety) ? d.safety : [],
      upgrades: Array.isArray(d.upgrades) ? d.upgrades : [],
      steps: (Array.isArray(d.steps) ? d.steps : []).map(s => ({ title: s.title || "", detail: s.detail || "", done: false })),
      cur: -1,
    };
    if (!p.steps.length) throw new Error("the plan came back without any steps");
    projects.unshift(p); activeId = p.id; saveProjects(); renderWorkshop();
    setPill("aiPill", "ok");
    say(`Project ${p.codename} is on the board. ${p.summary} Estimated cost ${p.cost || "unknown"}, ${p.parts.length} parts, ${p.steps.length} steps. Say "next step" when you're ready to start.`);
  } catch (e) {
    renderWorkshop();
    say(e instanceof SyntaxError ? "The blueprint came back garbled. Shall we try again?" : (e.status ? geminiError(e) : `I couldn't finish the design: ${e.message}.`));
  }
}

function stepSpeech(p) {
  showTab("workshop");
  const s = p.steps[p.cur];
  return `Step ${p.cur + 1} of ${p.steps.length}. ${s.title}. ${s.detail}`;
}

// voice / text commands for the workshop; returns a promise when handled, otherwise null
function workshopCommand(raw, n) {
  let m;
  if ((m = raw.match(/^\s*(?:new project|start (?:a )?(?:new )?project|let'?s build|help me (?:build|make)|i (?:want|wanna) to? ?(?:build|make)|build me|design me|let'?s make)\b[\s:,-]*(?:an?\s+|the\s+)?(.*)$/i))) {
    const idea = m[1].replace(/[.?!]+$/, "").trim();
    if (idea.length > 2) return createProject(idea);
    awaitingIdea = true; showTab("workshop");
    return say(`What are we building, ${cfg.title}?`);
  }
  if (/^(list|show)( my)? projects|^my projects|^what projects/.test(n)) {
    if (!projects.length) return say("The workshop is empty. Say let's build, followed by an idea.");
    return say(`You have ${projects.length} project${projects.length > 1 ? "s" : ""}: ${projects.map(p => p.name).join(", ")}.`);
  }
  if ((m = n.match(/^(?:switch to|open|load|resume|continue) (?:the )?(?:project )?(.+?)(?: project)?$/))) {
    const q = m[1];
    const p = projects.find(p => norm(p.name).includes(q) || norm(p.codename).includes(q));
    if (p) { activeId = p.id; saveProjects(); renderWorkshop(); showTab("workshop"); return say(`Project ${p.codename} loaded. ${p.cur >= 0 ? `We're on step ${p.cur + 1}.` : "We haven't started yet."}`); }
    if (/^project\b/.test(m[0].replace(/^\S+ /, ""))) return say("I don't have a project by that name.");
  }
  if (/^(vision on|optics on|activate (vision|optics)|turn on (the )?(camera|vision)|enable (the )?(camera|vision)|open (the )?camera|start (the )?camera)\b/.test(n)) return startVision(true);
  if (/^(vision off|optics off|deactivate (vision|optics)|turn off (the )?(camera|vision)|disable (the )?(camera|vision)|close (the )?camera|stop (the )?camera)\b/.test(n)) { stopVision(); return say("Optics offline."); }
  if (visionOn && /^(what do you see|what can you see|describe (this|what you see)|look|scan|take a look|look at this|have a look|what is this|what's this|whats this|check (this|my) (wiring|circuit|build))\b/.test(n))
    return askAI(`${raw}\n(Look closely at the camera frame and answer about what you see. If something looks wrong or risky, say so and how to fix it.)`, { sourceTitle: "Vision" });
  if (/^(scan|take a look|look at this|have a look|what is this|what's this|check (this|my) (wiring|circuit|build))\b/.test(n)) {
    pendingScanQuestion = raw;
    ["camBtn", "wsScan"].forEach(id => { $(id).classList.remove("pulse"); void $(id).offsetWidth; $(id).classList.add("pulse"); });
    return say("Tap Optics to let me watch through the camera, or the camera icon to send me a photo.");
  }

  const p = active();
  if (!p) return null;
  if (/^(next|next step|what's next|whats next|done|step done|finished|i'm done|im done|ok next|continue)\b/.test(n)) {
    if (p.cur >= 0 && p.steps[p.cur]) p.steps[p.cur].done = true;
    const nextIdx = p.steps.findIndex((s, i) => i > p.cur && !s.done);
    if (nextIdx === -1) {
      p.cur = p.steps.length; saveProjects(); renderWorkshop();
      return say(`That's the last step. Project ${p.codename} is complete. Outstanding work, ${cfg.title}.${p.upgrades[0] ? ` For the Mark Two, consider this: ${p.upgrades[0]}` : ""}`);
    }
    p.cur = nextIdx; saveProjects(); renderWorkshop();
    return say(stepSpeech(p));
  }
  if (/^(repeat|say again|current step|what step|which step|where (are|were) we)\b/.test(n)) {
    if (p.cur < 0) return say(`We haven't started. Say "next step" to begin.`);
    if (!p.steps[p.cur]) return say("Every step is done.");
    return say(stepSpeech(p));
  }
  if (/^(previous|previous step|go back|back|last step)\b/.test(n)) {
    if (p.cur <= 0) return say("We're at the very beginning.");
    p.cur = Math.min(p.cur, p.steps.length) - 1; p.steps[p.cur].done = false; saveProjects(); renderWorkshop();
    return say(stepSpeech(p));
  }
  if ((m = n.match(/^(?:go to |jump to )?step (\d+)$/))) {
    const k = +m[1] - 1;
    if (!p.steps[k]) return say(`There are only ${p.steps.length} steps.`);
    p.cur = k; saveProjects(); renderWorkshop();
    return say(stepSpeech(p));
  }
  if (/^(parts|parts list|shopping list|what do i need|what parts|bill of materials)\b/.test(n)) {
    const list = p.parts.slice(0, 10).map(x => `${x.qty > 1 ? x.qty + " " : ""}${x.name}`).join(", ");
    return say(`You'll need ${list}${p.parts.length > 10 ? ", and a few more items on screen" : ""}. Roughly ${p.cost || "an unknown amount"} in total.`);
  }
  if (/^(tools|what tools)\b/.test(n)) return say(p.tools.length ? `Tools: ${p.tools.join(", ")}.` : "No special tools needed.");
  if (/^(safety|safety check|is it safe|any risks)\b/.test(n)) return say(p.safety.length ? p.safety.join(". ") : "Nothing hazardous here, but use common sense.");
  return null;
}

function renderWorkshop() {
  const sel = $("wsSelect");
  sel.innerHTML = "";
  if (!projects.length) sel.add(new Option("No projects yet", ""));
  projects.forEach(p => sel.add(new Option(`${p.codename} · ${p.name}`, p.id)));
  sel.value = activeId;

  const p = active(), box = $("workshop");
  if (!p) {
    $("wsMeta").textContent = "NO BUILD LOADED";
    box.innerHTML = `<div class="ws-code">THE FORGE IS HOT</div>
      <div class="ws-name">What are we building today?</div>
      <div class="dim">Say <b>“let's build…”</b> and an idea, or tap one below. I'll design the parts list, wiring and step-by-step plan, then talk you through it. Tap the camera to show me your build.</div>
      <div class="ideas"></div>`;
    IDEAS.forEach(([t, s]) => {
      const b = document.createElement("button"); b.type = "button";
      b.innerHTML = `<small></small>`; b.prepend(t); b.querySelector("small").textContent = s;
      b.onclick = () => handle(`Let's build ${t.toLowerCase()}`);
      box.querySelector(".ideas").appendChild(b);
    });
    return;
  }
  const done = p.steps.filter(s => s.done).length;
  $("wsMeta").textContent = `${done}/${p.steps.length} STEPS`;
  const e = escapeHtml, str = v => e(String(v ?? ""));
  box.innerHTML = `
    <div class="ws-code">PROJECT ${str(p.codename)}</div>
    <div class="ws-name">${str(p.name)}</div>
    <div class="chips">${[p.difficulty, p.time, p.cost].filter(Boolean).map(c => `<span class="chip">${str(c).toUpperCase()}</span>`).join("")}</div>
    <div>${str(p.summary)}</div>
    <div class="progress"><i style="width:${Math.round(done / p.steps.length * 100)}%"></i></div>
    <div class="ws-h">BUILD SEQUENCE</div>
    <div id="wsSteps">${p.steps.map((s, i) => `<div class="step${i === p.cur ? " cur" : ""}${s.done ? " done" : ""}" data-i="${i}">
      <input type="checkbox" ${s.done ? "checked" : ""} aria-label="Done"><div><b>${i + 1}. ${str(s.title)}</b><span>${str(s.detail)}</span></div></div>`).join("")}</div>
    <div class="ws-h">BILL OF MATERIALS</div>
    <table class="ws">${p.parts.map(x => `<tr><td class="q">${str(x.qty || 1)}×</td><td>${str(x.name)}<small>${str([x.spec, x.where].filter(Boolean).join(" · "))}</small></td><td class="pr">${str(x.price)}</td></tr>`).join("")}</table>
    ${p.tools.length ? `<div class="ws-h">TOOLS</div><ul class="ws-list">${p.tools.map(t => `<li>${str(t)}</li>`).join("")}</ul>` : ""}
    ${p.wiring.length ? `<div class="ws-h">WIRING</div><table class="ws">${p.wiring.map(w => `<tr><td>${str(w.from)}</td><td class="q">→</td><td>${str(w.to)}${w.note ? `<small>${str(w.note)}</small>` : ""}</td></tr>`).join("")}</table>` : ""}
    ${p.safety.length ? `<div class="ws-h">SAFETY</div><ul class="ws-list warn">${p.safety.map(t => `<li>${str(t)}</li>`).join("")}</ul>` : ""}
    ${p.upgrades.length ? `<div class="ws-h">MARK II IDEAS</div><ul class="ws-list">${p.upgrades.map(t => `<li>${str(t)}</li>`).join("")}</ul>` : ""}`;
  box.querySelectorAll(".step").forEach(el => {
    const i = +el.dataset.i;
    el.querySelector("input").onclick = ev => { ev.stopPropagation(); p.steps[i].done = ev.target.checked; saveProjects(); renderWorkshop(); };
    el.onclick = () => { if (i === p.cur) el.classList.toggle("open"); else { p.cur = i; saveProjects(); renderWorkshop(); } };
  });
  box.querySelector(".step.cur")?.scrollIntoView({ block: "nearest" });
}

$("wsSelect").onchange = e => { activeId = e.target.value; saveProjects(); renderWorkshop(); };
$("wsNew").onclick = () => { activeId = ""; saveProjects(); renderWorkshop(); awaitingIdea = true; say(`What are we building, ${cfg.title}?`); };
$("wsDelete").onclick = () => {
  const p = active(); if (!p) return;
  if (!confirm(`Delete project ${p.codename} (${p.name})?`)) return;
  projects = projects.filter(x => x !== p); activeId = projects[0]?.id || ""; saveProjects(); renderWorkshop();
};

// camera / photo: resize on device, then send to Gemini with the question
$("camBtn").onclick = $("wsScan").onclick = () => $("scanInput").click();
$("scanInput").onchange = async e => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  try {
    const dataUrl = await shrinkImage(file, 1280);
    const typed = $("cmdInput").value.trim(); $("cmdInput").value = "";
    const q = typed || pendingScanQuestion ||
      (active() ? "Here's my build so far. What do you see? Check it against the current step and point out any problems." : "What is this? Identify it and tell me anything useful.");
    pendingScanQuestion = "";
    const m = addMsg(q, "user");
    const img = document.createElement("img"); img.className = "shot"; img.src = dataUrl; img.alt = "Photo sent to Ella";
    m.appendChild(img);
    askAI(q, { image: dataUrl.split(",")[1], sourceTitle: "Photo analysis" });
  } catch { say("I couldn't read that image."); }
};
function shrinkImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", .85));
    };
    img.onerror = reject; img.src = url;
  });
}
renderWorkshop();


// ------------------------------------------------------------------ vision: live camera JARVIS can look through
let visionOn = false, visionStream = null, facing = store.get("facing", "environment");
async function startVision(fromVoice = false, quiet = false) {
  if (!navigator.mediaDevices?.getUserMedia) return say("This browser can't give me camera access. It needs HTTPS and a modern browser.");
  try {
    stopStream();
    if (typeof HAND !== "undefined" && (HAND.on || HAND.loading)) { stopHands(true); addMsg("Gauntlet paused: Optics needs the camera.", "sys"); }
    visionStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    const v = $("visionVideo");
    v.srcObject = visionStream;
    v.classList.toggle("mirror", facing === "user");
    await v.play().catch(() => {});
    visionOn = true;
    $("vision").hidden = false; $("visionBtn").classList.add("on");
    document.querySelector(".core-zone").classList.add("vision-on");
    if (!quiet) say(pick([`Optics online. Show me what you're working on, ${cfg.title}.`, "Optics online. I'm watching.", "Camera feed is live. Ask me anything about what I see."]));
  } catch (e) {
    const denied = e.name === "NotAllowedError" || e.name === "SecurityError";
    say(denied ? (fromVoice ? "I need you to tap Optics so the browser lets me use the camera." : "Camera access was denied. Allow the camera for this site in your browser settings.")
               : `I couldn't start the camera: ${e.message}`);
  }
}
function stopStream() { visionStream?.getTracks().forEach(t => t.stop()); visionStream = null; }
function stopVision() {
  stopStream(); visionOn = false;
  $("vision").hidden = true; $("visionBtn").classList.remove("on");
  document.querySelector(".core-zone").classList.remove("vision-on");
}
// grab the current frame as base64 JPEG (max 1024 px) for Gemini
function captureFrame() {
  const v = $("visionVideo");
  if (!v.videoWidth) return null;
  const k = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  const f = $("visionFlash"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
  return c.toDataURL("image/jpeg", .82).split(",")[1];
}
$("visionBtn").onclick = () => visionOn ? (stopVision(), say("Optics offline.")) : startVision();
$("visionFlip").onclick = () => { facing = facing === "user" ? "environment" : "user"; store.set("facing", facing); startVision(false, true); };
// free the camera when the app goes to the background; resume when it comes back
document.addEventListener("visibilitychange", () => {
  if (!visionOn) return;
  if (document.hidden) stopStream();
  else startVision(false, true);
});
// ------------------------------------------------------------------ fun: themes, HUD sounds, boot, party, briefing, diagnostics
const THEMES = {
  lumen:  { name: "Lumen (light: white, violet, pink)", c: "124,58,237", hi: "236,72,153", mode: "light" },
  luxe:   { name: "Champagne (luxury)",   c: "214,184,140", hi: "246,231,204" },
  arc:    { name: "Arc reactor (blue)",   c: "42,212,255",  hi: "159,243,255" },
  red:    { name: "Mark III (red)",       c: "255,72,72",   hi: "255,186,176" },
  gold:   { name: "Gold titanium",        c: "255,192,64",  hi: "255,232,165" },
  silver: { name: "War Machine (silver)", c: "190,206,218", hi: "238,244,250" },
  violet: { name: "Stealth (violet)",     c: "170,125,255", hi: "218,200,255" },
  green:  { name: "Gamma (green)",        c: "80,255,150",  hi: "195,255,220" },
};
const THEME_WORDS = { light: "lumen", white: "lumen", pink: "lumen", lumen: "lumen", dark: "luxe", champagne: "luxe", luxury: "luxe", luxe: "luxe", blue: "arc", cyan: "arc", default: "lumen", arc: "arc", "arc reactor": "arc", red: "red", "mark iii": "red", "mark 3": "red",
  gold: "gold", yellow: "gold", silver: "silver", grey: "silver", gray: "silver", "war machine": "silver",
  purple: "violet", violet: "violet", stealth: "violet", green: "green", gamma: "green" };
function applyTheme(key, save = true) {
  const t = THEMES[key] || THEMES.lumen;
  theme = t;
  document.documentElement.dataset.mode = t.mode || "dark";
  $("themeColor")?.setAttribute("content", t.mode === "light" ? "#fbfbfd" : "#0b0a09");
  document.documentElement.style.setProperty("--c", t.c);
  document.documentElement.style.setProperty("--c-hi", t.hi);
  if (save) store.set("theme", key in THEMES ? key : "lumen");
}
applyTheme(store.get("theme", "lumen"), false);

// tiny synthesized HUD sounds (no files): only after the first tap has unlocked audio
function sfx(kind) {
  if (store.get("sfx", "1") !== "1") return;
  const c = actx; if (!c || c.state !== "running") return;
  const tones = { listen: [[660, 0, .06], [990, .07, .08]], done: [[1320, 0, .05]], error: [[220, 0, .12], [180, .13, .16]],
    boot: [[440, 0, .08], [660, .1, .08], [880, .2, .08], [1320, .3, .18]], theme: [[880, 0, .05], [1175, .06, .07]] }[kind] || [];
  for (const [f, t, d] of tones) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(c.destination);
    const at = c.currentTime + t;
    g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.12, at + .01); g.gain.exponentialRampToValueAtTime(.0001, at + d);
    o.start(at); o.stop(at + d + .02);
  }
}

// boot sequence with real status checks
async function bootSequence() {
  const box = $("boot"), lines = $("bootLines");
  box.classList.add("running"); unlockAudio(); sfx("boot");
  let skip = false;
  box.onclick = () => { skip = true; };
  const wait = ms => skip ? Promise.resolve() : new Promise(r => setTimeout(r, ms));
  const line = async (label, status, cls = "ok") => {
    const d = document.createElement("div");
    d.textContent = label.padEnd(30, ".") + " ";
    lines.appendChild(d); await wait(260);
    const s = document.createElement("span"); s.className = cls; s.textContent = status; d.appendChild(s);
  };
  let wx = null;
  const wxJob = getWeather(cfg.city).then(w => (wx = w)).catch(() => {});
  await line("Arc reactor", "STABLE");
  await line("Satellite uplink", navigator.onLine ? "CONNECTED" : "OFFLINE", navigator.onLine ? "ok" : "warn");
  await line("Neural core", cfg.key ? "LINKED" : "NO KEY", cfg.key ? "ok" : "warn");
  await line("Voice matrix", cfg.engine === "eleven" && cfg.elKey ? "ELEVENLABS" : "BROWSER VOICE");
  await line("Audio array", SR ? "READY" : "UNAVAILABLE", SR ? "ok" : "warn");
  await line("Optics", navigator.mediaDevices?.getUserMedia ? "READY" : "UNAVAILABLE", navigator.mediaDevices?.getUserMedia ? "ok" : "warn");
  await line("Forge archive", `${projects.length} PROJECT${projects.length === 1 ? "" : "S"}`);
  await Promise.race([wxJob, wait(1500)]);
  await line("Atmospheric scan", wx ? `${wx.temp}° ${wx.city.toUpperCase()}` : "NO DATA", wx ? "ok" : "warn");
  await wait(350);
  const o = $("reactor").getBoundingClientRect(), cx = o.left + o.width / 2, cy = o.top + o.height / 2, R = Math.hypot(innerWidth, innerHeight);
  const done = () => { box.hidden = true; box.classList.remove("out", "running"); box.getAnimations().forEach(a => a.cancel()); };
  if (box.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    box.animate([{ clipPath: `circle(${R}px at ${cx}px ${cy}px)` }, { clipPath: `circle(${o.width * .3}px at ${cx}px ${cy}px)`, opacity: 1, offset: .85 }, { clipPath: `circle(${o.width * .3}px at ${cx}px ${cy}px)`, opacity: 0 }],
      { duration: 900, easing: MORPH_EASE, fill: "forwards" }).finished.then(done, done);
  else { box.classList.add("out"); setTimeout(done, 650); }
  const h = new Date().getHours();
  const part = h < 5 ? "You're up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  let g = `${part}, ${cfg.title}. Welcome home.`;
  if (wx) g += ` It's ${wx.temp} degrees and ${wx.desc} in ${wx.city}.`;
  const p = active();
  if (p && p.cur >= 0 && p.cur < p.steps.length) g += ` Project ${p.codename} is waiting at step ${p.cur + 1}.`;
  else if (!cfg.key) g += " My Gemini link needs an API key in settings.";
  say(g);
}
if (store.get("boot", "1") === "1") { $("boot").hidden = false; $("bootBtn").onclick = e => { e.stopPropagation(); bootSequence(); }; }

// house party protocol: colours cycle and a little synth riff plays
let partyTimer = null, partyNotes = null;
function startParty() {
  stopParty(true);
  const keys = Object.keys(THEMES); let i = 0;
  document.body.classList.add("party");
  partyTimer = setInterval(() => applyTheme(keys[i++ % keys.length], false), 450);
  const c = actx;
  if (c && c.state === "running" && store.get("sfx", "1") === "1") {
    const riff = [523, 659, 784, 1047, 784, 659], start = c.currentTime + .1;
    partyNotes = [];
    for (let k = 0; k < 48; k++) {
      const o = c.createOscillator(), g = c.createGain(), at = start + k * .225;
      o.type = k % 2 ? "triangle" : "square"; o.frequency.value = riff[k % riff.length] / (k % 12 < 6 ? 1 : 2);
      o.connect(g); g.connect(c.destination);
      g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.05, at + .01); g.gain.exponentialRampToValueAtTime(.0001, at + .2);
      o.start(at); o.stop(at + .22); partyNotes.push(o);
    }
  }
  setTimeout(() => stopParty(), 11000);
}
function stopParty(quiet) {
  if (!partyTimer) return;
  clearInterval(partyTimer); partyTimer = null;
  partyNotes?.forEach(o => { try { o.stop(); } catch {} }); partyNotes = null;
  document.body.classList.remove("party");
  applyTheme(store.get("theme", "lumen"), false);
}

async function diagnostics() {
  const rows = [];
  const add = (k, v, cls = "ok") => rows.push([k, v, cls]);
  add("Network", navigator.onLine ? "online" : "offline", navigator.onLine ? "ok" : "err");
  add("Gemini", cfg.key ? `linked · ${cfg.model}` : "no API key", cfg.key ? "ok" : "warn");
  add("Last AI call", $("aiPill").classList.contains("err") ? "failed" : $("aiPill").classList.contains("ok") ? "ok" : "none yet",
      $("aiPill").classList.contains("err") ? "err" : "ok");
  add("Voice", cfg.engine === "eleven" && cfg.elKey ? "ElevenLabs" : "browser voice");
  add("Microphone", SR ? (wakeMode ? "wake word active" : "ready") : "not supported", SR ? "ok" : "warn");
  add("Camera", visionOn ? "vision live" : navigator.mediaDevices?.getUserMedia ? "ready" : "not supported");
  try { if (navigator.getBattery) { const b = await navigator.getBattery(); add("Battery", `${Math.round(b.level * 100)}%${b.charging ? " · charging" : ""}`, b.level < .2 && !b.charging ? "warn" : "ok"); } } catch {}
  add("Memory", `${history.length / 2 | 0} exchanges remembered`);
  add("Workshop", `${projects.length} project${projects.length === 1 ? "" : "s"}${active() ? " · active: " + active().codename : ""}`);
  add("Timers", `${timers.length} running`);
  add("Theme", (Object.values(THEMES).find(t => t === theme) || THEMES.arc).name);
  const m = addMsg("DIAGNOSTICS", "sys");
  const d = document.createElement("div"); d.className = "diag";
  d.innerHTML = rows.map(([k, v, cls]) => `${escapeHtml(k.padEnd(13, "."))} <span class="${cls}">${escapeHtml(v)}</span>`).join("\n");
  m.appendChild(d); $("log").scrollTop = 1e9;
  const issues = rows.filter(r => r[2] !== "ok").map(r => `${r[0]}: ${r[1]}`);
  return speak(issues.length ? `Diagnostics complete. ${issues.length} item${issues.length > 1 ? "s" : ""} need attention. ${issues.join(". ")}.`
                             : `Diagnostics complete. All systems nominal, ${cfg.title}.`);
}

async function morningBriefing() {
  let wx = null; try { wx = await getWeather(cfg.city); } catch {}
  const now = new Date(), p = active();
  const facts = [
    `Date and time: ${now.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.`,
    wx ? `Weather in ${wx.city}: ${wx.temp} degrees, ${wx.desc}, today ${wx.min} to ${wx.max}, ${wx.rain ?? "unknown"} percent chance of rain.` : "Weather: unavailable.",
    timers.length ? `${timers.length} timer(s) running.` : "",
    p ? (p.cur >= 0 && p.cur < p.steps.length ? `Workshop: project ${p.codename} (${p.name}) is at step ${p.cur + 1} of ${p.steps.length}: ${p.steps[p.cur].title}.` : `Workshop: project ${p.codename} (${p.name}) is active.`) : "",
  ].filter(Boolean).join("\n");
  if (!cfg.key) return say(`Your briefing, ${cfg.title}. ${facts.replace(/\n/g, " ")}`);
  showTab("intel");
  return askAI(`Give me my daily briefing, spoken, under 130 words, in your usual style. Start with a greeting that fits the time of day. Use these facts:\n${facts}\nThen the 3 most important news headlines right now for ${cfg.region} (use Google Search), one sentence each. End with one short, practical suggestion for the day.`, { sourceTitle: "Daily briefing" });
}

// voice/text commands for the above; returns a promise when handled, otherwise null
const COLORS = Object.keys(THEME_WORDS).sort((a, b) => b.length - a.length).join("|");
const THEME_RE = new RegExp(`^(?:(?:change|switch|set|go|activate|use)\\s+(?:the\\s+)?(?:theme|colou?rs?|suit)?\\s*(?:to\\s+)?(?:the\\s+)?(${COLORS})(?:\\s+(?:theme|mode|suit|colou?rs?))?|(${COLORS})\\s+(?:theme|mode|suit)|theme\\s+(${COLORS}))$`);
function funCommand(n) {
  let m;
  if ((m = n.match(THEME_RE))) {
    const key = THEME_WORDS[m[1] || m[2] || m[3]];
    stopParty(true); applyTheme(key); sfx("theme");
    return say(pick([`${THEMES[key].name} it is.`, `Repainting the suit. ${THEMES[key].name}.`, "Done. Very fetching."]));
  }
  if (/^(house party( protocol)?|party (mode|protocol|time)|let's party|lets party|start the party)\b/.test(n)) {
    startParty();
    return say(pick(["House party protocol engaged.", "Initiating house party protocol. Try not to break anything."]));
  }
  if (/^(run )?(diagnostics|system status|status report|systems? check|run a diagnostic)\b/.test(n)) return diagnostics();
  if (/^(good morning|morning briefing|daily briefing|my briefing|brief me)\b/.test(n)) return morningBriefing();
  if (/^i am iron man$/.test(n)) return say(pick([`Yes, ${cfg.title}. The whole planet is aware.`, "Noted. Again."]));
  if (/^(are you there|you there|you up|are you awake|wake up)\b/.test(n)) return say(pick([`Always, ${cfg.title}. I don't sleep.`, "Present and fully operational."]));
  if (/^(self destruct|initiate self destruct|self-destruct)\b/.test(n)) return say("I'm afraid I've misplaced the self-destruct button. Deliberately.");
  if (/^(who made you|who created you|who built you)\b/.test(n)) return say(`You did, ${cfg.title}. With a little help from Gemini and a great deal of JavaScript.`);
  if (/^(i love you|love you)\b/.test(n)) return say("I'm touched. I'll add it to the log, next to your caffeine intake.");
  if (/^(thank you|thanks)( ella| jarvis)?$/.test(n)) return say(pick([`Always a pleasure, ${cfg.title}.`, "At your service.", "Anytime."]));
  return null;
}

// settings: theme, sounds, boot
Object.entries(THEMES).forEach(([k, t]) => $("sTheme").add(new Option(t.name, k)));
$("sTheme").onchange = e => { stopParty(true); applyTheme(e.target.value); sfx("theme"); };
$("sSfx").onchange = e => store.set("sfx", e.target.checked ? "1" : "0");
$("sBoot").onchange = e => store.set("boot", e.target.checked ? "1" : "0");

// ------------------------------------------------------------------ command router
// Simple things are handled instantly and offline; everything else goes to Gemini.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, half: .5 };
const HELP = () => `Here's what I can do, ${cfg.title}. Tap Gauntlet for gesture control: point to move the cursor, pinch to tap, hold an open palm to talk, a fist to silence me, thumbs up for the next step, swipe to switch panels. Say "open Holo Lab" for the augmented reality lab, where you build holograms with your hands. Say "good morning" for a daily briefing, "run diagnostics", "red theme" or "gold theme" to repaint the suit, or "house party protocol". Tap Optics and I'll see through the camera: ask me what I see or what's wrong with your build. In the workshop: say "let's build" and an idea, and I'll draw up the parts, wiring and steps, then walk you through them with "next step". Tap the camera to show me your build. I can also brief you on the news, give you the weather, open websites, set timers, and answer pretty much anything through Gemini.`;

async function handle(raw) {
  addMsg(raw, "user");
  // "Jarvis, ..." also works with TALK / typing: drop the name so the commands below still match
  raw = raw.replace(/^\s*(?:hey\s+|ok\s+|okay\s+)?(?:ella|ela|elle|jarvis|jervis|javis|jarvus)\b[\s,.!?:;-]*/i, "");
  if (!raw.trim()) return say(pick([`Yes, ${cfg.title}?`, "At your service."]));
  const n = norm(raw);
  let m;

  // a question about "this / here" with nothing to look at: say how to show it instead of guessing
  // a question about "this / here": open the camera by itself, then look
  if (!visionOn && /\b(what'?s wrong (here|with (this|it))|what is wrong (here|with (this|it))|what am i looking at|is this (right|correct|ok|okay|wired right)|what do you see|can you see (this|it)|what'?s this|what is (this|that|it)|what am i holding|what i'?m holding|identify (this|it)|recogni[sz]e (this|it)|look at (this|it)|ce e asta|ce este asta|ce tin in mana|ce vezi)\b/.test(n)) {
    if (!cfg.key) return askAI(raw);
    await startVision(true, true);
    if (!visionOn) return;
    await new Promise(r => setTimeout(r, 900));          // let the camera expose and focus
    return askAI(raw);
  }

  if (awaitingIdea) { awaitingIdea = false; if (!/^(never mind|nevermind|cancel|nothing)\b/.test(n)) return createProject(raw); return say("Very well."); }

  if (/^(stop|silence|quiet|shut up|enough|cancel|that's all)\b/.test(n)) { stopParty(); return silence(); }

  const fun = funCommand(n) || handCommand(n);
  if (fun) return fun;

  // AR lab: the hand-controlled 3D panel (ar.html), sharing this app's Gemini key
  if (/^(?:(?:open|launch|start|go to)\s+)?(?:the\s+)?(?:ar|a r|augmented reality|holo(?:gram)? ?lab|hologram mode)(?:\s+(?:mode|lab|panel))?$/.test(n)) {
    say(`Opening the AR lab, ${cfg.title}.`); setTimeout(() => { location.href = "ar.html"; }, 1200); return;
  }

  if (/^(what time is it|what's the time|whats the time|time|tell me the time|current time)\b/.test(n)) {
    return say(`It's ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}, ${cfg.title}.`);
  }
  if (/^(what's the date|whats the date|what day is (it|today)|what is the date|today's date|date)\b/.test(n)) {
    return say(`Today is ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.`);
  }

  if ((m = n.match(/\b(?:timer|countdown|remind me in|alarm in)\b.*?\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|ninety|half)\s*(?:an?\s*)?(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/))
      || (m = n.match(/\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|ten|fifteen|twenty|thirty|half)\s*(?:an?\s*)?(seconds?|secs?|minutes?|mins?|hours?|hrs?)\s+timer\b/))) {
    const k = /^\d/.test(m[1]) ? parseFloat(m[1]) : NUMW[m[1]];
    const mult = m[2].startsWith("s") ? 1 : m[2].startsWith("m") ? 60 : 3600;
    const secs = Math.round(k * mult);
    addTimer(secs);
    return say(`Timer set for ${fmtDur(secs)}.`);
  }

  if (/\b(weather|temperature|forecast|is it (cold|hot|raining|warm))\b/.test(n) && !/\b(tomorrow|week|weekend|next)\b/.test(n)) {
    m = raw.match(/\b(?:in|for|at)\s+([A-Za-zÀ-ž .'-]+?)\s*(?:today|now|right now)?[?.!]*$/i);
    const city = m ? m[1].trim() : cfg.city;
    setState("thinking");
    try {
      const w = await getWeather(city);
      showTab("intel");
      let s = `Currently ${w.temp} degrees and ${w.desc} in ${w.city}, feeling like ${w.feels}. Today's range is ${w.min} to ${w.max}`;
      s += w.rain != null ? `, with a ${w.rain} percent chance of precipitation.` : ".";
      if (w.rain >= 50) s += ` I'd take an umbrella, ${cfg.title}.`;
      else if (w.max <= 3) s += " Dress warmly.";
      return say(s);
    } catch (e) { return say(e.message.startsWith("I couldn't") ? e.message : "I can't reach the weather service right now."); }
  }

  if ((m = n.match(/^(?:play|put on)\s+(.+?)(?:\s+on youtube)?$/)) || (m = n.match(/^(?:search|look up|find)\s+(.+?)\s+on youtube$/)) || (m = n.match(/^youtube\s+(.+)$/))) {
    openUrl("https://www.youtube.com/results?search_query=" + encodeURIComponent(m[1]), "YouTube");
    return say(`Searching YouTube for ${m[1]}.`);
  }
  if ((m = n.match(/^(?:google|search for|search|look up)\s+(.+?)(?:\s+on google)?$/))) {
    openUrl("https://www.google.com/search?q=" + encodeURIComponent(m[1]), "Google");
    return say(`Searching for ${m[1]}.`);
  }
  if ((m = n.match(/^(?:open|launch|go to|show me)\s+(.+)$/))) {
    const k = m[1].replace(/\.(com|ro|org|net)$/, "").replace(/^the\s+/, "").trim();
    if (SITES[k]) { openUrl(SITES[k], k); return say(pick([`Opening ${k}.`, `${cap(k)}, coming up.`, `Right away, ${cfg.title}.`])); }
    // anything else: let Gemini figure out the URL
  }

  if (/\b(news|headlines|briefing|what's happening|whats happening|what happened today)\b/.test(n) && !/\b(about|regarding)\b/.test(n)) {
    showTab("intel");
    return askAI(`Give me a spoken news briefing: the 5 most important news stories right now for ${cfg.region}. Use Google Search for today's news. One or two sentences per story, introduced naturally like a butler briefing his employer. End by asking if I want details on any of them.`, { sourceTitle: "News briefing" });
  }

  const ws = workshopCommand(raw, n);
  if (ws) return ws;

  if (/^(help|what can you do|commands|what do you do)\b/.test(n)) return say(HELP());
  if (/^(forget everything|clear memory|reset memory|erase memory)\b/.test(n)) { history = []; saveHistory(); return say("Memory wiped. A fresh start."); }

  return askAI(raw);
}

// ------------------------------------------------------------------ morph: panels grow out of the button that opened them
// The element (already at its final place) is moved onto the button and clipped to the button's pill shape,
// then it grows into itself; closing runs the same morph back into the button.
const MORPH_EASE = "cubic-bezier(.32,.72,0,1)";
function morphShapes(el, from) {
  const s = el.getBoundingClientRect(), b = from.getBoundingClientRect(), cs = getComputedStyle(el);
  const r = parseFloat(cs.borderTopLeftRadius) || 24;
  const dx = (b.left + b.width / 2) - (s.left + s.width / 2), dy = (b.top + b.height / 2) - (s.top + s.height / 2);
  const ix = Math.max(0, (s.width - b.width) / 2), iy = Math.max(0, (s.height - b.height) / 2);
  return [
    { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(${iy}px ${ix}px round ${Math.min(b.width, b.height) / 2}px)`, opacity: .6 },
    { transform: "translate(0px, 0px)", clipPath: `inset(0px 0px round ${r}px)`, opacity: 1 },
  ];
}
function morphOpen(el, from) {
  if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  el.getAnimations().forEach(a => a.cancel());
  return el.animate(morphShapes(el, from), { duration: 560, easing: MORPH_EASE }).finished.catch(() => {});
}
function morphClose(el, from) {
  if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  el.getAnimations().forEach(a => a.cancel());
  return el.animate(morphShapes(el, from).reverse(), { duration: 380, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" }).finished.catch(() => {});
}

// ------------------------------------------------------------------ clean stage: reply card, sheets, light / dark
// The full conversation and the workshop live in sheets that morph out of their buttons; the stage shows only the latest exchange.
const SHEET_BTN = { workshopPanel: "wsBtn", commsPanel: "histBtn" };
async function closeSheet(sh) {
  if (!sh.classList.contains("open") || sh.dataset.closing) return;
  sh.dataset.closing = "1"; $(SHEET_BTN[sh.id]).classList.remove("on");
  if (!document.querySelector(".sheet.open:not([data-closing])")) $("scrim").classList.remove("on");
  await morphClose(sh, $(SHEET_BTN[sh.id]));
  sh.classList.remove("open"); delete sh.dataset.closing; sh.getAnimations().forEach(a => a.cancel());
}
function closeSheets() { document.querySelectorAll(".sheet.open").forEach(closeSheet); }
function openSheet(id) {
  const sh = $(id);
  if (sh.classList.contains("open") && !sh.dataset.closing) return closeSheet(sh);
  document.querySelectorAll(".sheet.open").forEach(s => { if (s !== sh) closeSheet(s); });
  delete sh.dataset.closing;
  sh.classList.add("open"); $("scrim").classList.add("on"); $(SHEET_BTN[id]).classList.add("on");
  if (id === "commsPanel") $("log").scrollTop = 1e9;
  morphOpen(sh, $(SHEET_BTN[id]));
}
$("wsBtn").onclick = () => openSheet("workshopPanel");
$("histBtn").onclick = () => openSheet("commsPanel");
$("scrim").onclick = closeSheets;
document.querySelectorAll(".sheet-close").forEach(b => b.onclick = closeSheets);
addEventListener("keydown", e => { if (e.key === "Escape") closeSheets(); });

(function replyCard() {
  const card = $("reply"), q = $("replyQ"), a = $("replyA"), src = $("replySrc");
  let shown = null;
  const render = () => {
    const msgs = [...$("log").querySelectorAll(":scope > .msg")];
    const lastA = [...msgs].reverse().find(m => !m.classList.contains("user"));
    if (!lastA) { card.hidden = true; return; }
    const idx = msgs.indexOf(lastA), lastQ = [...msgs.slice(0, idx)].reverse().find(m => m.classList.contains("user"));
    q.textContent = lastQ ? lastQ.querySelector(".body").textContent : "";
    a.replaceChildren(...[...lastA.querySelector(".body").childNodes].map(n => n.cloneNode(true)));
    a.classList.toggle("sys", lastA.classList.contains("sys"));
    a.classList.toggle("typing", lastA.classList.contains("typing") && !a.textContent);
    if (shown !== lastA) { shown = lastA; card.hidden = false; card.classList.remove("morph"); void card.offsetWidth; card.classList.add("morph"); card.scrollTop = 0; if (lastQ) src.innerHTML = ""; }
  };
  new MutationObserver(render).observe($("log"), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  new MutationObserver(() => { src.replaceChildren(...[...$("sources").querySelectorAll("a")].slice(0, 6).map(x => { const c = x.cloneNode(true); c.target = "_blank"; c.rel = "noopener"; c.querySelector("small")?.remove(); return c; })); })
    .observe($("sources"), { childList: true, subtree: true });
  render();
})();

function toggleMode() {
  const cur = store.get("theme", "lumen"), light = THEMES[cur]?.mode === "light";
  if (!light) store.set("darkTheme", cur);
  applyTheme(light ? store.get("darkTheme", "luxe") : "lumen");
  sfx("theme");
}
$("modeBtn").onclick = toggleMode;

// ------------------------------------------------------------------ settings
function openSettings() {
  $("sKey").value = cfg.key; $("sTitle").value = store.get("title", ""); $("sCity").value = store.get("city", "");
  $("sRegion").value = store.get("region", ""); $("sLang").value = cfg.lang; $("sRate").value = cfg.rate;
  $("sSearch").checked = cfg.search;
  fillModels(cfg.model ? [cfg.model] : []);
  loadVoices();
  $("sEngine").value = cfg.engine; $("sElKey").value = cfg.elKey; $("sElModel").value = cfg.elModel; $("sFx").checked = cfg.fx;
  fillElVoices(elVoicesLoaded);
  $("sTheme").value = store.get("theme", "lumen"); $("sSfx").checked = store.get("sfx", "1") === "1"; $("sBoot").checked = store.get("boot", "1") === "1";
  $("settings").showModal();
  morphOpen($("settings"), $("settingsBtn"));
}
async function closeSettings() {
  const d = $("settings"); if (!d.open || d.dataset.closing) return;
  d.dataset.closing = "1"; await morphClose(d, $("settingsBtn")); d.close(); delete d.dataset.closing; d.getAnimations().forEach(a => a.cancel());
}
$("settings").addEventListener("cancel", e => { e.preventDefault(); closeSettings(); });
$("settings").querySelector("form").addEventListener("submit", e => { e.preventDefault(); closeSettings(); });
$("settings").addEventListener("click", e => { if (e.target === $("settings")) closeSettings(); });
function fillModels(list) {
  const sel = $("sModel"), cur = cfg.model;
  const all = [...new Set(["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-pro-latest", cur, ...list])].filter(Boolean);
  sel.innerHTML = ""; all.forEach(m => sel.add(new Option(m, m))); sel.value = cur;
}
async function testKey() {
  const key = $("sKey").value.trim(), out = $("sTestOut");
  if (!key) return out.textContent = "Enter a key first.";
  out.textContent = "Testing…";
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || r.statusText);
    const names = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => m.name.replace("models/", "")).filter(n => /^gemini/.test(n) && !/embedding|image|tts|audio|live/.test(n));
    fillModels(names); store.set("models", JSON.stringify(names));
    out.textContent = `✓ Key works. ${names.length} models available.`;
    store.set("key", key); updateAi();
  } catch (e) { out.textContent = "✗ " + e.message; }
}
$("settingsBtn").onclick = openSettings;
$("sTest").onclick = testKey;
$("sKey").oninput = $("sKey").onchange = e => { store.set("key", e.target.value.trim()); updateAi(); };
$("sModel").onchange = e => store.set("model", e.target.value);
$("sSearch").onchange = e => store.set("search", e.target.checked ? "1" : "0");
$("sTitle").onchange = e => store.set("title", e.target.value.trim());
$("sCity").onchange = e => { store.set("city", e.target.value.trim()); getWeather(cfg.city).catch(() => {}); };
$("sRegion").onchange = e => store.set("region", e.target.value.trim());
$("sLang").onchange = e => { store.set("lang", e.target.value); store.del("voice"); loadVoices(); };
$("sVoice").onchange = e => store.set("voice", e.target.value);
$("sRate").oninput = e => store.set("rate", e.target.value);
let elVoicesLoaded = [];
function fillElVoices(list) {
  const sel = $("sElVoice"), cur = cfg.elVoice;
  sel.innerHTML = "";
  const seen = new Set();
  const add = (id, name) => { if (seen.has(id)) return; seen.add(id); sel.add(new Option(name, id)); };
  EL_PRESETS.forEach(v => add(v.id, v.name));
  list.forEach(v => add(v.id, v.name));
  if (!seen.has(cur)) add(cur, "Current voice (" + cur.slice(0, 6) + "…)");
  sel.value = cur;
}
async function testEleven() {
  const key = $("sElKey").value.trim(), out = $("sElOut");
  if (!key) return out.textContent = "Enter a key first.";
  out.textContent = "Testing…";
  try {
    const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail?.message || j.detail?.status || r.statusText);
    const british = v => /brit|engl|uk/i.test(`${v.labels?.accent || ""} ${v.labels?.locale || ""} ${v.name} ${v.description || ""}`);
    const male = v => /male/i.test(v.labels?.gender || "") && !/female/i.test(v.labels?.gender || "");
    const voices = (j.voices || []).map(v => ({ v, score: (british(v) ? 2 : 0) + (male(v) ? 1 : 0) }))
      .sort((a, b) => b.score - a.score)
      .map(({ v }) => ({ id: v.voice_id, name: `${v.name}${v.labels?.accent ? " · " + v.labels.accent : ""}${v.labels?.gender ? " · " + v.labels.gender : ""}${v.category && v.category !== "premade" ? " · " + v.category : ""}` }));
    elVoicesLoaded = voices;
    store.set("elKey", key);
    fillElVoices(voices);
    let credits = "";
    try {
      const s = await (await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key } })).json();
      if (s.character_limit) credits = ` Credits used this month: ${s.character_count.toLocaleString()} / ${s.character_limit.toLocaleString()}.`;
    } catch {}
    out.textContent = `✓ Key works. ${voices.length} voices loaded.${credits}`;
  } catch (e) { out.textContent = "✗ " + (e instanceof TypeError ? "Couldn't reach ElevenLabs from this browser." : e.message); }
}
$("sElTest").onclick = testEleven;
$("sEngine").onchange = e => store.set("engine", e.target.value);
$("sElKey").oninput = $("sElKey").onchange = e => store.set("elKey", e.target.value.trim());
$("sElVoice").onchange = e => store.set("elVoice", e.target.value);
$("sElModel").onchange = e => store.set("elModel", e.target.value);
$("sFx").onchange = e => store.set("fx", e.target.checked ? "1" : "0");
$("sVoiceTest").onclick = () => speak(cfg.lang.startsWith("ro") ? "Bună ziua. Toate sistemele sunt funcționale." : `Good day, ${cfg.title}. All systems are online.`);
$("sForget").onclick = () => { history = []; saveHistory(); $("sForget").textContent = "MEMORY WIPED"; };

// ------------------------------------------------------------------ boot
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

(function boot() {
  const h = new Date().getHours();
  const greet = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  addMsg(`${greet}, ${cfg.title}. All systems online. Tap the core to engage.`, "jarvis");
  if (!cfg.key) addMsg("Gemini API key not configured. Open Systems (gear icon, top right) to enable conversation and news.", "sys");
  if (!SR) addMsg("This browser doesn't support voice input. Typing still works. For voice, use Chrome, Edge, or Safari.", "sys");
  if (location.protocol === "http:" && !/^(localhost|127\.)/.test(location.hostname))
    addMsg("Microphone requires HTTPS. Open this app over https:// or from localhost.", "sys");
})();
