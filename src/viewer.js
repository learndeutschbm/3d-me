import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SHELLS = 14;

export class Viewer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(24, 1, 1, 400);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, minDistance: 35, maxDistance: 130, autoRotateSpeed: 2.6 });
    this.key = new THREE.DirectionalLight(0xffffff, 1.1); this.key.position.set(-12, 18, 40);
    this.camera.add(this.key); // light follows the viewer, so no side is ever black
    this.scene.add(this.camera, new THREE.HemisphereLight(0xffffff, 0xc9c2b8, 2.3));
    this.clay = new THREE.MeshStandardMaterial({ color: 0xd98a66, roughness: 0.85 });
    this.wire = new THREE.MeshBasicMaterial({ color: 0x1f3a34, wireframe: true });
    this.look = 'photo';
    this.home();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.renderer.setAnimationLoop(() => { if (canvas.offsetParent) { this.controls.update(); this.renderer.render(this.scene, this.camera); } });
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const half = Math.tan(THREE.MathUtils.degToRad(12));
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half * Math.max(1, 0.86 * h / w)));
    this.camera.updateProjectionMatrix();
  }
  home() { const b = this.solid && (this.solid.computeBoundingBox(), this.solid.boundingBox), y = b ? (b.min.y + b.max.y) / 2 : 0.6;
    this.camera.position.set(0, y + 1.5, b ? 80 * Math.max(1, (b.max.x - b.min.x) / 21) : 80); this.controls.target.set(0, y, 0); }

  show({ pos, hair, texture, length, index, pid, uv, tris, skinTris, base }) {
    this.clear();
    const flat = new THREE.BufferGeometry(); // shared points: smooth across seams, sealed for printing
    flat.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    flat.setIndex(new THREE.BufferAttribute(skinTris, 1)); flat.computeVertexNormals(); // shade without the base
    flat.setIndex(new THREE.BufferAttribute(tris, 1)); this.solid = flat;
    const n = pid.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), F = new Float32Array(n), nor = flat.attributes.normal.array;
    for (let i = 0; i < n; i++) { F[i] = hair[pid[i]]; for (let k = 0; k < 3; k++) { P[i * 3 + k] = pos[pid[i] * 3 + k]; N[i * 3 + k] = nor[pid[i] * 3 + k]; } }
    for (let i = 0; i < n; i++) if (Math.abs(uv[i * 2] - base[0]) < 1e-4 && Math.abs(uv[i * 2 + 1] - base[1]) < 1e-4) N.set([0, -1, 0], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const c = Object.assign(document.createElement('canvas'), { width: texture.width, height: texture.height });
    c.getContext('2d').putImageData(new ImageData(texture.data, texture.width, texture.height), 0, 0);
    this.map = new THREE.CanvasTexture(c);
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.flipY = false; this.map.anisotropy = 4;
    this.skin = new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.82 });
    this.head = new THREE.Mesh(geo, this.skin); this.head.name = 'Head';

    // Hair strands: thin copies of the hair surface, each showing only the tips that reach that far.
    const idx = [];
    for (let i = 0; i < index.length; i += 3) if (F[index[i]] + F[index[i + 1]] + F[index[i + 2]] > 0.9) idx.push(index[i], index[i + 1], index[i + 2]);
    this.fur = null;
    if (idx.length) {
      const fg = geo.clone(); fg.setIndex(idx); fg.setAttribute('hair', new THREE.BufferAttribute(F, 1));
      const mat = new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.75 });
      mat.onBeforeCompile = (s) => {
        s.uniforms.len = { value: length };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float hair; uniform float len; varying float vL; varying float vH;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vL = (float(gl_InstanceID) + 1.0) / ${SHELLS}.0; vH = hair;
            transformed += (normal + vec3(0.0, -0.55, 0.0) * vL) * len * vL * hair;`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vL; varying float vH; float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }')
          .replace('#include <map_fragment>', `#include <map_fragment>
            vec2 g = vMapUv * vec2(${(texture.width * 0.488).toFixed(1)}, 500.0), c = floor(g); float r = h21(c);
            vec2 o = fract(g) - 0.5 - (vec2(h21(c + 7.1), h21(c + 3.7)) - 0.5) * 0.5;
            if (vL > r * smoothstep(0.25, 0.8, vH) || length(o) > 0.5 * (1.1 - vL)) discard;
            diffuseColor.rgb *= mix(0.72, 1.18, vL) * (0.82 + 0.36 * h21(c + 1.3));`);
      };
      this.fur = new THREE.InstancedMesh(fg, mat, SHELLS);
      const I = new THREE.Matrix4(); for (let i = 0; i < SHELLS; i++) this.fur.setMatrixAt(i, I);
      this.fur.frustumCulled = false;
      this.scene.add(this.fur);
    }
    this.scene.add(this.head);
    this.setLook(this.look); this.home(); this.resize();
  }
  clear() {
    for (const m of [this.head, this.fur]) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    this.fur?.material.dispose(); this.skin?.dispose(); this.map?.dispose(); this.solid?.dispose();
  }
  setLook(look) {
    this.look = look;
    if (!this.head) return;
    this.head.material = look === 'photo' ? this.skin : this[look];
    if (this.fur) this.fur.visible = look === 'photo';
  }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const m = new THREE.Mesh(this.head.geometry, this.skin); m.name = 'Head';
    m.scale.setScalar(0.01); // centimetres to metres
    return new Blob([await new GLTFExporter().parseAsync(m, { binary: true })], { type: 'model/gltf-binary' });
  }
  async stl() {
    const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
    const geo = this.solid.clone(); geo.computeBoundingBox();
    const s = 80 / (geo.boundingBox.max.y - geo.boundingBox.min.y); // 80 mm tall, standing up
    geo.rotateX(Math.PI / 2); geo.scale(s, s, s);
    return new Blob([new STLExporter().parse(new THREE.Mesh(geo), { binary: true })], { type: 'model/stl' });
  }
}
