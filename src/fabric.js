import * as THREE from 'three';
// The real cloth from the photos: patterns, logos, zips. Each part of the clothes is laid out flat on one sheet
// (top, two sleeves, two trouser legs or one skirt), so that it stays in place on the figure in every pose.
import { far } from './colour.js';
export const SHEET = 1536;
// Tiles on the sheet as [x, y, width, height]. s = 0: the person's right, 1: left.
const TILES = { top: [0, 0, 768, 768], arm0: [768, 0, 256, 768], arm1: [1024, 0, 256, 768], leg0: [0, 768, 384, 768], leg1: [384, 768, 384, 768], tube: [768, 768, 768, 768] };
const RANGE = { top: [-1.3, 1.3, -0.35, 1.05], arm: [-1, 1, -0.1, 1.1], leg: [-1, 1, -0.05, 1.05], tube: [-1, 1, -0.05, 1.05] };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;

/** Lays the cloth of one photo out flat. o comes from readClothes: joints, edges, colours. */
export function sheet(f, o) {
  const { px, l, rows, tube, end, bare, lower, top, half, hem } = o, big = f.big || f, k = big.w / f.w, c = Object.assign(document.createElement('canvas'), { width: SHEET, height: SHEET }), g = c.getContext('2d', { willReadFrequently: true });
  const on = (x, y, sure = 0.6) => x >= 0 && y >= 0 && x < f.w && y < f.h && f.mask.data[clamp(Math.round(y / f.h * f.mask.h), 0, f.mask.h - 1) * f.mask.w + clamp(Math.round(x / f.w * f.mask.w), 0, f.mask.w - 1)] > sure;
  const e1 = 1.1 * px, safe = (x, y) => on(x, y) && on(x - e1, y) && on(x + e1, y) && on(x, y - e1) && on(x, y + e1); // not right at the outline, where the background shines in
  let pick; const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  // Near the outline: is this the colour of what lies just outside, and not of the cloth?
  const outside = (x, y, col, cloth) => { if (far(col, cloth) < 16) return false; for (const [a, b] of ring) for (const d of [2.6, 4.5]) { const u = x + a * d * px, v = y + b * d * px; if (u < 0 || v < 0 || u >= f.w || v >= f.h || on(u, v, 0.25)) continue; if (far(col, pick(u, v)) < 13) return true; } return false; };
  pick = (x, y) => { const u = clamp(x * k, 0, big.w - 1.001), v = clamp(y * k, 0, big.h - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, q = (j * big.w + i) * 4, w = big.w * 4, d = big.px; return [0, 1, 2].map((n) => (d[q + n] * (1 - a) + d[q + 4 + n] * a) * (1 - b) + (d[q + w + n] * (1 - a) + d[q + w + 4 + n] * a) * b); };
  const right = f.p[11][0] > f.p[12][0] ? -1 : 1; // where the person's right side is in this photo
  const tile = (name, range, at, cloth) => {
    const [X, Y, W, H] = TILES[name], im = g.createImageData(W, H), good = new Uint8Array(W * H); let n = 0;
    for (let j = 0; j < H; j++) { const line = at(mix(range[2], range[3], (j + 0.5) / H)); if (!line) continue; for (let i = 0; i < W; i++) { const q = line(mix(range[0], range[1], (i + 0.5) / W)); if (!q || !safe(q[0], q[1])) continue; const col = pick(q[0], q[1]); if (o.mirror ? o.mirror(q[0], q[1], col) : cloth && bare(col, cloth, name === 'top' && q[1] < l.s + 6 * px ? 30 : 17)) continue; if (outside(q[0], q[1], col, cloth)) continue; const z = j * W + i; im.data.set(col, z * 4); good[z] = 1; n++; } }
    if (n < W * H * 0.04) return false;
    if (o.mirror && o.quiet) { // mostly one colour: what cannot be seen is plain cloth, not a made-up pattern
      const thin = good.slice(), R = 7; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!good[j * W + i]) for (const [a, b] of [[R, 0], [-R, 0], [0, R], [0, -R], [5, 5], [-5, 5], [5, -5], [-5, -5]]) { const x = i + a, y = j + b; if (x >= 0 && x < W && y >= 0 && y < H) thin[y * W + x] = 0; } good.set(thin);
      for (let j = 0; j < H; j += 6) for (let i = 0; i < W; i += 6) { let near = false; for (let b = -36; b <= 36 && !near; b += 12) for (let a = -36; a <= 36; a += 12) { const x = i + a, y = j + b; if (x >= 0 && x < W && y >= 0 && y < H && good[y * W + x] === 1) { near = true; break; } } if (!near) { good[j * W + i] = 1; im.data.set(o.top, (j * W + i) * 4); good[j * W + i] = 2; } }
      for (let z = 0; z < W * H; z++) if (good[z]) good[z] = 1;
    } else if (o.mirror && o.over && repeat(im.data, good, W, H)) { // checks and other patterns that go on everywhere
    } else if (o.mirror) { // hair in front and what lies below the photo: the pattern goes on, mirrored to the side and repeated downwards
      const thin = good.slice(), R = 6; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!good[j * W + i]) for (const [a, b] of [[R, 0], [-R, 0], [0, R], [0, -R], [4, 4], [-4, 4], [4, -4], [-4, -4]]) { const x = i + a, y = j + b; if (x >= 0 && x < W && y >= 0 && y < H) thin[y * W + x] = 0; } good.set(thin);
      const take = (z, q) => { if (good[z] || good[q] !== 1) return; for (let k = 0; k < 3; k++) im.data[z * 4 + k] = im.data[q * 4 + k]; good[z] = 2; };
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) take(j * W + i, j * W + W - 1 - i); for (let z = 0; z < W * H; z++) if (good[z]) good[z] = 1;
      for (const s of [0.22, 0.3, 0.38, 0.46]) { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = i + Math.round(i < W / 2 ? s * W : -s * W); if (x >= 0 && x < W) take(j * W + i, j * W + x); } for (let z = 0; z < W * H; z++) if (good[z]) good[z] = 1; }
      let low = H - 1; const full = (j) => { let c = 0; for (let i = W * 0.2 | 0; i < W * 0.8; i++) c += good[j * W + i]; return c > W * 0.6 * 0.8; }; while (low > H * 0.4 && !full(low)) low--; low -= 4;
      let high = Math.round(H * 0.34); while (high < low && !full(high)) high++; const span = Math.max(8, low - high);
      for (let j = low + 1; j < H; j++) for (let i = 0; i < W; i++) { const s = high + (j - low - 1) % span; good[j * W + i] = 0; take(j * W + i, s * W + i); } for (let z = 0; z < W * H; z++) if (good[z]) good[z] = 1;
    }
    fill(im.data, good, W, H); calm(im.data, W, H); for (let z = 0; z < W * H; z++) im.data[z * 4 + 3] = 255; g.putImageData(im, X, Y); return true;
  };
  const done = {};
  done.top = tile('top', RANGE.top, (t) => { const y = t > 0 ? mix(l.s, hem - 0.8 * px, t) : l.s + t * half * 2, v = (y - l.s) / (l.h - l.s), x = mix(l.sx, l.hx, clamp(v, 0, 1.3)), w = o.wide(v) * px / 2; return (u) => [x - u * w * right, y]; }, top);
  if (!o.mirror) for (const s of [0, 1]) {
    const a = f.p[12 - s], b = f.p[14 - s], e = f.p[16 - s], out = (s ? -1 : 1) * right; // the way out from the body
    const axis = (t) => (t < 0.5 ? [mix(a[0], b[0], t * 2), mix(a[1], b[1], t * 2), b[0] - a[0], b[1] - a[1]] : [mix(b[0], e[0], t * 2 - 1), mix(b[1], e[1], t * 2 - 1), e[0] - b[0], e[1] - b[1]]);
    const reach = []; for (let i = 0; i <= 20; i++) { const [x, y, dx, dy] = axis(i / 20), n = Math.hypot(dx, dy) || 1, q = [Math.abs(dy) / n * out, (dx * out > 0 ? -1 : 1) * Math.abs(dx) / n * -1]; const dir = [dy / n, -dx / n], sg = dir[0] * out >= 0 ? 1 : -1; let d = 0; while (d < 13 * px && on(x + dir[0] * sg * d, y + dir[1] * sg * d, 0.5)) d++; reach.push({ d: clamp(d, 3 * px, 11 * px), dir: [dir[0] * sg, dir[1] * sg], q }); }
    for (let r = 0; r < 3; r++) for (let i = 1; i < 20; i++) reach[i].d = (reach[i - 1].d + reach[i].d * 2 + reach[i + 1].d) / 4;
    done['arm' + s] = tile('arm' + s, RANGE.arm, (t) => { const q = clamp(t, 0, 1), [x, y, dx, dy] = axis(q), n = Math.hypot(dx, dy) || 1, i = Math.min(19, q * 20 | 0), r = reach[i], d = mix(r.d, reach[i + 1].d, q * 20 - i) * 0.95, more = (t - q) * 2; return (u) => [x + dx * more + r.dir[0] * d * u, y + dy * more + r.dir[1] * d * u]; }, top);
  }
  // A sleeve that cannot be seen is made of the cloth at the side of the top.
  for (const s of [0, 1]) if (!done['arm' + s] && done.top) { const T = TILES['arm' + s], from = done['arm' + (1 - s)] && TILES['arm' + (1 - s)]; if (from) g.drawImage(c, from[0], from[1], from[2], from[3], ...T); else g.drawImage(c, s ? 400 : 172, 200, 196, 560, ...T); }
  if (!rows) return { canvas: c, top: done.top, low: false, tube: false };
  // Lower part: rows from the hem of the top to the end of the cloth.
  const y0 = hem + 1.6 * px, ank = rows[48].y, hip = rows[0].y, y1 = end < 0.99 ? mix(hip, ank, end) - px : tube ? Math.min(o.floor - 1.5 * px, ank + 5 * px) : ank + 3 * px, knee = (f.p[25][1] + f.p[26][1]) / 2, bend = end > 0.65 && !tube;
  const yAt = (t) => (bend ? (t < 0.5 ? mix(y0, knee, t * 2) : mix(knee, y1, t * 2 - 1)) : mix(y0, y1, t)), rowAt = (y) => rows[clamp(Math.round((y - hip) / (ank - hip) * 48), 0, 48)];
  const run = (x, y, s, lim) => { let e = 0, gap = 0; for (let d = 0; d < lim; d++) { if (on(x + s * d, y, 0.5)) { e = d; gap = 0; } else if (++gap > 2) break; } return e; };
  const edges = (s) => { // both edges of the cloth, evened out from row to row
    const a = []; for (let i = 0; i <= 60; i++) { const y = yAt(i / 60), r = rowAt(y), out = (s ? -1 : 1) * right, mid = (r.L + r.R) / 2, x = tube ? mid : out > 0 ? r.R : r.L; a.push(tube ? [mid + right * run(mid, y, right, 40 * px), mid - right * run(mid, y, -right, 40 * px)] : [x - out * Math.min(Math.abs(x - mid), run(x, y, -out, 18 * px)), x + out * run(x, y, out, 18 * px)]); }
    let e = a; for (let t = 0; t < 4; t++) e = e.map((_, i) => [0, 1].map((k) => { const v = [-2, -1, 0, 1, 2].map((d) => e[clamp(i + d, 0, 60)][k]); return t ? (v[1] + v[2] + v[3]) / 3 : v.sort((p, q) => p - q)[2]; }));
    return (t) => { const i = Math.min(59, clamp(t, 0, 1) * 60 | 0), u = clamp(t, 0, 1) * 60 - i, [p, q] = [0, 1].map((k) => mix(e[i][k], e[i + 1][k], u)), y = yAt(clamp(t, 0, 1)) + (t - clamp(t, 0, 1)) * (y1 - y0); return (v) => [mix(p, q, (v * 0.95 + 1) / 2), y]; }; }; // u: tube from the person's right to the left, legs from the inside to the outside
  if (tube) done.tube = tile('tube', RANGE.tube, edges(0), lower); else for (const s of [0, 1]) done['leg' + s] = tile('leg' + s, RANGE.leg, edges(s), lower);
  return { canvas: c, top: done.top, low: tube ? done.tube : done.leg0 && done.leg1, tube };
}
/** Finds the step after which a pattern looks the same again, and goes on with it where the cloth cannot be seen. */
function repeat(d, good, W, H) {
  const thin = good.slice(), R = 7; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!good[j * W + i]) for (const [a, b] of [[R, 0], [-R, 0], [0, R], [0, -R], [5, 5], [-5, 5], [5, -5], [-5, -5]]) { const x = i + a, y = j + b; if (x >= 0 && x < W && y >= 0 && y < H) thin[y * W + x] = 0; }
  const Q = 6, w = W / Q | 0, h = H / Q | 0, c = new Float32Array(w * h * 3), on = new Uint8Array(w * h); let n = 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let m = 0; const z = j * w + i; for (let b = 1; b < Q; b += 2) for (let a = 1; a < Q; a += 2) { const q = (j * Q + b) * W + i * Q + a; if (!thin[q]) continue; m++; for (let k = 0; k < 3; k++) c[z * 3 + k] += d[q * 4 + k]; } if (m > 6) { on[z] = 1; n++; for (let k = 0; k < 3; k++) c[z * 3 + k] /= m; } }
  if (n < w * h * 0.12) return false; good.set(thin);
  const list = []; for (let y = 0; y < h * 0.45; y++) for (let x = y ? -(w * 0.45 | 0) : 8; x < w * 0.45; x++) { if (Math.hypot(x, y) < 11) continue; let s = 0, m = 0; for (let j = 0; j + y < h; j += 2) for (let i = Math.max(0, -x); i < w && i + x < w; i += 2) { const a = j * w + i, b = (j + y) * w + i + x; if (!on[a] || !on[b]) continue; m++; s += Math.abs(c[a * 3] - c[b * 3]) + Math.abs(c[a * 3 + 1] - c[b * 3 + 1]) + Math.abs(c[a * 3 + 2] - c[b * 3 + 2]); } if (m > n * 0.06) list.push([s / m + 45 * Math.abs(Math.hypot(x, y) / w - 0.32) + (y < w * 0.12 ? 8 : 0),  x * Q, y * Q]); }
  if (list.length < 9) return false; list.sort((a, b) => a[0] - b[0]); const A = list[0], B = list.find((q) => Math.abs(q[1] * A[2] - q[2] * A[1]) > 0.6 * Math.hypot(q[1], q[2]) * Math.hypot(A[1], A[2])) || list[1], steps = [[A[1], A[2]], [B[1], B[2]], [A[1] + B[1], A[2] + B[2]], [A[1] - B[1], A[2] - B[2]]].flatMap(([x, y]) => [[x, y], [-x, -y]]);
  for (let t = 0; t < 14; t++) { let more = 0; for (const [x, y] of steps) { for (let j = Math.max(0, -y); j < H && j + y < H; j++) for (let i = Math.max(0, -x); i < W && i + x < W; i++) { const z = j * W + i, q = (j + y) * W + i + x; if (good[z] || good[q] !== 1) continue; for (let k = 0; k < 3; k++) d[z * 4 + k] = d[q * 4 + k]; good[z] = 2; more++; } for (let z = 0; z < W * H; z++) if (good[z] === 2) good[z] = 1; } if (!more) break; }
  return true;
}
/** Gaps (background, hands) take the colours around them: from fine to coarse and back. */
function fill(d, good, W, H) {
  const steps = [{ w: W, h: H, c: Float32Array.from({ length: W * H * 4 }, (_, i) => ((i & 3) === 3 ? good[i >> 2] : good[i >> 2] ? d[i] : 0)) }];
  while (steps.at(-1).w > 1 || steps.at(-1).h > 1) { const p = steps.at(-1), w = Math.max(1, p.w + 1 >> 1), h = Math.max(1, p.h + 1 >> 1), c = new Float32Array(w * h * 4); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const a = (y * p.w + x) * 4, b = ((y >> 1) * w + (x >> 1)) * 4, m = p.c[a + 3]; for (let k = 0; k < 3; k++) c[b + k] += p.c[a + k] * m; c[b + 3] += m; } for (let i = 0; i < w * h; i++) if (c[i * 4 + 3]) { for (let k = 0; k < 3; k++) c[i * 4 + k] /= c[i * 4 + 3]; c[i * 4 + 3] = 1; } steps.push({ w, h, c }); }
  for (let s = steps.length - 2; s >= 0; s--) { const p = steps[s], q = steps[s + 1]; for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const a = (y * p.w + x) * 4; if (p.c[a + 3]) continue; const u = clamp(x / 2 - 0.25, 0, q.w - 1), v = clamp(y / 2 - 0.25, 0, q.h - 1), i = u | 0, j = v | 0, i2 = Math.min(q.w - 1, i + 1), j2 = Math.min(q.h - 1, j + 1); for (let k = 0; k < 3; k++) p.c[a + k] = mix(mix(q.c[(j * q.w + i) * 4 + k], q.c[(j * q.w + i2) * 4 + k], u - i), mix(q.c[(j2 * q.w + i) * 4 + k], q.c[(j2 * q.w + i2) * 4 + k], u - i), v - j); p.c[a + 3] = 1; } }
  for (let i = 0; i < W * H; i++) if (!good[i]) for (let k = 0; k < 3; k++) d[i * 4 + k] = steps[0].c[i * 4 + k];
}
/** The light of the photo is evened out a little; the figure has its own light. */
function calm(d, W, H) {
  const S = 32, w = Math.ceil(W / S) + 1, h = Math.ceil(H / S) + 1, s = new Float32Array(w * h), n = new Float32Array(w * h); let all = 0; const lum = (i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 + 6;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const q = Math.round(y / S) * w + Math.round(x / S), v = lum((y * W + x) * 4); s[q] += v; n[q]++; all += v; } all /= (H / 2) * (W / 2);
  let m = s.map((v, i) => (n[i] ? v / n[i] : all)); for (let t = 0; t < 4; t++) m = m.map((_, i) => { const x = i % w, y = (i / w) | 0; let a = 0, c = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (x + k >= 0 && x + k < w && y + j >= 0 && y + j < h) { a += m[(y + j) * w + x + k]; c++; } return a / c; });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = Math.min(w - 1.001, x / S), v = Math.min(h - 1.001, y / S), i = u | 0, j = v | 0, b = mix(mix(m[j * w + i], m[j * w + i + 1], u - i), mix(m[(j + 1) * w + i], m[(j + 1) * w + i + 1], u - i), v - j), e = clamp((all / b) ** 0.45, 0.7, 1.45), a = (y * W + x) * 4; for (let k = 0; k < 3; k++) d[a + k] = Math.min(255, d[a + k] * e); }
}

