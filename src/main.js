import { far } from './colour.js';
import { setting, choose } from './settings.js';
import { HATS, HATCOLOURS } from './hat.js';
import { TAILS } from './tail.js';
import { PLACES, FONTS, PLAIN, readLogo } from './print.js';
import { analyse, loadModels, people, TRIANGLES } from './detect.js';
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
  for (const s of ['capture', 'work', 'result', 'pair', 'duo', 'party']) $(s).hidden = s !== name;
  $('mode').hidden = !['capture', 'pair', 'party'].includes(name);
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === (name === 'party' ? party.kind : name)));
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
// Several people in one photo: tap the one you mean, or make everybody.
let front = null; // the photo from the front, for the colour and pattern of the top
const crop = (photo, b, size = 220) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = '#d5dcd3'; g.fillRect(0, 0, size, size); g.drawImage(photo, -b.x * size / b.size, -b.y * size / b.size, photo.width * size / b.size, photo.height * size / b.size); return c; };
function who(photo, all, both) {
  return new Promise((ok) => {
    const d = $('who'); let choice = null; $('who-both').hidden = !both; $('who-both').textContent = all.length === 2 ? 'Both together' : 'Everyone together'; $('who-both').onclick = () => { choice = 'all'; d.close(); };
    $('who-list').replaceChildren(...all.map(({ box: b }, i) => { const q = document.createElement('button'); q.setAttribute('aria-label', `Person ${i + 1} from the left`); q.append(crop(photo, b)); q.onclick = () => { choice = i; d.close(); }; return q; }));
    d.onclose = () => ok(choice); d.showModal();
  });
}
let everyone = null;
async function accept(slot, photo, live, chosen, easy) {
  const choose = live || slot.kind === 'back' ? undefined : async (p, all) => { const i = chosen ?? await who(p, all, slot.kind === 'front'); if (i === 'all') { everyone = { photo, all }; return null; } return i; };
  const v = await analyse(photo, slot.kind === 'back', choose), problem = easy && v.lm && Math.abs(v.yaw) <= 45 ? '' : check(slot, v);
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
    if (everyone) { const e = everyone; everyone = null; busy = false; say(''); openParty(e.all.length === 2 ? 'couple' : 'group'); party[party.kind] = []; addFaces(e.photo, e.all); return; }
    if (problem) { say(problem, 9000); return; }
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
async function build(prefix = '') {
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
    best = Math.max(best, Math.min(99, done / whole * 100)); $('clock').textContent = secs(now2 - t0); $('percent').textContent = `${Math.floor(best)}%`; $('fill').style.width = `${best}%`; $('bar').querySelector('.track').setAttribute('aria-valuenow', Math.floor(best)); if (!$('doing').textContent.endsWith(TALK[step] || '!') || !$('doing').textContent.startsWith(typeof prefix === 'string' ? prefix : '')) $('doing').textContent = (typeof prefix === 'string' ? prefix : '') + (TALK[step] || '');
  };
  const timer = setInterval(tick, 100); tick();
  try { making ??= new Making($('maker')); const f = SLOTS[0], q = f.view.mask; making.start(f.big, f.view.lm.slice(0, 468).map((p) => [(p[0] - q.x) / q.size, (Math.abs(p[1]) - q.y) / q.size])); } catch (e) { console.error(e); }
  try {
    const input = SLOTS.filter((s) => s.view).map((s) => ({ ...s.view, mesh: TRIANGLES }));
    const extra = turns.map((t) => ({ kind: 'turn', lm: t.lm, diag: t.diag, image: t.image }));
    const res = await ask([...input, ...extra], (s, stage, share) => { go(names.indexOf(s)); if (share) part = share; if (stage) try { making?.shape(stage); } catch (e) { console.error(e); } });
    go(names.length); viewer ??= new Viewer($('three')); viewer.setGroup(null); crew = null; // the last step is the finishing
    const eyesShut = res.shut < SHUT, ready = await looks(res, 'own', eyesShut ? $('iris').value : null), total = secs(performance.now() - t0);
    spent[names.length] = performance.now() - last; try { localStorage.setItem('steps', JSON.stringify(spent.map((v) => Math.round(Math.max(60, v))))); } catch { /* no storage */ }
    $('percent').textContent = '100%'; $('fill').style.width = '100%'; await new Promise((r) => setTimeout(r, 180)); making?.clear(); screen('result');
    viewer.dress.hat = SLOTS[0].view?.hat || null; viewer.dress.tail = null; viewer.lean = 0; viewer.hair = 'own'; const shut = eyesShut; viewer.eyes = shut ? $('iris').value : null; await viewer.show(ready, res); syncEyes(); mine = null; dropped = false; kept(); syncBody(); fit(); (saving = (setting('keep') ? autosave() : Promise.resolve()).finally(() => { saving = null; })).then(showCrew);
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
const settings = () => { const { res, ...s } = viewer.snapshot(); return { ...s, crew }; };
// ---- Couples and groups
let crew = null; // { pose, order: [{ id, lean, me }] } from left to right in the picture
const POSES = { couple: { hug: 'Arm around', lean: 'Heads together', hands: 'Holding hands', side: 'Side by side' }, group: { hug: 'Arms around', hands: 'Holding hands', side: 'In a row', rows: 'Two rows' } }, MOST = { couple: 2, group: 6 };
const party = { kind: 'couple', couple: [], group: [], pose: { couple: 'hug', group: 'hug' } };
async function figureOf(e, h) { // a head as a figure of its own
  const box = document.createElement('div'), canvas = document.createElement('canvas'); box.append(canvas); const v = new Viewer(canvas), s = structuredClone(e.set || {}); for (const k of ['hair', 'eyesOpen', 'mate', 'crew']) delete s[k]; Object.assign(v, s, { look: 'photo' }); v.dress = { ...v.dress, sex: 'man', top: 'long', bottom: 'trousers', footwear: 'shoes', ...s.dress, on: true };
  await v.show(await looks(h.res, e.set?.hair || 'own', e.set?.eyesOpen || null), h.res); return v;
}
// The top as it is in the photo of the face, before there are photos of the whole body.
async function topOfPhoto() {
  if (!front || front.done || viewer.dress.cloth || bodyPhotos.front) return; front.done = true;
  try { say('Reading the top from your photo…'); await new Promise((r) => setTimeout(r, 40)); const t = await readTop(front.photo, front.at, front.others); const rgb = (c) => (typeof c === 'string' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c), isHair = t && viewer.res.look?.hair && far(rgb(t.colour), rgb(viewer.res.look.hair)) < 16 && !t.over || t?.coat, more = t ? { ...(t.lower ? { trousers: t.lower } : {}), ...(t.sleeve && t.sleeve < 0.9 ? { top: 'tee', size: { ...viewer.dress.size, sleeve: 5.3 * (1 - t.sleeve) } } : {}) } : {}; if (t) await viewer.setBody(isHair ? { shirt: t.colour, ...more } : { ...more, shirt: t.colour, cloth: { front: t.canvas.toDataURL('image/jpeg', 0.88), back: null, top: true, low: false, tube: false, plain: t.plain } }); } catch (e) { console.error(e); } say('');
}
/** Everybody on one base. list: from left to right, { me } for the figure on screen or { id, lean, e, h } for the others. */
async function together(list, pose) {
  if (!viewer.dress.on) await viewer.setBody({ on: true }); const order = [];
  for (const [i, p] of list.entries()) { if (p.me) { order.push('me'); continue; } say(`Placing person ${i + 1} of ${list.length}…`); await new Promise((r) => setTimeout(r, 30)); const e = p.e || (await listHeads()).find((x) => x.id === p.id), h = p.h || (e && await loadHead(e.id)); if (!h) continue; order.push({ v: await figureOf(e, h), lean: p.lean || 0 }); }
  crew = { pose, order: list.map((p) => ({ id: p.me ? null : p.id, me: !!p.me, lean: p.lean || 0 })) }; viewer.setGroup(order, pose, list.find((p) => p.me)?.lean || 0); viewer.home(); await syncBody(); fit(); showCrew(); say('');
}
const apart = () => { viewer?.setGroup(null); crew = null; showCrew(); };
function showCrew() {
  $('mates').hidden = !crew; if (!crew) return; $('mates').open = true; const kind = crew.order.length === 2 ? 'couple' : 'group';
  chips($('stance'), 'stance', POSES[kind], (k) => { if (busy) return; crew.pose = k; viewer.setGroup(crewNow(), k, crew.order.find((p) => p.me).lean); viewer.home(); press('stance', k); fit(); touched(); }); press('stance', crew.pose);
}
const crewNow = () => viewer.crew.map((p) => (p.root ? { v: p.v, lean: p.lean } : 'me'));
$('mate-off').onclick = () => { if (busy) return; apart(); viewer.home(); fit(); touched(); };
$('mate-swap').onclick = () => { if (busy || !crew) return; crew.order.reverse(); for (const p of crew.order) p.lean *= -1; const now2 = viewer.crew.map((p) => (p.root ? { v: p.v, lean: -p.lean } : 'me')).reverse(); viewer.setGroup(now2, crew.pose, crew.order.find((p) => p.me).lean); viewer.home(); touched(); };
$('who-stop').onclick = () => $('who').close();

// The screen on which a couple or a group is put together.
function openParty(kind) { party.kind = kind; screen('party'); drawParty(); }
async function drawParty() {
  const k = party.kind, list = party[k], few = list.length < 2, many = list.length > MOST[k];
  $('party-title').textContent = k === 'couple' ? 'Make a couple' : 'Make a group'; $('party-text').textContent = k === 'couple' ? 'Add one photo of both together, or a photo of each person.' : `Add one photo of everybody, or several photos. Up to ${MOST.group} people.`;
  $('party-list').replaceChildren(...list.map((c, i) => {
    const card = document.createElement('div'), pic = document.createElement('div'), sex = document.createElement('div'), row = document.createElement('label'), tall = document.createElement('input'), foot = document.createElement('div'), left = document.createElement('button'), off = document.createElement('button'); card.className = 'person'; pic.className = 'pic'; pic.style.backgroundImage = `url(${c.thumb})`; pic.setAttribute('role', 'img'); pic.setAttribute('aria-label', `Person ${i + 1} from the left`);
    sex.className = 'looks two'; for (const [s, t] of [['man', 'Man'], ['woman', 'Woman']]) { const b = document.createElement('button'); b.textContent = t; b.setAttribute('aria-pressed', c.sex === s); b.onclick = () => { c.sex = s; drawParty(); }; sex.append(b); }
    row.className = 'row'; row.append('Height (cm)', tall); Object.assign(tall, { type: 'number', inputMode: 'decimal', min: 120, max: 215, className: 'num', value: c.tall || '', placeholder: c.sex === 'man' ? 176 : 163 }); tall.onchange = () => { const v = +tall.value; c.tall = v >= 120 && v <= 215 ? v : null; if (tall.value && !c.tall) say('Enter a height from 120 to 215 cm.', 4000); drawParty(); };
    foot.className = 'pair-foot'; left.textContent = '◀'; left.setAttribute('aria-label', 'Move to the left'); left.disabled = !i; left.onclick = () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; drawParty(); }; off.textContent = 'Remove'; off.onclick = () => { list.splice(i, 1); drawParty(); }; foot.append(left, off); card.append(pic, sex, row, foot); return card; }));
  chips($('party-pose'), 'partyPose', POSES[k], (p) => { party.pose[k] = p; press('partyPose', p); }); press('partyPose', party.pose[k]);
  $('party-go').disabled = few || many; $('party-go').textContent = k === 'couple' ? 'Build the couple' : `Build the group${list.length ? ` (${list.length})` : ''}`; $('party-note').textContent = many ? `Remove ${list.length - MOST[k]}: a ${k} has at most ${MOST[k]} people.` : few ? (list.length ? 'One more person is needed.' : '') : 'Check Man or Woman for each person. Left and right are as in the picture.'; $('party-set').hidden = !list.length;
  const saved = (await listHeads().catch(() => [])).filter((e) => !list.some((c) => c.id === e.id)); $('party-saved').hidden = !saved.length; $('party-heads').replaceChildren(...saved.map((e) => { const b = document.createElement('button'), i = document.createElement('img'); i.src = e.thumb; i.alt = ''; b.append(i, e.name); b.onclick = () => { list.push({ id: e.id, e, thumb: e.thumb, sex: e.set?.dress?.sex || 'man', tall: e.set?.dress?.size?.height ? Math.round(e.set.dress.size.height) : null }); drawParty(); }; return b; }));
}
function addFaces(photo, all) {
  const list = party[party.kind]; for (const [i, q] of all.entries()) list.push({ photo, face: i, faces: all.length, thumb: crop(photo, q.box, 300).toDataURL('image/jpeg', 0.85), sex: party.kind === 'couple' && list.length === 1 ? (list[0].sex === 'man' ? 'woman' : 'man') : 'man', tall: null }); drawParty();
}
$('party-file').onchange = async (ev) => {
  const files = [...ev.target.files]; ev.target.value = ''; if (!files.length || busy) return; busy = true; say('Looking for people…');
  try { for (const file of files) { let photo; try { photo = await readPhoto(file); } catch { say('This file could not be opened as a photo. Try a JPG or PNG.', 6000); continue; } await new Promise((r) => setTimeout(r, 30)); const all = await people(photo); if (!all.length) { say('No face found. Try a closer, brighter photo.', 6000); continue; } addFaces(photo, all); say(''); } } catch (e) { console.error(e); say('The photo could not be checked. Try again.', 6000); } finally { busy = false; }
};
$('party-go').onclick = async () => {
  if (busy) return; const list = party[party.kind], pose = party.pose[party.kind], made = []; viewer ??= new Viewer($('three')); apart(); const shots = list.filter((c) => c.photo).length; let n = 0, last = null;
  try {
    for (const c of list) {
      if (!c.photo) { const h = await loadHead(c.id); if (!h) throw new Error('missing'); const e = structuredClone(c.e); e.set = { ...e.set, dress: { ...e.set?.dress, sex: c.sex, size: c.tall && c.tall !== Math.round(e.set?.dress?.size?.height || 0) ? { height: c.tall } : e.set?.dress?.size || null } }; made.push({ id: c.id, e, h, lean: 0 }); continue; }
      n++; busy = true; let wrong; try { for (const s of SLOTS) { s.view = null; s.thumb = s.big = ''; } turns.length = 0; now = 0; wrong = await accept(SLOTS[0], c.photo, false, c.face, true); } finally { busy = false; draw(); }
      if (wrong) { screen('party'); drawParty(); say(`Person ${list.indexOf(c) + 1}: ${wrong}`, 9000); return; }
      Object.assign(viewer.dress, { on: true, sex: c.sex, size: c.tall ? { height: c.tall } : null, cloth: null, long: null, print: null, skin: null, pose: 0, arms: 0, build: 1, bottom: 'trousers', top: 'long', footwear: 'shoes', shirt: '#3f5f8f', trousers: '#2c303a', shoes: '#2a1d17' }); viewer.look = 'photo'; bodyPhotos = {}; found = null; showFound(); drawBody(); $('body-say').textContent = '';
      await build(`Person ${n} of ${shots}. `); if ($('result').hidden) return; await topOfPhoto(); while (saving) await saving; if (mine) await renameHead({ ...mine, set: settings(), thumb: viewer.thumb() }).then(() => { mine.set = settings(); }).catch(() => {});
      last = { id: mine?.id || null, e: { ...(mine || { name: 'Person' }), set: settings() }, h: { res: viewer.snapshot().res }, lean: SLOTS[0].view?.lean || 0 }; made.push(last);
    }
    if (!last) { const c = made[0]; screen('result'); await reopen(c.e, true); if (!viewer.dress.on || c.e.set?.dress) await viewer.setBody({ ...c.e.set?.dress, on: true }); last = c; }
    busy = true; await together(made.map((p) => (p === last ? { ...p, me: true } : p)), pose); document.querySelector('[data-tab=body]').click(); say(list.length === 2 ? 'Your couple is ready.' : 'Your group is ready.', 5000);
  } catch (e) { console.error(e); screen('party'); drawParty(); say('This did not work. Try again, or use other photos.', 8000); return; } finally { busy = false; }
  touched();
};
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
async function reopen(e, alone) {
  if (busy) return;
  busy = true; say('Opening…');
  try {
    const h = await loadHead(e.id); if (!h) throw new Error('missing');
    screen('result'); viewer ??= new Viewer($('three')); viewer.setGroup(null); crew = null; viewer.dress.on = false;
    const s = structuredClone(e.set || { depth: h.depth, tone: h.tone, look: h.look, dress: h.dress }); delete s.hair; delete s.eyesOpen; delete s.mate; delete s.crew; Object.assign(viewer, s); Object.assign(viewer.dress, { tail: null, sex: 'man', top: 'long', bottom: 'trousers', footwear: 'shoes', skin: null, size: null, arms: 0, print: null, cloth: null, long: null, hat: null, ...s.dress }); viewer.lean = 0; const style = e.set?.hair || 'own'; viewer.hair = style; viewer.eyes = e.set?.eyesOpen || null; bodyPhotos = {}; found = null; showFound(); drawBody(); $('body-say').textContent = '';
    await viewer.show(await looks(h.res, style, viewer.eyes), h.res); mine = e; kept(); sync(); fit(); const w = e.set?.crew || (e.set?.mate && { pose: e.set.mate.close ? 'hug' : 'side', order: e.set.mate.side > 0 ? [{ me: true, lean: e.set.mate.close?.[0] }, { id: e.set.mate.id, lean: e.set.mate.close?.[1] }] : [{ id: e.set.mate.id, lean: e.set.mate.close?.[1] }, { me: true, lean: e.set.mate.close?.[0] }] });
    if (w && !alone) { const have = new Set((await listHeads()).map((x) => x.id)), left = w.order.filter((p) => p.me || have.has(p.id)); if (left.length > 1) await together(left, w.pose).catch(console.error); if (left.length < w.order.length) say('Somebody of this group was deleted.', 5000); } showCrew();
    $('built').textContent = `${e.name} · ${allPoints(h.res)} points`; say('');
  } catch (x) { console.error(x); screen('capture'); say('This head could not be opened.', 5000); } finally { busy = false; }
}
async function store(name, own) {
  const e = { id: crypto.randomUUID(), name, own, time: Date.now(), thumb: viewer.thumb(), set: settings() };
  try {
    await keepHead(e, { res: viewer.snapshot().res }); navigator.storage?.persist?.().catch(() => {});
    mine = e; kept();
    const all = await listHeads(), used = new Set(all.flatMap((x) => (x.set?.crew?.order || []).map((p) => p.id))); for (const o of all.filter((x) => x.own === false).slice(LAST)) if (!used.has(o.id)) await dropHead(o.id); // members of a group stay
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
chips($('tails'), 'tailIs', TAILS, (k) => { viewer.dress.tail = k; viewer.putTail(); press('tailIs', viewer.tailIs); if (k !== 'none' && viewer.tailIs === 'none') say('Long hair is not tied. Choose another hair style first.', 5000); fit(); touched(); });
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
  press('figure', on ? d.sex : 'head'); press('build', String(d.build)); press('pose', String(d.pose)); press('arms', String(d.arms || 0)); syncPrint(); showCloth(); press('top', d.top || 'long'); press('bottom', d.bottom || 'trousers'); press('footwear', d.footwear || 'shoes'); press('hairIs', viewer.hair || 'own'); press('tailIs', viewer.tailIs || 'none');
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
$('build').onclick = () => build();
$('live').onclick = live;
if (!cameraSupported()) { $('live').hidden = true; $('plain').hidden = false; }
$('again').onclick = () => { say(''); const two = !$('duo').hidden; screen(two ? 'pair' : 'capture'); if (!two) draw(); };
document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { if (busy) return; say(''); const k = b.dataset.mode; if (k === 'couple' || k === 'group') openParty(k); else screen(k); });
const pair = setupPair({ say, screen, ask, readPhoto, thumb, save: saveFile });
$('spin').onchange = (e) => { viewer.controls.autoRotate = e.target.checked; };
$('glb').onclick = () => saveFile($('glb'), () => viewer.glb(), '3d-me.glb');
$('obj').onclick = async () => { say('Preparing the colour file…'); await new Promise((r) => setTimeout(r, 60)); let good = true; await saveFile($('obj'), () => viewer.obj(mm, $('stand').checked).catch((e) => { good = false; throw e; }), `3d-me-colour-${Math.round(mm)}mm.zip`); if (good) say('Colour file saved in your downloads.', 4000); };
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
