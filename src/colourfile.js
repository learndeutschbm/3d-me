import * as THREE from 'three';
// A file for printers that print in colour: OBJ with one single picture for all colours, packed as ZIP.
const GAP = 4, WIDE = 4096, MOST = 15.5e6; // more would be too large a picture for some phones
const byte = (v) => { const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.min(255, Math.max(0, Math.round(s * 255))); };
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.ceil(w), height: Math.ceil(h) });
/** The picture of a material, drawn on its own middle colour, so that see-through parts do not turn black. */
function picture(map) {
  const i = map.image, c = canvas(i.width, i.height), g = c.getContext('2d', { willReadFrequently: true });
  if (i.data) g.putImageData(new ImageData(new Uint8ClampedArray(i.data), i.width, i.height), 0, 0); else g.drawImage(i, 0, 0);
  return c;
}
function backed(c) {
  const s = canvas(64, 64), g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 64, 64); const d = g.getImageData(0, 0, 64, 64).data, m = [0, 0, 0]; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { for (let k = 0; k < 3; k++) m[k] += d[i + k]; n++; }
  const o = canvas(c.width, c.height), q = o.getContext('2d'); q.fillStyle = n ? `rgb(${m.map((v) => Math.round(v / n)).join()})` : '#fff'; q.fillRect(0, 0, o.width, o.height); q.drawImage(c, 0, 0); return o;
}
/** An open sheet, such as the teeth, as a closed piece whose back lies inside the head. */
function thick(g) {
  const a = g.attributes.position, u = g.attributes.uv, n = a.count, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), T = Array.from(g.index.array), idx = T.slice(), edge = new Map();
  for (let i = 0; i < n; i++) { pos.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3); pos.set([a.getX(i) * 0.96, a.getY(i), a.getZ(i) - 0.7], (n + i) * 3); for (const q of [i, n + i]) uv.set([u.getX(i), u.getY(i)], q * 2); }
  for (let k = 0; k < T.length; k += 3) { const t = [T[k], T[k + 1], T[k + 2]]; idx.push(n + t[0], n + t[2], n + t[1]); for (let j = 0; j < 3; j++) { const p = t[j], q = t[(j + 1) % 3], back = q + '_' + p; if (edge.has(back)) edge.delete(back); else edge.set(p + '_' + q, [p, q]); } }
  for (const [p, q] of edge.values()) idx.push(p, n + p, q, q, n + p, n + q);
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); o.setIndex(idx); return o;
}
/** all: a group of closed meshes in centimetres, y up. height: of the print in mm. */
export async function colourFile(all, height, name = '3d-me') {
  all.updateMatrixWorld(true); const parts = [], box = new THREE.Box3(), p = new THREE.Vector3();
  all.traverse((m) => {
    if (!m.isMesh) return;
    const g = m.name === 'Teeth' ? thick(m.geometry) : m.userData.raised ? m.userData.raised(0.4) : m.geometry, a = g.attributes.position, pos = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) p.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
    const index = g.index ? g.index.array : Uint32Array.from({ length: a.count }, (_, i) => i), mat = m.material;
    for (const i of index) { p.fromArray(pos, i * 3); box.expandByPoint(p); }
    parts.push({ name: m.name || 'Part', pos, index, uv: mat.map && g.attributes.uv, map: mat.map, tint: mat.color, colours: mat.vertexColors && g.attributes.color, fine: m.userData.fine });
  });
  // Pictures below each other; then a field for each plain colour, and one for each triangle with several colours.
  const maps = [...new Set(parts.filter((q) => q.uv).map((q) => q.map))].map((map) => ({ map, c: backed(picture(map)) }));
  const flat = new Map(), many = [], S = 16;
  for (const q of parts) if (!q.uv) {
    const T = q.index.length / 3, C = q.colours, t = q.tint || { r: 1, g: 1, b: 1 }, rgb = (c) => [byte(c.r * t.r), byte(c.g * t.g), byte(c.b * t.b)], one = (i) => (C ? rgb({ r: C.getX(i), g: C.getY(i), b: C.getZ(i) }) : rgb({ r: 1, g: 1, b: 1 })); q.cell = new Int32Array(T);
    for (let k = 0; k < T; k++) {
      const [i, j, l] = [q.index[k * 3], q.index[k * 3 + 1], q.index[k * 3 + 2]], v = [one(i), one(j), one(l)], key = v[0].join();
      if (key === v[1].join() && key === v[2].join()) { if (!flat.has(key)) flat.set(key, flat.size); q.cell[k] = -1 - flat.get(key); } // one colour
      else { q.cell[k] = many.length; many.push(q.fine ? (b, c) => rgb(q.fine(i, j, l, b, c)) : (b, c) => v[0].map((x, h) => x * (1 - b - c) + v[1][h] * b + v[2][h] * c)); }
    }
  }
  const D = many.length > 160000 ? 4 : many.length > 80000 ? 6 : 8, row = WIDE / D | 0, plain = WIDE / S | 0, lowA = Math.ceil(flat.size / plain) * S, low = lowA + Math.ceil(many.length / row) * D, area = maps.reduce((n, { c }) => n + Math.min(WIDE, c.width) * c.height * Math.min(1, WIDE / c.width), 0), shrink = Math.min(1, Math.sqrt(Math.max(3e6, MOST - low * WIDE) / Math.max(1, area)));
  let x = 0, y = 0, tall = 0; for (const m of maps.sort((a, b) => b.c.height - a.c.height)) { const k = Math.min(1, WIDE / m.c.width) * shrink, w = Math.floor(m.c.width * k), h = Math.floor(m.c.height * k); if (x + w > WIDE) { x = 0; y += tall + GAP; tall = 0; } Object.assign(m, { x, y, w, h }); x += w + GAP; tall = Math.max(tall, h); }
  const top = maps.length ? y + tall + GAP : 0, H = top + low, sheet = canvas(WIDE, H), g = sheet.getContext('2d'); if (!g) throw new Error('picture too large'); g.fillStyle = '#808080'; g.fillRect(0, 0, WIDE, H); g.imageSmoothingQuality = 'high';
  for (const m of maps) { g.drawImage(m.c, m.x, m.y, m.w, m.h); m.c.width = 0; }
  for (const [key, k] of flat) { g.fillStyle = `rgb(${key})`; g.fillRect((k % plain) * S, top + (k / plain | 0) * S, S, S); }
  const lines = Math.ceil(many.length / row), from = top + lowA; // each field shows its triangle; the other half repeats the long side
  for (let r = 0; r < lines; r++) {
    const im = g.createImageData(WIDE, D); for (let e = 0; e < row && r * row + e < many.length; e++) { const f = many[r * row + e]; for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) { let b = Math.min(1, Math.max(0, (i - 0.5) / (D - 2))), c = Math.min(1, Math.max(0, (j - 0.5) / (D - 2))); const t = b + c; if (t > 1) { b /= t; c /= t; } const v = f(b, c), o = (j * WIDE + e * D + i) * 4; im.data[o] = v[0]; im.data[o + 1] = v[1]; im.data[o + 2] = v[2]; im.data[o + 3] = 255; } } g.putImageData(im, 0, from + r * D);
    if (r % 12 === 11) await new Promise((q) => setTimeout(q));
  }
  // Text: points are shared, so that every part stays one closed solid.
  const s = height / (box.max.y - box.min.y), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, enc = new TextEncoder(), out = []; let buf = [`# 3D Me, ${Math.round(height)} mm high, unit: millimetre\nmtllib ${name}.mtl\nusemtl colour\n`], nv = 0, nt = 0;
  const flush = (all) => { if (all || buf.length > 40000) { out.push(enc.encode(buf.join(''))); buf = []; } }, tex = (u, v) => { buf.push(`vt ${(u / WIDE).toFixed(6)} ${(1 - v / H).toFixed(6)}\n`); return ++nt; };
  const made = new Map(); // corners of the small fields
  for (const q of parts) {
    buf.push(`o ${q.name.replace(/\W+/g, '_')}\n`); const seen = new Map(), id = new Uint32Array(q.pos.length / 3), used = new Uint8Array(id.length); for (const i of q.index) used[i] = 1;
    for (let i = 0; i < id.length; i++) { if (!used[i]) continue; const [a, b, c] = [q.pos[i * 3], q.pos[i * 3 + 1], q.pos[i * 3 + 2]], key = `${Math.round(a * 1e4)},${Math.round(b * 1e4)},${Math.round(c * 1e4)}`; let n = seen.get(key); if (n === undefined) { n = ++nv; seen.set(key, n); buf.push(`v ${((a - cx) * s).toFixed(5)} ${((cz - c) * s).toFixed(5)} ${((b - box.min.y) * s).toFixed(5)}\n`); flush(); } id[i] = n; }
    let corner = null; if (q.uv) { const m = maps.find((o) => o.map === q.map); corner = new Uint32Array(id.length); for (let i = 0; i < id.length; i++) if (used[i]) { const u = Math.min(1, Math.max(0, q.uv.getX(i))), w = Math.min(1, Math.max(0, q.map.flipY ? 1 - q.uv.getY(i) : q.uv.getY(i))); corner[i] = tex(m.x + 0.5 + u * (m.w - 1), m.y + 0.5 + w * (m.h - 1)); flush(); } }
    for (let k = 0; k < q.index.length; k += 3) {
      const i = q.index[k], j = q.index[k + 1], l = q.index[k + 2], a = id[i], b = id[j], c = id[l]; if (a === b || b === c || a === c) continue;
      let t; if (corner) t = [corner[i], corner[j], corner[l]]; else { const f = q.cell[k / 3]; t = made.get(f); if (!t) { if (f < 0) { const n = tex(((-1 - f) % plain + 0.5) * S, top + (((-1 - f) / plain | 0) + 0.5) * S); t = [n, n, n]; } else { const X = (f % row) * D + 1, Y = from + (f / row | 0) * D + 1; t = [tex(X, Y), tex(X + D - 2, Y), tex(X, Y + D - 2)]; } made.set(f, t); } }
      buf.push(`f ${a}/${t[0]} ${b}/${t[1]} ${c}/${t[2]}\n`); flush();
    }
  }
  flush(true); const png = await new Promise((ok, bad) => sheet.toBlob((b) => (b ? ok(b) : bad(new Error('picture'))), 'image/png')); sheet.width = 0;
  const { Zip, ZipDeflate, ZipPassThrough } = await import('three/addons/libs/fflate.module.js'), zip = [], z = new Zip((e, d) => { if (e) throw e; zip.push(d); });
  const obj = new ZipDeflate(`${name}.obj`, { level: 4 }); z.add(obj); for (let i = 0; i < out.length; i++) { obj.push(out[i], i === out.length - 1); out[i] = null; if (i % 8 === 7) await new Promise((r) => setTimeout(r)); }
  const mtl = new ZipDeflate(`${name}.mtl`); z.add(mtl); mtl.push(enc.encode(`newmtl colour\nKa 0 0 0\nKd 1 1 1\nKs 0 0 0\nd 1\nillum 1\nmap_Kd ${name}.png\n`), true);
  const pic = new ZipPassThrough(`${name}.png`); z.add(pic); pic.push(new Uint8Array(await png.arrayBuffer()), true); z.end();
  return new Blob(zip, { type: 'application/zip' });
}
