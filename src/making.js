// Shows the head coming into being while it is worked out: face points on the photo, the bare shape, then the hair.
import * as THREE from 'three';

export class Making {
  constructor(canvas) {
    this.canvas = canvas; this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(26, 1, 1, 300); this.camera.position.set(0, 3, 74); this.camera.lookAt(0, 1.5, 0);
    const key = new THREE.DirectionalLight(0xfff6ec, 2.2); key.position.set(-16, 20, 38); this.scene.add(key, new THREE.HemisphereLight(0xffffff, 0xcdbfb2, 1.7));
    this.turn = new THREE.Group(); this.scene.add(this.turn);
  }
  start(photo, points) {
    this.clear(); const w = this.canvas.parentElement.clientWidth, h = this.canvas.parentElement.clientHeight; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.t0 = performance.now();
    if (photo) {
      const side = 36, map = new THREE.TextureLoader().load(photo); map.colorSpace = THREE.SRGBColorSpace;
      this.card = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshBasicMaterial({ map, transparent: true })); this.card.position.y = 1.5; this.scene.add(this.card);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(([x, y]) => [(x - 0.5) * side, (0.5 - y) * side + 1.5, 0.3]), 3));
      this.dots = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.4 * Math.min(devicePixelRatio, 2), sizeAttenuation: false, transparent: true, opacity: 0.9 })); this.dotCount = points.length; this.scene.add(this.dots);
    }
    this.renderer.setAnimationLoop(() => {
      const t = (performance.now() - this.t0) / 1000; this.turn.rotation.y = Math.sin(t * 0.9) * 0.75;
      if (this.dots) this.dots.geometry.setDrawRange(0, Math.min(this.dotCount, Math.floor(t * 420)));
      if (this.head && this.card) { this.card.material.opacity -= 0.06; this.dots.material.opacity -= 0.06; if (this.card.material.opacity <= 0) { this.scene.remove(this.card, this.dots); this.card = this.dots = null; } }
      if (this.head) { const k = Math.min(1, (performance.now() - this.born) / 700); this.head.material.opacity = k; }
      this.renderer.render(this.scene, this.camera);
    });
  }
  /** A new state of the shape, from the worker. */
  shape({ pos, tris, hair }) {
    const old = this.head, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(tris, 1)); g.computeVertexNormals();
    const c = new Float32Array(pos.length), a = new THREE.Color(0xd98a66), b = new THREE.Color(0x3a302a), m = new THREE.Color(); for (let i = 0; i < pos.length / 3; i++) m.copy(a).lerp(b, hair ? hair[i] : 0).toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.head = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true, opacity: 0 })); this.wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13 }));
    if (old) { this.turn.clear(); old.geometry.dispose(); old.material.dispose(); } this.turn.add(this.head, this.wire); this.born = performance.now();
  }
  clear() { this.renderer.setAnimationLoop(null); this.turn.clear(); if (this.card) this.scene.remove(this.card, this.dots); this.head = this.card = this.dots = null; }
}
