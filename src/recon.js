import NOSTRILS from './nostrils.js';
import { lab } from './colour.js';
// Builds the head. Pure maths, runs in a worker.
// Template space is about centimetres: x to the model's left, y up, z out of the face.

const LIPS = new Set([61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 185, 40, 39, 37, 0, 267, 269, 270, 409, 78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 191, 80, 81, 82, 13, 312, 311, 310, 415, 76, 77, 90, 180, 85, 16, 315, 404, 320, 307, 306, 184, 74, 73, 72, 11, 302, 303, 304, 408, 62, 96, 89, 179, 86, 15, 316, 403, 319, 325, 292, 183, 42, 41, 38, 12, 268, 271, 272, 407]);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const median = (a, w) => {
  const o = a.map((v, i) => [v, w ? w[i] : 1]).sort((p, q) => p[0] - q[0]);
  let s = o.reduce((t, p) => t + p[1], 0) / 2;
  for (const [v, k] of o) if ((s -= k) <= 0) return v;
  return o.at(-1)?.[0];
};

const LINE = [[-9, -4.6], [-4, -4.2], [-3, -1.5], [-2.3, 2.6], [-1.6, 4.3], [0.9, 4.2], [1.7, 2.6], [2.6, 2.4], [4, 4.6], [6, 7.8], [8.5, 9.8], [10.5, 10.4]];
/** Height where the hair starts, for every depth of the head. */
export const hairline = (z) => { if (z <= -9) return -4.6; for (let i = 1; i < LINE.length; i++) if (z < LINE[i][0]) { const [a, b] = LINE[i - 1], [c, d] = LINE[i]; return b + (d - b) * (z - a) / (c - a); } return 10.4; };

export function parseTemplate(buf) {
  const [np, nr, ni, nl] = new Uint32Array(buf, 0, 4);
  let o = 16;
  const take = (T, n) => { const a = new T(buf.slice(o, o + n * 4)); o += n * 4; return a; };
  const index = take(Uint32Array, ni), lm = take(Float32Array, nl * 3), pos = take(Float32Array, np * 3), pid = take(Uint32Array, nr), uv = take(Float32Array, nr * 2);
  const tris = index.map((i) => pid[i]);
  const sets = Array.from({ length: np }, () => new Set());
  for (let i = 0; i < ni; i += 3) for (let k = 0; k < 3; k++) { sets[tris[i + k]].add(tris[i + (k + 1) % 3]); sets[tris[i + (k + 1) % 3]].add(tris[i + k]); }
  // The flat base has no picture of its own (all corners share one spot) and must not bend the shading of the neck.
  const open = [];
  for (let i = 0; i < ni; i += 3) if (index[i] !== index[i + 1]) { const [a, b, c] = [index[i], index[i + 1], index[i + 2]]; if (uv[a * 2] !== uv[b * 2] || uv[a * 2 + 1] !== uv[b * 2 + 1] || uv[c * 2] !== uv[b * 2]) open.push(pid[a], pid[b], pid[c]); }
  return { np, nr, index, tris, skinTris: new Uint32Array(open), base: [2.02 - 2 + 8, 0.98], lm, pos, pid, uv, near: sets.map((s) => [...s]) };
}

function solve(A, n, B, m) { // Gaussian elimination, B has m columns
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[p * n + c])) p = r;
    if (p !== c) {
      for (let k = c; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; }
      for (let k = 0; k < m; k++) { const t = B[c * m + k]; B[c * m + k] = B[p * m + k]; B[p * m + k] = t; }
    }
    const d = A[c * n + c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      for (let k = 0; k < m; k++) B[r * m + k] -= f * B[c * m + k];
    }
  }
  for (let r = n - 1; r >= 0; r--) for (let k = 0; k < m; k++) {
    let s = B[r * m + k];
    for (let c = r + 1; c < n; c++) s -= A[r * n + c] * B[c * m + k];
    B[r * m + k] = s / (A[r * n + r] || 1e-12);
  }
  return B;
}

export function normalsOf(pos, tris) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 3, b = tris[i + 1] * 3, c = tris[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, c]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

const at = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];

// Camera without perspective: image = s * [r1; r2] * X + t
function fitCamera(X, q, w) {
  const A = new Float64Array(16), B = new Float64Array(8);
  X.forEach((p, i) => {
    if (!w[i]) return;
    const v = [...p, 1];
    for (let a = 0; a < 4; a++) { for (let b = 0; b < 4; b++) A[a * 4 + b] += w[i] * v[a] * v[b]; B[a * 2] += w[i] * v[a] * q[i][0]; B[a * 2 + 1] += w[i] * v[a] * q[i][1]; }
  });
  for (let a = 0; a < 3; a++) A[a * 5] += 1e-3;
  const S = solve(A, 4, B, 2);
  let a = [S[0], S[2], S[4]], b = [S[1], S[3], S[5]];
  const s = (Math.hypot(...a) + Math.hypot(...b)) / 2;
  a = unit(a); b = unit(b);
  const e = dot(a, b) / 2, r1 = unit(a.map((v, i) => v - e * b[i])), t = b.map((v, i) => v - e * a[i]);
  const r2 = unit(t.map((v, i) => v - dot(t, r1) * r1[i]));
  return withOffset({ s, r1, r2, r3: cross(r1, r2) }, X, q, w);
}
// A close camera shows near things larger. near = 1 / distance; how much larger a point at this depth looks:
const zoom = (c, p) => 1 / Math.max(0.35, 1 - (c.near || 0) * dot(c.r3, p));
const seenAt = (c, p) => { const z = zoom(c, p) * c.s; return [z * dot(c.r1, p) + c.tx, z * dot(c.r2, p) + c.ty]; };
// Take that effect out of the image points, using the current guess of the shape.
const flatten = (c, X, q) => q.map((o, i) => { const z = zoom(c, X[i]); return [c.tx + (o[0] - c.tx) / z, c.ty + (o[1] - c.ty) / z, o[2]]; });
function fitLens(X, v, w, focal, turns) {
  let c = v.cam || fitCamera(X, v.q, w);
  for (let k = 0; k < turns; k++) { c.near = focal ? clamp(c.s / focal, 0, 1 / 22) : 0; c = { ...fitCamera(X, flatten(c, X, v.q), w), near: c.near }; }
  return c;
}
const missOf = (c, X, q, w) => { let e = 0, W = 0; X.forEach((p, i) => { const [x, y] = seenAt(c, p); e += w[i] * ((q[i][0] - x) ** 2 + (q[i][1] - y) ** 2); W += w[i]; }); return Math.sqrt(e / W) / c.s; };

function withOffset(c, X, q, w) {
  let tx = 0, ty = 0, W = 0;
  X.forEach((p, i) => { tx += w[i] * (q[i][0] - c.s * dot(c.r1, p)); ty += w[i] * (q[i][1] - c.s * dot(c.r2, p)); W += w[i]; });
  return { ...c, tx: tx / W, ty: ty / W };
}

