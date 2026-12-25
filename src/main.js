import { analyse, loadModels, TRIANGLES } from './detect.js';
import { openCamera, cameraSupported } from './camera.js';
import { setupPair } from './pair.js';
import { Viewer, DEPTHS } from './viewer.js';

const $ = (id) => document.getElementById(id);
const SLOTS = [
  { kind: 'front', name: 'Front', title: 'Look straight at the camera', short: 'Photo 1 of 4: front', intro: 'Look at the camera. Hands down.', hint: 'The camera finds your face and takes the photo by itself. Mouth closed, hands down, even light.', pose: 'front' },
  { kind: 'side', name: 'Side 1', title: 'Turn your head to one side', short: 'Photo 2 of 4: one side', intro: 'Slowly turn your head to one side.', hint: 'Only halfway, not a full profile. Listen for the beep, then hold still.', pose: 'side1' },
  { kind: 'side', name: 'Side 2', title: 'Now turn to the other side', short: 'Photo 3 of 4: other side', intro: 'Now slowly turn to the other side.', hint: 'The same as before, the other way.', pose: 'side2' },
  { kind: 'back', name: 'Back', title: 'Back of the head', short: 'Photo 4 of 4: back', intro: 'Hand the phone to someone behind you.', hint: 'Ask someone to take it from straight behind you, at head height.', pose: 'back' },
];
const STEPS = { photos: 'Reading the photos', fit: 'Matching the angles', shape: 'Shaping the head', hair: 'Measuring the hair', paint: 'Blending the photos' };
let turns = [], now = 0, viewer, worker, hide, busy = false;

const say = (text, ms) => {
  clearTimeout(hide);
  $('status').hidden = !text; $('status').textContent = text || '';
  if (ms) hide = setTimeout(say, ms);
};
const screen = (name) => {
  for (const s of ['capture', 'work', 'result', 'pair', 'duo']) $(s).hidden = s !== name;
  $('mode').hidden = name !== 'capture' && name !== 'pair';
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === name));
  $('again').hidden = name !== 'result' && name !== 'duo';
  $('install').hidden = installed() || name === 'result' || name === 'duo';
  scrollTo(0, 0);
};

// ---- Taking photos
function draw() {
  const s = SLOTS[now], count = SLOTS.filter((x) => x.view).length;
  $('slots').replaceChildren(...SLOTS.map((x, i) => {
    const li = document.createElement('li'), b = document.createElement('button'), p = document.createElement('span'), n = document.createElement('span');
    p.className = 'pic' + (x.view ? '' : ' guide'); p.style.backgroundImage = `url(${x.thumb || `/poses/${x.pose}.webp`})`;
    n.className = 'name'; n.textContent = x.name; b.append(p, n);
    if (x.view) { const t = document.createElement('span'); t.className = 'tick'; t.textContent = '✓'; b.append(t); }
    if (i === now) b.setAttribute('aria-current', 'step');
    b.setAttribute('aria-label', `${x.name}: ${x.view ? 'photo added, tap to change' : 'no photo yet'}`);
    b.onclick = () => { now = i; say(''); draw(); };
    li.append(b); return li;
  }));
  $('title').textContent = s.view ? `${s.name} photo added` : s.title;
  $('hint').textContent = s.view ? 'Take it again if you want to change it.' : s.hint;
  $('pose').src = s.big || `/poses/${s.pose}.webp`;
  $('cam').setAttribute('capture', s.kind === 'back' ? 'environment' : 'user');
  $('live').textContent = s.view ? 'Take again' : 'Open camera';
  $('build').hidden = !SLOTS[0].view;
  $('build').textContent = count === 4 ? 'Build my 3D head' : `Build with ${count} photo${count > 1 ? 's' : ''}`;
  $('build').classList.toggle('main', count >= 3);
}

async function readPhoto(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c;
}
function thumb(photo, v, size) {
  const c = document.createElement('canvas'), m = v.mask; c.width = c.height = size;
  c.getContext('2d').fillStyle = '#d5dcd3'; c.getContext('2d').fillRect(0, 0, size, size);
  c.getContext('2d').drawImage(photo, -m.x * size / m.size, -m.y * size / m.size, photo.width * size / m.size, photo.height * size / m.size);
  return c.toDataURL('image/jpeg', 0.85);
}

