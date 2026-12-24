import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class Viewer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, minDistance: 4, maxDistance: 14, autoRotateSpeed: 2.4 });
    const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-2, 2.5, 4);
    const rim = new THREE.DirectionalLight(0xcfe0ff, 1.1); rim.position.set(3, 2, -4);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 2.2), key, rim);
    this.clay = new THREE.MeshStandardMaterial({ color: 0xd98a66, roughness: 0.85 });
    this.wire = new THREE.MeshBasicMaterial({ color: 0x1f3a34, wireframe: true });
    this.group = new THREE.Group(); this.scene.add(this.group);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.look = 'photo';
    this.home();
    this.renderer.setAnimationLoop(() => { this.controls.update(); this.renderer.render(this.scene, this.camera); });
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement.parentElement;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the whole head in view on narrow screens too.
    const half = Math.tan(THREE.MathUtils.degToRad(15));
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half * Math.max(1, 0.92 * h / w)));
    this.camera.updateProjectionMatrix();
  }
  home() { this.camera.position.set(0, 0.25, 7.2); this.controls.target.set(0, 0.12, -0.6); }
  setTexture(canvas) {
    this.map?.dispose();
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.flipY = false;
    this.map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.skin = new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.9 });
    this.hair = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  }
  show({ face, skull, solid }) {
    this.group.children.forEach((m) => m.geometry.dispose());
    this.group.clear(); this.solid?.dispose(); this.solid = solid;
    this.face = new THREE.Mesh(face); this.face.name = 'Face';
    this.skull = new THREE.Mesh(skull); this.skull.name = 'Head';
    this.group.add(this.face, this.skull);
    this.setLook(this.look);
  }
  setLook(look) {
    this.look = look;
    if (!this.face) return;
    this.face.material = look === 'photo' ? this.skin : this[look];
    this.skull.material = look === 'photo' ? this.hair : this[look];
  }
  async glb() {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const g = new THREE.Group(); g.name = '3D Me';
    const a = new THREE.Mesh(this.face.geometry, this.skin), b = new THREE.Mesh(this.skull.geometry, this.hair);
    a.name = 'Face'; b.name = 'Head'; g.add(a, b);
    return new Blob([await new GLTFExporter().parseAsync(g, { binary: true })], { type: 'model/gltf-binary' });
  }
  async stl() {
    const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
    const geo = this.solid.clone(); geo.computeBoundingBox();
    const s = 80 / (geo.boundingBox.max.y - geo.boundingBox.min.y); // 80 mm tall, Z up
    geo.rotateX(Math.PI / 2); geo.scale(s, s, s);
    return new Blob([new STLExporter().parse(new THREE.Mesh(geo), { binary: true })], { type: 'model/stl' });
  }
}