export function reconstruct(tpl, input, step) {
  let { np, pos: P0, tris, skinTris, near } = tpl;
  const N0 = normalsOf(P0, skinTris);

  // ---- 1. Solve the camera of every photo and the true 3D place of every face point.
  step('fit');
  const ids = [];
  for (let i = 0; i < 468; i++) if (tpl.lm[i * 3] < 1e5) ids.push(i);
  const L = ids.map((i) => at(tpl.lm, i));
  const Ln = L.map((p) => { // surface direction at each point
    let best = 1e9, n = 0;
    for (let i = 0; i < np; i++) { const d = (P0[i * 3] - p[0]) ** 2 + (P0[i * 3 + 1] - p[1]) ** 2 + (P0[i * 3 + 2] - p[2]) ** 2; if (d < best) { best = d; n = i; } }
    return at(N0, n);
  });
  const front = input.find((v) => v.kind === 'front');
  const make = (v) => ({ ...v, diag: v.diag || Math.hypot(v.image.width, v.image.height), q: ids.map((i) => v.lm[i]) });
  // Focal length as a share of the picture diagonal: wide for a live selfie, a bit longer for photos of unknown origin.
  const focalOf = (v) => (v.live || v.kind === 'turn' ? 0.7 : 0.95) * v.diag;
  const solveShape = (views, keep, times) => {
    let X = L.map((p) => [...p]);
    for (let it = 0; it < times; it++) {
      for (const v of views) {
        v.w ??= ids.map(() => 1);
        for (let k = 0; k < 2; k++) {
          v.cam = fitLens(X, v, v.w, focalOf(v), 2);
          v.w = Ln.map((n) => smooth(0.02, 0.45, dot(n, v.cam.r3)) + (v.kind === 'front' ? 0.03 : 1e-4));
        }
        v.flat = flatten(v.cam, X, v.q);
        let c = 0, W = 0;
        X.forEach((p, i) => { c += v.w[i] * (v.q[i][2] / v.cam.s - dot(v.cam.r3, p)); W += v.w[i]; });
        v.cz = c / W;
      }
      X = X.map((p, i) => {
        const A = new Float64Array(9), B = new Float64Array(3);
        const add = (r, y, w) => { for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) A[a * 3 + b] += w * r[a] * r[b]; B[a] += w * r[a] * y; } };
        for (const v of views) {
          add(v.cam.r1, (v.flat[i][0] - v.cam.tx) / v.cam.s, v.w[i]);
          add(v.cam.r2, (v.flat[i][1] - v.cam.ty) / v.cam.s, v.w[i]);
          add(v.cam.r3, v.q[i][2] / v.cam.s - v.cz, v.w[i] * 0.05);
        }
        for (let a = 0; a < 3; a++) { A[a * 4] += keep; B[a] += keep * L[i][a]; }
        return [...solve(A, 3, B, 1)];
      });
    }
    return X;
  };
  // The front photo decides how the face looks from the front. Side photos may only correct its depth, a little.
  const f0 = make(front);
  let X = solveShape([f0], 0.12, 8);
  const sides = input.filter((v) => v.kind === 'side').map((v) => {
    const c = make(v);
    let w = ids.map(() => 1);
    for (let k = 0; k < 6; k++) { c.cam = fitLens(X, c, w, focalOf(c), 2); w = Ln.map((n) => smooth(0.02, 0.45, dot(n, c.cam.r3)) + 1e-4); }
    c.w = w;
    c.miss = missOf(c.cam, X, c.q, w); // average miss in centimetres
    return c;
  }).filter((c) => c.miss < 0.9 && Math.abs(c.cam.r3[0]) > 0.3 && c.cam.r3[1] < 0.5 && c.cam.r3[1] > -0.5);
  // Points read while the head was turning: no picture, only 468 more measurements per angle.
  const turns = input.filter((v) => v.kind === 'turn').map((v) => {
    const c = make(v);
    let w = ids.map(() => 1);
    for (let k = 0; k < 6; k++) { c.cam = fitLens(X, c, w, focalOf(c), 2); w = Ln.map((n) => smooth(0.02, 0.45, dot(n, c.cam.r3)) + 1e-4); }
    c.miss = missOf(c.cam, X, c.q, w);
    return c;
  });
  const good = [...sides, ...turns].filter((c) => c.miss < 0.55), many = good.length >= 5;
  if (good.length) {
    const Y = solveShape([make(front), ...good.map((c) => ({ ...c, w: undefined }))], 0.08, 6);
    const dz = Y.map((p, i) => clamp(p[2] - X[i][2], many ? -1.5 : -0.9, many ? 1.5 : 0.9)), mid = median(dz);
    X = X.map((p, i) => { // smoothed, so single bad points leave no dents
      let s = 0, W = 0;
      for (let j = 0; j < X.length; j++) { const d = (L[i][0] - L[j][0]) ** 2 + (L[i][1] - L[j][1]) ** 2; if (d < 4) { const w = Math.exp(-d * (many ? 3 : 1.2)); s += w * (dz[j] - mid); W += w; } }
      return [p[0], p[1], p[2] + (many ? 0.9 : 0.7) * s / W];
    });
  }

  // ---- 2. Bend the template head so its face goes through those points.
  step('shape');
  const mean = (a, k) => a.reduce((s, p) => s + p[k], 0) / a.length;
  const c0 = [0, 1, 2].map((k) => mean(L, k)), c1 = [0, 1, 2].map((k) => mean(X, k));
  const grow = (k) => Math.sqrt(X.reduce((s, p) => s + (p[k] - c1[k]) ** 2, 0) / L.reduce((s, p) => s + (p[k] - c0[k]) ** 2, 0));
  const kx = clamp(grow(0), 0.85, 1.18), ky = clamp(grow(1), 0.85, 1.18), K = [kx, (kx + ky) / 2, (kx + ky) / 2];
  const some = ids.map((_, i) => i), centres = some.map((i) => L[i]), moves = some.map((i) => X[i].map((v, k) => v - L[i][k]));
  // Points on the skull and neck that only scale with the face.
  const far = new Float32Array(np);
  for (let i = 0; i < np; i++) { let d = 1e9; for (const p of L) d = Math.min(d, (P0[i * 3] - p[0]) ** 2 + (P0[i * 3 + 1] - p[1]) ** 2 + (P0[i * 3 + 2] - p[2]) ** 2); far[i] = d; }
  for (let n = 0; n < 60; n++) {
    let b = 0;
    for (let i = 1; i < np; i++) if (far[i] > far[b]) b = i;
    if (far[b] < 9) break;
    const p = at(P0, b);
    centres.push(p); moves.push(p.map((v, k) => (v - c0[k]) * K[k] + c1[k] - v));
    for (let i = 0; i < np; i++) far[i] = Math.min(far[i], (P0[i * 3] - p[0]) ** 2 + (P0[i * 3 + 1] - p[1]) ** 2 + (P0[i * 3 + 2] - p[2]) ** 2);
  }
  const m = centres.length, n = m + 4, A = new Float64Array(n * n), B = new Float64Array(n * 3);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) A[i * n + j] = Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1], centres[i][2] - centres[j][2]);
    A[i * n + i] = -0.2;
    [1, ...centres[i]].forEach((v, k) => { A[i * n + m + k] = A[(m + k) * n + i] = v; });
    for (let k = 0; k < 3; k++) B[i * 3 + k] = moves[i][k];
  }
  solve(A, n, B, 3);
  let pos = new Float32Array(np * 3);
  for (let i = 0; i < np; i++) {
    const x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2], o = [0, 0, 0];
    for (let j = 0; j < m; j++) { const c = centres[j], r = Math.hypot(x - c[0], y - c[1], z - c[2]); for (let k = 0; k < 3; k++) o[k] += r * B[j * 3 + k]; }
    const e = [1, x, y, z];
    for (let k = 0; k < 3; k++) { for (let a = 0; a < 4; a++) o[k] += e[a] * B[(m + a) * 3 + k]; pos[i * 3 + k] = P0[i * 3 + k] + o[k]; }
  }

  // Set the ears a little closer to the head than on the template.
  const SKULL = (y) => clamp(7.0 + y * 0.215, 6.3, 7.85); // half width of the skull without the ears
  for (let i = 0; i < np; i++) { const [x, y, z] = at(P0, i), out = Math.abs(x) - SKULL(y); if (out > 0 && z > -3 && z < 2.2 && y > -3.6 && y < 4.7) pos[i * 3] -= Math.sign(x) * out * 0.34 * K[0]; }

  const bare = pos.slice(); // the head without hair, for comparing and mixing faces

  // Photos never line up perfectly, so remember how far each face point is off and shift the photo to match.
  f0.cam = fitLens(X, f0, f0.w, focalOf(f0), 6);
  const main = { ...f0, off: X.map((p, i) => { const [x, y] = seenAt(f0.cam, p); return [f0.q[i][0] - x, f0.q[i][1] - y]; }), pts: X, flip: 1 };
  const cams = [main, ...sides.map((c) => ({ ...c, flip: 1, trust: clamp(1.25 - c.miss, 0.3, 1) }))];
  const side = (s) => cams.find((v) => v.kind === 'side' && v.cam.r3[0] * s > 0.2);
  for (const s of [1, -1]) if (!side(s) && side(-s)) cams.push({ ...side(-s), flip: -1, trust: side(-s).trust * 0.6 }); // borrow the other side, mirrored

  function project(v, pos, nor) {
    const { cam, flip } = v, uv = new Float32Array(np * 2), depth = new Float32Array(np), face = new Float32Array(np), nx = new Float32Array(np * 2);
    for (let i = 0; i < np; i++) {
      const p = at(pos, i), g = at(nor, i); p[0] *= flip; g[0] *= flip;
      let ox = 0, oy = 0;
      if (v.off && P0[i * 3 + 2] > 0) {
        let W = 0.15;
        for (let j = 0; j < v.pts.length; j++) {
          const c = v.pts[j], d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
          if (d < 9) { const w = v.w[j] * Math.exp(-d * 1.6); W += w; ox += w * v.off[j][0]; oy += w * v.off[j][1]; }
        }
        ox /= W; oy /= W;
      }
      const [ix, iy] = seenAt(cam, p);
      uv[i * 2] = ix + ox; uv[i * 2 + 1] = -(iy + oy);
      depth[i] = dot(cam.r3, p); face[i] = dot(cam.r3, g); nx[i * 2] = dot(cam.r1, g); nx[i * 2 + 1] = -dot(cam.r2, g);
    }
    // Small depth picture, to know what is hidden behind an ear, the nose or the jaw.
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < np; i++) { x0 = Math.min(x0, uv[i * 2]); x1 = Math.max(x1, uv[i * 2]); y0 = Math.min(y0, uv[i * 2 + 1]); y1 = Math.max(y1, uv[i * 2 + 1]); }
    const S = 280, k = (S - 2) / Math.max(x1 - x0, y1 - y0), zb = new Float32Array(S * S).fill(-1e9);
    raster(tris, S, S, (i) => [(uv[i * 2] - x0) * k, (uv[i * 2 + 1] - y0) * k], (px, a, b, c, u, w, t) => { const z = depth[a] * u + depth[b] * w + depth[c] * t; if (z > zb[px]) zb[px] = z; });
    const seen = new Float32Array(np);
    for (let i = 0; i < np; i++) {
      const px = Math.round((uv[i * 2 + 1] - y0) * k) * S + Math.round((uv[i * 2] - x0) * k);
      seen[i] = depth[i] > zb[px] - 0.45 ? 1 : 0;
    }
    const solid = (x, y) => { const a = Math.round((x - x0) * k), b = Math.round((y - y0) * k); return a >= 0 && b >= 0 && a < S && b < S && zb[b * S + a] > -1e8; };
    return { uv, face, nx, seen, solid };
  }
  const hairAt = (v, x, y) => {
    const m = v.mask, a = Math.round((x - m.x) / m.size * m.w), b = Math.round((y - m.y) / m.size * m.h);
    return a < 0 || b < 0 || a >= m.w || b >= m.h ? 0 : m.data[b * m.w + a] / 255;
  };
  // Behind a hat or another head nobody can tell whether there is hair.
  const hidden = (v, x, y) => { const m = v.mask; if (!m?.hide) return false; const a = Math.round((x - m.x) / m.size * m.w), b = Math.round((y - m.y) / m.size * m.h); return a >= 0 && b >= 0 && a < m.w && b < m.h && m.hide[b * m.w + a] > 0; };
  const inside = (v, x, y) => x > 1 && y > 1 && x < v.image.width - 2 && y < v.image.height - 2;

  // ---- 3. Hair: where it is, and how far it stands off the skull.
  step('hair', { pos: pos.slice(), tris: skinTris.slice() });
  let nor = normalsOf(pos, skinTris);
  // Forehead: in a side photo its edge stands against the background. Compare that edge with the model and move the bone there.
  const curve = [];
  for (const v of cams) {
    if (v.kind !== 'side' || v.flip < 0) continue;
    const g = project(v, pos, nor), { data, width } = v.image, s = v.cam.s, look = (x, y) => { const i = ((y | 0) * width + (x | 0)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    for (let i = 0; i < tpl.np; i++) {
      const y = P0[i * 3 + 1]; if (y < 4.6 || y > 10.5 || P0[i * 3 + 2] < 5 || Math.abs(g.face[i]) > 0.16 || !g.seen[i]) continue;
      const l = Math.hypot(g.nx[i * 2], g.nx[i * 2 + 1]) || 1, dx = g.nx[i * 2] / l * s, dy = g.nx[i * 2 + 1] / l * s, X0 = g.uv[i * 2], Y0 = g.uv[i * 2 + 1];
      if (!inside(v, X0 + dx * 1.6, Y0 + dy * 1.6) || !inside(v, X0 - dx * 1.6, Y0 - dy * 1.6)) continue;
      if (Math.max(hairAt(v, X0, Y0), hairAt(v, X0 + dx * 0.6, Y0 + dy * 0.6), hairAt(v, X0 - dx * 0.8, Y0 - dy * 0.8)) > 0.25) continue;
      let best = 0, where = 0;
      const line = []; for (let t = -1.5; t <= 1.5; t += 0.05) line.push(look(X0 + dx * t, Y0 + dy * t));
      for (let k = 8; k < line.length - 8; k++) {
        let d = 0; for (let q = 0; q < 3; q++) { let a = 0, b = 0; for (let m = 1; m <= 7; m++) { a += line[k - m][q]; b += line[k + m][q]; } d += Math.abs(a - b) / 7; }
        const t = -1.5 + k * 0.05; d *= 1 - 0.35 * Math.abs(t); if (d > best) { best = d; where = t; }
      }
      if (best > 60) curve.push([Math.abs(P0[i * 3]), y, where, v.trust || 1]);
    }
  }
  if (curve.length > 14) {
    const mid = median(curve.map((c) => c[2])), good = curve.filter((c) => Math.abs(c[2] - mid) < 0.45);
    if (good.length > curve.length * 0.55) {
      const move = new Float32Array(np);
      for (let i = 0; i < tpl.np; i++) {
        const x = Math.abs(P0[i * 3]), y = P0[i * 3 + 1], z = P0[i * 3 + 2]; if (z < 1 || y < 4.2) continue;
        let a = 0, W = 0.6; for (const [cx, cy, t, k] of good) { const w = k * Math.exp(-((x - cx) ** 2) / 8 - (y - cy) ** 2 / 3); a += w * t; W += w; }
        move[i] = clamp(a / W, -0.45, 0.45) * smooth(4.2, 6.2, y) * smooth(1, 5, z);
      }
      for (let i = 0; i < tpl.np; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] += nor[i * 3 + k] * move[i] * 0.8;
      nor = normalsOf(pos, skinTris);
    }
  }
  const seenBy = cams.map((v) => project(v, pos, nor));
  const line = hairline;
  let hair = new Float32Array(np);
  const allow = new Float32Array(np), bareSkin = new Float32Array(np);
  let bald = 0, baldW = 0;
  for (let i = 0; i < np; i++) {
    const [x, y, z] = at(P0, i), ear = (Math.abs(x) > SKULL(y) + 0.12 && z > -2.8 && z < 1.9 && y > -3.5 && y < 4.5) || (Math.abs(x) > 5 && z > -2 && z < 1.5 && y > -3.5 && y < 3.7);
    const prior = ear ? 0 : smooth(-0.5, 0.5, y - line(z));
    allow[i] = Math.max(smooth(5.4, 6.6, y), smooth(5.2, 3.4, z)) * (ear ? 0 : smooth(-2.2, -0.8, y - Math.min(line(z), 2.5)));
    let s = prior * 0.12, w = 0.12;
    cams.forEach((v, c) => {
      const g = seenBy[c], x = g.uv[i * 2], y = g.uv[i * 2 + 1];
      if (!g.seen[i] || !inside(v, x, y) || hidden(v, x, y)) return;
      const k = smooth(0.15, 0.6, g.face[i]) * (v.trust || 1);
      s += k * hairAt(v, x, y); w += k;
      if (v.kind === 'front') bareSkin[i] = smooth(0.3, 0.6, g.face[i]) * (1 - smooth(0.1, 0.4, hairAt(v, x, y))) * Math.max(smooth(2.2, 4.5, z), smooth(8.5, 10.5, P0[i * 3 + 1])); // seen at a slant above the ear, it says little
      if (prior > 0.9 && y < 0) return;
      if (prior > 0.9) { bald += k * (1 - hairAt(v, x, y)); baldW += k; }
    });
    hair[i] = s / w * allow[i];
  }
  // Photos that show a bare scalp overrule the default hairline.
  if (baldW && bald / baldW > 0.85) for (let i = 0; i < np; i++) hair[i] = 0;
  const relax = (f, times, keep) => { for (let t = 0; t < times; t++) { const o = f.slice(); for (let i = 0; i < np; i++) { let s = 0; for (const j of near[i]) s += o[j]; f[i] = o[i] * keep + s / near[i].length * (1 - keep); } } };
  // Well above the hairline there is hair, even where a hand, a clip or a highlight hides it.
  if (!(baldW && bald / baldW > 0.85)) for (let i = 0; i < np; i++) {
    const y = P0[i * 3 + 1], z = P0[i * 3 + 2], over = y - line(z);
    hair[i] = Math.max(hair[i], (1 - bareSkin[i]) * (y > 5.5 ? smooth(1, 2.2, over) : z < 1.4 && Math.abs(P0[i * 3]) < SKULL(y) + 0.12 ? smooth(-0.1, 0.6, over) : 0));
  }
  relax(hair, 2, 0.4);
  for (let i = 0; i < np; i++) hair[i] = smooth(0.3, 0.7, hair[i]);

  const found = [], mid0 = [0, 3.5, -0.5];
  const basis = (i) => { // smooth functions of direction only: hair volume can swell, but never spike
    const [x, y, z] = unit([P0[i * 3] - mid0[0], P0[i * 3 + 1] - mid0[1], P0[i * 3 + 2] - mid0[2]]);
    return [1, x, y, z, x * y, y * z, x * z, x * x - y * y, 3 * z * z - 1];
  };
  // A photo in which the hair was missed, while the others show it clearly, must not shape the hair.
  const shows = cams.map((v, c) => { let n = 0, all = 0; for (let i = 0; i < np; i++) if (P0[i * 3 + 1] > 10.5 && seenBy[c].seen[i] && inside(v, seenBy[c].uv[i * 2], seenBy[c].uv[i * 2 + 1]) && !hidden(v, seenBy[c].uv[i * 2], seenBy[c].uv[i * 2 + 1])) { all++; if (hairAt(v, seenBy[c].uv[i * 2], seenBy[c].uv[i * 2 + 1]) > 0.5) n++; } return all > 20 ? n / all : 1; });
  const best = Math.max(...shows), blind = shows.map((v) => best > 0.7 && v < 0.4 * best);
  // Hair grows outwards at the sides and more upwards on top.
  const way = new Float32Array(np * 3);
  for (let i = 0; i < np; i++) { const up = 0.75 * smooth(6, 11, P0[i * 3 + 1]) * (1 - smooth(0.35, 0.85, Math.abs(nor[i * 3]))); way.set(unit([nor[i * 3], nor[i * 3 + 1] + up, nor[i * 3 + 2]]), i * 3); }
  cams.forEach((v, c) => {
    if (blind[c]) return;
    const g = seenBy[c], s = v.cam.s;
    for (let i = 0; i < np; i++) {
      if (hair[i] < 0.6 || P0[i * 3 + 1] < 2) continue;
      const q = at(way, i); q[0] *= v.flip;
      const rim = 1 - Math.abs(dot(v.cam.r3, q)) / 0.35;
      if (rim <= 0) continue;
      const a = dot(v.cam.r1, q), b = -dot(v.cam.r2, q), l = Math.hypot(a, b), z = zoom(v.cam, [pos[i * 3] * v.flip, pos[i * 3 + 1], pos[i * 3 + 2]]), dx = a / l * s * z, dy = b / l * s * z;
      let end = null, gap = 0, cutOff = false, own = 0; // own: how far the head itself reaches in this direction
      for (let t = -1; t < 9; t += 0.1) {
        const x = g.uv[i * 2] + dx * t, y = g.uv[i * 2 + 1] + dy * t;
        if (!inside(v, x, y) || hidden(v, x, y)) { cutOff = true; break; }
        if (g.solid(x, y)) own = Math.max(own, t);
        if (hairAt(v, x, y) > 0.5) { end = t; gap = 0; } else if (end !== null && (gap += 0.1) > 0.5) break;
      }
      if (end === null || cutOff || end > 8.5) continue;
      found.push([i, end - own, rim * hair[i] * (v.trust || 1) * (v.kind === 'front' ? 1 : 0.7)]);
    }
  });
  const usual = found.length > 20 ? clamp(median(found.map((f) => f[1]), found.map((f) => f[2])), 0.35, 3.5) : 0.7;
  let co = new Float64Array(9); co[0] = usual;
  if (found.length > 20) {
    const F = found.map(([i, end, w]) => [basis(i), end, w]), total = F.reduce((t, f) => t + f[2], 0);
    for (let k = 0; k < 6; k++) {
      const A = new Float64Array(81), B = new Float64Array(9);
      for (const [b, end, w0] of F) {
        const miss = end - b.reduce((t, v, q) => t + v * co[q], 0), w = w0 / total / (1 + (miss / 1.2) ** 2);
        for (let p = 0; p < 9; p++) { for (let q = 0; q < 9; q++) A[p * 9 + q] += w * b[p] * b[q]; B[p] += w * b[p] * end; }
      }
      for (let p = 0; p < 9; p++) { const r = p === 0 ? 0.012 : p < 4 ? 0.02 : 0.045; A[p * 10] += r; if (!p) B[0] += r * usual; }
      co = solve(A, 9, B, 1);
    }
  }
  // What the smooth volume misses (a quiff, a parting) is added near the places where the outline shows it.
  const heads = (i) => unit([P0[i * 3] - mid0[0], P0[i * 3 + 1] - mid0[1], P0[i * 3 + 2] - mid0[2]]);
  const rest = found.filter((_, n) => n % Math.max(1, Math.round(found.length / 700)) === 0).map(([i, end, w]) => [heads(i), clamp(end - basis(i).reduce((t, v, q) => t + v * co[q], 0), -2, 3.5), w]);
  // How the hair runs inside the photo: straight hair lies in one direction, curls go every way.
  const flow = (() => {
    const v = main, { data, width } = v.image, s = v.cam.s, st = Math.max(1, s * 0.07), lum = (x, y) => { const x0 = x | 0, y0 = y | 0, a = x - x0, b = y - y0, L = (i) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11, q = (y0 * width + x0) * 4, w = width * 4; return (L(q) * (1 - a) + L(q + 4) * a) * (1 - b) + (L(q + w) * (1 - a) + L(q + w + 4) * a) * b; };
    const c = seenAt(v.cam, [0, 8, 4]), all = [], N = 6; let e0 = 0;
    for (let y = -c[1] - 9 * s; y < -c[1] + 9 * s; y += 0.8 * s) for (let x = c[0] - 11 * s; x < c[0] + 11 * s; x += 0.8 * s) {
      let xx = 0, yy = 0, xy = 0, m = 0, ok = true;
      for (let j = -N; j <= N && ok; j++) for (let i = -N; i <= N; i++) {
        const a = x + i * st, b = y + j * st; if (!inside(v, a - st - 1, b - st - 1) || !inside(v, a + st + 1, b + st + 1) || hairAt(v, a, b) < 0.8 || hidden(v, a, b)) { ok = false; break; }
        const gx = lum(a + st, b) - lum(a - st, b), gy = lum(a, b + st) - lum(a, b - st); xx += gx * gx; yy += gy * gy; xy += gx * gy; m += lum(a, b);
      }
      if (!ok) continue; const t = xx + yy, n = (2 * N + 1) ** 2; all.push([Math.hypot(xx - yy, 2 * xy) / (t + 1e-6), Math.sqrt(t / n) / (m / n + 8), m / n]); e0++;
    }
    return e0 < 12 ? null : { along: median(all.map((q) => q[0])), rough: median(all.map((q) => q[1])), light: median(all.map((q) => q[2])), n: e0 };
  })();
  const why = main.why = { usual, flow };
  // Curly or straight? Curly hair has a restless outline.
  const mess = rest.length > 20 ? Math.sqrt(rest.reduce((t, r) => t + r[1] ** 2 * r[2], 0) / rest.reduce((t, r) => t + r[2], 0)) : 0.2, curl = clamp((mess - (flow && flow.light > 34 ? 0.25 : 0.4)) / 0.7, 0, 1) * smooth(0.5, 1.6, usual + mess) * (flow ? 1 - smooth(0.42, 0.58, flow.along) : 0.6) * (longHair(main, pos, hair, hairAt, inside) ? 0 : 1);
  Object.assign(why, { mess, curl });
  const d = new Float32Array(np);
  for (let i = 0; i < np; i++) if (hair[i] > 0.02) {
    const h = heads(i); let s = 0, W = 0.2;
    for (const [q, r, w0] of rest) { const c = dot(h, q); if (c > 0.8) { const w = w0 * Math.exp((c - 1) * 34); W += w; s += w * r; } }
    d[i] = clamp(basis(i).reduce((t, v, q) => t + v * co[q], 0) + s / W, 0.3, 0.55 + 6.5 * smooth(2, 8.5, P0[i * 3 + 1]) + 2.2 * smooth(-2.5, -5.5, P0[i * 3 + 2])); // short around the ears and at the neck
  }
  if (main.hat) for (let i = 0; i < np; i++) { const flat = smooth(3.5, 6, P0[i * 3 + 1] + 0.25 * P0[i * 3 + 2] * -0.4); d[i] = Math.min(d[i], d[i] + (0.45 - d[i]) * flat); } // pressed flat under the hat
  relax(d, 3, 0.4);
  // Carve: in every real photo the hair has to stay inside the hair of that photo.
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < np; i++) if (hair[i] > 0.3 && P0[i * 3 + 1] > 1) {
      const fits = (t) => [main, ...sides].every((v) => {
        const g = seenBy[cams.indexOf(v)]; if (!g || blind[cams.indexOf(v)]) return true;
        const from = [pos[i * 3] * v.flip, pos[i * 3 + 1], pos[i * 3 + 2]], w = [way[i * 3] * v.flip, way[i * 3 + 1], way[i * 3 + 2]], k = v.cam.s * zoom(v.cam, from);
        const x = g.uv[i * 2] + dot(v.cam.r1, w) * k * t, y = g.uv[i * 2 + 1] - dot(v.cam.r2, w) * k * t;
        return !inside(v, x, y) || hidden(v, x, y) || g.solid(x, y) || hairAt(v, x, y) > 0.35;
      });
      let t = d[i]; while (t > 0.35 && !fits(t)) t -= 0.15; d[i] = Math.max(0.3, Math.min(d[i], t + 0.1));
    }
    relax(d, 2, 0.4);
  }
  const low0 = pos.slice(0, tpl.np * 3); // the head before any hair is added
  const wave = (x, y, z) => Math.sin(x * 2.1 + Math.sin(z * 1.7) * 1.4) * Math.sin(z * 1.9 + y * 1.1) + 0.5 * Math.sin(x * 4.7 + y * 3.1) * Math.sin(z * 4.3);
  for (let i = 0; i < np; i++) {
    if (hair[i] < 0.02) continue;
    const e = d[i] * hair[i] - 0.75 * curl * smooth(1, 2.6, d[i]) * hair[i], r = e + wave(...at(P0, i)) * (0.09 + 0.17 * curl) * Math.min(2.4, e);
    for (let k = 0; k < 3; k++) pos[i * 3 + k] += way[i * 3 + k] * r;
  }
  const scalp = low0;
  // Whatever was lifted is hair: no skin may be stretched up into it.
  for (let i = 0; i < np; i++) hair[i] = Math.max(hair[i], smooth(0.02, 0.22, hair[i]) * smooth(0.8, 2, d[i]));
  // Even out the hair surface only.
  for (let t = 0; t < (curl > 0.4 ? 2 : 4); t++) { const o = pos.slice(); for (let i = 0; i < np; i++) if (hair[i] > 0.5) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += o[j * 3 + k]; pos[i * 3 + k] = o[i * 3 + k] * 0.6 + s / near[i].length * 0.4; } }

  // Hair that hangs past the ears gets a shape of its own, measured from the front photo.
  const hang = longHair(main, pos, hair, hairAt, inside);
  let { index, pid, uv } = tpl, U = 9;
  const bun = hang ? null : findBun(cams, pos, hair, hairAt, inside), extra = hang || bun;
  if (extra) {
    const r = tpl.nr, hang = extra, n2 = hang.pos.length / 3;
    U = 13; uv = joinF(uv, hang.uv).map((v, i) => i % 2 ? v : i < r * 2 ? v * 9 / 13 : (9 + v * 4) / 13);
    index = joinU(index, hang.index.map((i) => i + r)); pid = joinU(pid, hang.pid.map((i) => i + np));
    const more = hang.tris.map((i) => i + np);
    tris = joinU(tris, more); skinTris = joinU(skinTris, more);
    const sets = Array.from({ length: n2 }, () => new Set());
    for (let i = 0; i < hang.tris.length; i += 3) for (let k = 0; k < 3; k++) { const a = hang.tris[i + k], b = hang.tris[i + (k + 1) % 3]; sets[a].add(b + np); sets[b].add(a + np); }
    near = near.concat(sets.map((s) => [...s]));
    P0 = joinF(P0, hang.pos); pos = joinF(pos, hang.pos); hair = joinF(hair, new Float32Array(n2).fill(1)); np += n2;
  }

  // The back photo has no face points, so line it up by the outline of the hair.
  const back = input.find((v) => v.kind === 'back');
  if (back) {
    let x0 = 1e9, x1 = -1e9, top = -1e9;
    for (let i = 0; i < np; i++) if (hair[i] > 0.5) { x0 = Math.min(x0, pos[i * 3]); x1 = Math.max(x1, pos[i * 3]); top = Math.max(top, pos[i * 3 + 1]); }
    const s = (back.hair.x1 - back.hair.x0) / (x1 - x0);
    if (isFinite(s) && x1 > x0) cams.push({ ...back, flip: 1, trust: 1, cam: { s, r1: [-1, 0, 0], r2: [0, 1, 0], r3: [0, 0, -1], tx: (back.hair.x0 + back.hair.x1) / 2 + s * (x0 + x1) / 2, ty: -back.hair.y0 - s * top } });
  }

  // ---- 4. Paint. The face comes from the front photo only. Other skin gets the same tone without
  // walls, clothes or hands from the photos. Hair takes its light and dark from every photo.
  step('paint', { pos: pos.slice(), tris: skinTris.slice(), hair: hair.slice(), hairOnly: true });
  nor = normalsOf(pos, skinTris);
  const lumAt = (v, x, y) => { const { data, width } = v.image, i = ((y | 0) * width + (x | 0)) * 4; return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; };
  const rgb = (v, x, y, o) => {
    const { data, width } = v.image, a = x | 0, b = y | 0, u = x - a, t = y - b, i = (b * width + a) * 4, r = width * 4, p = (1 - u) * (1 - t), q = u * (1 - t), m = (1 - u) * t, n = u * t;
    for (let k = 0; k < 3; k++) o[k] = data[i + k] * p + data[i + 4 + k] * q + data[i + r + k] * m + data[i + r + 4 + k] * n;
    return o;
  };
  // Typical skin and hair colour.
  const tmp = [0, 0, 0], mids = main.q.map(([x, y], i) => [x, -y, L[i]]).filter(([x, y, p]) => inside(main, x, y) && hairAt(main, x, y) < 0.2 && p[2] > 6 && p[1] < 6.5 && p[1] > -6 && Math.abs(p[0]) < 6 && !(p[1] > 2 && p[1] < 5.8) && !(p[1] < -1.8 && Math.abs(p[0]) < 3.4));
  const med = (list) => [0, 1, 2].map((k) => median(list.map((p) => p[k])));
  let skin = mids.length > 20 ? med(mids.map(([x, y]) => [...rgb(main, x, y, tmp)])) : [190, 150, 125];
  // Lamplight or a sunset makes the photo orange. Skin has only so much colour of its own; the rest is the light and is taken out.
  { const q = lab(skin), c = Math.hypot(q[1], q[2]), most = 29.5, cold = skin[0] < skin[2] * 1.22; // blue lights at night: the other way round
    if (c > most || cold) { const l = skin[0] * 0.3 + skin[1] * 0.59 + skin[2] * 0.11, k = (most + (c - most) * 0.25) / c, g = skin.map((v, i) => clamp((cold ? v * 0.3 + 0.7 * l * [1.22, 0.93, 0.77][i] : l + (v - l) * k) / Math.max(v, 8), 0.7, 1.7)); why.light = g;
      for (const im of new Set(cams.map((v) => v.image))) { const d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] *= g[0]; d[i + 1] *= g[1]; d[i + 2] *= g[2]; } } skin = skin.map((v, i) => v * g[i]); } }
  for (const v of cams) {
    const px = [], m = v.mask;
    for (let b = 6; b < m.h - 6; b += 7) for (let a = 6; a < m.w - 6; a += 7) if (m.data[b * m.w + a] > 235) { const x = m.x + a / m.w * m.size, y = m.y + b / m.h * m.size; if (inside(v, x, y)) px.push([...rgb(v, x, y, tmp)]); }
    if (px.length > 20) { const L3 = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, o = px.map((c) => [L3(c), c]).sort((a, b) => a[0] - b[0]).map((c) => c[1]); v.tone = med(o.slice(o.length * 0.42 | 0, o.length * 0.82 | 0)); v.lum = v.tone[0] * 0.3 + v.tone[1] * 0.59 + v.tone[2] * 0.11 + 14; }
  }
  const tones = [main, ...cams].filter((v) => v.tone), hairCol = tones.length ? tones[0].tone : [48, 38, 32];
  // Dark hair is never purple or blue by itself: that is the light of the sky.
  const sky = [1, 1, 1]; { const c = hairCol, q = lab(c), l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, t = smooth(125, 95, l) * smooth(34, 24, Math.hypot(q[1], q[2])); if (t && c[2] > c[1]) { const dim = 1 - 0.45 * smooth(30, 75, l), want = [1.08, 0.98, 0.9].map((v) => v * l * dim); for (let k = 0; k < 3; k++) { sky[k] = 1 + ((want[k] / Math.max(4, c[k])) - 1) * 0.92 * t; c[k] *= sky[k]; } } why.sky = sky; }
  const plainHair = (o) => { if (sky[2] === 1) return; const m = o[0] * 0.3 + o[1] * 0.59 + o[2] * 0.11, d = sky[0] * 0.3 + sky[1] * 0.59 + sky[2] * 0.11; for (let k = 0; k < 3; k++) o[k] = m * d * (0.75 * [1.08, 0.98, 0.9][k] + 0.25 * o[k] / (m + 1)); }; // every spot of it

  // Eye colour: a ring between pupil and edge of each iris.
  const iris = [];
  for (const c of [468, 473]) if (main.lm[c + 4]) for (let k = 1; k <= 4; k++) for (const f of [0.55, 0.7]) {
    const o = main.lm[c], e = main.lm[c + k], x = o[0] + (e[0] - o[0]) * f, y = -(o[1] + (e[1] - o[1]) * f); if (inside(main, x, y)) iris.push([...rgb(main, x, y, tmp)]);
  }
  const eyeCol = iris.length > 6 ? med(iris) : [80, 55, 40];
  const deep = (v, x, y) => { const r = 0.45 * v.cam.s; return Math.min(hairAt(v, x, y), hairAt(v, x - r, y), hairAt(v, x + r, y), hairAt(v, x, y - r), hairAt(v, x, y + r)); };
  // Is there a beard at all? Look above the lip, at the chin and along the jaw: a shadow is only a little darker than skin.
  const lumOf = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11, chin = [];
  main.q.forEach(([x, y], i) => { const p = L[i]; if (p && p[2] > 5 && p[1] < -1.6 && Math.abs(p[0]) < 5 && !LIPS.has(i) && inside(main, x, -y)) chin.push(lumOf(rgb(main, x, -y, tmp)) / lumOf(skin)); });
  chin.sort((a, b) => a - b);
  const beard = chin.length > 15 ? smooth(0.72, 0.52, chin[chin.length * 0.3 | 0]) : 0;
  const beardLike = (p) => { if (!beard) return 0; // dark, and not colourful: stubble or beard
    const l = p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11, s = skin[0] * 0.3 + skin[1] * 0.59 + skin[2] * 0.11, spreadOf = (Math.max(...p) - Math.min(...p)) / (l + 20);
    return beard * smooth(1, 0.8, l / s) * smooth(1.0, 0.7, spreadOf) * (p[0] >= p[2] - 6 ? 1 : 0);
  };
  const skinLike = (p) => {
    const a = p[0] + p[1] + p[2] + 12, b = skin[0] + skin[1] + skin[2] + 12;
    return (1 - smooth(0.045, 0.085, Math.hypot((p[0] + 4) / a - (skin[0] + 4) / b, (p[2] + 4) / a - (skin[2] + 4) / b))) * (1 - smooth(0.6, 1.1, Math.abs(Math.log(a / b))));
  };
  // Even out the light. Shade and glow change slowly over the face, so fit a slow curve to the skin colour
  // and divide it out. Eyebrows, beard and lips are sharp or off-colour, so the curve ignores them.
  const gain = new Float32Array(np * 3).fill(1);
  // How much of the front photo to use at each point of the skin.
  const face = new Float32Array(np), gf = project(main, pos, nor);
  const oval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109].map((i) => main.lm[i]).map(([x, y]) => [x, -y]);
  const depthIn = (x, y) => { // distance inside the outline of the face, in centimetres
    let odd = false, d = 1e9;
    for (let i = 0, j = oval.length - 1; i < oval.length; j = i++) {
      const [ax, ay] = oval[j], [bx, by] = oval[i];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd;
      const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
    }
    return (odd ? d : -d) / main.cam.s;
  };
  let yLow = -1.1, yHigh = 1.1; // the curve is only trusted at heights where skin was measured
  const slow = (i) => {
    const x = clamp(P0[i * 3] / 7, -1.1, 1.1), y = clamp((P0[i * 3 + 1] - 0.5) / 8.5, yLow, yHigh), nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
    const tipGlow = Math.exp(-((P0[i * 3]) ** 2 + (P0[i * 3 + 1] + 0.3) ** 2 + (P0[i * 3 + 2] - 12.6) ** 2) / 5);
    return [1, x, y, x * x, y * y, x * y, y * y * y, nx, ny, nz, nx * ny, tipGlow];
  };
  // Colour from all angles. Shine and shadow wander when the head turns, the colour of the skin does not:
  // so at every point of the face take the middle value of what the different angles show.
  const place = new Map(ids.map((id, i) => [id, i])), mesh = [];
  for (let i = 0; i < (front.mesh?.length || 0); i += 3) { const t = [0, 1, 2].map((k) => place.get(front.mesh[i + k])); if (!t.includes(undefined)) mesh.push([...t, ...[0, 1, 2].map((k) => (L[t[0]][k] + L[t[1]][k] + L[t[2]][k]) / 3)]); }
  const seat = new Int32Array(np * 3).fill(-1), part = new Float32Array(np * 3); // which triangle of face points a point lies in, and where
  let dense = 0;
  for (let i = 0; i < tpl.np; i++) if (P0[i * 3 + 2] > 0 && P0[i * 3 + 1] > -9 && P0[i * 3 + 1] < 9.5 && hair[i] < 0.5) {
    const p = at(P0, i), close = [];
    for (const m of mesh) { const e = (p[0] - m[3]) ** 2 + (p[1] - m[4]) ** 2 + (p[2] - m[5]) ** 2; if (e < 6) close.push([e, m]); }
    let best = 0.25;
    for (const [, m] of close.sort((a, b) => a[0] - b[0]).slice(0, 14)) {
      const a = L[m[0]], u = [0, 1, 2].map((k) => L[m[1]][k] - a[k]), v = [0, 1, 2].map((k) => L[m[2]][k] - a[k]), w = [0, 1, 2].map((k) => p[k] - a[k]);
      const uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), wu = dot(w, u), wv = dot(w, v), D = uu * vv - uv * uv || 1e-9, s = (vv * wu - uv * wv) / D, t = (uu * wv - uv * wu) / D, out = Math.max(-s, -t, s + t - 1, 0);
      if (out < best) { best = out; for (let k = 0; k < 3; k++) seat[i * 3 + k] = m[k]; part[i * 3] = 1 - s - t; part[i * 3 + 1] = s; part[i * 3 + 2] = t; }
    }
    if (seat[i * 3] >= 0) dense++;
  }
  // Put every spot of skin exactly where the face points say it is in the photo, so nose and lips cannot shift.
  const spotIn = (v, i) => { let x = 0, y = 0; for (let k = 0; k < 3; k++) { const q = v.q[seat[i * 3 + k]]; x += q[0] * part[i * 3 + k]; y -= q[1] * part[i * 3 + k]; } return [x, y]; };
  const settle = (g, v) => { // points outside the net of face points follow their neighbours
    const move = new Float32Array(np * 2), firm = new Uint8Array(np);
    for (let i = 0; i < tpl.np; i++) if (seat[i * 3] >= 0) { const [x, y] = spotIn(v, i); move[i * 2] = x - g.uv[i * 2]; move[i * 2 + 1] = y - g.uv[i * 2 + 1]; firm[i] = 1; }
    for (let t = 0; t < 40; t++) for (let i = 0; i < tpl.np; i++) if (!firm[i] && P0[i * 3 + 2] > -4) { let a = 0, b = 0; for (const j of near[i]) { a += move[j * 2]; b += move[j * 2 + 1]; } const n = near[i].length * 1.04; move[i * 2] = a / n; move[i * 2 + 1] = b / n; }
    for (let t = 0; t < 2; t++) { const o = move.slice(); for (let i = 0; i < tpl.np; i++) if (P0[i * 3 + 2] > -1) for (let k = 0; k < 2; k++) { let q = 0; for (const j of near[i]) q += o[j * 2 + k]; move[i * 2 + k] = o[i * 2 + k] * 0.4 + q / near[i].length * 0.6; } }
    for (let i = 0; i < tpl.np * 2; i++) g.uv[i] += move[i];
  };
  settle(gf, main);
  const looks = [main, ...sides, ...turns.filter((c) => c.miss < 0.6 && c.image)].map((v) => {
    const c = new Float32Array(np * 3).fill(-1), r = Math.max(0.7, v.cam.s * 0.07), o = [0, 0, 0];
    for (let i = 0; i < tpl.np; i++) {
      if (seat[i * 3] < 0 || dot(at(N0, i), v.cam.r3) < 0.38) continue;
      let x = 0, y = 0; for (let k = 0; k < 3; k++) { const q = v.q[seat[i * 3 + k]]; x += q[0] * part[i * 3 + k]; y -= q[1] * part[i * 3 + k]; }
      if (!inside(v, x - r, y - r) || !inside(v, x + r, y + r) || (v.mask && hairAt(v, x, y) > 0.4)) continue;
      o.fill(0); for (const [a, b] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) { rgb(v, x + a, y + b, tmp); for (let k = 0; k < 3; k++) o[k] += tmp[k] / 5; }
      c.set(o, i * 3);
    }
    return c;
  });
  for (const c of looks.slice(1)) { // bring every angle to the exposure of the front photo
    const both = []; for (let i = 0; i < tpl.np; i += 2) if (c[i * 3] >= 0 && looks[0][i * 3] >= 0) both.push(i);
    if (both.length < 150) { c.fill(-1); continue; }
    const f = [0, 1, 2].map((k) => clamp(median(both.map((i) => (looks[0][i * 3 + k] + 4) / (c[i * 3 + k] + 4))), 0.4, 2.5));
    for (let i = 0; i < np; i++) if (c[i * 3] >= 0) for (let k = 0; k < 3; k++) c[i * 3 + k] *= f[k];
  }
  const agreed = new Float32Array(np * 3), votes = new Uint8Array(np), shift = new Float32Array(np * 3);
  for (let i = 0; i < tpl.np; i++) {
    const all = looks.filter((c) => c[i * 3] >= 0).map((c) => at(c, i)), n = votes[i] = all.length; if (!n) continue;
    // Glare only ever adds light, so lean a little to the darker side of the middle.
    const by = all.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2]).slice(Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.6) + 1);
    for (let k = 0; k < 3; k++) { agreed[i * 3 + k] = by.reduce((t, p) => t + p[k], 0) / by.length; if (n > 3 && looks[0][i * 3] >= 0) shift[i * 3 + k] = Math.log(clamp((agreed[i * 3 + k] + 5) / (looks[0][i * 3 + k] + 5), 0.4, 2)); }
  }
  // Only used to take glare away. Measured on a scanned head, letting it change shadows as well made nothing better.
  for (let i = 0; i < tpl.np; i++) { const l = (shift[i * 3] + shift[i * 3 + 1] + shift[i * 3 + 2]) / 3, g = smooth(-0.04, -0.14, l); for (let k = 0; k < 3; k++) shift[i * 3 + k] *= g; }
  for (let t = 0; t < 2; t++) { const o = shift.slice(); for (let i = 0; i < tpl.np; i++) if (votes[i] > 3) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += o[j * 3 + k]; shift[i * 3 + k] = o[i * 3 + k] * 0.4 + s / near[i].length * 0.6; } }
  const pre = shift.map((v) => Math.exp(v));
  const spots = [];
  for (let i = 0; i < tpl.np; i++) {
    const x = gf.uv[i * 2], y = gf.uv[i * 2 + 1];
    if (P0[i * 3 + 2] < 3 || !gf.seen[i] || gf.face[i] < 0.3 || hair[i] > 0.1 || !inside(main, x, y) || depthIn(x, y) < 0.5) continue;
    const [px, py] = [Math.abs(P0[i * 3]), P0[i * 3 + 1]];
    if (py < -1.9 && py > -5.3 && px < 3.6) continue;                    // mouth
    if (py > 2.2 && py < 6.4 && px > 0.9 && px < 6) continue;            // eyes and brows
    const p = rgb(main, x, y, tmp).map((v, k) => v * pre[i * 3 + k]), a = p[0] + p[1] + p[2] + 18, b = skin[0] + skin[1] + skin[2] + 18;
    if (Math.hypot((p[0] + 6) / a - (skin[0] + 6) / b, (p[2] + 6) / a - (skin[2] + 6) / b) < 0.09) spots.push([i, p]);
  }
  if (spots.length > 200) {
    // The tone to aim for: how the skin looks where the light is good.
    const lums = spots.map(([, p]) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11).sort((a, b) => a - b), lo = lums[lums.length * 0.4 | 0], hi = lums[lums.length * 0.75 | 0];
    const lit = spots.filter(([, p]) => { const l = p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11; return l >= lo && l <= hi; });
    skin.splice(0, 3, ...med(lit.map(([, p]) => p)));
    const ys = spots.map(([i]) => (P0[i * 3 + 1] - 0.5) / 8.5).sort((a, b) => a - b); yLow = ys[ys.length * 0.04 | 0]; yHigh = ys[ys.length * 0.97 | 0];
    const S = spots.map(([i, p]) => [slow(i), p]), M = 12;
    const fits = [0, 1, 2].map((k) => {
      let c = new Float64Array(M);
      for (let it = 0; it < 12; it++) {
        const A = new Float64Array(M * M), B = new Float64Array(M);
        for (const [b, p] of S) {
          const v = Math.log((p[k] + 5) / (skin[k] + 5)), r = v - b.reduce((t, q, j) => t + q * c[j], 0), w = it ? 1 / (1 + (r / (r < 0 ? 0.13 : 0.28)) ** 2) : 1;
          for (let a = 0; a < M; a++) { for (let d = 0; d < M; d++) A[a * M + d] += w * b[a] * b[d]; B[a] += w * b[a] * v; }
        }
        for (let a = 0; a < M; a++) A[a * (M + 1)] += S.length * 0.0012;
        c = solve(A, M, B, 1);
      }
      return c;
    });
    // Only trust the curve where it was measured; the rest follows its neighbours.
    const firm = new Uint8Array(np); for (const [i] of spots) firm[i] = 1;
    for (let i = 0; i < tpl.np; i++) if (firm[i] || (P0[i * 3 + 2] > 7 && P0[i * 3 + 1] > -7 && P0[i * 3 + 1] < 6.4)) {
      firm[i] = 1;
      const b = slow(i), g = fits.map((c) => b.reduce((t, q, j) => t + q * c[j], 0)), l = (g[0] + g[1] + g[2]) / 3;
      for (let k = 0; k < 3; k++) gain[i * 3 + k] = clamp(Math.exp(-0.72 * (l + 0.95 * (g[k] - l))), 0.5, 2.6); // coloured light only partly, to stay natural
    }
    for (let t = 0; t < 60; t++) for (let i = 0; i < tpl.np; i++) if (!firm[i] && P0[i * 3 + 2] > -1) { const n = near[i]; for (let k = 0; k < 3; k++) { let s = 0; for (const j of n) s += gain[j * 3 + k]; gain[i * 3 + k] = s / n.length; } }
  }
  for (let i = 0; i < gain.length; i++) gain[i] = clamp(gain[i] * pre[i], 0.4, 2.8);
  // Never brighten a beard: it is dark because it is dark, not because of the light.
  for (let i = 0; i < tpl.np; i++) if (P0[i * 3 + 1] < -1.5 && inside(main, gf.uv[i * 2], gf.uv[i * 2 + 1])) { const m = beardLike(rgb(main, gf.uv[i * 2], gf.uv[i * 2 + 1], tmp)); for (let k = 0; k < 3; k++) if (gain[i * 3 + k] > 1) gain[i * 3 + k] = 1 + (gain[i * 3 + k] - 1) * (1 - 0.85 * m); }
  // Shadows in the eye sockets: how much lighter each point would need to be to match the rest of the face.
  const socket = new Float32Array(np * 3), around = new Float32Array(np), skinLum = skin[0] * 0.3 + skin[1] * 0.59 + skin[2] * 0.11;
  const ball = new Uint8Array(np); // the eyeballs: dark by nature, so they take the lift of the skin around them
  for (let i = 0; i < tpl.nr; i++) if (tpl.uv[i * 2] > 8 / 9 + 1e-4) ball[tpl.pid[i]] = 1;
  for (let i = 0; i < tpl.np; i++) {
    const ax = Math.abs(P0[i * 3]), y = P0[i * 3 + 1], x2 = gf.uv[i * 2], y2 = gf.uv[i * 2 + 1];
    around[i] = P0[i * 3 + 2] > 4 && inside(main, x2, y2) ? Math.exp(-(((ax - 2.9) / 2.5) ** 4) - ((y - 2.7) / 2.1) ** 4) * smooth(5.1, 4.3, y) : 0;
    if (around[i] < 0.01 || ball[i]) continue;
    rgb(main, x2, y2, tmp);
    for (let k = 0; k < 3; k++) socket[i * 3 + k] = Math.log(clamp((skin[k] * 0.97 + 6) / (tmp[k] * gain[i * 3 + k] + 6), 1, 2.4));
  }
  for (let t = 0; t < 14; t++) { const o = socket.slice(); for (let i = 0; i < tpl.np; i++) if (around[i] > 0.01 && !ball[i]) for (let k = 0; k < 3; k++) { let s = 0, W = 0; for (const j of near[i]) if (around[j] > 0.01 && !ball[j]) { s += o[j * 3 + k]; W++; } if (W) socket[i * 3 + k] = o[i * 3 + k] * 0.4 + s / W * 0.6; } }
  for (const s of [1, -1]) {
    const rim = [0, 0, 0]; let n = 0;
    for (let i = 0; i < tpl.np; i++) if (!ball[i] && P0[i * 3] * s > 0 && near[i].some((j) => ball[j]) && P0[i * 3 + 1] > 0) { n++; for (let k = 0; k < 3; k++) rim[k] += socket[i * 3 + k]; }
    const even = (rim[0] + rim[1] + rim[2]) / 3 / (n || 1) * 0.75; // no colour cast on the white of the eye
    for (let i = 0; i < tpl.np; i++) if (ball[i] && P0[i * 3] * s > 0 && P0[i * 3 + 1] > 0) { around[i] = 1; for (let k = 0; k < 3; k++) socket[i * 3 + k] = even; }
  }
  for (let i = 0; i < tpl.np; i++) for (let k = 0; k < 3; k++) socket[i * 3 + k] *= around[i];
  const lit = (i, o) => { for (let k = 0; k < 3; k++) o[k] = Math.min(255, o[k] * gain[i * 3 + k]); return o; };
  for (let i = 0; i < tpl.np; i++) {
    const x = gf.uv[i * 2], y = gf.uv[i * 2 + 1], z = P0[i * 3 + 2], py = P0[i * 3 + 1];
    if (z < 0 || py < -9 || !gf.seen[i] || !inside(main, x, y) || gf.face[i] < 0.1) continue;
    const e = depthIn(x, y), high = py > 6; // the forehead reaches past the outline, up to the hair
    const low = py < -1.5, side0 = high ? 1 : low && beard > 0.3 ? smooth(0, 0.5, e) : beard > 0.3 ? smooth(0.1, 1.2, e) : smooth(0.2, 1.7, e), top = smooth(4.5, 7.5, py), r4 = main.cam.s * 0.25, bare = 1 - smooth(0.2, 0.55, Math.max(hairAt(main, x, y), hairAt(main, x - r4, y), hairAt(main, x + r4, y))),
      open = smooth(-4.5, -3.2, e) * bare * smooth(3.2, 5, z), edge = side0 * (1 - top) + Math.max(smooth(-0.5, 0.6, e) * bare, open) * top, inner = Math.max(smooth(beard > 0.3 ? 0.6 : 0.8, beard > 0.3 ? 1.4 : 1.8, e) * (1 - smooth(5.6, 7.4, py)), open * smooth(5.6, 7.4, py));
    lit(i, rgb(main, x, y, tmp));
    face[i] = edge * smooth(0.18, 0.5, gf.face[i]) * Math.max(inner, skinLike(tmp), low ? beardLike(tmp) : 0);
  }
  const calm = face.slice(); relax(calm, 2, 0.5); for (let i = 0; i < np; i++) face[i] = Math.min(face[i], calm[i] * 1.3);

  // Cheeks and jaw from the side photos, where the front photo only grazes them.
  const wings = sides.map((v) => {
    const g = project({ ...v, flip: 1 }, pos, nor), w = new Float32Array(np), tune = new Float32Array(np * 3), firm = new Uint8Array(np), o = [0, 0, 0];
    settle(g, v);
    for (let i = 0; i < tpl.np; i++) {
      const x = g.uv[i * 2], y = g.uv[i * 2 + 1], z = P0[i * 3 + 2], py = P0[i * 3 + 1];
      if (z < 0.6 || py < -8.6 || py > 9 || !g.seen[i] || !inside(v, x, y) || g.face[i] < 0.25 || hair[i] > 0.5 || seat[i * 3] < 0 || hairAt(v, x, y) > 0.6) continue;
      w[i] = smooth(0.25, 0.65, g.face[i]) * smooth(0.6, 2, z);
      // Brightness and colour of the side photo are tuned to the front photo where both show the same skin.
      if (face[i] > 0.5 && gf.face[i] > 0.4 && g.face[i] > 0.4) {
        const r = v.cam.s * 0.12, q = main.cam.s * 0.12, a = [0, 0, 0], b = [0, 0, 0];
        for (const [m, n] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) { if (inside(v, x + m * r, y + n * r)) { rgb(v, x + m * r, y + n * r, o); for (let k = 0; k < 3; k++) a[k] += o[k]; } if (inside(main, gf.uv[i * 2] + m * q, gf.uv[i * 2 + 1] + n * q)) { rgb(main, gf.uv[i * 2] + m * q, gf.uv[i * 2 + 1] + n * q, o); for (let k = 0; k < 3; k++) b[k] += o[k] * gain[i * 3 + k]; } }
        firm[i] = 1; for (let k = 0; k < 3; k++) tune[i * 3 + k] = Math.log(clamp((b[k] + 25) / (a[k] + 25), 0.4, 2.5));
      }
    }
    const list = []; for (let i = 0; i < tpl.np; i++) if (firm[i]) list.push(i);
    if (list.length < 80) return null;
    const mean = [0, 1, 2].map((k) => median(list.map((i) => tune[i * 3 + k])));
    for (let i = 0; i < tpl.np; i++) if (!firm[i]) for (let k = 0; k < 3; k++) tune[i * 3 + k] = mean[k];
    for (let t = 0; t < 40; t++) { const c = tune.slice(); for (let i = 0; i < tpl.np; i++) if (P0[i * 3 + 2] > -1) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += c[j * 3 + k]; tune[i * 3 + k] = s / near[i].length * 0.995 + mean[k] * 0.005; } }
    for (let i = 0; i < tune.length; i++) tune[i] = Math.exp(tune[i]);
    for (let i = 0; i < tpl.np; i++) if (w[i]) { // no walls, no ears, no cables
      rgb(v, g.uv[i * 2], g.uv[i * 2 + 1], o); for (let k = 0; k < 3; k++) o[k] *= tune[i * 3 + k];
      w[i] *= Math.max(skinLike(o), P0[i * 3 + 1] < 1.5 ? beardLike(o) : 0);
    }
    for (let t = 0; t < 2; t++) { const e = w.slice(); for (let i = 0; i < tpl.np; i++) for (const j of near[i]) if (e[j] < w[i]) w[i] = Math.min(w[i], e[j] + 0.25); } // the rim of what a photo shows is the least sure
    const c = w.slice(); relax(c, 2, 0.5); for (let i = 0; i < np; i++) w[i] = Math.min(w[i], c[i] * 1.3);
    return { v, uv: g.uv, w, tune };
  }).filter(Boolean);

  // The inside of the nose is dark, whatever the photo shows at that spot.
  const cave = new Float32Array(np);
  for (let i = 0; i < NOSTRILS.length; i += 2) cave[NOSTRILS[i]] = smooth(0.55, 0.8, NOSTRILS[i + 1] / 100);

  // A blurred copy of the photo; the difference to it shows wrinkles, pores and stubble as fine relief.
  const Q = 3, qw = Math.ceil(main.image.width / Q), qh = Math.ceil(main.image.height / Q), soft = new Float32Array(qw * qh);
  for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) soft[y * qw + x] = lumAt(main, Math.min(x * Q + 1, main.image.width - 1), Math.min(y * Q + 1, main.image.height - 1));
  const R = Math.max(1, Math.round(main.cam.s * 0.16 / Q));
  for (let pass = 0; pass < 2; pass++) for (const [stride, len, lines, jump] of [[1, qw, qh, qw], [qw, qh, qw, 1]]) for (let l = 0; l < lines; l++) {
    const line = new Float32Array(len); for (let i = 0; i < len; i++) line[i] = soft[l * jump + i * stride];
    let s = 0; for (let i = -R; i <= R; i++) s += line[clamp(i, 0, len - 1)];
    for (let i = 0; i < len; i++) { soft[l * jump + i * stride] = s / (2 * R + 1); s += line[Math.min(i + R + 1, len - 1)] - line[Math.max(i - R, 0)]; }
  }
  const calmAt = (x, y) => { const a = Math.min(qw - 2, x / Q | 0), b = Math.min(qh - 2, y / Q | 0), u = x / Q - a, t = y / Q - b, i = b * qw + a; return (soft[i] * (1 - u) + soft[i + 1] * u) * (1 - t) + (soft[i + qw] * (1 - u) + soft[i + qw + 1] * u) * t; };

  // Skin that is not taken from the photo: spread the colour of the face edge outwards, fading to the usual tone.
  const col = new Float32Array(np * 3), known = new Uint8Array(np);
  for (let i = 0; i < np; i++) {
    const beardy = P0[i * 3 + 1] < -1.5, ok = () => Math.max(skinLike(tmp), beardy ? beardLike(tmp) : 0) > 0.5, wing = wings.find((q) => q.w[i] > 0.45);
    if (face[i] > 0.6 && hair[i] < 0.3) { lit(i, rgb(main, gf.uv[i * 2], gf.uv[i * 2 + 1], tmp)); if (ok()) { known[i] = 1; col.set(tmp, i * 3); continue; } }
    if (wing && hair[i] < 0.3) { rgb(wing.v, wing.uv[i * 2], wing.uv[i * 2 + 1], tmp); for (let k = 0; k < 3; k++) tmp[k] *= wing.tune[i * 3 + k]; if (ok()) { known[i] = 1; col.set(tmp, i * 3); continue; } }
    col.set(skin, i * 3);
  }
  // Start from the calm tone of the skin near the edge, not from single spots, and let it fade slowly: no streaks and no patches on the side of the face.
  const seed = col.slice(); for (let t = 0; t < 10; t++) { const o = seed.slice(); for (let i = 0; i < tpl.np; i++) if (known[i]) for (let k = 0; k < 3; k++) { let q = o[i * 3 + k], n = 1; for (const j of near[i]) if (known[j]) { q += o[j * 3 + k]; n++; } seed[i * 3 + k] = q / n; } }
  const own = beard > 0.3 ? null : col.slice(); if (own) for (let i = 0; i < tpl.np; i++) if (known[i]) for (let k = 0; k < 3; k++) col[i * 3 + k] = seed[i * 3 + k];
  for (let t = 0; t < 160; t++) for (let m = 0; m < np; m++) { const i = t & 1 ? np - 1 - m : m; if (known[i]) continue;
    const n = near[i]; let r = skin[0] * 0.03, g = skin[1] * 0.03, b = skin[2] * 0.03;
    for (const j of n) { r += col[j * 3]; g += col[j * 3 + 1]; b += col[j * 3 + 2]; }
    const W = n.length + 0.03; col[i * 3] = r / W; col[i * 3 + 1] = g / W; col[i * 3 + 2] = b / W;
  }

  if (own) for (let i = 0; i < tpl.np; i++) if (known[i]) for (let k = 0; k < 3; k++) col[i * 3 + k] = own[i * 3 + k] * 0.4 + col[i * 3 + k] * 0.6;

  // The calm colour of the skin around every point, against pale or dark blotches.
  const around2 = col.slice(); for (let t = 0; t < 14; t++) { const o = around2.slice(); for (let i = 0; i < tpl.np; i++) { const n = near[i]; for (let k = 0; k < 3; k++) { let q = 0; for (const j of n) q += o[j * 3 + k]; around2[i * 3 + k] = o[i * 3 + k] * 0.3 + q / n.length * 0.7; } } }

  // Where hair begins, the skin gets a soft shadow, so hair and forehead belong together.
  const root = hair.slice(); relax(root, 5, 0.3);
  const rootShade = Float32Array.from(root, (h, i) => i < tpl.np && P0[i * 3 + 1] > -1 ? 1 - 0.3 * smooth(0.05, 0.6, h) : 1);

  // A soft shadow under the jaw and behind the ears.
  for (let i = 0; i < tpl.np; i++) if (!known[i]) {
    const y = P0[i * 3 + 1], z = P0[i * 3 + 2], s = 1 - 0.24 * smooth(0.15, 0.95, -nor[i * 3 + 1]) * smooth(-4, -6.5, y) * smooth(-2, 3, z) - 0.12 * smooth(-7, -8.6, y) * smooth(-13, -9, y) * smooth(0, 5, z);
    for (let k = 0; k < 3; k++) col[i * 3 + k] *= s;
  }

  // Beard: how dense it is at every point, joined up with the sideburns.
  const stubble = new Float32Array(np);
  if (beard > 0.3) {
    for (let i = 0; i < tpl.np; i++) if (known[i] && P0[i * 3 + 1] < (Math.abs(P0[i * 3]) < 4.6 ? -1.9 : 1.5) && P0[i * 3 + 2] > 0) stubble[i] = beardLike(at(col, i)) * (hair[i] < 0.5 ? 1 : 0);
    relax(stubble, 2, 0.4);
    let sum = 0, n = 0; for (let i = 0; i < tpl.np; i++) { const x = Math.abs(P0[i * 3]), y = P0[i * 3 + 1], z = P0[i * 3 + 2]; if (x > 5 && y < -2 && y > -5 && z > 1 && z < 5) { sum += stubble[i]; n++; } }
    const jaw = n ? sum / n : 0;
    if (jaw > 0.12) for (let i = 0; i < tpl.np; i++) {
      const x = Math.abs(P0[i * 3]), y = P0[i * 3 + 1], z = P0[i * 3 + 2], strip = smooth(5, 5.9, x) * smooth(1.3, 2, z) * smooth(5.4, 4, z) * smooth(-4.6, -3.2, y + (z - 2) * 0.3) * smooth(1.8, 0.8, y) * (hair[i] < 0.5 ? 1 : 0);
      stubble[i] = Math.max(stubble[i], strip * Math.min(0.7, jaw * 1.4));
    }
    relax(stubble, 1, 0.5);
    // The skin under it is a little darker too, also where no photo shows it.
    for (let i = 0; i < tpl.np; i++) if (!known[i]) for (let k = 0; k < 3; k++) col[i * 3 + k] *= 1 - 0.4 * stubble[i];
  }

  // Hair: which photos show each point well.
  const shots = cams.filter((v) => v.tone).map((v) => {
    const g = v === main ? gf : project(v, pos, nor), w = new Float32Array(np);
    for (let i = 0; i < np; i++) if (hair[i] > 0.05 && g.seen[i]) { const x = g.uv[i * 2], y = g.uv[i * 2 + 1]; if (inside(v, x, y)) w[i] = smooth(0.2, 0.8, g.face[i]) * (v.trust || 1) * smooth(0.4, 0.9, deep(v, x, y)); }
    const o = w.slice(); relax(w, 3, 0.4); for (let i = 0; i < np; i++) w[i] = Math.min(w[i], o[i] * 1.5);
    return { v, uv: g.uv, w };
  });

  const H = 1408, TW = 320 * U, out = new Uint8ClampedArray(TW * H * 4);
  const grain = Float32Array.from({ length: 65536 }, (_, i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); });
  const hash = (a, b) => grain[((b & 255) * 197 & 255) << 8 | (a & 255)];
  const noise = (x, y) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, t = y - b, f = u * u * (3 - 2 * u), g = t * t * (3 - 2 * t); return (hash(a, b) * (1 - f) + hash(a + 1, b) * f) * (1 - g) + (hash(a, b + 1) * (1 - f) + hash(a + 1, b + 1) * f) * g; };
  const relief = new Uint8ClampedArray(TW * H).fill(128), skinArea = new Uint8ClampedArray(TW * H).fill(255), eyes = new Uint8ClampedArray(TW * H * 3);
  // Between the lips: teeth are bright by nature, that is no glare.
  const lipsIn = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95].map((i) => main.lm[i]).map(([x, y]) => [x, -y]), lipBox = [Math.min(...lipsIn.map((p) => p[0])), Math.max(...lipsIn.map((p) => p[0])), Math.min(...lipsIn.map((p) => p[1])), Math.max(...lipsIn.map((p) => p[1]))], within = (x, y) => { const m = main.cam.s * 0.12; if (x < lipBox[0] - m || x > lipBox[1] + m || y < lipBox[2] - m || y > lipBox[3] + m) return false; let odd = false, d = 1e9; for (let i = 0, j = lipsIn.length - 1; i < lipsIn.length; j = i++) { const [ax, ay] = lipsIn[j], [bx, by] = lipsIn[i]; if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd; const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0, 1); d = Math.min(d, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))); } return odd || d < m; };
  let seenPx = 0; const share = Math.round(TW * H / 30);
  let painted = 0; // colour points taken straight from the photos
  const PA = TW * 8 / U, PB = TW * 9 / U, tex = [0, 0, 0], g2 = [0, 0, 0], loc = [0, 0, 0];
  raster(index, TW, H, (i) => [uv[i * 2] * TW, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    if (++seenPx % share === 0) step('paint', null, 0.2 + 0.6 * Math.min(1, seenPx / (TW * H * 0.78)));
    const a = pid[ia], b = pid[ib], c = pid[ic], xx = px % TW, patch = xx > PA && xx < PB, i = px * 4;
    const h = patch ? 0 : hair[a] * u + hair[b] * w + hair[c] * t;
    let f = patch ? 1 : face[a] * u + face[b] * w + face[c] * t;
    const a2 = a * 2, b2 = b * 2, c2 = c * 2, a3 = a * 3, b3 = b * 3, c3 = c * 3;
    let r = 0, g = 0, bl = 0;
    if (h < 0.99) {
      const yy = (px / TW) | 0, v = 0.965 + 0.025 * hash(xx, yy) + 0.045 * noise(xx * 0.176, yy * 0.16);
      r = (col[a3] * u + col[b3] * w + col[c3] * t) * v; g = (col[a3 + 1] * u + col[b3 + 1] * w + col[c3 + 1] * t) * v; bl = (col[a3 + 2] * u + col[b3 + 2] * w + col[c3 + 2] * t) * v;
    }
    if (f > 0.01) {
      const x = gf.uv[a2] * u + gf.uv[b2] * w + gf.uv[c2] * t, y = gf.uv[a2 + 1] * u + gf.uv[b2 + 1] * w + gf.uv[c2 + 1] * t;
      if (inside(main, x, y)) { rgb(main, x, y, tex); for (let k = 0; k < 3; k++) tex[k] *= gain[a3 + k] * u + gain[b3 + k] * w + gain[c3 + k] * t; f = smooth(0, 1, f);
        if (!patch && !within(x, y)) { // take the white glare off nose and forehead
          const l = (tex[0] * 0.3 + tex[1] * 0.59 + tex[2] * 0.11) / skinLum, over = smooth(1.05, 1.32, l);
          if (over) for (let k = 0; k < 3; k++) tex[k] += (skin[k] * (1.05 + 0.08 * Math.min(1, l - 1)) - tex[k]) * over * 0.88;
        }
        for (let k = 0; k < 3; k++) eyes[px * 3 + k] = (socket[a3 + k] * u + socket[b3 + k] * w + socket[c3 + k] * t) * 280 * f * (1 - h);
        if (!patch) { // glare is not a bump: bright detail counts little, dark detail (pores, wrinkles, stubble) fully
          const m = calmAt(x, y), e = (lumAt(main, x, y) * 0.25 + lumAt(main, x + 1, y) * 0.25 + lumAt(main, x, y + 1) * 0.25 + lumAt(main, x + 1, y + 1) * 0.25 - m) / (m + 25), g0 = (gain[a3] + gain[a3 + 1]) / 2, flat = smooth(1.35, 1.05, m * g0 / skinLum);
          relief[px] = 128 + clamp(e > 0 ? e * 0.35 : e, -0.5, 0.5) * 254 * f * (1 - h) * flat;
        } r += (tex[0] - r) * f; g += (tex[1] - g) * f; bl += (tex[2] - bl) * f; } else f = 0;
    }
    if (!patch && h < 0.9) for (const q of wings) {
      let k = q.w[a] * u + q.w[b] * w + q.w[c] * t; if (k < 0.02) continue;
      const own = f * f, m = k * k / (k * k + own * 1.6 + 1e-6) * smooth(0, 0.35, k), x = q.uv[a2] * u + q.uv[b2] * w + q.uv[c2] * t, y = q.uv[a2 + 1] * u + q.uv[b2 + 1] * w + q.uv[c2 + 1] * t, z = P0[a3 + 2] * u + P0[b3 + 2] * w + P0[c3 + 2] * t, lead = m * smooth(9.2, 7.2, z);
      if (lead < 0.01 || !inside(q.v, x, y)) continue;
      rgb(q.v, x, y, tex); for (let n = 0; n < 3; n++) g2[n] = tex[n] * (q.tune[a3 + n] * u + q.tune[b3 + n] * w + q.tune[c3 + n] * t); for (let n = 0; n < 3; n++) loc[n] = around2[a3 + n] * u + around2[b3 + n] * w + around2[c3 + n] * t; const l = (g2[0] * 0.3 + g2[1] * 0.59 + g2[2] * 0.11) / (loc[0] * 0.3 + loc[1] * 0.59 + loc[2] * 0.11), over = smooth(1.03, 1.2, l) * 0.9;
      for (let n = 0; n < 3; n++) g2[n] += (loc[n] * 1.03 - g2[n]) * over;
      r += (g2[0] - r) * lead; g += (g2[1] - g) * lead; bl += (g2[2] - bl) * lead; painted++;
    }
    if (f > 0.3) painted++;
    if (!patch) { const k = cave[a] * u + cave[b] * w + cave[c] * t; if (k > 0.01) { r += (skin[0] * 0.17 - r) * k; g += (skin[1] * 0.12 - g) * k; bl += (skin[2] * 0.12 - bl) * k; } }
    if (!patch) { const d = rootShade[a] * u + rootShade[b] * w + rootShade[c] * t; r *= d; g *= d; bl *= d; }
    if (h > 0.01) {
      let W = 0.02, l = 0.02, hr = 0, hg = 0, hb = 0;
      for (const s of shots) {
        let k = s.w[a] * u + s.w[b] * w + s.w[c] * t; if (k < 0.01) continue;
        const x = s.uv[a2] * u + s.uv[b2] * w + s.uv[c2] * t, y = s.uv[a2 + 1] * u + s.uv[b2 + 1] * w + s.uv[c2 + 1] * t;
        if (!inside(s.v, x, y)) continue;
        k *= k; W += k; rgb(s.v, x, y, tex); plainHair(tex); hr += k * tex[0]; hg += k * tex[1]; hb += k * tex[2]; l += k * clamp((lumAt(s.v, x, y) + 14) / s.v.lum, 0.45, 1.55);
      }
      l /= W;
      const X = P0[a3] * u + P0[b3] * w + P0[c3] * t, Y = P0[a3 + 1] * u + P0[b3 + 1] * w + P0[c3 + 1] * t, Z = P0[a3 + 2] * u + P0[b3 + 2] * w + P0[c3 + 2] * t + 1.5, an = Math.atan2(X, Z), bend = noise(an * 5, Y * 0.5) * 1.6;
      const guess = 1 - smooth(0.05, 0.4, W), v = 1 + (0.35 + 0.65 * guess) * ((noise(an * 95 + bend * 4, Y * 0.55) - 0.5) * 0.45 + (noise(an * 26 + bend * 2, Y * 0.35) - 0.5) * 0.3);
      // At the hairline the front photo already shows the real roots, so keep it there.
      const m = smooth(0.15, 0.75, h), k = l * v;
      const own = 0.8 * (1 - guess) / W; r += (hairCol[0] * k * (1 - own * W) + hr * own * v - r) * m; g += (hairCol[1] * k * (1 - own * W) + hg * own * v - g) * m; bl += (hairCol[2] * k * (1 - own * W) + hb * own * v - bl) * m; // the real colours where the photo shows them
    }
    skinArea[px] = patch ? (xx > PA ? 90 : 0) : 255 * (1 - smooth(0.15, 0.75, h));
    out[i] = r; out[i + 1] = g; out[i + 2] = bl; out[i + 3] = 255;
  });
  const bx = Math.round(tpl.base[0] / U * TW), by = Math.round(tpl.base[1] * H);
  for (let y = by - 10; y < by + 10; y++) for (let x = bx - 4; x < bx + 7; x++) out.set([skin[0] * 0.8, skin[1] * 0.8, skin[2] * 0.8, 255], (y * TW + x) * 4);
  bleed(out, TW, H, skinArea, skin);
  // Were the eyes shut in the front photo?
  const span = (a, b) => Math.hypot(main.lm[a][0] - main.lm[b][0], main.lm[a][1] - main.lm[b][1]), gapOf = (t, b, l, r) => span(t, b) / (span(l, r) || 1), shut = (gapOf(159, 145, 33, 133) + gapOf(386, 374, 362, 263)) / 2;
  // An open mouth: teeth and tongue come straight from the photo, between the inner edges of the lips.
  let mouth = null; {
    const UP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], LOW = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308], q = (i) => [main.lm[i][0], -main.lm[i][1]], wide = Math.hypot(q(78)[0] - q(308)[0], q(78)[1] - q(308)[1]), open = [82, 13, 312].reduce((s, u, k) => { const l = [87, 14, 317][k]; return s + Math.hypot(q(u)[0] - q(l)[0], q(u)[1] - q(l)[1]); }, 0) / 3 / wide;
    // The points of the lips can lie wrong in a wide smile. The white of the teeth shows where the mouth really ends.
    const A = UP.map(q), B = LOW.map(q), side = [q(308)[0] - q(78)[0], q(308)[1] - q(78)[1]].map((v) => v / wide), up2 = [side[1], -side[0]], ref = lumOf(skin), warm = (c) => (c[0] - c[2]) / (c[0] + c[1] + c[2] + 1), sw = warm(skin), pink = (c) => (c[0] - c[1]) / (c[0] + c[1] + c[2] + 1), sp = pink(skin), tooth = (x, y) => { if (!inside(main, x, y)) return false; rgb(main, x, y, tmp); return lumOf(tmp) > ref * 1.06 && (pink(tmp) < sp * 0.62 || warm(tmp) < sw * 0.5) && pink(tmp) < sp * 0.9 + 0.01; };
    const reach = (p, d) => { let end = 0, miss = 0; for (let t = 0.02; t < 0.32; t += 0.01) { const x = p[0] + up2[0] * d * t * wide, y = p[1] + up2[1] * d * t * wide; if (tooth(x, y)) { end = t; miss = 0; } else if ((miss += 0.01) > 0.045) break; } return end; };
    const grow = [[A, 1], [B, -1]].map(([l, d]) => { const e = l.map((p, i) => (i === 0 || i === 10 ? 0 : reach(p, d))), m = e.map((v, i) => (i === 0 || i === 10 ? 0 : [e[i - 1], v, e[i + 1]].sort((a, b) => a - b)[1])); return m.map((v, i) => (i === 0 || i === 10 ? 0 : (m[i - 1] + v * 2 + m[i + 1]) / 4)); }), more = Math.max(...grow[0], ...grow[1]);
    if (more > 0.03) for (const [k, l, d] of [[0, A, 1], [1, B, -1]]) l.forEach((p, i) => { p[0] += up2[0] * d * grow[k][i] * wide; p[1] += up2[1] * d * grow[k][i] * wide; });
    let bite = 0, all = 0; for (let i = 1; i < 10; i++) for (let v = 0.1; v < 0.95; v += 0.1) { const x = A[i][0] + (B[i][0] - A[i][0]) * v, y = A[i][1] + (B[i][1] - A[i][1]) * v; if (!inside(main, x, y)) continue; all++; if (tooth(x, y)) bite++; else { rgb(main, x, y, tmp); if (lumOf(tmp) < ref * 0.3) bite++; } } // teeth, or the dark inside of an open mouth
    why.bite = [open, more, bite, all, ref, sp, sw]; if ((open > 0.045 || more > 0.05) && (bite > all * (open > 0.1 ? 0.12 : 0.3) || (more > 0.09 && bite > all * 0.14))) {
      const cr = (a, t) => { const s = t * 10, i = Math.min(9, s | 0), f = s - i, g = (k) => a[Math.min(10, Math.max(0, k))], [p0, p1, p2, p3] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * f + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f * f + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * f ** 3)); };
      const spot = (t, v) => { const a = cr(A, t), b = cr(B, t), w = -0.09 + 1.18 * v; return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w]; }; // a little over the edge of the lips
      const near3 = []; for (let k = 0; k < skinTris.length; k += 3) { const s = [skinTris[k], skinTris[k + 1], skinTris[k + 2]]; if (s.every((n) => n < tpl.np && P0[n * 3 + 2] > 5.5 && Math.abs(P0[n * 3]) < 4.6 && P0[n * 3 + 1] < -1 && P0[n * 3 + 1] > -6.5)) near3.push(s); }
      const nx = 40, ny = 8, on = [], by = [];
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { // the place on the model that shows this part of the photo
        const [X, Y] = spot(i / nx, j / ny); let best = -1e9, hit = null, close = 1e9, alt = null;
        for (const [a, b, c] of near3) { const ax = gf.uv[a * 2], ay = gf.uv[a * 2 + 1], bx = gf.uv[b * 2], by2 = gf.uv[b * 2 + 1], cx = gf.uv[c * 2], cy = gf.uv[c * 2 + 1], det = (bx - ax) * (cy - ay) - (cx - ax) * (by2 - ay); if (Math.abs(det) < 1e-9) continue; const u = ((X - ax) * (cy - ay) - (cx - ax) * (Y - ay)) / det, w = ((bx - ax) * (Y - ay) - (X - ax) * (by2 - ay)) / det; const d = (X - ax) ** 2 + (Y - ay) ** 2; if (d < close) { close = d; alt = [a, b, c, 1, 0, 0]; } if (u < -0.01 || w < -0.01 || u + w > 1.01) continue; const z = pos[a * 3 + 2] * (1 - u - w) + pos[b * 3 + 2] * u + pos[c * 3 + 2] * w; if (z > best) { best = z; hit = [a, b, c, 1 - u - w, u, w]; } }
        const h = hit || alt; on.push(h[0], h[1], h[2]); by.push(h[3], h[4], h[5]);
      }
      const tw = 512, th = 176, data = new Uint8ClampedArray(tw * th * 4), lips = [...new Set(on)], tone = [0, 1, 2].map((k) => { const v = lips.map((n) => gain[n * 3 + k]).sort((a, b) => a - b); return clamp(v[v.length >> 1], 0.8, 1.5); }), even = tone.reduce((a, b) => a + b) / 3;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const t = (x + 0.5) / tw, v = (y + 0.5) / th, [X, Y] = spot(t, v), i = (y * tw + x) * 4; rgb(main, clamp(X, 1, main.image.width - 3), clamp(Y, 1, main.image.height - 3), tmp); for (let k = 0; k < 3; k++) data[i + k] = tmp[k] * (even * 0.75 + tone[k] * 0.25); data[i + 3] = 255 * smooth(0, 0.07, v) * smooth(1, 0.93, v) * smooth(0, 0.03, t) * smooth(1, 0.97, t); }
      mouth = { nx, ny, on: Uint32Array.from(on), by: Float32Array.from(by), data, w: tw, h: th };
    }
  }
  return { why, tied: !hang && !bun && curl < 0.38 && !(baldW && bald / baldW > 0.5), shut, mouth, beard, bare, scalp, look: { skin: [...skin], hair: hairCol, eye: eyeCol }, eyes, shape: { ids, X }, rest: P0, relief, skinArea, points: painted, angles: looks.length, pos, hair, index, pid, uv, tris, skinTris, base: [tpl.base[0] / U, tpl.base[1]], longHair: !!hang, texture: { data: out, width: TW, height: H }, curl, strands: hang || curl < 0.38 ? null : growStrands({ pos, nor, near, skinTris, hair, deep: d, curl, views: [main, ...sides].filter((v) => !blind[cams.indexOf(v)]), hairAt, inside, rgb, hairCol }), whiskers: growBeard({ pos, nor, skinTris, stubble, hairCol, col }), length: clamp(usual * 0.3, 0.12, 0.4) + 0.12 * curl, used: 1 + sides.length + (back ? 1 : 0), miss: sides.map((c) => c.miss), bun: !!bun };
}

