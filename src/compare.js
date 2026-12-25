// Compares the shape of two faces. Both are already turned to the front and freed from lens stretching.
const L_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466], R_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const L_BROW = [276, 283, 282, 295, 285, 300, 293, 334, 296, 336], R_BROW = [46, 53, 52, 65, 55, 70, 63, 105, 66, 107];
export const PARTS = {
  outline: { name: 'Face shape', of: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109], weight: 1 },
  eyes: { name: 'Eyes', of: [...L_EYE, ...R_EYE], weight: 1 },
  brows: { name: 'Eyebrows', of: [...L_BROW, ...R_BROW], weight: 0.6 },
  nose: { name: 'Nose', of: [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 97, 326, 327, 64, 294, 48, 278, 115, 344, 220, 440, 45, 275, 129, 358, 102, 331], weight: 1.2 },
  mouth: { name: 'Mouth', of: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], weight: 0.5 },
  jaw: { name: 'Jaw and chin', of: [361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 199, 175, 200], weight: 0.8 },
};
// Points that hardly move with the expression, used to lay one face over the other.
const STEADY = [...PARTS.nose.of, 33, 133, 263, 362, 10, 151, 9, 8, 338, 109, 297, 67, 234, 454, 127, 356, 93, 323, 103, 332, 54, 284, 50, 280, 123, 352];

const table = ({ ids, X }) => { const m = new Map(); ids.forEach((id, i) => m.set(id, X[i])); return m; };
const centre = (l) => [0, 1, 2].map((k) => l.reduce((s, p) => s + p[k], 0) / l.length);

/** The turn, size and shift that lay list B over list A best (least squares). */
export function overlay(A, B) {
  const a = centre(A), b = centre(B), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  A.forEach((p, n) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += (B[n][i] - b[i]) * (p[j] - a[j]); });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]];
  const lift = Math.max(...N.map((r) => r.reduce((s, v) => s + Math.abs(v), 0)));
  let q = [1, 0.01, 0.01, 0.01]; // both faces look forward, so the turn is small
  for (let t = 0; t < 3000; t++) { const r = N.map((row, i) => row.reduce((s, v, j) => s + v * q[j], 0) + lift * q[i]), l = Math.hypot(...r); q = r.map((v) => v / l); }
  const [w, x, y, z] = q, R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
  const turn = (p) => R.map((r) => r[0] * (p[0] - b[0]) + r[1] * (p[1] - b[1]) + r[2] * (p[2] - b[2]));
  let up = 0, down = 0;
  B.forEach((p, n) => { const r = turn(p); for (let k = 0; k < 3; k++) { up += r[k] * (A[n][k] - a[k]); down += r[k] * r[k]; } });
  const s = up / down;
  return (p) => turn(p).map((v, k) => v * s + a[k]);
}

const rms = (A, B) => Math.sqrt(A.reduce((s, p, i) => s + (p[0] - B[i][0]) ** 2 + (p[1] - B[i][1]) ** 2 + 0.35 * (p[2] - B[i][2]) ** 2, 0) / A.length); // depth from one photo is less certain

/** Raw differences in centimetres, per part. */
export function gaps(one, two) {
  const A = table(one), B = table(two), both = (l) => l.filter((i) => A.has(i) && B.has(i));
  const base = both(STEADY), lay = overlay(base.map((i) => A.get(i)), base.map((i) => B.get(i)));
  const out = {};
  for (const [k, p] of Object.entries(PARTS)) {
    const i = both(p.of), a = i.map((n) => A.get(n)), b = i.map((n) => lay(B.get(n))), ca = centre(a), cb = centre(b);
    const own = rms(a.map((v) => v.map((x, q) => x - ca[q])), b.map((v) => v.map((x, q) => x - cb[q]))); // its form
    out[k] = 0.5 * rms(a, b) + 0.5 * own;                                                               // and its place in the face
  }
  return { gaps: out, lay };
}

// How different two random people are in each part (median, in cm), measured on test faces. The score is set by that.
const TYPICAL = { outline: 0.28, eyes: 0.139, brows: 0.179, nose: 0.176, mouth: 0.38, jaw: 0.234 };
const score = (g, typical) => Math.round(100 * Math.exp(-((g / (typical * 1.31)) ** 1.6)));

/** one, two: results of the reconstruction. Percentages, plain remarks and the distance at every point of the head. */
export function compare(one, two) {
  const { gaps: g, lay } = gaps(one.shape, two.shape), parts = {};
  let sum = 0, W = 0;
  for (const [k, p] of Object.entries(PARTS)) { parts[k] = { name: p.name, score: score(g[k], TYPICAL[k]) }; sum += p.weight * g[k] / TYPICAL[k]; W += p.weight; }
  const total = score(sum / W, 1), rest = one.rest, n = one.bare.length / 3, far = new Float32Array(Math.max(one.hair.length, two.hair.length)).fill(-1);
  for (let i = 0; i < n; i++) if (rest[i * 3 + 2] > 1.5 && rest[i * 3 + 1] > -9 && rest[i * 3 + 1] < 9.5) { const a = [0, 1, 2].map((k) => one.bare[i * 3 + k]), b = lay([0, 1, 2].map((k) => two.bare[i * 3 + k])); far[i] = Math.hypot(...a.map((v, k) => v - b[k])); }
  // Sizes compared with the size of the whole face.
  const A = table(one.shape), B0 = table(two.shape), B = new Map([...B0].map(([k, v]) => [k, lay(v)])), d = (m, a, b) => Math.hypot(...m.get(a).map((v, k) => v - m.get(b)[k])), has = (...l) => l.every((i) => A.has(i) && B.has(i));
  const notes = [['Face', 454, 234, 'wider', 'narrower'], ['Face', 10, 152, 'longer', 'shorter'], ['Eyes', 133, 362, 'further apart', 'closer together'], ['Nose', 129, 358, 'wider', 'narrower'], ['Nose', 168, 2, 'longer', 'shorter'], ['Mouth', 61, 291, 'wider', 'narrower'], ['Jaw', 172, 397, 'wider', 'narrower']]
    .filter(([, a, b]) => has(a, b)).map(([what, a, b, more, less]) => { const r = d(B, a, b) / d(A, a, b) - 1; return [Math.abs(r), `${what} ${Math.abs(Math.round(r * 100))}% ${r > 0 ? more : less}`]; }).filter(([r]) => r > 0.025).sort((p, q) => q[0] - p[0]).slice(0, 4).map(([, t]) => t);
  return { total, parts, notes, far };
}
