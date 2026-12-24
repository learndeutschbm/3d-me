// Builds the head. Pure maths, runs in a worker.
// Template space is about centimetres: x to the model's left, y up, z out of the face.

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

function normalsOf(pos, tris) {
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
  const views = input.filter((v) => v.lm).map((v) => ({ ...v, q: ids.map((i) => v.lm[i]) }));
  let X = L.map((p) => [...p]);
  const solo = views.length === 1;
  for (let it = 0; it < 8; it++) {
    for (const v of views) {
      v.w ??= ids.map(() => 1);
      for (let k = 0; k < 2; k++) {
        v.cam = fitCamera(X, v.q, v.w);
        v.w = Ln.map((n) => smooth(0.02, 0.45, dot(n, v.cam.r3)) + (v.kind === 'front' ? 0.03 : 1e-4));
      }
      let c = 0, W = 0;
      X.forEach((p, i) => { c += v.w[i] * (v.q[i][2] / v.cam.s - dot(v.cam.r3, p)); W += v.w[i]; });
      v.cz = c / W;
    }
    X = X.map((p, i) => {
      const A = new Float64Array(9), B = new Float64Array(3), keep = solo ? 0.12 : 0.05;
      const add = (r, y, w) => { for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) A[a * 3 + b] += w * r[a] * r[b]; B[a] += w * r[a] * y; } };
      for (const v of views) {
        add(v.cam.r1, (v.q[i][0] - v.cam.tx) / v.cam.s, v.w[i]);
        add(v.cam.r2, (v.q[i][1] - v.cam.ty) / v.cam.s, v.w[i]);
        add(v.cam.r3, v.q[i][2] / v.cam.s - v.cz, v.w[i] * 0.06);
      }
      for (let a = 0; a < 3; a++) { A[a * 4] += keep; B[a] += keep * L[i][a]; }
      return [...solve(A, 3, B, 1)];
    });
  }

  // ---- 2. Bend the template head so its face goes through those points.
  step('shape');
  const mean = (a, k) => a.reduce((s, p) => s + p[k], 0) / a.length;
  const c0 = [0, 1, 2].map((k) => mean(L, k)), c1 = [0, 1, 2].map((k) => mean(X, k));
  const grow = (k) => Math.sqrt(X.reduce((s, p) => s + (p[k] - c1[k]) ** 2, 0) / L.reduce((s, p) => s + (p[k] - c0[k]) ** 2, 0));
  const kx = clamp(grow(0), 0.85, 1.18), ky = clamp(grow(1), 0.85, 1.18), K = [kx, (kx + ky) / 2, (kx + ky) / 2];
  const centres = L.map((p) => p), moves = X.map((p, i) => p.map((v, k) => v - L[i][k]));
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
    A[i * n + i] = -0.35;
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

  // Photos never line up perfectly, so remember how far each face point is off and shift the photo to match.
  const cams = views.map((v) => ({
    ...v, off: X.map((p, i) => [v.q[i][0] - v.cam.s * dot(v.cam.r1, p) - v.cam.tx, v.q[i][1] - v.cam.s * dot(v.cam.r2, p) - v.cam.ty]), pts: X, flip: 1,
  }));
  const side = (s) => cams.find((v) => v.kind === 'side' && v.cam.r3[0] * s > 0.2);
  for (const s of [1, -1]) if (!side(s) && side(-s)) cams.push({ ...side(-s), flip: -1, trust: 0.5 }); // borrow the other side, mirrored

  function project(v, pos, nor) {
    const { cam, flip } = v, uv = new Float32Array(np * 2), depth = new Float32Array(np), face = new Float32Array(np), nx = new Float32Array(np * 2);
    for (let i = 0; i < np; i++) {
      const p = at(pos, i), g = at(nor, i); p[0] *= flip; g[0] *= flip;
      let ox = 0, oy = 0;
      if (v.off) {
        let W = 0.15;
        for (let j = 0; j < v.pts.length; j++) {
          const c = v.pts[j], d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
          if (d < 9) { const w = v.w[j] * Math.exp(-d * 1.6); W += w; ox += w * v.off[j][0]; oy += w * v.off[j][1]; }
        }
        ox /= W; oy /= W;
      }
      uv[i * 2] = cam.s * dot(cam.r1, p) + cam.tx + ox; uv[i * 2 + 1] = -(cam.s * dot(cam.r2, p) + cam.ty + oy);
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
    return { uv, face, nx, seen };
  }
  const hairAt = (v, x, y) => {
    const m = v.mask, a = Math.round((x - m.x) / m.size * m.w), b = Math.round((y - m.y) / m.size * m.h);
    return a < 0 || b < 0 || a >= m.w || b >= m.h ? 0 : m.data[b * m.w + a] / 255;
  };
  const inside = (v, x, y) => x > 1 && y > 1 && x < v.image.width - 2 && y < v.image.height - 2;

  // ---- 3. Hair: where it is, and how far it stands off the skull.
  step('hair');
  let nor = normalsOf(pos, skinTris);
  const seenBy = cams.map((v) => project(v, pos, nor));
  const LINE = [[-9, -4.6], [-4, -4.2], [-3, -1.5], [-2.3, 2.6], [-1.6, 4.5], [1.2, 4.4], [2.3, 2], [4, 4.2], [6, 7.8], [8.5, 9.8], [10.5, 10.4]];
  const line = (z) => { if (z <= -9) return -4.6; for (let i = 1; i < LINE.length; i++) if (z < LINE[i][0]) { const [a, b] = LINE[i - 1], [c, d] = LINE[i]; return b + (d - b) * (z - a) / (c - a); } return 10.4; };
  const SKULL = (y) => clamp(7.0 + y * 0.215, 6.3, 7.85); // half width of the skull without the ears
  let hair = new Float32Array(np);
  const allow = new Float32Array(np);
  let bald = 0, baldW = 0;
  for (let i = 0; i < np; i++) {
    const [x, y, z] = at(P0, i), ear = Math.abs(x) > SKULL(y) + 0.12 && z > -2.8 && z < 1.9 && y > -3.5 && y < 4.5;
    const prior = ear ? 0 : smooth(-0.5, 0.5, y - line(z));
    allow[i] = Math.max(smooth(5.4, 6.6, y), smooth(5.2, 3.4, z)) * (ear ? 0 : smooth(-2.2, -0.8, y - Math.min(line(z), 2.5)));
    let s = prior * 0.12, w = 0.12;
    cams.forEach((v, c) => {
      const g = seenBy[c], x = g.uv[i * 2], y = g.uv[i * 2 + 1];
      if (!g.seen[i] || !inside(v, x, y)) return;
      const k = smooth(0.15, 0.6, g.face[i]) * (v.trust || 1);
      s += k * hairAt(v, x, y); w += k;
      if (prior > 0.9 && y < 0) return;
      if (prior > 0.9) { bald += k * (1 - hairAt(v, x, y)); baldW += k; }
    });
    hair[i] = s / w * allow[i];
  }
  // Photos that show a bare scalp overrule the default hairline.
  if (baldW && bald / baldW > 0.85) for (let i = 0; i < np; i++) hair[i] = 0;
  const relax = (f, times, keep) => { for (let t = 0; t < times; t++) { const o = f.slice(); for (let i = 0; i < np; i++) { let s = 0; for (const j of near[i]) s += o[j]; f[i] = o[i] * keep + s / near[i].length * (1 - keep); } } };
  relax(hair, 2, 0.4);
  for (let i = 0; i < np; i++) hair[i] = smooth(0.3, 0.7, hair[i]);

  const lift = new Float32Array(np), sure = new Float32Array(np), found = [];
  cams.forEach((v, c) => {
    const g = seenBy[c], s = v.cam.s;
    for (let i = 0; i < np; i++) {
      const rim = 1 - Math.abs(g.face[i]) / 0.3;
      if (rim <= 0 || hair[i] < 0.4) continue;
      const l = Math.hypot(g.nx[i * 2], g.nx[i * 2 + 1]), dx = g.nx[i * 2] / l * s, dy = g.nx[i * 2 + 1] / l * s;
      let end = null, gap = 0, cutOff = false;
      for (let t = -0.8; t < 6; t += 0.1) {
        const x = g.uv[i * 2] + dx * t, y = g.uv[i * 2 + 1] + dy * t;
        if (!inside(v, x, y)) { cutOff = true; break; }
        if (hairAt(v, x, y) > 0.5) { end = t; gap = 0; } else if (end !== null && (gap += 0.1) > 0.35) break;
      }
      if (end === null || cutOff) continue;
      const w = rim * hair[i] * (v.trust || 1);
      lift[i] += w * end; sure[i] += w; found.push([end, w]);
    }
  });
  const usual = found.length > 20 ? clamp(median(found.map((f) => f[0]), found.map((f) => f[1])), 0.15, 3) : 0.7;
  const d = new Float32Array(np), fixed = new Float32Array(np);
  for (let i = 0; i < np; i++) { d[i] = sure[i] > 0.05 ? lift[i] / sure[i] : usual; fixed[i] = clamp(sure[i], 0, 1) * 0.5; }
  const goal = d.slice();
  for (let t = 0; t < 260; t++) for (let i = 0; i < np; i++) {
    if (hair[i] < 0.05) continue;
    let s = 0, w = 0;
    for (const j of near[i]) if (hair[j] > 0.05) { s += d[j]; w++; }
    if (w) d[i] = (s / w) * (1 - fixed[i]) + goal[i] * fixed[i];
  }
  const wave = (x, y, z) => Math.sin(x * 2.1 + Math.sin(z * 1.7) * 1.4) * Math.sin(z * 1.9 + y * 1.1) + 0.5 * Math.sin(x * 4.7 + y * 3.1) * Math.sin(z * 4.3);
  for (let i = 0; i < np; i++) {
    if (hair[i] < 0.02) continue;
    const e = clamp(d[i], 0.1, 5.5) * hair[i], r = e + wave(...at(P0, i)) * 0.09 * Math.min(1.6, e);
    for (let k = 0; k < 3; k++) pos[i * 3 + k] += nor[i * 3 + k] * r;
  }
  // Even out the hair surface only.
  for (let t = 0; t < 4; t++) { const o = pos.slice(); for (let i = 0; i < np; i++) if (hair[i] > 0.5) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += o[j * 3 + k]; pos[i * 3 + k] = o[i * 3 + k] * 0.6 + s / near[i].length * 0.4; } }

  // Hair that hangs past the ears gets a shape of its own, measured from the front photo.
  const front0 = cams.find((v) => v.kind === 'front'), hang = longHair(front0, pos, hair, hairAt, inside);
  let { index, pid, uv } = tpl, U = 9;
  if (hang) {
    const r = tpl.nr, n2 = hang.pos.length / 3;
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

  // ---- 4. Blend the photos into one picture that wraps around the head.
  step('paint');
  nor = normalsOf(pos, skinTris);
  const pick = (v, x, y, k) => {
    const { data, width } = v.image, a = Math.floor(x), b = Math.floor(y), u = x - a, t = y - b, i = (b * width + a) * 4 + k, r = width * 4;
    return (data[i] * (1 - u) + data[i + 4] * u) * (1 - t) + (data[i + r] * (1 - u) + data[i + r + 4] * u) * t;
  };
  // What skin looks like in each photo, to keep walls and clothes off the ears and neck.
  for (const v of cams) {
    if (!v.lm) continue;
    const px = v.q.filter((_, i) => v.w[i] > 0.6 && L[i][1] > -7).map(([x, y]) => [x, -y]).filter(([x, y]) => inside(v, x, y)).map(([x, y]) => [0, 1, 2].map((k) => pick(v, x, y, k)));
    v.skin = [0, 1, 2].map((k) => median(px.map((p) => p[k])));
  }
  const skinLike = (v, x, y) => {
    if (!v.skin) v.skin = front0.skin;
    const p = [0, 1, 2].map((k) => pick(v, x, y, k)), a = p[0] + p[1] + p[2] + 12, b = v.skin[0] + v.skin[1] + v.skin[2] + 12;
    const hue = Math.hypot((p[0] + 4) / a - (v.skin[0] + 4) / b, (p[2] + 4) / a - (v.skin[2] + 4) / b), lum = Math.abs(Math.log(a / b));
    return (1 - smooth(0.05, 0.1, hue)) * (1 - smooth(0.75, 1.3, lum));
  };
  // The same for hair: background showing between strands must not colour it.
  for (const v of cams) {
    const px = [], m = v.mask;
    for (let b = 4; b < m.h; b += 9) for (let a = 4; a < m.w; a += 9) if (m.data[b * m.w + a] > 235) { const x = m.x + a / m.w * m.size, y = m.y + b / m.h * m.size; if (inside(v, x, y)) px.push([0, 1, 2].map((k) => pick(v, x, y, k))); }
    if (px.length > 20) v.tone = [0, 1, 2].map((k) => median(px.map((p) => p[k])));
  }
  const hairLike = (v, x, y) => {
    if (!v.tone) return 1;
    const p = [0, 1, 2].map((k) => pick(v, x, y, k)), a = p[0] + p[1] + p[2] + 90, b = v.tone[0] + v.tone[1] + v.tone[2] + 90;
    return 1 - 0.97 * smooth(0.05, 0.11, Math.hypot((p[0] + 30) / a - (v.tone[0] + 30) / b, (p[2] + 30) / a - (v.tone[2] + 30) / b));
  };
  const core = new Float32Array(np); // eyes, nose, lips and beard keep whatever colour they have
  for (let i = 0; i < np; i++) core[i] = smooth(4.2, 6.2, P0[i * 3 + 2]) * smooth(-8.6, -7.6, P0[i * 3 + 1]);
  const shots = cams.map((v) => {
    const g = project(v, pos, nor), w = new Float32Array(np);
    for (let i = 0; i < np; i++) {
      const x = g.uv[i * 2], y = g.uv[i * 2 + 1];
      if (!g.seen[i] || !inside(v, x, y)) continue;
      const lead = v.kind === 'front' ? 1 + 5 * smooth(6.5, 9, P0[i * 3 + 2]) : 1;
      const match = 1 - Math.abs(hair[i] - hairAt(v, x, y)) * 0.95;
      const real = hair[i] > 0.5 ? hairLike(v, x, y) : Math.max(core[i], skinLike(v, x, y));
      w[i] = smooth(0.12, 0.75, g.face[i]) * lead * (v.trust || 1) * match * match * real;
    }
    // Keep the mix soft from point to point, but never add weight where the photo sees nothing.
    const o = w.slice(); relax(w, 2, 0.5); for (let i = 0; i < np; i++) w[i] = Math.min(w[i], o[i] * 1.5);
    return { v, g, w, gain: [1, 1, 1] };
  });
  // Match brightness and colour of the side and back photos to the front one.
  const front = shots.find((s) => s.v.kind === 'front');
  for (const s of shots) if (s !== front) {
    for (let k = 0; k < 3; k++) {
      const r = [], isBack = s.v.kind === 'back';
      const ref = isBack ? shots.filter((o) => o !== s) : [front];
      if (isBack) {
        const own = [], other = [];
        for (let i = 0; i < np; i += 3) if (hair[i] > 0.8) { if (s.w[i] > 0.3) own.push(pick(s.v, s.g.uv[i * 2], s.g.uv[i * 2 + 1], k)); for (const o of ref) if (o.w[i] > 0.3) other.push(pick(o.v, o.g.uv[i * 2], o.g.uv[i * 2 + 1], k) * o.gain[k]); }
        if (own.length > 20 && other.length > 20) r.push((median(other) + 6) / (median(own) + 6));
      } else for (let i = 0; i < np; i += 2) if (hair[i] < 0.1 && s.w[i] > 0.2 && front.g.seen[i] && front.g.face[i] > 0.35) r.push((pick(front.v, front.g.uv[i * 2], front.g.uv[i * 2 + 1], k) + 4) / (pick(s.v, s.g.uv[i * 2], s.g.uv[i * 2 + 1], k) + 4));
      if (r.length) s.gain[k] = clamp(median(r), 0.55, 1.8);
    }
  }
  // Colour for places no photo shows: spread outwards from places that are shown, hair and skin apart.
  const col = new Float32Array(np * 3), known = new Float32Array(np), avg = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (let i = 0; i < np; i++) {
    let W = 0; const c = [0, 0, 0];
    for (const s of shots) if (s.w[i] > 0.05) { W += s.w[i]; for (let k = 0; k < 3; k++) c[k] += s.w[i] * pick(s.v, s.g.uv[i * 2], s.g.uv[i * 2 + 1], k) * s.gain[k]; }
    if (W > 0.15) { known[i] = 1; const a = avg[hair[i] > 0.5 ? 1 : 0], good = W > 0.4; for (let k = 0; k < 3; k++) { col[i * 3 + k] = c[k] / W; if (good) a[k] += c[k] / W; } if (good) a[3]++; }
  }
  const skin = avg[0][3] ? avg[0].slice(0, 3).map((v) => v / avg[0][3]) : [190, 150, 125];
  const hairCol = avg[1][3] > 10 ? avg[1].slice(0, 3).map((v) => v / avg[1][3]) : [48, 38, 32];
  for (let i = 0; i < np; i++) if (!known[i]) for (let k = 0; k < 3; k++) col[i * 3 + k] = hair[i] > 0.5 ? hairCol[k] : skin[k];
  for (let t = 0; t < 120; t++) for (let i = 0; i < np; i++) {
    if (known[i]) continue;
    let W = 0.02; const base = hair[i] > 0.5 ? hairCol : skin, c = base.map((v) => v * W);
    for (const j of near[i]) if ((hair[j] > 0.5) === (hair[i] > 0.5)) { W++; for (let k = 0; k < 3; k++) c[k] += col[j * 3 + k]; }
    for (let k = 0; k < 3; k++) col[i * 3 + k] = c[k] / W;
  }
  relaxUnknown(col, known, near);

  const H = 1024, TW = 256 * U, out = new Uint8ClampedArray(TW * H * 4);
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, t = y - b, f = u * u * (3 - 2 * u), g = t * t * (3 - 2 * t); return (hash(a, b) * (1 - f) + hash(a + 1, b) * f) * (1 - g) + (hash(a, b + 1) * (1 - f) + hash(a + 1, b + 1) * f) * g; };
  raster(index, TW, H, (i) => [uv[i * 2] * TW, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const a = pid[ia], b = pid[ib], c = pid[ic], mix = (f, n = 1, k = 0) => f[a * n + k] * u + f[b * n + k] * w + f[c * n + k] * t;
    const h = mix(hair), keep = mix(core), patch = px % TW > TW * 8 / U && px % TW < TW * 9 / U;
    let W = 0, r = 0, g = 0, bl = 0;
    for (const s of shots) {
      if (patch && s !== front) continue;
      let k = mix(s.w); if (k < 0.004) continue;
      if (patch) k = 1;
      const x = mix(s.g.uv, 2, 0), y = mix(s.g.uv, 2, 1);
      if (!inside(s.v, x, y)) continue;
      if (h > 0.6 && !patch) k *= (0.03 + smooth(0.45, 0.85, hairAt(s.v, x, y))) * hairLike(s.v, x, y);
      if (h < 0.5 && keep < 0.95) k *= Math.max(keep, skinLike(s.v, x, y));
      k *= k * k; W += k;
      r += k * pick(s.v, x, y, 0) * s.gain[0]; g += k * pick(s.v, x, y, 1) * s.gain[1]; bl += k * pick(s.v, x, y, 2) * s.gain[2];
    }
    let cr = mix(col, 3, 0), cg = mix(col, 3, 1), cb = mix(col, 3, 2);
    if (h > 0.3) { // painted strands running down from the crown
      const X = mix(P0, 3, 0), Y = mix(P0, 3, 1), Z = mix(P0, 3, 2) + 1.5, an = Math.atan2(X, Z), bend = noise(an * 5, Y * 0.5) * 1.6;
      const v = 1 + h * ((noise(an * 95 + bend * 4, Y * 0.55) - 0.5) * 0.4 + (noise(an * 26 + bend * 2, Y * 0.35) - 0.5) * 0.25);
      cr *= v; cg *= v; cb *= v;
    }
    const f = smooth(0, 0.03, W); if (W < 1e-9) W = 1;
    const i = px * 4;
    out[i] = r / W * f + cr * (1 - f); out[i + 1] = g / W * f + cg * (1 - f); out[i + 2] = bl / W * f + cb * (1 - f); out[i + 3] = 255;
  });
  const bx = Math.round(tpl.base[0] / U * TW), by = Math.round(tpl.base[1] * H);
  for (let y = by - 10; y < by + 10; y++) for (let x = bx - 4; x < bx + 7; x++) out.set([skin[0] * 0.8, skin[1] * 0.8, skin[2] * 0.8, 255], (y * TW + x) * 4);
  bleed(out, TW, H);
  return { pos, hair, index, pid, uv, tris, skinTris, base: [tpl.base[0] / U, tpl.base[1]], longHair: !!hang, texture: { data: out, width: TW, height: H }, length: clamp(usual * 0.35, 0.12, 0.5), views: cams.length };
}