export const joinF = (a, b) => { const r = new Float32Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
export const joinU = (a, b) => { const r = new Uint32Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };

/** Loose curly hair: single strands in locks. Where a photo shows the hair, a strand takes its colour from exactly that spot
    and ends where the hair ends in the photo. */
export function growStrands({ pos, nor, near, skinTris, hair, deep, curl, views, hairAt, inside, rgb, hairCol }) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const STEPS = 9, FINE = 2, OUT = (STEPS - 1) * FINE + 1, LOCKS = 2000, EACH = 26, tris = [], sum = [];
  let total = 0;
  for (let k = 0; k < skinTris.length; k += 3) {
    const [a, b, c] = [skinTris[k], skinTris[k + 1], skinTris[k + 2]]; if (Math.min(hair[a], hair[b], hair[c]) < 0.55) continue;
    const A = at(pos, a), u = at(pos, b).map((v, q) => v - A[q]), w = at(pos, c).map((v, q) => v - A[q]);
    total += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) * (0.02 + smooth(0.7, 2.2, deep[a])); tris.push(k); sum.push(total);
  }
  if (tris.length < 50) return null;
  const real = views.filter((v) => v.tone), tones = real.map((v) => Math.max(14, v.tone[0] * 0.3 + v.tone[1] * 0.59 + v.tone[2] * 0.11));
  // The head without hair hides nothing in front of it, so only "is there hair in the photo" counts.
  const place = (v, p) => { const q = seenAt(v.cam, [p[0] * v.flip, p[1], p[2]]); return [q[0], -q[1]]; };
  const P = new Float32Array(LOCKS * EACH * OUT * 3), C = new Uint8Array(LOCKS * EACH * OUT * 3), root = new Uint16Array(LOCKS * EACH * OUT), line = new Uint32Array(LOCKS * EACH * OUT * 2), tmp = [0, 0, 0], KP = [], KC = []; let nl = 0;
  let n = 0;
  for (let l = 0; l < LOCKS; l++) {
    const pick = rnd() * total; let lo = 0, hi = sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m] < pick) lo = m + 1; else hi = m; }
    const k = tris[lo], ids = [skinTris[k], skinTris[k + 1], skinTris[k + 2]]; let u = rnd(), w = rnd(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
    const mix = (f) => [0, 1, 2].map((q) => f[ids[0] * 3 + q] * (1 - u - w) + f[ids[1] * 3 + q] * u + f[ids[2] * 3 + q] * w);
    const o = mix(pos), N = unit(mix(nor)), D = deep[ids[0]], tall = smooth(0.7, 2.6, D);
    // The way this lock falls: away from the crown at the sides and the back, up and over at the top front.
    const out = unit([o[0], o[1] - 9, o[2] + 3.5]), swing = [Math.sin(o[1] * 1.1 + 2 * Math.sin(o[2])), 0.5 + Math.sin(o[0] * 1.2 + 1.7 * Math.sin(o[1])), Math.sin(o[0] * 0.9 + 2 * Math.sin(o[1] * 0.8))];
    let fall = [0, 1, 2].map((q) => out[q] * 0.6 + (q === 1 ? -0.9 * (1 - 0.6 * tall) : 0) + swing[q] * (0.35 + 0.75 * curl * tall) + (rnd() - 0.5) * 0.5);
    const away = dot(fall, N); fall = unit(fall.map((v, q) => v - N[q] * away));
    const side = unit([N[1] * fall[2] - N[2] * fall[1], N[2] * fall[0] - N[0] * fall[2], N[0] * fall[1] - N[1] * fall[0]]);
    const long = (0.5 + 2.3 * tall) * (0.65 + 0.7 * rnd()), wide = (0.1 + 0.3 * tall) * (0.6 + 0.8 * rnd()) * (0.5 + 0.5 * curl), turns = 2.2 + 2.2 * rnd(), start = rnd() * 6.283, rise = 0.3 + 0.75 * tall * rnd(), shade = 0.7 + 0.5 * rnd();
    for (let h = 0; h < EACH; h++) {
      const a = (rnd() + rnd() - 1) * (0.32 + 0.2 * tall), b = (rnd() + rnd() - 1) * (0.32 + 0.2 * tall), own = long * (0.75 + 0.4 * rnd()), late = (rnd() - 0.5) * 0.7, loose = 0.8 + 0.5 * rnd(), tone = shade * (0.8 + 0.4 * rnd());
      let m0 = 0;
      for (let t = 0; t < STEPS; t++) {
        const s = t / (STEPS - 1), go = own * s, pull = 1 - 0.55 * s, r = wide * loose * smooth(0, 0.35, s), g = start + late + turns * 1.9 * go / Math.max(1, 0.7 * own), up = rise * Math.sin(Math.min(1, s * 1.15) * 2.7) - 0.12 + r * Math.sin(g) * 0.8, p = [0, 0, 0];
        for (let q = 0; q < 3; q++) p[q] = o[q] + side[q] * (a * pull + r * Math.cos(g)) + fall[q] * (b * pull + go * 0.85) + N[q] * up;
        let light = 0, weight = 0, bad = false;
        for (let c = 0; c < real.length; c++) {
          const v = real[c], [x, y] = place(v, p); if (!inside(v, x, y)) continue;
          const m = hairAt(v, x, y), face = N[0] * v.flip * v.cam.r3[0] + N[1] * v.cam.r3[1] + N[2] * v.cam.r3[2];
          if (m < 0.3 && face > -0.25) { bad = true; break; }
          if (m > 0.5 && face > 0.15) { rgb(v, x, y, tmp); const b2 = (tmp[0] * 0.3 + tmp[1] * 0.59 + tmp[2] * 0.11) / tones[c], e = face * face * (c ? 0.8 : 1) * smooth(1.75, 1.25, b2); /* brighter than that is the wall shining through */ light += e * clamp(b2, 0.35, 1.6); weight += e; }
        }
        if (bad) { if (!t) m0 = 0; break; }
        const guess = tone * (0.7 + 0.45 * s), sure = smooth(0, 0.3, weight), k2 = (weight ? light / weight : 1) * sure * (0.85 + 0.15 * tone) + guess * (1 - sure);
        KP[m0] = p; KC[m0] = k2; m0++;
      }
      if (m0 < 3) continue;
      // A smooth curve through the points, so no strand has corners.
      for (let t = 0; t < m0 - 1; t++) for (let f = 0; f < FINE + (t === m0 - 2 ? 1 : 0); f++) {
        const x = f / FINE, p0 = KP[Math.max(0, t - 1)], p1 = KP[t], p2 = KP[t + 1], p3 = KP[Math.min(m0 - 1, t + 2)], c = KC[t] * (1 - x) + KC[t + 1] * x;
        for (let q = 0; q < 3; q++) { P[n * 3 + q] = 0.5 * (2 * p1[q] + (p2[q] - p0[q]) * x + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * x * x + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * x * x * x); C[n * 3 + q] = clamp(hairCol[q] * c, 0, 255); }
        root[n] = ids[0]; if (t || f) { line[nl++] = n - 1; line[nl++] = n; } n++;
      }
    }
  }
  return { pos: P.slice(0, n * 3), col: C.slice(0, n * 3), root: root.slice(0, n), line: line.slice(0, nl) };
}