// Checks one photo and stores it. Returns what is wrong with it, or ''.
async function accept(slot, photo, live) {
  const v = await analyse(photo, slot.kind === 'back'), problem = check(slot, v);
  if (problem) return problem;
  if (slot.kind === 'front' && slot.view) { turns.length = 0; reset('depth'); reset('tone'); } // a new front photo may be another person
  slot.view = { ...v, kind: slot.kind, live: !!live }; slot.thumb = thumb(photo, v, 160); slot.big = thumb(photo, v, 540);
  return '';
}

async function live() {
  if (busy) return;
  busy = true; say('');
  let only = SLOTS[now].view ? SLOTS[now] : null; // retaking one photo
  const skipped = new Set(), redo = only;
  const pick = () => redo ? only : SLOTS.find((s) => !s.view && !skipped.has(s));
  try {
    if (!redo) turns = turns.filter(() => SLOTS.some((s) => s.view));
    await openCamera({
      turns,
      next: () => { const s = pick(); if (!s) return null; const o = s.kind === 'side' && SLOTS.find((x) => x.kind === 'side' && x !== s && x.view); s.otherYaw = o ? o.view.yaw : 0; s.first = true; return s; },
      take: async (photo) => { const s = pick(), wrong = await accept(s, photo, true).catch((e) => { console.error(e); return 'That did not work. Try again.'; }); if (!wrong) only = null; return wrong; },
      skip: () => { if (redo) only = null; else skipped.add(pick()); },
    });
  } catch (e) {
    console.error(e);
    $('live').hidden = true; $('plain').hidden = false;
    say(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the browser settings, or use “Take photo”.' : 'The live camera does not work here. Use “Take photo” instead.', 8000);
  } finally { busy = false; const n = SLOTS.findIndex((s) => !s.view); if (n >= 0) now = n; draw(); }
}

async function add(file) {
  if (!file || busy) return;
  busy = true;
  const slot = SLOTS[now];
  say('Checking the photo…');
  try {
    let photo;
    try { photo = await readPhoto(file); } catch { say('This file could not be opened as a photo. Try a JPG or PNG.', 6000); return; }
    await new Promise((r) => setTimeout(r, 30));
    const problem = await accept(slot, photo);
    if (problem) { say(problem, 9000); return; }
    say(slot.view.faceWidth < 180 ? 'Added. The face is small here, so come closer if you want more detail.' : '', 5000);
    const next = SLOTS.findIndex((s) => !s.view);
    if (next >= 0) now = next;
  } catch (e) {
    console.error(e); say('The photo could not be checked. Reload the page and try again.');
  } finally { busy = false; draw(); }
}
function check(slot, v) {
  if (v.error === 'hair') return 'No hair found in this photo. You can leave this one out.';
  if (v.error) return slot.kind === 'side' ? 'No face found. Turn back a little, so both eyes can just be seen.' : 'No face found. Try a closer, brighter photo.';
  if (slot.kind === 'front' && Math.abs(v.yaw) > 25) return 'Your head is turned in this photo. For this one, look straight at the camera.';
  if (slot.kind !== 'side') return;
  if (Math.abs(v.yaw) > 72) return 'Your head is turned too far. Turn back until both eyes can just be seen.';
  if (Math.abs(v.yaw) < 20) return 'Turn your head further, until one ear shows.';
  const other = SLOTS.find((s) => s.kind === 'side' && s !== slot && s.view);
  if (other && other.view.yaw * v.yaw > 0) return 'This is the same side as the other photo. Turn the other way.';
}

const startWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

// One question to the worker at a time.
let line = Promise.resolve();
function ask(message, onStep) {
  const run = () => new Promise((ok, bad) => {
    worker ??= startWorker();
    worker.onmessage = ({ data }) => data.step ? onStep?.(data.step) : data.error ? bad(new Error(data.error)) : ok(data.done);
    worker.onerror = (e) => bad(new Error(e.message || 'worker failed'));
    worker.postMessage(message);
  });
  const p = line.then(run); line = p.catch(() => {}); return p;
}

// ---- Building, with a running clock
const secs = (ms) => (ms / 1000).toFixed(1);
async function build() {
  if (busy) return;
  busy = true; say(''); screen('work');
  const t0 = performance.now(), names = Object.keys(STEPS);
  let last = t0, step = 0;
  $('steps').replaceChildren(...names.map((k) => { const li = document.createElement('li'); li.append(STEPS[k], document.createElement('time')); return li; }));
  const rows = [...$('steps').children];
  rows[0].className = 'on';
  const go = (i) => {
    const t = performance.now();
    rows[step].className = 'ok'; rows[step].lastChild.textContent = `${secs(t - last)} s`;
    last = t; step = i; if (rows[i]) rows[i].className = 'on';
  };
  const timer = setInterval(() => { $('clock').textContent = secs(performance.now() - t0); }, 100);
  try {
    const input = SLOTS.filter((s) => s.view).map((s) => ({ ...s.view, mesh: TRIANGLES }));
    const extra = turns.map((t) => ({ kind: 'turn', lm: t.lm, diag: t.diag, image: t.image }));
    const res = await ask([...input, ...extra], (s) => go(names.indexOf(s)));
    const total = secs(performance.now() - t0);
    go(names.length); screen('result');
    viewer ??= new Viewer($('three'));
    viewer.show(res); fit();
    $('built').textContent = `Built in ${total} s · ${res.points.toLocaleString('en')} points from ${res.angles} angle${res.angles > 1 ? 's' : ''}`;
    if (res.used < input.length) say('One photo did not fit the others, so it was left out.', 7000);
    else if (input.length < 3) say('Add photos of both sides for a truer shape and hair.', 6000);
  } catch (e) {
    console.error(e); worker?.terminate(); worker = undefined;
    screen('capture'); say('The head could not be built. Try again, or use different photos.', 8000);
  } finally { clearInterval(timer); busy = false; }
}

// ---- Sliders
$('panel').querySelector('[data-page=depth]').append(...Object.entries(DEPTHS).map(([k, d]) => {
  const l = document.createElement('label'), i = document.createElement('input');
  l.className = 'row'; Object.assign(i, { type: 'range', min: -1, max: 1, step: 0.02, value: 0 }); i.dataset.depth = k;
  l.append(d.name, i); return l;
}), Object.assign(document.createElement('button'), { className: 'reset', textContent: 'Reset depth' }));
$('panel').querySelector('[data-page=depth] .reset').dataset.reset = 'depth';
let due = {};
const soon = (what) => { due[what] ??= requestAnimationFrame(() => { due[what] = undefined; viewer?.[what](); }); };
document.querySelectorAll('[data-depth]').forEach((i) => i.oninput = () => { viewer.depth[i.dataset.depth] = +i.value; soon('bend'); });
document.querySelectorAll('[data-tone]').forEach((i) => i.oninput = () => { viewer.tone[i.dataset.tone] = +i.value; soon('paint'); });
function reset(kind) { document.querySelectorAll(`[data-${kind}]`).forEach((i) => { i.value = 0; if (viewer) viewer[kind][i.dataset[kind]] = 0; }); }
document.querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => { reset(b.dataset.reset); soon(b.dataset.reset === 'depth' ? 'bend' : 'paint'); });
document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => {
  document.querySelectorAll('[data-tab]').forEach((o) => o.setAttribute('aria-selected', o === b));
  document.querySelectorAll('[data-page]').forEach((p) => { p.hidden = p.dataset.page !== b.dataset.tab; });
  if (b.dataset.tab === 'save') fit();
});

