// Reads the size of a body, and what it wears, from photos of the whole person. Everything happens on this device.
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { LEVELS, around } from './figure.js';
import { readClothes, topOnly } from './wear.js';

let ready;
async function fetchModel(tell) { // counted, so that the first time shows how far the download is
  const r = await fetch('/models/pose_landmarker_lite.task'); if (!r.ok) throw new Error('model ' + r.status); const all = 5777746, parts = []; let n = 0;
  for (const s = r.body.getReader(); ;) { const { done, value } = await s.read(); if (done) break; parts.push(value); n += value.length; tell?.(Math.min(1, n / all)); }
  const out = new Uint8Array(n); let k = 0; for (const p of parts) { out.set(p, k); k += p.length; } return out;
}
const model = (tell) => ready ??= Promise.all([FilesetResolver.forVisionTasks('/wasm'), fetchModel(tell)]).then(([f, b]) => PoseLandmarker.createFromOptions(f, {
  baseOptions: { modelAssetBuffer: b, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 3, outputSegmentationMasks: true, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4,
})).catch((e) => { ready = undefined; throw e; });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const median = (a) => a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : NaN;

/** Finds the person in one photo. view: front, side or back. */
export async function readBody(photo, view, tell = async () => {}, who) {
  const k = Math.min(1, 1100 / Math.max(photo.width, photo.height)), c = document.createElement('canvas'); c.width = Math.max(8, Math.round(photo.width * k / 8) * 8); /* the reader stops at widths that are no multiple of 4 */ c.height = Math.round(photo.height * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, c.width, c.height);
  await tell(15, 'Getting the body reader ready'); const reader = await model((t) => tell(15 + 25 * t, 'Getting the body reader ready')); await tell(45, 'Finding 33 body points and the outline'); let r; try { r = reader.detect(c); } catch (e) { ready = undefined; throw e; } let one = 0;
  const tallOf = (q) => Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y)), big1 = Math.max(0, ...r.landmarks.map(tallOf)), all = r.landmarks.map((q, i) => ({ q, i })).filter(({ q }) => tallOf(q) > big1 * 0.55).sort((a, b) => a.q[0].x - b.q[0].x); one = all[0]?.i ?? 0;
  if (all.length > 1) { // several people: whose body is it?
    const W = c.width, H = c.height, i = who ? await who(c, all.map(({ q }) => { const x = q.slice(0, 11).reduce((s, p) => s + p.x * W, 0) / 11, y = q.slice(0, 11).reduce((s, p) => s + p.y * H, 0) / 11, size = Math.max(40, tallOf(q) * H * 0.24); return { box: { x: x - size / 2, y: y - size / 2, size } }; })) : 0; if (i === null || i === undefined) { r.close?.(); return { error: 'Choose a person to go on.' }; } one = all[i].i; }
  const lm = r.landmarks[one];
  if (!lm || !r.segmentationMasks?.[one]) { r.close?.(); return { error: 'No person found. Use a clear photo of the whole body.' }; }
  await tell(70, 'Checking how the person stands');
  const m = r.segmentationMasks[one], mask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) }; r.close?.();
  const w = c.width, h = c.height, p = lm.map((q) => [q.x * w, q.y * h, q.visibility ?? 1]);
  const low = Math.max(p[27][1], p[28][1], p[29][1], p[30][1]), high = Math.min(p[2][1], p[5][1]);
  if (low > h * 0.995 || high < h * 0.01) return { error: 'The whole body has to be in the picture, from the hair to the shoes. Step back a little.' };
  if (low - high < h * 0.35) return { error: 'The person is too small in this photo. Go closer or crop the photo.' };
  const trunk = Math.hypot((p[11][0] + p[12][0] - p[23][0] - p[24][0]) / 2, (p[11][1] + p[12][1] - p[23][1] - p[24][1]) / 2), across = Math.abs(p[11][0] - p[12][0]) / trunk;
  if (view === 'side' && across > 0.5) return { error: 'For this photo, turn fully to the side.' };
  if (view !== 'side' && across < (view === 'back' ? 0.34 : 0.42)) return { error: view === 'front' ? 'For this photo, face the camera.' : 'For this photo, turn your back straight to the camera.' };
  if (Math.abs(p[11][0] + p[12][0] - p[23][0] - p[24][0]) / 2 > trunk * 0.35) return { error: 'Stand up straight for this photo.' };
  const t = document.createElement('canvas'), mid = (p[23][0] + p[24][0]) / 2, tall = (low - high) * 1.22; t.width = 180; t.height = 240; const q = t.getContext('2d'); q.fillStyle = '#d5dcd3'; q.fillRect(0, 0, 180, 240); q.drawImage(c, mid - tall * 0.375, high - tall * 0.12, tall * 0.75, tall, 0, 0, 180, 240);
  // A sharper copy for the cloth itself.
  const s = Math.min(1, 2200 / Math.max(photo.width, photo.height)), b = document.createElement('canvas'); b.width = Math.round(photo.width * s); b.height = Math.round(photo.height * s); const bg = b.getContext('2d', { willReadFrequently: true }); bg.drawImage(photo, 0, 0, b.width, b.height);
  const big = { w: b.width, h: b.height, px: bg.getImageData(0, 0, b.width, b.height).data };
  return { view, big, p, w, h, mask, px: g.getImageData(0, 0, w, h).data, thumb: t.toDataURL('image/jpeg', 0.85) };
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
export function measureBody(photos, height, own, sex) {
  const scale = (f) => { const eye = (f.p[2][1] + f.p[5][1]) / 2; let low = 0; const m = f.mask; for (let y = m.h - 1; y > 0 && !low; y--) { let n = 0; for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x] > 0.5) n++; if (n > 3) low = y / m.h * f.h; } return { px: (low - eye) / (height * FIT.eye), low }; };
  const lines = (f) => { const s = (f.p[11][1] + f.p[12][1]) / 2, h = (f.p[23][1] + f.p[24][1]) / 2, span = h - s; return { s: s + FIT.shoulder * span, h: h + FIT.hip * span, sx: (f.p[11][0] + f.p[12][0]) / 2, hx: (f.p[23][0] + f.p[24][0]) / 2 }; };
  const flat = [photos.front, photos.back].filter(Boolean);
  const across = flat.map((f) => {
    const { px } = scale(f), l = lines(f), left = f.p[11][0] < f.p[12][0] ? [11, 13, 15] : [12, 14, 16], right = left.map((i) => i === 11 || i === 13 || i === 15 ? i + 1 : i - 1);
    const armX = (ids, y, k) => { const [a, b, c] = ids.map((i) => f.p[i]); if (y < b[1]) return mix(a[0], b[0], clamp((y - a[1]) / (b[1] - a[1] || 1), 0, 1)); if (y < c[1]) return mix(b[0], c[0], clamp((y - b[1]) / (c[1] - b[1] || 1), 0, 1)); const tip = f.p[ids[2] + 4], thumb = f.p[ids[2] + 6]; return y < tip[1] + 5 * px ? (k ? Math.min(c[0], tip[0], thumb[0]) : Math.max(c[0], tip[0], thumb[0])) : null; };
    return LEVELS.map((t) => { const y = mix(l.s, l.h, t), x = mix(l.sx, l.hx, clamp(t, 0, 1)), lim = [left, right].map((ids, k) => { const a = armX(ids, y, k); return a === null ? 1e4 : Math.max(8 * px, (k ? a - x : x - a) - 2.8 * px); }); if (t < 0.95) { const s = width(f, y, x, lim); const e = row(f, y, x, lim); return (e[0] > lim[0] - 2 || e[1] > lim[1] - 2 ? -1 : 1) * s / px; } // minus: the arms touch the body here
      // At the hips each side is measured from its own leg outwards, as there may be a gap in the middle.
      const [a, b] = [f.p[23][0], f.p[24][0]].sort((p, q) => p - q), one = (from, k) => { const v = []; for (let d = -4; d <= 4; d++) v.push(row(f, y + d, from, [k ? 0 : Math.max(2, lim[0] - (x - from)), k ? Math.max(2, lim[1] - (from - x)) : 0])[k]); return median(v); };
      return (b - a + one(a, 0) + one(b, 1)) / px;
    });
  });
  const free = LEVELS.map((_, i) => across.some((a) => a[i] > 0)), w = LEVELS.map((_, i) => { const l = across.filter((a) => a[i] > 0 || !free[i]); return l.reduce((s, a) => s + Math.abs(a[i]), 0) / l.length; });
  // Where arms hide the outline, the body is taken to go on as it does at the chest; hips are never much narrower than the waist asks for.
  const like = w[1] / own.levels[1].w, hips = Math.max(0.94, (w[5] / own.levels[5].w + w[6] / own.levels[6].w) / 2); for (const i of [2, 3, 4]) if (!free[i]) w[i] = own.levels[i].w * mix(like, hips, (i - 1) / 4);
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

  // ---- Clothes
  const seen = readClothes(photos, (q) => ({ ...scale(q), l: lines(q) }), own, sex, (t) => { let k = 0; while (k < LEVELS.length - 2 && LEVELS[k + 1] < t) k++; const u = clamp((t - LEVELS[k]) / (LEVELS[k + 1] - LEVELS[k]), 0, 1), across = Math.abs(f.p[11][0] - f.p[12][0]) / px, x = mix(levels[k].w, levels[k + 1].w, u); return mix(across, x, clamp((t - 0.12) / 0.2, 0, 1)); }), { clothes, arm, leg } = seen;
  // Bare legs are thinner than the ready-made ones in trousers; and a calf goes with its thigh.
  const tr = size.thigh / own.thigh, cr = size.calf / own.calf * (leg > 0.28 ? 1.3 : 1.08); size.calf = own.calf * clamp(cr * 0.5 + (1 + (tr - 1) * 0.6) * 0.5, 0.8, 1.6);
  if (/skirt|maxi|saree|dhoti/.test(clothes.bottom)) { delete size.thigh; delete size.calf; }
  if (clothes.top === 'tee') size.sleeve = 5.3 * arm;
  // How well it could be read: are all joints seen, do the arms hang free, is there a photo from the side?
  const joints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28], clear = flat.reduce((s, q) => s + joints.reduce((t, i) => t + clamp(q.p[i][2], 0, 1), 0) / joints.length, 0) / flat.length, open = free.slice(1, 6).filter(Boolean).length / 5;
  const quality = { all: Math.round(100 * clamp(clear * (0.62 + 0.14 * open + (photos.side ? 0.18 : 0) + (photos.back ? 0.06 : 0)), 0, 0.99)), clothes: Math.round(100 * Math.min(0.95, seen.sure)), armsTouch: open < 0.6, patterned: seen.patterned };
  return { size, clothes, quality, reading: seen.raw, sheets: seen.sheets, plain: seen.plain, raw: { w, d, px, legs, shoulders, arm, leg, lines: l } };
}