/** Short beard hairs, where the photos show a beard. */
function growBeard({ pos, nor, skinTris, stubble, hairCol, col }) {
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const P = [], C = [], root = [], line = [], lum = hairCol[0] * 0.3 + hairCol[1] * 0.59 + hairCol[2] * 0.11, dim = Math.min(1, 46 / (lum + 1));
  for (let k = 0; k < skinTris.length; k += 3) {
    const id = [skinTris[k], skinTris[k + 1], skinTris[k + 2]], d = (stubble[id[0]] + stubble[id[1]] + stubble[id[2]]) / 3; if (d < 0.12) continue;
    const A = at(pos, id[0]), u = at(pos, id[1]).map((v, q) => v - A[q]), w = at(pos, id[2]).map((v, q) => v - A[q]), size = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    let count = size * 62 * smooth(0.12, 1, d) ** 1.3; count = Math.floor(count) + (rnd() < count % 1 ? 1 : 0);
    for (let c = 0; c < count; c++) {
      let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const o = [0, 1, 2].map((q) => A[q] + u[q] * a + w[q] * b), N = at(nor, id[0]), side = Math.sign(o[0]) || 1, fall = [side * 0.25 * rnd() + (rnd() - 0.5) * 0.7, -1, 0.35 * rnd()], away = dot(fall, N), dir = unit(fall.map((v, q) => v - N[q] * away));
      const long = (0.1 + 0.2 * rnd()) * (0.5 + 0.6 * d), lift = 0.12 + 0.22 * rnd(), mix = 0.3 + 0.45 * rnd(), under = at(col, id[0]), n = root.length;
      for (let t = 0; t < 3; t++) { const s = t / 2; for (let q = 0; q < 3; q++) { P.push(o[q] + dir[q] * long * s + N[q] * (0.012 + long * lift * s * (1 - 0.45 * s))); C.push(clamp(under[q] * (1 - mix) * 0.9 + hairCol[q] * dim * mix, 0, 255)); } root.push(id[0]); if (t) line.push(n + t - 1, n + t); }
    }
  }
  return root.length > 60 ? { pos: new Float32Array(P), col: new Uint8Array(C), root: new Uint16Array(root), line: new Uint32Array(line) } : null;
}

