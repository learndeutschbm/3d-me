// Turns 478 face landmarks into a closed, textured head.
import * as THREE from 'three';

const TOP = 10, CHIN = 152, LEFT = 234, RIGHT = 454;
const RINGS = 12;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// MediaPipe lists the mesh as edges; every three edges make one triangle.
function faceTriangles(edges) {
  const tris = [];
  for (let i = 0; i + 2 < edges.length; i += 3) tris.push([edges[i].start, edges[i + 1].start, edges[i + 2].start]);
  return tris;
}

// Edges used by only one triangle outline the holes (eyes, mouth) and the face itself.
function boundaryLoops(tris) {
  const used = new Set();
  for (const [a, b, c] of tris) used.add(`${a},${b}`).add(`${b},${c}`).add(`${c},${a}`);
  const next = new Map();
  for (const e of used) {
    const [a, b] = e.split(',').map(Number);
    if (!used.has(`${b},${a}`)) next.set(b, a); // reversed, so new triangles face the same way
  }
  const loops = [];
  while (next.size) {
    const loop = [];
    let v = next.keys().next().value;
    while (next.has(v)) { loop.push(v); const n = next.get(v); next.delete(v); v = n; }
    loops.push(loop);
  }
  return loops;
}

// Close an eye or mouth by stitching its upper edge to its lower edge.
function zip(loop, pts) {
  const n = loop.length;
  let s = 0;
  loop.forEach((v, i) => { if (pts[v].x < pts[loop[s]].x) s = i; });
  const at = (i) => loop[(s + i + n) % n];
  const out = [];
  for (let i = 0, j = n; j - i > 1;) {
    if (j - i > 2) { out.push([at(i), at(i + 1), at(j - 1)]); if (i > 0) out.push([at(i), at(j - 1), at(j)]); i++; j--; }
    else { out.push([at(i), at(i + 1), at(j)]); break; }
  }
  return out;
}

export function sampler(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h);
  return (x, y) => {
    x = Math.round(Math.min(w - 1, Math.max(0, x))); y = Math.round(Math.min(h - 1, Math.max(0, y)));
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
}

const median = (list) => [0, 1, 2].map((c) => list.map((p) => p[c]).sort((a, b) => a - b)[list.length >> 1]);

// Guess the hair colour from the strip just above the forehead.
export function guessHair(lm, w, h, sample) {
  const t = lm[TOP], c = lm[CHIN];
  const up = [(t.x - c.x) * w, (t.y - c.y) * h];
  const px = [];
  for (const id of [103, 67, 109, 10, 338, 297, 332]) for (let k = 0.1; k <= 0.2; k += 0.025) {
    const x = lm[id].x * w + up[0] * k, y = lm[id].y * h + up[1] * k;
    if (x >= 0 && y >= 0 && x < w && y < h) px.push(sample(x, y));
  }
  return px.length > 5 ? median(px) : [58, 44, 36];
}

