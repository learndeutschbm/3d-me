// Finds the face points and the hair in one photo.
import { far, lab } from './colour.js';
import { FaceLandmarker, ImageSegmenter, FilesetResolver } from '@mediapipe/tasks-vision';

// The lines between the 468 face points; the live view also marks the middle of every line.
export const PAIRS = (() => {
  const seen = new Set(), out = [];
  for (const { start: a, end: b } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) { const k = Math.min(a, b) * 1000 + Math.max(a, b); if (!seen.has(k)) { seen.add(k); out.push(a, b); } }
  return new Uint16Array(out);
})();
/** The triangles between the face points, for finding the same spot of skin in every picture. */
export const TRIANGLES = (() => { const e = FaceLandmarker.FACE_LANDMARKS_TESSELATION, out = []; for (let i = 0; i + 2 < e.length; i += 3) out.push(e[i].start, e[i + 1].start, e[i + 2].start); return new Uint16Array(out); })();
export const POINTS = 468 + PAIRS.length / 2 + TRIANGLES.length;
export const spread = (get) => { // all points of one face, from a function that gives the 468
  const p = Array.from({ length: 468 }, (_, i) => get(i));
  for (let i = 0; i < PAIRS.length; i += 2) { const a = p[PAIRS[i]], b = p[PAIRS[i + 1]]; p.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
  for (let i = 0; i < TRIANGLES.length; i += 3) for (let k = 0; k < 3; k++) { const a = p[TRIANGLES[i + k]], b = p[TRIANGLES[i + (k + 1) % 3]], c = p[TRIANGLES[i + (k + 2) % 3]]; p.push([a[0] * 0.6 + b[0] * 0.2 + c[0] * 0.2, a[1] * 0.6 + b[1] * 0.2 + c[1] * 0.2]); }
  return p;
};

let ready;
export function loadModels() {
  ready ??= (async () => {
    const files = await FilesetResolver.forVisionTasks('/wasm');
    const face = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numFaces: 4, minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3,
    });
    const hair = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/models/hair_segmenter.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
    });
    return { face, hair };
  })().catch((e) => { ready = undefined; throw e; });
  return ready;
}

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const M = 512;

function hairMask(hair, photo, box) {
  const c = canvasOf(M, M), g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, M, M);
  const s = M / box.size;
  g.drawImage(photo, -box.x * s, -box.y * s, photo.width * s, photo.height * s);
  const r = hair.segment(c), m = r.confidenceMasks[r.confidenceMasks.length - 1];
  const f = m.getAsFloat32Array(), out = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) out[i] = f[i] * 255;
  const mask = { data: out, w: m.width, h: m.height, ...box };
  r.close?.();
  return mask;
}

const pixels = (photo) => photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, photo.width, photo.height);
const area = (f) => { const x = f.map((p) => p.x), y = f.map((p) => p.y); return (Math.max(...x) - Math.min(...x)) * (Math.max(...y) - Math.min(...y)); };

// Search the whole photo, then enlarged parts of it, because small faces are easily missed.
function largestFace(face, photo) {
  const { width: w, height: h } = photo;
  const pick = (list) => list.sort((a, b) => area(b) - area(a))[0];
  let best = pick(face.detect(photo).faceLandmarks);
  if (best) return best;
  // Padding helps when the head fills the frame; tiles help when it is far away.
  const spots = [[-w * 0.3, -h * 0.3, w * 1.6, h * 1.6]];
  for (const k of [0.65, 0.4]) for (let y = 0; y <= 1; y += 0.25) for (let x = 0; x <= 1; x += 0.5) spots.push([(w - w * k) * x, (h - h * k) * y, w * k, h * k]);
  for (const [x, y, tw, th] of spots) {
    const c = canvasOf(640, 640 * th / tw), g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(photo, -x * 640 / tw, -y * 640 / tw, w * 640 / tw, h * 640 / tw);
    best = pick(face.detect(c).faceLandmarks);
    if (best) return best.map((p) => ({ x: (x + p.x * tw) / w, y: (y + p.y * th) / h, z: p.z * tw / w }));
  }
}

// + when the nose points to the right of the photo.
export function yawOf(lm) {
  const l = lm[234], r = lm[454];
  return Math.atan2(-(r.z - l.z), r.x - l.x) * 180 / Math.PI * -1;
}