// Hair tied up at the back: in a side photo it sticks out behind the head.
function findBun(cams, pos, hair, hairAt, inside) {
  const v = cams.filter((c) => c.kind === 'side' && Math.abs(c.cam.r3[0]) > 0.6).sort((a, b) => b.trust - a.trust)[0];
  if (!v) return null;
  const { cam } = v, H = 0.4, back = Math.sign(-cam.r1[2]) || 1, slant = Math.abs(cam.r1[2]), mid = seenAt(cam, [0, 0, 0])[0];
  // The outline of the head itself in this photo, at every height, on the side of the back of the head.
  const edge = new Map(), rear = new Map();
  for (let i = 0; i < hair.length; i++) {
    const p = at(pos, i), k = Math.round(p[1] / H), e = (seenAt(cam, p)[0] - mid) * back / cam.s;
    edge.set(k, Math.max(edge.get(k) ?? -99, e));
    if (Math.abs(p[0]) < 3) rear.set(k, Math.min(rear.get(k) ?? 9, p[2]));
  }
  // How far does the hair in the photo go beyond that outline?
  const past = [];
  for (let k = Math.round(-6 / H); k < 12 / H; k++) {
    const e = edge.get(k); if (e === undefined || !rear.has(k)) continue;
    const row = -seenAt(cam, [0, k * H, rear.get(k)])[1];
    let far = 0, gap = 0;
    for (let d = 0.2; d < 9; d += 0.2) {
      const x = mid + (e + d) * back * cam.s;
      if (inside(v, x, row) && hairAt(v, x, row) > 0.5) { far = d; gap = 0; } else if ((gap += 0.2) > 0.6) break;
    }
    past.push([k * H, far, e]);
  }
  // A bun is a clear bump of limited height; thick hair sticks out evenly.
  const usual = median(past.map((p) => p[1])) ?? 0, bump = past.filter((p) => p[1] > usual + 0.6), top = Math.max(0, ...bump.map((p) => p[1])) - usual;
  const tall = bump.length * H;
  if (top < 2.3 || tall < 2 || tall > 9.5 || usual > 1.6) return null;
  const sum = bump.reduce((t, p) => t + p[1], 0), y = bump.reduce((t, p) => t + p[0] * p[1], 0) / sum, ry = clamp(tall * 0.6, 1.7, 3.8), rz = ry * 0.95, rx = ry * 1.1;
  const tip = Math.max(...bump.map((p) => p[1] + p[2])), base = rear.get(Math.round(y / H)) ?? -8;
  const cz = clamp(-(tip - ry) / slant, base - rz * 0.75, base + rz * 0.2), P = [], PID = [], UV = [], T = [], A = 30, B = 40; // always touching the head
  for (let j = 0; j <= A; j++) {
    const a = Math.PI * j / A;
    for (let i = 0; i <= B; i++) {
      const b = 2 * Math.PI * i / B, curl = 1 + 0.05 * Math.sin(b * 3 + a * 5) + 0.035 * Math.sin(b * 7 - a * 4);
      if (i < B) { P.push(rx * Math.sin(a) * Math.cos(b) * curl, y + ry * Math.sin(a) * Math.sin(b) * curl, cz + rz * Math.cos(a)); }
      PID.push(j * B + i % B); UV.push(0.02 + 0.96 * i / B, 0.02 + 0.96 * j / A);
    }
  }
  // Each pole is one point, otherwise the surface has pinholes.
  for (let i = 0; i <= B; i++) { PID[i] = 0; PID[A * (B + 1) + i] = A * B; }
  for (let j = 0; j < A; j++) for (let i = 0; i < B; i++) { const a = j * (B + 1) + i, b = a + 1, c = a + B + 1, e = c + 1; if (j) T.push(a, c, b); if (j < A - 1) T.push(b, c, e); }
  return { pos: new Float32Array(P), index: new Uint32Array(T), tris: new Uint32Array(T.map((i) => PID[i])), pid: new Uint32Array(PID), uv: new Float32Array(UV) };
}

