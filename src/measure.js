// Reads the size of a body, and what it wears, from photos of the whole person. Everything happens on this device.
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { LEVELS, around } from './figure.js';

let ready;
const model = () => ready ??= FilesetResolver.forVisionTasks('/wasm').then((f) => PoseLandmarker.createFromOptions(f, {
  baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: true, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4,
})).catch((e) => { ready = undefined; throw e; });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const median = (a) => a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : NaN;

/** Finds the person in one photo. view: front, side or back. */
export async function readBody(photo, view) {
  const k = Math.min(1, 1100 / Math.max(photo.width, photo.height)), c = document.createElement('canvas'); c.width = Math.round(photo.width * k); c.height = Math.round(photo.height * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, c.width, c.height);
  const r = (await model()).detect(c), lm = r.landmarks[0];
  if (!lm || !r.segmentationMasks?.[0]) { r.close?.(); return { error: 'No person found. Use a clear photo of the whole body.' }; }
  const m = r.segmentationMasks[0], mask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) }; r.close?.();
  const w = c.width, h = c.height, p = lm.map((q) => [q.x * w, q.y * h, q.visibility ?? 1]);
  const low = Math.max(p[27][1], p[28][1], p[29][1], p[30][1]), high = Math.min(p[2][1], p[5][1]);
  if (low > h * 0.995 || high < h * 0.01) return { error: 'The whole body has to be in the picture, from the hair to the shoes. Step back a little.' };
  if (low - high < h * 0.35) return { error: 'The person is too small in this photo. Go closer or crop the photo.' };
  const trunk = Math.hypot((p[11][0] + p[12][0] - p[23][0] - p[24][0]) / 2, (p[11][1] + p[12][1] - p[23][1] - p[24][1]) / 2), across = Math.abs(p[11][0] - p[12][0]) / trunk;
  if (view === 'side' && across > 0.5) return { error: 'For this photo, turn fully to the side.' };
  if (view !== 'side' && across < 0.42) return { error: view === 'front' ? 'For this photo, face the camera.' : 'For this photo, turn your back straight to the camera.' };
  if (Math.abs(p[11][0] + p[12][0] - p[23][0] - p[24][0]) / 2 > trunk * 0.35) return { error: 'Stand up straight for this photo.' };
  const t = document.createElement('canvas'), mid = (p[23][0] + p[24][0]) / 2, tall = (low - high) * 1.22; t.width = 180; t.height = 240; const q = t.getContext('2d'); q.fillStyle = '#d5dcd3'; q.fillRect(0, 0, 180, 240); q.drawImage(c, mid - tall * 0.375, high - tall * 0.12, tall * 0.75, tall, 0, 0, 180, 240);
  return { view, p, w, h, mask, px: g.getImageData(0, 0, w, h).data, thumb: t.toDataURL('image/jpeg', 0.85) };
}

// The person's outline in one row: from the middle outwards on both sides.
function row(f, y, x, max) {
  const { mask: m } = f, on = (u, v) => m.data[clamp(Math.round(v / f.h * m.h), 0, m.h - 1) * m.w + clamp(Math.round(u / f.w * m.w), 0, m.w - 1)] > 0.5, side = (s, lim) => { let e = 0, gap = 0; for (let d = 0; d < lim; d += 0.5) { const u = x + s * d; if (u < 0 || u >= f.w) break; if (on(u, y)) { e = d; gap = 0; } else if ((gap += 0.5) > 2) break; } return e; };
  return [side(-1, max[0]), side(1, max[1])];
}
const width = (f, y, x, max = [1e4, 1e4], spread = 4) => { const a = []; for (let d = -spread; d <= spread; d++) { const [l, r] = row(f, y + d, x, max); a.push(l + r); } return median(a); };
const mix = (a, b, t) => a + (b - a) * t;
const colour = (f, spots, r = 3) => { const c = [[], [], []]; for (const [x, y] of spots) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const u = Math.round(x + i), v = Math.round(y + j); if (u < 0 || v < 0 || u >= f.w || v >= f.h) continue; const k = (v * f.w + u) * 4; for (let n = 0; n < 3; n++) c[n].push(f.px[k + n]); } return c.map(median); };
const hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

// Where the joints found in a photo lie compared with the joints of the figure (checked on pictures of the figure itself).
export const FIT = { shoulder: 0, hip: 0, wide: 1, eye: 0.9355, leg: 0.975 };

