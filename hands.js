"use strict";
// ===================================================================
//  Hand control. MediaPipe finds 21 points per hand; everything after
//  that is ours: 3D joint-angle gesture classifier, One Euro smoothing,
//  temporal voting with hysteresis, look-back clicks and per-user
//  pinch calibration.
// ===================================================================

const HAND_MODEL = "models/hand_landmarker.task";
const MP_BUNDLE = "./vendor/mediapipe/vision_bundle_esm.js";
const MP_WASM = "vendor/mediapipe/wasm";

// landmark indices
const WRIST = 0, THUMB = [1, 2, 3, 4], INDEX = [5, 6, 7, 8], MIDDLE = [9, 10, 11, 12], RING = [13, 14, 15, 16], PINKY = [17, 18, 19, 20];
const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

// ------------------------------------------------------------------ geometry (3D, metric world landmarks)
const vsub = (a, b) => [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)];
const vlen = v => Math.hypot(v[0], v[1], v[2]);
const dist = (a, b) => vlen(vsub(a, b));
function angleDeg(u, v) {
  const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / ((vlen(u) * vlen(v)) || 1e-9);
  return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI;
}
// total bend of a finger: knuckle + middle + end joint. ~0° straight, 180°+ curled into a fist.
function fingerBend(w, [a, b, c, d]) {
  return angleDeg(vsub(w[a], w[WRIST]), vsub(w[b], w[a])) + angleDeg(vsub(w[b], w[a]), vsub(w[c], w[b])) + angleDeg(vsub(w[c], w[b]), vsub(w[d], w[c]));
}
function thumbBend(w) {
  return angleDeg(vsub(w[2], w[1]), vsub(w[3], w[2])) + angleDeg(vsub(w[3], w[2]), vsub(w[4], w[3]));
}

// ------------------------------------------------------------------ classifier (pure: easy to test)
// w = world landmarks (meters), img = image landmarks (0..1, y down), cal = pinch thresholds, wasPinching = hysteresis state
function classifyHand(w, img, cal, wasPinching) {
  const palm = dist(w[WRIST], w[9]) || 1e-6;                   // hand size: makes everything scale-free
  const bends = [INDEX, MIDDLE, RING, PINKY].map(f => fingerBend(w, f));
  const ext = bends.map(b => b < 75), curled = bends.map(b => b > 125);
  const pinchRatio = dist(w[4], w[8]) / palm;
  const pinching = bends[0] < 170 && (wasPinching ? pinchRatio < cal.off : pinchRatio < cal.on);
  const thumbOut = thumbBend(w) < 55 && dist(w[4], w[5]) / palm > .45;
  const thumbUp = thumbOut && img[4].y < Math.min(img[5].y, img[8].y, img[12].y, img[16].y, img[20].y) - .03;
  let label = "none";
  if (pinching) label = "pinch";
  else if (curled.every(Boolean)) label = thumbUp ? "thumbsup" : "fist";
  else if (ext.every(Boolean)) label = "palm";
  else if (ext[0] && ext[1] && curled[2] && curled[3]) label = "peace";
  else if (ext[0] && curled[1] && curled[2] && curled[3]) label = "point";
  return { label, pinchRatio, pinching, bends };
}

// ------------------------------------------------------------------ One Euro filter: smooth when still, responsive when moving
class OneEuro {
  constructor(minCutoff = 1.0, beta = 0.008, dCutoff = 1.0) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0, t: 0 }); }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  reset() { this.x = null; }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; this.dx = 0; return x; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

// ------------------------------------------------------------------ runtime state
const HAND = {
  on: false, loading: false, landmarker: null, stream: null, raf: 0, lastVideoTime: -1,
  votes: [], stable: "none", stableSince: 0, fired: false, lastFire: 0,
  pinching: false, pinchStart: 0, pinchStartPos: null, lastPinchPos: null, scrolled: false,
  fx: new OneEuro(), fy: new OneEuro(), trail: [], palmTrail: [], lastSwipe: 0, hoverEl: null, seen: 0,
  calibrating: null,
};
function handCal() {
  try { const c = JSON.parse(store.get("handCal", "")); if (c.on > 0 && c.off > c.on) return c; } catch {}
  return { on: .28, off: .40 };
}