// ---- Full body
async function wear(change) {
  try { await viewer.setBody(change); $('stand').parentElement.hidden = viewer.dress.on; if (change.on !== undefined) $('dress').hidden = !change.on; fit(); } catch (e) { console.error(e); say('The body could not be loaded. Check your connection.', 6000); viewer.dress.on = false; press('body', '0'); }
}
const press = (kind, v) => document.querySelectorAll(`[data-${kind}]`).forEach((o) => o.setAttribute('aria-pressed', o.dataset[kind] === v));
for (const kind of ['body', 'build', 'pose']) document.querySelectorAll(`[data-${kind}]`).forEach((b) => b.onclick = () => { press(kind, b.dataset[kind]); wear(kind === 'body' ? { on: b.dataset.body === '1' } : { [kind]: +b.dataset[kind] }); });
document.querySelectorAll('[data-cloth]').forEach((i) => i.oninput = () => { viewer.dress[i.dataset.cloth] = i.value; viewer.body?.userData.own[i.dataset.cloth].value.set(i.value); });

// ---- Print size
let mm = 101.6; // the chosen height, always kept in millimetres
function fit() {
  const unit = +$('unit').value, name = $('unit').selectedOptions[0].text, h = parseFloat($('size').value) * unit, ok = h >= 20 && h <= 1000;
  $('fit').classList.toggle('bad', !ok); $('stl').disabled = !ok;
  if (!ok) { $('fit').textContent = `Choose a height from ${(20 / unit).toFixed(1).replace('.0', '')} to ${(1000 / unit).toFixed(1).replace('.0', '')} ${name}.`; return; }
  mm = h;
  if (!viewer?.res) return;
  const s = viewer.printSize(h, $('stand').checked), n = (v) => (v / unit).toFixed(unit === 1 ? 0 : 1);
  $('fit').textContent = `${n(s.width)} wide × ${n(s.depth)} deep × ${n(s.height)} high (${name}), about ${Math.round(s.ofLife * 100)}% of life size.`;
}
$('size').oninput = $('stand').onchange = fit;
$('unit').onchange = () => { $('size').value = +(mm / $('unit').value).toFixed($('unit').value === '1' ? 0 : 1); $('size').step = $('unit').value === '1' ? 5 : 0.5; fit(); };

