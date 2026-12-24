// Serve MediaPipe's runtime from our own domain instead of a CDN.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
const from = 'node_modules/@mediapipe/tasks-vision/wasm';
mkdirSync('public/wasm', { recursive: true });
for (const f of readdirSync(from)) {
  if (f.startsWith('vision_wasm')) cpSync(`${from}/${f}`, `public/wasm/${f}`);
}