// ------------------------------------------------------------------ start / stop
async function startHands() {
  if (HAND.on || HAND.loading) return;
  if (!navigator.mediaDevices?.getUserMedia) return say("This browser can't give me camera access.");
  if (visionOn) { stopVision(); addMsg("Optics paused: the Gauntlet needs the front camera.", "sys"); }
  HAND.loading = true; $("handsBtn").classList.add("on"); $("handLabel").textContent = "CALIBRATING GAUNTLET…";
  $("hands").hidden = false;
  try {
    if (!HAND.landmarker) {
      const { FilesetResolver, HandLandmarker } = await import(MP_BUNDLE);
      const files = await FilesetResolver.forVisionTasks(new URL(MP_WASM, location.href).href);
      const opts = delegate => ({ baseOptions: { modelAssetPath: new URL(HAND_MODEL, location.href).href, delegate },
        runningMode: "VIDEO", numHands: 1, minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .5 });
      try { HAND.landmarker = await HandLandmarker.createFromOptions(files, opts("GPU")); }
      catch { HAND.landmarker = await HandLandmarker.createFromOptions(files, opts("CPU")); }
    }
    HAND.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    const v = $("handVideo"); v.srcObject = HAND.stream; await v.play().catch(() => {});
    HAND.on = true; HAND.loading = false; HAND.lastVideoTime = -1;
    $("handLabel").textContent = "GAUNTLET ONLINE";
    HAND.raf = requestAnimationFrame(handLoop);
    say(pick(["Gauntlet online. Point to move, pinch to tap.", "Gesture interface active. Show me your hand."]));
  } catch (e) {
    HAND.loading = false; stopHands(true);
    const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
    say(denied ? "Camera access was denied. Allow the camera for this site and try again." : `I couldn't start hand tracking: ${e?.message || e}`);
  }
}
function stopHands(quiet) {
  cancelAnimationFrame(HAND.raf);
  HAND.stream?.getTracks().forEach(t => t.stop()); HAND.stream = null;
  HAND.on = false; HAND.loading = false; HAND.calibrating = null;
  $("hands").hidden = true; $("handCursor").hidden = true; $("handsBtn").classList.remove("on");
  setHover(null);
  if (!quiet) say("Gauntlet offline.");
}
$("handsBtn").onclick = () => HAND.on || HAND.loading ? stopHands() : startHands();
document.addEventListener("visibilitychange", () => {
  if (!HAND.on) return;
  if (document.hidden) { cancelAnimationFrame(HAND.raf); HAND.stream?.getTracks().forEach(t => t.stop()); HAND.stream = null; }
  else navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
    .then(s => { HAND.stream = s; $("handVideo").srcObject = s; $("handVideo").play().catch(() => {}); HAND.raf = requestAnimationFrame(handLoop); })
    .catch(() => stopHands(true));
});

// ------------------------------------------------------------------ main loop
function handLoop() {
  HAND.raf = requestAnimationFrame(handLoop);
  const v = $("handVideo");
  if (!HAND.landmarker || v.readyState < 2 || v.currentTime === HAND.lastVideoTime) return;
  HAND.lastVideoTime = v.currentTime;
  let res;
  try { res = HAND.landmarker.detectForVideo(v, performance.now()); } catch { return; }
  processHand(res?.worldLandmarks?.[0], res?.landmarks?.[0], performance.now());
}