/** Where every point of the figure lies on the sheet. cloth: across and along the top; across and along the sleeve, trouser leg or skirt. turn: how much it faces forward, how much it belongs to the arm. */
export function clothUV(made) {
  const { pos: P, field: F, part: K, rest: R, tris: T, arm, joint, knee, hem: cut } = made, n = P.length / 3, cloth = new Float32Array(n * 4), turn = new Float32Array(n * 2), N = new Float32Array(n * 3), M = new Float32Array(n * 3);
  for (let k = 0; k < T.length; k += 3) for (const [S, st, O] of [[R, 4, N], [P, 3, M]]) { const [a, b, c] = [T[k], T[k + 1], T[k + 2]], e = [0, 1, 2].map((q) => S[b * st + q] - S[a * st + q]), g = [0, 1, 2].map((q) => S[c * st + q] - S[a * st + q]), v = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; for (const i of [a, b, c]) for (let q = 0; q < 3; q++) O[i * 3 + q] += v[q]; }
  for (const O of [N, M]) for (let i = 0; i < n; i++) { const l = Math.hypot(O[i * 3], O[i * 3 + 1], O[i * 3 + 2]) || 1; for (let q = 0; q < 3; q++) O[i * 3 + q] /= l; }
  let yw = 0, c = 0, low = 1e9; for (let i = 0; i < n; i++) if (K[i] > 0 && (arm[i] || 0) < 0.1) { if (Math.abs(F[i * 4]) < 0.07) { yw += P[i * 3 + 1]; c++; } else if (F[i * 4] < 0 && F[i * 4 + 3] < 8.5 && F[i * 4 + 3] > (cut || -0.33)) low = Math.min(low, P[i * 3 + 1]); } yw /= c || 1;
  const DY = 1.5, base = low - 6, B = 160, bin = (y) => clamp((y - base) / DY, 0, B - 1.001), wide = new Float32Array(B), inn = [new Float32Array(B).fill(99), new Float32Array(B).fill(99)], ext = [new Float32Array(B), new Float32Array(B)]; let sTop = -1e9, sLow = 1e9, sWide = new Float32Array(B);
  for (let i = 0; i < n; i++) { const b = Math.round(bin(P[i * 3 + 1])), x = P[i * 3], a = Math.abs(x); if (K[i] < -2.5) { if (F[i * 4 + 3] < 1.5) { sTop = Math.max(sTop, P[i * 3 + 1]); sLow = Math.min(sLow, P[i * 3 + 1]); sWide[b] = Math.max(sWide[b], a); } } else if (K[i] > 0 && (arm[i] || 0) < 0.3) { if (F[i * 4] > -0.1) wide[b] = Math.max(wide[b], a); if (F[i * 4] < 0.1) { const s = x > 0 ? 1 : 0; inn[s][b] = Math.min(inn[s][b], a); ext[s][b] = Math.max(ext[s][b], a); } } }
  const zs = Array.from({ length: 4 }, () => [new Float32Array(B).fill(99), new Float32Array(B).fill(-99)]); // front and back of the top, both legs and a skirt
  for (let i = 0; i < n; i++) { const b = Math.round(bin(P[i * 3 + 1])), z = P[i * 3 + 2], put = (q) => { q[0][b] = Math.min(q[0][b], z); q[1][b] = Math.max(q[1][b], z); }; if (K[i] < -2.5) { if (F[i * 4 + 3] < 1.5) put(zs[3]); } else if (K[i] > 0 && (arm[i] || 0) < 0.3) { if (F[i * 4] > -0.1) put(zs[0]); if (F[i * 4] < 0.1) put(zs[P[i * 3] > 0 ? 2 : 1]); } }
  const even = (g, bad) => { for (let i = 1; i < B; i++) if (g[i] === bad) g[i] = g[i - 1]; for (let i = B - 2; i >= 0; i--) if (g[i] === bad) g[i] = g[i + 1]; for (let t = 0; t < 3; t++) for (let i = 1; i < B - 1; i++) g[i] = (g[i - 1] + g[i] * 2 + g[i + 1]) / 4; }; even(wide, 0); even(sWide, 0); for (const s of [0, 1]) { even(inn[s], 99); even(ext[s], 0); }
  const read = (g, y) => { const b = bin(y), i = b | 0; return mix(g[i], g[i + 1], b - i); }, S = made.span, bend = !cut; for (const q of zs) { even(q[0], 99); even(q[1], -99); }
  // Across the front it is the plain view from the front; round the side it goes on along the surface, so that patterns are not drawn out.
  const wrap = (u, side, front) => Math.sign(u) * (Math.min(Math.abs(u), 0.92) + Math.max(0, Math.atan2(Math.abs(side), Math.abs(front)) - 0.95) * 0.8), round = (u, q, y, z) => { const a = read(q[0], y), b = read(q[1], y); return wrap(u, u, (z - (a + b) / 2) / ((b - a) / 2 || 1)); };
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], a = arm[i] || 0, s = x > 0 ? 1 : 0, o = i * 4; if (K[i] < 0 && K[i] > -2.5) continue;
    if (K[i] < -2.5) { cloth[o + 2] = round(x / read(sWide, y), zs[3], y, P[i * 3 + 2]); cloth[o + 3] = (sTop - y) / (sTop - sLow || 1); turn[i * 2] = M[i * 3 + 2]; continue; }
    const t = (joint - y) / (joint - yw), w = mix(S, read(wide, y), clamp((t - 0.12) / 0.2, 0, 1)); cloth[o] = round(x / w, zs[0], y, P[i * 3 + 2]); cloth[o + 1] = t > 0 ? t : (joint - y) / (S * 2) * 1;
    turn[i * 2] = N[i * 3 + 2]; turn[i * 2 + 1] = a;
    if (a > 0.02) { const q = F[o + 1]; const u = (N[i * 3] * (s ? 1 : -1) + N[i * 3 + 1]) * 0.707; cloth[o + 2] = wrap(u, u, N[i * 3 + 2]); cloth[o + 3] = q < -2.6 ? (q + 5.6) / 6 : 0.5 + (q + 2.6) / 5; } // along the arm: shoulder -5.6, elbow -2.6, wrist 0 (decimetres)
    else { const p = read(inn[s], y), e = read(ext[s], y); cloth[o + 2] = round((Math.abs(x) - (p + e) / 2) / ((e - p) / 2 || 1), zs[1 + s], y, P[i * 3 + 2]); cloth[o + 3] = bend ? (y > knee ? (yw - y) / (yw - knee) / 2 : 0.5 + (knee - y) / (knee - low) / 2) : (yw - y) / (yw - low); }
  }
  return { cloth, turn };
}
const spot = (name, range) => { const [x, y, w, h] = TILES[name]; return `vec4(${[x / SHEET, y / SHEET, w / SHEET, h / SHEET].map((v) => v.toFixed(6)).join(',')}), vec4(${range.map((v) => v.toFixed(3)).join(',')})`; };
/** For the material of the body: the colour of the cloth at this point, from the photos. */
export const GLSL = `
  uniform sampler2D sheetA; uniform sampler2D sheetB; uniform vec4 fabric; varying vec4 vCloth; varying vec2 vTurn; // fabric: top, lower part, one tube, a photo from the back
  float soft = 1.0; // > 1: blurred
  vec3 lay(sampler2D m, vec4 tile, vec4 range, vec2 p){
    vec2 size = vec2(range.y - range.x, range.w - range.z), q = clamp((p - range.xz) / size, 0.012, 0.988), k = tile.zw / size; return textureGrad(m, tile.xy + q * tile.zw, dFdx(p) * k + (soft > 1.5 ? vec2(0.05, 0.0) : vec2(0.0)), dFdy(p) * k + (soft > 1.5 ? vec2(0.0, 0.05) : vec2(0.0))).rgb; }
  float fold(float u){ float a = abs(u); return sign(u) * (a > 0.88 ? 1.76 - a : a); } // past the side it goes back the same way
  float again(float u){ return -0.88 + abs(mod(min(1.6, abs(u)) + 0.02, 0.56) - 0.28); } // a strip from the side, repeated: no zip, no logo
  vec3 piece(sampler2D m, bool up, bool left, vec2 a, vec2 b, float arm){
    if (up) { vec3 t = lay(m, ${spot('top', RANGE.top)}, a); if (arm < 0.35) return t; vec3 s = left ? lay(m, ${spot('arm1', RANGE.arm)}, b) : lay(m, ${spot('arm0', RANGE.arm)}, b); return mix(t, s, smoothstep(0.35, 0.65, arm)); }
    if (fabric.z > 0.5) return lay(m, ${spot('tube', RANGE.tube)}, b);
    return left ? lay(m, ${spot('leg1', RANGE.leg)}, b) : lay(m, ${spot('leg0', RANGE.leg)}, b); }
  vec3 clothAt(bool up, bool left){
    float f = smoothstep(-0.2, 0.2, vTurn.x); vec2 p = vec2(fold(vCloth.x), vCloth.y), q = vec2(fold(vCloth.z), vCloth.w); vec3 a = piece(sheetA, up, left, p, q, vTurn.y), b;
    if (fabric.w > 0.5) b = piece(sheetB, up, left, p, q, vTurn.y);
    else { if (fabric.w < -0.5 && up) { p = vec2(again(vCloth.x), 0.17 + abs(vCloth.y - 0.17)); soft = 2.0; } b = piece(sheetA, up, left, p, q, vTurn.y); soft = 1.0; } // no photo from behind: plain cloth goes on softly from the side, a pattern is the same as in front
    return mix(b, a, f); }`;
