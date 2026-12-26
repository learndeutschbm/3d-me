# 3D Me

Turn photos of a face into a 3D head with hair that you can spin, download (GLB) or 3D print (STL).

- Live camera with an outline for the head, live hints, a beep and automatic capture once the angle is right.
- Asks for a front photo, both sides and the back. The front one is enough to start; more photos give a truer shape and hair.
- Finds faces with [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) (478 points). It does not identify who someone is.
- Bends a full head model (ears, neck, closed surface) to the points found in all photos, measures hair volume from the hair outline, paints the face from the front photo and shades the hair from all of them.
- Shows the head with [three.js](https://threejs.org).
- Share button for a picture or the 3D model, a Share app button, and settings: light or dark, camera, picture quality, print units, saving.
- Body photos (front, side, back) give sizes, and also the kind and colour of top, lower part, border and shoes.
- The real cloth from the photos (patterns, logos, zips) is laid on the figure; a longer top such as a jacket keeps its length.
- Couple and Group tabs: up to 6 people from one photo, several photos or saved heads, on one base, with postures (arm around, heads together, holding hands, side by side, two rows).
- Hair hidden by a hat or another head is filled in; hats become 3D hats; teeth keep their place and colour; eyes look straight ahead.
- Runs fully in the browser. Photos are never uploaded, and `vercel.json` blocks requests to other sites.
- Corrects the stretching of close-up phone photos and evens out light and shadow on the skin.
- Sliders for depth (nose, brow, eyes, cheeks, lips, chin) and colour.
- 3D print export (STL) at any height in inches, cm or mm with locked proportions.
- Full-colour print export: OBJ with one texture, as ZIP; every part is a closed solid.
- Full body: puts the head on a man or a woman, with a choice of build, pose, hair style, tops, trousers, skirts, saree, dhoti (mundu), a classic robe, shoes, colours, arm muscles, and a name or logo on the clothes, in colour, marble or bronze, ready to print.
- Body from photos: measures chest, waist, hips, shoulders and legs from a front, side and back photo of the whole person, or takes sizes in cm.
- Two people: compares two faces (similarity per feature, difference map) or mixes them into a cartoon child, as a picture, GLB or STL.
- Saved heads: keep, open, rename and delete them. They stay in the browser on the device.
- Can be installed as an app and works offline after the first use.

## Run it

```bash
npm install
npm run dev
```

Vercel builds it with `npm run build` and serves `dist`.

## Credits

- `public/models/face_landmarker.task`, `pose_landmarker_lite.task` and `hair_segmenter.tflite`: Google MediaPipe, Apache 2.0.
- `public/models/head.bin` and `public/poses`: made from [ICT-FaceKit](https://github.com/ICT-VGL/ICT-FaceKit), MIT licence, Copyright (c) 2020 USC Institute for Creative Technologies. The full licence is in `public/models/LICENSE-ICT-FaceKit.txt`. `tools/build-template.py` rebuilds the file.
- `public/models/body.bin`: made from the [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, targets and rig, CC0. `tools/build-body.py` rebuilds the file.