// Where is the hair in this camera frame? Used to line up the photo of the back of the head.
export async function quickHair(frame) {
  const { face, hair } = await loadModels(), { width: w, height: h } = frame, size = Math.max(w, h);
  const m = hairMask(hair, frame, { x: (w - size) / 2, y: (h - size) / 2, size }), b = bounds(m);
  if (!b || face.detect(frame).faceLandmarks.length) return null;
  const tall = (b.y1 - b.y0) / h;
  return { x: (b.x0 + b.x1) / 2 / w, y: (b.y0 + b.y1) / 2 / h, tall, edge: b.y0 < h * 0.02 || b.x0 < w * 0.02 || b.x1 > w * 0.98 };
}

// Live view: where are hair, forehead, beard, ears and neck? Given as points relative to the face, so they follow it between two looks.
export async function liveParts(frame, lm, px) {
  const { hair } = await loadModels(), { width: w, height: h } = frame, P = (i) => [lm[i].x * w, lm[i].y * h];
  const [ax, ay] = P(152), [bx, by] = P(10), tall = Math.hypot(bx - ax, by - ay), up = [(bx - ax) / tall, (by - ay) / tall], size = tall * 2.7;
  const m = hairMask(hair, frame, { x: (ax + bx) / 2 + up[0] * tall * 0.2 - size / 2, y: (ay + by) / 2 + up[1] * tall * 0.2 - size / 2, size });
  const is = (x, y) => { const a = Math.round((x - m.x) / m.size * m.w), b = Math.round((y - m.y) / m.size * m.h); return a >= 0 && b >= 0 && a < m.w && b < m.h && x >= 0 && y >= 0 && x < w && y < h && m.data[b * m.w + a] > 127; };
  const rel = (x, y) => [(x - bx) / tall, (y - by) / tall], tops = [], brow = [], step = tall / 46;
  let top = h;
  for (let j = 0, y = by - tall * 0.9; y < by + tall * 0.75; y += step * 0.87, j++) for (let x = bx - tall * 1.1 + (j % 2) * step / 2; x < bx + tall * 1.1; x += step) if (is(x, y)) { tops.push(rel(x, y)); top = Math.min(top, y); }
  // Forehead: from the highest face points up to where the hair begins.
  const arc = [54, 103, 67, 109, 10, 338, 297, 332, 284].map(P), gap = tall / 64;
  for (let i = 0; i < arc.length - 1; i++) for (let q = 0; q < 1; q += 0.125) {
    const x = arc[i][0] + (arc[i + 1][0] - arc[i][0]) * q, y = arc[i][1] + (arc[i + 1][1] - arc[i][1]) * q, col = [];
    for (let t = gap; t < tall * 0.35; t += gap) { const u = x + up[0] * t, v = y + up[1] * t; if (is(u, v)) { brow.push(...col); break; } col.push(rel(u, v)); }
  }
  // Skin tone of this face right now, from cheeks and nose.
  const see = (x, y) => { const i = ((y | 0) * w + (x | 0)) * 4; return x < 0 || y < 0 || x >= w || y >= h ? null : [px[i], px[i + 1], px[i + 2]]; };
  const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const cheeks = [50, 280, 101, 330, 205, 425, 4, 195, 118, 347].map((i) => see(...P(i))).filter(Boolean);
  const out = { beard: [], ears: [], neck: [] };
  if (cheeks.length > 5) {
    const skin = [0, 1, 2].map((k) => mid(cheeks.map((c) => c[k]))), sl = lum(skin), sum = skin[0] + skin[1] + skin[2];
    // Same mix of red, green and blue as the cheeks; it may be darker, as in the shade of the chin.
    const skinny = (c, low = 0.45) => { const t = c[0] + c[1] + c[2] + 1, l = lum(c) / sl; return l > low && l < 1.5 && Math.abs(c[0] / t - skin[0] / sum) < 0.055 && Math.abs(c[2] / t - skin[2] / sum) < 0.055; };
    const dark = (c) => lum(c) < sl * 0.62;
    const inside = (ring, x, y) => { let r = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
    const oval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109].map(P);
    const lips = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185].map(P), nose = P(2), ear = (a, b) => [P(a), P(b)];
    const height = (x, y) => (x - ax) * up[0] + (y - ay) * up[1], noseUp = height(...nose), half = Math.hypot(P(172)[0] - P(397)[0], P(172)[1] - P(397)[1]) / 2;
    // Beard: dark hair in the lower face, and just under the chin.
    let area = 0, own = 0;
    for (let y = nose[1] - tall * 0.12; y < ay + tall * 0.14; y += step * 0.87) for (let x = Math.min(...oval.map((o) => o[0])); x < Math.max(...oval.map((o) => o[0])); x += step) {
      const t = height(x, y), face = inside(oval, x, y); if (t > noseUp + tall * 0.12 || (!face && (t > 0 || Math.abs((x - ax) * up[1] - (y - ay) * up[0]) > half * 0.7)) || inside(lips, x, y)) continue;
      const near = Math.hypot(x - nose[0], y - nose[1]) < tall * 0.06; if (near) continue;
      if (face) area++; const c = see(x, y); if (c && dark(c) && face) own++; if (c && dark(c)) out.beard.push(rel(x, y));
    }
    if (own < area * 0.12) out.beard = []; // shadows are not a beard
    // Ears: skin just outside the face, between eye and mouth height.
    for (const [a, b] of [ear(127, 58), ear(356, 288)]) {
      const dir = Math.sign((a[0] + b[0]) / 2 - (P(10)[0] + ax) / 2), turned = Math.abs(P(4)[0] - (a[0] + b[0]) / 2) / tall, found = [];
      for (let q = 0; q < 1; q += 0.045) for (let t = 0.015; t < 0.26; t += 0.028) { const x = a[0] + (b[0] - a[0]) * q + dir * t * tall, y = a[1] + (b[1] - a[1]) * q, c = see(x, y); if (c && !is(x, y) && !inside(oval, x, y) && skinny(c, 0.4)) found.push([rel(x, y), t]); }
      if (turned > 0.18 && found.length > 5) out.ears.push(...found.map((f) => f[0]));
    }
    // Neck: skin below the chin, row by row from the middle outwards.
    for (let t = 0.05; t < 0.5; t += 0.03) for (const dir of [-1, 1]) for (let q = dir < 0 ? 0 : 1, miss = 0; q < 36 && miss < 3; q++) {
      const x = ax - up[0] * t * tall + dir * q * step, y = ay - up[1] * t * tall, c = see(x, y); if (c && skinny(c, 0.3) && !dark(c)) out.neck.push(rel(x, y)); else if (q * step > half * 0.5) miss++;
    }
  }
  return { ...out, hair: tops, forehead: brow, top: tops.length > 30 ? top / h : 1 };
}

