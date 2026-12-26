// Other hair styles for a finished head: the hair of the photos is taken off and new hair is put on.
import { longHair, hairline, normalsOf, raster, joinF, joinU, growStrands } from './recon.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };


/** Long single hairs hanging down over the curtain of long hair. */
function hanging(pos, [from, n], col, curl, tint) {
  let row = 1; while (row < n && Math.abs(pos[(from + row) * 3 + 1] - pos[from * 3 + 1]) < 1e-3) row++;
  const rows = n / row | 0, half = row >> 1, P = [], C = [], root = [], line = []; let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let s = 0; s < 5200; s++) {
    const c = rnd() * (half - 1.01), i = c | 0, u = c - i, r0 = rnd() ** 1.5 * rows * 0.75, r1 = Math.min(rows - 1, r0 + rows * (0.35 + 0.6 * rnd())), tone = 0.65 + 0.65 * rnd(), out = 0.03 + 0.2 * rnd() ** 2, ph = rnd() * 6, drift = (rnd() - 0.5) * 1.6, n0 = root.length, S = 15;
    for (let t = 0; t < S; t++) {
      const r = r0 + (r1 - r0) * t / (S - 1), j = Math.min(rows - 2, r | 0), v = r - j, k = clamp(i + 0, 0, half - 2), g = (a, b, q) => pos[(from + a * row + b) * 3 + q], q = [0, 1, 2].map((d) => (g(j, k, d) * (1 - u) + g(j, k + 1, d) * u) * (1 - v) + (g(j + 1, k, d) * (1 - u) + g(j + 1, k + 1, d) * u) * v);
      const l = Math.hypot(q[0], q[2]) || 1, o = out + 0.12 * curl * Math.sin(r * 0.8 + ph), w = drift * 0.12 * Math.sin(t * 0.5 + ph) + curl * 0.35 * Math.sin(r * 0.75 + ph);
      P.push(q[0] + q[0] / l * o - q[2] / l * w, q[1], q[2] + q[2] / l * o + q[0] / l * w); for (const c0 of tint?.(from + j * row + k) || col) C.push(clamp(c0 * tone, 0, 255)); root.push(from + j * row + k); if (t) line.push(n0 + t - 1, n0 + t);
    }
  }
  return { pos: new Float32Array(P), col: new Uint8Array(C), root: new Uint16Array(root), line: new Uint32Array(line) };
}