async function saveFile(btn, make, name) {
  btn.disabled = true;
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await make()); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { console.error(e); say('The file could not be saved. Try again.', 6000); }
  btn.disabled = false;
}

// ---- Installing
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let prompt;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; });
addEventListener('appinstalled', () => { prompt = undefined; $('install').hidden = true; say('3D Me is installed on your home screen.', 5000); });
$('install').onclick = async () => {
  if (prompt) { const p = prompt; prompt = undefined; p.prompt(); return; }
  $('howtext').textContent = /iPhone|iPad/.test(navigator.userAgent)
    ? 'Open this page in Safari, tap Share, then “Add to Home Screen”.'
    : 'Open this page in Chrome, tap the ⋮ menu, then “Install app” or “Add to Home screen”.';
  $('how').showModal();
};

for (const id of ['cam', 'gal']) $(id).onchange = (e) => { add(e.target.files[0]); e.target.value = ''; };
$('build').onclick = build;
$('live').onclick = live;
if (!cameraSupported()) { $('live').hidden = true; $('plain').hidden = false; }
$('again').onclick = () => { say(''); const two = !$('duo').hidden; screen(two ? 'pair' : 'capture'); if (!two) draw(); };
document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { say(''); screen(b.dataset.mode); });
const pair = setupPair({ say, screen, ask, readPhoto, thumb, save: saveFile });
$('spin').onchange = (e) => { viewer.controls.autoRotate = e.target.checked; };
$('glb').onclick = () => saveFile($('glb'), () => viewer.glb(), '3d-me.glb');
$('stl').onclick = () => saveFile($('stl'), () => viewer.stl(mm, $('stand').checked), `3d-me-${Math.round(mm)}mm.stl`);
document.querySelectorAll('[data-look]').forEach((b) => b.onclick = () => {
  viewer.setLook(b.dataset.look);
  document.querySelectorAll('[data-look]').forEach((o) => o.setAttribute('aria-pressed', o === b));
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (!$('capture').hidden) add(e.dataTransfer.files[0]); });
if (location.hash === '#debug') window.app = { SLOTS, pair, get viewer() { return viewer; } };
screen('capture'); draw();
loadModels().catch(() => {}); // warm up; a failure is reported when a photo is added
worker = startWorker();
if (import.meta.env.PROD && navigator.serviceWorker) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Hand over what this page has already loaded, so the app opens offline from the first visit on.
  Promise.all([navigator.serviceWorker.ready, loadModels()]).then(([r]) => {
    const got = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin));
    r.active.postMessage([...new Set([location.origin + '/', location.origin + '/models/head.bin', location.origin + '/models/body.bin', ...got])]);
  }).catch(() => {});
}
