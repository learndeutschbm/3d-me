// Opens eyes that were closed in the photo: the lids go to where they are on an open eye, and new eyeballs are painted.
import { raster } from './recon.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function openEyes(tpl, res, colour) {
  const T = tpl.pos, np = tpl.np, ball = new Uint8Array(np), pos = res.pos.slice(), scalp = res.scalp && res.scalp.slice(), U = res.uv.length > tpl.nr * 2 ? 13 : 9;
  for (let i = 0; i < tpl.nr; i++) if (tpl.uv[i * 2] > 8 / 9 + 1e-3 && T[tpl.pid[i] * 3 + 1] > 1) ball[tpl.pid[i]] = 1;
  const rims = {};
  for (const s of [1, -1]) {
    const rim = []; for (let i = 0; i < np; i++) if (T[i * 3] * s > 0 && !ball[i] && T[i * 3 + 1] > 1 && tpl.near[i].some((j) => ball[j])) rim.push(i);
    rim.sort((a, b) => Math.abs(T[a * 3]) - Math.abs(T[b * 3])); const a = rim[0], b = rim[rim.length - 1], at = (P, i, k) => P[i * 3 + k], old = res.pos.slice();
    const wide = clamp((at(old, b, 0) - at(old, a, 0)) / (at(T, b, 0) - at(T, a, 0)), 0.85, 1.2);
    rims[s] = rim.map((i) => [Math.abs(T[i * 3]), T[i * 3 + 1]]).filter((p) => p[1] > 3.45).sort((p, q) => p[0] - q[0]); // the upper lid
    for (let i = 0; i < np; i++) {
      if (T[i * 3] * s <= 0 || T[i * 3 + 2] < 6) continue; const d = Math.hypot((Math.abs(T[i * 3]) - 3.3) / 2.1, (T[i * 3 + 1] - 3.5) / 1.45); if (d >= 1) continue;
      const w = 1 - smooth(0.6, 1, d), u = (at(T, i, 0) - at(T, a, 0)) / (at(T, b, 0) - at(T, a, 0));
      const go = [0, 1, 2].map((k) => { const oa = at(old, a, k) - at(T, a, k), ob = at(old, b, k) - at(T, b, k); return k === 0 ? at(old, a, 0) + (at(T, i, 0) - at(T, a, 0)) * wide : at(T, i, k) + oa + (ob - oa) * clamp(u, -0.4, 1.4) + (k === 1 ? (at(T, i, 1) - 3.45) * (wide - 1) - 0.2 * smooth(3.45, 3.95, at(T, i, 1)) : 0); });
      for (let k = 0; k < 3; k++) { const m = (go[k] - old[i * 3 + k]) * w; pos[i * 3 + k] += m; if (scalp) scalp[i * 3 + k] += m; }
    }
  }
  const { width: W, height: H } = res.texture, data = res.texture.data.slice(), lift = res.eyes.slice(), iris = rgb(colour), L0 = W * 8 / U, L1 = W * 9 / U, c = [0, 0, 0], over = (o, w) => { for (let k = 0; k < 3; k++) c[k] += (o[k] - c[k]) * w; };
  const lidAt = (l, x) => { if (x <= l[0][0]) return l[0][1]; for (let i = 1; i < l.length; i++) if (x <= l[i][0]) { const t = (x - l[i - 1][0]) / (l[i][0] - l[i - 1][0] || 1); return l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t; } return l[l.length - 1][1]; };
  const uv = res.uv, pid = tpl.pid, index = tpl.index;
  raster(index, W, H, (i) => [uv[i * 2] * W, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const a = pid[ia] * 3, b = pid[ib] * 3, d = pid[ic] * 3, x = T[a] * u + T[b] * w + T[d] * t, y = T[a + 1] * u + T[b + 1] * w + T[d + 1] * t, z = T[a + 2] * u + T[b + 2] * w + T[d + 2] * t; if (z < 6 || y < 2.2 || y > 4.9) return;
    const ax = Math.abs(x), xx = px % W, i = px * 4, l = rims[x > 0 ? 1 : -1];
    if (xx > L0 && xx < L1) {
      const ex = ax - 3.27, ey = y - 3.52, r = Math.hypot(ex, ey), an = Math.atan2(ey, ex), rays = 0.82 + 0.2 * Math.sin(an * 23) * Math.sin(an * 9 + 1) + 0.16 * Math.sin(an * 41);
      c[0] = 226; c[1] = 217; c[2] = 210; over([205, 150, 140], 0.55 * smooth(0.75, 1.15, Math.abs(ex)));
      over(iris.map((v) => v * 0.35), smooth(0.6, 0.55, r)); over(iris.map((v) => clamp(v * rays * (1.25 - 0.5 * smooth(-0.5, 0.5, ey)), 0, 255)), smooth(0.55, 0.5, r)); over([10, 8, 8], smooth(0.25, 0.21, r));
      over([20, 14, 14], 0.62 * smooth(0.34, 0.02, lidAt(l, ax) - y)); // shadow of the upper lid
      over([245, 247, 250], 0.9 * smooth(0.1, 0.06, Math.hypot(x + 0.14 - Math.sign(x) * 3.27, ey - 0.17)));
      for (let k = 0; k < 3; k++) { data[i + k] = c[k]; lift[px * 3 + k] = 0; }
    } else {
      const up = y - lidAt(l, ax), inEye = ax > l[0][0] - 0.05 && ax < l[l.length - 1][0] + 0.12; if (!inEye) return;
      const lash = smooth(0.13, 0.04, Math.abs(up - 0.02)), fold = 0.16 * smooth(0.2, 0.02, Math.abs(up - 0.34)) * smooth(l[0][0], l[0][0] + 0.5, ax);
      if (lash > 0 || fold > 0) for (let k = 0; k < 3; k++) data[i + k] *= 1 - Math.max(0.78 * lash, fold);
    }
  });
  return { ...res, pos, scalp, texture: { data, width: W, height: H }, eyes: lift };
}

