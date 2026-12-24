# 3D Me

Turn a photo of a face into a 3D head you can spin, download (GLB) or 3D print (STL).

- Finds faces with [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (478 points). It does not identify who someone is.
- Builds and shows the head with [three.js](https://threejs.org).
- Runs fully in the browser. Photos are never uploaded, and `vercel.json` blocks requests to other sites.
- The face comes from the photo. The back of the head is an estimate, because one photo cannot show it.

## Run it

```bash
npm install
npm run dev
```

Vercel builds it with `npm run build` and serves `dist`.

`public/models/face_landmarker.task` is Google's MediaPipe model (Apache 2.0).