const joinF = (a, b) => { const r = new Float32Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
const joinU = (a, b) => { const r = new Uint32Array(a.length + b.length); r.set(a); r.set(b, a.length); return r; };

function longHair(v, pos, hair, hairAt, inside) {
  const { cam } = v, STEP = 0.4, TOP = 8, rows = [];
  const px = (x, y) => [cam.s * (cam.r1[0] * x + cam.r1[1] * y) + cam.tx, -(cam.s * (cam.r2[0] * x + cam.r2[1] * y) + cam.ty)];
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
  if (Math.max(low(1), low(-1)) < 6) return null;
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
  const nape = rows.findIndex((r) => r.y < -1);
  const P = [], T = [], UV = [], PID = [], ARC = 34;
  const EDGE = [[0, 1.1], [0.06, 0.5], [0.2, 0.1], [0.4, 0], [0.6, 0.15], [0.8, 0.55], [0.93, 1.1], [0.985, 1.9]], E = EDGE.length;
  rows.forEach((r, j) => {
    const t = j / (rows.length - 1), L = r.y;
    const tuck = 0.84 + 0.18 * smooth(0, 9, j), tip = smooth(1, 0.86, t);
    const zb = (j <= nape ? rear[j] - 0.15 : rear[nape] - 0.15 + smooth(-1, -13, L) * 1.6) * Math.min(1, tuck);
    const zf = 3.0 + smooth(8, 4, L) * 1.1 + smooth(-3, -10, L) * 0.5;
    const outer = [];
    const xo = (s) => Math.max(curve[s + '1'][j], 5) * tuck, xi = (s) => Math.min(curve[s + '0'][j], xo(s) - 0.8);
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

function relaxUnknown(col, known, near) {
  for (let t = 0; t < 12; t++) for (let i = 0; i < near.length; i++) if (!known[i]) for (let k = 0; k < 3; k++) { let s = 0; for (const j of near[i]) s += col[j * 3 + k]; col[i * 3 + k] = col[i * 3 + k] * 0.5 + s / near[i].length * 0.5; }
}

function raster(index, W, H, place, put) {
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2], [ax, ay] = place(a), [bx, by] = place(b), [cx, cy] = place(c);
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / det, t = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det, u = 1 - w - t;
      if (u > -0.001 && w > -0.001 && t > -0.001) put(y * W + x, a, b, c, u, w, t);
    }
  }
}

function bleed(d, W, H) { // grow the picture past its edges so seams stay invisible
  for (let t = 0; t < 6; t++) {
    const add = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (d[i + 3]) continue;
      const j = x && d[i - 1] ? i - 4 : x < W - 1 && d[i + 7] ? i + 4 : y && d[i - W * 4 + 3] ? i - W * 4 : y < H - 1 && d[i + W * 4 + 3] ? i + W * 4 : -1;
      if (j >= 0) add.push(i, j);
    }
    for (let k = 0; k < add.length; k += 2) for (let c = 0; c < 4; c++) d[add[k] + c] = d[add[k + 1] + c];
  }
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
}