const join = (a, b) => { const n = a.root.length, put = (T, x, y) => { const o = new T(x.length + y.length); o.set(x); o.set(y, x.length); return o; }; return { pos: put(Float32Array, a.pos, b.pos), col: put(Uint8Array, a.col, b.col), root: put(Uint16Array, a.root, b.root), line: put(Uint32Array, a.line, b.line.map((i) => i + n)) }; };
/** Hairs that run from the parting over the head and on into the hanging hair, so that both are one. */
function combed(pos, hair, np0, [from, n], col, curl, tint) {
  let row = 1; while (row < n && Math.abs(pos[(from + row) * 3 + 1] - pos[from * 3 + 1]) < 1e-3) row++;
  const rows = n / row | 0, half = row >> 1, P = [], C = [], root = [], line = []; let seed = 9; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  // How far the hair reaches in every direction from the middle of the head.
  const c0 = [0, 4, -1], A = 72, B = 30, far = new Float32Array(A * B), who = new Int32Array(A * B).fill(-1), dir = (p) => { const v = [0, 1, 2].map((k) => p[k] - c0[k]), l = Math.hypot(...v) || 1; return [v.map((x) => x / l), l]; }, cell = (d) => [(Math.atan2(d[0], d[2]) / (2 * Math.PI) + 1) % 1 * A, (Math.asin(clamp(d[1], -1, 1)) + 0.6) / 2.18 * (B - 1)];
  for (let i = 0; i < np0 + n; i++) if (hair[i] > 0.4) { const [d, l] = dir([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]), [a, b] = cell(d); if (b < 0) continue; const w = b > B - 5 ? 12 : 1; for (let q = -w; q <= w; q++) for (let r = -1; r <= 1; r++) { const j = Math.round(b) + r; if (j < 0 || j >= B) continue; const z = j * A + (Math.round(a) + q + A) % A; if (l > far[z]) { far[z] = l; who[z] = i; } } }
  let f = far; const mid = 10.5; for (let i = 0; i < A * B; i++) if (!f[i]) f[i] = mid; for (let t = 0; t < 3; t++) { const o = f; f = o.map((v, i) => { const a = i % A, j = i / A | 0; return Math.max(v - 0.35, (o[j * A + (a + 1) % A] + o[j * A + (a + A - 1) % A] + o[Math.min(B - 1, j + 1) * A + a] + o[Math.max(0, j - 1) * A + a]) / 4); }); }
  const reach = (d) => { const [a, b] = cell(d), i = a | 0, j = clamp(b | 0, 0, B - 2), u = a - i, v = clamp(b - j, 0, 1), g = (x, y) => f[y * A + x % A]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  const at = (r, i, u) => { const j = clamp(r | 0, 0, rows - 2), v = r - j, g = (a, b, q) => pos[(from + a * row + b) * 3 + q]; return [0, 1, 2].map((q) => (g(j, i, q) * (1 - u) + g(j, i + 1, q) * u) * (1 - v) + (g(j + 1, i, q) * (1 - u) + g(j + 1, i + 1, q) * u) * v); };
  for (let s = 0; s < 6500; s++) {
    const c = rnd() * (half - 1.01), i = c | 0, u = c - i, r0 = 9 + rnd() * 5, Q = at(r0, i, u), [q1, l1] = dir(Q), k = clamp((Q[2] + 9) / 13, 0, 1), z = -6 + 13.5 * k + (rnd() - 0.5) * 2, [q0] = dir([1.2 + (rnd() - 0.5) * 0.25 + (Q[0] > 0 ? 0.12 : -0.12), 14 - 0.05 * z * z, z]);
    const skip = rnd() ** 2 * 0.55, tone = 0.65 + 0.65 * rnd(), out = 0.05 + 0.2 * rnd() ** 2, r1 = Math.min(rows - 1, r0 + rnd() * rows * 0.6), n0 = root.length, S1 = 14, S2 = 9, ang = Math.acos(clamp(q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2], -1, 1)), sn = Math.sin(ang) || 1, j0 = from + (r0 | 0) * row + i;
    for (let t = 0; t < S1 + S2; t++) {
      let p, v = j0; if (t < S1) { const w = skip + (1 - skip) * t / S1, a = Math.sin((1 - w) * ang) / sn, b = Math.sin(w * ang) / sn, d = [0, 1, 2].map((x) => q0[x] * a + q1[x] * b), m = smooth(0.7, 1, w), l = (reach(d) * (1 - m) + Math.max(l1, reach(d) - 0.1 * m) * m) + out; p = d.map((x, y) => x * l + c0[y]); if (tint) { const [a, b] = cell(d), z = clamp(Math.round(b), 0, B - 1) * A + Math.round(a) % A; if (who[z] >= 0) v = who[z]; } }
      else { const r = r0 + (r1 - r0) * (t - S1) / (S2 - 1), q = at(r, i, u), l = Math.hypot(q[0], q[2]) || 1, o = out + 0.12 * curl * Math.sin(r * 0.8 + s); p = [q[0] + q[0] / l * o, q[1], q[2] + q[2] / l * o]; v = from + Math.min(rows - 1, r | 0) * row + i; }
      P.push(...p); for (const x of tint?.(v) || col) C.push(clamp(x * tone, 0, 255)); root.push(j0); if (t) line.push(n0 + t - 1, n0 + t);
    }
  }
  return { pos: new Float32Array(P), col: new Uint8Array(C), root: new Uint16Array(root), line: new Uint32Array(line) };
}