export function buildHead({ landmarks: lm, width: w, height: h, sample, edges, crop, hair, depth }) {
  // 1. Landmarks to a straight, front-facing pose.
  const raw = lm.map((p) => new THREE.Vector3(p.x * w, -p.y * h, -p.z * w));
  const X = raw[RIGHT].clone().sub(raw[LEFT]).normalize();
  const Y = raw[TOP].clone().sub(raw[CHIN]);
  Y.addScaledVector(X, -Y.dot(X)).normalize();
  const Z = X.clone().cross(Y);
  const mid = raw[LEFT].clone().add(raw[RIGHT]).multiplyScalar(0.5);
  const scale = 2 / raw[RIGHT].distanceTo(raw[LEFT]);
  const pts = raw.map((p) => {
    const d = p.clone().sub(mid).multiplyScalar(scale);
    return new THREE.Vector3(d.dot(X), d.dot(Y), d.dot(Z) * depth);
  });

  // 2. Face surface, with eyes and mouth closed.
  const tris = faceTriangles(edges);
  const loops = boundaryLoops(tris);
  const oval = loops.find((l) => l.includes(TOP));
  for (const l of loops) if (l !== oval) tris.push(...zip(l, pts));
  const pos = pts, uv = lm.map((p) => [(p.x * w - crop.x) / crop.w, (p.y * h - crop.y) / crop.h]);
  const linear = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace).toArray();
  const hairLin = linear(hair);
  const col = lm.map(() => [1, 1, 1]);
  const all = tris.map((t) => [...t, 0]);

  // 3. Sweep the face outline backwards into a skull.
  const box = new THREE.Box3().setFromPoints(oval.map((i) => pts[i]));
  const cy = (box.min.y + box.max.y) / 2, half = (box.max.y - box.min.y) / 2;
  const skin = oval.map((i) => {
    const x = lm[i].x * w, y = lm[i].y * h, cx = (lm[LEFT].x + lm[RIGHT].x) / 2 * w, my = (lm[TOP].y + lm[CHIN].y) / 2 * h;
    const c = linear(sample(mix(x, cx, 0.03), mix(y, my, 0.03)));
    col[i] = c;
    return c;
  });
  const PHI = 0.62, back = 1.75;
  let prev = oval;
  for (let k = 1; k <= RINGS; k++) {
    const t = k / RINGS;
    const phi = mix(-PHI, Math.PI / 2, t);
    const r = (Math.max(0, Math.cos(phi)) / Math.cos(PHI)) ** 0.8;                                // widens, then closes
    const back_z = back * (Math.sin(phi) + Math.sin(PHI)) / (1 + Math.sin(PHI));
    const ring = [];
    oval.forEach((id, j) => {
      if (k === RINGS && j > 0) return;                                       // one point at the back
      const p = pts[id], n = (p.y - cy) / half;                               // -1 chin .. 1 forehead
      const crown = 1 + 0.4 * smooth(0.1, 1.05, n) * (1 - 0.45 * p.x * p.x) * Math.sin(Math.min(1, t * 1.1) * Math.PI) ** 0.6;
      const jaw = smooth(0.1, -1, n);
      const lift = cy + half * 0.12;
      const y = lift + (p.y - lift) * r * crown;
      const z = mix(p.z, box.min.z, smooth(0, 0.35, t)) - back_z * (1 - 0.25 * jaw * (1 - t));
      pos.push(new THREE.Vector3(p.x * r * (1 - 0.14 * jaw * Math.sin(t * Math.PI)), y, z));
      uv.push([0, 0]);
      const cover = smooth(0.02 + 0.5 * jaw, 0.16 + 0.55 * jaw, t);           // skin fades to hair
      col.push(skin[j].map((c, q) => mix(c, hairLin[q], cover)));
      ring.push(pos.length - 1);
    });
    const n = oval.length;
    for (let j = 0; j < n; j++) {
      const a = prev[j], b = prev[(j + 1) % n];
      if (ring.length === 1) all.push([a, b, ring[0], 1]);
      else all.push([a, b, ring[(j + 1) % n], 1], [a, ring[(j + 1) % n], ring[j], 1]);
    }
    prev = ring;
  }
  return refine({ pos, uv, col, tris: all }, 2);
}

function normals(pos, tris) {
  const out = pos.map(() => new THREE.Vector3());
  const u = new THREE.Vector3(), v = new THREE.Vector3();
  for (const [a, b, c] of tris) {
    u.subVectors(pos[b], pos[a]).cross(v.subVectors(pos[c], pos[a]));
    out[a].add(u); out[b].add(u); out[c].add(u);
  }
  return out.map((n) => n.normalize());
}

// Split every triangle in four and push new points out along the curve (Phong tessellation).
function refine({ pos, uv, col, tris }, times) {
  for (let step = 0; step < times; step++) {
    const nor = normals(pos, tris), cache = new Map(), next = [];
    const midpoint = (a, b) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (cache.has(key)) return cache.get(key);
      const m = pos[a].clone().add(pos[b]).multiplyScalar(0.5);
      const pa = m.clone().addScaledVector(nor[a], -m.clone().sub(pos[a]).dot(nor[a]));
      const pb = m.clone().addScaledVector(nor[b], -m.clone().sub(pos[b]).dot(nor[b]));
      pos.push(m.lerp(pa.add(pb).multiplyScalar(0.5), 0.6));
      uv.push([(uv[a][0] + uv[b][0]) / 2, (uv[a][1] + uv[b][1]) / 2]);
      col.push(col[a].map((c, i) => (c + col[b][i]) / 2));
      cache.set(key, pos.length - 1);
      return pos.length - 1;
    };
    for (const [a, b, c, g] of tris) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push([a, ab, ca, g], [ab, b, bc, g], [ca, bc, c, g], [ab, bc, ca, g]);
    }
    tris = next;
  }
  const nor = normals(pos, tris);
  const part = (g) => {
    const geo = new THREE.BufferGeometry(), map = new Map(), P = [], N = [], U = [], C = [], I = [];
    for (const t of tris) if (t[3] === g) for (let k = 0; k < 3; k++) {
      const v = t[k];
      if (!map.has(v)) { map.set(v, map.size); P.push(...pos[v].toArray()); N.push(...nor[v].toArray()); U.push(...uv[v]); C.push(...col[v]); }
      I.push(map.get(v));
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    if (g === 0) geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    else geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(I);
    return geo;
  };
  // Single closed surface for 3D printing.
  const solid = new THREE.BufferGeometry();
  solid.setAttribute('position', new THREE.Float32BufferAttribute(pos.flatMap((p) => p.toArray()), 3));
  solid.setIndex(tris.flatMap((t) => t.slice(0, 3)));
  return { face: part(0), skull: part(1), solid };
}
