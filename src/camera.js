// Live camera: shows where the face should be, reads its angle, and takes the photo by itself.
import { setting } from './settings.js';
import { loadModels, yawOf, quickHair, liveParts, spread, POINTS } from './detect.js';

const $ = (id) => document.getElementById(id);
const HOLD = 900; // how long the position must be right, in ms
let stream, running = false, mode = 'user', since = 0, last, lock, sound;

export const cameraSupported = () => !!navigator.mediaDevices?.getUserMedia;

async function start(facing) {
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
  mode = stream.getVideoTracks()[0].getSettings().facingMode || facing;
  const v = $('video');
  v.srcObject = stream; v.classList.toggle('mirror', mode !== 'environment'); $('dots').classList.toggle('mirror', mode !== 'environment');
  await v.play();
}

function beep(high) { // heard when the screen is out of sight
  if (!setting('sound')) return;
  try {
    sound ??= new AudioContext(); sound.resume();
    const o = sound.createOscillator(), g = sound.createGain();
    o.frequency.value = high ? 1180 : 760; g.gain.setValueAtTime(0.15, sound.currentTime); g.gain.exponentialRampToValueAtTime(0.001, sound.currentTime + 0.18);
    o.connect(g).connect(sound.destination); o.start(); o.stop(sound.currentTime + 0.2);
  } catch { /* no sound is fine */ }
  navigator.vibrate?.(high ? [60, 40, 60] : 30);
}

const OPEN = 'Open your eyes, please.';
const lidGap = (lm, f) => { const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * f.width, (lm[a].y - lm[b].y) * f.height); return (d(159, 145) / d(33, 133) + d(386, 374) / d(362, 263)) / 2; };
const tip = (text, state = '') => { if ($('tip').textContent !== text) $('tip').textContent = text; $('cam-view').dataset.state = state; };

// What is still wrong with this frame? Nothing: returns ''.
function judge(kind, otherYaw, f, light) {
  if (light < 45) return 'Too dark. Find more light.';
  if (!f) return kind === 'side' && last?.yaw && Math.abs(last.yaw) > 35 ? 'Too far. Turn back a little.' : 'Put your head in the outline.';
  if (f.tall < 0.27) return 'Come closer.';
  if (f.tall > 0.46) return 'Move back a little.';
  if (f.top < 0.05) return mode === 'environment' ? 'Tilt the phone up a little.' : 'Lower your head a little, so all your hair shows.';
  if (Math.abs(f.x - 0.5) > (kind === 'side' ? 0.28 : 0.13) || Math.abs(f.y - 0.41) > 0.12) return 'Move your head into the outline.';
  if (kind === 'front') return Math.abs(f.yaw) > 11 ? 'Look straight at the camera.' : f.lids < 0.1 ? OPEN : '';
  if (otherYaw && f.yaw * otherYaw > 0 && Math.abs(f.yaw) > 15) return 'Now the other side, please.';
  if (Math.abs(f.yaw) < 34) return otherYaw ? 'Turn to the other side.' : 'Slowly turn your head to one side.';
  if (Math.abs(f.yaw) > 62) return 'Too far. Turn back a little.';
  return '';
}