// the decision layer: separate from the camera so it can be fed recorded or synthetic data
function processHand(w, img, now) {
  drawSkeleton(img);
  if (!w || !img) {
    HAND.votes = []; HAND.seen = 0; HAND.fx.reset(); HAND.fy.reset(); HAND.trail = []; HAND.palmTrail = [];
    if (HAND.pinching) endPinch(now, true);
    setStable("none", now); $("handCursor").hidden = true; setHover(null);
    return;
  }
  HAND.seen++;
  const cal = handCal();
  const c = classifyHand(w, img, cal, HAND.pinching);
  if (HAND.calibrating) return calibrateStep(c, now);

  // majority vote over the last 5 frames: one bad frame can't trigger anything
  HAND.votes.push(c.label); if (HAND.votes.length > 5) HAND.votes.shift();
  const counts = {}; HAND.votes.forEach(l => counts[l] = (counts[l] || 0) + 1);
  const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (n >= 3) setStable(top, now);

  // cursor: index fingertip, mirrored (front camera), central 70% of the frame mapped to the whole screen
  const W = innerWidth, H = innerHeight;
  const nx = Math.min(1, Math.max(0, (1 - img[8].x - .15) / .7)), ny = Math.min(1, Math.max(0, (img[8].y - .12) / .66));
  const x = HAND.fx.filter(nx * W, now / 1000), y = HAND.fy.filter(ny * H, now / 1000);
  HAND.trail.push({ x, y, t: now }); while (HAND.trail.length && now - HAND.trail[0].t > 400) HAND.trail.shift();

  // palm centre trail for swipes
  const pc = [0, 5, 9, 13, 17].reduce((s, i) => s + (1 - img[i].x), 0) / 5;
  HAND.palmTrail.push({ x: pc, t: now }); while (HAND.palmTrail.length && now - HAND.palmTrail[0].t > 300) HAND.palmTrail.shift();

  const showCursor = HAND.stable === "point" || HAND.stable === "pinch" || HAND.pinching;
  const cur = $("handCursor");
  cur.hidden = !showCursor;
  if (showCursor) { cur.style.transform = `translate(${x}px, ${y}px)`; setHover(targetAt(x, y)); } else setHover(null);

  // pinch = tap (short) or drag-scroll (held and moved)
  if (c.pinching && !HAND.pinching) startPinch(now);
  else if (!c.pinching && HAND.pinching) endPinch(now, false);
  HAND.pinching = c.pinching;
  cur.classList.toggle("pinch", HAND.pinching);
  if (HAND.pinching) dragScroll(x, y, now);

  detectSwipe(now);
  holdGestures(now);
}

function setStable(label, now) {
  if (label === HAND.stable) return;
  HAND.stable = label; HAND.stableSince = now; HAND.fired = false;
}

// ------------------------------------------------------------------ pinch: look-back tap + drag scroll
function posAgo(now, ms) {
  // where the cursor was just before the pinch started: pinching drags the fingertip, so aim from the past
  for (let i = HAND.trail.length - 1; i >= 0; i--) if (now - HAND.trail[i].t >= ms) return HAND.trail[i];
  return HAND.trail[0] || null;
}
function startPinch(now) {
  HAND.pinchStart = now; HAND.scrolled = false;
  const p = posAgo(now, 120); HAND.pinchStartPos = p ? { x: p.x, y: p.y } : null;
  HAND.lastPinchPos = HAND.trail[HAND.trail.length - 1] || null;
  sfx("listen");
}
function endPinch(now, lost) {
  HAND.pinching = false; $("handCursor").classList.remove("pinch");
  if (lost || HAND.scrolled || !HAND.pinchStartPos || now - HAND.pinchStart > 600) return;
  const el = targetAt(HAND.pinchStartPos.x, HAND.pinchStartPos.y);
  if (!el) return;
  ripple(HAND.pinchStartPos.x, HAND.pinchStartPos.y);
  if (el.matches("input:not([type=checkbox]):not([type=range]), textarea, select")) el.focus();
  else el.click();
}
function dragScroll(x, y, now) {
  const last = HAND.lastPinchPos; HAND.lastPinchPos = { x, y };
  if (!last || now - HAND.pinchStart < 200 || !HAND.pinchStartPos) return;
  if (!HAND.scrolled && Math.hypot(x - HAND.pinchStartPos.x, y - HAND.pinchStartPos.y) < 30) return;
  HAND.scrolled = true;
  let el = document.elementFromPoint(HAND.pinchStartPos.x, HAND.pinchStartPos.y);
  while (el && el !== document.body && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
  if (el && el !== document.body) el.scrollTop -= (y - last.y) * 1.6;
}
function targetAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el?.closest("button, a, input, select, textarea, .step, .ideas button, [role=button], .reactor") || null;
}
function setHover(el) {
  if (HAND.hoverEl === el) return;
  HAND.hoverEl?.classList.remove("hand-hover");
  HAND.hoverEl = el; el?.classList.add("hand-hover");
}
function ripple(x, y) {
  const r = document.createElement("div"); r.className = "hand-ripple"; r.style.left = x + "px"; r.style.top = y + "px";
  document.body.appendChild(r); setTimeout(() => r.remove(), 500);
}

