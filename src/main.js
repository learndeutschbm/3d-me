import { setting, choose } from './settings.js';
import { HATS, HATCOLOURS } from './hat.js';
import { PLACES, FONTS, PLAIN, readLogo } from './print.js';
import { analyse, loadModels, TRIANGLES } from './detect.js';
import { openCamera, cameraSupported } from './camera.js';
import { loadBody, natural, TOPS, BOTTOMS, SHOES, CLOTHS } from './figure.js';
import { measureBody, readBody, readTop } from './measure.js';
import { setupPair } from './pair.js';
import { Viewer, DEPTHS } from './viewer.js';
import { Making } from './making.js';
import { listHeads, loadHead, keepHead, renameHead, dropHead, dropAll } from './saved.js';

const $ = (id) => document.getElementById(id);
const SLOTS = [
  { kind: 'front', name: 'Front', title: 'Look straight at the camera', short: 'Photo 1 of 4: front', intro: 'Look at the camera. Hands down.', hint: 'The camera finds your face and takes the photo by itself. Mouth closed, hands down, even light.', pose: 'front' },
  { kind: 'side', name: 'Side 1', title: 'Turn your head to one side', short: 'Photo 2 of 4: one side', intro: 'Slowly turn your head to one side.', hint: 'Only halfway, not a full profile. Listen for the beep, then hold still.', pose: 'side1' },
  { kind: 'side', name: 'Side 2', title: 'Now turn to the other side', short: 'Photo 3 of 4: other side', intro: 'Now slowly turn to the other side.', hint: 'The same as before, the other way.', pose: 'side2' },
  { kind: 'back', name: 'Back', title: 'Back of the head', short: 'Photo 4 of 4: back', intro: 'Hand the phone to someone behind you.', hint: 'Ask someone to take it from straight behind you, at head height.', pose: 'back' },
];
const STEPS = { photos: 'Reading the photos', fit: 'Matching the angles', shape: 'Shaping the head', hair: 'Measuring the hair', paint: 'Blending the photos' };
let making, turns = [], now = 0, viewer, worker, hide, busy = false;

