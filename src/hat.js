import * as THREE from 'three';
// Hats that fit the head they are put on: closed shapes, so that they can be printed too.
export const HATS = { none: 'No hat', santa: 'Christmas hat', wool: 'Woolly hat' };
export const HATCOLOURS = { santa: { main: '#b8141c', brim: '#f4f1ea' }, wool: { main: '#2f4f6b', brim: '#2f4f6b' } };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** rings of points (all the same length) as a closed solid */
export function loft(rings, ends) {
  const n = rings[0].length, pos = rings.flat(2), idx = []; for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n, c = a + n, d = b + n; idx.push(a, b, c, b, d, c); }
  const cap = (p, j, flip) => { const m = pos.length / 3; pos.push(...p); for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; idx.push(...(flip ? [m, a, b] : [m, b, a])); } }; cap(ends[0], 0, false); cap(ends[1], rings.length - 1, true);
  let v = 0; const at = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]; for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [at(idx[k]), at(idx[k + 1]), at(idx[k + 2])]; v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (v < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** pos: points of the head with its hair; side: the way the tip falls (1: the person's left). */
export function makeHat(kind, pos, side = 1) {
  const N = 96, M = 26, C = [0, 4.6, -0.9], far = new Float32Array(N * M), dirs = [];
  // The brim: low at the back, on the forehead in front, over the tops of the ears.
  const rim = (q) => { const f = Math.sin(q); return 8.6 * Math.max(0, f) ** 1.6 + 5.2 * (1 - Math.abs(f)) + 1.6 * Math.max(0, -f) + 0.6 * Math.abs(Math.cos(q)) - 1; };
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = 2 * Math.PI * i / N, el0 = Math.atan2(rim(q) - C[1], 9), el = el0 + (Math.PI / 2 - el0) * j / (M - 0.4); dirs.push([Math.cos(q) * Math.cos(el), Math.sin(el), Math.sin(q) * Math.cos(el)]); }
  const P = []; for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > 0.5) { const v = [pos[i] - C[0], pos[i + 1] - C[1], pos[i + 2] - C[2]], l = Math.hypot(...v); P.push(v[0] / l, v[1] / l, v[2] / l, l); }
  for (let k = 0; k < P.length; k += 4) { // into the nearest cells
    const q = (Math.atan2(P[k + 2], P[k]) / (2 * Math.PI) + 1) * N, i0 = Math.round(q) % N, el0 = Math.atan2(rim(2 * Math.PI * i0 / N) - C[1], 9), t = (Math.asin(P[k + 1]) - el0) / (Math.PI / 2 - el0) * (M - 0.4), j0 = Math.round(t); if (j0 < -1 || j0 > M) continue; const wide = j0 > M - 5 ? N / 2 : j0 > M - 9 ? 6 : 1;
    for (let j = Math.max(0, j0 - 1); j <= Math.min(M - 1, j0 + 1); j++) for (let d = -wide; d <= wide; d++) { const i = (i0 + d + N) % N, z = j * N + i, u = dirs[z]; if (u[0] * P[k] + u[1] * P[k + 1] + u[2] * P[k + 2] > 0.985) far[z] = Math.max(far[z], P[k + 3]); }
  }
  let r = far; const fine = [...far].filter(Boolean).sort((a, b) => a - b), usual = fine[fine.length >> 1] || 9; for (let z = 0; z < N * M; z++) if (!far[z]) far[z] = usual;
  for (let t = 0; t < 14; t++) { const o = r; r = o.map((_, z) => { const i = z % N, j = (z / N) | 0, up = Math.min(M - 1, j + 1), dn = Math.max(0, j - 1), m = (o[j * N + (i + 1) % N] + o[j * N + (i + N - 1) % N] + o[up * N + i] + o[dn * N + i]) / 4; return Math.max(t < 4 ? far[z] : far[z] - 0.25, m * 0.5 + o[z] * 0.5); }); }
  const gap = 0.75, point = (i, j, more) => { const z = j * N + i, d = dirs[z], l = r[z] + more; return [C[0] + d[0] * l, C[1] + d[1] * l, C[2] + d[2] * l]; }, parts = [];
  const ribs = kind === 'wool', skin = []; for (let j = 0; j < M; j++) skin.push(Array.from({ length: N }, (_, i) => point(i, j, gap + (ribs ? 0.1 * Math.sin(i * 1.047 * 2) + 0.16 * Math.sin(j * 1.9) * 0.4 : 0.18 * Math.sin(i * 0.4 + j * 0.5) * Math.sin(j / M * Math.PI)))));
  const top = [0, C[1] + r[(M - 1) * N] + gap + 0.15, C[2]]; parts.push({ geo: loft(skin, [[C[0], C[1] + 3, C[2]], top]), brim: false });
  // Brim: a thick roll along the edge.
  const T = 20, roll = Array.from({ length: N * 2 }, (_, k) => { const i = (k >> 1) % N, i2 = (i + 1) % N, w = k & 1 ? 0.5 : 0, a = point(i, 1, gap), b = point(i2, 1, gap), c = a.map((x, q) => x * (1 - w) + b[q] * w), a4 = point(i, 4, gap), n = [c[0] - C[0], 0, c[2] - C[2]], l = Math.hypot(...n), o = n.map((x) => x / l), upw = [a4[0] - a[0], a4[1] - a[1], a4[2] - a[2]], ul = Math.hypot(...upw), u = upw.map((x) => x / ul), tall = ribs ? 2 : 1.9, thick = ribs ? 0.62 : 1.05;
    return Array.from({ length: T }, (_, m) => { const f = 2 * Math.PI * m / T, fur = ribs ? 0.09 * Math.sin(k * 1.4) : (hash(k, m) - 0.35) * 0.34; return [0, 1, 2].map((q) => c[q] + u[q] * (0.7 + Math.sin(f) * (tall + fur)) + o[q] * (Math.cos(f) * (thick + fur) + 0.25)); }); });
  { const n = roll.length, p = roll.flat(2), idx = []; for (let k = 0; k < n; k++) for (let m = 0; m < T; m++) { const a = k * T + m, b = k * T + (m + 1) % T, c = ((k + 1) % n) * T + m, d = ((k + 1) % n) * T + (m + 1) % T; idx.push(a, b, c, b, d, c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); let v = 0; for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [0, 1, 2].map((q) => p.slice(idx[k + q] * 3, idx[k + q] * 3 + 3)); v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } if (v < 0) { for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]; g.setIndex(idx); } g.computeVertexNormals(); parts.push({ geo: g, brim: true }); }
  const ball = (c, s) => { const g = new THREE.IcosahedronGeometry(s, 5), a = g.attributes.position, seen = new Map(), out = [], idx = []; for (let i = 0; i < a.count; i++) { const k = [a.getX(i), a.getY(i), a.getZ(i)].map((v) => v.toFixed(3)).join(); if (!seen.has(k)) { seen.set(k, out.length / 3); const f = 0.92 + 0.16 * hash(out.length, 3); out.push(a.getX(i) * f + c[0], a.getY(i) * f + c[1], a.getZ(i) * f + c[2]); } idx.push(seen.get(k)); } const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); h.setIndex(idx); h.computeVertexNormals(); return h; };
  if (kind === 'santa') { // the tip goes up a little and falls to the side
    const R = r[Math.round(M * 0.62) * N], y = top[1], path = new THREE.CatmullRomCurve3([[0, y - 4.4, C[2]], [side * 0.6, y - 0.6, C[2]], [side * 4, y + 2.1, C[2] - 0.6], [side * 8.6, y + 0.4, C[2] - 0.6], [side * 11.4, y - 4.6, C[2] + 0.2], [side * 12.1, y - 8.6, C[2] + 0.9]].map((q) => new THREE.Vector3(...q))), K = 30, rings = [], frames = path.computeFrenetFrames(K, false);
    for (let k = 0; k <= K; k++) { const t = k / K, c = path.getPointAt(t), w = (R * 0.86) * (1 - t) ** 1.15 * (t < 0.12 ? 0.86 + t * 1.2 : 1) + 0.75, a = frames.normals[k], b = frames.binormals[k]; rings.push(Array.from({ length: 48 }, (_, i) => { const f = 2 * Math.PI * i / 48, z = w * (1 + 0.05 * Math.sin(f * 3 + t * 9) + 0.04 * Math.sin(t * 30) * t); return [c.x + (a.x * Math.cos(f) + b.x * Math.sin(f)) * z, c.y + (a.y * Math.cos(f) + b.y * Math.sin(f)) * z, c.z + (a.z * Math.cos(f) + b.z * Math.sin(f)) * z]; })); }
    parts.push({ geo: loft(rings, [path.getPointAt(0).toArray(), path.getPointAt(1).toArray()]), brim: false }); parts.push({ geo: ball(path.getPointAt(1).toArray(), 2), brim: true });
  } else parts.push({ geo: ball([0, top[1] + 1.4, C[2]], 2.1), brim: true });
  return parts;
}