/** Both irises go to the middle of their eyes, so that the head looks straight ahead even if the person looked aside. */
export function straightEyes(tpl, res) {
  const T = tpl.pos, { width: W, height: H } = res.texture, U = res.uv.length > tpl.nr * 2 ? 13 : 9, L0 = W * 8 / U, L1 = W * 9 / U, data = res.texture.data, src = data.slice(), uv = res.uv, pid = tpl.pid, S = 0.02, nx = 150, ny = 100, X0 = -1.5, Y0 = -1;
  const each = (put) => raster(tpl.index, W, H, (i) => [uv[i * 2] * W, uv[i * 2 + 1] * H], (px, ia, ib, ic, u, w, t) => {
    const xx = px % W; if (xx <= L0 || xx >= L1) return; const a = pid[ia] * 3, b = pid[ib] * 3, d = pid[ic] * 3, x = T[a] * u + T[b] * w + T[d] * t, y = T[a + 1] * u + T[b + 1] * w + T[d + 1] * t, z = T[a + 2] * u + T[b + 2] * w + T[d + 2] * t; if (z < 6 || y < 2.2 || y > 4.9) return; put(px, x > 0 ? 1 : 0, x - (x > 0 ? 3.27 : -3.27), y - 3.52); });
  const G = [0, 1].map(() => ({ c: new Float32Array(nx * ny * 3), n: new Uint16Array(nx * ny) })), cell = (ex, ey) => { const i = Math.round((ex - X0) / S), j = Math.round((ey - Y0) / S); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
  each((px, s, ex, ey) => { const q = cell(ex, ey); if (q < 0) return; const g = G[s]; g.n[q]++; for (let k = 0; k < 3; k++) g.c[q * 3 + k] += src[px * 4 + k]; });
  const go = G.map((g) => {
    for (let q = 0; q < nx * ny; q++) if (g.n[q]) for (let k = 0; k < 3; k++) g.c[q * 3 + k] /= g.n[q];
    for (let r = 0; r < 12; r++) { const was = g.n.slice(); for (let q = nx + 1; q < nx * ny - nx - 1; q++) if (!was[q]) { let m = 0; const o = [0, 0, 0]; for (const d of [1, -1, nx, -nx]) if (was[q + d]) { m++; for (let k = 0; k < 3; k++) o[k] += g.c[(q + d) * 3 + k]; } if (m) { for (let k = 0; k < 3; k++) g.c[q * 3 + k] = o[k] / m; g.n[q] = 1; } } }
    // The iris is a dark disc with a bright ring around it.
    const lum = (q) => g.c[q * 3] * 0.3 + g.c[q * 3 + 1] * 0.59 + g.c[q * 3 + 2] * 0.11; let best = -1e9, at = null;
    for (let cx = -0.8; cx <= 0.8; cx += 0.04) for (let cy = -0.3; cy <= 0.3; cy += 0.05) { let a = 0, n = 0, b = 0, m = 0; for (let y = -0.34; y <= 0.3; y += 0.06) for (let x = -0.86; x <= 0.86; x += 0.06) { const q = cell(cx + x, cy + y), r = Math.hypot(x, y); if (q < 0 || !g.n[q]) continue; if (r < 0.48) { a += lum(q); n++; } else if (r > 0.6 && r < 0.86) { b += lum(q); m++; } } if (n < 40 || m < 14) continue; const v = b / m - a / n - 14 * (cx * cx + cy * cy); if (v > best) { best = v; at = [cx, cy]; } }
    return best > 12 ? at : null; });
  if (!go[0] || !go[1]) return res;
  const max = 0.62, shift = go.map(([x, y]) => [clamp(x, -max, max), clamp(y, -0.2, 0.2) * 0.6]); if (shift.every((q) => Math.hypot(...q) < 0.03)) return res;
  each((px, s, ex, ey) => {
    const w = 1 - smooth(0.6, 1.35, Math.abs(ex)), sx = ex + shift[s][0] * w, sy = ey + shift[s][1] * w * (1 - smooth(0.5, 0.95, Math.abs(ey))), g = G[s], u = clamp((sx - X0) / S, 0, nx - 1.01), v = clamp((sy - Y0) / S, 0, ny - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * nx + i; if (!g.n[q] || !g.n[q + 1] || !g.n[q + nx] || !g.n[q + nx + 1]) return;
    for (let k = 0; k < 3; k++) data[px * 4 + k] = (g.c[q * 3 + k] * (1 - a) + g.c[(q + 1) * 3 + k] * a) * (1 - b) + (g.c[(q + nx) * 3 + k] * (1 - a) + g.c[(q + nx + 1) * 3 + k] * a) * b;
  });
  return res;
}
