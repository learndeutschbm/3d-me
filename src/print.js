import * as THREE from 'three';
// Names and logos on the clothes: a small picture, laid over the chest or the back like cloth.
export const PLACES = { front: 'Front', chest: 'Small, on chest', back: 'Back' };
export const FONTS = { bold: ['Bold', '800 {}px ui-rounded, "Nunito Sans", Roboto, system-ui, sans-serif'], sport: ['Sport', 'italic 900 {}px "Arial Narrow", "Roboto Condensed", Impact, Roboto, sans-serif'], classic: ['Classic', '700 {}px Georgia, "Noto Serif", serif'], hand: ['Handwriting', '700 {}px "Dancing Script", "Segoe Script", "Snell Roundhand", cursive'] };
export const PLAIN = { text: '', textAt: 'front', colour: '#ffffff', font: 'bold', logo: null, logoAt: 'chest', clean: true, size: 1 };
const make = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const load = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('picture')); i.src = src; });

/** A picture file as a small PNG that can be saved with the head. */
export async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try { const i = await load(url), w = i.naturalWidth || 512, h = i.naturalHeight || 512, k = Math.min(1, 640 / Math.max(w, h)), c = make(w * k, h * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png'); } finally { URL.revokeObjectURL(url); }
}
/** The logo without empty edges and, if wanted, without its plain background. */
async function logoOf(src, clean) {
  const i = await load(src), w = i.naturalWidth, h = i.naturalHeight, c = make(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); const im = g.getImageData(0, 0, w, h), d = im.data;
  const px = [0, w - 1, (h - 1) * w, h * w - 1], far = (a, b) => Math.max(Math.abs(d[a * 4] - d[b * 4]), Math.abs(d[a * 4 + 1] - d[b * 4 + 1]), Math.abs(d[a * 4 + 2] - d[b * 4 + 2]));
  if (clean && px.every((p) => d[p * 4 + 3] > 240 && far(p, px[0]) < 28)) { // only when all four corners have one colour
    const ref = px[0], seen = new Uint8Array(w * h), todo = []; const see = (p) => { if (!seen[p] && far(p, ref) < 60) { seen[p] = 1; todo.push(p); } }, key = [d[0], d[1], d[2]];
    const dist = (p) => Math.max(Math.abs(d[p * 4] - key[0]), Math.abs(d[p * 4 + 1] - key[1]), Math.abs(d[p * 4 + 2] - key[2]));
    for (let x = 0; x < w; x++) { see(x); see((h - 1) * w + x); } for (let y = 0; y < h; y++) { see(y * w); see(y * w + w - 1); }
    while (todo.length) { const p = todo.pop(), x = p % w; if (x) see(p - 1); if (x < w - 1) see(p + 1); if (p >= w) see(p - w); if (p < w * (h - 1)) see(p + w); }
    const soft = []; for (let p = 0; p < w * h; p++) if (seen[p]) soft.push([p, Math.max(0, dist(p) - 24) / 36]);
    for (const [p, a] of soft) d[p * 4 + 3] = 255 * a;
    g.putImageData(im, 0, 0);
  }
  let a = w, b = -1, t = h, e = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { a = Math.min(a, x); b = Math.max(b, x); t = Math.min(t, y); e = Math.max(e, y); }
  if (b < 0) return null; const o = make(b - a + 1, e - t + 1); o.getContext('2d').drawImage(c, -a, -t); return o;
}
function lines(text) { // long names go on two lines
  const w = text.trim().split(/\s+/); if (text.trim().length < 13 || w.length < 2) return [w.join(' ')];
  let best = null; for (let i = 1; i < w.length; i++) { const l = [w.slice(0, i).join(' '), w.slice(i).join(' ')], n = Math.max(l[0].length, l[1].length); if (!best || n < best.n) best = { l, n }; } return best.l;
}
/** What is drawn at one place, or null. */
async function picture(o, place) {
  const W = 1024, parts = [];
  if (o.logo && o.logoAt === place) { const l = await logoOf(o.logo, o.clean).catch(() => null); if (l) { const both = o.text.trim() && o.textAt === place, k = Math.min(W * (both ? 0.72 : 0.9) / l.width, (both ? 560 : 860) / l.height); parts.push({ w: l.width * k, h: l.height * k, draw: (g, x, y) => { g.imageSmoothingQuality = 'high'; g.drawImage(l, x, y, l.width * k, l.height * k); } }); } }
  if (o.text.trim() && o.textAt === place) {
    const g = make(1, 1).getContext('2d'), font = (FONTS[o.font] || FONTS.bold)[1], L = lines(o.text), at = (s) => { g.font = font.replace('{}', s); return Math.max(...L.map((t) => g.measureText(t).width)); }, s = Math.min(330, 100 * (W - 60) / at(100)); at(s);
    for (const t of L) { const m = g.measureText(t), up = Math.max(m.actualBoundingBoxAscent, s * 0.6), dn = m.actualBoundingBoxDescent, w = m.width; parts.push({ w, h: up + dn + s * 0.16, draw: (c, x, y) => { c.font = font.replace('{}', s); c.fillStyle = o.colour; c.fillText(t, x, y + up + s * 0.08); } }); }
  }
  if (!parts.length) return null;
  const pad = 14, gap = 22, H = parts.reduce((n, p) => n + p.h, 0) + gap * (parts.length - 1) + pad * 2, c = make(W, H), g = c.getContext('2d', { willReadFrequently: true }); let y = pad;
  for (const p of parts) { p.draw(g, (W - p.w) / 2, y); y += p.h + gap; } return c;
}
/** Where the cloth is, seen straight from the front or the back. */
function surface(made, box, back) {
  const STEP = 0.4, nx = Math.ceil((box[2] - box[0]) / STEP) + 1, ny = Math.ceil((box[3] - box[1]) / STEP) + 1, z = new Float32Array(nx * ny).fill(NaN), { pos: P, field: F, part: K, tris: T, arm, sleeve } = made, s = back ? -1 : 1;
  const ok = (i) => K[i] < -2.5 || (K[i] > 0 && F[i * 4] > -0.1 && (arm[i] || 0) < 0.45 && Math.max(F[i * 4 + 1] + sleeve, F[i * 4 + 2]) < 0.02);
  for (let k = 0; k < T.length; k += 3) {
    const a = T[k], b = T[k + 1], c = T[k + 2]; if (!ok(a) || !ok(b) || !ok(c)) continue;
    const ax = (P[a * 3] - box[0]) / STEP, ay = (P[a * 3 + 1] - box[1]) / STEP, bx = (P[b * 3] - box[0]) / STEP, by = (P[b * 3 + 1] - box[1]) / STEP, cx = (P[c * 3] - box[0]) / STEP, cy = (P[c * 3 + 1] - box[1]) / STEP, det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (det * s < 1e-6) continue; // only cloth that faces this way
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(ny - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(nx - 1, Math.max(ax, bx, cx)); x++) {
      const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / det, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      const h = P[a * 3 + 2] + u * (P[b * 3 + 2] - P[a * 3 + 2]) + v * (P[c * 3 + 2] - P[a * 3 + 2]), j = y * nx + x; if (!(z[j] * s >= h * s)) z[j] = h;
    }
  }
  return (x, y) => { const a = Math.min(nx - 1.001, Math.max(0, (x - box[0]) / STEP)), b = Math.min(ny - 1.001, Math.max(0, (y - box[1]) / STEP)), i = a | 0, j = b | 0, u = a - i, v = b - j, q = j * nx + i; return (z[q] * (1 - u) + z[q + 1] * u) * (1 - v) + (z[q + nx] * (1 - u) + z[q + nx + 1] * u) * v; };
}
/** Everything printed on this figure: picture, flat cloth patch and a function for raised letters. */
export async function prints(made, options, sash) {
  const o = { ...PLAIN, ...options }, out = [], S = made.span, [, ny] = made.neck;
  const badge = (o.text.trim() && o.textAt === 'chest') || (o.logo && o.logoAt === 'chest'); // the front picture then goes below it
  for (const place of Object.keys(PLACES)) {
    const c = await picture(o, place); if (!c) continue;
    const back = place === 'back', small = place === 'chest'; let W = S * (small ? 0.62 : back ? 1.32 : 1.3) * o.size, H = W * c.height / c.width; const most = S * (small ? 0.75 : 1.75), k = Math.min(1, most / H); W *= k; H *= k;
    const cx = small ? S * 0.47 * (sash ? -1 : 1) : 0, cy = small ? ny - S * 0.92 : place === 'front' && badge ? ny - S * 1.38 - H / 2 : Math.min(ny - S * (back ? 0.42 : 0.62) - H / 2, ny - S * (back ? 0.85 : 0.95)), x0 = cx - W / 2, y0 = cy - H / 2, at = surface(made, [x0 - 1, y0 - 1, x0 + W + 1, y0 + H + 1], back), out1 = back ? -1 : 1;
    const point = (u, v) => { const x = back ? x0 + W * (1 - u) : x0 + W * u; return [x, y0 + H * (1 - v)]; }; // u to the right as it is read, v down
    const lift = (x, y, h) => { const e = h > 0.2 || h < 0 ? 0.9 : 0.5, z = at(x, y), gx = (at(x + e, y) - at(x - e, y)) / (2 * e) || 0, gy = (at(x, y + e) - at(x, y - e)) / (2 * e) || 0, l = Math.hypot(gx, gy, 1); if ((h > 0.2 || h < 0) && !(l < 2.2 && Number.isFinite(at(x + e, y) + at(x - e, y)))) return [x, y, z - out1 * (h > 0.2 ? 1.6 : 1.6 - h)]; return [x - out1 * gx / l * h, y - out1 * gy / l * h, z + out1 / l * h]; };
    const nx = Math.ceil(W / 0.3), nh = Math.ceil(H / 0.3), pos = [], uv = [], idx = [];
    for (let j = 0; j <= nh; j++) for (let i = 0; i <= nx; i++) { const [x, y] = point(i / nx, j / nh); pos.push(...lift(x, y, 0.13)); uv.push(i / nx, 1 - j / nh); }
    for (let j = 0; j < nh; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; if ([a, b, d, e].some((q) => Number.isNaN(pos[q * 3 + 2]))) continue; idx.push(a, d, b, b, d, e); }
    if (!idx.length) continue; for (let q = 0; q < pos.length; q++) if (Number.isNaN(pos[q])) pos[q] = 0;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    out.push({ place, geo, map, raised: (high) => raised(c, W, H, point, lift, high) });
  }
  return out;
}
/** The same picture as a closed sheet: letters stand out of the cloth, the rest is hidden inside the body. */
function raised(c, W, H, point, lift, high) {
  const nx = Math.min(340, Math.ceil(W / 0.09)), nh = Math.min(340, Math.max(2, Math.ceil(H / 0.09))), t = make(nx + 1, nh + 1), g = t.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, t.width, t.height);
  const d = g.getImageData(0, 0, t.width, t.height).data, n = (nx + 1) * (nh + 1), pos = new Float32Array(n * 6), idx = [], gone = [];
  // With several colours, the most common one lies lower, so that the shapes inside a logo can be seen without colour.
  const count = new Map(); let all = 0; for (let q = 0; q < n; q++) if (d[q * 4 + 3] > 200) { const k = (d[q * 4] >> 5) * 64 + (d[q * 4 + 1] >> 5) * 8 + (d[q * 4 + 2] >> 5); count.set(k, (count.get(k) || 0) + 1); all++; }
  const [key, most] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]), main = [key >> 6, (key >> 3) & 7, key & 7].map((v) => v * 32 + 16), many = most < all * 0.9;
  const level = (q) => { if (!many) return 1; const far = Math.max(...main.map((v, k) => Math.abs(d[q * 4 + k] - v))), s = Math.min(1, Math.max(0, (far - 30) / 50)); return 0.35 + 0.65 * s; };
  for (let j = 0; j <= nh; j++) for (let i = 0; i <= nx; i++) {
    const q = j * (nx + 1) + i, a = i && j && i < nx && j < nh ? d[q * 4 + 3] / 255 : 0, s = Math.min(1, Math.max(0, (a - 0.25) / 0.5)), [x, y] = point(i / nx, j / nh), p = lift(x, y, -0.45 + (high * level(q) + 0.45) * s * s * (3 - 2 * s)), r = lift(x, y, -1.1);
    pos.set(p, q * 3); pos.set(r, (n + q) * 3); if (Number.isNaN(p[2])) gone.push(q, x, y);
  }
  if (gone.length) { let z = 0, k = 0; for (let q = 0; q < n; q++) if (!Number.isNaN(pos[(n + q) * 3 + 2])) { z += pos[(n + q) * 3 + 2]; k++; } z = k ? z / k : 0; const s = point(0, 0)[0] > point(1, 0)[0] ? 1 : -1; for (let i = 0; i < gone.length; i += 3) { const [q, x, y] = gone.slice(i, i + 3); pos.set([x * 0.7, y, z + s * 4], q * 3); pos.set([x * 0.7, y, z + s * 4.6], (n + q) * 3); } } // beyond the edge of the body: kept inside it
  for (let j = 0; j < nh; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, e = a + nx + 1, f = e + 1; idx.push(a, e, b, b, e, f, n + a, n + b, n + e, n + b, n + f, n + e); }
  const side = (a, b) => idx.push(a, b, n + a, b, n + b, n + a);
  for (let i = 0; i < nx; i++) { side(i, i + 1); side(nh * (nx + 1) + i + 1, nh * (nx + 1) + i); } for (let j = 0; j < nh; j++) { side((j + 1) * (nx + 1), j * (nx + 1)); side(j * (nx + 1) + nx, (j + 1) * (nx + 1) + nx); }
  const uv = new Float32Array(n * 4); for (let q = 0; q < n * 2; q++) { uv[q * 2] = (q % n % (nx + 1)) / nx; uv[q * 2 + 1] = 1 - (q % n / (nx + 1) | 0) / nh; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