// ------------------------------------------------------------------ swipes and hold gestures
function detectSwipe(now) {
  if (HAND.stable !== "palm" || now - HAND.lastSwipe < 900 || HAND.palmTrail.length < 4) return;
  const a = HAND.palmTrail[0], b = HAND.palmTrail[HAND.palmTrail.length - 1];
  const dx = b.x - a.x;
  if (Math.abs(dx) < .22 || b.t - a.t > 300) return;
  HAND.lastSwipe = now; HAND.stableSince = now; HAND.fired = true;     // a swipe must not also count as "hold palm"
  const order = innerWidth > 900 ? ["intel", "workshop"] : ["comms", "intel", "workshop"];
  const curTab = innerWidth > 900 ? sideTab : (document.querySelector("#tabs button.active")?.dataset.tab || "comms");
  const i = order.indexOf(curTab);
  const next = order[(i + (dx > 0 ? 1 : -1) + order.length) % order.length];
  showTab(next); sfx("theme"); gestureChip(dx > 0 ? "SWIPE →" : "← SWIPE", 1);
}
const HOLDS = {
  palm:     { ms: 800, label: "HOLD: TALK",       run: () => talk() },
  fist:     { ms: 700, label: "HOLD: SILENCE",    run: () => { stopParty(); silence(); } },
  thumbsup: { ms: 700, label: "HOLD: NEXT STEP",  run: () => active() ? handle("next step") : (sfx("done"), toast("👍 Acknowledged")) },
  peace:    { ms: 900, label: "HOLD: NEXT THEME", run: () => {
    const keys = Object.keys(THEMES), k = keys[(keys.indexOf(store.get("theme", "luxe")) + 1) % keys.length];
    stopParty(true); applyTheme(k); sfx("theme"); toast(THEMES[k].name);
  } },
};
function holdGestures(now) {
  const h = HOLDS[HAND.stable];
  if (!h) { gestureChip(HAND.stable === "point" ? "POINT" : HAND.stable === "pinch" ? "PINCH" : "", 0); return; }
  // the hand must also be still: a moving open palm is a swipe in progress
  const moving = HAND.palmTrail.length > 2 && Math.abs(HAND.palmTrail[HAND.palmTrail.length - 1].x - HAND.palmTrail[0].x) > .06;
  if (moving) { HAND.stableSince = now; gestureChip(h.label, 0); return; }
  const p = Math.min(1, (now - HAND.stableSince) / h.ms);
  gestureChip(h.label, HAND.fired ? 1 : p);
  if (!HAND.fired && p >= 1 && now - HAND.lastFire > 1200) { HAND.fired = true; HAND.lastFire = now; h.run(); }
}
function gestureChip(text, p) {
  const chip = $("handChip");
  chip.textContent = text; chip.style.setProperty("--p", p); chip.hidden = !text;
}

