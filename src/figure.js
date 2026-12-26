// The body: a clothed adult in several builds and poses, stretched to somebody's own measurements.
// Units: centimetres of the figure. The head keeps its size, so the body is scaled to fit it.
let data;
export const loadBody = () => data ??= fetch('/models/body.bin').then(async (r) => {
  if (!r.ok) throw new Error('body.bin ' + r.status);
  const b = await r.arrayBuffer(), [n, ni, nb, np] = new Uint32Array(b, 0, 4), o1 = 16 + nb * np * 36, o2 = o1 + ni * 2, o3 = o2 + nb * np * n * 12;
  return { n, nb, np, marks: new Float32Array(b, 16, nb * np * 9), tris: new Uint16Array(b.slice(o1, o2)), pos: (k) => Float32Array.from(new Int16Array(b.slice(o2 + k * n * 6, o2 + (k + 1) * n * 6)), (x) => x / 100), field: Float32Array.from(new Int16Array(b.slice(o3, o3 + n * 22)), (x) => x / 1000), skin: (k) => Float32Array.from(new Int16Array(b.slice(o2 + (nb * np + k) * n * 6, o2 + (nb * np + k + 1) * n * 6)), (x) => x / 100) };
}).catch((e) => { data = undefined; throw e; });

export const HEAD = 22.5; // chin to crown of the head model
const REAL = { man: 22.6, woman: 21.6 }; // the same in life, on average
export const TALL = { man: 175, woman: 163 };
// Heights on the trunk, from the shoulder joints (0) to the hip joints (1).
export const LEVELS = [0.12, 0.3, 0.48, 0.66, 0.82, 1, 1.14];
const SEAT = [1, 1, 1, 1, 1.02, 1.05, 1.06]; // the ready-made hips are a little narrow
const NAMES = { chest: 1, waist: 3, hips: 6 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const blend = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const t = smooth(xs[i - 1], xs[i], x); return ys[i - 1] * (1 - t) + ys[i] * t; } return ys[ys.length - 1]; };
/** Around an oval of this width and depth. A trunk is a little squarer than an ellipse. */
export const around = (w, d) => { const a = w / 2, b = d / 2, h = ((a - b) / (a + b)) ** 2; return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h))) * 1.035; };

const marksOf = (D, k) => { const m = D.marks.subarray(k * 9, k * 9 + 9); return { neck: [m[0], m[1], m[2]], shoulderX: m[3], shoulderY: m[4], hipY: m[5], crotchY: m[6], kneeY: m[7], ankleY: m[8] }; };
const index = (D, d) => ((d.sex === 'woman' ? 4 : 0) + +d.build) * D.np;

// Width and depth of the trunk of one ready-made body, and of one leg.
const known = new Map();
function profile(D, k0) {
  if (known.has(k0)) return known.get(k0);
  const p = D.pos(k0), m = marksOf(D, k0), f = D.field, span = m.shoulderY - m.hipY;
  const size = (y, leg) => {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < D.n; i++) { if (f[i * 11 + 4] > 0.12 || f[i * 11 + 5] < 0 || Math.abs(p[i * 3 + 1] - y) > 1.7) continue; const x = p[i * 3], z = p[i * 3 + 2]; if (leg && x < 0.3) continue; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    return { w: b - a, d: d - c, x: (a + b) / 2, z: (c + d) / 2 };
  };
  const r = { marks: m, levels: LEVELS.map((t, i) => { const l = size(m.shoulderY - t * span); return { ...l, w: l.w * SEAT[i], d: l.d * (1 + (SEAT[i] - 1) * 0.6) }; }), thigh: size(m.crotchY - (m.crotchY - m.kneeY) * 0.35, true), calf: size(m.kneeY - (m.kneeY - m.ankleY) * 0.3, true), chin: m.neck[1] + 4.6 };
  known.set(k0, r); return r;
}

// ---- Legs, on the sizes of real people: around the leg in cm, by height (0 the floor, 1 the crotch).
const LONG = 0.96; // the ready-made legs are a little long
const UP = [0.07, 0.12, 0.17, 0.26, 0.36, 0.44, 0.5, 0.57, 0.7, 0.84, 0.95];
const BARE = [25, 23, 24.5, 32, 37.5, 36.5, 37.5, 41, 48, 53, 55];
const DEEP = [1.25, 1.2, 1.14, 1.06, 1.06, 1.08, 1.06, 1.04, 1.03, 1.03, 1.03]; // depth against width
const BACK = [-0.5, -0.4, -0.5, -1.1, -1.3, -0.6, 0.3, 0.6, 0.5, 0.2, 0]; // the calf sits behind the shin, the knee in front
const CLOTH = { trousers: [40, 40, 40.5, 42, 43.5, 44.5, 45.5, 47.5, 52, 56, 57.5], slim: [29, 28, 29, 35, 40, 39.5, 40.5, 44, 51, 55.5, 57.5], wide: [60, 60, 59, 57, 55, 54, 54, 54.5, 56, 58, 58.5], shorts: [41, 41, 41, 45, 48, 50, 52, 54, 56.5, 58, 58.5] };
const FULL = { man: [0.92, 1, 1.07, 1.15], woman: [0.92, 0.99, 1.05, 1.16] };
const legSize = (d, tall, u, cloth, S = {}) => {
  const k = FULL[d.sex][+d.build] * (0.35 + 0.65 * tall / TALL[d.sex]) * (d.sex === 'woman' ? 0.95 + 0.07 * smooth(0.5, 0.85, u) : 1), own = u > 0.62 ? S.t || 1 : u > 0.42 ? (S.c || 1) + ((S.t || 1) - (S.c || 1)) * smooth(0.42, 0.62, u) : S.c || 1, base = blend(UP, cloth ? CLOTH[cloth] || CLOTH.trousers : BARE, u);
  return base * k * (1 + (own - 1) * smooth(0.1, 0.3, u));
};

/** The measurements this body has when nothing is entered, in real centimetres. */
export function natural(D, d) {
  const q = profile(D, index(D, d)), tall = d.size?.height || TALL[d.sex], s = scaleOf(q, d, tall);
  const cm = (v) => v * s.body / s.unit;
  return { height: tall, chest: cm(around(q.levels[1].w, q.levels[1].d)), waist: cm(around(q.levels[3].w, q.levels[3].d)), hips: cm(around(q.levels[6].w, q.levels[6].d)), leg: cm(q.marks.crotchY * LONG), hip: cm(q.marks.crotchY * LONG + (q.marks.hipY - q.marks.crotchY) * (q.chin - q.marks.crotchY * LONG) / (q.chin - q.marks.crotchY)), shoulders: cm(q.marks.shoulderX * 2), levels: q.levels.map((l) => ({ w: cm(l.w), d: cm(l.d) })), thigh: legSize(d, tall, 0.78, 'trousers') / Math.PI * 0.985, calf: legSize(d, tall, 0.4, 'trousers') / Math.PI * 0.965 };
}
function scaleOf(q, d, tall) { const unit = HEAD / (REAL[d.sex] * (0.5 + 0.5 * tall / TALL[d.sex])); return { unit, body: (tall * unit - HEAD) / q.chin }; } // unit: figure cm for one real cm