const say = (text, ms) => {
  clearTimeout(hide);
  $('status').hidden = !text; $('status').textContent = text || '';
  if (ms) hide = setTimeout(say, ms);
};
const screen = (name) => {
  for (const s of ['capture', 'work', 'result', 'pair', 'duo']) $(s).hidden = s !== name;
  $('mode').hidden = name !== 'capture' && name !== 'pair';
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === name));
  $('share').hidden = name !== 'result'; $('share-app').hidden = name === 'result' || name === 'duo' || name === 'work'; $('set').hidden = name === 'work';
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
  $('drop-photo').hidden = !s.view; $('fresh').hidden = !count;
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
// Several people in one photo: tap the one you mean. The photo is kept, so the other one can follow.
let pairing = false, group = null, front = null; // front: the photo from the front, for the colour and pattern of the top
function who(photo, all, both) {
  return new Promise((ok) => {
    const d = $('who'); let choice = null; $('who-both').hidden = !both || all.length !== 2; $('who-both').onclick = () => { choice = 'both'; d.close(); }; $('who-list').replaceChildren(...all.map(({ box: b }, i) => { const q = document.createElement('button'), c = document.createElement('canvas'); c.width = c.height = 220; const g = c.getContext('2d'); g.fillStyle = '#d5dcd3'; g.fillRect(0, 0, 220, 220); g.drawImage(photo, -b.x * 220 / b.size, -b.y * 220 / b.size, photo.width * 220 / b.size, photo.height * 220 / b.size); q.setAttribute('aria-label', `Person ${i + 1} from the left`); q.append(c); q.onclick = () => { choice = i; d.close(); }; return q; }));
    d.onclose = () => ok(choice); d.showModal();
  });
}
async function accept(slot, photo, live, chosen) {
  const choose = live || slot.kind === 'back' ? undefined : async (p, all) => { let i = chosen ?? await who(p, all, slot.kind === 'front'); pairing = i === 'both'; if (pairing) i = 0; if (i !== null && slot.kind === 'front') group = { photo, faces: all.length, done: chosen === undefined ? [i] : [...(group?.done || []), i] }; return i; };
  if (slot.kind === 'front' && chosen === undefined) group = null;
  const v = await analyse(photo, slot.kind === 'back', choose), problem = check(slot, v);
  if (problem) return problem;
  if (slot.kind === 'front' && slot.view) { turns.length = 0; reset('depth'); reset('tone'); } // a new front photo may be another person
  if (slot.kind === 'front') front = { photo, at: [v.lm[1][0] / photo.width, -v.lm[1][1] / photo.height], done: false, others: v.others || [] };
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
    if (pairing) { pairing = false; busy = false; draw(); viewer && Object.assign(viewer.dress, { on: false, cloth: null, size: null, long: null, print: null }); await build(); if (!$('result').hidden && group) { viewer.dress.sex = 'woman'; await other(group); } return; }
    say(slot.view.faceWidth < 180 ? 'Added. The face is small here, so come closer if you want more detail.' : '', 5000);
    const next = SLOTS.findIndex((s) => !s.view);
    if (next >= 0) now = next;
  } catch (e) {
    console.error(e); say('The photo could not be checked. Reload the page and try again.');
  } finally { busy = false; draw(); }
}
function check(slot, v) {
  if (v.error === 'stop') return 'Choose a person to go on.';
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
    worker.onmessage = ({ data }) => data.step ? onStep?.(data.step, data.stage, data.part) : data.error ? bad(new Error(data.error)) : ok(data.done);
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
  // How long each step took last time on this phone tells how far along we are.
  let took; try { took = JSON.parse(localStorage.getItem('steps')); } catch { /* first time */ } if (!Array.isArray(took) || took.length !== names.length + 1) took = [120, 500, 1800, 1500, 9000, 1200];
  const whole = took.reduce((a, b) => a + b, 0), spent = [], views = SLOTS.filter((s) => s.view).length;
  const TALK = [`Reading ${views} photo${views > 1 ? 's' : ''}`, 'Finding from where each photo was taken', 'Bending the head to 478 face points', 'Measuring how far the hair stands off', 'Painting skin, beard and hair from the photos', 'Finishing the eyes, hair and surface'];
  let part = 0, best = 0;
  const go = (i) => {
    const t = performance.now(); if (i === step) return;
    spent[step] = t - last; if (rows[step]) { rows[step].className = 'ok'; rows[step].lastChild.textContent = `${secs(t - last)} s`; }
    last = t; step = i; part = 0; if (rows[i]) rows[i].className = 'on';
  };
  const tick = () => {
    const now2 = performance.now(), time = 1 - Math.exp(-1.6 * (now2 - last) / (took[step] || 1000)), inside = Math.max(part, time * 0.96), done = took.slice(0, step).reduce((a, b) => a + b, 0) + (took[step] || 0) * inside;
    best = Math.max(best, Math.min(99, done / whole * 100)); $('clock').textContent = secs(now2 - t0); $('percent').textContent = `${Math.floor(best)}%`; $('fill').style.width = `${best}%`; $('bar').querySelector('.track').setAttribute('aria-valuenow', Math.floor(best)); if ($('doing').textContent !== TALK[step]) $('doing').textContent = TALK[step] || '';
  };
  const timer = setInterval(tick, 100); tick();
  try { making ??= new Making($('maker')); const f = SLOTS[0], q = f.view.mask; making.start(f.big, f.view.lm.slice(0, 468).map((p) => [(p[0] - q.x) / q.size, (Math.abs(p[1]) - q.y) / q.size])); } catch (e) { console.error(e); }
  try {
    const input = SLOTS.filter((s) => s.view).map((s) => ({ ...s.view, mesh: TRIANGLES }));
    const extra = turns.map((t) => ({ kind: 'turn', lm: t.lm, diag: t.diag, image: t.image }));
    const res = await ask([...input, ...extra], (s, stage, share) => { go(names.indexOf(s)); if (share) part = share; if (stage) try { making?.shape(stage); } catch (e) { console.error(e); } });
    go(names.length); viewer ??= new Viewer($('three')); viewer.setMate(null); mate = null; // the last step is the finishing
    const eyesShut = res.shut < SHUT, ready = await looks(res, 'own', eyesShut ? $('iris').value : null), total = secs(performance.now() - t0);
    spent[names.length] = performance.now() - last; try { localStorage.setItem('steps', JSON.stringify(spent.map((v) => Math.round(Math.max(60, v))))); } catch { /* no storage */ }
    $('percent').textContent = '100%'; $('fill').style.width = '100%'; await new Promise((r) => setTimeout(r, 180)); making?.clear(); screen('result');
    viewer.dress.hat = SLOTS[0].view?.hat || null; viewer.lean = 0; viewer.hair = 'own'; const shut = eyesShut; viewer.eyes = shut ? $('iris').value : null; await viewer.show(ready, res); syncEyes(); mine = null; dropped = false; kept(); syncBody(); fit(); (saving = (setting('keep') ? autosave() : Promise.resolve()).finally(() => { saving = null; })).then(showMate);
    $('built').textContent = `Built in ${total} s · ${allPoints(res)} points from ${res.angles} angle${res.angles > 1 ? 's' : ''}`;
    if (res.used < input.length) say('One photo did not fit the others, so it was left out.', 7000);
    else if (shut) say('Your eyes were closed in the photo, so they were opened. You can switch this off under View.', 8000);
    else if (input.length < 3) say('Add photos of both sides for a truer shape and hair.', 6000);
  } catch (e) {
    console.error(e); worker?.terminate(); worker = undefined;
    screen('capture'); say('The head could not be built. Try again, or use different photos.', 8000);
  } finally { clearInterval(timer); making?.clear(); busy = false; }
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

// ---- Saved heads
const SHUT = 0.13; // gap between the lids against the width of the eye
const allPoints = (r) => (r.points + (r.strands?.root.length || 0) + (r.whiskers?.root.length || 0)).toLocaleString('en'); // colour from the photos, and hair
let mine = null; // the saved entry now on screen, if any
const sure = (title, text) => new Promise((ok) => { const d = $('sure'); $('sure-title').textContent = title; $('sure-text').textContent = text; d.returnValue = ''; d.onclose = () => ok(d.returnValue === 'yes'); d.showModal(); });
const askName = (old) => new Promise((ok) => { const d = $('naming'), i = $('name-in'); i.value = old; d.returnValue = ''; d.onclose = () => ok(d.returnValue === 'yes' ? i.value.trim() || old : null); d.showModal(); i.select(); });
let dropped = false; // the head on screen was deleted from the list
function kept() { const wait = setting('keep') && !dropped; for (const id of ['re-name', 'drop']) $(id).disabled = !mine; $('keep-new').disabled = !mine && wait; $('keep-new').textContent = mine || wait ? 'Copy' : 'Save'; $('kept-as').textContent = mine ? `Saved as “${mine.name}”. Changes are saved too.` : wait ? 'Saving…' : 'This head is not saved yet.'; if (mine) dropped = false; }
const settings = () => { const { res, ...s } = viewer.snapshot(); return { ...s, mate: mate && { id: mate.id, side: mate.side, close: mate.close } }; };
// ---- Two people together
let leans = null; // how the two heads lean in their photo together
let mate = null; // { id, name, side }
async function figureOf(e, h) { // a saved head as a figure of its own
  const box = document.createElement('div'), canvas = document.createElement('canvas'); box.append(canvas); const v = new Viewer(canvas), s = structuredClone(e.set || {}); delete s.hair; delete s.eyesOpen; delete s.mate; Object.assign(v, s, { look: 'photo' }); v.dress = { ...v.dress, sex: 'man', top: 'long', bottom: 'trousers', footwear: 'shoes', ...s.dress, on: true, pose: s.dress?.pose || 0 };
  await v.show(await looks(h.res, e.set?.hair || 'own', e.set?.eyesOpen || null), h.res); return v;
}
// The top as it is in the photo of the face, before there are photos of the whole body.
async function topOfPhoto() {
  if (!front || front.done || viewer.dress.cloth || bodyPhotos.front) return; front.done = true;
  try { say('Reading the top from your photo…'); await new Promise((r) => setTimeout(r, 40)); const t = await readTop(front.photo, front.at, front.others); if (t) await viewer.setBody({ shirt: t.colour, cloth: { front: t.canvas.toDataURL('image/jpeg', 0.88), back: null, top: true, low: false, tube: false, plain: t.plain } }); } catch (e) { console.error(e); } say('');
}
async function join(e, side = 1, close = null, h = null) {
  h ??= await loadHead(e.id); if (!h) throw new Error('missing');
  const v = await figureOf(e, h); if (!viewer.dress.on) await viewer.setBody({ on: true }); viewer.setMate(null); viewer.setMate(v, side, close); mate = { id: e.id, name: e.name, side, close }; viewer.home(); syncBody(); showMate();
}
const part = () => { viewer?.setMate(null); mate = null; showMate(); };
async function showMate() {
  if (!viewer) return; const all = (await listHeads().catch(() => [])).filter((e) => e.id !== mine?.id);
  document.querySelectorAll('[data-near]').forEach((b) => b.setAttribute('aria-pressed', !!mate?.close === (b.dataset.near === '1')));
  $('mate-now').hidden = !mate; $('mate-name').textContent = mate ? `Together with “${mate.name}”` : ''; const left = group && group.faces > group.done.length && !mate; $('mate-photo').hidden = !left;
  $('mate-none').hidden = !!mate || !!all.length || left; $('mate-list').replaceChildren(...all.map((e) => { const b = document.createElement('button'), i = document.createElement('img'); i.src = e.thumb; i.alt = ''; b.append(i, e.name); b.setAttribute('aria-pressed', mate?.id === e.id); b.onclick = async () => { if (busy) return; busy = true; $('mate-say').textContent = 'Putting them together…'; try { await new Promise((r) => setTimeout(r, 30)); await join(e, mate?.side || 1); $('mate-say').textContent = ''; } catch (x) { console.error(x); $('mate-say').textContent = 'That did not work. Try again.'; } finally { busy = false; } touched(); }; return b; }));
}
$('who-stop').onclick = () => $('who').close();
$('mate-off').onclick = () => { if (busy) return; part(); viewer.home(); touched(); };
document.querySelectorAll('[data-near]').forEach((b) => b.onclick = () => { if (busy || !mate) return; mate.close = b.dataset.near === '1' ? leans || [mate.side * 11, mate.side * -11] : null; viewer.setMate(viewer.mate, mate.side, mate.close); viewer.home(); showMate(); touched(); });
$('mate-swap').onclick = () => { if (busy || !mate) return; mate.side *= -1; if (mate.close) mate.close = mate.close.map((v) => -v); leans = null; viewer.setMate(viewer.mate, mate.side, mate.close); viewer.home(); touched(); };
// The other person in the same photo: built next, then both stand together.
$('mate-photo').onclick = () => { if (!busy && group) other(group); };
async function other(g) {
  const i = [...Array(g.faces).keys()].find((k) => !g.done.includes(k)), was = g.done.at(-1), sex = viewer.dress.sex, lean1 = SLOTS[0].view?.lean || 0;
  if (!viewer.dress.on) await wear({ on: true, sex }); await topOfPhoto(); await syncBody(); while (saving) await saving; // the first one gets a body and the top from the photo
  const first = mine ? { ...mine, set: settings() } : { id: null, name: 'the first person', set: settings() }, data = { res: viewer.snapshot().res }; if (mine) await renameHead(first).catch(() => {});
  busy = true; try { for (const s of SLOTS) { s.view = null; s.thumb = s.big = ''; } turns.length = 0; now = 0; const wrong = await accept(SLOTS[0], g.photo, false, i); if (wrong) { say(wrong, 6000); return; } } catch (e) { console.error(e); say('That did not work. Try again.', 5000); return; } finally { busy = false; draw(); }
  Object.assign(viewer.dress, { on: true, sex: sex === 'man' ? 'woman' : 'man', size: null, cloth: null, long: null, print: null, skin: null, pose: 0, arms: 0, bottom: 'trousers', top: 'long', footwear: 'shoes' }); part(); bodyPhotos = {}; found = null; showFound(); drawBody(); $('body-say').textContent = '';
  await build(); if ($('result').hidden) return; busy = true;
  try {
    await topOfPhoto(); const side = was < i ? -1 : 1, lean2 = SLOTS[0].view.lean, inward = (v, s) => Math.max(-24, Math.min(24, v * s > 0 ? v : v * 0.4)); // both lean as in the photo; away from each other only a little
    leans = [inward(lean2, side), inward(lean1, -side)]; say('Putting both together…'); await join(first, side, leans, data); say('Both are together now, as in your photo. Tap Man or Woman under Body if one is wrong.', 9000);
  } catch (e) { console.error(e); say('Both are built, but putting them together did not work. Try it under Body.', 7000); } finally { busy = false; }
  touched();
}
const LAST = 6; // heads without a name of their own that are kept
async function shelf() {
  const all = await listHeads().catch(() => []);
  $('no-heads').hidden = !!all.length; $('no-heads').textContent = setting('keep') ? 'Nothing here yet. Every head you build is saved here by itself.' : 'Nothing here yet. Save a head in its Save tab.';
  $('heads').replaceChildren(...all.map((e) => {
    const li = document.createElement('li'), go = document.createElement('button'), pic = document.createElement('img'), text = document.createElement('span'), name = document.createElement('b'), when = document.createElement('small'), re = document.createElement('button'), del = document.createElement('button');
    pic.src = e.thumb; pic.alt = ''; name.textContent = e.name; when.textContent = new Date(e.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); text.append(name, when);
    go.className = 'open'; go.append(pic, text); go.setAttribute('aria-label', `Open ${e.name}`); go.onclick = () => reopen(e);
    re.textContent = 'Rename'; re.onclick = async () => { const n = await askName(e.name); if (n) { await renameHead({ ...e, name: n, own: true }); shelf(); } };
    del.textContent = 'Delete'; del.className = 'danger'; del.onclick = () => remove(e);
    li.append(go, re, del); return li;
  }));
}
async function remove(e) {
  if (!await sure(`Delete “${e.name}”?`, 'This head is removed from this device. It cannot be brought back.')) return false;
  try { await dropHead(e.id); } catch (x) { console.error(x); say('It could not be deleted. Try again.', 5000); return false; }
  if (mine?.id === e.id) { mine = null; kept(); }
  say(`“${e.name}” is deleted.`, 3500); shelf(); return true;
}
async function reopen(e) {
  if (busy) return;
  busy = true; say('Opening…');
  try {
    const h = await loadHead(e.id); if (!h) throw new Error('missing');
    screen('result'); viewer ??= new Viewer($('three')); viewer.setMate(null); viewer.dress.on = false;
    const s = structuredClone(e.set || { depth: h.depth, tone: h.tone, look: h.look, dress: h.dress }); delete s.hair; delete s.eyesOpen; delete s.mate; Object.assign(viewer, s); Object.assign(viewer.dress, { sex: 'man', top: 'long', bottom: 'trousers', footwear: 'shoes', skin: null, size: null, arms: 0, print: null, cloth: null, long: null, hat: null, ...s.dress }); viewer.lean = 0; const style = e.set?.hair || 'own'; viewer.hair = style; viewer.eyes = e.set?.eyesOpen || null; bodyPhotos = {}; found = null; showFound(); drawBody(); $('body-say').textContent = '';
    await viewer.show(await looks(h.res, style, viewer.eyes), h.res); mine = e; group = null; mate = null; kept(); sync(); fit(); const w = e.set?.mate; if (w) { const o = (await listHeads()).find((x) => x.id === w.id); if (o) await join(o, w.side, w.close).catch(console.error); } showMate();
    $('built').textContent = `${e.name} · ${allPoints(h.res)} points`; say('');
  } catch (x) { console.error(x); screen('capture'); say('This head could not be opened.', 5000); } finally { busy = false; }
}
async function store(name, own) {
  const e = { id: crypto.randomUUID(), name, own, time: Date.now(), thumb: viewer.thumb(), set: settings() };
  try {
    await keepHead(e, { res: viewer.snapshot().res }); navigator.storage?.persist?.().catch(() => {});
    mine = e; kept();
    for (const o of (await listHeads()).filter((x) => x.own === false).slice(LAST)) await dropHead(o.id);
    shelf(); return true;
  } catch (x) { console.error(x); $('kept-as').textContent = 'This head is not saved.'; say(x?.name === 'QuotaExceededError' ? 'No space left on this device. Delete an old head to save this one.' : 'This head could not be saved on this device.', 7000); return false; }
}
// Every new head is saved by itself, and so is every later change.
async function autosave() {
  const n = (await listHeads().catch(() => [])).map((e) => +(/^Head (\d+)$/.exec(e.name)?.[1] || 0));
  await new Promise((r) => setTimeout(r, 300)); await store(`Head ${Math.max(0, ...n) + 1}`, false);
}
let later, saving = null;
const touched = () => { clearTimeout(later); const e = mine; if (e) later = setTimeout(async () => { if (mine !== e) return; mine = { ...e, set: settings(), thumb: viewer.thumb() }; await renameHead(mine).catch(() => {}); shelf(); }, 900); };
for (const k of ['input', 'click']) $('panel').addEventListener(k, (e) => { if (e.target.closest('[data-page]:not([data-page=save])')) touched(); });
$('re-name').onclick = async () => { const n = mine && await askName(mine.name); if (n) { mine = { ...mine, name: n, own: true }; await renameHead(mine).catch(() => {}); kept(); shelf(); } };
$('keep-new').onclick = async () => { const n = await askName(mine ? `${mine.name} copy` : 'My head'); if (n && await store(n, true)) say(`“${n}” is saved on this device.`, 4000); };
$('drop').onclick = async () => { if (mine && await remove(mine)) { screen('capture'); draw(); } };
const clear = (s) => { s.view = s.thumb = s.big = undefined; };
$('drop-photo').onclick = () => { clear(SLOTS[now]); if (SLOTS[now].kind === 'front' || !SLOTS.some((s) => s.view)) turns = []; draw(); };
$('fresh').onclick = async () => { if (!await sure('Delete all photos?', 'Your photos are removed, so you can start with a new head. Saved heads stay.')) return; SLOTS.forEach(clear); turns = []; now = 0; reset('depth'); reset('tone'); draw(); };
// Put every slider and button where this head has it.
function sync() {
  document.querySelectorAll('[data-depth]').forEach((i) => { i.value = viewer.depth[i.dataset.depth] || 0; });
  document.querySelectorAll('[data-tone]').forEach((i) => { i.value = viewer.tone[i.dataset.tone] || 0; });
  press('look', viewer.look); syncEyes(); return syncBody();
}

// ---- Full body
const HAIR = { own: 'My hair', short: 'Short', curly: 'Curly', long: 'Long', wavy: 'Long, wavy', bun: 'Bun', bald: 'None' };
const press = (kind, v) => document.querySelectorAll(`[data-${kind.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}]`).forEach((o) => o.setAttribute('aria-pressed', o.dataset[kind] === v));
const chips = (box, kind, list, act) => box.replaceChildren(...Object.entries(list).map(([k, v]) => { const b = document.createElement('button'); b.dataset[kind] = k; b.textContent = Array.isArray(v) ? v[0] : v; b.onclick = () => act(k); return b; }));
async function wear(change = {}) {
  try { await viewer.setBody(change); } catch (e) { console.error(e); say('The body could not be loaded. Check your connection.', 6000); viewer.dress.on = false; }
  await syncBody(); fit(); touched();
}
// Hair and eyes are always worked out from the head as it was built.
const looks = (own, hair, eyes) => hair === 'own' && !eyes ? own : ask({ style: { res: own, name: hair, eyes } });
async function relook(hair, eyes, text) {
  if (busy) return syncEyes();
  const own = viewer.own; if (hair !== 'own' && !own.scalp) { syncEyes(); return say('This older head has no data for other hair. Build it again from photos.', 6000); }
  busy = true; press('hairIs', hair); if (text) say(text);
  try { const res = await looks(own, hair, eyes); viewer.hair = hair; viewer.eyes = eyes; await viewer.show(res, own, true); if (text) say(''); }
  catch (e) { console.error(e); say('That did not work. Try again.', 5000); press('hairIs', viewer.hair || 'own'); press('hatIs', d.hat?.kind || 'none'); } finally { busy = false; }
  syncEyes(); touched();
}
function syncEyes() { $('open-eyes').checked = !!viewer.eyes; $('iris-row').hidden = !viewer.eyes; if (viewer.eyes) $('iris').value = viewer.eyes; }
const hairStyle = (k) => relook(k, viewer.eyes || null, k === 'own' ? '' : 'Changing the hair…');
$('open-eyes').onchange = (e) => relook(viewer.hair || 'own', e.target.checked ? $('iris').value : null, e.target.checked ? 'Opening the eyes…' : '');
$('iris').onchange = () => relook(viewer.hair || 'own', $('iris').value, 'Changing the eyes…');
// Wrapped clothes bring their own colours; the earlier ones come back afterwards.
function wrap(k) {
  const d = viewer.dress, was = CLOTHS[d.bottom], now = CLOTHS[k], plain = was ? d.plain || {} : { shirt: d.shirt, trousers: d.trousers, trim: d.trim };
  if (!was && !now) return { bottom: k };
  return { bottom: k, plain: now ? plain : null, ...plain, ...(now || {}), ...(k === 'saree' && d.top === 'long' ? { top: 'tee' } : {}) };
}
chips($('hats'), 'hatIs', HATS, (k) => { const seen = SLOTS[0].view?.hat; viewer.dress.hat = k === 'none' ? null : { kind: k, ...(seen?.kind === k ? seen : HATCOLOURS[k]) }; if (viewer.dress.on) wear(); else { viewer.putHat(); press('hatIs', k); fit(); touched(); } });
chips($('styles'), 'hairIs', HAIR, hairStyle);
for (const [kind, list] of [['top', TOPS], ['bottom', BOTTOMS], ['footwear', SHOES]]) chips(document.querySelector(`[data-kind=${kind}]`), kind, list, (k) => wear(kind === 'bottom' ? wrap(k) : { [kind]: k, ...(kind === 'top' ? { long: null } : {}) }));
document.querySelectorAll('[data-figure]').forEach((b) => b.onclick = async () => {
  const f = b.dataset.figure, d = viewer.dress; if (f === 'head') return wear({ on: false });
  const other = d.sex !== f, seen = other && bodyPhotos.front && d.size;
  await wear({ on: true, sex: f, size: other ? d.size && { height: d.size.height } : d.size, ...(other && f === 'man' ? { ...(d.footwear === 'heels' ? { footwear: 'shoes' } : {}), ...(/skirt|maxi|saree/.test(d.bottom) ? wrap('trousers') : {}) } : {}) });
  if (seen) await remeasure(d.size?.height, true); else await topOfPhoto(); syncBody(); touched();
});
for (const kind of ['build', 'pose', 'arms']) document.querySelectorAll(`[data-${kind}]`).forEach((b) => b.onclick = () => wear({ [kind]: +b.dataset[kind], ...(kind === 'build' && viewer.dress.size ? { size: { height: viewer.dress.size.height } } : {}) }));
document.querySelectorAll('[data-cloth]').forEach((i) => i.oninput = () => { const k = i.dataset.cloth, C = viewer.dress.cloth, part = { shirt: 'top', trousers: 'low' }[k]; viewer.dress[k] = i.value; if (C?.[part]) { viewer.dress.cloth = { ...C, [part]: false }; viewer.body?.userData.own.fabric.value.setComponent(part === 'top' ? 0 : 1, 0); if (viewer.fabric) viewer.fabric.fabric[part === 'top' ? 0 : 1] = 0; showCloth(); } viewer.body?.userData.own[k === 'skin' ? 'bare' : k].value.set(i.value); });
document.querySelectorAll('[data-move]').forEach((b) => b.onclick = () => viewer.move(b.dataset.move));
const resize = (k, v) => { const d = viewer.dress, s = { ...(d.size || {}) }; if (v) s[k] = v; else delete s[k]; wear({ size: s }); };
$('tall').onchange = () => { const v = +$('tall').value; if (v >= 120 && v <= 215) { const s = viewer.dress.size; if (s?.levels && bodyPhotos.front) remeasure(v); else resize('height', v); } else say('Enter a height from 120 to 215 cm.', 4000); };
document.querySelectorAll('[data-size]').forEach((i) => i.onchange = () => { const v = +i.value; if (!i.value) resize(i.dataset.size, null); else if (v >= +i.min && v <= +i.max) resize(i.dataset.size, v); else say(`Enter a size from ${i.min} to ${i.max} cm.`, 4000); });
$('size-reset').onclick = () => { bodyPhotos = {}; found = null; showFound(); drawBody(); $('body-say').textContent = ''; wear({ size: null }); };
// Names and logos
const print = async (change, look) => { try { await viewer.setPrint({ ...PLAIN, ...viewer.dress.print, ...change }); } catch (e) { console.error(e); say('That did not work. Try again.', 4000); } syncPrint(); if (look) viewer.face(look === 'back'); fit(); touched(); };
for (const [kind, key, list] of [['text-at', 'textAt', PLACES], ['font', 'font', FONTS], ['logo-at', 'logoAt', PLACES]]) chips(document.querySelector(`[data-kind=${kind}]`), 'print' + key, list, (k) => print({ [key]: k }, key === 'font' ? null : k));
let typing; $('print-text').oninput = () => { clearTimeout(typing); typing = setTimeout(() => $('print-text').onchange(), 450); };
$('print-text').onchange = () => { clearTimeout(typing); const text = $('print-text').value, p = viewer.dress.print || PLAIN; if (text !== p.text) print({ text }, p.text ? null : p.textAt); };
$('print-colour').onchange = (e) => print({ colour: e.target.value });
$('print-size').onchange = (e) => print({ size: +e.target.value }); $('logo-clean').onchange = (e) => print({ clean: e.target.checked });
$('print-logo').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; let logo; try { logo = await readLogo(f); } catch { return say('This file could not be opened as a picture.', 4000); } print({ logo }, (viewer.dress.print || PLAIN).logoAt); };
$('logo-off').onclick = () => print({ logo: null });
function syncPrint() {
  const p = { ...PLAIN, ...viewer.dress.print }, box = $('print-text'); if (document.activeElement !== box) box.value = p.text; $('print-colour').value = p.colour; $('print-size').value = p.size; $('logo-clean').checked = p.clean;
  $('print-name').hidden = !p.text.trim(); $('print-pic').hidden = $('logo-pic').hidden = $('logo-off').hidden = !p.logo; if (p.logo) $('logo-pic').src = p.logo; else $('logo-pic').removeAttribute('src'); $('print-big').hidden = !p.logo && !p.text.trim();
  for (const k of ['textAt', 'font', 'logoAt']) document.querySelectorAll(`[data-kind=${{ textAt: 'text-at', font: 'font', logoAt: 'logo-at' }[k]}] button`).forEach((b, i) => b.setAttribute('aria-pressed', Object.keys(k === 'font' ? FONTS : PLACES)[i] === p[k]));
}
async function syncBody() {
  const d = viewer.dress, on = d.on;
  $('dress').hidden = !on; $('parts-go').hidden = !on; $('stand').parentElement.hidden = on;
  press('figure', on ? d.sex : 'head'); press('build', String(d.build)); press('pose', String(d.pose)); press('arms', String(d.arms || 0)); syncPrint(); showCloth(); press('top', d.top || 'long'); press('bottom', d.bottom || 'trousers'); press('footwear', d.footwear || 'shoes'); press('hairIs', viewer.hair || 'own');
  for (const i of document.querySelectorAll('[data-cloth]')) { const k = i.dataset.cloth, own = viewer.body?.userData.own; i.value = k === 'skin' ? (own ? '#' + own.bare.value.getHexString() : i.value) : d[k] || '#c9a24a'; } $('trim-box').hidden = !CLOTHS[d.bottom];
  if (!on) return;
  const n = natural(await loadBody(), d), s = d.size || {}; $('tall').value = Math.round(n.height);
  document.querySelectorAll('[data-size]').forEach((i) => { const k = i.dataset.size; i.value = Math.round(s[k] || s.seen?.[k] || n[k]); });
}