// ------------------------------------------------------------------ calibration: learns this user's pinch
function calibrateHands() {
  if (!HAND.on) { startHands().then(() => HAND.on && calibrateHands()); return Promise.resolve(); }
  HAND.calibrating = { phase: "open", samples: [], start: performance.now(), open: null };
  gestureChip("SPREAD THUMB AND INDEX", 0);
  return say("Calibration. Hold your hand up with thumb and index finger spread apart.");
}
function calibrateStep(c, now) {
  const k = HAND.calibrating;
  k.samples.push(c.pinchRatio);
  const p = Math.min(1, (now - k.start) / 2000);
  gestureChip(k.phase === "open" ? "SPREAD THUMB AND INDEX" : "NOW PINCH AND HOLD", p);
  if (p < 1) return;
  const med = arr => { const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1]; };
  if (k.phase === "open") {
    k.open = med(k.samples); k.phase = "closed"; k.samples = []; k.start = now + 1200;   // a moment to move the fingers
    say("Good. Now pinch thumb and index together and hold.");
    return;
  }
  const closed = med(k.samples.filter((_, i) => i > 5));
  HAND.calibrating = null;
  if (!(k.open > closed * 1.6)) { gestureChip("", 0); return say("Those two poses looked too similar. Let's try again later, with more light."); }
  const span = k.open - closed;
  // thresholds sit near the closed end, capped so a relaxed "point" never counts as a pinch
  const on = Math.min(.34, closed + span * .25), off = Math.min(.48, Math.max(on + .08, closed + span * .4));
  store.set("handCal", JSON.stringify({ on: +on.toFixed(3), off: +off.toFixed(3) }));
  gestureChip("", 0);
  say("Calibration saved. Pinches are tuned to your hand now.");
}

// ------------------------------------------------------------------ skeleton preview
function drawSkeleton(img) {
  const cv = $("handCanvas"), v = $("handVideo");
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * devicePixelRatio) { cv.width = W * devicePixelRatio; cv.height = H * devicePixelRatio; }
  const g = cv.getContext("2d");
  g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!img) return;
  // map video coordinates (object-fit: cover, mirrored) to the preview box
  const vw = v.videoWidth || 640, vh = v.videoHeight || 480, s = Math.max(W / vw, H / vh);
  const ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  const P = l => [W - (ox + l.x * vw * s), oy + l.y * vh * s];
  g.strokeStyle = `rgba(${theme.c}, .9)`; g.lineWidth = 2; g.shadowColor = `rgb(${theme.c})`; g.shadowBlur = 6;
  g.beginPath();
  for (const [a, b] of HAND_LINKS) { const [x1, y1] = P(img[a]), [x2, y2] = P(img[b]); g.moveTo(x1, y1); g.lineTo(x2, y2); }
  g.stroke();
  g.fillStyle = `rgb(${theme.hi})`;
  img.forEach((l, i) => { const [x, y] = P(l); g.beginPath(); g.arc(x, y, i % 4 === 0 ? 3.5 : 2.2, 0, 7); g.fill(); });
}

// ------------------------------------------------------------------ voice commands
function handCommand(n) {
  if (/^(hand control|hands?|gauntlet|gesture control|gestures)( on| mode)?$|^(activate|enable|start|turn on) (the )?(hand|gesture|gauntlet)s?( control)?\b/.test(n)) return startHands();
  if (/^(hand control|hands?|gauntlet|gesture control|gestures) off$|^(deactivate|disable|stop|turn off) (the )?(hand|gesture|gauntlet)s?( control)?\b/.test(n)) { stopHands(); return Promise.resolve(); }
  if (/^calibrate( my)? (hands?|gestures?|pinch)\b/.test(n)) return calibrateHands();
  return null;
}