export const TOPS = { long: ['Long sleeves', 0], tee: ['T-shirt', 3.7], tank: ['Sleeveless', 5.5] };
export const BOTTOMS = { trousers: ['Trousers'], slim: ['Slim'], wide: ['Wide'], shorts: ['Shorts'], skirt: ['Skirt'], maxi: ['Long skirt'], saree: ['Saree'], dhoti: ['Dhoti (mundu)'], robe: ['Classic robe'] };
/** Colours that belong to wrapped clothes, set when they are chosen. */
export const CLOTHS = { saree: { trousers: '#8e1f3f', shirt: '#1d4f49', trim: '#d4a94a' }, dhoti: { trousers: '#f3eee0', trim: '#c9a24a' }, robe: { trousers: '#ece7da', shirt: '#ece7da', trim: '#ece7da' } };
export const SHOES = { shoes: ['Shoes'], sneakers: ['Sneakers'], boots: ['Boots'], heels: ['Heels'], none: ['Barefoot'] };

function normals(p, tris, n) {
  const o = new Float32Array(n * 3);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k] * 3, b = tris[k + 1] * 3, c = tris[k + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { o[i] += x; o[i + 1] += y; o[i + 2] += z; }
  }
  for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(o[i], o[i + 1], o[i + 2]) || 1; o[i] /= l; o[i + 1] /= l; o[i + 2] /= l; }
  return o;
}
// A closed tube through rings of points; ends are shut. Turned the right way round by its volume.
function tube(rings, kind) {
  const n = rings[0].length, P = rings.flat(2), T = [], K = [];
  rings.forEach((r, j) => r.forEach((q, i) => K.push(typeof kind === 'function' ? kind(q, j) : kind)));
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; T.push(a, a + n, b, b, a + n, b + n); }
  for (const j of [0, rings.length - 1]) { const c = P.length / 3, r = rings[j]; P.push(...[0, 1, 2].map((k) => r.reduce((s, q) => s + q[k], 0) / n)); K.push(K[j * n]); for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; T.push(...(j ? [c, b, a] : [c, a, b])); } }
  let v = 0; const at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  for (let k = 0; k < T.length; k += 3) { const [a, b, c] = [at(T[k]), at(T[k + 1]), at(T[k + 2])]; v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (v < 0) for (let k = 0; k < T.length; k += 3) [T[k + 1], T[k + 2]] = [T[k + 2], T[k + 1]];
  return { P, T, K };
}
const line = (us, vs, u) => { for (let i = 1; i < us.length; i++) if (u <= us[i]) return vs[i - 1] + (vs[i] - vs[i - 1]) * (u - us[i - 1]) / (us[i] - us[i - 1]); return vs[vs.length - 1]; };
const LAST = { // half width and height along the shoe, in centimetres for a shoe of normal size
  shoes: { half: [1.8, 3, 3.7, 4, 5, 4.7, 3.3, 0.6], high: [6.2, 9, 10.2, 9.8, 7.4, 5.4, 4.4, 3.6, 1.6], sole: 1 },
  sneakers: { half: [2.6, 3.7, 4.3, 4.6, 5.5, 5.4, 4.4, 2.6], high: [8.2, 10.6, 11.4, 10.8, 8.6, 6.8, 6, 5.2, 3.8], sole: 2.6 },
  boots: { half: [2.4, 3.6, 4.4, 4.5, 5.3, 5, 3.7, 1.9], high: [9.6, 11, 11.8, 11.2, 8.6, 6.2, 5.2, 4.4, 2.8], sole: 2, shaft: 24 },
  heels: { half: [1.7, 2.7, 3.1, 3.2, 4.1, 3.6, 2.2, 0.7], high: [4.6, 6, 5.6, 4.2, 3.8, 3.4, 3, 2.6, 1.5], sole: 0.5, lift: 5.5 },
};
function footwear(heel, toe, ankle, style, leg) {
  const L = LAST[style] || LAST.shoes, d = [toe[0] - heel[0], toe[2] - heel[2]], long = Math.hypot(...d), dir = [d[0] / long, d[1] / long], side = [dir[1], -dir[0]], A = 34, B = 40, size = long / 29, rings = [], lift = (L.lift || 0) * size, up = (u) => lift * (1 - smooth(0.12, 0.66, u));
  for (let a = 0; a <= A; a++) {
    const u = 0.5 - 0.5 * Math.cos(Math.PI * a / A), half = line([0, .06, .2, .45, .68, .85, .95, 1], L.half, u) * size, high = line([0, .06, .2, .33, .5, .7, .88, .96, 1], L.high, u) * size, m = 2.4 * size, ring = [];
    for (let b = 0; b < B; b++) {
      const t = 2 * Math.PI * b / B, cx = Math.cos(t), cy = Math.sin(t), e = cy < 0 ? 0.72 : 0.92, X = Math.sign(cx) * Math.abs(cx) ** e, Y = Math.sign(cy) * Math.abs(cy) ** e, low = lift ? 0.9 * size : m, h = Y > 0 ? low + Y * Math.max(0.6, high - low) : low + Y * low, w = X * half * (1 - 0.32 * Math.max(Y, 0) ** 2) * (h < L.sole * size && style === 'sneakers' ? 1.05 : 1);
      ring.push([heel[0] + dir[0] * u * long + side[0] * w, h + up(u), heel[2] + dir[1] * u * long + side[1] * w]);
    }
    rings.push(ring);
  }
  const parts = [tube(rings, (q, j) => (q[1] - up(0.5 - 0.5 * Math.cos(Math.PI * j / A)) < L.sole * size ? -2 : -1))];
  const round = (c, rx, rz, y) => Array.from({ length: 28 }, (_, i) => { const t = 2 * Math.PI * i / 28; return [c[0] + Math.cos(t) * rx, y, c[1] + Math.sin(t) * rz]; });
  if (lift) { const c = [heel[0] + dir[0] * long * 0.09, heel[2] + dir[1] * long * 0.09]; parts.push(tube([[0, 0.62], [0.35, 0.6], [1.5, 0.62], [lift * 0.7, 1.15], [lift + 0.9 * size, 2.1]].map(([y, r]) => round(c, r * size, r * size, y)), -2)); }
  if (L.shaft) { // one smooth tube, wide enough for the leg at every height
    const ys = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => 5 * size + t * (L.shaft * size - 5 * size)), g = ys.map(leg), a = g[1], b = g[ys.length - 1], mid = (t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    const need = (k, r) => Math.max(...g.slice(1).map((q, i) => q[r] + Math.abs(q[k] - mid((i + 0.0) / (ys.length - 2))[k]))) + 0.9, rx = need('x', 'rx'), rz = need('z', 'rz');
    parts.push(tube(ys.map((y, i) => { const c = mid(Math.max(0, (i - 1) / (ys.length - 2))), k = 0.95 + 0.05 * i / 5; return round([c.x, c.z], rx * k, rz * k, y); }), -1));
  }
  return { parts, lift };
}

