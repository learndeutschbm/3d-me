import * as THREE from 'three';
// Hair that is tied at the back of the head. A photo from the front cannot show it, so its shape is a guess that can be changed.
import { loft } from './hat.js';
export const TAILS = { none: 'Not tied', pony: 'Ponytail', bun: 'Low bun' };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** pos: points of the head with its hair; back(y): how far back the body reaches; col: colour of the hair, 0 to 255. */
export function makeTail(kind, pos, back, col) {
  const rear = (y) => { let z = 0; for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i + 1] - y) < 0.7 && Math.abs(pos[i]) < 2.5) z = Math.min(z, pos[i + 2]); return z; };
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, tone = Array.from({ length: 512 }, () => 0.72 + 0.5 * rnd()), lin = col.map((c) => (c / 255) ** 2.2);
  const N = 72, rings = [], shade = [], P = [], C = [], line = [], root = []; let ends;
  const hair = (pts, k) => { const n = root.length; pts.forEach((p, t) => { P.push(...p); for (const c of col) C.push(Math.min(255, c * k)); root.push(0); if (t) line.push(n + t - 1, n + t); }); };
  const paint = (g) => { const a = g.attributes.position, c = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { const k = shade[i] ?? 0.8; for (let q = 0; q < 3; q++) c[i * 3 + q] = lin[q] * k; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  let band = null;
  if (kind === 'bun') {
    // A coil: strands wound round the middle.
    const c = [0, 1.2, rear(1.2) - 1.5], R = 3.3, at = (a, b, o) => { const k = R * (1 + 0.045 * Math.sin(b * 2 + a * 7) + 0.02 * Math.sin(b * 9 - a * 4)) + o, dent = 1 - 0.28 * Math.exp(-((a / 0.42) ** 2)); return [c[0] + k * 1.08 * Math.sin(a) * Math.cos(b), c[1] + k * Math.sin(a) * Math.sin(b), c[2] - k * 0.8 * Math.cos(a) * dent]; };
    for (let j = 1; j < 34; j++) { const a = Math.PI * j / 34; rings.push(Array.from({ length: N }, (_, i) => at(a, 2 * Math.PI * i / N, 0))); for (let i = 0; i < N; i++) shade.push(tone[(j * 5 + (i * 5 / N | 0)) % 512] * (0.75 + 0.25 * Math.abs(Math.sin(a * 7 + 4 * Math.PI * i / N)))); }
    ends = [at(0, 0, 0), at(Math.PI, 0, 0)];
    for (let s = 0; s < 900; s++) { const a0 = 0.15 + rnd() * 1.9, b0 = rnd() * 6.283, len = 0.8 + rnd() * 1.6, o = 0.03 + 0.12 * rnd(), w = (rnd() - 0.5) * 0.3; hair(Array.from({ length: 12 }, (_, t) => at(a0 + w * t / 11, b0 + len * t / 11, o)), 0.7 + 0.7 * rnd()); }
  } else {
    const y0 = 3.6, z0 = rear(y0), K = 48, low = -21, pts = [[0, y0, z0 + 1.4], [0, y0 + 0.5, z0 - 1.3], [0, y0 - 0.9, z0 - 3.2]];
    let zs = []; for (let y = y0 - 4; y >= low; y -= 2) zs.push([y, Math.min(z0 - 3.1 + 0.10 * (y0 - y), Math.min(rear(y) || 99, back(y), back(y - 1.5), back(y + 1.5)) - 1.9)]);
    for (let t = 0; t < 3; t++) zs = zs.map(([y, z], i) => [y, Math.min(z, ((zs[i - 1] || zs[i])[1] + z + (zs[i + 1] || zs[i])[1]) / 3)]);
    for (const [y, z] of zs) pts.push([0.25 * Math.sin(y * 0.3), y, z]);
    const path = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))), wide = (t) => (0.95 + 1.65 * smooth(0.08, 0.36, t)) * (1 - 0.72 * smooth(0.5, 1, t)) + (t < 0.06 ? 0.7 * (0.06 - t) / 0.06 : 0);
    const at = (t, f, k) => { const c = path.getPointAt(Math.min(1, t)), d = path.getTangentAt(Math.min(1, t)), b = [0, -d.z, d.y], l = Math.hypot(b[1], b[2]) || 1, w = wide(t) * k * (1 + 0.05 * Math.sin(f * 5 + t * 5) + 0.03 * Math.sin(f * 13 - t * 3)); return [c.x + Math.cos(f) * w * 1.1, c.y + b[1] / l * Math.sin(f) * w * 0.8, c.z + b[2] / l * Math.sin(f) * w * 0.8]; };
    for (let j = 0; j <= K; j++) { rings.push(Array.from({ length: N }, (_, i) => at(j / K, 2 * Math.PI * i / N, 1))); for (let i = 0; i < N; i++) shade.push(tone[(i * 7 + (Math.sin(j * 0.15) * 2 | 0)) % 512]); }
    ends = [path.getPointAt(0).toArray(), path.getPointAt(1).toArray()];
    for (let s = 0; s < 1500; s++) { const f = rnd() * 6.283, t0 = 0.07 + rnd() * 0.45, t1 = Math.min(1.02, t0 + 0.3 + 0.5 * rnd()), w = (rnd() - 0.5) * 0.5, o = 1.01 + 0.09 * rnd(); hair(Array.from({ length: 14 }, (_, k) => at(t0 + (t1 - t0) * k / 13, f + w * k / 13, o)), 0.65 + 0.75 * rnd()); }
    const c = path.getPointAt(0.1), d = path.getTangentAt(0.1); band = new THREE.TorusGeometry(1.15, 0.36, 14, 40); band.lookAt(d); band.translate(c.x, c.y, c.z); band.deleteAttribute('uv');
  }
  return { geo: paint(loft(rings, ends)), band, strands: { pos: new Float32Array(P), col: new Uint8Array(C), root: new Uint16Array(root), line: new Uint32Array(line) } };
}
