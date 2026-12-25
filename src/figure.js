// The body: a clothed adult in several builds and poses, stretched to somebody's own measurements.
// Units: centimetres of the figure. The head keeps its size, so the body is scaled to fit it.
let data;
export const loadBody = () => data ??= fetch('/models/body.bin').then(async (r) => {
  if (!r.ok) throw new Error('body.bin ' + r.status);
  const b = await r.arrayBuffer(), [n, ni, nb, np] = new Uint32Array(b, 0, 4), o1 = 16 + nb * np * 36, o2 = o1 + ni * 2, o3 = o2 + nb * np * n * 6;
  return { n, nb, np, marks: new Float32Array(b, 16, nb * np * 9), tris: new Uint16Array(b.slice(o1, o2)), pos: (k) => Float32Array.from(new Int16Array(b.slice(o2 + k * n * 6, o2 + (k + 1) * n * 6)), (x) => x / 100), field: Float32Array.from(new Int16Array(b.slice(o3, o3 + n * 14)), (x) => x / 1000) };
}).catch((e) => { data = undefined; throw e; });

export const HEAD = 22.5; // chin to crown of the head model
const REAL = { man: 22.6, woman: 21.6 }; // the same in life, on average
export const TALL = { man: 175, woman: 163 };
// Heights on the trunk, from the shoulder joints (0) to the hip joints (1).
export const LEVELS = [0.12, 0.3, 0.48, 0.66, 0.82, 1, 1.14];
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
    for (let i = 0; i < D.n; i++) { if (f[i * 7 + 4] > 0.12 || f[i * 7 + 5] < 0 || Math.abs(p[i * 3 + 1] - y) > 1.7) continue; const x = p[i * 3], z = p[i * 3 + 2]; if (leg && x < 0.3) continue; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    return { w: b - a, d: d - c, x: (a + b) / 2, z: (c + d) / 2 };
  };
  const r = { marks: m, levels: LEVELS.map((t) => size(m.shoulderY - t * span)), thigh: size(m.crotchY - (m.crotchY - m.kneeY) * 0.35, true), calf: size(m.kneeY - (m.kneeY - m.ankleY) * 0.3, true), chin: m.neck[1] + 4.6 };
  known.set(k0, r); return r;
}

/** The measurements this body has when nothing is entered, in real centimetres. */
export function natural(D, d) {
  const q = profile(D, index(D, d)), tall = d.size?.height || TALL[d.sex], s = scaleOf(q, d, tall);
  const cm = (v) => v * s.body / s.unit;
  return { height: tall, chest: cm(around(q.levels[1].w, q.levels[1].d)), waist: cm(around(q.levels[3].w, q.levels[3].d)), hips: cm(around(q.levels[6].w, q.levels[6].d)), leg: cm(q.marks.crotchY), hip: cm(q.marks.hipY), shoulders: cm(q.marks.shoulderX * 2), levels: q.levels.map((l) => ({ w: cm(l.w), d: cm(l.d) })), thigh: cm(q.thigh.w), calf: cm(q.calf.w) };
}
function scaleOf(q, d, tall) { const unit = HEAD / (REAL[d.sex] * (0.5 + 0.5 * tall / TALL[d.sex])); return { unit, body: (tall * unit - HEAD) / q.chin }; } // unit: figure cm for one real cm

export const TOPS = { long: ['Long sleeves', 0], tee: ['T-shirt', 3.7], tank: ['Sleeveless', 5.5] };
export const BOTTOMS = { trousers: ['Trousers'], slim: ['Slim'], wide: ['Wide'], shorts: ['Shorts'], skirt: ['Skirt'], maxi: ['Long skirt'] };
export const SHOES = { shoes: ['Shoes'], sneakers: ['Sneakers'], boots: ['Boots'], heels: ['Heels'] };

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
  shoes: { half: [1.8, 3, 3.7, 4, 5, 4.7, 3.2, 1.4], high: [6.2, 9, 10.2, 9.8, 7.4, 5.4, 4.4, 3.6, 2.2], sole: 1 },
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
  if (L.shaft) parts.push(tube([0, 0.2, 0.45, 0.7, 0.9, 1].map((t) => { const y = 5 * size + t * (L.shaft * size - 5 * size), g = leg(y); return round([g.x, g.z], g.rx + 0.9, g.rz + 0.9, y); }), -1));
  return { parts, lift };
}