// Smooth random hills, and folds made from them.
const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, z) {
  const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z), u = x - a, v = y - b, w = z - c, U = u * u * (3 - 2 * u), V = v * v * (3 - 2 * v), W = w * w * (3 - 2 * w), m = (p, q, t) => p + (q - p) * t;
  return m(m(m(hash(a, b, c), hash(a + 1, b, c), U), m(hash(a, b + 1, c), hash(a + 1, b + 1, c), U), V), m(m(hash(a, b, c + 1), hash(a + 1, b, c + 1), U), m(hash(a, b + 1, c + 1), hash(a + 1, b + 1, c + 1), U), V), W);
}
const ridge = (n) => { const r = 1 - Math.abs(2 * n - 1); return r * r; }; // soft cloth between narrow raised folds
/** Height of the folds in cm. x, y, z: place on the resting body in decimetres; w: height above the ankle; s: way along the arm. */
function folds(x, y, z, top, arm, s, w, kneeUp) {
  const near = (a, b, r) => Math.exp(-(((a - b) / r) ** 2)), warp = noise(x * 0.9 + 7, y * 0.9, z * 0.9) * 1.6;
  if (arm > 0.5) return 0.42 * (near(s, -2.5, 0.75) + 0.28) * ridge(noise(s * 2.1 + warp, z * 0.9 + 3, y * 0.35)) + 0.2 * near(s, -4.7, 0.8) * ridge(noise(s * 1.7, z * 1.4, 5));
  if (top) {
    const ax = Math.abs(x), side = near(ax, 1.55, 0.55);
    return 0.4 * near(y, 1.5, 0.75) * ridge(noise(x * 0.55 + 2, y * 2.1 + warp + ax * 0.6, z * 0.5)) + 0.34 * (near(ax, 1.5, 0.5) * near(y, 3.7, 1)) * ridge(noise(ax * 1.1, (y - ax * 1.1) * 1.9 + warp, z * 0.6 + 9)) + 0.3 * (1 - near(y, 5.4, 1.4)) * ridge(noise(x * 1.25 + warp * 0.5, y * 0.32, z * 1.25)) + 0.12 * side * ridge(noise(x * 2, y * 2.4, z * 2));
  }
  const back = z < -0.2 ? 1.25 : 1;
  return 0.46 * near(w, kneeUp - 0.15, 0.75) * back * ridge(noise(x * 0.7, w * 2 + warp, z * 0.8 + 4)) + 0.5 * near(w, 0.35, 0.75) * ridge(noise(x * 0.6 + 11, w * 2.3 + warp, z * 0.6)) + 0.4 * near(w, 7.7, 0.95) * ridge(noise(Math.abs(x) * 1.1, (w + Math.abs(x) * 0.9) * 1.8 + warp, z * 0.7)) + 0.16 * ridge(noise(x * 1.5 + warp * 0.4, w * 0.4, z * 1.5));
}
/** Muscles of the arm in cm for strength 1. s: way along the arm (elbow -2.6, wrist 0); nz: how much the skin faces forward; no: how much it faces out. */
export const ARMS = ['Natural', 'Toned', 'Strong'];
function muscle(s, nz, no) {
  const near = (a, b, r) => Math.exp(-(((a - b) / r) ** 2)), front = Math.max(0, nz), back = Math.max(0, -nz), out = Math.max(0, no), side = (1 - Math.min(1, Math.abs(nz) * 1.6)) ** 2;
  const fore = near(s, -2, s > -2 ? 0.85 : 0.5); // full below the elbow, thin towards the wrist
  return 1.35 * near(s, -3.72, 0.6) * front ** 1.3 + 1.05 * near(s, -4, 0.7) * back ** 1.1 + 1.05 * near(s, -5.05, 0.6) * out - 0.2 * near(s, -4.42, 0.18) * out - 0.36 * near(s, -3.8, 0.55) * side + 0.3 * near(s, -3.9, 1.1)
    + 0.62 * fore * (0.45 + 0.55 * Math.abs(no)) - 0.22 * near(s, -1.7, 0.6) * side - 0.1 * near(s, -2.75, 0.2) * front;
}
/** Four triangles for each one, rounded, with the folds of the cloth pressed in. */
function refine(D, p, shown, nb, body, o) {
  const f = D.field, base = []; for (let k = 0; k < D.tris.length; k += 3) if (D.tris[k] < nb) base.push(D.tris[k], D.tris[k + 1], D.tris[k + 2]);
  const no = normals(p, base, D.n), P = Array.from(p.subarray(0, nb * 3)), F = [], A = [], arm = [], bare = [], along = [], T = [], mid = new Map();
  for (let i = 0; i < nb; i++) { for (let k = 0; k < 4; k++) F.push(k === 1 ? o.reach(i) : f[i * 11 + k]); A.push(f[i * 11 + 8], f[i * 11 + 9], f[i * 11 + 10], f[i * 11 + 7]); arm.push(f[i * 11 + 4]); bare.push(shown[i]); along.push(f[i * 11 + 1]); }
  const half = (a, b) => {
    const key = a < b ? a * 65536 + b : b * 65536 + a; let m = mid.get(key); if (m !== undefined) return m; m = P.length / 3; mid.set(key, m);
    const c = [0, 1, 2].map((k) => (p[a * 3 + k] + p[b * 3 + k]) / 2), pull = (i) => { let q = 0; for (let k = 0; k < 3; k++) q += (c[k] - p[i * 3 + k]) * no[i * 3 + k]; return q; }, qa = pull(a), qb = pull(b);
    for (let k = 0; k < 3; k++) P.push(c[k] - 0.5 * 0.7 * (qa * no[a * 3 + k] + qb * no[b * 3 + k]));
    for (let k = 0; k < 4; k++) { F.push((F[a * 4 + k] + F[b * 4 + k]) / 2); } for (let k = 0; k < 4; k++) A.push((A[a * 4 + k] + A[b * 4 + k]) / 2); arm.push((arm[a] + arm[b]) / 2); bare.push((bare[a] + bare[b]) / 2); along.push((along[a] + along[b]) / 2); return m;
  };
  for (let k = 0; k < base.length; k += 3) { const [a, b, c] = [base[k], base[k + 1], base[k + 2]], x = half(a, b), y = half(b, c), z = half(c, a); T.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  const n = P.length / 3, nn = normals(P, T, n);
  for (let i = 0; i < n; i++) { const c = 1 - Math.min(1, bare[i] * 1.6); if (c <= 0) continue; const w = F[i * 4 + 3], h = folds(A[i * 4], A[i * 4 + 1], A[i * 4 + 2], F[i * 4] > 0, arm[i], F[i * 4 + 1], w, o.kneeUp) * c * body; for (let k = 0; k < 3; k++) P[i * 3 + k] += nn[i * 3 + k] * h; }
  if (o.arms) { // muscles, worked out on the resting arm so that they stay in place in every pose
    const rest = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rest[i * 3 + k] = A[i * 4 + k];
    const rn = normals(rest, T, n), now = normals(P, T, n);
    for (let i = 0; i < n; i++) { const on = smooth(0.3, 0.75, arm[i]); if (!on || along[i] > 0) continue; const h = muscle(along[i], rn[i * 3 + 2], (rn[i * 3] * (Math.sign(rest[i * 3]) || 1) + rn[i * 3 + 1]) * 0.707) * o.arms * on * body * (0.75 + 0.25 * Math.min(1, bare[i])); for (let k = 0; k < 3; k++) P[i * 3 + k] += now[i * 3 + k] * h; }
  }
  return { P, F, A, T, K: new Array(n).fill(1), n, arm, along };
}
const lineOf = (slices) => (side, u) => { const s = slices[side], q = Math.max(0, Math.min(s.length - 1.001, u * (s.length - 1))), i = q | 0, t = q - i, r = {}; for (const k in s[i]) r[k] = s[i][k] * (1 - t) + s[i + 1][k] * t; return r; };

/** The free end of a saree (or a robe): spread at the waist, gathered over the left shoulder, hanging down the back. */
function sash(fine, nb, P, o) {
  const X0 = -34, DX = 1.5, NX = 46, Y0 = o.low, DY = 1.8, NY = 90, front = new Float32Array(NX * NY).fill(-99), back = new Float32Array(NX * NY).fill(99), top = new Float32Array(NX).fill(-99), topZ = new Float32Array(NX);
  const put = (x, y, z) => { const i = Math.round((x - X0) / DX), j = Math.round((y - Y0) / DY); if (i < 0 || i >= NX || j < 0 || j >= NY) return; const k = j * NX + i; front[k] = Math.max(front[k], z); back[k] = Math.min(back[k], z); if (y > top[i]) { top[i] = y; topZ[i] = z; } };
  for (let i = 0; i < P.length / 3; i++) { if (i < fine.n && (fine.arm[i] > 0.62 || fine.F[i * 4 + 2] > 0)) continue; put(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
  // Close gaps, then even out, so the cloth bridges hollows instead of following them.
  for (const [g, none, best] of [[front, -99, Math.max], [back, 99, Math.min]]) {
    for (let t = 0; t < 6; t++) { const c = g.slice(); for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) if (c[j * NX + i] === none) { let v = none; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x >= 0 && x < NX && y >= 0 && y < NY) v = best(v, c[y * NX + x]); } g[j * NX + i] = v; } }
    for (let t = 0; t < 5; t++) { const c = g.slice(); for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) { const m = (c[j * NX + i - 1] + c[j * NX + i + 1] + c[(j - 1) * NX + i] + c[(j + 1) * NX + i]) / 4; if (Math.abs(m) < 60) g[j * NX + i] = best(c[j * NX + i], m); } }
  }
  const read = (g, x, y) => { const a = Math.min(NX - 1.01, Math.max(0, (x - X0) / DX)), b = Math.min(NY - 1.01, Math.max(0, (y - Y0) / DY)), i = a | 0, j = b | 0, u = a - i, v = b - j, q = (k) => (Math.abs(g[k]) > 60 ? 0 : g[k]); return (q(j * NX + i) * (1 - u) + q(j * NX + i + 1) * u) * (1 - v) + (q((j + 1) * NX + i) * (1 - u) + q((j + 1) * NX + i + 1) * u) * v; };
  const peak = (x) => { const a = Math.min(NX - 1.01, Math.max(0, (x - X0) / DX)), i = a | 0, u = a - i; return top[i] * (1 - u) + top[i + 1] * u; };
  const V = 30, U = 96, S = o.shoulder, B = o.body, rows = [], end = o.robe ? o.low + (o.yw - o.low) * 0.45 : o.low + (o.yw - o.low) * 0.32, start = o.yw - 3 * B, hip = S * 0.98;
  for (let v = 0; v <= V; v++) {
    const q = v / V, x0 = -hip + q * hip * (o.robe ? 1.75 : 1.65), x1 = S * (0.2 + 0.64 * q), x2 = S * (o.robe ? -0.45 + 1.4 * q : -0.12 + 1.12 * q), high = peak(x1), line = [];
    for (let k = 0; k <= 34; k++) { const t = k / 34, y = start + (high - 3.2 * B - start) * t, x = x0 + (x1 - x0) * (t * 0.75 + 0.25 * t * t); line.push([x, y, read(front, x, y)]); }
    const a = line[line.length - 1], yb = high - 3.2 * B, zb = read(back, x1, yb);
    for (let k = 1; k < 14; k++) { const h = Math.PI * k / 14; line.push([x1, yb + Math.sin(h) * 3.9 * B, (a[2] + zb) / 2 + Math.cos(h) * (a[2] - zb) / 2]); }
    let hang = zb; for (let k = 0; k <= 46; k++) { const t = k / 46, y = yb + (end - yb) * t, x = x1 + (x2 - x1) * smooth(0, 0.8, t); hang = Math.min(hang + 0.12, read(back, x, y)); line.push([x, y, hang]); }
    // Even steps along the strip.
    const len = [0]; for (let k = 1; k < line.length; k++) len.push(len[k - 1] + Math.hypot(...[0, 1, 2].map((d) => line[k][d] - line[k - 1][d]))); const row = []; let k = 1;
    for (let u = 0; u <= U; u++) { const w = len[len.length - 1] * u / U; while (k < line.length - 1 && len[k] < w) k++; const t = (w - len[k - 1]) / (len[k] - len[k - 1] || 1); row.push([0, 1, 2].map((d) => line[k - 1][d] + (line[k][d] - line[k - 1][d]) * t)); }
    rows.push(row);
  }
  // Which way is out, then folds and thickness.
  const P2 = [], T = [], K = [], F = [], id = (s, v, u) => s * (V + 1) * (U + 1) + v * (U + 1) + u, out = [];
  for (let v = 0; v <= V; v++) for (let u = 0; u <= U; u++) { const a = rows[Math.max(0, v - 1)][u], b = rows[Math.min(V, v + 1)][u], c = rows[v][Math.max(0, u - 1)], d = rows[v][Math.min(U, u + 1)], e = [0, 1, 2].map((k) => b[k] - a[k]), g = [0, 1, 2].map((k) => d[k] - c[k]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = Math.hypot(...n) || 1; out.push(n.map((x) => x / l)); }
  for (const s of [1, 0]) for (let v = 0; v <= V; v++) for (let u = 0; u <= U; u++) {
    const t = u / U, r = rows[v][u], n = out[v * (U + 1) + u], tight = Math.exp(-(((t - 0.42) / 0.2) ** 2)), fold = (0.35 + 0.55 * tight) * Math.abs(Math.sin(v / V * Math.PI * (o.robe ? 7 : 6))) ** 0.8 * smooth(0, 0.08, t), h = (0.55 + fold + (s ? 0.5 : 0)) * B, k3 = Math.min(v, V - v) / V;
    P2.push(r[0] + n[0] * h, r[1] + n[1] * h, r[2] + n[2] * h); K.push(-3); F.push(Math.min(k3 * (1 - 0.4 * tight) * S * 2.6, (1 - t) * 90) / B, v / V, t, 2);
  }
  const quad = (a, b, c, d) => T.push(a, b, c, a, c, d);
  for (let v = 0; v < V; v++) for (let u = 0; u < U; u++) { quad(id(0, v, u), id(0, v + 1, u), id(0, v + 1, u + 1), id(0, v, u + 1)); quad(id(1, v, u), id(1, v, u + 1), id(1, v + 1, u + 1), id(1, v + 1, u)); }
  for (let u = 0; u < U; u++) { quad(id(0, 0, u), id(0, 0, u + 1), id(1, 0, u + 1), id(1, 0, u)); quad(id(0, V, u), id(1, V, u), id(1, V, u + 1), id(0, V, u + 1)); }
  for (let v = 0; v < V; v++) { quad(id(0, v, 0), id(1, v, 0), id(1, v + 1, 0), id(0, v + 1, 0)); quad(id(0, v, U), id(0, v + 1, U), id(1, v + 1, U), id(1, v, U)); }
  let vol = 0; const at = (i) => [P2[i * 3], P2[i * 3 + 1], P2[i * 3 + 2]]; for (let k = 0; k < T.length; k += 3) { const [a, b, c] = [at(T[k]), at(T[k + 1]), at(T[k + 2])]; vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (vol < 0) for (let k = 0; k < T.length; k += 3) [T[k + 1], T[k + 2]] = [T[k + 2], T[k + 1]];
  return { P: P2, T, K, F };
}

/** The finished body: points, landmarks and scale. */
export function shapeBody(D, d) {
  const k0 = index(D, d), q = profile(D, k0), k = k0 + +d.pose, p = D.pos(k), under = D.skin(k), m = marksOf(D, k), f = D.field, S = d.size || {}, tall = S.height || TALL[d.sex], { unit, body } = scaleOf(q, d, tall), own = natural(D, d);
  // How much wider and deeper than the ready-made body, level by level.
  const kw = LEVELS.map((_, i) => S.levels ? S.levels[i].w / own.levels[i].w : 1), kd = LEVELS.map((_, i) => S.levels ? S.levels[i].d / own.levels[i].d : 1);
  const want = Object.entries(NAMES).map(([name, at]) => S[name] ? S[name] / around(own.levels[at].w * kw[at], own.levels[at].d * kd[at]) : 1);
  if (want.some((r) => r !== 1)) LEVELS.forEach((t, i) => { const r = blend([0, LEVELS[1], LEVELS[3], LEVELS[6]], [1 + (want[0] - 1) * 0.5, ...want], t); kw[i] *= r; kd[i] *= r; });
  for (const [a, e] of [[kw, 1], [kd, 0.6]]) a.forEach((v, i) => { a[i] = Math.min(2.2, Math.max(0.6, v)) * (1 + (SEAT[i] - 1) * e); });
  const wide = S.shoulders ? Math.min(1.4, Math.max(0.75, S.shoulders / own.shoulders)) : 1 + (kw[1] - 1) * 0.4;
  const thigh = Math.min(2, Math.max(0.6, S.thigh ? S.thigh / own.thigh : kw[6])), calf = Math.min(1.7, Math.max(0.65, S.calf ? S.calf / own.calf : 1 + (kw[6] - 1) * 0.4));
  // Legs and trunk share the height below the chin.
  const legs = S.leg ? Math.min(1.25, Math.max(0.78, S.leg / own.leg)) * LONG : LONG, trunk = (q.chin - m.crotchY * legs) / (q.chin - m.crotchY), Y = (y) => y < m.crotchY ? y * legs : m.crotchY * legs + (y - m.crotchY) * trunk;
  const span = m.shoulderY - m.hipY, xs = [-0.25, ...LEVELS], ws = [1, ...kw], ds = [1, ...kd], sx = m.shoulderX * (wide - 1), sy = Y(m.shoulderY) - m.shoulderY;
  // Middle of the leg at every height.
  const mid = Array.from({ length: 24 }, () => [0, 0, 0]); for (let i = 0; i < D.n; i++) { const y = p[i * 3 + 1]; if (y < m.crotchY && f[i * 11 + 4] < 0.12) { const c = mid[Math.min(23, y / m.crotchY * 24 | 0)]; c[0] += Math.abs(p[i * 3]); c[1] += p[i * 3 + 2]; c[2]++; } }
  const legAt = (y) => { const t = Math.min(22.99, Math.max(0, y / m.crotchY * 24 - 0.5)), i = t | 0, a = mid[i], b = mid[i + 1], u = t - i, g = (k) => (a[k] / (a[2] || 1)) * (1 - u) + (b[k] / (b[2] || 1)) * u; return [g(0), g(1)]; };
  const zc = q.levels[4].z, hipW = kw[6], hipD = kd[6];
  for (const L of [under, p]) for (let i = 0; i < D.n; i++) {
    const x = L[i * 3], y = L[i * 3 + 1], z = L[i * 3 + 2], arm = smooth(0.05, 0.75, f[i * 11 + 4]), side = Math.sign(x) || 1;
    let X, Z;
    if (f[i * 11 + 5] < 0) { X = x + side * legAt(y)[0] * (hipW - 1) * 0.6; Z = z; } // shoes keep their size
    else if (y >= m.crotchY) { const t = (m.shoulderY - y) / span, a = blend(xs, ws, t), b = blend(xs, ds, t); X = x * a; Z = zc + (z - zc) * b; }
    else {
      const [cx, cz] = legAt(y), up = y / m.crotchY, shift = 0.6 + 0.4 * smooth(0.6, 1, up), r = 1 + (hipW - 1) * smooth(0.8, 1, up), r2 = r + (hipD - hipW) * smooth(0.8, 1, up);
      const Cx = side * cx * (1 + (hipW - 1) * shift), Cz = zc + (cz - zc) * (1 + (hipD - 1) * smooth(0.7, 1, up)); X = Cx + (x - side * cx) * r; Z = Cz + (z - cz) * r2;
    }
    L[i * 3] = (X + (x + side * sx - X) * arm) * body; L[i * 3 + 1] = (Y(y) + (y + sy - Y(y)) * arm) * body; L[i * 3 + 2] = (Z + (z - Z) * arm) * body;
  }
  // ---- Clothes
  const top = TOPS[d.top] ? d.top : 'long', bottom = BOTTOMS[d.bottom] ? d.bottom : 'trousers', cut = S.sleeve ?? TOPS[top][1], wrapped = ['saree', 'dhoti', 'robe'].includes(bottom), bareLegs = wrapped || bottom === 'skirt' || bottom === 'maxi';
  const kneeUp = (m.kneeY - m.ankleY) / 10, hem = bareLegs ? 7.2 : bottom === 'shorts' ? kneeUp + 0.7 : 0;
  // Every slice of each leg gets its size, the skin and the cloth over it each on their own.
  const cy = Y(m.crotchY) * body, R = 34, more = { t: thigh, c: calf }, cloth = bareLegs ? 'slim' : bottom, barefoot = d.footwear === 'none';
  const cut3 = (L) => [1, -1].map((side) => {
    const box = Array.from({ length: R + 1 }, () => [1e9, -1e9, 1e9, -1e9]);
    for (let k = 0; k < D.tris.length; k += 3) for (let e = 0; e < 3; e++) {
      const a = D.tris[k + e], b = D.tris[k + (e + 1) % 3]; if (f[a * 11 + 4] > 0.1 || f[b * 11 + 4] > 0.1 || f[a * 11 + 5] < 0) continue;
      const ya = L[a * 3 + 1] / cy * R, yb = L[b * 3 + 1] / cy * R, lo = Math.ceil(Math.min(ya, yb)), hi = Math.min(R, Math.floor(Math.max(ya, yb)));
      for (let q = Math.max(0, lo); q <= hi; q++) { const t = ya === yb ? 0 : (q - ya) / (yb - ya), x = L[a * 3] + (L[b * 3] - L[a * 3]) * t, z = L[a * 3 + 2] + (L[b * 3 + 2] - L[a * 3 + 2]) * t; if (x * side < 0) continue; const s = box[q]; s[0] = Math.min(s[0], x); s[1] = Math.max(s[1], x); s[2] = Math.min(s[2], z); s[3] = Math.max(s[3], z); }
    }
    const from = Math.ceil(0.15 * R); // below that the foot begins
    for (let q = 0; q < from; q++) box[q] = box[from]; for (let q = 1; q <= R; q++) if (box[q][1] < box[q][0]) box[q] = box[q - 1];
    return box.map(([a, b, c, e]) => ({ x: (a + b) / 2, z: (c + e) / 2, w: b - a, d: e - c }));
  });
  for (const L of [under, p]) {
    const bare = L === under, dwn = lineOf(cut3(L));
    for (let i = 0; i < D.n; i++) {
      const y = L[i * 3 + 1], u = y / cy; if (f[i * 11 + 5] < 0 || f[i * 11 + 4] > 0.1 || u > 1.03) continue;
      const s = dwn(L[i * 3] >= 0 ? 0 : 1, u), w = f[i * 11 + 3], on = (1 - smooth(0.86, 1.03, u)) * (bare && barefoot ? smooth(0.1, 0.17, u) : 1), v = Math.max(0.07, u);
      const g = legSize(d, tall, v, bare ? null : cloth, more) * unit, ratio = 1 + (blend(UP, DEEP, v) - 1) * (bare ? 1 : 0.4), W = 2 * g / Math.PI / (1 + ratio) * 0.99, dp = W * ratio, side = s.x >= 0 ? 1 : -1;
      const cx = side * Math.max(Math.abs(s.x), W / 2 + 0.2), nx = cx + (L[i * 3] - s.x) * W / s.w, nz = s.z + (L[i * 3 + 2] - s.z) * dp / s.d;
      L[i * 3] += (nx - L[i * 3]) * on; L[i * 3 + 2] += (nz - L[i * 3 + 2]) * on;
      // Feet go into the shoes.
      const t = bare ? (barefoot ? 0 : smooth(0.1, -0.1, w)) : smooth(-0.24, -0.34, w), tuck = bare ? (d.footwear === 'heels' ? 0.93 : 0.62) : barefoot ? 0.12 : 0.35; if (t) { L[i * 3] += (cx - L[i * 3]) * t * tuck; L[i * 3 + 2] += (s.z - L[i * 3 + 2]) * t * (tuck + 0.1); const end = bare ? Math.max(m.ankleY * LONG * body - (d.footwear === 'heels' ? 8.5 : 6.5) * body, 0.6) : (m.ankleY * LONG - 3.1) * body; L[i * 3 + 1] += (end + (y - m.ankleY * LONG * body) * 0.12 - y) * t; }
    }
  }
  // Skin where it is bare, cloth elsewhere. A sleeveless top ends at the shoulder, all round the arm.
  const reach = (i) => top === 'tank' && f[i * 11 + 5] > 0 ? Math.min(Math.abs(f[i * 11 + 8]) - 1.62, (f[i * 11 + 4] - 0.06) * 4) - cut : f[i * 11 + 1];
  const shown = new Float32Array(D.n);
  for (let i = 0; i < D.n; i++) {
    const w = f[i * 11 + 3], b = shown[i] = f[i * 11 + 5] < 0 ? 0 : Math.max(smooth(-0.05, 0.03, reach(i) + cut), smooth(-0.04, 0.04, f[i * 11 + 2]), hem ? smooth(-0.05, 0.03, hem - w) * (w < 9 ? 1 : 0) : 0, barefoot ? smooth(-0.3, -0.36, w) : 0);
    if (b) for (let k = 0; k < 3; k++) p[i * 3 + k] += (under[i * 3 + k] - p[i * 3 + k]) * b;
  }
  // The body itself without its ready-made shoes; new parts are added behind it.
  const first = D.field.findIndex((v, i) => i % 11 === 5 && v < 0), nb = (first - 5) / 11, fine = refine(D, p, shown, nb, body, { cut, hem, kneeUp, reach, arms: ([0, 1.1, 2][+d.arms] || 0) * (d.sex === 'woman' ? 0.7 : 1) }), P = fine.P, F = fine.F, K = fine.K, T = fine.T, A = fine.A;
  // A longer top, such as a jacket: its hem lies lower than the ready-made one and stands off a little.
  if (d.long && !bareLegs) {
    const at = Math.max(Y(m.shoulderY - d.long * (m.shoulderY - m.hipY)), Y(m.crotchY) + 1.2) * body; let old = 0, c = 0; for (let i = 0; i < fine.n; i++) if (fine.arm[i] < 0.1 && Math.abs(F[i * 4]) < 0.07) { old += P[i * 3 + 1]; c++; } old /= c || 1;
    if (at < old - 1.2 * body) { const N = normals(P, T, fine.n);
      for (let i = 0; i < fine.n; i++) { const y = P[i * 3 + 1]; if (fine.arm[i] > 0.1 || F[i * 4] < -4 || y > old + 14 * body) continue; F[i * 4] = Math.max(F[i * 4] > 0 ? F[i * 4] : -9, (y - at) / body / 10); const out = 1.15 * body * smooth(at - 0.15 * body, at + 0.25 * body, y) * smooth(old + 7 * body, old - 0.5 * body, y), l = Math.hypot(N[i * 3], N[i * 3 + 2]) || 1; P[i * 3] += N[i * 3] / l * out; P[i * 3 + 2] += N[i * 3 + 2] / l * out; } }
  }
  const add = (g) => { const o = P.length / 3; for (const v of g.P) P.push(v); g.K.forEach((v, i) => { K.push(v); for (let k = 0; k < 4; k++) F.push(g.F ? g.F[i * 4 + k] ?? 0 : 0); for (let k = 0; k < 4; k++) A.push(g.A ? g.A[i * 4 + k] : 0); }); for (const v of g.T) T.push(v + o); };
  const lattice = (D.n - nb) / 2, made = [], ringMid = (s, a) => { const c = [0, 0, 0]; for (let b = 0; b < 36; b++) for (let k = 0; k < 3; k++) c[k] += p[(nb + s * lattice + a * 36 + b) * 3 + k] / 36; return c; };
  for (const s of [0, 1]) {
    const heel = ringMid(s, 0), toe = ringMid(s, 30), sign = Math.sign(heel[0]) || 1, leg = (y) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i < nb; i++) if (f[i * 11 + 4] < 0.1 && Math.sign(p[i * 3]) === sign && Math.abs(p[i * 3 + 1] - Math.max(y, m.ankleY * body + 1.5)) < 1.6) { a = Math.min(a, p[i * 3]); b = Math.max(b, p[i * 3]); c = Math.min(c, p[i * 3 + 2]); e = Math.max(e, p[i * 3 + 2]); } return { x: (a + b) / 2, z: (c + e) / 2, rx: (b - a) / 2, rz: (e - c) / 2 }; };
    made.push(footwear(heel, toe, 0, barefoot ? 'shoes' : d.footwear, leg));
  }
  const lift = made[0].lift; for (let i = 1; i < fine.n * 3; i += 3) P[i] += lift;
  if (bareLegs) {
    let yw = 0, c = 0; for (let i = 0; i < nb; i++) if (Math.abs(f[i * 11]) < 0.07 && f[i * 11 + 4] < 0.1) { yw += p[i * 3 + 1] + lift; c++; } yw = yw / c + 1.3;
    const low = wrapped ? (barefoot ? 4.6 : 4.2) * body + lift * 0.6 + (bottom === 'dhoti' ? 2 : 0) : (bottom === 'maxi' ? Y(m.ankleY) + 5 : Y(m.kneeY) + 5) * body + lift, rings = [], R = wrapped ? 44 : 22, N = wrapped ? 220 : 96, field = [], need = new Float32Array(72), full = bottom === 'saree' ? 4.6 : bottom === 'dhoti' ? 1.6 : bottom === 'robe' ? 5 : 5.5; let ax = 0, zb = 1e9, zf = -1e9;
    for (let j = 0; j <= R; j++) {
      const t = j / R, y = yw + (low - yw) * t; let x = 0, a = 1e9, b = -1e9; for (let i = 0; i < nb; i++) if (f[i * 11] < 0.03 && f[i * 11 + 4] < 0.1 && (!wrapped || f[i * 11 + 3] > -0.1) && Math.abs(p[i * 3 + 1] + lift - y) < 2.2) { x = Math.max(x, Math.abs(p[i * 3])); a = Math.min(a, p[i * 3 + 2]); b = Math.max(b, p[i * 3 + 2]); }
      ax = Math.max(ax * (wrapped ? 1 : 1.004), x); zb = Math.min(zb, a); zf = Math.max(zf, b);
      const flare = -1.1 + 1.8 * smooth(0, 0.12, t) + full * t ** 1.3, W = ax + flare, Df = (zf - zb) / 2 + flare, cz = (zf + zb) / 2;
      { // how far the body reaches in every direction here, so that no leg comes through the cloth
        const r = new Float32Array(72); for (let i = 0; i < P.length / 3; i++) { if (i < fine.n && fine.arm[i] > 0.1) continue; const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2]; if (Math.abs(py - y) > 2.4 || (py < Y(m.ankleY) * body + lift)) continue; const k = Math.round((Math.atan2(pz - cz, px) / (2 * Math.PI) + 1) * 72) % 72; r[k] = Math.max(r[k], Math.hypot(px, pz - cz)); }
        const wideR = r.map((_, k) => Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((d) => r[(k + d + 72) % 72] * Math.cos(d * Math.PI / 36)))); for (let k = 0; k < 72; k++) need[k] = Math.max(need[k] - 0.12, wideR[k]);
      }
      rings.push(Array.from({ length: N }, (_, i) => {
        const q = 2 * Math.PI * i / N, e = 0.86; let pl = 1, out = 0;
        if (!wrapped) pl = 1 + 0.035 * t * Math.sin(q * 16) + 0.012 * t * Math.sin(q * 7 + 1);
        else {
          // Straight round the back and sides with a few soft falls; the gathered folds hang in front.
          const g = ((q - Math.PI / 2 - (bottom === 'dhoti' ? -0.12 : 0.1) + Math.PI * 3) % (2 * Math.PI)) - Math.PI, grow = smooth(0, 0.5, t), wide = bottom === 'dhoti' ? 0.2 : bottom === 'robe' ? 1.1 : 0.46, count = bottom === 'dhoti' ? 3 : bottom === 'robe' ? 8 : 7, on = smooth(wide * 1.15, wide * 0.8, Math.abs(g)), wave = Math.sin((g / wide + 1) * Math.PI * count);
          pl = 1 + (1 - on) * (0.012 * Math.sin(q * 5 + 0.8) + 0.008 * Math.sin(q * 11 + t * 1.5)) * (0.3 + t); out = on * (0.35 + 0.65 * grow) * ((bottom === 'dhoti' ? 0.55 : 0.8) * (Math.sign(wave) * Math.abs(wave) ** 0.7) + (bottom === 'saree' ? 1.7 : 0.6) * smooth(wide, wide * 0.5, Math.abs(g)) * t);
          if (bottom === 'saree') out += 0.5 * (1 - on) * Math.sin(t * 9 + g * 2.2) * smooth(0.05, 0.25, t) * smooth(0.75, 0.4, t); // the wrap pulls across the hips
          const edge = bottom === 'dhoti' ? Math.min((1 - t) * (yw - low), Math.abs(g + wide * 1.25) * W * 0.9) : (1 - t) * (yw - low); field.push(edge / body, q, t, 1);
        }
        const cs = Math.cos(q), sn = Math.sin(q), l = Math.hypot(cs, sn); let X = Math.sign(cs) * Math.abs(cs) ** e * W * pl, Z = Math.sign(sn) * Math.abs(sn) ** e * Df * pl;
        { const a = (Math.atan2(Z, X) / (2 * Math.PI) + 1) * 72, k = Math.floor(a), u = a - k, h = need[k % 72] * (1 - u) + need[(k + 1) % 72] * u + 0.9 * smooth(0, 0.08, t) + 0.8 * Math.max(0, -Math.min(0, out)), r = Math.hypot(X, Z), d = h - r, s = r + (d > 1.5 ? d : d < -1.5 ? 0 : (d + 1.5) ** 2 / 6); X *= s / r; Z *= s / r; }
        return [X + cs / l * out, y, cz + Z + sn / l * out];
      }));
    }
    const skirt = tube(rings, -3); if (wrapped) { while (field.length < skirt.K.length * 4) field.push(99, 0, 0, 1); skirt.F = field; } add(skirt);
    if (bottom === 'saree' || bottom === 'robe') add(sash(fine, nb, P, { yw, low, body, lift, shoulder: m.shoulderX * wide * body, robe: bottom === 'robe' }));
  }
  if (!barefoot) for (const s of made) for (const g of s.parts) add(g);
  const neck = [m.neck[0] * body, Y(m.neck[1]) * body + lift, m.neck[2] * body];
  // The collar goes round the outside of the neck, also at the nape.
  for (let i = 0; i < fine.n; i++) { const h = F[i * 4 + 2], x = P[i * 3] - neck[0], z = P[i * 3 + 2] - neck[2] - 0.2, r = Math.hypot(x, z); if (h > 0.03 || h < -0.6 || fine.arm[i] > 0.1 || z > 0 || r < 0.5) continue; const t = smooth(-0.6, -0.12, h), more = Math.max(0, 6.2 - r) * t; P[i * 3] += x / r * more; P[i * 3 + 2] += z / r * more; }
  // The stump of the neck hides inside the neck of the head.
  for (let i = 0; i < fine.n; i++) { const h = F[i * 4 + 2]; if (h > 0 && fine.arm[i] < 0.1) { const t = Math.min(1, h / 0.22), q = 1 - 0.68 * t * t * (3 - 2 * t); P[i * 3] = neck[0] + (P[i * 3] - neck[0]) * q; P[i * 3 + 2] = neck[2] + 0.9 + (P[i * 3 + 2] - neck[2] - 0.9) * q; A[i * 4 + 3] *= 0.3; if (h > 0.1) P[i * 3 + 1] -= 1.2 * t * body; } }
  // A knitted band finishes the collar: an even line all round, whatever the triangles below do.
  if (bottom !== 'robe') {
    const M = 96, loop = (h0, tol) => { // an even curve through the points at this distance from the edge
      const B = 24, c = Array.from({ length: B }, () => [0, 0, 0]); for (let i = 0; i < fine.n; i++) { if (Math.abs(F[i * 4 + 2] - h0) > tol || fine.arm[i] > 0.1) continue; const x = P[i * 3] - neck[0], z = P[i * 3 + 2] - neck[2], q = c[Math.floor((Math.atan2(x, z) / (2 * Math.PI) + 1) * B) % B]; q[0] += Math.hypot(x, z); q[1] += P[i * 3 + 1]; q[2]++; }
      const on = c.map((q, i) => (q[2] ? [(i + 0.5) / B * 2 * Math.PI, q[0] / q[2], q[1] / q[2]] : null)).filter(Boolean); if (on.length < 14) return null;
      const f = (a) => [1, Math.cos(a), Math.cos(2 * a), Math.cos(3 * a)], fit = (k) => { const n = 4, m = Array.from({ length: n }, () => new Array(n + 1).fill(0)); for (const q of on) { const v = f(q[0]); for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) m[i][j] += v[i] * v[j]; m[i][n] += v[i] * q[k]; } } for (let i = 0; i < n; i++) { m[i][i] += i === 3 ? 0.6 : 0.01; for (let j = 0; j < n; j++) if (j !== i) { const t = m[j][i] / m[i][i]; for (let l = i; l <= n; l++) m[j][l] -= t * m[i][l]; } } return m.map((r, i) => r[n] / r[i]); };
      const R = fit(1), H = fit(2), at = (g, a) => f(a).reduce((t, v, i) => t + v * g[i], 0); return (a) => [at(R, a), at(H, a)]; };
    const up = loop(0, 0.05), dn = loop(-0.17, 0.05);
    if (up && dn) {
      const wide2 = (d.top === 'tank' ? 0.75 : 1) * body, prof = [[-0.45, -0.15], [-0.5, 0.2], [-0.28, 0.44], [0.2, 0.46], [0.7, 0.42], [1, 0.3], [1.12, 0.05], [1, -0.35], [0.4, -0.5], [-0.2, -0.45]], Q = prof.length, g = { P: [], T: [], K: [], F: [], A: [] };
      for (let i = 0; i < M; i++) { const a = 2 * Math.PI * i / M, u = up(a), l = dn(a); let dr = l[0] - u[0], dy = l[1] - u[1]; const n = Math.hypot(dr, dy) || 1; dr /= n; dy /= n; if (dy > -0.35) { dy = -0.35; dr = 0.937; } const or = -dy, oy = dr; // along the cloth, and out of it
        for (const [t, o] of prof) { const r = u[0] + (dr * t * 1.25 + or * o) * wide2, y = u[1] + (dy * t * 1.25 + oy * o) * wide2, x = neck[0] + Math.sin(a) * r, z = neck[2] + Math.cos(a) * r; g.P.push(x, y, z); g.K.push(1); g.F.push(0.5, -9, -0.065, 9); g.A.push(Math.sin(a) * 0.8, y / body / 10, Math.cos(a) * 0.8 - 0.2, o < 0 ? 0.5 : 0); } }
      for (let i = 0; i < M; i++) for (let j = 0; j < Q; j++) { const a = i * Q + j, b = i * Q + (j + 1) % Q, c = ((i + 1) % M) * Q + j, e = ((i + 1) % M) * Q + (j + 1) % Q; g.T.push(a, b, c, b, e, c); }
      let v = 0; for (let k = 0; k < g.T.length; k += 3) { const [q, r, t] = [0, 1, 2].map((m) => g.P.slice(g.T[k + m] * 3, g.T[k + m] * 3 + 3)); v += q[0] * (r[1] * t[2] - r[2] * t[1]) + q[1] * (r[2] * t[0] - r[0] * t[2]) + q[2] * (r[0] * t[1] - r[1] * t[0]); } if (v < 0) for (let k = 0; k < g.T.length; k += 3) [g.T[k], g.T[k + 1]] = [g.T[k + 1], g.T[k]];
      add(g);
    }
  }
  return { pos: new Float32Array(P), field: new Float32Array(F), part: new Float32Array(K), rest: new Float32Array(A), tris: P.length / 3 > 65535 ? new Uint32Array(T) : new Uint16Array(T), neck, chin: Y(q.chin) * body + lift, unit, body, sleeve: cut, hem, kneeUp, arm: fine.arm, along: fine.along, waist: Y((m.hipY + m.shoulderY * 0.55) / 1.55) * body + lift, joint: Y(m.shoulderY) * body + lift, knee: Y(m.kneeY) * body + lift, span: m.shoulderX * wide * body };
}

