// Other hair styles for a finished head: the hair of the photos is taken off and new hair is put on.
import { longHair, hairline, normalsOf, raster, joinF, joinU, growStrands } from './recon.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };


/** Long single hairs hanging down over the curtain of long hair. */
function hanging(pos, [from, n], col, curl) {
  let row = 1; while (row < n && Math.abs(pos[(from + row) * 3 + 1] - pos[from * 3 + 1]) < 1e-3) row++;
  const rows = n / row | 0, half = row >> 1, P = [], C = [], root = [], line = []; let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let s = 0; s < 5200; s++) {
    const c = rnd() * (half - 1.01), i = c | 0, u = c - i, r0 = rnd() ** 1.5 * rows * 0.75, r1 = Math.min(rows - 1, r0 + rows * (0.35 + 0.6 * rnd())), tone = 0.65 + 0.65 * rnd(), out = 0.03 + 0.2 * rnd() ** 2, ph = rnd() * 6, drift = (rnd() - 0.5) * 1.6, n0 = root.length, S = 15;
    for (let t = 0; t < S; t++) {
      const r = r0 + (r1 - r0) * t / (S - 1), j = Math.min(rows - 2, r | 0), v = r - j, k = clamp(i + 0, 0, half - 2), g = (a, b, q) => pos[(from + a * row + b) * 3 + q], q = [0, 1, 2].map((d) => (g(j, k, d) * (1 - u) + g(j, k + 1, d) * u) * (1 - v) + (g(j + 1, k, d) * (1 - u) + g(j + 1, k + 1, d) * u) * v);
      const l = Math.hypot(q[0], q[2]) || 1, o = out + 0.12 * curl * Math.sin(r * 0.8 + ph), w = drift * 0.12 * Math.sin(t * 0.5 + ph) + curl * 0.35 * Math.sin(r * 0.75 + ph);
      P.push(q[0] + q[0] / l * o - q[2] / l * w, q[1], q[2] + q[2] / l * o + q[0] / l * w); for (const c0 of col) C.push(clamp(c0 * tone, 0, 255)); root.push(from + j * row + k); if (t) line.push(n0 + t - 1, n0 + t);
    }
  }
  return { pos: new Float32Array(P), col: new Uint8Array(C), root: new Uint16Array(root), line: new Uint32Array(line) };
}