/** The finished body: points, landmarks and scale. */
export function shapeBody(D, d) {
  const k0 = index(D, d), q = profile(D, k0), k = k0 + +d.pose, p = D.pos(k), m = marksOf(D, k), f = D.field, S = d.size || {}, tall = S.height || TALL[d.sex], { unit, body } = scaleOf(q, d, tall), own = natural(D, d);
  // How much wider and deeper than the ready-made body, level by level.
  const kw = LEVELS.map((_, i) => S.levels ? S.levels[i].w / own.levels[i].w : 1), kd = LEVELS.map((_, i) => S.levels ? S.levels[i].d / own.levels[i].d : 1);
  const want = Object.entries(NAMES).map(([name, at]) => S[name] ? S[name] / around(own.levels[at].w * kw[at], own.levels[at].d * kd[at]) : 1);
  if (want.some((r) => r !== 1)) LEVELS.forEach((t, i) => { const r = blend([0, LEVELS[1], LEVELS[3], LEVELS[6]], [1 + (want[0] - 1) * 0.5, ...want], t); kw[i] *= r; kd[i] *= r; });
  for (const a of [kw, kd]) a.forEach((v, i) => { a[i] = Math.min(2.2, Math.max(0.6, v)); });
  const wide = S.shoulders ? Math.min(1.4, Math.max(0.75, S.shoulders / own.shoulders)) : 1 + (kw[1] - 1) * 0.4;
  const thigh = Math.min(2, Math.max(0.6, S.thigh ? S.thigh / own.thigh : kw[6])), calf = Math.min(1.7, Math.max(0.65, S.calf ? S.calf / own.calf : 1 + (kw[6] - 1) * 0.4));
  // Legs and trunk share the height below the chin.
  const legs = S.leg ? Math.min(1.25, Math.max(0.78, S.leg / own.leg)) : 1, trunk = (q.chin - m.crotchY * legs) / (q.chin - m.crotchY), Y = (y) => y < m.crotchY ? y * legs : m.crotchY * legs + (y - m.crotchY) * trunk;
  const span = m.shoulderY - m.hipY, xs = [-0.25, ...LEVELS], ws = [1, ...kw], ds = [1, ...kd], sx = m.shoulderX * (wide - 1), sy = Y(m.shoulderY) - m.shoulderY;
  // Middle of the leg at every height.
  const mid = Array.from({ length: 24 }, () => [0, 0, 0]); for (let i = 0; i < D.n; i++) { const y = p[i * 3 + 1]; if (y < m.crotchY && f[i * 7 + 4] < 0.12) { const c = mid[Math.min(23, y / m.crotchY * 24 | 0)]; c[0] += Math.abs(p[i * 3]); c[1] += p[i * 3 + 2]; c[2]++; } }
  const legAt = (y) => { const t = Math.min(22.99, Math.max(0, y / m.crotchY * 24 - 0.5)), i = t | 0, a = mid[i], b = mid[i + 1], u = t - i, g = (k) => (a[k] / (a[2] || 1)) * (1 - u) + (b[k] / (b[2] || 1)) * u; return [g(0), g(1)]; };
  const zc = q.levels[4].z, hipW = kw[6], hipD = kd[6];
  for (let i = 0; i < D.n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], arm = smooth(0.05, 0.75, f[i * 7 + 4]), side = Math.sign(x) || 1;
    let X, Z;
    if (f[i * 7 + 5] < 0) { X = x + side * legAt(y)[0] * (hipW - 1) * 0.6; Z = z; } // shoes keep their size
    else if (y >= m.crotchY) { const t = (m.shoulderY - y) / span, a = blend(xs, ws, t), b = blend(xs, ds, t); X = x * a; Z = zc + (z - zc) * b; }
    else {
      const [cx, cz] = legAt(y), up = y / m.crotchY, shift = 0.6 + 0.4 * smooth(0.6, 1, up), r = up > 0.75 ? thigh + (hipW - thigh) * smooth(0.75, 1, up) : up > 0.45 ? calf + (thigh - calf) * smooth(0.45, 0.75, up) : 1 + (calf - 1) * smooth(0.1, 0.4, up), r2 = r + (hipD - hipW) * smooth(0.8, 1, up);
      const Cx = side * cx * (1 + (hipW - 1) * shift), Cz = zc + (cz - zc) * (1 + (hipD - 1) * smooth(0.7, 1, up)); X = Cx + (x - side * cx) * r; Z = Cz + (z - cz) * r2;
    }
    p[i * 3] = (X + (x + side * sx - X) * arm) * body; p[i * 3 + 1] = (Y(y) + (y + sy - Y(y)) * arm) * body; p[i * 3 + 2] = (Z + (z - Z) * arm) * body;
  }
  // ---- Clothes
  const top = TOPS[d.top] ? d.top : 'long', bottom = BOTTOMS[d.bottom] ? d.bottom : 'trousers', cut = S.sleeve ?? TOPS[top][1], bareLegs = bottom === 'skirt' || bottom === 'maxi';
  const kneeUp = (m.kneeY - m.ankleY) / 10, hem = bareLegs ? 7.2 : bottom === 'shorts' ? kneeUp + 0.7 : 0, no = normals(p, D.tris, D.n);
  for (let i = 0; i < D.n; i++) {
    const t = f[i * 7 + 6]; if (t < 0.01 || f[i * 7 + 5] < 0) continue;
    const w = f[i * 7 + 3], bare = Math.max(smooth(-0.06, 0.03, f[i * 7 + 1] + cut), hem ? smooth(-0.06, 0.03, hem - w) * (w < 9 ? 1 : 0) : 0), legs = w < 8 && f[i * 7] < 0.05;
    let r = -bare * (w < 8 ? 1.12 : 0.9) * (w < 0 ? 0 : 1);
    if (legs && !bare && bottom === 'slim') r = -0.62 * smooth(kneeUp + 4, kneeUp + 1.5, w) * smooth(-0.1, 0.2, w);
    if (r) for (let k = 0; k < 3; k++) p[i * 3 + k] += no[i * 3 + k] * t * 10 * body * r;
  }
  // Middle of each lower leg after all changes: for wide trousers, and to tuck the feet into the shoes.
  const lower = [1, -1].map((s) => { const c = Array.from({ length: 13 }, () => [0, 0, 0, 0]); for (let i = 0; i < D.n; i++) { const w = f[i * 7 + 3]; if (f[i * 7 + 5] < 0 || w > 6 || w < -0.12 || Math.sign(p[i * 3]) !== s) continue; const q = c[Math.max(0, Math.min(12, Math.round(w * 2)))]; q[0] += p[i * 3]; q[1] += p[i * 3 + 1]; q[2] += p[i * 3 + 2]; q[3]++; } return c.map((q) => q.slice(0, 3).map((v) => v / (q[3] || 1))); });
  for (let i = 0; i < D.n; i++) {
    const w = f[i * 7 + 3]; if (f[i * 7 + 5] < 0 || w > 6) continue;
    const c = lower[p[i * 3] > 0 ? 0 : 1], a = Math.max(0, Math.min(11.99, w * 2)), q = a | 0, u = a - q, cx = c[q][0] * (1 - u) + c[q + 1][0] * u, cz = c[q][2] * (1 - u) + c[q + 1][2] * u;
    if (bottom === 'wide') { const k = 1 + 0.6 * smooth(kneeUp + 2.5, 0.4, w); p[i * 3] = cx + (p[i * 3] - cx) * k; p[i * 3 + 2] = cz + (p[i * 3 + 2] - cz) * k; }
    const t = hem ? smooth(0.1, -0.1, w) : smooth(-0.22, -0.4, w); if (t) { p[i * 3] += (c[0][0] - p[i * 3]) * t * 0.8; p[i * 3 + 2] += (c[0][2] - p[i * 3 + 2]) * t * 0.8; p[i * 3 + 1] += (Math.max(c[0][1] - 6.5 * body, 1) + (p[i * 3 + 1] - c[0][1]) * 0.12 - p[i * 3 + 1]) * t; }
  }
  // The body itself without its ready-made shoes; new parts are added behind it.
  const first = D.field.findIndex((v, i) => i % 7 === 5 && v < 0), nb = (first - 5) / 7, P = Array.from(p.subarray(0, nb * 3)), F = Array.from({ length: nb * 4 }, (_, i) => f[(i >> 2) * 7 + (i & 3)]), K = new Array(nb).fill(1), T = []; for (let k = 0; k < D.tris.length; k += 3) if (D.tris[k] < nb) T.push(D.tris[k], D.tris[k + 1], D.tris[k + 2]);
  const add = (g) => { const o = P.length / 3; for (const v of g.P) P.push(v); for (const v of g.K) { K.push(v); F.push(0, 0, 0, 0); } for (const v of g.T) T.push(v + o); };
  const lattice = (D.n - nb) / 2, made = [], ringMid = (s, a) => { const c = [0, 0, 0]; for (let b = 0; b < 36; b++) for (let k = 0; k < 3; k++) c[k] += p[(nb + s * lattice + a * 36 + b) * 3 + k] / 36; return c; };
  for (const s of [0, 1]) {
    const heel = ringMid(s, 0), toe = ringMid(s, 30), sign = Math.sign(heel[0]) || 1, leg = (y) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i < nb; i++) if (f[i * 7 + 4] < 0.1 && Math.sign(p[i * 3]) === sign && Math.abs(p[i * 3 + 1] - Math.max(y, m.ankleY * body + 1.5)) < 1.6) { a = Math.min(a, p[i * 3]); b = Math.max(b, p[i * 3]); c = Math.min(c, p[i * 3 + 2]); e = Math.max(e, p[i * 3 + 2]); } return { x: (a + b) / 2, z: (c + e) / 2, rx: (b - a) / 2, rz: (e - c) / 2 }; };
    made.push(footwear(heel, toe, 0, d.footwear, leg));
  }
  const lift = made[0].lift; for (let i = 1; i < nb * 3; i += 3) P[i] += lift;
  if (bareLegs) {
    let yw = 0, c = 0; for (let i = 0; i < nb; i++) if (Math.abs(f[i * 7]) < 0.07 && f[i * 7 + 4] < 0.1) { yw += P[i * 3 + 1]; c++; } yw = yw / c + 0.6;
    const low = (bottom === 'maxi' ? Y(m.ankleY) + 5 : Y(m.kneeY) + 5) * body + lift, rings = [], R = 22; let ax = 0, zb = 1e9, zf = -1e9;
    for (let j = 0; j <= R; j++) {
      const t = j / R, y = yw + (low - yw) * t; let x = 0, a = 1e9, b = -1e9; for (let i = 0; i < nb; i++) if (f[i * 7] < 0.03 && f[i * 7 + 4] < 0.1 && Math.abs(P[i * 3 + 1] - y) < 2.2) { x = Math.max(x, Math.abs(P[i * 3])); a = Math.min(a, P[i * 3 + 2]); b = Math.max(b, P[i * 3 + 2]); }
      ax = Math.max(ax * 1.004, x); zb = Math.min(zb, a); zf = Math.max(zf, b);
      const flare = 0.7 + 5.5 * t ** 1.3, W = ax + flare, Df = (zf - zb) / 2 + flare, cz = (zf + zb) / 2;
      rings.push(Array.from({ length: 96 }, (_, i) => { const q = 2 * Math.PI * i / 96, e = 0.86, pl = 1 + 0.035 * t * Math.sin(q * 16) + 0.012 * t * Math.sin(q * 7 + 1); return [Math.sign(Math.cos(q)) * Math.abs(Math.cos(q)) ** e * W * pl, y, cz + Math.sign(Math.sin(q)) * Math.abs(Math.sin(q)) ** e * Df * pl]; }));
    }
    add(tube(rings, -3));
  }
  for (const s of made) for (const g of s.parts) add(g);
  const neck = [m.neck[0] * body, Y(m.neck[1]) * body + lift, m.neck[2] * body], N = P.length / 3;
  // The stump of the neck hides inside the neck of the head.
  for (let i = 0; i < nb; i++) { const h = f[i * 7 + 2]; if (h > 0 && f[i * 7 + 4] < 0.1) { const t = Math.min(1, h / 0.4), q = 1 - 0.5 * t * t * (3 - 2 * t); P[i * 3] = neck[0] + (P[i * 3] - neck[0]) * q; P[i * 3 + 2] = neck[2] + 0.5 + (P[i * 3 + 2] - neck[2] - 0.5) * q; } }
  return { pos: new Float32Array(P), field: new Float32Array(F), part: new Float32Array(K), tris: N > 65535 ? new Uint32Array(T) : new Uint16Array(T), neck, chin: Y(q.chin) * body + lift, unit, body, sleeve: cut, hem };
}