/** Puts an arm somewhere else, such as round a shoulder. base: points of the figure as it stood; out gets the new ones.
 *  jobs: { d: which arm (1 = the person's left), to: place of the wrist, elbow: direction in which the elbow goes, hand: direction of the fingers, palm: where the palm looks } in the figure's own centimetres. */
export function poseArms(made, base, out, jobs) {
  const { arm, along, joint, span } = made, n = arm.length, V = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a), one = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
  const quat = (a, b) => { const c = cross(a, b), w = 1 + dot3(a, b); if (w < 1e-4) return [0, 0, 1, 0]; const l = Math.hypot(...c, w); return [c[0] / l, c[1] / l, c[2] / l, w / l]; }, mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]], inv = (q) => [-q[0], -q[1], -q[2], q[3]], turn = (q, v) => { const u = [q[0], q[1], q[2]], t = cross(u, v).map((x) => x * 2); return add(add(v, t, q[3]), cross(u, t)); }, part = (q, w) => { if (w >= 1) return q; const s = q[3] < 0 ? -1 : 1, a = Math.acos(Math.min(1, q[3] * s)) * w, l = Math.hypot(q[0], q[1], q[2]) || 1, k = Math.sin(a) * s / l; return [q[0] * k, q[1] * k, q[2] * k, Math.cos(a)]; };
  out.set(base);
  for (const { d, to, elbow, hand, palm } of jobs) {
    const mean = (s, w) => { const c = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i++) if (arm[i] > 0.55 && base[i * 3] * d > 0 && Math.abs(along[i] - s) < w) { for (let q = 0; q < 3; q++) c[q] += base[i * 3 + q]; k++; } return c.map((v) => v / (k || 1)); };
    const up = mean(-4.9, 0.3), S = [span * d, joint, up[2]], E = mean(-2.6, 0.2), W = mean(0, 0.15), H = mean(1.2, 0.4), a = len(V(E, S)), b = len(V(W, E)); let T = to.slice(), far = V(T, S), l = len(far); const most = (a + b) * 0.985, least = Math.abs(a - b) * 1.1 + 2; if (l > most || l < least) { T = add(S, one(far), l > most ? most : least); far = V(T, S); l = len(far); }
    const dir = one(far), k = (a * a - b * b + l * l) / (2 * l), h = Math.sqrt(Math.max(0, a * a - k * k)), pole = one(add(elbow, dir, -dot3(elbow, dir))), E2 = add(add(S, dir, k), pole, h);
    const R1 = quat(one(V(E, S)), one(V(E2, S))), f1 = turn(inv(R1), one(V(T, E2))), R2 = quat(one(V(W, E)), f1); let R3 = [0, 0, 0, 1];
    { const back = (v) => turn(inv(R2), turn(inv(R1), v)), h0 = one(V(H, W)), h1 = back(one(hand)), q = quat(h0, h1); let p0 = [-d, 0, 0]; p0 = one(add(p0, h0, -dot3(p0, h0))); const p1 = turn(q, p0); let p2 = back(palm || [-d, 0, 0]); p2 = one(add(p2, h1, -dot3(p2, h1))); const tw = quat(p1, p2); R3 = mul(tw, q); }
    // The hand turns mostly in the forearm, as a real one does.
    for (let i = 0; i < n; i++) {
      const s = along[i]; if (arm[i] <= 0.02 || base[i * 3] * d <= 0) continue; let p = [base[i * 3], base[i * 3 + 1], base[i * 3 + 2]];
      const w3 = smooth(-0.35, 0.3, s), w2 = smooth(-3.05, -2.15, s), w1 = smooth(0.12, 0.86, arm[i]); if (w3) p = add(W, turn(part(R3, w3), V(p, W))); if (w2) p = add(E, turn(part(R2, w2), V(p, E))); if (w1) p = add(S, turn(part(R1, w1), V(p, S))); for (let q = 0; q < 3; q++) out[i * 3 + q] = p[q];
    }
  }
}
