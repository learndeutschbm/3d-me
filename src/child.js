// Mixes two adults into an imagined child, drawn as a cartoon figure in a T-shirt. A game, not a prediction.
import { normalsOf, longHair, hairline, raster, bleed } from './recon.js';

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ball = (x, y, z, c, r) => Math.exp(-(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2));
const join = (T, a, b) => { const r = new T(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const blend = (a, b, m) => a.map((v, k) => v + (b[k] - v) * m);

function sphere(c, r) { // one hair bun
  const A = 22, B = 30, pos = [], pid = [], uv = [], index = [];
  for (let j = 0; j <= A; j++) for (let i = 0; i <= B; i++) {
    const a = Math.PI * j / A, b = 2 * Math.PI * i / B, w = 1 + 0.05 * Math.sin(b * 3 + a * 5);
    if (i < B) pos.push(c[0] + r * w * Math.sin(a) * Math.cos(b), c[1] + r * w * Math.cos(a), c[2] - r * w * Math.sin(a) * Math.sin(b));
    pid.push(j === 0 ? 0 : j === A ? A * B : j * B + i % B); uv.push(i / B, j / A);
  }
  for (let j = 0; j < A; j++) for (let i = 0; i < B; i++) { const a = j * (B + 1) + i, b = a + 1, d = a + B + 1, e = d + 1; if (j) index.push(a, d, b); if (j < A - 1) index.push(b, d, e); }
  return { pos, pid, uv, index };
}

function shirt(neck, slim) { // collar, shoulders and chest as one closed shape with a flat bottom
  const N = 72, pos = [], tris = [], [cx, y, cz] = neck;
  const rings = [[0.3, 1.02, 1.1, 2], [0.6, 1.14, 1.24, 2], [0.2, 1.22, 1.34, 2], [-0.8, 1.28, 1.38, 2], [-1.5, 1.6, 1.42, 2.2], [-2.3, 2.15, 1.42, 2.4], [-3.4, 2.5, 1.5, 2.6], [-5, 2.62, 1.56, 2.7], [-7.4, 2.6, 1.58, 2.7]];
  for (const [dy, a, b, p] of rings) for (let i = 0; i < N; i++) {
    const t = 2 * Math.PI * i / N, c = Math.cos(t), s = Math.sin(t);
    pos.push(cx + 5 * slim * a * Math.sign(c) * Math.abs(c) ** (2 / p), y + dy - (dy > -1 ? s * 0.55 : 0), cz + 5 * slim * b * Math.sign(s) * Math.abs(s) ** (2 / p));
  }
  const R = rings.length, top = R * N, low = top + 1;
  pos.push(cx, y, cz, cx, y - 7.4, cz);
  for (let j = 0; j + 1 < R; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + (i + 1) % N, c = a + N, d = b + N; tris.push(a, b, c, b, d, c); }
  for (let i = 0; i < N; i++) tris.push(top, (i + 1) % N, i, low, (R - 1) * N + i, (R - 1) * N + (i + 1) % N);
  return { pos: new Float32Array(pos), tris: new Uint32Array(tris) };
}

/** one, two: { bare, look }. opt: mix 0..1, age 0 (3 years) .. 1 (10 years), hair, traits: small random leanings. */
export function makeChild(tpl, one, two, { mix, age, hair: style, traits, cloth }) {
  let { np, pos: P0, pid, uv, index, tris, skinTris } = tpl, U = 9;
  const lm = (i) => [tpl.lm[i * 3], tpl.lm[i * 3 + 1], tpl.lm[i * 3 + 2]], young = 1 - 0.6 * age;
  const [tEyes, tNose, tMouth, tJaw, tSkin, tHair, tEye] = traits;

  // ---- Shape: every region leans a little more to one parent; then the proportions of a child.
  const pos = new Float32Array(np * 3), grow = (p, c, r, sx, sy, sz) => { const w = ball(...p, c, r); p[0] += (p[0] - c[0]) * (sx - 1) * w; p[1] += (p[1] - c[1]) * (sy - 1) * w; p[2] += (p[2] - c[2]) * (sz - 1) * w; };
  for (let i = 0; i < np; i++) {
    const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2], ax = Math.abs(x), s = x < 0 ? -1 : 1;
    const m = clamp(mix + tEyes * ball(ax, y, z, [3.1, 3.6, 9], [2.6, 2, 4]) + tNose * ball(ax, y, z, [0, 0.4, 11.5], [2, 3, 4]) + tMouth * ball(ax, y, z, [0, -3.5, 10.5], [3, 1.6, 4]) + tJaw * ball(ax, y, z, [0, -7, 7], [8, 3, 7]), 0, 1);
    const calm = 0.18 + 0.72 * ball(ax, y, z, [0, -3.5, 10.8], [3.8, 2.2, 4]); // a relaxed mouth, whatever the parents do
    const p = [0, 1, 2].map((k) => { const v = one.bare[i * 3 + k] * (1 - m) + two.bare[i * 3 + k] * m; return v + (P0[i * 3 + k] - v) * calm; });
    p[0] *= s; // work on one side, so the child is even
    grow(p, [3.15, 3.2, 9.2], [1.75, 2.1, 4], 1 + 0.46 * young, 1 + 0.95 * young, 1);
    grow(p, [0, 0.2, 9.4], [2.2, 2.6, 4.5], 1 - 0.28 * young, 1 - 0.3 * young, 1 - 0.42 * young);
    grow(p, [0, -3.5, 9.5], [3.4, 1.8, 4], 1 - 0.2 * young, 1 - 0.3 * young, 1 - 0.12 * young);
    if (y < 1) p[1] = 1 + (p[1] - 1) * (1 - 0.2 * young * smooth(1, -4, y));
    p[0] += 0.4 * young * ball(ax, y, z, [5.4, -1.8, 6.5], [2.6, 2.2, 4]); p[2] += 0.6 * young * ball(ax, y, z, [4.2, -1.6, 8.5], [2.4, 2, 3]); p[0] *= 1 - 0.13 * young * smooth(-3, -7, y) * smooth(0, 5, z);
    { const smile = ball(ax, y, z, [2.7, -3.5, 9.8], [1.3, 1.5, 3]); p[1] += 0.62 * smile; p[0] += 0.22 * smile; p[2] -= 0.12 * smile; }
    const chin = ball(ax, y, z, [0, -7.4, 9.5], [3.4, 2, 4]); p[2] -= 0.9 * young * chin;
    const up = smooth(2, 9, y); p[0] *= 1 + 0.06 * young * up; p[1] += 0.9 * young * up; p[2] += 0.6 * young * up * smooth(2, 9, z);
    const neck = smooth(-6.5, -9.5, y - z * 0.25); p[0] *= 1 - 0.36 * young * neck; p[2] = -1 + (p[2] + 1) * (1 - 0.32 * young * neck);
    pos[i * 3] = p[0] * s; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
  }

  // ---- Hair
  let all = pos, hair = new Float32Array(np);
  const nor = normalsOf(pos, skinTris), skull = (y) => clamp(7 + y * 0.215, 6.3, 7.85);
  const low = style === 'short' ? 0 : 0.5;
  for (let i = 0; i < np; i++) {
    const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2], ax = Math.abs(x), ear = (ax > skull(y) + 0.12 && z > -2.8 && z < 1.9 && y < 4.5) || (ax > 5 && z > -2 && z < 1.5 && y < 3.7);
    const fringe = z > 4 ? 0.7 * Math.sin(x * 1.3 + 0.6) * 0.5 + 1.9 : 0; // a soft, uneven fringe
    hair[i] = ear ? 0 : smooth(-0.3, 0.45, y - hairline(z) + fringe - (z > 1.6 && z < 5 ? 0.9 : 0));
    const wave = 0.14 * Math.sin(x * 1.9 + z) * Math.sin(y * 1.4 + z * 1.6), lift = (0.85 + low * 0.3 + 0.75 * smooth(5, 11, z) * smooth(8, 11, y) + wave) * hair[i];
    for (let k = 0; k < 3; k++) all[i * 3 + k] += nor[i * 3 + k] * lift;
  }
  const add = (h) => { // glue another hair shape on
    const nr = pid.length, n = h.pos.length / 3, own = Uint32Array.from(h.index, (i) => h.pid[i] + np);
    index = join(Uint32Array, index, Uint32Array.from(h.index, (i) => i + nr)); pid = join(Uint32Array, pid, Uint32Array.from(h.pid, (i) => i + np)); uv = join(Float32Array, uv, h.uv);
    tris = join(Uint32Array, tris, own); skinTris = join(Uint32Array, skinTris, own); P0 = join(Float32Array, P0, h.pos); all = join(Float32Array, all, h.pos); hair = join(Float32Array, hair, new Float32Array(n).fill(1)); np += n;
  };
  if (style !== 'short') {
    U = 13; uv = uv.map((v, i) => i % 2 ? v : v * 9 / 13);
    if (style === 'long') {
      const flat = { cam: { s: 1, r1: [1, 0, 0], r2: [0, 1, 0], r3: [0, 0, 1], tx: 0, ty: 0 } };
      const h = longHair(flat, all, hair, (_, x, y) => (Math.abs(x) > 5.7 + 0.12 * Math.max(0, y) && Math.abs(x) < 9.1 - 0.05 * Math.max(0, y - 2) && -y > -9.2 ? 1 : 0), () => true);
      if (h) add({ ...h, uv: h.uv.map((v, i) => i % 2 ? v : (9 + v * 4) / 13) });
    } else for (const s of [1, -1]) { const h = sphere([s * 6.9, 12.2, -1.5], 2.9); add({ ...h, uv: h.uv.map((v, i) => i % 2 ? 0.02 + v * 0.96 : (9.05 + (s > 0 ? 0 : 2) + v * 1.9) / 13) }); }
  }

  // ---- Colours, painted by hand so to speak
  const lean = (t) => clamp(mix + t, 0, 1), skin = blend(one.look.skin, two.look.skin, lean(tSkin * 0.7));
  const a = one.look.hair, b = two.look.hair, dark = lum(a) < lum(b) ? 0 : 1, hm = lean(tHair), hairCol = blend(a, b, clamp(hm + (dark - hm) * 0.35, 0, 1)); // dark hair tends to win
  const eye = blend(one.look.eye, two.look.eye, lean(tEye)).map((v, _, l) => clamp((lum(l) + (v - lum(l)) * 1.7) * 1.25 + 8, 20, 210));
  const lip = [skin[0] * 0.97, skin[1] * 0.76, skin[2] * 0.76], blush = [Math.min(255, skin[0] * 1.06), skin[1] * 0.86, skin[2] * 0.85], ink = hairCol.map((v) => v * 0.55 + 8);
  const real = (p) => Math.abs(p[0]) < 1e4, mirror = { 33: 263, 246: 466, 161: 388, 160: 387, 159: 386, 158: 385, 157: 384, 173: 398, 133: 362, 145: 374, 46: 276, 53: 283, 52: 282, 65: 295, 55: 285, 70: 300, 63: 293, 105: 334, 66: 296, 107: 336 };
  const spot = (i) => { const p = lm(i); return real(p) ? p : lm(mirror[i] ?? i); }; // a few points are missing on one side of the template
  const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185].map(lm).filter(real);
  const BROW = [[46, 70], [53, 63], [52, 105], [65, 66], [55, 107]].map(([p, q]) => [spot(p), spot(q)]).filter(([p, q]) => real(p) && real(q)).map(([p, q]) => [(Math.abs(p[0]) + Math.abs(q[0])) / 2, (p[1] + q[1]) / 2]), LID = [33, 246, 161, 160, 159, 158, 157, 173, 133].map(spot).filter(real);
  const right = (l) => l.map(([x, y]) => [Math.abs(x), y]), brow = right(BROW), lid = right(LID), eyeAt = [0, 0];
  { const eyes = []; for (let i = 0; i < tpl.nr; i++) if (tpl.uv[i * 2] > 8 / 9 + 1e-3) { const p = tpl.pid[i] * 3; if (tpl.pos[p] > 1 && tpl.pos[p + 1] > 1) eyes.push([tpl.pos[p], tpl.pos[p + 1]]); } const xs = eyes.map((p) => p[0]), ys = eyes.map((p) => p[1]); eyeAt[0] = (Math.min(...xs) + Math.max(...xs)) / 2 - 0.05; eyeAt[1] = (Math.min(...ys) + Math.max(...ys)) / 2 + 0.04; }
  const toLine = (l, x, y) => { let d = 9, at = 0; for (let i = 1; i < l.length; i++) { const [ax, ay] = l[i - 1], [bx, by] = l[i], t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0, 1), e = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)); if (e < d) { d = e; at = (i - 1 + t) / (l.length - 1); } } return [d, at]; };
  const inLips = (x, y) => { let odd = false; for (let i = 0, j = LIPS.length - 1; i < LIPS.length; j = i++) if ((LIPS[i][1] > y) !== (LIPS[j][1] > y) && x < (LIPS[j][0] - LIPS[i][0]) * (y - LIPS[i][1]) / (LIPS[j][1] - LIPS[i][1]) + LIPS[i][0]) odd = !odd; return (odd ? 1 : -1) * toLine([...LIPS, LIPS[0]], x, y)[0]; };
  const H = 1024, W = 256 * U, out = new Uint8ClampedArray(W * H * 4), area = new Uint8ClampedArray(W * H).fill(255), c = [0, 0, 0];
  const over = (o, w) => { for (let k = 0; k < 3; k++) c[k] += (o[k] - c[k]) * w; };
  const L0 = W * 8 / U, L1 = W * 9 / U;
  raster(index, W, H, (i) => [uv[i * 2] * W, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const a = pid[ia] * 3, b = pid[ib] * 3, d = pid[ic] * 3, x = P0[a] * u + P0[b] * w + P0[d] * t, y = P0[a + 1] * u + P0[b + 1] * w + P0[d + 1] * t, z = P0[a + 2] * u + P0[b + 2] * w + P0[d + 2] * t, ax = Math.abs(x), xx = px % W;
    const h = hair[a / 3] * u + hair[b / 3] * w + hair[d / 3] * t;
    if (xx > L0 && xx < L1 && z > 3) {
      if (y < 0) { for (let k = 0; k < 3; k++) c[k] = lip[k] * 0.62; } else { // eyeball
        const ex = ax - eyeAt[0], ey = y - eyeAt[1], r = Math.hypot(ex, ey);
        c[0] = 250; c[1] = 249; c[2] = 246;
        over(eye.map((v) => v * 0.45), smooth(0.8, 0.74, r)); over(eye.map((v) => v * (1.05 - 0.35 * smooth(-0.6, 0.6, ey))), smooth(0.7, 0.64, r)); over([14, 11, 12], smooth(0.37, 0.32, r));
        over([255, 255, 255], smooth(0.19, 0.14, Math.hypot(x - Math.sign(x) * eyeAt[0] + 0.24, ey - 0.26))); over([255, 255, 255], 0.8 * smooth(0.1, 0.06, Math.hypot(x - Math.sign(x) * eyeAt[0] - 0.22, ey + 0.24)));
        over([70, 60, 70], 0.35 * smooth(0.25, 0.62, ey));
      }
    } else {
      for (let k = 0; k < 3; k++) c[k] = skin[k];
      over(blush, 0.75 * ball(ax, y, z, [5, -0.9, 8], [1.9, 1.5, 4]) + 0.4 * ball(ax, y, z, [0, 0, 13], [1.1, 1, 2]) + (ax > skull(y) + 0.3 && z > -3 && z < 2.2 && y < 4.6 ? 0.45 : 0));
      if (z > 5) {
        const l = inLips(x, y); if (l > -0.4) over(lip, 0.9 * smooth(-0.1, 0.12, l));
        if (y > 1.5 && y < 7.5) {
          const [e, at] = toLine(brow, ax, y), thick = 0.25 * (0.55 + 0.45 * Math.sin(Math.PI * clamp(at * 0.85 + 0.15, 0, 1))); over(blend(ink, skin, 0.18), 0.85 * smooth(thick + 0.14, thick - 0.1, e));
          const [f, q] = toLine(lid, ax, y); over(ink, 0.92 * smooth(0.17, 0.08, f - 0.05 * (1 - q)));
        }
      }
      over(skin.map((v) => v * 0.72), 0.5 * smooth(-7, -9.5, y - 0.1 * z) * smooth(-3, 4, z));
      if (h > 0.01) { const an = Math.atan2(x, z + 1.5), v = 0.95 + 0.12 * Math.sin(an * 46 + Math.sin(y * 0.8) * 2) + 0.08 * Math.sin(an * 17 + y * 0.5); over(hairCol.map((q) => q * v), smooth(0.15, 0.6, h)); area[px] = 255 * (1 - smooth(0.15, 0.75, h)); }
    }
    const i = px * 4; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  });
  bleed(out, W, H, area, skin);
  let nx = 0, ny = 0, nz = 0, n = 0; // middle of the cut under the neck
  for (let i = 0; i < tpl.nr; i++) if (Math.abs(tpl.uv[i * 2] - tpl.base[0] / 9) < 1e-4 && Math.abs(tpl.uv[i * 2 + 1] - tpl.base[1]) < 1e-4) { const p = tpl.pid[i] * 3; nx += all[p]; ny += all[p + 1]; nz += all[p + 2]; n++; }
  const top = shirt([0, ny / n + 0.6, nz / n + 0.2], 1 - 0.3 * young); top.colour = cloth;
  return { pos: all, hair, rest: P0, index, pid, uv, tris, skinTris, base: [tpl.base[0] / U, tpl.base[1]], texture: { data: out, width: W, height: H }, relief: new Uint8ClampedArray(W * H).fill(128), skinArea: area, eyes: new Uint8ClampedArray(W * H * 3), length: 0.34, shirt: top };
}