export function longHair(v, pos, hair, hairAt, inside) {
  const { cam } = v, STEP = 0.4, TOP = 8, rows = [];
  const px = (x, y) => { const [a, b] = seenAt(cam, [x, y, 1]); return [a, -b]; };
  for (let y = TOP; y > -14; y -= STEP) {
    const row = { y };
    for (const s of [1, -1]) {
      let a = null, b = null, gap = 0;
      for (let x = 3; x < 15; x += 0.1) {
        const [u, w] = px(x * s, y);
        if (!inside(v, u, w)) break;
        if (hairAt(v, u, w) > 0.5) { a ??= x; b = x; gap = 0; } else if (a !== null && (gap += 0.1) > 0.6) { if (b - a > 0.8) break; a = b = null; gap = 0; }
      }
      if (a !== null && b - a > 0.8) row[s] = [a, b];
    }
    rows.push(row);
  }
  const low = (s) => rows.filter((r) => r.y < -3 && r.y > -8.5 && r[s]).length;
  if (v.why) v.why.low = [low(1), low(-1), rows.filter((r) => r[1]).length, rows.filter((r) => r[-1]).length];
  // Long hair shows on both sides of the neck, or far down on one side. Less is a shadow, or hair that is tied behind.
  if (Math.max(low(1), low(-1)) < 6 || (Math.min(low(1), low(-1)) < 3 && Math.max(...[1, -1].map((s) => rows.filter((r) => r[s] && r.y < -3).length)) < 20)) return null;
  let end = rows.length - 1;
  while (end > 0 && !rows[end][1] && !rows[end][-1]) end--;
  rows.length = end + 1;
  // Fill gaps, then even out the outline.
  const curve = {};
  for (const s of [1, -1]) for (const k of [0, 1]) {
    let c = rows.map((r) => r[s]?.[k] ?? null), last = c.find((x) => x !== null) ?? (k ? 8 : 6);
    c = c.map((x) => last = x ?? last);
    for (let t = 0; t < 3; t++) c = c.map((x, i) => ((c[i - 1] ?? x) + 2 * x + (c[i + 1] ?? x)) / 4);
    curve[s + '' + k] = c;
  }
  // How far back the head reaches at every height.
  const rear = rows.map((r) => { let z = 0; for (let i = 0; i < hair.length; i++) if (Math.abs(pos[i * 3 + 1] - r.y) < 0.5 && Math.abs(pos[i * 3]) < 3) z = Math.min(z, pos[i * 3 + 2]); return z; });
  for (let t = 0; t < 12; t++) for (let j = 1; j < rear.length - 1; j++) rear[j] = (rear[j - 1] + 2 * rear[j] + rear[j + 1]) / 4;
  // Half the width of the head and its hair at every height, so the hanging part leaves it without a step.
  const wide = rows.map((r) => { let x = 0; for (let i = 0; i < hair.length; i++) if (hair[i] > 0.5 && Math.abs(pos[i * 3 + 1] - r.y) < 0.4) x = Math.max(x, Math.abs(pos[i * 3])); return x || 8; });
  // It may only get wider gradually on the way down, as real hair does.
  const slope = {};
  for (const s of [1, -1]) {
    const c = curve[s + '1'].map((x) => Math.max(x, 5)), o = [Math.min(c[0], wide[0])];
    for (let j = 1; j < c.length; j++) o.push(Math.min(Math.max(c[j], j < 10 ? wide[j] + 0.1 : 0), Math.max(o[j - 1], j < 8 ? wide[j] : 0) + 0.2));
    for (let t = 0; t < 4; t++) for (let j = 1; j < o.length - 1; j++) o[j] = (o[j - 1] + 2 * o[j] + o[j + 1]) / 4;
    slope[s] = o;
  }
  const nape = rows.findIndex((r) => r.y < -1);
  const P = [], T = [], UV = [], PID = [], ARC = 34;
  const EDGE = [[0, 1.1], [0.06, 0.5], [0.2, 0.1], [0.4, 0], [0.6, 0.15], [0.8, 0.55], [0.93, 1.1], [0.985, 1.9]], E = EDGE.length;
  rows.forEach((r, j) => {
    const t = j / (rows.length - 1), L = r.y;
    const tuck = 0.84 + 0.18 * smooth(0, 9, j), tip = smooth(1, 0.86, t);
    const zb = (j <= nape ? rear[j] - 0.15 : rear[nape] - 0.15 + smooth(-1, -15, L) * 1.6) * Math.min(1, tuck);
    const zf = 3.0 + smooth(8, 4, L) * 1.1 + smooth(-3, -10, L) * 0.5;
    const outer = [];
    const xo = (s) => slope[s][j] * Math.min(1, tuck + 0.1 * smooth(0, 5, j)), xi = (s) => Math.min(curve[s + '0'][j], xo(s) - 0.8);
    const sideOf = (s) => EDGE.map(([k, d]) => [s * (xi(s) * (1 - k) + xo(s) * k), zf - d]);
    outer.push(...sideOf(1));
    for (let i = 0; i <= ARC; i++) { const a = Math.PI * i / ARC, s = a < Math.PI / 2 ? 1 : -1, c = Math.abs(Math.cos(a)) ** 0.8, q = Math.sin(a) ** 0.8; outer.push([s * xo(s) * c, 0.4 + (zb - 0.4) * q]); }
    outer.push(...sideOf(-1).reverse());
    const thick = 0.25 + 0.75 * tip, ring = [];
    outer.forEach(([x, z], i) => {
      const wave = (Math.sin(i * 1.9) * 0.1 + Math.sin(i * 0.7 + L * 0.5) * 0.14) * smooth(2, 8, j), l = Math.hypot(x, z) || 1;
      ring.push([x + x / l * wave, z + z / l * wave]);
    });
    const inner = ring.map(([x, z], i) => { const e = i < E || i >= ring.length - E; return e ? [x * 0.99 - Math.sign(x) * 0.1, z - 0.9 * thick] : [x * (1 - 0.2 * thick), 0.4 + (z - 0.4) * (1 - 0.2 * thick)]; }).reverse();
    const all = [...ring, ...inner];
    all.forEach(([x, z], i) => { P.push(x, L - (j === rows.length - 1 ? 0.5 * Math.abs(Math.sin(i * 1.3)) : 0), z); });
    // One extra column in the picture, so it does not wrap round on itself.
    for (let i = 0; i <= all.length; i++) { PID.push(j * all.length + i % all.length); UV.push(0.02 + 0.96 * i / all.length, 0.02 + 0.96 * t); }
  });
  const n = P.length / 3 / rows.length;
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    T.push(a, b, c, b, d, c);
  }
  for (const [j, flip] of [[0, true], [rows.length - 1, false]]) for (let i = 0; i < n / 2 - 1; i++) { // close top and tips
    const a = j * (n + 1) + i, b = a + 1, c = j * (n + 1) + n - 1 - i, d = c - 1;
    T.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  // Make sure the surface faces outwards.
  let vol = 0;
  for (let i = 0; i < T.length; i += 3) { const [a, b, c] = [at(P, PID[T[i]]), at(P, PID[T[i + 1]]), at(P, PID[T[i + 2]])]; vol += dot(a, cross(b, c)); }
  if (vol < 0) for (let i = 0; i < T.length; i += 3) [T[i], T[i + 1]] = [T[i + 1], T[i]];
  return { pos: new Float32Array(P), index: new Uint32Array(T), tris: new Uint32Array(T.map((i) => PID[i])), pid: new Uint32Array(PID), uv: new Float32Array(UV) };
}