/** Only the top, from a photo that shows a person down to the chest or belly. at: where the face is in the photo (0 to 1). */
export async function readTop(photo, at, others = []) {
  if (others.length) { // several people: only the strip that belongs to this face
    const W = photo.width, a = Math.max(0, ...others.filter((o) => o[0] < at[0]).map((o) => (o[0] + at[0]) / 2)) * W, b = Math.min(1, ...others.filter((o) => o[0] > at[0]).map((o) => (o[0] + at[0]) / 2)) * W, c = document.createElement('canvas'); c.width = Math.round(b - a); c.height = photo.height; c.getContext('2d', { willReadFrequently: true }).drawImage(photo, -a, 0); at = [(at[0] * W - a) / (b - a), at[1]]; photo = c;
  }
  const k = Math.min(1, 1100 / Math.max(photo.width, photo.height)), c = document.createElement('canvas'); c.width = Math.max(8, Math.round(photo.width * k / 8) * 8); c.height = Math.round(photo.height * k); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, c.width, c.height);
  const reader = await model(); let r; try { r = reader.detect(c); } catch (e) { ready = undefined; throw e; }
  let one = -1, best = 0.2; r.landmarks.forEach((q, i) => { const d = Math.hypot(q[0].x - at[0], q[0].y - at[1]); if (d < best) { best = d; one = i; } }); if (one < 0 || !r.segmentationMasks?.[one]) { r.close?.(); return null; }
  const w = c.width, h = c.height, m = r.segmentationMasks[one], mask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) }, p = r.landmarks[one].map((q) => [q.x * w, q.y * h, q.visibility ?? 1]), near = r.landmarks.filter((_, i) => i !== one).map((q) => q.map((t) => [t.x * w, t.y * h])); r.close?.();
  const sh = Math.abs(p[11][0] - p[12][0]), sy = (p[11][1] + p[12][1]) / 2, sx = (p[11][0] + p[12][0]) / 2; if (sh < w * 0.12 || sy > h * 0.93 || p[11][0] < p[12][0]) return null;
  for (const q of near) { const ox = (q[11][0] + q[12][0]) / 2, own = Math.abs(q[11][0] - q[12][0]) || 1; for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) { const u = x / mask.w * w; if (Math.abs(u - ox) / own < Math.abs(u - sx) / sh) mask.data[y * mask.w + x] = 0; } } // the neighbour
  const s = Math.min(1, 2200 / Math.max(photo.width, photo.height)), b = document.createElement('canvas'); b.width = Math.round(photo.width * s); b.height = Math.round(photo.height * s); const bg = b.getContext('2d', { willReadFrequently: true }); bg.drawImage(photo, 0, 0, b.width, b.height);
  const f = { p, w, h, mask, px: g.getImageData(0, 0, w, h).data, big: { w: b.width, h: b.height, px: bg.getImageData(0, 0, b.width, b.height).data } }, px = sh / 36, hip = p[23][1] < h && p[24][1] < h ? (p[23][1] + p[24][1]) / 2 : sy + sh * 1.38;
  return topOnly(f, { px, l: { s: sy, h: Math.max(hip, sy + sh), sx, hx: sx }, sh });
}
