// Finds the face points and the hair in one photo.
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

export async function analyse(photo, isBack) {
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
  const lm = largestFace(face, photo);
  if (!lm) return { error: 'face' };
  const xs = lm.map((p) => p.x * w), ys = lm.map((p) => p.y * h);
  const top = Math.min(...ys), tall = Math.max(...ys) - top, size = tall * 2.7;
  const box = { x: (Math.min(...xs) + Math.max(...xs)) / 2 - size / 2, y: top + tall * 0.35 - size / 2, size };
  return { image, lm: lm.map((p) => [p.x * w, -p.y * h, -p.z * w]), yaw: yawOf(lm.map((p) => ({ x: p.x * w, z: p.z * w }))), mask: hairMask(hair, photo, box), faceWidth: Math.max(...xs) - Math.min(...xs) };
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
