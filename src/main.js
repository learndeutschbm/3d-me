import { EDGES, findFaces, loadDetector } from './detect.js';
import { buildHead, guessHair, sampler } from './head.js';
import { Viewer } from './viewer.js';

const $ = (id) => document.getElementById(id);
const canvas = $('photo');
let viewer, current, job = 0;

let hide;
const say = (text, ms) => {
  clearTimeout(hide);
  $('status').hidden = !text; $('status').textContent = text || '';
  if (ms) hide = setTimeout(say, ms);
};
const screen = (name) => {
  for (const s of ['start', 'pick', 'result']) $(s).hidden = s !== name;
  $('again').hidden = name === 'start';
};
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

async function open(file) {
  if (!file) return;
  const id = ++job;
  say('Looking for a face…');
  try {
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { say('This file could not be opened as a photo. Try a JPG or PNG.'); return; }
    const s = Math.min(1, 2048 / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * s); canvas.height = Math.round(img.height * s);
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    await new Promise((r) => setTimeout(r, 30)); // let the message paint
    const faces = await findFaces(canvas);
    if (id !== job) return;
    if (!faces.length) { screen('start'); say('No face found. Try a closer, brighter photo taken from the front.'); return; }
    say('');
    if (faces.length === 1) make(faces[0]); else choose(faces);
  } catch (e) {
    console.error(e);
    if (id === job) say('Something went wrong while making the model. Reload the page and try again.');
  }
}

function bounds(face, pad) {
  const xs = face.map((p) => p.x * canvas.width), ys = face.map((p) => p.y * canvas.height);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  return { x: x0 - w * pad, y: y0 - h * pad, w: w * (1 + 2 * pad), h: h * (1 + 2 * pad) };
}

function choose(faces) {
  screen('pick');
  document.querySelectorAll('.face').forEach((b) => b.remove());
  faces.sort((a, b) => a[1].x - b[1].x).forEach((f, i) => {
    const b = bounds(f, 0.08), el = document.createElement('button');
    el.className = 'face'; el.setAttribute('aria-label', `Face ${i + 1} from the left`);
    Object.assign(el.style, { left: b.x / canvas.width * 100 + '%', top: b.y / canvas.height * 100 + '%', width: b.w / canvas.width * 100 + '%', height: b.h / canvas.height * 100 + '%' });
    el.onclick = () => make(f);
    $('stage').append(el);
  });
}

function make(landmarks) {
  screen('result');
  viewer ??= new Viewer($('three'));
  const { width, height } = canvas, crop = bounds(landmarks, 0.04);
  const tex = document.createElement('canvas');
  const s = Math.min(1024 / Math.max(crop.w, crop.h), 2);
  tex.width = Math.round(crop.w * s); tex.height = Math.round(crop.h * s);
  tex.getContext('2d').drawImage(canvas, crop.x, crop.y, crop.w, crop.h, 0, 0, tex.width, tex.height);
  viewer.setTexture(tex);
  const sample = sampler(canvas.getContext('2d'), width, height);
  current = { landmarks, width, height, sample, crop, edges: EDGES };
  $('hair').value = hex(guessHair(landmarks, width, height, sample));
  $('depth').value = 1;
  viewer.home();
  rebuild();
  if (crop.w < 160) say('The face is small in this photo, so the model will look soft.', 5000);
}

function rebuild() {
  viewer.show(buildHead({ ...current, hair: rgb($('hair').value), depth: +$('depth').value }));
}

async function save(kind) {
  const btn = $(kind); btn.disabled = true;
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await viewer[kind]()); a.download = `3d-me.${kind}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { console.error(e); say('The file could not be saved. Try again.', 5000); }
  btn.disabled = false;
}

for (const id of ['file', 'selfie']) $(id).onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
$('again').onclick = () => { job++; say(''); screen('start'); };
$('depth').oninput = $('hair').oninput = rebuild;
$('spin').onchange = (e) => { viewer.controls.autoRotate = e.target.checked; };
$('glb').onclick = () => save('glb');
$('stl').onclick = () => save('stl');
document.querySelectorAll('[data-look]').forEach((b) => b.onclick = () => {
  viewer.setLook(b.dataset.look);
  document.querySelectorAll('[data-look]').forEach((o) => o.setAttribute('aria-pressed', o === b));
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); open(e.dataTransfer.files[0]); });
if (import.meta.env.DEV || location.hash === '#debug') window.app = { get viewer() { return viewer; } };
loadDetector().catch(() => {}); // warm up; a failure is reported when a photo is opened