export function restyle(tpl, res, style) {
  const np0 = tpl.np, nr0 = tpl.nr, wasU = res.uv.length > nr0 * 2 ? 13 : 9, H = res.texture.height, tile = res.texture.width / wasU;
  let pos = res.scalp.slice(), rest = res.rest.slice(0, np0 * 3), pid = tpl.pid.slice(), uv = tpl.uv.slice(), index = tpl.index.slice(), tris = tpl.tris.slice(), skinTris = tpl.skinTris.slice(), U = 9, np = np0;
  const long = style === 'long' || style === 'wavy', nor = normalsOf(pos, skinTris), skull = (y) => clamp(7 + y * 0.215, 6.3, 7.85), old = res.hair;
  let hair = new Float32Array(np);
  const tight = style === 'bun', curl = style === 'curly' ? 1 : style === 'wavy' ? 0.5 : 0, deep = new Float32Array(np);
  if (style !== 'bald') for (let i = 0; i < np; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2], ax = Math.abs(x), ear = (ax > skull(y) + 0.12 && z > -2.8 && z < 1.9 && y < 4.5) || (ax > 5 && z > -2 && z < 1.5 && y < 3.7);
    hair[i] = ear ? 0 : smooth(-0.3, 0.45, y - hairline(z) - (z > 1.6 && z < 5 ? 0.6 : 0));
    const top = smooth(4, 11, y), wave = Math.sin(x * 2.1 + Math.sin(z * 1.7) * 1.4) * Math.sin(z * 1.9 + y * 1.1);
    const lift = tight ? 0.35 : long ? 0.75 + 0.55 * top : curl ? 0.7 + 1.9 * top : 0.35 + 0.75 * top + 0.35 * smooth(5, 10, z) * top; deep[i] = lift + (curl === 1 ? 1 : 0);
    const part = long ? 0.22 * Math.exp(-((x - 1.2) ** 2) / 0.35) * smooth(-4, 2, z) * top : 0; // a parting
    for (let k = 0; k < 3; k++) pos[i * 3 + k] += nor[i * 3 + k] * (lift + wave * (0.05 + 0.3 * curl * top) - part) * hair[i];
  }
  const ends = [];
  const add = (h) => {
    const nr = pid.length, n = h.pos.length / 3, own = Uint32Array.from(h.index, (i) => h.pid[i] + np);
    index = joinU(index, Uint32Array.from(h.index, (i) => i + nr)); pid = joinU(pid, Uint32Array.from(h.pid, (i) => i + np)); uv = joinF(uv, h.uv);
    tris = joinU(tris, own); skinTris = joinU(skinTris, own); rest = joinF(rest, h.pos); pos = joinF(pos, h.pos); hair = joinF(hair, new Float32Array(n).fill(1)); ends.push([np, n]); np += n;
  };
  if (long || tight) {
    U = 13; uv = uv.map((v, i) => i % 2 ? v : v * 9 / 13);
    if (long) {
      const flat = { cam: { s: 1, r1: [1, 0, 0], r2: [0, 1, 0], r3: [0, 0, 1], tx: 0, ty: 0 } }, end = style === 'long' ? -13.4 : -12;
      const h = longHair(flat, pos, hair, (_, x, y) => (Math.abs(x) > 4.7 + 1.1 * smooth(3, -3, y) + 0.1 * Math.max(0, y) && Math.abs(x) < 9.2 - 0.05 * Math.max(0, y - 2) + curl * 0.9 * Math.sin(-y * 0.55) * smooth(-2, -8, -y) && -y > end ? 1 : 0), () => true);
      if (h) { if (curl) for (let i = 0; i < h.pos.length; i += 3) { const y = h.pos[i + 1], a = Math.atan2(h.pos[i], h.pos[i + 2]), k = 1 + 0.05 * Math.sin(y * 1.1 + a * 5) * smooth(3, -4, y); h.pos[i] *= k; h.pos[i + 2] *= k; } add({ ...h, uv: h.uv.map((v, i) => i % 2 ? v : (9 + v * 4) / 13) }); }
    } else {
      const P = [], T = [], UV = [], PID = [], A = 26, B = 36, c = [0, 7.2, -10.6], r = 3.1;
      for (let j = 0; j <= A; j++) for (let i = 0; i <= B; i++) { const a = Math.PI * j / A, b = 2 * Math.PI * i / B, k = r * (1 + 0.05 * Math.sin(b * 3 + a * 6) + 0.03 * Math.sin(b * 8 - a * 5)); if (i < B) P.push(c[0] + k * Math.sin(a) * Math.cos(b), c[1] + k * Math.sin(a) * Math.sin(b), c[2] + k * Math.cos(a) * 0.9); PID.push(j === 0 ? 0 : j === A ? A * B : j * B + i % B); UV.push((9.04 + 3.9 * i / B) / 13, 0.02 + 0.96 * j / A); }
      for (let j = 0; j < A; j++) for (let i = 0; i < B; i++) { const a = j * (B + 1) + i, b = a + 1, d = a + B + 1, e = d + 1; if (j) T.push(a, d, b); if (j < A - 1) T.push(b, d, e); }
      add({ pos: new Float32Array(P), index: new Uint32Array(T), pid: new Uint32Array(PID), uv: new Float32Array(UV) });
    }
  }
  // Picture: skin where hair was taken off, hair where it is new.
  const TW = tile * U, src = res.texture.data, SW = res.texture.width, data = new Uint8ClampedArray(TW * H * 4), relief = new Uint8ClampedArray(TW * H).fill(128), skinArea = new Uint8ClampedArray(TW * H).fill(255), eyes = new Uint8ClampedArray(TW * H * 3), skin = res.look.skin, col = res.look.hair, L0 = TW * 8 / U, L1 = TW * 9 / U;
  for (let y = 0; y < H; y++) for (let x = 0; x < tile * 9; x++) { const i = y * TW + x, s = y * SW + x; for (let k = 0; k < 4; k++) data[i * 4 + k] = src[s * 4 + k]; relief[i] = res.relief[s]; skinArea[i] = res.skinArea[s]; for (let k = 0; k < 3; k++) eyes[i * 3 + k] = res.eyes[s * 3 + k]; }
  raster(index, TW, H, (i) => [uv[i * 2] * TW, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const a = pid[ia], b = pid[ib], d = pid[ic], xx = px % TW, i = px * 4; if (xx > L0 && xx < L1) return;
    const h = hair[a] * u + hair[b] * w + hair[d] * t, was = a < np0 ? old[a] * u + old[b] * w + old[d] * t : 1, off = smooth(0.05, 0.4, was);
    if (off > 0) { const n = 0.97 + 0.05 * Math.sin(px * 12.9898) ** 2; for (let k = 0; k < 3; k++) data[i + k] += (skin[k] * n - data[i + k]) * off; relief[px] = 128; }
    const m = smooth(0.15, 0.75, h);
    if (m > 0) {
      const x = rest[a * 3] * u + rest[b * 3] * w + rest[d * 3] * t, y = rest[a * 3 + 1] * u + rest[b * 3 + 1] * w + rest[d * 3 + 1] * t, z = rest[a * 3 + 2] * u + rest[b * 3 + 2] * w + rest[d * 3 + 2] * t, an = Math.atan2(x, z + 1.5), v = 0.95 + 0.16 * Math.sin(an * 61 + Math.sin(y * 0.7) * 2) + 0.12 * Math.sin(an * 23 + y * 0.4) + 0.1 * Math.sin(an * 140 + y);
      for (let k = 0; k < 3; k++) data[i + k] += (col[k] * v - data[i + k]) * m;
    } else if (h > 0.01 || off > 0) { const s = 1 - 0.3 * smooth(0.02, 0.6, h); for (let k = 0; k < 3; k++) data[i + k] *= s; }
    data[i + 3] = 255; skinArea[px] = 255 * (1 - m); if (off > 0.5) for (let k = 0; k < 3; k++) eyes[px * 3 + k] = 0;
  });
  let strands = null;
  if (long && ends[0]) strands = hanging(pos, ends[0], col, curl);
  if (style === 'curly') strands = growStrands({ pos, nor: normalsOf(pos, skinTris), near: tpl.near, skinTris, hair, deep, curl: 1, views: [], hairAt: () => 0, inside: () => false, rgb: () => [0, 0, 0], hairCol: col });
  return { ...res, pos, rest, hair, index, pid, uv, tris, skinTris, base: [tpl.base[0] / U, tpl.base[1]], texture: { data, width: TW, height: H }, relief, skinArea, eyes, longHair: long, curl, length: style === 'bald' ? 0 : tight ? 0.12 : curl === 1 ? 0.45 : 0.32, strands };
}