/** Long hair from the photos gets the same single hairs, in the colours of the photos. */
export function ownLong(tpl, res) {
  if (!res.longHair) return res;
  const np = res.pos.length / 3, c = new Float32Array(np * 3).fill(-1), { data, width: W, height: H } = res.texture;
  for (let i = 0; i < res.pid.length; i++) { const v = res.pid[i]; if (c[v * 3] >= 0) continue; const x = clamp(Math.round(res.uv[i * 2] * W), 1, W - 2), y = clamp(Math.round(res.uv[i * 2 + 1] * H), 1, H - 2); for (let k = 0; k < 3; k++) { let s = 0; for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) s += data[((y + b) * W + x + a) * 4 + k]; c[v * 3 + k] = s / 5; } }
  const tint = (v) => (res.hair[v] > 0.8 && c[v * 3] >= 0 ? [c[v * 3], c[v * 3 + 1], c[v * 3 + 2]] : null), at = [tpl.np, np - tpl.np];
  return { ...res, strands: join(hanging(res.pos, at, res.look.hair, 0.3, tint), combed(res.pos, res.hair, tpl.np, at, res.look.hair, 0.3, tint)) };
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
    const root = 0.25 + 0.75 * smooth(0, 2.6, y - hairline(z)) , lift = root * (tight ? 0.35 : long ? 0.75 + 0.55 * top : curl ? 0.7 + 1.9 * top : 0.35 + 0.75 * top + 0.35 * smooth(5, 10, z) * top); deep[i] = lift + (curl === 1 ? 1 : 0);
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
  // Skin where hair was: the tones of the skin around it flow in, so that no patch is left.
  const under = new Float32Array(np0 * 3), firm = new Uint8Array(np0); let edge = Uint8Array.from({ length: np0 }, (_, i) => (old[i] > 0.02 ? 1 : 0));
  for (let t = 0; t < 2; t++) { const o = edge.slice(); for (let i = 0; i < np0; i++) if (!o[i]) for (const j of tpl.near[i]) if (o[j]) { edge[i] = 1; break; } }
  for (let i = 0; i < tpl.pid.length; i++) { const v = tpl.pid[i]; if (edge[v] || firm[v] || tpl.uv[i * 2] > 8) continue; const x = clamp(Math.round(tpl.uv[i * 2] * 9 * tile), 0, tile * 9 - 1), y = clamp(Math.round(tpl.uv[i * 2 + 1] * H), 0, H - 1), q = (y * res.texture.width + x) * 4; for (let k = 0; k < 3; k++) under[v * 3 + k] = res.texture.data[q + k]; firm[v] = 1; }
  for (let i = 0; i < np0; i++) if (!firm[i]) for (let k = 0; k < 3; k++) under[i * 3 + k] = res.look.skin[k];
  for (let t = 0; t < 160; t++) for (let n = 0; n < np0; n++) { const i = t & 1 ? np0 - 1 - n : n; if (firm[i]) continue; const l = tpl.near[i]; for (let k = 0; k < 3; k++) { let s = 0; for (const j of l) s += under[j * 3 + k]; under[i * 3 + k] = s / l.length; } }
  const gone = Float32Array.from(edge, (e, i) => (e ? Math.max(0.55, smooth(0.01, 0.2, old[i])) : 0));
  const TW = tile * U, src = res.texture.data, SW = res.texture.width, data = new Uint8ClampedArray(TW * H * 4), relief = new Uint8ClampedArray(TW * H).fill(128), skinArea = new Uint8ClampedArray(TW * H).fill(255), eyes = new Uint8ClampedArray(TW * H * 3), skin = res.look.skin, col = res.look.hair, L0 = TW * 8 / U, L1 = TW * 9 / U;
  for (let y = 0; y < H; y++) for (let x = 0; x < tile * 9; x++) { const i = y * TW + x, s = y * SW + x; for (let k = 0; k < 4; k++) data[i * 4 + k] = src[s * 4 + k]; relief[i] = res.relief[s]; skinArea[i] = res.skinArea[s]; for (let k = 0; k < 3; k++) eyes[i * 3 + k] = res.eyes[s * 3 + k]; }
  raster(index, TW, H, (i) => [uv[i * 2] * TW, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const a = pid[ia], b = pid[ib], d = pid[ic], xx = px % TW, i = px * 4; if (xx > L0 && xx < L1) return;
    const h = hair[a] * u + hair[b] * w + hair[d] * t, mine = a < np0 && b < np0 && d < np0, off = mine ? smooth(0, 0.9, gone[a] * u + gone[b] * w + gone[d] * t) : 1;
    if (off > 0) { const n = 0.97 + 0.05 * Math.sin(px * 12.9898) ** 2; for (let k = 0; k < 3; k++) data[i + k] += ((mine ? under[a * 3 + k] * u + under[b * 3 + k] * w + under[d * 3 + k] * t : skin[k]) * n - data[i + k]) * off; relief[px] = 128; }
    const m = smooth(0.15, 0.75, h);
    if (m > 0) {
      const x = rest[a * 3] * u + rest[b * 3] * w + rest[d * 3] * t, y = rest[a * 3 + 1] * u + rest[b * 3 + 1] * w + rest[d * 3 + 1] * t, z = rest[a * 3 + 2] * u + rest[b * 3 + 2] * w + rest[d * 3 + 2] * t, an = Math.atan2(x, z + 1.5), v = 0.95 + 0.16 * Math.sin(an * 61 + Math.sin(y * 0.7) * 2) + 0.12 * Math.sin(an * 23 + y * 0.4) + 0.1 * Math.sin(an * 140 + y);
      for (let k = 0; k < 3; k++) data[i + k] += (col[k] * v - data[i + k]) * m;
    } else if (h > 0.01 || off > 0) { const s = 1 - 0.3 * smooth(0.02, 0.6, h); for (let k = 0; k < 3; k++) data[i + k] *= s; }
    data[i + 3] = 255; skinArea[px] = 255 * (1 - m); if (off > 0.5) for (let k = 0; k < 3; k++) eyes[px * 3 + k] = 0;
  });
  let strands = null;
  if (long && ends[0]) strands = join(hanging(pos, ends[0], col, curl), combed(pos, hair, np0, ends[0], col, curl));
  if (style === 'curly') strands = growStrands({ pos, nor: normalsOf(pos, skinTris), near: tpl.near, skinTris, hair, deep, curl: 1, views: [], hairAt: () => 0, inside: () => false, rgb: () => [0, 0, 0], hairCol: col });
  return { ...res, pos, rest, hair, index, pid, uv, tris, skinTris, base: [tpl.base[0] / U, tpl.base[1]], texture: { data, width: TW, height: H }, relief, skinArea, eyes, longHair: long, tied: false, curl, length: style === 'bald' ? 0 : tight ? 0.12 : curl === 1 ? 0.45 : 0.32, strands };
}
