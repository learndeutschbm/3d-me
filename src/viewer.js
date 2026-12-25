import * as THREE from 'three';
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
  brow: { name: 'Brow', at: bump(0, 5.6, 10.6, 5.5, 1.5, 3), reach: 0.8 },
  eyes: { name: 'Eyes', at: pair(3.1, 3.4, 9.2, 1.7, 1.3, 2), reach: 0.7 },
  cheeks: { name: 'Cheeks', at: pair(4.6, -0.8, 8.2, 2.4, 2.6, 3), reach: 1.2 },
  lips: { name: 'Lips', at: bump(0, -3.4, 11.2, 2.7, 1.2, 2.4), reach: 0.8 },
  chin: { name: 'Chin', at: bump(0, -7.3, 10, 2.8, 1.8, 3), reach: 1.5 },
};

export class Viewer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 1, 400);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, minDistance: 26, maxDistance: 130, autoRotateSpeed: 2.6 });
    const key = new THREE.DirectionalLight(0xfff6ec, 1.35), rim = new THREE.DirectionalLight(0xdfeaff, 0.5);
    key.position.set(-16, 20, 38); rim.position.set(30, 14, -10);
    this.camera.add(key, rim); // the light follows the viewer, so no side is ever black
    this.scene.add(this.camera, new THREE.HemisphereLight(0xffffff, 0xcdbfb2, 2.25));
    this.clay = new THREE.MeshStandardMaterial({ color: 0xd98a66, roughness: 0.85 });
    this.wire = new THREE.MeshBasicMaterial({ color: 0x1f3a34, wireframe: true });
    this.heat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.look = 'photo'; this.depth = {}; this.tone = { light: 0, warm: 0, eyes: 0, hair: 0 };
    this.home();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.renderer.setAnimationLoop(() => { if (canvas.offsetParent) { this.controls.update(); this.renderer.render(this.scene, this.camera); } });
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
  home() {
    const b = this.solid && (this.solid.computeBoundingBox(), this.solid.boundingBox), y = b ? (b.min.y + b.max.y) / 2 : 0.6;
    this.camera.position.set(0, y + 1.5, b ? 60 * Math.max(1, (b.max.x - b.min.x) / 21, (b.max.y - b.min.y) / 30) : 60); this.controls.target.set(0, y, 0);
  }

  show(res) {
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
            vec2 g = vMapUv * vec2(${(texture.width * 0.44).toFixed(1)}, 450.0), c = floor(g); float r = h21(c), tuft = 0.65 * soft(g / vec2(5.0, 16.0)) + 0.35 * soft(g / vec2(2.0, 9.0) + 31.0);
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
    this.locks = null;
    if (res.strands) {
      const g = new THREE.BufferGeometry(), s = res.strands;
      g.setAttribute('position', new THREE.BufferAttribute(s.pos.slice(), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(s.col.length), 3)); g.setIndex(new THREE.BufferAttribute(s.line, 1));
      this.locks = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })); this.locks.frustumCulled = false; this.scene.add(this.locks);
      this.tint();
    }
    this.scene.add(this.head);
    this.shirt = null;
    if (res.shirt) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(res.shirt.pos, 3)); g.setIndex(new THREE.BufferAttribute(res.shirt.tris, 1)); g.computeVertexNormals();
      this.shirt = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: res.shirt.colour, roughness: 0.9 })); this.shirt.name = 'Shirt'; this.scene.add(this.shirt);
    }
    this.bend(); this.setLook(this.look); this.home(); this.resize();
  }

  /** Colour of the loose strands, following the hair slider. */
  tint() {
    if (!this.locks) return;
    const a = this.locks.geometry.attributes.color, c = this.res.strands.col, e = 2 ** ((0.5 - this.tone.hair) * 0.85);
    for (let i = 0; i < c.length; i++) a.array[i] = c[i] ** (e * 2.2);
    a.needsUpdate = true;
  }

  /** Move the surface to where the depth sliders say. Values run from -1 to 1. */
  bend() {
    if (!this.res) return;
    const { pid, uv, base, skinTris } = this.res, pos = this.solid.attributes.position.array;
    pos.set(this.start);
    for (const [k, v] of Object.entries(this.depth)) if (v) { const f = this.pull[k]; const [x, y, z] = DEPTHS[k].way || [0, 0, 1]; for (let i = 0; i < f.length; i++) if (f[i]) { const m = f[i] * v; pos[i * 3] += x * m; pos[i * 3 + 1] += y * m; pos[i * 3 + 2] += z * m; } }
    if (this.locks) { const s = this.res.strands, o = this.locks.geometry.attributes.position; for (let i = 0; i < s.root.length; i++) { const j = s.root[i] * 3; for (let k = 0; k < 3; k++) o.array[i * 3 + k] = s.pos[i * 3 + k] + pos[j + k] - this.start[j + k]; } o.needsUpdate = true; }
    this.solid.setIndex(this.shade); this.solid.computeVertexNormals(); this.solid.setIndex(this.sealed); // shade without the flat base
    const nor = this.solid.attributes.normal.array, g = this.head.geometry, P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < pid.length; i++) {
      const j = pid[i] * 3;
      for (let k = 0; k < 3; k++) { P[i * 3 + k] = pos[j + k]; N[i * 3 + k] = nor[j + k]; }
      if (Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4) { N[i * 3] = 0; N[i * 3 + 1] = -1; N[i * 3 + 2] = 0; }
    }
    this.solid.attributes.position.needsUpdate = g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    g.computeBoundingSphere();
  }

  /** Colour sliders: brightness and warmth of the skin, brightness of the hair. Values run from -1 to 1. */
  paint() {
    const { texture: t, skinArea, eyes: lift } = this.res, d = t.data, o = new Uint8ClampedArray(d);
    const light = this.tone.light, warm = this.tone.warm - 0.07, hair = this.tone.hair - 0.5, open = 0.6 + 0.4 * this.tone.eyes; // the middle of each slider
    const clear = Float32Array.from({ length: 256 }, (_, v) => Math.exp(v / 280 * Math.max(0, open)));
    {
      const table = (v, lift, tint) => 255 * Math.min(1, Math.max(0, (v / 255) ** (2 ** (-lift * 0.85)) * (1 + tint)));
      const make = (lift, w) => [w * 0.13, w * 0.02, -w * 0.17].map((k) => Float32Array.from({ length: 256 }, (_, v) => table(v, lift, k)));
      const S = make(light, warm), H = make(hair, 0);
      for (let i = 0, p = 0; p < skinArea.length; i += 4, p++) { const a = skinArea[p] / 255; for (let k = 0; k < 3; k++) { const e = lift[p * 3 + k], v = e ? Math.min(255, d[i + k] * clear[e]) | 0 : d[i + k]; o[i + k] = S[k][v] * a + H[k][v] * (1 - a); } }
    }
    this.paper.getContext('2d').putImageData(new ImageData(o, t.width, t.height), 0, 0);
    this.map.needsUpdate = true; this.tint();
  }

  clear() {
    for (const m of [this.head, this.fur, this.locks, this.shirt]) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    this.fur?.material.dispose(); this.locks?.material.dispose(); this.locks = null; this.skin?.dispose(); this.map?.dispose(); this.fine?.dispose(); this.solid?.dispose();
  }
  setLook(look) {
    this.look = look;
    if (!this.head) return;
    this.head.material = look === 'photo' ? this.skin : this[look];
    if (this.fur) this.fur.visible = look === 'photo'; if (this.locks) this.locks.visible = look === 'photo';
    if (this.shirt) { this.shirt.material = look === 'photo' ? new THREE.MeshStandardMaterial({ color: this.res.shirt.colour, roughness: 0.9 }) : this[look]; }
  }
  /** Colour every point by how far it is from the other face: green is the same, red is 6 mm or more apart. */
  setDifference(far) {
    const { pid } = this.res, c = new Float32Array(pid.length * 3), o = new THREE.Color();
    pid.forEach((p, i) => { const d = far[p]; if (d >= 0) { const t = Math.min(1, d / 0.6); o.setHSL(0.38 * (1 - t), 0.62, 0.5 + 0.08 * t); } else o.set(0xc9d2ca); o.toArray(c, i * 3); });
    this.head.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  /** A framed picture of the figure, as a PNG. */
  portrait() {
    const W = 1080, H = 1350, size = this.renderer.getSize(new THREE.Vector2()), ratio = this.renderer.getPixelRatio(), keep = [this.camera.aspect, this.camera.fov, this.camera.position.clone(), this.camera.quaternion.clone()];
    const b = new THREE.Box3().setFromObject(this.head); if (this.shirt) b.expandByObject(this.shirt);
    const mid = (b.min.y + b.max.y) / 2, tall = b.max.y - b.min.y;
    this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H; this.camera.fov = 24; this.camera.position.set(16, mid + 3, tall * 2.95); this.camera.lookAt(0, mid + tall * 0.02, 0); this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d'), f = g.createRadialGradient(W * 0.5, H * 0.42, 80, W * 0.5, H * 0.5, H * 0.75);
    f.addColorStop(0, '#f7ead2'); f.addColorStop(1, '#e3b98f'); g.fillStyle = f; g.fillRect(0, 0, W, H); g.drawImage(this.renderer.domElement, 0, 0);
    [this.camera.aspect, this.camera.fov] = keep; this.camera.position.copy(keep[2]); this.camera.quaternion.copy(keep[3]); this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(size.x, size.y, false);
    return new Promise((ok) => c.toBlob(ok, 'image/png'));
  }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const g = this.head.geometry.clone(); g.deleteAttribute('hair');
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.75 })); m.name = 'Head';
    const all = new THREE.Group(); all.add(m); if (this.shirt) all.add(this.shirt.clone());
    all.scale.setScalar(0.01); // centimetres to metres
    return new Blob([await new GLTFExporter().parseAsync(all, { binary: true })], { type: 'model/gltf-binary' });
  }
  /** The printable solid in centimetres, with a flat stand under the neck if wanted. */
  printable(stand) {
    const parts = [this.solid.clone()];
    if (this.shirt) parts.push(this.shirt.geometry.clone()); // stands on its own
    else if (stand) {
      const { uv, base, pid, index } = this.res, P = this.solid.attributes.position.array, ring = new THREE.Box3(), p = new THREE.Vector3();
      const isBase = (i) => Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4;
      for (const i of index) if (isBase(i)) ring.expandByPoint(p.fromArray(P, pid[i] * 3));
      const all = parts[0]; all.computeBoundingBox();
      const c = ring.getCenter(new THREE.Vector3()), r = ring.getSize(new THREE.Vector3()).multiplyScalar(0.5), low = all.boundingBox.min.y - 0.4;
      // A column that ends inside the neck, on a foot wide enough to stand safely.
      const post = new THREE.CylinderGeometry(1, 1.04, ring.max.y + 0.6 - (low - 0.7), 72); post.scale(r.x * 0.84, 1, r.z * 0.8); post.translate(c.x, (ring.max.y + 0.6 + low - 0.7) / 2, c.z);
      const foot = new THREE.CylinderGeometry(1, 1.05, 1.4, 96); foot.scale(r.x * 1.12, 1, r.z * 1.2); foot.translate(c.x, low - 0.7, c.z);
      parts.push(post, foot);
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