export function raster(index, W, H, place, put) {
  const spot = new Map(), get = (i) => { let p = spot.get(i); if (!p) spot.set(i, p = place(i)); return p; };
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2], A = get(a), B = get(b), C = get(c), ax = A[0], ay = A[1], bx = B[0], by = B[1], cx = C[0], cy = C[1];
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy)));
    const wx = (cy - ay) / det, wy = -(cx - ax) / det, tx = -(by - ay) / det, ty = (bx - ax) / det;
    for (let y = y0; y <= y1; y++) {
      let w = (x0 - ax) * wx + (y - ay) * wy, t = (x0 - ax) * tx + (y - ay) * ty;
      for (let x = x0; x <= x1; x++, w += wx, t += tx) if (w > -0.001 && t > -0.001 && w + t < 1.001) put(y * W + x, a, b, c, 1 - w - t, w, t);
    }
  }
}

export function bleed(d, W, H, area, rest) { // grow the picture past its edges so seams stay invisible
  let ring = [];
  const next = (i) => { const x = i % W; return [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]; };
  const n = W * H;
  for (let i = 0; i < n; i++) if (d[i * 4 + 3] && next(i).some((j) => j >= 0 && j < n && !d[j * 4 + 3])) ring.push(i);
  for (let t = 0; t < 12; t++) {
    const grown = [];
    for (const i of ring) for (const j of next(i)) if (j >= 0 && j < n && !d[j * 4 + 3]) { for (let c = 0; c < 4; c++) d[j * 4 + c] = d[i * 4 + c]; area[j] = area[i]; grown.push(j); }
    ring = grown;
  }
  for (let i = 0; i < n; i++) if (!d[i * 4 + 3]) { for (let c = 0; c < 3; c++) d[i * 4 + c] = rest[c]; d[i * 4 + 3] = 255; }
}