// ---- Body photos
let bodyPhotos = {};
const VIEWS = { front: 'Front', side: 'Side', back: 'Back' };
function drawBody() {
  $('body-photos').replaceChildren(...Object.entries(VIEWS).map(([k, name]) => {
    const card = document.createElement('div'), pic = document.createElement('div'), p = bodyPhotos[k]; card.className = 'shot'; pic.className = 'pic'; if (p) pic.style.backgroundImage = `url(${p.thumb})`; else pic.textContent = name;
    const pick = (text, camera) => { const l = document.createElement('label'), f = document.createElement('input'); l.className = 'btn'; l.textContent = text; Object.assign(f, { type: 'file', accept: 'image/*' }); if (camera) f.setAttribute('capture', 'environment'); f.dataset.shot = k + (camera ? '-camera' : ''); f.onchange = () => { addBody(k, f.files[0]); f.value = ''; }; l.append(f); return l; };
    const b = document.createElement('b'); b.textContent = name + (p ? ' ✓' : ''); card.append(pic, b, pick('Camera', true), pick('Gallery', false)); return card;
  }));
}
// How far the reading is, in percent. Each step is shown before the phone starts on it.
const reading = async (n, text) => { $('body-bar').hidden = false; $('body-fill').style.transform = `scaleX(${n / 100})`; $('body-now').textContent = Math.round(n) + '%'; $('body-doing').textContent = text; if (!document.hidden) await new Promise((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); r(); }, 0)); }); };
const readOver = () => { $('body-bar').hidden = true; };
async function addBody(k, file) {
  if (!file || busy) return;
  busy = true; $('body-say').textContent = ''; $('body-fill').style.transform = 'scaleX(0)';
  const fault = (t) => { readOver(); $('body-say').textContent = t; };
  try {
    await reading(5, 'Opening the photo');
    let photo; try { photo = await readPhoto(file); } catch { return fault('This file could not be opened as a photo.'); }
    const r = await readBody(photo, k, reading, who); if (r.error) return fault(r.error);
    bodyPhotos[k] = r; drawBody();
    if (!bodyPhotos.front) return fault('Saved. Now add the front photo.');
    await remeasure(+$('tall').value || null, true);
  } catch (e) { console.error(e); fault('That did not work. Try another photo.'); } finally { busy = false; }
}
let found = null;
async function remeasure(height, dress) { // dress: also put on the clothes that were found
  await reading(78, 'Measuring chest, waist, hips, arms and legs');
  const D = await loadBody(), d = viewer.dress, m = measureBody(bodyPhotos, height || natural(D, d).height, natural(D, { ...d, size: { height } }), d.sex);
  found = m; await reading(84, dress ? 'Reading the clothes, patterns and logos' : 'Changing the figure');
  if (dress) { const s = m.sheets(), jpg = (q) => q?.canvas.toDataURL('image/jpeg', 0.88); m.cloth = { front: jpg(s[0]), back: jpg(s[1]) || null, top: s[0].top && s[1]?.top !== false, low: s[0].low && s[1]?.low !== false, tube: s[0].tube, plain: m.plain }; delete m.sheets; await reading(94, 'Dressing the figure'); } else m.cloth = viewer.dress.cloth;
  await wear({ size: m.size, build: 1, ...(dress ? { ...m.clothes, cloth: m.cloth } : {}) });
  await reading(100, 'Done'); setTimeout(readOver, 900); showFound();
}
function showCloth() { const C = viewer?.dress.cloth, on = !!(C?.top || C?.low); $('real-cloth').hidden = !C; document.querySelectorAll('[data-real]').forEach((b) => b.setAttribute('aria-pressed', on === (b.dataset.real === '1'))); }
document.querySelectorAll('[data-real]').forEach((b) => b.onclick = () => { const C = viewer.dress.cloth, on = b.dataset.real === '1'; if (C && !busy) wear({ cloth: { ...C, top: on, low: on } }); });
function showFound() {
  const m = found; $('found').hidden = !m; if (!m) return;
  const c = m.clothes, s = m.size.seen, q = m.quality;
  $('body-say').textContent = `Over the clothes: chest ${Math.round(s.chest)}, waist ${Math.round(s.waist)}, hips ${Math.round(s.hips)} cm.`;
  $('found-list').replaceChildren(...[[c.bottom === 'saree' ? ['Blouse'] : TOPS[c.top], c.shirt], [BOTTOMS[c.bottom], c.trousers], c.trim && c.trim !== c.trousers && [['Border'], c.trim], [SHOES[c.footwear], c.shoes]].filter(Boolean).map(([name, col]) => { const li = document.createElement('li'), dot = document.createElement('i'); if (col) dot.style.background = col; else dot.hidden = true; li.append(dot, name[0]); return li; }));
  $('found-sure').textContent = `Read clearly: body ${q.all}%, clothes ${q.clothes}%.`;
  $('found-tip').textContent = [q.armsTouch ? 'The arms touch the body. Hold them a little away for a better waist.' : '', bodyPhotos.back ? '' : 'The back of the clothes is guessed until you add a back photo.', bodyPhotos.side ? '' : 'Add a side photo for a truer depth.'].filter(Boolean).join(' ');
}
$('found-wear').onclick = () => { if (found && !busy) wear({ ...found.clothes, cloth: found.cloth }); };
drawBody();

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