// Is there a hat on the head? Then its colours are read, and what it covers is marked as unknown.
function findHat(mask, image, lm, w, h) {
  const { data } = image, at = (x, y) => { const i = (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4; return [data[i], data[i + 1], data[i + 2]]; }, p = (i) => [lm[i].x * w, lm[i].y * h];
  const top = p(10), low = p(152), up = [top[0] - low[0], top[1] - low[1]], tall = Math.hypot(...up), u = [up[0] / tall, up[1] / tall], s = [-u[1], u[0]], spot = (a, b) => [top[0] + u[0] * a * tall + s[0] * b * tall, top[1] + u[1] * a * tall + s[1] * b * tall];
  const med = (l) => [0, 1, 2].map((k) => l.map((c) => c[k]).sort((a, b) => a - b)[l.length >> 1]), skin = med([50, 280, 151, 9, 205, 425].map((i) => at(...p(i)))), hairy = (x, y) => { const a = Math.round((x - mask.x) / mask.size * mask.w), b = Math.round((y - mask.y) / mask.size * mask.h); return a >= 0 && b >= 0 && a < mask.w && b < mask.h ? mask.data[b * mask.w + a] : 0; };
  let n = 0, cloth = 0, hair = 0; const brim = [], crown = [];
  for (let a = 0.1; a <= 0.5; a += 0.03) for (let b = -0.24; b <= 0.24; b += 0.04) { const [x, y] = spot(a, b); if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue; n++; const c = at(x, y); if (hairy(x, y) > 110) { hair++; continue; } if (far(c, skin) > 17) { cloth++; (a < 0.24 ? brim : a > 0.33 ? crown : []).push(c); } }
  if (n < 60 || hair > n * 0.3 || cloth < n * 0.55 || brim.length < 8 || crown.length < 8) return null;
  const A = med(brim); let B = A; // the first other colour above the edge of the hat
  for (let a = 0.26; a < 0.85; a += 0.03) { const row = []; for (let b = -0.16; b <= 0.16; b += 0.02) for (const e of [0, 0.03]) { const [x, y] = spot(a + e, b); if (x > 1 && y > 1 && x < w - 1 && y < h - 1) row.push(at(x, y)); } if (row.length < 20) break; const c = med(row); if (far(c, A) > 25 && row.filter((q) => far(q, c) < 20).length > row.length * 0.7) { B = c; break; } }
  const same = (l, c) => l.filter((q) => far(q, c) < 20).length / l.length; if (same(brim, A) < 0.6 || (B === A && same(crown, A) < 0.6)) return null; // a wall behind a bald head is no hat: a hat has its own even colours
  const dull = lab(A); if (far(A, B) < 12 && dull[0] < 48 && Math.hypot(dull[1], dull[2]) < 15) return null; // very short dark hair looks just like a dark cap
  // The same colour far beside and above the head: that is the wall, not a hat.
  const wall = []; for (const b of [-1.15, -1, -0.85, 0.85, 1, 1.15]) for (let a = 0.05; a < 0.6; a += 0.08) { const [x, y] = spot(a, b); if (x > 1 && y > 1 && x < w - 1 && y < h - 1 && hairy(x, y) < 60) wall.push(at(x, y)); }
  if (wall.length > 5 && same(wall, B) > 0.35) return null;
  mask.hide ??= new Uint8Array(mask.w * mask.h);
  for (let j = 0; j < mask.h; j++) for (let i = 0; i < mask.w; i++) { const k = j * mask.w + i; if (mask.data[k] > 110) continue; const x = mask.x + (i + 0.5) * mask.size / mask.w, y = mask.y + (j + 0.5) * mask.size / mask.h, d = (x - top[0]) * u[0] + (y - top[1]) * u[1]; if (d > -0.3 * tall && far(at(x, y), skin) > 15) mask.hide[k] = 1; else if (d > 0.08 * tall) mask.hide[k] = 1; }
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), lightBrim = lab(A)[0] > 70, red = lab(B)[1] > 28;
  return { kind: lightBrim && red ? 'santa' : 'wool', main: hex(B), brim: lightBrim && red ? '#f4f1ea' : hex(A) };
}
/** How far a head leans to the side, in degrees: + towards the right of the picture. */
export const leanOf = (lm, w, h) => Math.atan2((lm[10].x - lm[152].x) * w, (lm[152].y - lm[10].y) * h) * 180 / Math.PI;
/** All people in a photo, from left to right: a square round each head. Far smaller faces in the background do not count. */
// Small faces, and faces that touch, are easily missed in the whole photo. So parts of it are searched again, enlarged.
function allFaces(face, photo) {
  const { width: w, height: h } = photo, S = 640, c = canvasOf(S, S), g = c.getContext('2d', { willReadFrequently: true });
  const frame = (lm) => { const xs = lm.map((p) => p.x * w), ys = lm.map((p) => p.y * h), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), d = Math.max(...ys); return { x: (a + b) / 2, y: (t + d) / 2, r: Math.max(b - a, d - t) / 2 }; };
  const look = (x, y, size, hide = []) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, S, S); const k = S / size; g.drawImage(photo, -x * k, -y * k, w * k, h * k);
    for (const f of hide) { g.beginPath(); g.ellipse((f.x - x) * k, (f.y - y) * k, f.r * 0.72 * k, f.r * 0.95 * k, 0, 0, 7); g.fill(); }
    return face.detect(c).faceLandmarks.map((lm) => lm.map((p) => ({ x: (x + p.x * size) / w, y: (y + p.y * size) / h, z: p.z * size / w })));
  };
  const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.75 * Math.max(a.r, b.r), out = face.detect(photo).faceLandmarks.map((lm) => ({ lm, f: frame(lm) }));
  // A new face counts when it is found once more with itself in the middle.
  const add = (list) => { for (const lm of list) { const f = frame(lm); if (out.length > 7 || out.some((o) => same(o.f, f)) || f.x < 0 || f.y < 0 || f.x > w || f.y > h) continue; const again = look(f.x - f.r * 2.4, f.y - f.r * 2.4, f.r * 4.8, out.map((o) => o.f)).find((q) => { const e = frame(q); return same(e, f) && e.r > f.r * 0.7 && e.r < f.r * 1.4; }); if (again) out.push({ lm: again, f: frame(again) }); } };
  const big = Math.max(w, h), known = Math.max(0, ...out.map((o) => o.f.r));
  if (known < Math.min(w, h) * 0.3) for (const share of [0.62, 0.4]) { const size = Math.max(share * big, known * 5), n = (len) => Math.max(1, Math.ceil((len - size) / (size * 0.6)) + 1); for (let j = 0; j < n(h); j++) for (let i = 0; i < n(w); i++) add(look(n(w) > 1 ? i * (w - size) / (n(w) - 1) : (w - size) / 2, n(h) > 1 ? j * (h - size) / (n(h) - 1) : (h - size) / 2, size)); if (share < 0.5 || size > 0.62 * big + 1) break; }
  for (const o of out.slice()) for (const k of [6, 9]) add(look(o.f.x - o.f.r * k / 2, o.f.y - o.f.r * k / 2, o.f.r * k, out.map((q) => q.f))); // next to a known face, with that face covered
  return out.map((o) => o.lm);
}
// The points of one face, measured once more on an enlarged, upright picture of just this face.
function sharpen(face, photo, lm, others = []) {
  const { width: w, height: h } = photo, S = 768, c = canvasOf(S, S), g = c.getContext('2d', { willReadFrequently: true });
  const box = (f) => { const xs = f.map((p) => p.x * w), ys = f.map((p) => p.y * h), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), d = Math.max(...ys); return { x: (a + b) / 2, y: (t + d) / 2, r: Math.max(b - a, d - t) / 2 }; };
  if (box(lm).r * 2 > Math.min(w, h) * 0.45) return lm; // large enough already
  for (let t = 0; t < 2; t++) {
    const f = box(lm), k = S / (f.r * 3.4), a = Math.atan2((lm[152].x - lm[10].x) * w, (lm[152].y - lm[10].y) * h), cs = Math.cos(a), sn = Math.sin(a);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#808080'; g.fillRect(0, 0, S, S); g.imageSmoothingQuality = 'high'; g.setTransform(k * cs, k * sn, -k * sn, k * cs, S / 2 - k * (cs * f.x - sn * f.y), S / 2 - k * (sn * f.x + cs * f.y)); g.drawImage(photo, 0, 0);
    for (const o of others) { const q = box(o), b = Math.atan2((o[152].x - o[10].x) * w, (o[152].y - o[10].y) * h), tall = Math.hypot((o[152].x - o[10].x) * w, (o[152].y - o[10].y) * h) / 2; g.fillStyle = '#808080'; g.beginPath(); g.ellipse(q.x, q.y, tall * 0.62, tall * 0.9, -b, 0, 7); g.fill(); }
    let best = null, d = f.r * 0.6; for (const q of face.detect(c).faceLandmarks) { const m = q.map((p) => { const u = (p.x * S - S / 2) / k, v = (p.y * S - S / 2) / k; return { x: (f.x + u * cs + v * sn) / w, y: (f.y - u * sn + v * cs) / h, z: p.z * S / k / w }; }), e = box(m), l = Math.hypot(e.x - f.x, e.y - f.y); if (l < d && e.r > f.r * 0.6 && e.r < f.r * 1.5) { d = l; best = m; } }
    if (!best) return lm; lm = best;
  }
  return lm;
}
export async function people(photo) {
  const { face } = await loadModels(), { width: w, height: h } = photo, rough = allFaces(face, photo), list = rough.map((lm, i) => sharpen(face, photo, lm, rough.filter((_, k) => k !== i))), most = Math.max(0, ...list.map(area));
  return list.filter((f) => area(f) > most * 0.3).map((lm) => { const xs = lm.map((p) => p.x * w), ys = lm.map((p) => p.y * h), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2, size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.6; return { lm, box: { x: x - size / 2, y: y - size * 0.56, size } }; }).sort((a, b) => a.box.x - b.box.x);
}
// Hair that belongs to somebody else in the photo is taken out of the mask.
function onlyMine(mask, mine, others, w, h) {
  const line = (lm) => { const p = (i) => [lm[i].x * w, lm[i].y * h], a = p(10), b = p(152), l = p(234), r = p(454); return { a, b, wide: Math.hypot(l[0] - r[0], l[1] - r[1]) }; }, m = line(mine), o = others.map(line);
  const away = (q, x, y) => { const dx = q.b[0] - q.a[0], dy = q.b[1] - q.a[1], t = Math.min(1, Math.max(-0.35, ((x - q.a[0]) * dx + (y - q.a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - q.a[0] - dx * t, y - q.a[1] - dy * t) / q.wide; };
  mask.hide ??= new Uint8Array(mask.w * mask.h);
  for (let j = 0; j < mask.h; j++) for (let i = 0; i < mask.w; i++) { const k = j * mask.w + i, x = mask.x + (i + 0.5) * mask.size / mask.w, y = mask.y + (j + 0.5) * mask.size / mask.h, d = away(m, x, y); if (o.some((q) => away(q, x, y) < d * 1.04)) { mask.data[k] = 0; mask.hide[k] = 1; } }
  return mask;
}
/** who: asks which person is meant, when there are several. */
export async function analyse(photo, isBack, who) {
  const { face, hair } = await loadModels();
  const { width: w, height: h } = photo, image = pixels(photo);
  if (isBack) {
    let box = { x: (w - Math.max(w, h)) / 2, y: (h - Math.max(w, h)) / 2, size: Math.max(w, h) }, b;
    for (let k = 0; k < 2; k++) {
      const m = hairMask(hair, photo, box);
      b = bounds(m);
      // A head has space around it; hair "everywhere" is a wall or a blanket.
      if (!b || (!k && b.x1 - b.x0 > w * 0.96 && b.y1 - b.y0 > h * 0.96)) return { error: 'hair' };
      // Close up, real hair fills a good part of the frame; stray specks on a wall do not.
      if (k && Math.max(b.x1 - b.x0, b.y1 - b.y0) < box.size * 0.4) return { error: 'hair' };
      if (k) return { image, mask: fill(m), hair: b };
      const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) * 1.7;
      box = { x: (b.x0 + b.x1) / 2 - size / 2, y: (b.y0 + b.y1) / 2 - size / 2, size };
    }
  }
  let lm, others = []; if (who) { const all = await people(photo); if (all.length > 1) { const i = await who(photo, all); if (i === null || i === undefined) return { error: 'stop' }; lm = all[i].lm; others = all.filter((_, k) => k !== i).map((q) => q.lm); } }
  if (!lm) { lm = largestFace(face, photo); if (lm) lm = sharpen(face, photo, lm); }
  if (!lm) return { error: 'face' };
  const xs = lm.map((p) => p.x * w), ys = lm.map((p) => p.y * h);
  const top = Math.min(...ys), tall = Math.max(...ys) - top, size = tall * 2.7;
  const box = { x: (Math.min(...xs) + Math.max(...xs)) / 2 - size / 2, y: top + tall * 0.35 - size / 2, size };
  const mask = others.length ? onlyMine(hairMask(hair, photo, box), lm, others, w, h) : hairMask(hair, photo, box), hat = who === undefined && Math.abs(yawOf(lm.map((p) => ({ x: p.x * w, z: p.z * w })))) > 30 ? null : findHat(mask, image, lm, w, h);
  return { hat, lean: leanOf(lm, w, h), others: others.map((q) => [q[1].x, q[1].y]), image, lm: lm.map((p) => [p.x * w, -p.y * h, -p.z * w]), yaw: yawOf(lm.map((p) => ({ x: p.x * w, z: p.z * w }))), mask, faceWidth: Math.max(...xs) - Math.min(...xs) };
}

// Seen from behind, everything between the left and right edge of the hair is hair.
function fill(m) {
  for (let y = 0; y < m.h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x] > 140) { if (a < 0) a = x; b = x; }
    if (b - a > m.w * 0.06) m.data.fill(255, y * m.w + a, y * m.w + b + 1);
  }
  return m;
}

function bounds(m) {
  const col = new Int32Array(m.w), row = new Int32Array(m.h);
  let n = 0;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x] > 140) { col[x]++; row[y]++; n++; }
  if (n < m.w * m.h * 0.01) return null;
  const first = (a) => a.findIndex((v) => v > 5), last = (a) => a.length - 1 - a.slice().reverse().findIndex((v) => v > 5);
  const k = m.size / m.w;
  return { x0: m.x + first(col) * k, x1: m.x + last(col) * k, y0: m.y + first(row) * k, y1: m.y + last(row) * k };
}
