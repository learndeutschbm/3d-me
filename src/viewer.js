import * as THREE from 'three';
import { loadBody, shapeBody, HEAD, poseArms } from './figure.js';
import { again, clothUV, fold, GLSL, loadSheet, reader } from './fabric.js';
import { HATCOLOURS, makeHat } from './hat.js';
import { makeTail } from './tail.js';
import { colourFile } from './colourfile.js';
import { setting } from './settings.js';
import { prints } from './print.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SHELLS = 16;

// Depth sliders: where each one works (centre and reach on the template head, in cm) and which way it pushes.
const bump = (cx, cy, cz, rx, ry, rz) => (x, y, z) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2));
const pair = (cx, ...r) => (x, y, z) => bump(cx, ...r)(Math.abs(x), y, z);
export const DEPTHS = {
  face: { name: 'Whole face', at: (x, y, z) => Math.max(0, z - 4) / 8 * (y > -9 ? 1 : 0), reach: 2.2 },
  nose: { name: 'Nose', at: bump(0, 0.6, 12.6, 1.9, 2.8, 2.6), reach: 1.4 },
  forehead: { name: 'Forehead', at: bump(0, 7.7, 10, 5.4, 2.1, 3.2), reach: 1.3 },
  hairline: { name: 'Hairline', at: bump(0, 10.2, 8.8, 7, 2, 3.4), reach: 1.1, way: [0, -0.92, 0.3] },
  upper: { name: 'Upper forehead', at: bump(0, 9.6, 9, 5.6, 1.7, 3.4), reach: 1.2 },
  temples: { name: 'Temples', at: pair(6.2, 6, 5.6, 1.8, 2.6, 3), reach: 0.9, way: [0, 0, 0], out: 1 },
  brow: { name: 'Brow', at: bump(0, 5.6, 10.6, 5.5, 1.5, 3), reach: 0.8 },
  eyes: { name: 'Eyes', at: pair(3.1, 3.4, 9.2, 1.7, 1.3, 2), reach: 0.7 },
  cheeks: { name: 'Cheeks', at: pair(4.6, -0.8, 8.2, 2.4, 2.6, 3), reach: 1.2 },
  lips: { name: 'Lips', at: bump(0, -3.4, 11.2, 2.7, 1.2, 2.4), reach: 0.8 },
  chin: { name: 'Chin', at: bump(0, -7.3, 10, 2.8, 1.8, 3), reach: 1.5 },
};