// ---- Sharing
const APP = 'https://3d-me.vercel.app', TELL = $('share-say').textContent; let shot = null;
const can = (file) => { try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; } };
const pass = async (data) => { try { await navigator.share(data); return true; } catch (e) { if (e.name === 'AbortError') return true; console.error(e); return false; } }; // closing the phone's own share menu is not a fault
function keepFile(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
$('share').onclick = async () => {
  if (busy || !viewer?.res) return;
  try { shot = new File([await viewer.portrait()], '3d-me.jpg', { type: 'image/jpeg' }); } catch (e) { console.error(e); return say('The picture could not be made. Try again.', 5000); }
  if ($('share-pic').src) URL.revokeObjectURL($('share-pic').src); $('share-pic').src = URL.createObjectURL(shot); await $('share-pic').decode().catch(() => {}); $('share-send').hidden = !can(shot); $('share-say').textContent = TELL; $('sharing').showModal();
};
$('share-send').onclick = async () => { if (!await pass({ files: [shot] })) $('share-say').textContent = 'Sharing did not work here. Save the picture and send it from your gallery.'; };
$('share-keep').onclick = () => { keepFile(shot); $('share-say').textContent = 'Picture saved in your downloads.'; };
$('share-model').onclick = async () => {
  const b = $('share-model'); b.disabled = true; $('share-say').textContent = 'Making the 3D file…';
  try {
    const file = new File([await viewer.glb()], '3d-me.glb', { type: 'model/gltf-binary' });
    // Android does not let web pages hand over 3D files, so there the file is saved instead.
    if (can(file) && await pass({ files: [file] })) $('share-say').textContent = TELL;
    else { keepFile(file); $('share-say').textContent = 'This phone cannot send 3D files straight from the app. The file 3d-me.glb is saved in your downloads: attach it in WhatsApp or email as a document.'; }
  } catch (e) { console.error(e); $('share-say').textContent = 'The 3D file could not be made. Try again.'; }
  b.disabled = false;
};
async function shareApp(tell) {
  if (navigator.share && await pass({ title: '3D Me', text: 'Make a 3D figure of yourself from photos', url: APP })) return;
  try { await navigator.clipboard.writeText(APP); tell('Link copied. Paste it in WhatsApp or anywhere.'); } catch { tell('Send this link: ' + APP); }
}
$('share-link').onclick = () => shareApp((t) => { $('share-say').textContent = t; });
$('share-app').onclick = () => shareApp((t) => say(t, 6000));

// ---- Settings
const NOTE = $('set-say').textContent;
function syncSettings() {
  document.querySelectorAll('[data-set]').forEach((e) => { if (e.type === 'checkbox') e.checked = setting(e.dataset.set); else e.setAttribute('aria-pressed', setting(e.dataset.set) === e.dataset.to); });
  $('set-install').hidden = installed();
}
function change(k, v) {
  choose(k, v); syncSettings();
  if (k === 'quality') viewer?.sharp();
  if (k === 'unit') useUnit();
  if (k === 'keep') { shelf(); kept(); }
}
function useUnit() { $('unit').value = setting('unit'); $('unit').onchange(); }
document.querySelectorAll('[data-set]').forEach((e) => { if (e.type === 'checkbox') e.onchange = () => change(e.dataset.set, e.checked); else e.onclick = () => change(e.dataset.set, e.dataset.to); });
$('set').onclick = () => { syncSettings(); $('set-say').textContent = NOTE; listHeads().then((l) => { $('drop-all').disabled = !l.length; }).catch(() => {}); $('settings').showModal(); $('settings').scrollTop = 0; };
$('set-shut').onclick = () => $('settings').close();
$('set-share').onclick = () => shareApp((t) => { $('set-say').textContent = t; });
$('set-install').onclick = () => { $('settings').close(); $('install').onclick(); };
$('drop-all').onclick = async () => {
  const all = await listHeads().catch(() => []); if (!all.length) return;
  if (!await sure(all.length === 1 ? 'Delete the saved head?' : `Delete all ${all.length} saved heads?`, 'They are removed from this phone and cannot be brought back.')) return;
  $('drop-all').disabled = true; $('set-say').textContent = 'Deleting…';
  try { await dropAll(); mine = null; dropped = true; kept(); $('set-say').textContent = 'All saved heads are deleted.'; } catch (x) { console.error(x); $('drop-all').disabled = false; $('set-say').textContent = 'Not everything could be deleted. Try again.'; }
  shelf();
};
$('share-shut').onclick = () => $('sharing').close();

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
if (location.hash === '#debug') window.app = { readTop, SLOTS, pair, readBody, readPhoto, measureBody, natural, loadBody, get viewer() { return viewer; } };
screen('capture'); draw(); shelf();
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
useUnit();