export const fold = (u) => { const a = Math.abs(u); return Math.sign(u) * (a > 0.88 ? 1.76 - a : a); }, again = (u) => -0.88 + Math.abs((Math.min(1.6, Math.abs(u)) + 0.02) % 0.56 - 0.28);
/** The same sheet for reading colours without a graphics card (3D file with colours). */
export function reader(img) {
  const c = Object.assign(document.createElement('canvas'), { width: SHEET, height: SHEET }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, SHEET, SHEET); const d = g.getImageData(0, 0, SHEET, SHEET).data;
  return (name, u, v) => { const T = TILES[name], r = RANGE[name.replace(/\d/, '')], x = clamp((u - r[0]) / (r[1] - r[0]), 0.012, 0.988) * T[2] + T[0], y = clamp((v - r[2]) / (r[3] - r[2]), 0.012, 0.988) * T[3] + T[1], q = ((y | 0) * SHEET + (x | 0)) * 4; return [d[q], d[q + 1], d[q + 2]]; };
}
const kept = new Map();
export async function loadSheet(src) {
  if (!src) return null; if (kept.has(src)) return kept.get(src);
  const i = new Image(); await new Promise((ok, bad) => { i.onload = ok; i.onerror = () => bad(new Error('sheet')); i.src = src; });
  const t = new THREE.Texture(i); Object.assign(t, { colorSpace: THREE.SRGBColorSpace, flipY: false, anisotropy: 8, needsUpdate: true }); const r = { map: t, img: i }; for (const [k, v] of kept) if (kept.size > 3) { v.map.dispose(); kept.delete(k); } kept.set(src, r); return r;
}