const MOUTH = 0.32; // how far the teeth stand in front of the model's closed mouth, in cm
export class Viewer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(setting('quality') === 'fast' ? 1 : Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 1, 1200);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, enablePan: true, screenSpacePanning: true, minDistance: 9, maxDistance: 130, autoRotateSpeed: 2.6 });
    const key = new THREE.DirectionalLight(0xfff6ec, 1.35), rim = new THREE.DirectionalLight(0xdfeaff, 0.5);
    key.position.set(-16, 20, 38); rim.position.set(30, 14, -10);
    this.camera.add(key, rim); // the light follows the viewer, so no side is ever black
    this.scene.add(this.camera, new THREE.HemisphereLight(0xffffff, 0xcdbfb2, 2.25));
    this.clay = new THREE.MeshStandardMaterial({ color: 0xd98a66, roughness: 0.85 });
    this.wire = new THREE.MeshBasicMaterial({ color: 0x1f3a34, wireframe: true });
    this.heat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.marble = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.42 });
    this.bronze = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.38, metalness: 0.35, emissive: 0x24130a });
    this.dress = { on: false, sex: 'man', size: null, top: 'long', bottom: 'trousers', footwear: 'shoes', skin: null, build: 1, pose: 0, arms: 0, print: null, cloth: null, hat: null, shirt: '#3f5f8f', trousers: '#2c303a', shoes: '#2a1d17' };
    this.look = 'photo'; this.depth = {}; this.tone = { light: 0, warm: 0, eyes: 0, hair: 0 };
    this.home();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.renderer.setAnimationLoop(() => { if (canvas.offsetParent) { this.controls.update(); this.renderer.render(this.scene, this.camera); } });
  }
  /** Sharper or quicker picture, from the settings. */
  sharp() { this.renderer.setPixelRatio(setting('quality') === 'fast' ? 1 : Math.min(devicePixelRatio, 2)); this.resize(); }
  /** A hat on the head as it is now. hat: { kind, main, brim } */
  putHat() {
    for (const m of this.hat || []) { m.removeFromParent(); m.geometry.dispose(); m.userData.own.dispose(); } this.hat = null; const h = this.dress.hat; if (!this.head || !h || !HATCOLOURS[h.kind]) return;
    this.hat = makeHat(h.kind, this.solid.attributes.position.array, this.crew ? this.tip || 1 : 1).map(({ geo, brim }) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: brim ? h.brim : h.main, roughness: 0.95 })); m.name = 'Hat'; m.userData.own = m.material; (this.head.parent || this.scene).add(m); return m; });
    this.leanHead(); for (const m of this.hat) m.material = this.look === 'photo' ? m.userData.own : this[this.look];
  }
  /** Black hair is shown a little darker than in the photo, where it shines; brown and fair hair keep their colour. */
  get deep() { const c = this.res?.look?.hair || [40, 32, 28], l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, t = Math.min(1, Math.max(0, (l - 38) / 34)); return 0.42 * (1 - 0.95 * t); }
  /** Hair tied behind the head: chosen, or for a woman whose photo shows neither long nor curly hair. */
  putTail() {
    for (const m of this.tail || []) { m.removeFromParent(); m.geometry.dispose(); m.userData.own.dispose(); } this.tail = null; const d = this.dress, own = this.res && !this.res.longHair && !this.res.bun, kind = !this.head || !own || this.hair === 'bald' || this.hair === 'bun' ? 'none' : d.tail || (d.on && d.sex === 'woman' && this.res.tied ? 'pony' : 'none'); this.tailIs = kind; if (kind === 'none') return;
    const B = this.body && this.figure.pos, o = this.body?.position, arm = this.figure?.arm, low = new Float32Array(40).fill(99); if (B) for (let i = 0; i < B.length; i += 3) { const y = B[i + 1] + o.y; if (y > -30 && y < 9 && Math.abs(B[i] + o.x) < 3.4 && !(arm?.[i / 3] > 0.3)) { const k = Math.round(y) + 30; low[k] = Math.min(low[k], B[i + 2] + o.z); } }
    const e = 2 ** ((this.deep - this.tone.hair) * 0.85), col = this.res.look.hair.map((c) => 255 * (c / 255) ** (e * 0.92)), t = makeTail(kind, this.solid.attributes.position.array, (y) => low[Math.max(0, Math.min(39, Math.round(y) + 30))], col), add = (m, name) => { m.name = name; m.userData.own = m.material; (this.head.parent || this.scene).add(m); (this.tail ||= []).push(m); };
    add(new THREE.Mesh(t.geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })), 'Tied hair'); if (t.band) add(new THREE.Mesh(t.band, new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.9 })), 'Hair band');
    const s = t.strands, l = this.threads(s), a = l.geometry.attributes.color; for (let i = 0; i < s.col.length; i++) a.array[i] = 255 * (s.col[i] / 255) ** 2.2; add(l, 'Loose hairs'); l.userData.own = l.material; l.fine = true;
    this.leanHead(); this.setTail(); }
  setTail() { for (const m of this.tail || []) { if (m.fine) m.visible = this.look === 'photo'; else m.material = this.look === 'photo' ? m.userData.own : this[this.look]; } }
  /** Solid things fixed to the head. */
  get worn() { return [...(this.hat || []), ...(this.tail || []).filter((m) => !m.fine)]; }
  /** Teeth: a small surface between the lips, a little in front of the closed mouth of the model. */
  putMouth() {
    this.teeth?.removeFromParent(); this.teeth?.geometry.dispose(); this.teeth?.userData.own.map.dispose(); this.teeth?.userData.own.dispose(); this.teeth = null; const m = this.res?.mouth; if (!m || !this.head) return;
    const P = this.solid.attributes.position.array, { nx, ny } = m, row = nx + 1, pos = [], uv = [], idx = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = (j * row + i) * 3; for (let q = 0; q < 3; q++) pos.push([0, 1, 2].reduce((s, c) => s + P[m.on[k + c] * 3 + q] * m.by[k + c], 0)); uv.push(i / nx, j / ny); if (i < nx && j < ny) { const a = j * row + i, d = a + row; idx.push(a, d, a + 1, a + 1, d, d + 1); } }
    // Smooth, and nowhere behind the lips of the model.
    const z0 = Float32Array.from({ length: pos.length / 3 }, (_, i) => pos[i * 3 + 2]); for (let t = 0; t < 10; t++) { const o = pos.slice(); for (let j = 0; j <= ny; j++) for (let i = 1; i < nx; i++) { const k = j * row + i, up = Math.max(0, j - 1) * row + i, dn = Math.min(ny, j + 1) * row + i; for (let q = 0; q < 3; q++) pos[k * 3 + q] = j && j < ny ? o[k * 3 + q] * 0.4 + (o[(k - 1) * 3 + q] + o[(k + 1) * 3 + q] + o[up * 3 + q] + o[dn * 3 + q]) * 0.15 : o[k * 3 + q] * 0.5 + (o[(k - 1) * 3 + q] + o[(k + 1) * 3 + q]) * 0.25; pos[k * 3 + 2] = Math.max(pos[k * 3 + 2], z0[k]); } }
    for (let k = 0; k < pos.length / 3; k++) { const t = (k % row) / nx, v = ((k / row) | 0) / ny; pos[k * 3 + 2] += 0.04 + MOUTH * Math.sin(Math.PI * t) ** 0.4 * (0.45 + 0.55 * Math.sin(Math.PI * v) ** 0.5); }
    { const close = []; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < 0 && P[i + 1] > -8 && Math.abs(P[i]) < 5 && P[i + 2] > 5) close.push(i); for (let k = 0; k < pos.length; k += 3) { const t = (k / 3 % row) / nx, side = Math.min(1, Math.min(t, 1 - t) * 8); let z = -99; for (const i of close) if ((P[i] - pos[k]) ** 2 + (P[i + 1] - pos[k + 1]) ** 2 < 0.05) z = Math.max(z, P[i + 2]); if (z > 0) pos[k + 2] = Math.max(pos[k + 2], z + 0.1 * side); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const c = Object.assign(document.createElement('canvas'), { width: m.w, height: m.h }); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.data), m.w, m.h), 0, 0); const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 4;
    this.teeth = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map, transparent: true, roughness: 0.4, specularIntensity: 0.4, side: THREE.DoubleSide })); this.teeth.name = 'Teeth'; this.teeth.userData.own = this.teeth.material; (this.head.parent || this.scene).add(this.teeth); this.teeth.visible = this.look === 'photo'; this.leanHead();
  }
  /** Lean the head to one side, around the place where the neck leaves the collar. */
  leanHead(deg = this.lean || 0) {
    this.lean = deg; if (!this.head) return; const b = this.body?.position, f = this.figure?.neck, at = b ? new THREE.Vector3(b.x + f[0], b.y + f[1] - 1.5, b.z + f[2]) : new THREE.Vector3(0, -9, -1.5), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -deg * Math.PI / 180), p = at.clone().sub(at.clone().applyQuaternion(q));
    for (const m of [this.head, this.fur, this.locks, this.beard, this.teeth, ...(this.hat || []), ...(this.tail || [])]) if (m) { m.quaternion.copy(q); m.position.copy(p); m.updateMatrix(); }
  }
  /** Several people on one base. order: from left to right in the picture, 'me' for this figure and { v: viewer, lean } for the others.
   *  pose: side, hug, hands, lean or rows. myLean: how this head leans in the photo. */
  setGroup(order = null, pose = 'side', myLean = 0) {
    const keep = new Set((order || []).filter((o) => o !== 'me').map((o) => o.v));
    for (const p of this.crew || []) if (p.root && !keep.has(p.v)) this.scene.remove(p.root);
    if (!order || order.length < 2) { this.crew = null; this.oval?.removeFromParent(); this.oval?.geometry.dispose(); this.oval = null; if (this.body) this.body.children[0].visible = true; this.armsBack(); this.leanHead(0); return; }
    const was = new Map((this.crew || []).filter((p) => p.root).map((p) => [p.v, p.root]));
    this.crew = order.map((o) => { if (o === 'me') return { v: this, root: null, lean: myLean };
      const v = o.v; let root = was.get(v); if (!root) { v.renderer.setAnimationLoop(null); root = new THREE.Group(); for (const k of ['head', 'fur', 'locks', 'beard', 'teeth', 'body', 'shirt']) if (v[k]) root.add(v[k]); for (const m of [...(v.hat || []), ...(v.tail || [])]) root.add(m); v.renderer.dispose(); v.renderer.forceContextLoss(); } this.scene.add(root); return { v, root, lean: o.lean || 0 }; });
    this.stance = pose; this.crew.forEach((p, i) => { p.v.tip = i < this.crew.length / 2 ? -1 : 1; if (p.v.dress.hat) p.v.putHat(); }); this.standTogether(); this.setLook(this.look);
  }
  /** Arms as they were before somebody was held. */
  armsBack() { if (this.held && this.body) { this.figure.pos.set(this.held); this.fresh(); } this.held = null; }
  fresh() { const g = this.body.geometry; g.attributes.position.needsUpdate = true; g.computeVertexNormals(); }
  standTogether() {
    const C = this.crew, b = this.body; this.oval?.removeFromParent(); this.oval?.geometry.dispose(); this.oval = null; if (b) b.children[0].visible = true; if (!C) return; const ready = b && C.every((p) => p.v.body); for (const p of C) if (p.root) p.root.visible = !!ready; if (!ready) return;
    const N = C.length, pose = this.stance, U = this.figure.unit, near = pose === 'hug' || pose === 'lean'; let held = 0;
    for (const p of C) { const f = p.v.figure, g = p.v.body.geometry; p.v.armsBack(); p.k = U / f.unit; let w = 0; for (let i = 0; i < f.arm.length; i++) if (f.arm[i] < 0.05 && f.pos[i * 3 + 1] > f.waist && f.pos[i * 3 + 1] < f.joint) w = Math.max(w, Math.abs(f.pos[i * 3])); p.torso = Math.max(w, f.span) * p.k; p.half = Math.max(g.boundingBox.max.x, -g.boundingBox.min.x) * p.k; p.tall = f.chin * p.k; p.x = 0; p.z = 0; }
    // Heads lean as in the photo, at least a little towards each other, and never far away from each other.
    C.forEach((p, i) => { const inward = i < (N - 1) / 2 ? 1 : i > (N - 1) / 2 ? -1 : 0, most = N === 2 ? 24 : 12, v = Math.max(-most, Math.min(most, p.lean)); p.v.leanHead(near ? (inward && v * inward < 6 ? inward * (N === 2 ? 8 : 5) : v) : 0); });
    const place = (p) => { const o = p.v.body.position; if (p.root) { p.root.scale.setScalar(p.k); p.root.position.set(b.position.x + p.x - o.x * p.k, b.position.y - o.y * p.k, b.position.z - o.z * p.k + p.z); p.root.updateMatrix(); } };
    if (pose === 'rows') { // the tall ones behind, in the gaps
      const by = [...C].sort((p, q) => q.tall - p.tall), back = by.slice(0, Math.floor(N / 2)), rows = [C.filter((p) => !back.includes(p)), C.filter((p) => back.includes(p))]; rows.forEach((R, r) => { let x = 0; R.forEach((p, i) => { if (i) x += (R[i - 1].half + p.half) * (r ? 1.12 : 1) + 0.5; p.x = x; }); const mid = x / 2; for (const p of R) { p.x -= mid; p.z = r ? -17 : 0; } if (rows[0].length === R.length && r) for (const p of R) p.x += R[0].half; });
      const me = C.find((p) => !p.root), dx = me.x, dz = me.z; for (const p of C) { p.x -= dx; p.z -= dz; }
    } else {
      for (let i = 1; i < N; i++) { const p = C[i - 1], q = C[i]; let gap = p.half + q.half - 0.8; if (near) { gap = p.torso + q.torso - 0.6; const need = this.nearest(p, q); gap = Math.max(gap, need - 0.6); } if (pose === 'hands') gap = p.half + q.half + 1.5; q.x = p.x + gap; }
      const m = C.find((p) => !p.root).x; for (const p of C) p.x -= m;
    }
    for (const p of C) { place(p); p.jobs = []; }
    // Everything below in the common space; the jobs are given in each figure's own.
    const inBody = (p, v) => { const o = p.root ? p.root.position : { x: 0, y: 0, z: 0 }, c = p.v.body.position; return [(v[0] - o.x) / p.k - c.x, (v[1] - o.y) / p.k - c.y, (v[2] - o.z) / p.k - c.z]; }, y0 = b.position.y, X = (p) => b.position.x + p.x, high = (p, h) => y0 + h * p.k;
    const back = (p, x, y) => { const [lx, ly] = inBody(p, [x, y, 0]), f = p.v.figure, P = p.v.held || f.pos; let z = 0; for (let i = 0; i < f.arm.length; i++) if (f.arm[i] < 0.3 && Math.abs(P[i * 3] - lx) < 2.5 && Math.abs(P[i * 3 + 1] - ly) < 2.5) z = Math.min(z, P[i * 3 + 2]); return b.position.z + p.z + z * p.k; };
    for (let i = 1; i < N && (near || pose === 'hands'); i++) {
      const L = C[i - 1], R = C[i], pair = L.tall >= R.tall ? [[L, R, 1], [R, L, -1]] : [[R, L, -1], [L, R, 1]];
      if (pose === 'hands') { const hy = (high(L, L.v.figure.waist) + high(R, R.v.figure.waist)) / 2 - 11, hx = (X(L) + L.half + X(R) - R.half) / 2; for (const [p, , d] of pair) p.jobs.push({ d, to: [hx - d * 1.6, hy + 4, b.position.z + 2.5], elbow: [0, -0.2, -1], hand: [d * 0.35, -1, 0.15] }); continue; }
      pair.forEach(([p, q, d], low) => {
        const f = q.v.figure, over = !low && pose === 'hug'; let to, hand, elbow = [0, -0.35, -1];
        if (over && N === 2) { const y = high(q, f.joint) - 6.5 * q.k; to = [X(q) + d * (q.half * 0.93), y, b.position.z + q.z - 3.2]; hand = [-d * 0.12, -0.55, 0.8]; }
        else if (over) { const y = high(q, f.joint) - 3, x = X(q) + d * f.span * q.k * 0.45; to = [x, y, back(q, x, y) - 2.6]; hand = [d * 0.9, -0.35, 0.12]; }
        else { const y = high(q, f.waist) - 1, x = X(q) + d * q.torso * (N === 2 ? 0.5 : 0.2); to = [x, y, back(q, x, y) - 2.4]; hand = [d, -0.05, 0.3]; elbow = [0, -0.8, -1]; }
        p.jobs.push({ d, to, hand, elbow, palm: over && N === 2 ? [-d, 0, -0.2] : [0, 0, 1] });
      });
    }
    for (const p of C) if (p.jobs.length) { const v = p.v; v.held = v.figure.pos.slice(); poseArms(v.figure, v.held, v.figure.pos, p.jobs.map((j) => ({ ...j, to: inBody(p, j.to) }))); v.fresh(); }
    // One oval base under all feet.
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of C) { const s = p.v.body.children[0], q = s.geometry; s.visible = false; q.computeBoundingBox(); x0 = Math.min(x0, X(p) + q.boundingBox.min.x * p.k); x1 = Math.max(x1, X(p) + q.boundingBox.max.x * p.k); z0 = Math.min(z0, b.position.z + p.z + q.boundingBox.min.z * p.k); z1 = Math.max(z1, b.position.z + p.z + q.boundingBox.max.z * p.k); }
    const foot = new THREE.CylinderGeometry(1, 1.04, 5.12, 128); foot.scale((x1 - x0) / 2, 1, (z1 - z0) / 2 + 1); foot.translate((x0 + x1) / 2, y0 - 2.44, (z0 + z1) / 2); const own = b.children[0].userData.own || b.children[0].material; this.oval = new THREE.Mesh(foot, own); this.oval.name = 'Base'; this.oval.userData.own = own; this.scene.add(this.oval);
  }
  /** How near two people can stand until their heads or hair touch. */
  nearest(p, q) {
    const y0 = this.body.position.y, cell = 1.2, far = new Map(), v = new THREE.Vector3(), cloud = (p, sign, put) => { const o = p.v.body.position; for (const m of [p.v.head, ...(p.v.hat || [])]) { const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i += 2) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrix); put(Math.round(((v.y - o.y) * p.k + y0) / cell), Math.round((v.z - o.z) * p.k / cell), (v.x - o.x) * p.k * sign); } } };
    cloud(p, 1, (y, z, x) => { const k = y * 1000 + z; if (!(far.get(k) >= x)) far.set(k, x); }); let need = 0; cloud(q, -1, (y, z, x) => { const a = far.get(y * 1000 + z); if (a !== undefined) need = Math.max(need, a + x); }); return need;
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const half = Math.tan(THREE.MathUtils.degToRad(16));
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half * Math.max(1, (this.tight ? 0.62 : 0.86) * h / w)));
    this.camera.updateProjectionMatrix();
  }
  /** Nearer, farther, up and down, or straight to a part of the figure. */
  move(what) {
    const c = this.controls, t = c.target, off = this.camera.position.clone().sub(t), far = off.length();
    const go = (y, d) => { t.set(0, y, y > -9 ? 0 : (this.body?.position.z || 0) * 0.5); off.setLength(d); off.y = Math.min(off.y, d * 0.35); this.camera.position.copy(t).add(off); };
    if (what === 'in' || what === 'out') { off.setLength(Math.min(c.maxDistance, Math.max(c.minDistance, far * (what === 'in' ? 0.72 : 1.39)))); this.camera.position.copy(t).add(off); }
    else if (what === 'up' || what === 'down') { const d = far * 0.13 * (what === 'up' ? 1 : -1); t.y += d; this.camera.position.y += d; }
    else if (what === 'head') go(1.5, 62);
    else if (this.body) { const top = -8, low = this.body.position.y, h = top - low; if (what === 'chest') go(top - h * 0.22, 105); if (what === 'legs') go(low + h * 0.3, 150); if (what === 'feet') go(low + h * 0.1, 115); if (what === 'all') this.home(); }
    else if (what === 'all') this.home();
  }
  /** Look at the chest or the back from close by. */
  face(back) { this.move('chest'); const t = this.controls.target, d = this.camera.position.clone().sub(t).length(); this.camera.position.set(t.x + d * 0.12, t.y + d * 0.06, t.z + d * (back ? -1 : 1)); }
  home() {
    const b = this.solid && (this.solid.computeBoundingBox(), this.solid.boundingBox.clone());
    if (b && this.body) b.union(this.body.geometry.boundingBox.clone().translate(this.body.position));
    if (b && this.locks) { const p = this.res.strands.pos; for (let i = 1; i < p.length; i += 30) if (p[i] > b.max.y) b.max.y = p[i]; }
    let mid = 0; if (b && this.crew && this.oval) { b.union(new THREE.Box3().setFromObject(this.oval)); for (const p of this.crew) if (p.root) { const h = p.v.solid; h.computeBoundingBox(); b.union(h.boundingBox.clone().applyMatrix4(p.root.matrix)); } mid = (b.min.x + b.max.x) / 2; }
    const y = b ? (b.min.y + b.max.y) / 2 - (this.body ? 8 : 1.6) : 0.6, far = b ? 60 * Math.max(1, (b.max.x - b.min.x) / (this.body ? 32 : 21), (b.max.y - b.min.y) / (this.body ? 27.5 : 26.5)) : 60;
    this.controls.maxDistance = Math.max(130, far * 1.6); this.controls.target.set(mid, y, 0); this.camera.position.set(mid, y + (this.body ? 6 : 1.5), far);
  }

  /** Put the head on a body, change it, or take it off. */
  async setBody(change = {}) {
    const was = this.dress.on; Object.assign(this.dress, change);
    const data = this.dress.on ? await loadBody() : null;
    const C = data && this.dress.cloth, wrapped = /skirt|maxi|saree|dhoti|robe/.test(this.dress.bottom), [front, back] = C ? await Promise.all([loadSheet(C.front), loadSheet(C.back)]).catch(() => []) : []; const fabric = front ? [C.top ? 1 : 0, C.low && !!C.tube === wrapped && this.dress.bottom !== 'robe' ? 1 : 0, C.tube ? 1 : 0, back ? 1 : C.plain ? -1 : 0] : [0, 0, 0, 0];
    if (!this.head) return;
    if (this.body) { this.scene.remove(this.body); this.body.geometry.dispose(); this.body.userData.paint.dispose(); this.body = null; }
    if (data && this.dress.on) {
      const g = new THREE.BufferGeometry(), made = shapeBody(data, this.dress), neck = made.neck; this.figure = made; this.held = null;
      g.setAttribute('position', new THREE.BufferAttribute(made.pos, 3)); g.setAttribute('field', new THREE.BufferAttribute(made.field, 4)); g.setAttribute('shoe', new THREE.BufferAttribute(made.part, 1)); g.setAttribute('rest', new THREE.BufferAttribute(made.rest, 4));
      const lay = clothUV(made); g.setAttribute('cloth', new THREE.BufferAttribute(lay.cloth, 4)); g.setAttribute('turn', new THREE.BufferAttribute(lay.turn, 2)); this.fabric = { fabric, front, back };
      g.setIndex(new THREE.BufferAttribute(made.tris, 1)); g.computeVertexNormals();
      // A round base to stand on, part of the figure.
      const base = this.plinth(g); g.computeBoundingBox(); g.boundingBox.min.y -= 5;
      const c = (x) => new THREE.Color(x), s = this.res.look.skin, mat = new THREE.MeshPhysicalMaterial({ roughness: 0.8, specularIntensity: 0.4 });
      const blank = this.blank ??= Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true }), own = { sheetA: { value: front?.map || blank }, sheetB: { value: back?.map || blank }, fabric: { value: new THREE.Vector4(...fabric) }, sole: { value: this.dress.footwear === 'sneakers' ? 0.92 : 0 }, sleeve: { value: made.sleeve }, hem: { value: made.hem }, knee: { value: made.kneeUp }, bareFeet: { value: this.dress.footwear === 'none' ? 1 : 0 }, shirt: { value: c(this.dress.shirt) }, trousers: { value: c(this.dress.trousers) }, trim: { value: c(this.dress.trim || '#c9a24a') }, shoes: { value: c(this.dress.shoes) }, bare: { value: this.dress.skin ? c(this.dress.skin) : this.neckColour() || new THREE.Color().setRGB(s[0] / 255, s[1] / 255 * 0.985, s[2] / 255 * 0.95, THREE.SRGBColorSpace) } };
      mat.onBeforeCompile = (q) => {
        Object.assign(q.uniforms, own);
        q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 field; attribute float shoe; attribute vec4 rest; attribute vec4 cloth; attribute vec2 turn; varying vec4 vCloth; varying vec2 vTurn; varying vec4 vField; varying float vShoe; varying vec4 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = field; vShoe = shoe; vRest = rest; vCloth = cloth; vTurn = turn;');
        q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>
            varying vec4 vField; varying float vShoe; varying vec4 vRest; uniform float sole; uniform float sleeve; uniform float hem; uniform float knee; uniform float bareFeet; uniform vec3 shirt; uniform vec3 trousers; uniform vec3 trim; uniform vec3 shoes; uniform vec3 bare;
            ${GLSL}
            float hh(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
            float nn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hh(i), hh(i + vec3(1,0,0)), f.x), mix(hh(i + vec3(0,1,0)), hh(i + vec3(1,1,0)), f.x), f.y), mix(mix(hh(i + vec3(0,0,1)), hh(i + vec3(1,0,1)), f.x), mix(hh(i + vec3(0,1,1)), hh(i + vec3(1,1,1)), f.x), f.y), f.z); }
            float rd(float n){ float r = 1.0 - abs(2.0 * n - 1.0); return r * r; }
            float skinAt(){ return vShoe < 0.0 ? -9.0 : max(max(vField.y + sleeve, vField.z - 0.05), max(hem > 0.0 ? hem - vField.w : -9.0, bareFeet > 0.5 ? -0.33 - vField.w : -9.0)); }
            float heightAt(float sk){
              vec3 r = vRest.xyz; if (vShoe < 0.0) return 0.0;
              if (sk > 0.0) return 0.004 * nn(r * 22.0) + 0.0022 * nn(r * 60.0); // pores and fine lines
              float w = nn(r * 1.1 + 5.0) * 2.0;
              return 0.022 * rd(nn(vec3(r.x * 2.2 + w, r.y * 2.6 + w, r.z * 2.2))) + 0.004 * rd(nn(r * vec3(6.0, 4.0, 6.0) + w)) + 0.0016 * nn(r * 90.0);
            }`)
          .replace('#include <map_fragment>', `float sk = skinAt(); vec3 R = vRest.xyz; float seamD = 1.0;
            if (vShoe < -2.5) {
              diffuseColor.rgb = trousers;
              if (fabric.y > 0.5 && vField.w < 1.5) diffuseColor.rgb = clothAt(false, R.x > 0.0);
              else if (vField.w > 0.5) { // wrapped cloth with a woven border
                float e = vField.x, gold = smoothstep(4.6, 4.45, e) * smoothstep(0.25, 0.4, e) * (1.0 - 0.85 * smoothstep(0.12, 0.05, abs(e - 3.7))) + smoothstep(0.16, 0.08, abs(e - 5.4)); diffuseColor.rgb = mix(diffuseColor.rgb, trim * (0.86 + 0.2 * sin(vField.y * 420.0 + e * 5.0) * sin(e * 9.0)), clamp(gold, 0.0, 1.0));
              }
            }
            else if (vShoe < -1.5) diffuseColor.rgb = mix(shoes * 0.7, vec3(0.9), sole);
            else if (vShoe < 0.0) diffuseColor.rgb = shoes;
            else if (sk > 0.0) {
              // Skin: uneven tone, warmer at knees, elbows and hands, darker under the edge of the cloth.
              float mottled = nn(R * 3.0) * 0.6 + nn(R * 9.0) * 0.4, warm = 0.0;
              warm += exp(-pow((vField.w - knee) / 0.45, 2.0)) * smoothstep(-0.1, 0.5, R.z + 0.2) * step(vField.w, 8.5);
              warm += exp(-pow((vField.y + 2.5) / 0.3, 2.0)) * smoothstep(0.1, -0.3, R.z + 0.35);
              warm += 0.8 * smoothstep(0.35, 1.0, vField.y) + 0.7 * smoothstep(-0.2, -0.8, vField.w) * step(vField.w, 8.5);
              diffuseColor.rgb = bare * (0.93 + 0.14 * mottled); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.02, 0.84, 0.8), 0.5 * clamp(warm, 0.0, 1.0));
              float dim = 0.62 + 0.38 * smoothstep(0.0, 0.32, sk); diffuseColor.rgb *= mix(dim, 1.0, 0.6 * step(vField.y + sleeve, vField.z));
            } else {
              bool up = vField.x > 0.0; diffuseColor.rgb = up ? shirt : trousers;
              if ((up ? fabric.x : fabric.y) > 0.5) { diffuseColor.rgb = clothAt(up, R.x > 0.0); if (!up && vField.x > -0.12) diffuseColor.rgb *= 0.6 + 0.4 * smoothstep(0.0, -0.12, vField.x); } else {
              float edge = up ? min(vField.x, -(vField.y + sleeve)) : (hem > 0.0 && hem < 7.0 ? vField.w - hem : vField.w + 0.33);
              if (up && abs(vField.z + 0.065) < 0.0004) diffuseColor.rgb *= 0.86 + 0.08 * sin(atan(R.x, R.z + 0.2) * 150.0); // knitted collar
              seamD = min(abs(edge - 0.16), 1.0); diffuseColor.rgb *= 1.0 - 0.28 * smoothstep(0.018, 0.006, seamD); // stitching
              if (!up) { // side seam, pocket and fly
                float outer = abs(R.x) - 0.1, pocket = abs((abs(R.x) - 1.02) * 0.9 + (R.y - 0.35) * 0.42); diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.02, 0.006, pocket) * step(-0.15, R.y) * step(R.y, 0.95) * smoothstep(0.2, 0.5, R.z);
                diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.02, 0.006, abs(R.z + 0.12)) * smoothstep(1.0, 1.25, abs(R.x)) ;
                diffuseColor.rgb *= 0.93 + 0.14 * nn(R * 1.6) ; // slightly worn
                if (vField.x > -0.12) diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(0.0, -0.12, vField.x);
              }
              diffuseColor.rgb *= 0.95 + 0.1 * nn(R * vec3(60.0, 110.0, 60.0)); } // weave
            }
            if (vShoe > 0.0) diffuseColor.rgb *= 1.0 - (sk > 0.0 ? 0.5 : 0.22) * smoothstep(0.12, 1.0, vRest.w);`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vShoe < 0.0 ? 0.5 : sk > 0.0 ? 0.58 : 0.92;')
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            { float H = heightAt(sk) * 10.0; vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float dt = dot(dx, r1); vec3 gr = sign(dt) * (dFdx(H) * r1 + dFdy(H) * r2); normal = normalize(abs(dt) * normal - gr); }`);
      };
      this.body = new THREE.Mesh(g, mat); this.body.name = 'Body'; this.body.userData = { paint: mat, own };
      this.body.position.set(0, -7.2 - made.chin, this.neckAt().z - neck[2] - 0.5);
      { // the edge of the collar all round: how wide and how high
        const n = 48, o = this.body.position, w = Array.from({ length: n }, () => []), F = made.field; for (let i = 0; i < made.arm.length; i++) if (Math.abs(F[i * 4 + 2] + 0.02) < 0.05 && made.arm[i] < 0.1) { const x = made.pos[i * 3] - neck[0], z = made.pos[i * 3 + 2] - neck[2] - 0.2; w[Math.round((Math.atan2(x, z) / (2 * Math.PI) + 1) * n) % n].push([Math.hypot(x, z), made.pos[i * 3 + 1] + o.y]); }
        let r = w.map((l) => (l.length ? [Math.min(...l.map((q) => q[0])), l.reduce((t, q) => t + q[1], 0) / l.length] : null)); for (let t = 0; t < n && r.includes(null); t++) r = r.map((q, i) => q || r[(i + 1) % n] || r[(i + n - 1) % n]); this.rim = r[0] ? r : [[6, -99], [6, -99]]; }
      base.position.y = 0; this.body.add(base); this.scene.add(this.body);
    }
    this.bend(); await this.setPrint(); this.putHat(); this.putTail(); this.standTogether(); if (was !== this.dress.on) this.home();
  }
  /** Names and logos on the clothes. They sit on the body as thin patches; statues and prints get raised letters. */
  async setPrint(change) {
    if (change) this.dress.print = { ...this.dress.print, ...change };
    const turn = this.printing = (this.printing || 0) + 1, body = this.body, p = this.dress.print, list = body && p && (p.text?.trim() || p.logo) ? await prints(this.figure, p, /saree|robe/.test(this.dress.bottom)) : [], fresh = list.map((l) => {
      const m = new THREE.Mesh(l.geo, new THREE.MeshStandardMaterial({ map: l.map, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.name = 'Print ' + l.place; m.userData.own = m.material; m.raised = l.raised; return m; });
    if (body !== this.body || turn !== this.printing) return;
    for (const m of this.printed || []) { m.removeFromParent(); m.geometry.dispose(); m.solid?.removeFromParent(); m.solid?.geometry.dispose(); m.userData.own.map.dispose(); m.userData.own.dispose(); }
    this.printed = fresh; if (body) for (const m of fresh) body.add(m); this.setLook(this.look);
  }
  /** The colour the neck really has on screen, for the rest of the body. */
  neckColour() {
    const { rest, hair, pid, uv, texture: t } = this.res, g = this.paper.getContext('2d', { willReadFrequently: true }), c = [[], [], []];
    for (let i = 0, n = 0; i < pid.length && n < 70; i += 3) { const v = pid[i] * 3; if (rest[v + 1] > -9.5 || rest[v + 1] < -13 || hair[pid[i]] > 0.05 || rest[v + 2] < -4) continue; const d = g.getImageData(Math.round(uv[i * 2] * t.width), Math.round(uv[i * 2 + 1] * t.height), 1, 1).data; if (d[0] + d[1] + d[2] < 40) continue; for (let k = 0; k < 3; k++) c[k].push(d[k]); n++; }
    if (c[0].length < 8) return null; const m = c.map((a) => a.sort((p, q) => p - q)[a.length >> 1]); return new THREE.Color().setRGB(m[0] / 255, m[1] / 255, m[2] / 255, THREE.SRGBColorSpace);
  }
  plinth(g) {
    const b = new THREE.Box3(), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (v.y < 6) b.expandByPoint(v); }
    const r = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 + 3.5, foot = new THREE.CylinderGeometry(r, r + 1.2, 5.12, 96); foot.translate(0, -2.44, (b.min.z + b.max.z) / 2);
    const m = new THREE.Mesh(foot, new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.7 })); m.name = 'Base'; return m;
  }
  /** Middle and half size of the cut below the neck. */
  neckAt() {
    const { uv, base, pid, index } = this.res, P = this.start, ring = new THREE.Box3(), p = new THREE.Vector3();
    for (const i of index) if (Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4) ring.expandByPoint(p.fromArray(P, pid[i] * 3));
    const c = ring.getCenter(new THREE.Vector3()), r = ring.getSize(new THREE.Vector3()).multiplyScalar(0.5); let up = 0, zz = 0; // how much the cut slopes from front to back
    for (const i of index) if (Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4) { p.fromArray(P, pid[i] * 3); up += (p.y - c.y) * (p.z - c.z); zz += (p.z - c.z) ** 2; }
    return { z: c.z, x: c.x, y: ring.max.y, rx: r.x, rz: r.z, mid: c.y, tilt: zz ? up / zz : 0 };
  }

  /** own: the head as built from the photos, when res has another hair style. */
  show(res, own = res, stay = false) {
    const eye = stay && [this.camera.position.clone(), this.controls.target.clone()]; this.own = own;
    this.clear();
    const { pos, hair, texture, length, index, pid, uv, tris, skinTris, rest, relief, skinArea } = res;
    this.res = res; this.start = pos.slice();
    const flat = this.solid = new THREE.BufferGeometry(); // shared points: smooth across seams, sealed for printing
    flat.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.shade = new THREE.BufferAttribute(skinTris, 1); this.sealed = new THREE.BufferAttribute(tris, 1);
    // How strongly every slider moves every point.
    this.pull = Object.fromEntries(Object.entries(DEPTHS).map(([k, d]) => {
      const f = new Float32Array(hair.length);
      for (let i = 0; i < f.length; i++) { const z = rest[i * 3 + 2]; if (z > 2) f[i] = d.at(rest[i * 3], rest[i * 3 + 1], z) * d.reach; }
      return [k, f];
    }));
    const n = pid.length, F = new Float32Array(n);
    for (let i = 0; i < n; i++) F[i] = hair[pid[i]];
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setAttribute('hair', new THREE.BufferAttribute(F, 1));

    const c = this.paper = Object.assign(document.createElement('canvas'), { width: texture.width, height: texture.height });
    this.map = new THREE.CanvasTexture(c);
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.flipY = false; this.map.anisotropy = 4;
    this.paint();
    const grey = new Uint8Array(relief.length * 4);
    for (let i = 0; i < relief.length; i++) grey[i * 4] = grey[i * 4 + 1] = grey[i * 4 + 2] = relief[i];
    this.fine = new THREE.DataTexture(grey, texture.width, texture.height);
    Object.assign(this.fine, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, needsUpdate: true });
    this.skin = new THREE.MeshPhysicalMaterial({ map: this.map, bumpMap: this.fine, bumpScale: 2.2, roughness: 0.66, specularIntensity: 0.45 });
    this.head = new THREE.Mesh(geo, this.skin); this.head.name = 'Head';

    // Hair strands: thin copies of the hair surface, each a bit further along the way the hair is combed.
    const idx = [];
    for (let i = 0; i < index.length; i += 3) if (F[index[i]] + F[index[i + 1]] + F[index[i + 2]] > 0.9) idx.push(index[i], index[i + 1], index[i + 2]);
    this.fur = null;
    if (idx.length) {
      const fg = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'hair']) fg.setAttribute(k, geo.attributes[k]);
      fg.setIndex(idx);
      const mat = new THREE.MeshPhysicalMaterial({ map: this.map, roughness: 0.8, specularIntensity: 0.4 });
      mat.onBeforeCompile = (s) => {
        s.uniforms.len = { value: length }; s.uniforms.curl = { value: res.curl || 0 };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float hair; uniform float len; uniform float curl; varying float vL; varying float vH; varying vec3 vComb;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vL = (float(gl_InstanceID) + 1.0) / ${SHELLS}.0; vH = hair;
            vec3 out0 = normalize(position - vec3(0.0, 9.0, -3.5));                  // away from the crown
            vec3 comb = normalize(out0 * 0.7 + vec3(0.0, -1.0, 0.0) + 0.001);
            vec3 q = position * 1.35; // curls: every lock turns its own way
            comb = normalize(comb * (1.0 - 0.55 * curl) + curl * 1.5 * vec3(sin(q.y + 2.0 * sin(q.z)), sin(q.x * 1.1 + 1.7 * sin(q.y)) + 0.5, sin(q.x + 2.0 * sin(q.y * 0.9))));
            comb = normalize(comb - normal * dot(comb, normal) + 1e-4);
            vComb = normalize(normalMatrix * comb);
            transformed += (normal * (0.8 * vL) + comb * (1.7 * vL * vL)) * len * hair;`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vL; varying float vH; varying vec3 vComb; float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }\nfloat soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }')
          .replace('#include <map_fragment>', `#include <map_fragment>
            vec2 g = vMapUv * vec2(${(texture.width / texture.height * 450).toFixed(1)}, 450.0), c = floor(g); float r = h21(c), tuft = 0.65 * soft(g / vec2(5.0, 16.0)) + 0.35 * soft(g / vec2(2.0, 9.0) + 31.0);
            vec2 o = fract(g) - 0.5 - (vec2(h21(c + 7.1), h21(c + 3.7)) - 0.5) * 0.5;
            if (vL > (0.25 + 0.75 * r) * smoothstep(0.2, 0.85, vH) || length(o) > 0.56 * (1.12 - vL)) discard;
            diffuseColor.rgb *= mix(0.45, 1.15, vL) * (0.75 + 0.5 * h21(c + 1.3)) * (0.88 + 0.24 * tuft);`)
          .replace('#include <opaque_fragment>', `
            vec3 H = normalize(normalize(vec3(-0.35, 0.45, 0.82)) + normalize(vViewPosition));
            float th = dot(normalize(vComb) , H) + (tuft - 0.5) * 0.28;
            float shine = pow(max(0.0, 1.0 - th * th), 26.0) * smoothstep(-0.1, 0.5, dot(normal, H));
            outgoingLight += (diffuseColor.rgb * 1.4 + 0.018) * shine * (0.35 + 0.9 * h21(c + 5.5)) * vL;
            #include <opaque_fragment>`);
      };
      this.fur = new THREE.InstancedMesh(fg, mat, SHELLS);
      const I = new THREE.Matrix4(); for (let i = 0; i < SHELLS; i++) this.fur.setMatrixAt(i, I);
      this.fur.frustumCulled = false;
      this.scene.add(this.fur);
    }
    this.locks = null; this.beard = null;
    if (res.strands) this.scene.add(this.locks = this.threads(res.strands));
    if (res.whiskers) { this.scene.add(this.beard = this.threads(res.whiskers)); Object.assign(this.beard.material, { transparent: true, opacity: 0.5, depthWrite: false }); }
    this.tint();
    this.scene.add(this.head);
    this.shirt = null;
    if (res.shirt) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(res.shirt.pos, 3)); g.setIndex(new THREE.BufferAttribute(res.shirt.tris, 1)); g.computeVertexNormals();
      this.shirt = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: res.shirt.colour, roughness: 0.9 })); this.shirt.name = 'Shirt'; this.scene.add(this.shirt);
    }
    this.bend(); this.putHat(); this.putTail(); this.leanHead(this.lean || 0); this.setLook(this.look); this.home(); this.resize(); const back = () => { if (eye) { this.camera.position.copy(eye[0]); this.controls.target.copy(eye[1]); } else this.home(); }; back(); return this.dress.on ? this.setBody().then(back).catch(() => {}) : Promise.resolve();
  }

  /** Single hairs, drawn as fine lines that catch the light along their length. */
  threads(s) {
    const g = new THREE.BufferGeometry(), n = s.root.length, tan = new Int8Array(n * 3), P = s.pos;
    for (let k = 0; k < s.line.length; k += 2) { const a = s.line[k] * 3, b = s.line[k + 1] * 3, x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2], l = 127 / (Math.hypot(x, y, z) || 1); for (const q of [a, b]) { tan[q] = x * l; tan[q + 1] = y * l; tan[q + 2] = z * l; } }
    g.setAttribute('position', new THREE.BufferAttribute(P.slice(), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 3), 3, true)); g.setAttribute('along', new THREE.BufferAttribute(tan, 3, true)); g.setIndex(new THREE.BufferAttribute(s.line, 1));
    const m = new THREE.LineBasicMaterial({ vertexColors: true });
    m.onBeforeCompile = (q) => {
      q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 along; varying float vShine;').replace('#include <project_vertex>', `#include <project_vertex>
        vec3 T = normalize(normalMatrix * along + 1e-5), H = normalize(normalize(vec3(-0.35, 0.55, 1.0)) + normalize(-mvPosition.xyz)); float th = dot(T, H); vShine = pow(max(0.0, 1.0 - th * th), 24.0);`);
      q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShine;').replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight * (0.8 + 0.9 * vShine) + vec3(0.022, 0.021, 0.02) * vShine;\n#include <opaque_fragment>');
    };
    const l = new THREE.LineSegments(g, m); l.frustumCulled = false; l.userData = { }; l.source = s; return l;
  }
  /** Colour of the single hairs, following the hair slider. */
  tint() {
    const e = 2 ** ((this.deep - this.tone.hair) * 0.85), map = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * (i / 255) ** (e * 2.2)));
    for (const l of [this.locks, this.beard]) if (l) { const a = l.geometry.attributes.color, c = l.source.col, by = c instanceof Uint8Array ? 1 : 255; for (let i = 0; i < c.length; i++) a.array[i] = map[Math.min(255, Math.round(c[i] * by))]; a.needsUpdate = true; }
  }

  /** Move the surface to where the depth sliders say. Values run from -1 to 1. */
  bend() {
    if (!this.res) return;
    const { pid, uv, base, skinTris } = this.res, pos = this.solid.attributes.position.array;
    pos.set(this.start);
    for (const [k, v] of Object.entries(this.depth)) if (v) { const f = this.pull[k]; const [x, y, z] = DEPTHS[k].way || [0, 0, 1]; for (let i = 0; i < f.length; i++) if (f[i]) { const m = f[i] * v; pos[i * 3] += (DEPTHS[k].out ? Math.sign(this.start[i * 3]) : x) * m; pos[i * 3 + 1] += y * m; pos[i * 3 + 2] += z * m; } }
    if (this.body) { // the neck goes down into the collar, wherever this body has it
      const n = this.neckAt(), b = this.body.position, f = this.figure.neck, at = [b.x + f[0], b.y + f[1] - 4.8, b.z + f[2] + 0.2], rx = Math.min(1, 5.9 / n.rx), rz = Math.min(1, 5.9 / n.rz);
      const rim = this.rim, turn = (x, z) => (Math.atan2(x - at[0], z - at[2]) / (2 * Math.PI) + 1) * rim.length;
      for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] < -3 && this.res.hair[i / 3] < 0.6) {
        const low = n.mid + (pos[i + 2] - n.z) * n.tilt, q = Math.min(1, Math.max(0, 1 - (pos[i + 1] - low) / 4.6)), t = q * q * (3 - 2 * q);
        pos[i] += (at[0] + (pos[i] - n.x) * rx - pos[i]) * t; pos[i + 2] += (at[2] + (pos[i + 2] - n.z) * rz - pos[i + 2]) * t; pos[i + 1] += Math.min(0, at[1] - low) * t;
        // Below the edge of the collar the neck stays inside the cloth.
        const a = turn(pos[i], pos[i + 2]), k = a | 0, u = a - k, e = rim[k % rim.length], g = rim[(k + 1) % rim.length], R = e[0] * (1 - u) + g[0] * u, Y = e[1] * (1 - u) + g[1] * u, d = Math.hypot(pos[i] - at[0], pos[i + 2] - at[2]), most = Math.max(2, R - 0.45 + 0.5 * (pos[i + 1] - Y)); if (d > most && pos[i + 1] < Y + 3) { pos[i] = at[0] + (pos[i] - at[0]) * most / d; pos[i + 2] = at[2] + (pos[i + 2] - at[2]) * most / d; }
      }
    }
    if (this.body && this.res.longHair) { // long hair lies on the back and the shoulders, not inside them
      const F = this.figure, o = this.body.position, S = 1.5, N = 30, back = new Float32Array(N * 12).fill(99); for (let i = 0; i < F.arm.length; i++) { const x = F.pos[i * 3] + o.x + N / 2 * S, y = F.pos[i * 3 + 1] + o.y + 16; if (y < 0 || y >= 12 * S || x < 0 || x >= N * S) continue; const k = (y / S | 0) * N + (x / S | 0); back[k] = Math.min(back[k], F.pos[i * 3 + 2] + o.z); }
      for (let k = N; k < back.length; k++) back[k] = Math.min(back[k], back[k - N] + 0.4 * S); // and leaves the head in one long line
      const far = back.map((z, k) => Math.min(z, k >= N ? back[k - N] : 99, k + N < back.length ? back[k + N] : 99, k % N ? back[k - 1] : 99, (k + 1) % N ? back[k + 1] : 99)), at = (x, y) => { const a = Math.min(N - 1.001, Math.max(0, (x + N / 2 * S) / S - 0.5)), b = Math.min(10.999, Math.max(0, (y + 16) / S - 0.5)), i = a | 0, j = b | 0, u = a - i, v = b - j; return (far[j * N + i] * (1 - u) + far[j * N + i + 1] * u) * (1 - v) + (far[(j + 1) * N + i] * (1 - u) + far[(j + 1) * N + i + 1] * u) * v; };
      for (let i = this.res.scalp.length; i < pos.length; i += 3) if (pos[i + 1] < 0 && pos[i + 2] < -1) { const z = at(pos[i], pos[i + 1]), deep = Math.min(1, Math.max(0, -pos[i + 2] - 1) / 5); if (z < 50) { const d = Math.max(0, pos[i + 2] - (z - 0.9 - 0.25 * deep)); pos[i + 2] -= 0.86 * d * deep * Math.min(1, -pos[i + 1] / 5); } }
    }
    for (const l of [this.locks, this.beard]) if (l) { const s = l.source, o = l.geometry.attributes.position; for (let i = 0; i < s.root.length; i++) { const j = s.root[i] * 3; for (let k = 0; k < 3; k++) o.array[i * 3 + k] = s.pos[i * 3 + k] + pos[j + k] - this.start[j + k]; } o.needsUpdate = true; }
    this.solid.setIndex(this.shade); this.solid.computeVertexNormals(); this.solid.setIndex(this.sealed); // shade without the flat base
    const nor = this.solid.attributes.normal.array, g = this.head.geometry, P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < pid.length; i++) {
      const j = pid[i] * 3;
      for (let k = 0; k < 3; k++) { P[i * 3 + k] = pos[j + k]; N[i * 3 + k] = nor[j + k]; }
      if (Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4) { N[i * 3] = 0; N[i * 3 + 1] = -1; N[i * 3 + 2] = 0; }
    }
    this.solid.attributes.position.needsUpdate = g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    g.computeBoundingSphere(); this.putMouth();
  }

  /** Colour sliders: brightness and warmth of the skin, brightness of the hair. Values run from -1 to 1. */
  paint() {
    const { texture: t, skinArea, eyes: lift } = this.res, d = t.data, o = new Uint8ClampedArray(d);
    const light = this.tone.light, warm = this.tone.warm - 0.07, hair = this.tone.hair - 0.08 - this.deep, open = 0.6 + 0.4 * this.tone.eyes; // the middle of each slider
    const clear = Float32Array.from({ length: 256 }, (_, v) => Math.exp(v / 280 * Math.max(0, open)));
    {
      const table = (v, lift, tint) => 255 * Math.min(1, Math.max(0, (v / 255) ** (2 ** (-lift * 0.85)) * (1 + tint)));
      const make = (lift, w) => [w * 0.13, w * 0.02, -w * 0.17].map((k) => Float32Array.from({ length: 256 }, (_, v) => table(v, lift, k)));
      const S = make(light, warm), H = make(hair, 0);
      for (let i = 0, p = 0; p < skinArea.length; i += 4, p++) { const a = skinArea[p] / 255; for (let k = 0; k < 3; k++) { const e = lift[p * 3 + k], v = e ? Math.min(255, d[i + k] * clear[e]) | 0 : d[i + k]; o[i + k] = S[k][v] * a + H[k][v] * (1 - a); } }
    }
    this.paper.getContext('2d').putImageData(new ImageData(o, t.width, t.height), 0, 0);
    this.map.needsUpdate = true; this.tint(); if (this.body && !this.dress.skin) { const n = this.neckColour(); if (n) this.body.userData.own.bare.value.copy(n); }
  }

  clear() {
    if (this.body) { this.scene.remove(this.body); this.body.geometry.dispose(); this.body = null; }
    for (const m of [this.head, this.fur, this.locks, this.beard, this.shirt, this.teeth, ...(this.hat || []), ...(this.tail || [])]) if (m) { m.removeFromParent(); m.geometry.dispose(); }
    this.fur?.material.dispose(); this.locks?.material.dispose(); this.beard?.material.dispose(); this.locks = this.beard = this.teeth = null; this.skin?.dispose(); this.map?.dispose(); this.fine?.dispose(); this.solid?.dispose();
  }
  setLook(look) {
    this.look = look;
    if (!this.head) return;
    this.head.material = look === 'photo' ? this.skin : this[look];
    if (this.body) { this.body.material = look === 'photo' ? this.body.userData.paint : this[look]; const b = this.body.children[0]; b.userData.own ??= b.material; b.material = look === 'photo' ? b.userData.own : this[look]; }
    for (const m of this.body ? this.printed || [] : []) {
      const statue = /clay|marble|bronze/.test(look); m.visible = look === 'photo';
      if (statue && !m.solid) { m.solid = new THREE.Mesh(m.raised(0.55), this[look]); m.solid.name = 'Raised'; this.body.add(m.solid); }
      if (m.solid) { m.solid.visible = statue; if (statue) m.solid.material = this[look]; }
    }
    if (this.crew) { for (const p of this.crew) if (p.root) p.v.setLook(look); if (this.oval) this.oval.material = look === 'photo' ? this.oval.userData.own : this[look]; }
    if (this.teeth) this.teeth.visible = look === 'photo';
    for (const m of this.hat || []) m.material = look === 'photo' ? m.userData.own : this[look]; this.setTail();
    if (this.fur) this.fur.visible = look === 'photo'; for (const l of [this.locks, this.beard]) if (l) l.visible = look === 'photo';
    if (this.shirt) { this.shirt.material = look === 'photo' ? new THREE.MeshStandardMaterial({ color: this.res.shirt.colour, roughness: 0.9 }) : this[look]; }
  }
  /** Colour every point by how far it is from the other face: green is the same, red is 6 mm or more apart. */
  setDifference(far) {
    const { pid } = this.res, c = new Float32Array(pid.length * 3), o = new THREE.Color();
    pid.forEach((p, i) => { const d = far[p]; if (d >= 0) { const t = Math.min(1, d / 0.6); o.setHSL(0.38 * (1 - t), 0.62, 0.5 + 0.08 * t); } else o.set(0xc9d2ca); o.toArray(c, i * 3); });
    this.head.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  /** Everything needed to show this head again later. */
  snapshot() { return { res: this.own === this.res ? { ...this.res, pos: this.start.slice() } : this.own, hair: this.hair || 'own', eyesOpen: this.eyes || null, depth: { ...this.depth }, tone: { ...this.tone }, dress: { ...this.dress }, look: this.look }; }
  /** A small picture of what is on screen now. */
  thumb(size = 200) {
    this.renderer.render(this.scene, this.camera);
    const s = this.renderer.domElement, c = document.createElement('canvas'), k = Math.min(s.width, s.height); c.width = c.height = size;
    const g = c.getContext('2d'); g.fillStyle = '#d5dcd3'; g.fillRect(0, 0, size, size); g.drawImage(s, (s.width - k) / 2, (s.height - k) / 2, k, k, 0, 0, size, size); return c.toDataURL('image/jpeg', 0.85);
  }
  /** The view on screen as a picture for sharing, upright 4:5. */
  portrait() {
    const W = 1080, H = 1350, cam = this.camera, size = this.renderer.getSize(new THREE.Vector2()), ratio = this.renderer.getPixelRatio(), was = [cam.aspect, cam.fov], c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
    try {
      this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
      if (cam.aspect < W / H) cam.fov = 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect / (W / H)) * 180 / Math.PI; // never show less at the sides than a narrow screen does
      cam.aspect = W / H; cam.updateProjectionMatrix(); this.renderer.render(this.scene, cam);
      const f = g.createRadialGradient(W * 0.5, H * 0.42, 80, W * 0.5, H * 0.5, H * 0.75); f.addColorStop(0, '#f1f4ee'); f.addColorStop(1, '#c9d4ca'); g.fillStyle = f; g.fillRect(0, 0, W, H); g.drawImage(this.renderer.domElement, 0, 0);
    } finally { [cam.aspect, cam.fov] = was; cam.updateProjectionMatrix(); this.renderer.setPixelRatio(ratio); this.renderer.setSize(size.x, size.y, false); this.renderer.render(this.scene, cam); }
    return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('picture'))), 'image/jpeg', 0.92));
  }
  group() {
    const g = this.head.geometry.clone(); g.deleteAttribute('hair');
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.75 })); m.name = 'Head'; m.position.copy(this.head.position); m.quaternion.copy(this.head.quaternion);
    const all = new THREE.Group(); all.add(m); if (this.teeth) { const q = new THREE.Mesh(this.teeth.geometry, this.teeth.userData.own); q.name = 'Teeth'; q.position.copy(this.teeth.position); q.quaternion.copy(this.teeth.quaternion); all.add(q); } for (const h of this.worn) { const q = new THREE.Mesh(h.geometry, h.userData.own); q.name = h.name; q.position.copy(h.position); q.quaternion.copy(h.quaternion); all.add(q); } if (this.shirt) all.add(this.shirt.clone());
    if (this.body) {
      const o = this.body.userData.own, f = this.body.geometry.attributes.field, sh = this.body.geometry.attributes.shoe, c = new Float32Array(f.count * 3), h = this.body.geometry.clone(); h.deleteAttribute('field'); h.deleteAttribute('shoe'); for (const k of ['rest', 'cloth', 'turn']) h.deleteAttribute(k);
      const { fabric, front, back } = this.fabric, cloth = front && (fabric[0] || fabric[1]), A = cloth && reader(front.img), B = cloth && back && reader(back.img), L = this.body.geometry.attributes.cloth, U = this.body.geometry.attributes.turn, P = this.body.geometry.attributes.position, q = new THREE.Color(), mix = (T, k, i, j, l, b, c) => (j === undefined ? T.getComponent(i, k) : T.getComponent(i, k) * (1 - b - c) + T.getComponent(j, k) * b + T.getComponent(l, k) * c);
      // The colour at a corner, or anywhere inside a triangle: plain, or from the cloth of the photos.
      const at = (i, j, l, b, c) => {
        const g = (T, k) => mix(T, k, i, j, l, b, c), part = sh.getX(i), fx = g(f, 0), fw = g(f, 3), open = Math.max(g(f, 1) + o.sleeve.value, g(f, 2) - 0.05, o.hem.value > 0 ? o.hem.value - fw : -9) > 0;
        q.copy((part < -2.5 ? (fw > 0.5 && fx < 4.5 ? o.trim : o.trousers) : part < 0 ? o.shoes : open ? o.bare : fx > 0 ? o.shirt : o.trousers).value);
        const up = part > 0 && fx > 0; if (!cloth || (part < 0 && part > -2.5) || (part < -2.5 && fw > 1.5) || !(up ? fabric[0] : fabric[1]) || (part > 0 && open)) return q;
        const s = g(P, 0) > 0 ? 1 : 0, w = Math.min(1, Math.max(0, g(U, 0) * 2.5 + 0.5)), arm = up && g(U, 1) > 0.5, name = up ? (arm ? 'arm' + s : 'top') : fabric[2] ? 'tube' : 'leg' + s, u = g(L, up && !arm ? 0 : 2), v = g(L, up && !arm ? 1 : 3), a = A(name, fold(u), v), z = B ? B(name, fold(u), v) : name === 'top' && fabric[3] < 0 ? A(name, again(u), 0.17 + Math.abs(v - 0.17)) : a;
        return q.setRGB(...a.map((x, k) => (x * w + z[k] * (1 - w)) / 255), THREE.SRGBColorSpace);
      };
      for (let i = 0; i < f.count; i++) at(i).toArray(c, i * 3);
      h.setAttribute('color', new THREE.BufferAttribute(c, 3)); const w = new THREE.Mesh(h, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), p = this.body.children[0], b = new THREE.Mesh(p.geometry, p.userData.own || p.material);
      w.name = 'Body'; w.userData.fine = at; w.position.copy(this.body.position); b.name = 'Base'; w.add(b); for (const l of this.printed || []) { const t = new THREE.Mesh(l.geometry, l.userData.own); t.name = l.name; t.userData.raised = l.raised; w.add(t); } all.add(w);
    }
    if (this.crew && this.oval) { const drop = []; for (const p of this.crew) if (p.root) { const o = p.v.group(); o.position.copy(p.root.position); o.scale.copy(p.root.scale); all.add(o); } all.traverse((x) => { if (x.name === 'Base') drop.push(x); }); for (const x of drop) x.removeFromParent(); const b = new THREE.Mesh(this.oval.geometry, this.oval.userData.own); b.name = 'Base'; all.add(b); }
    return all;
  }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'), all = this.group();
    all.scale.setScalar(0.01); // centimetres to metres
    return new Blob([await new GLTFExporter().parseAsync(all, { binary: true })], { type: 'model/gltf-binary' });
  }
  /** The stand under a head without a body. */
  foot(all) {
    const { uv, base, pid, index } = this.res, P = this.solid.attributes.position.array, ring = new THREE.Box3(), p = new THREE.Vector3();
    const isBase = (i) => Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4;
    for (const i of index) if (isBase(i)) ring.expandByPoint(p.fromArray(P, pid[i] * 3));
     all.computeBoundingBox();
    const c = ring.getCenter(new THREE.Vector3()), r = ring.getSize(new THREE.Vector3()).multiplyScalar(0.5), low = all.boundingBox.min.y - 0.4;
    // A column that ends inside the neck, on a foot wide enough to stand safely.
    const post = new THREE.CylinderGeometry(1, 1.04, ring.max.y + 0.6 - (low - 0.7), 72); post.scale(r.x * 0.84, 1, r.z * 0.8); post.translate(c.x, (ring.max.y + 0.6 + low - 0.7) / 2, c.z);
    const foot = new THREE.CylinderGeometry(1, 1.05, 1.4, 96); foot.scale(r.x * 1.12, 1, r.z * 1.2); foot.translate(c.x, low - 0.7, c.z);
    return [post, foot];
  }
  /** Everything in colour for a colour printer: OBJ with one picture, as ZIP. */
  async obj(height = 100, stand = true) {
    const all = this.group();
    if (!this.body && !this.shirt && stand) { const g = this.solid.clone().applyMatrix4(this.head.matrix), c = new THREE.Color(this.neckColour() || 0x888888); this.foot(g).forEach((q, i) => { const m = new THREE.Mesh(q, new THREE.MeshStandardMaterial({ color: i ? 0x3a3f42 : c })); m.name = 'Stand'; all.add(m); }); }
    return colourFile(all, height);
  }
  /** The printable solid in centimetres, with a flat stand under the neck if wanted. */
  printable(stand, bare) {
    const parts = [this.solid, ...this.worn.map((h) => h.geometry)].map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.attributes.position.clone()); if (g.index) c.setIndex(g.index.clone()); return c; }).map((g) => g.applyMatrix4(this.head.matrix)), two = !bare && this.crew && this.oval;
    if (two) { for (const p of this.crew) if (p.root) { const g = p.v.printable(false, true); g.scale(...p.root.scale.toArray()); g.translate(...p.root.position.toArray()); parts.push(g); } parts.push(this.oval.geometry.clone()); }
    if (this.body) for (const m of two || bare ? [this.body] : [this.body, this.body.children[0]]) { const g = m.geometry.clone(); g.translate(...this.body.position.toArray()); parts.push(g); }
    if (this.body) for (const m of this.printed || []) { m.thick ??= m.raised(0.85); const g = m.thick.clone(); g.translate(...this.body.position.toArray()); parts.push(g); }
    else if (this.shirt) parts.push(this.shirt.geometry.clone()); // stands on its own
    else if (stand) {
      parts.push(...this.foot(parts[0]));
    }
    const pos = [];
    for (const g of parts) { const f = g.index ? g.toNonIndexed() : g; pos.push(f.attributes.position.array); }
    const out = new Float32Array(pos.reduce((n, a) => n + a.length, 0)); let o = 0;
    for (const a of pos) { out.set(a, o); o += a.length; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(out, 3)); geo.computeBoundingBox();
    return geo;
  }
  /** Width, depth and height in mm for a print of this height. All three always scale together. */
  printSize(height, stand) {
    const s = this.printable(stand).boundingBox.getSize(new THREE.Vector3()), k = height / s.y;
    return { width: s.x * k, depth: s.z * k, height, ofLife: height / (s.y * 10) };
  }
  async stl(height = 100, stand = true) {
    const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
    const geo = this.printable(stand), b = geo.boundingBox, s = height / (b.max.y - b.min.y);
    geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); // centred, standing on the print bed
    geo.rotateX(Math.PI / 2); geo.scale(s, s, s);
    return new Blob([new STLExporter().parse(new THREE.Mesh(geo), { binary: true })], { type: 'model/stl' });
  }
}
