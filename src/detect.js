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
export const POINTS = 468 + PAIRS.length / 2;
export const spread = (get) => { // all points of one face, from a function that gives the 468
  const p = Array.from({ length: 468 }, (_, i) => get(i));
  for (let i = 0; i < PAIRS.length; i += 2) { const a = p[PAIRS[i]], b = p[PAIRS[i + 1]]; p.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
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
