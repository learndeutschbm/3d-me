import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

export const EDGES = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
let ready;

export function loadDetector() {
  ready ??= (async () => {
    const files = await FilesetResolver.forVisionTasks('/wasm');
    return FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numFaces: 6,
      minFaceDetectionConfidence: 0.4, minFacePresenceConfidence: 0.4,
    });
  })().catch((e) => { ready = undefined; throw e; });
  return ready;
}

export async function findFaces(canvas) {
  const detector = await loadDetector();
  const { width: w, height: h } = canvas;
  let faces = detector.detect(canvas).faceLandmarks;
  if (faces.length) return faces;
  // The detector misses small faces, so look again in enlarged parts of the photo.
  for (const size of [0.6, 0.35]) {
    const side = Math.max(w, h) * size, cw = Math.min(w, side), ch = Math.min(h, side);
    const tile = document.createElement('canvas');
    tile.width = 768; tile.height = Math.round(768 * ch / cw);
    const nx = Math.ceil((w - cw) / (cw / 2)) + 1, ny = Math.ceil((h - ch) / (ch / 2)) + 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = nx > 1 ? (w - cw) * i / (nx - 1) : 0, y = ny > 1 ? (h - ch) * j / (ny - 1) : 0;
      tile.getContext('2d').drawImage(canvas, x, y, cw, ch, 0, 0, tile.width, tile.height);
      for (const f of detector.detect(tile).faceLandmarks) {
        const g = f.map((p) => ({ x: (x + p.x * cw) / w, y: (y + p.y * ch) / h, z: p.z * cw / w }));
        const near = (o) => Math.hypot((o[1].x - g[1].x) * w, (o[1].y - g[1].y) * h) < Math.abs(g[454].x - g[234].x) * w * 0.6;
        if (!faces.some(near)) faces.push(g);
      }
      await new Promise((r) => setTimeout(r));
    }
    if (faces.length) return faces;
  }
  return faces;
}