/** Runs until closed. next() gives the photo still needed or null; take(canvas) returns a problem text or ''. */
export async function openCamera({ next, take, skip, turns }) {
  $('cam-view').hidden = false; document.body.classList.add('live');
  tip('Starting the camera…');
  try { sound ??= new AudioContext(); } catch { /* no sound is fine */ }
  let want = next();
  try { await start(want.kind === 'back' ? 'environment' : 'user'); } catch (e) { close(); throw e; }
  running = true; since = 0; last = undefined;
  lock = await navigator.wakeLock?.request('screen').catch(() => {});
  const video = $('video'), small = document.createElement('canvas'), g = small.getContext('2d', { willReadFrequently: true });
  let force = false, pause = 0, shown, intro = '', shown2 = 1, top = null, looked = 0, asked; // shown2: height of the visible part, in camera pixels
  const grab = () => { const c = document.createElement('canvas'), k = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight)); c.width = video.videoWidth * k; c.height = video.videoHeight * k; c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, c.width, c.height); return c; };
  // Keep the steadiest reading for every few degrees of turn.
  const collect = (f, lm, frame, kind, px) => {
    const still = last ? Math.hypot(f.x - last.x, f.y - last.y) + Math.abs(f.yaw - last.yaw) / 200 : 1;
    if (kind === 'front' || f.tall < 0.2 || still > 0.05 || Math.abs(f.yaw) < 8 || Math.abs(f.yaw) > 60) return;
    const slot = Math.round(f.yaw / 8), old = turns.find((t) => t.slot === slot);
    if (old && old.still <= still) return;
    const diag = Math.hypot(video.videoWidth, video.videoHeight) * frame.height / shown2;
    const lm3 = lm.map((p) => [p.x * frame.width, -p.y * frame.height, -p.z * frame.width]);
    // Keep a small picture of just the face, to compare its colour from every angle later.
    const w = frame.width, xs = lm.map((p) => p.x * w), ys = lm.map((p) => p.y * frame.height), pad = 8;
    const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad), y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad), x1 = Math.min(w, Math.ceil(Math.max(...xs)) + pad), y1 = Math.min(frame.height, Math.ceil(Math.max(...ys)) + pad);
    const image = { width: x1 - x0, height: y1 - y0, data: new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4) };
    for (let y = y0; y < y1; y++) image.data.set(px.subarray((y * w + x0) * 4, (y * w + x1) * 4), (y - y0) * image.width * 4);
    const now = { still, diag, image, lm: lm3.map(([x, y, z]) => [x - x0, y + y0, z]) };
    if (old) Object.assign(old, now); else turns.push({ slot, ...now });
  };
  const dots = (lm, frame, box) => {
    const c = $('dots'), r = Math.min(2, devicePixelRatio); c.width = box.width * r; c.height = box.height * r;
    const d = c.getContext('2d');
    if (lm) { d.fillStyle = '#ffffffd0'; for (const [x, y] of spread((i) => [lm[i].x * c.width, lm[i].y * c.height])) d.fillRect(x - r * 0.5, y - r * 0.5, r, r); }
    if (lm && top) { // hair and forehead, moved along with the face
      const a = lm[152], b = lm[10], bx = b.x * c.width, by = b.y * c.height, tall = Math.hypot(bx - a.x * c.width, by - a.y * c.height);
      for (const [list, colour, s] of [[top.neck, '#9ed8ff', 0.9], [top.ears, '#ff9ec4', 1.1], [top.forehead, '#ffffff', 0.8], [top.beard, '#8ff0b4', 1], [top.hair, '#ffc46b', 1]]) { d.fillStyle = colour; for (const [x, y] of list) d.fillRect(bx + x * tall - r * s, by + y * tall - r * s, r * s * 2, r * s * 2); }
    }
    const all = POINTS + (top ? ['hair', 'forehead', 'beard', 'ears', 'neck'].reduce((t, k) => t + top[k].length, 0) : 0);
    $('count').textContent = lm ? `${all.toLocaleString('en')} points · ${1 + turns.length} angle${turns.length ? 's' : ''}` : '';
    for (const e of $('spots').children) e.hidden = !lm || !(e.dataset.part === 'face' || top?.[e.dataset.part]?.length > 5);
  };
  $('shutter').onclick = () => { force = true; };
  $('cam-close').onclick = close;
  $('cam-flip').onclick = () => { since = 0; start(mode === 'environment' ? 'user' : 'environment').catch(() => tip('This phone has no other camera.')); };
  $('cam-skip').onclick = () => { skip(); since = 0; };
  tip('Loading the face finder…');
  const { face } = await loadModels();

  while (running) {
    await new Promise((r) => setTimeout(r, 40));
    want = next();
    if (!want) break;
    if (shown !== want.name) {
      shown = want.name; intro = want.intro; since = 0; last = undefined;
      $('cam-title').textContent = want.short; $('cam-skip').hidden = want.kind === 'front';
      $('cam-view').dataset.kind = want.kind;
      if (want.kind === 'back' && mode !== 'environment') { tip('Hand the phone to someone behind you.'); await start('environment').catch(() => {}); }
      if (want.kind !== 'back' && mode === 'environment' && want.first) await start('user').catch(() => {});
      pause = performance.now() + (want.kind === 'back' ? 3500 : 900);
    }
    if (!video.videoWidth || video.readyState < 2) continue;
    // Only judge the part of the picture that the screen shows.
    const vw = video.videoWidth, vh = video.videoHeight, box = video.getBoundingClientRect(), k = Math.max(box.width / vw, box.height / vh);
    const sw = box.width / k, sh = box.height / k, sx = (vw - sw) / 2, sy = (vh - sh) / 2;
    shown2 = sh; small.height = 560; small.width = Math.round(560 * sw / sh);
    g.drawImage(video, sx, sy, sw, sh, 0, 0, small.width, small.height);
    const px = g.getImageData(0, 0, small.width, small.height).data;
    let light = 0, n = 0;
    for (let i = 0; i < px.length; i += 404) { light += px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1; n++; }
    light /= n;

    let wrong, spot;
    if (want.kind === 'back') {
      dots(null, small, box);
      const hair = await quickHair(small);
      spot = hair && { x: hair.x, y: hair.y, yaw: 0 };
      wrong = light < 45 ? 'Too dark. Find more light.' : !hair ? 'Point the camera at the back of the head.' : hair.tall < 0.22 ? 'Come closer.' : hair.tall > 0.75 || hair.edge ? 'Step back a little.' : Math.abs(hair.x - 0.5) > 0.16 ? 'Move the head to the middle.' : '';
    } else {
      const lm = face.detect(small).faceLandmarks[0];
      if (lm) {
        const xs = lm.map((p) => p.x), ys = lm.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        spot = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, tall: y1 - y0, top: y0 - (y1 - y0) * 0.3, lids: lidGap(lm, small), yaw: yawOf(lm.map((p) => ({ x: p.x * small.width, y: p.y * small.height, z: p.z * small.width }))) };
      }
      if (spot && lm) collect(spot, lm, small, want.kind, px);
      if (!lm) top = null;
      else if (performance.now() - looked > 220) { top = await liveParts(small, lm, px).catch(() => null); looked = performance.now(); }
      dots(lm, small, box);
      wrong = judge(want.kind, want.otherYaw, spot, light);
      if (!wrong && top && top.top < 0.012) wrong = mode === 'environment' ? 'Tilt the phone up a little, so all the hair shows.' : 'Lower your head a little, so all your hair shows.';
    }
    // Ask for open eyes, but do not insist: they can be opened in the 3D head later.
    if (wrong === OPEN) { asked ??= performance.now(); if (performance.now() - asked > 5000) wrong = ''; }
    if (!running) break;
    if (!wrong && last && spot && Math.hypot(spot.x - last.x, spot.y - last.y) > 0.035) wrong = 'Hold still…';
    if (spot) last = spot;
    const t = performance.now();
    if (t < pause && !force) { tip(intro); since = 0; }
    else if (wrong) { tip(wrong, wrong === 'Hold still…' ? 'near' : ''); since = 0; }
    else { if (!since) { since = t; beep(false); } tip(setting('auto') ? 'Perfect. Hold still…' : 'Perfect. Press the button.', 'good'); }
    $('cam-view').style.setProperty('--hold', since && setting('auto') ? Math.min(1, (t - since) / HOLD) : 0);

    if (force || (setting('auto') && since && t - since > HOLD)) {
      force = false; since = 0;
      const photo = grab();
      $('flash').animate([{ opacity: 0.9 }, { opacity: 0 }], 350);
      tip('Checking…', 'good');
      await new Promise((r) => setTimeout(r, 30));
      const problem = await take(photo);
      if (problem) { tip(problem); pause = performance.now() + 2600; intro = problem; } else beep(true);
      $('cam-view').style.setProperty('--hold', 0);
    }
  }
  close();
}

export function close() {
  running = false;
  stream?.getTracks().forEach((t) => t.stop()); stream = undefined;
  $('video').srcObject = null;
  lock?.release?.().catch(() => {}); lock = undefined;
  $('cam-view').hidden = true; document.body.classList.remove('live');
}
document.addEventListener('visibilitychange', () => { if (document.hidden && running) close(); });