/** photos: { front, side, back } from readBody. own: the sizes of the ready-made body at this height. */
export function measureBody(photos, height, own, faceSkin) {
  const scale = (f) => { const eye = (f.p[2][1] + f.p[5][1]) / 2; let low = 0; const m = f.mask; for (let y = m.h - 1; y > 0 && !low; y--) { let n = 0; for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x] > 0.5) n++; if (n > 3) low = y / m.h * f.h; } return { px: (low - eye) / (height * FIT.eye), low }; };
  const lines = (f) => { const s = (f.p[11][1] + f.p[12][1]) / 2, h = (f.p[23][1] + f.p[24][1]) / 2, span = h - s; return { s: s + FIT.shoulder * span, h: h + FIT.hip * span, sx: (f.p[11][0] + f.p[12][0]) / 2, hx: (f.p[23][0] + f.p[24][0]) / 2 }; };
  const flat = [photos.front, photos.back].filter(Boolean);
  const across = flat.map((f) => {
    const { px } = scale(f), l = lines(f), left = f.p[11][0] < f.p[12][0] ? [11, 13, 15] : [12, 14, 16], right = left.map((i) => i === 11 || i === 13 || i === 15 ? i + 1 : i - 1);
    const armX = (ids, y, k) => { const [a, b, c] = ids.map((i) => f.p[i]); if (y < b[1]) return mix(a[0], b[0], clamp((y - a[1]) / (b[1] - a[1] || 1), 0, 1)); if (y < c[1]) return mix(b[0], c[0], clamp((y - b[1]) / (c[1] - b[1] || 1), 0, 1)); const tip = f.p[ids[2] + 4], thumb = f.p[ids[2] + 6]; return y < tip[1] + 5 * px ? (k ? Math.min(c[0], tip[0], thumb[0]) : Math.max(c[0], tip[0], thumb[0])) : null; };
    return LEVELS.map((t) => { const y = mix(l.s, l.h, t), x = mix(l.sx, l.hx, clamp(t, 0, 1)), lim = [left, right].map((ids, k) => { const a = armX(ids, y, k); return a === null ? 1e4 : Math.max(8 * px, (k ? a - x : x - a) - 2.8 * px); }); if (t < 0.95) { const s = width(f, y, x, lim); return (s > lim[0] + lim[1] - 3 ? -1 : 1) * s / px; } // minus: the arms touch the body here
      // At the hips each side is measured from its own leg outwards, as there may be a gap in the middle.
      const [a, b] = [f.p[23][0], f.p[24][0]].sort((p, q) => p - q), one = (from, k) => { const v = []; for (let d = -4; d <= 4; d++) v.push(row(f, y + d, from, [k ? 0 : Math.max(2, lim[0] - (x - from)), k ? Math.max(2, lim[1] - (from - x)) : 0])[k]); return median(v); };
      return (b - a + one(a, 0) + one(b, 1)) / px;
    });
  });
  const free = LEVELS.map((_, i) => across.some((a) => a[i] > 0)), w = LEVELS.map((_, i) => { const l = across.filter((a) => a[i] > 0 || !free[i]); return l.reduce((s, a) => s + Math.abs(a[i]), 0) / l.length; });
  // Where arms hide the outline, the body is taken to go on as it does at the chest; hips are never much narrower than the waist asks for.
  const like = w[1] / own.levels[1].w; for (const i of [2, 3, 4]) if (!free[i]) w[i] = Math.min(w[i], own.levels[i].w * like * 1.05);
  for (const i of [5, 6]) w[i] = Math.max(w[i], own.levels[i].w * 0.94 * (like + w[3] / own.levels[3].w) / 2); w[0] = own.levels[0].w * w[1] / own.levels[1].w;
  let d = LEVELS.map((_, i) => own.levels[i].d * (w[i] / own.levels[i].w) ** 0.8);
  if (photos.side) { const f = photos.side, { px } = scale(f), l = lines(f); d = LEVELS.map((t) => { const y = mix(l.s, l.h, t); return width(f, y, mix(l.sx, l.hx, clamp(t, 0, 1))) / px; }); d[0] = own.levels[0].d * d[1] / own.levels[1].d; }
  for (const [a, k] of [[w, 'w'], [d, 'd']]) { const o = a.map((v, i) => v / own.levels[i][k]); for (let i = 1; i < a.length; i++) a[i] = (o[i - 1] * 0.2 + o[i] * 0.6 + (o[i + 1] ?? o[i]) * 0.2) * own.levels[i][k]; }
  const levels = LEVELS.map((_, i) => ({ w: clamp(w[i], own.levels[i].w * 0.62, own.levels[i].w * 2.1), d: clamp(d[i], own.levels[i].d * 0.62, own.levels[i].d * 2.2) }));
  const f = photos.front, { px, low } = scale(f), l = lines(f), avg = (fn) => flat.reduce((s, q) => s + fn(q), 0) / flat.length;
  const shoulders = clamp(avg((q) => Math.abs(q.p[11][0] - q.p[12][0]) / scale(q).px) * FIT.wide * 0.5 + own.shoulders * (0.5 + 0.2 * (w[1] / own.levels[1].w - 1)), own.shoulders * 0.8, own.shoulders * 1.3);
  const legs = clamp((low - l.h) / px / own.hip / FIT.leg, 0.86, 1.14);
  const limb = (a, b, t) => { const e = [[a[0], b[0]], [a[1], b[1]]].map(([i, j]) => { const x = mix(f.p[i][0], f.p[j][0], t), y = mix(f.p[i][1], f.p[j][1], t), other = Math.abs(f.p[a[0]][0] - f.p[a[1]][0]) / 2 + 2; return width(f, y, x, [other * 1.6, other * 1.6]) / px; }); return Math.min(...e); };
  const size = { height, levels, shoulders, leg: own.leg * legs, thigh: clamp(limb([23, 24], [25, 26], 0.5), own.thigh * 0.65, own.thigh * 1.7), calf: clamp(limb([25, 26], [27, 28], 0.35), own.calf * 0.65, own.calf * 1.7), seen: { chest: around(levels[1].w, levels[1].d), waist: around(levels[3].w, levels[3].d), hips: around(levels[6].w, levels[6].d) } };

  // ---- Clothes: colours, and where bare skin begins.
  const at = (i, j, t) => [mix(f.p[i][0], f.p[j][0], t), mix(f.p[i][1], f.p[j][1], t)], skin = colour(f, [at(0, 9, 0.5), at(0, 10, 0.5), at(2, 9, 0.6), at(5, 10, 0.6)], 1), sum = (c) => c[0] + c[1] + c[2] + 1;
  const skinny = (c) => { const a = sum(c), b = sum(skin); return a > b * 0.42 && a < b * 1.7 && Math.abs(c[0] / a - skin[0] / b) < 0.045 && Math.abs(c[2] / a - skin[2] / b) < 0.045; };
  const trunk = [0.25, 0.4, 0.55].flatMap((t) => [-0.22, 0, 0.22].map((u) => [mix(l.sx, l.hx, t) + u * w[2] * px, mix(l.s, l.h, t)])), shirt = colour(f, trunk);
  const bareUp = (a, b, c) => { const n = [0, 0]; [0, 1].forEach((s) => { for (let i = 1; i <= 16; i++) { const t = i / 16, q = t < 0.5 ? at(c + s, b + s, t * 2) : at(b + s, a + s, t * 2 - 1); if (skinny(colour(f, [q], 2))) n[s] = t; else if (t - n[s] > 0.13) break; } }); return (n[0] + n[1]) / 2; };
  const arm = skinny(shirt) ? 0 : bareUp(11, 13, 15), thighs = [at(23, 25, 0.3), at(24, 26, 0.3), at(23, 25, 0.45), at(24, 26, 0.45)], lower = colour(f, thighs), leg = skinny(lower) ? 0 : bareUp(23, 25, 27);
  const gapAt = (t) => { const y = mix((f.p[25][1] + f.p[26][1]) / 2, l.h, t), x = (at(23, 25, 1 - t)[0] + at(24, 26, 1 - t)[0]) / 2, m = f.mask; return m.data[clamp(Math.round(y / f.h * m.h), 0, m.h - 1) * m.w + clamp(Math.round(x / f.w * m.w), 0, m.w - 1)] < 0.5; };
  const shut = !gapAt(0.35) && !gapAt(0.5), shoes = colour(f, [at(29, 31, 0.6), at(30, 32, 0.6), at(29, 31, 0.8), at(30, 32, 0.8)], 1);
  const clothes = { shirt: hex(shirt), trousers: hex(lower), shoes: hex(shoes), top: arm < 0.16 ? 'long' : arm > 0.86 ? 'tank' : 'tee', bottom: shut && leg > 0.2 && leg < 0.7 ? 'skirt' : leg > 0.28 ? 'shorts' : 'trousers' };
  // Bare legs are thinner than the ready-made ones in trousers; and a calf goes with its thigh.
  const tr = size.thigh / own.thigh, cr = size.calf / own.calf * (leg > 0.2 ? 1.3 : 1.08); size.calf = own.calf * clamp(cr * 0.5 + (1 + (tr - 1) * 0.6) * 0.5, 0.8, 1.6);
  if (clothes.bottom === 'skirt') { delete size.thigh; delete size.calf; }
  if (clothes.top === 'tee') size.sleeve = 5.3 * arm;
  return { size, clothes, raw: { w, d, px, legs, shoulders, arm, leg, lines: l } };
}
