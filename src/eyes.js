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
