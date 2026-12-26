import { far, lab } from './colour.js';
import { sheet } from './fabric.js';
// Works out what a person wears from the photos: colours, kind of top, kind of trousers or skirt, shoes.
// Rows are followed from the hips to the ankles: where bare skin begins, whether there is a gap between the legs, how wide the cloth is.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const inside = (f, x, y, sure = 0.7) => x >= 0 && y >= 0 && x < f.w && y < f.h && f.mask.data[clamp(Math.round(y / f.h * f.mask.h), 0, f.mask.h - 1) * f.mask.w + clamp(Math.round(x / f.w * f.mask.w), 0, f.mask.w - 1)] > sure;
const pixel = (f, x, y) => { const k = (Math.round(clamp(y, 0, f.h - 1)) * f.w + Math.round(clamp(x, 0, f.w - 1))) * 4; return [f.px[k], f.px[k + 1], f.px[k + 2]]; };
/** The colour most of these pixels share, and how many share it. */
function main(list) {
  if (!list.length) return null;
  const bins = new Map(); for (const c of list) { const k = (c[0] >> 4) * 256 + (c[1] >> 4) * 16 + (c[2] >> 4); bins.set(k, (bins.get(k) || 0) + 1); }
  let best = 0, at = 0; for (const k of bins.keys()) { let n = 0; for (let r = -1; r <= 1; r++) for (let g = -1; g <= 1; g++) for (let b = -1; b <= 1; b++) n += bins.get(k + r * 256 + g * 16 + b) || 0; if (n > best) { best = n; at = k; } }
  let c = [(at >> 8) * 16 + 8, ((at >> 4) & 15) * 16 + 8, (at & 15) * 16 + 8], near = [];
  for (let t = 0; t < 3; t++) { near = list.filter((p) => far(p, c) < 16); if (!near.length) break; c = [0, 1, 2].map((k) => near.reduce((s, p) => s + p[k], 0) / near.length); }
  return { c, share: near.length / list.length };
}

/** photos from readBody, l: shoulder and hip lines, px: pixels in one cm of the front photo; own: sizes of the ready-made body; sex: what the person chose. */
export function readClothes(photos, frame, own, sex, wide) {
  const flat = [photos.front, photos.back].filter(Boolean), f0 = photos.front, spot = (f, i, j, t) => [mix(f.p[i][0], f.p[j][0], t), mix(f.p[i][1], f.p[j][1], t)];
  const patch = (f, x, y, r = 2) => { const a = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (inside(f, x + i, y + j)) a.push(pixel(f, x + i, y + j)); return a; };
  const skin = main([spot(f0, 0, 9, 0.5), spot(f0, 0, 10, 0.5), spot(f0, 2, 9, 0.6), spot(f0, 5, 10, 0.6), spot(f0, 0, 9, 0.7), spot(f0, 0, 10, 0.7)].flatMap(([x, y]) => patch(f0, x, y))).c;
  const looks = (f) => { // the same skin can be darker in the photo from behind: the hands tell
    const hand = main([[15, 19], [16, 20]].flatMap(([a, b]) => patch(f, ...spot(f, a, b, 0.6)))); return hand && far(hand.c, skin) < 22 ? [skin, hand.c] : [skin]; };
  const views = flat.map((f) => {
    const { px, l } = frame(f), skins = looks(f), bare = (c, cloth, lim = 17) => { const s = Math.min(...skins.map((k) => far(c, k))); return s < lim && (!cloth || s < far(c, cloth)); };
    const flip = f.p[11][0] > f.p[12][0] ? 1 : -1; // which side of the picture the person's left is on
    const trunk = []; for (let t = 0.12; t < 0.86; t += 0.02) for (let u = -1; u <= 1; u += 0.08) { const x = mix(l.sx, l.hx, t) + u * own.levels[3].w * 0.36 * px, y = mix(l.s, l.h, t); if (inside(f, x, y)) trunk.push({ t, u: u * flip, c: pixel(f, x, y) }); } // u > 0: the person's left
    // Down both legs, from the hips (0) to the ankles (1).
    const hipY = (f.p[23][1] + f.p[24][1]) / 2, ankY = (f.p[27][1] + f.p[28][1]) / 2, leg = (s, t) => { const h = 23 + s, k = 25 + s, a = 27 + s, y = mix(hipY, ankY, t), q = f.p[k][1] > y ? [h, k] : [k, a]; return [mix(f.p[q[0]][0], f.p[q[1]][0], clamp((y - f.p[q[0]][1]) / (f.p[q[1]][1] - f.p[q[0]][1] || 1), 0, 1)), y]; };
    const upper = main([0.1, 0.13, 0.16, 0.19, 0.22, 0.25].flatMap((t) => [0, 1].flatMap((s) => patch(f, ...leg(s, t), 3)))), rows = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48, [a, y] = leg(0, t), [b] = leg(1, t), L = Math.min(a, b), R = Math.max(a, b), run = (x, s, lim) => { let e = 0, gap = 0; for (let d = 0; d < lim; d++) { if (inside(f, x + s * d, y, 0.5)) { e = d; gap = 0; } else if (++gap > 2) break; } return e; };
      let hole = 0; for (let x = L; x <= R; x++) if (!inside(f, x, y, 0.5)) hole++;
      const skinny = [a, b].filter((x) => { const c = main(patch(f, x, y, 2)); return c && bare(c.c, upper?.c); }).length / 2, out = (R - L + run(L, -1, 40 * px) + run(R, 1, 40 * px)) / px, half = Math.max(1, (R - L) / 2);
      rows.push({ t, y, a, b, L, R, hole: hole > 1.2 * px, skin: skinny, out, one: (run(L, -1, 30 * px) + run(L, 1, half) + run(R, -1, half) + run(R, 1, 30 * px)) / 2 / px });
    }
    let end = 1; for (let i = 6; i < 45; i++) if ([0, 1, 2, 3, 4].every((k) => rows[i + k > 48 ? 48 : i + k].skin >= 0.5)) { end = rows[i].t; break; } // the cloth ends where the first longer stretch of bare skin begins
    let floor = f.h - 1; while (floor > rows[48].y && ![...Array(60)].some((_, k) => inside(f, rows[48].L - 12 * px + (rows[48].R - rows[48].L + 24 * px) * k / 59, floor, 0.6))) floor--; // the lowest point of the feet
    let shut = 1; for (let i = 5; i < 48; i++) if (rows[i].hole && rows[i + 1]?.hole !== false) { shut = rows[i].t; break; }
    return { f, px, l, bare, skins, trunk, flip, leg, rows, end, shut, upper, floor };
  });
  const avg = (fn) => views.reduce((s, v) => s + fn(v), 0) / views.length, front = views[0];

  // ---- Lower part. One tube round both legs, or two legs?
  const end = avg((v) => v.end), wideAt = (t) => avg((v) => { const r = v.rows[Math.round(clamp(t, 0, 1) * 48)]; return r.out; }), oneAt = (t) => avg((v) => v.rows[Math.round(t * 48)].one);
  const last = Math.max(0.12, Math.min(end, 0.92) - 0.06), tube = views.some((v) => v.shut > Math.min(last, 0.68) - 0.04) && wideAt(last) > wideAt(0.06) * 0.74;
  const cloth = (v, from, to) => { const a = []; for (const r of v.rows) if (r.t >= from && r.t <= to) for (let k = 0; k <= 10; k++) for (const x of tube ? [mix(r.L - 4 * v.px, r.R + 4 * v.px, k / 10)] : [r.a + (k - 5) * 0.8 * v.px, r.b + (k - 5) * 0.8 * v.px]) if (inside(v.f, x, r.y)) { const c = pixel(v.f, x, r.y); if (!v.bare(c, v.upper?.c)) a.push(c); } return a; };
  const both = (lists) => { const m = lists.map((a) => main(a)).filter(Boolean); if (!m.length) return null; if (m[1] && far(m[0].c, m[1].c) < 22) return { c: [0, 1, 2].map((k) => (m[0].c[k] + m[1].c[k]) / 2), share: (m[0].share + m[1].share) / 2 }; return m[0]; };
  const lower = both(views.map((v) => cloth(v, 0.1, Math.min(last, 0.8)))) || { c: [60, 60, 70], share: 0 };
  const ratio = { knee: oneAt(0.62) / own.calf, low: oneAt(0.84) / own.calf };

  // ---- Upper part.
  const arms = views.map((v) => { const n = [0, 0], ref = main(v.trunk.map((q) => q.c))?.c; [0, 1].forEach((s) => { for (let i = 1; i <= 20; i++) { const t = i / 20, q = t < 0.5 ? spot(v.f, 15 + s, 13 + s, t * 2) : spot(v.f, 13 + s, 11 + s, t * 2 - 1), c = main(patch(v.f, ...q)); if (c && v.bare(c.c, ref)) n[s] = t; else if (t - n[s] > 0.13) break; } }); return (n[0] + n[1]) / 2; }), arm = arms.reduce((a, b) => a + b, 0) / arms.length;
  const top = arm < 0.16 ? 'long' : arm > 0.84 ? 'tank' : 'tee', sleeve = both(views.map((v) => (top === 'tank' ? [] : [0.12, 0.2, 0.28].flatMap((t) => [0, 1].flatMap((s) => patch(v.f, ...spot(v.f, 11 + s, 13 + s, t), 3))))));
  let body = both(views.map((v) => v.trunk.filter((q) => !v.bare(q.c)).map((q) => q.c))) || both(views.map((v) => v.trunk.map((q) => q.c))) || { c: [90, 110, 140], share: 0 };

  // A cloth over the left shoulder with a blouse of another colour: a saree.
  const share = (v, on, c) => { const a = v.trunk.filter(on); return a.length ? a.filter((q) => far(q.c, c) < 15).length / a.length : 0; }, over = share(front, (q) => q.t < 0.5 && q.u > 0.2, lower.c), free = share(front, (q) => q.t < 0.35 && q.u < -0.35, lower.c);
  const blouse = both(views.map((v) => v.trunk.filter((q) => !v.bare(q.c) && far(q.c, lower.c) > 18 && q.t < 0.6 && q.u < 0).map((q) => q.c)));
  const drape = tube && end > 0.72 && over > 0.3 && ((blouse && free < over * 0.6) || (sleeve && far(sleeve.c, lower.c) > 20));
  let bottom, sure;
  if (drape) { bottom = 'saree'; body = sleeve && far(sleeve.c, lower.c) > 20 ? sleeve : blouse; sure = 0.6 + 0.4 * over; }
  else if (tube && end > 0.72) { bottom = sex === 'woman' ? 'maxi' : 'dhoti'; sure = 0.85; }
  else if (tube && end > 0.2) { bottom = sex === 'woman' ? 'skirt' : 'shorts'; sure = 0.85; }
  else if (end < 0.72) { bottom = 'shorts'; sure = 0.9; }
  else { bottom = ratio.low > 1.14 ? 'wide' : ratio.low < (sex === 'woman' ? 0.84 : 0.945) ? 'slim' : 'trousers'; sure = 0.8; }

  // ---- Woven border at the hem, when it has another colour than the cloth.
  let trim = null; if (tube && /saree|dhoti/.test(bottom)) {
    const found = views.map((v) => { // a band of another colour that runs along most of the hem
      const a = [], r = v.rows[44], from = r.L - 9 * v.px, to = r.R + 9 * v.px; let on = 0, all = 0;
      for (let k = 0; k <= 30; k++) { const x = mix(from, to, k / 30), col = []; let body = 0; for (let y = v.floor - 15 * v.px; y < v.floor - 2 * v.px; y++) if (inside(v.f, x, y)) { body++; const c = pixel(v.f, x, y); if (far(c, lower.c) > 17 && lab(c)[0] > 14) col.push(c); } if (body > 5 * v.px) { all++; if (col.length > 1.2 * v.px) { on++; a.push(...col); } } }
      return all && on / all > 0.65 ? a : []; });
    const edge = main(found.flat()); trim = edge && edge.share > 0.35 ? edge.c : lower.c;
  }

  // ---- Shoes: the feet, and whether the shoe goes up the leg.
  const under = [...views.map((v) => ({ f: v.f, px: v.px, floor: v.floor, from: v.rows[48].L - 9 * v.px, to: v.rows[48].R + 9 * v.px })), ...(photos.side ? [{ f: photos.side, px: frame(photos.side).px }] : [])].map((v) => {
    const { f, px } = v, xs = [27, 28, 29, 30, 31, 32].map((i) => f.p[i][0]), from = v.from ?? Math.min(...xs) - 3 * px, to = v.to ?? Math.max(...xs) + 3 * px, floor = v.floor ?? frame(f).low, a = [];
    for (let y = floor - 5 * px; y < floor - 0.4 * px; y++) for (let x = from; x < to; x++) if (inside(f, x, y, 0.85)) a.push(pixel(f, x, y)); const own = a.filter((c) => far(c, lower.c) > 14 && !(trim && far(c, trim) < 16)); return own.length > a.length * 0.12 && own.length > 8 ? own : tube ? [] : a; });
  const feet = main(under.flat()) || { c: [42, 29, 23], share: 0 };
  const foot = front.bare(feet.c, end > 0.9 && far(feet.c, lower.c) < 14 ? null : lower.c), shin = both(views.map((v) => [0.86, 0.9, 0.94].flatMap((t) => [0, 1].flatMap((s) => patch(v.f, ...v.leg(s, t), 2)))));
  const tall = !foot && (!tube || bottom === 'skirt') && shin && far(shin.c, feet.c) < 13 && far(shin.c, lower.c) > 16 && !front.bare(shin.c, lower.c), light = lab(feet.c)[0];
  const footwear = foot ? 'none' : tall ? 'boots' : light > 68 ? 'sneakers' : 'shoes';

  // ---- Where does the top end in each photo? The row at which the colours above and below differ most.
  for (const v of views) v.hemAt = () => v.hemT ??= (() => {
    const a = [], hip = v.rows[0].y, ank = v.rows[48].y; for (let y = mix(v.l.s, v.l.h, 0.6); y < mix(hip, ank, Math.min(0.45, v.end * 0.7)); y += Math.max(1, v.px * 0.6)) { const s = [0, 0, 0]; let n = 0; for (let u = -1; u <= 1; u += 0.05) { const x = v.l.hx + u * own.levels[5].w * 0.36 * v.px; if (!inside(v.f, x, y)) continue; const c = pixel(v.f, x, y); if (v.bare(c, lower.c) && v.bare(c, body.c)) continue; const q = lab(c); s[0] += q[0] * 0.7; s[1] += q[1]; s[2] += q[2]; n++; } if (n > 5) a.push([y, ...s.map((z) => z / n)]); }
    let hem = v.l.h, best = 0; const near = 14, W = Math.max(3, Math.round(near / 0.6));
    for (let i = 4; i < a.length - 4; i++) { const mean = (p, q) => { const m = [0, 0, 0]; for (let j = p; j < q; j++) for (let k = 0; k < 3; k++) m[k] += a[j][k + 1] / (q - p); return m; }, A = mean(Math.max(0, i - W), i), B = mean(i, Math.min(a.length, i + W)), N = mean(i - 2, i), M = mean(i, i + 2), d = Math.hypot(...A.map((z, k) => z - B[k])) + 0.8 * Math.hypot(...N.map((z, k) => z - M[k])); if (d > best) { best = d; hem = a[i][0]; } }
    v.hem = best < 7 ? v.l.h : hem; return best < 7 ? 0 : (hem - v.l.s) / (v.l.h - v.l.s); })();
  const sheets = () => views.map((v) => { v.hemAt();
    return sheet(v.f, { ...v, tube, end: v.end, lower: lower.c, top: body.c, wide, half: Math.abs(v.f.p[11][0] - v.f.p[12][0]) / 2 }); });
  const drop = front.hemAt(), out = { top, bottom, footwear, long: drop > 0.95 && !tube ? drop : null, shirt: hex(body.c), trousers: hex(lower.c), ...(foot ? {} : { shoes: hex(feet.c) }), ...(trim ? { trim: hex(trim) } : {}) };
  return { clothes: out, plain: body.share > 0.82, sheets, arm, leg: 1 - end, sure: clamp(0.35 + 0.65 * (body.share * 0.4 + lower.share * 0.4 + sure * 0.2), 0, 1), patterned: [body.share < 0.5 && !drape ? 'top' : '', lower.share < 0.5 ? 'lower part' : ''].filter(Boolean), raw: { end, shut: front.shut, tube, ratio, over, free, wide: [wideAt(0.06), wideAt(last)], shares: [body.share, lower.share], light } };
}

/** The cloth and colour of a top, when nothing else of the body is in the photo. */
export function topOnly(f, { px, l, sh }) {
  const spots = [[2, 9, 0.6], [5, 10, 0.6], [0, 9, 0.6], [0, 10, 0.6]].flatMap(([i, j, t]) => { const x = mix(f.p[i][0], f.p[j][0], t), y = mix(f.p[i][1], f.p[j][1], t), a = []; for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) a.push(pixel(f, x + u, y + v)); return a; }), skin = main(spots)?.c || [180, 130, 100], list = [];
  const bare = (c, cloth, lim = 17) => { const s = far(c, skin); return s < lim && (!cloth || s < far(c, cloth)); };
  const mx0 = (f.p[9][1] + f.p[10][1]) / 2, down0 = Math.hypot((f.p[9][0] + f.p[10][0]) / 2 - f.p[0][0], mx0 - f.p[0][1]), eyes = (f.p[2][1] + f.p[5][1]) / 2, crown = []; for (let t = 2.5; t < 4; t += 0.1) for (let u = -1; u <= 1; u += 0.1) { const x = f.p[0][0] + u * down0, y = eyes - t * down0; if (x > 0 && y > 0 && x < f.w && y < f.h && inside(f, x, y)) { const c = pixel(f, x, y); if (!bare(c)) crown.push(c); } } const locks = crown.length > 40 ? main(crown)?.c : null; // the colour of the hair, from above the forehead
  for (let y = l.s; y < Math.min(f.h, l.h); y += 2) for (let x = l.sx - sh * 0.45; x < l.sx + sh * 0.45; x += 2) if (inside(f, x, y)) { const c = pixel(f, x, y); if (!bare(c)) list.push(c); }
  let m = main(list); if (!m || list.length < 200) return null;
  let coat = false; { // an open coat: its cloth is on the outside, the middle shows the lining, hair and what is worn below
    const wide = [], half = { '-1': [], 1: [] }; for (let y = l.s + sh * 0.3; y < Math.min(f.h, l.s + sh * 1.1); y += 2) for (let x = sh * 0.26; x < sh * 0.46; x += 2) for (const d of [-1, 1]) if (inside(f, l.sx + d * x, y)) { const c = pixel(f, l.sx + d * x, y); if (!(locks && far(c, locks) < 14)) { wide.push(c); half[d].push(c); } } const w = main(wide), [p, q] = [main(half[-1]), main(half[1])]; if (w && p && q && far(p.c, q.c) < 18 && lab(w.c)[0] > lab(m.c)[0] + 8 && wide.length > 40 && w.share > 0.5 && far(w.c, m.c) > 14 && far(w.c, skin) > 8) { const o = wide.map((c) => [lab(c)[0], c]).sort((a, b) => a[0] - b[0]); m = { ...w, c: o[o.length * 0.92 | 0][1] }; coat = true; } }
  const all = (x, y, col, lim) => { const r = sh * 0.02; return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => far(pixel(f, x + a, y + b), col) < lim); }; // a whole patch of this colour, not a stripe
  let pink = 0, sum = 0; for (let y = l.s + sh * 0.5; y < Math.min(f.h, l.h - sh * 0.15); y += 2) for (let x = l.sx - sh * 0.3; x < l.sx + sh * 0.3; x += 2) if (inside(f, x, y)) { sum++; if (far(pixel(f, x, y), skin) < 14) pink++; } const pinkish = pink / (sum || 1);
  // A pattern all over: in every quarter of the top a good part has another colour.
  const part = [[0, 0], [0, 0], [0, 0], [0, 0]]; for (let y = l.s + sh * 0.25; y < Math.min(f.h, l.h); y += 2) for (let x = l.sx - sh * 0.4; x < l.sx + sh * 0.4; x += 2) if (inside(f, x, y)) { const c = pixel(f, x, y); if (locks && far(c, locks) < 17 && far(locks, m.c) > 24) continue; const q = part[(y > (l.s + Math.min(f.h, l.h)) / 2 + sh * 0.1 ? 2 : 0) + (x > l.sx ? 1 : 0)]; q[1]++; if (far(c, m.c) > 17) q[0]++; }
  const shares = part.map(([a, b]) => (b ? a / b : 0)).sort((a, b) => a - b), over = !coat && shares[1] > 0.16 && shares[0] > 0.12 && shares[3] < 0.62 && shares[3] < shares[0] * 2.6; // much the same everywhere; a coat with a dark lining is not
  // Trousers or skirt: the colour of the thighs, as far as they can be seen. Hands do not count.
  const legs = [], flesh = []; for (const [a, b] of [[23, 25], [24, 26]]) for (let t = 0.18; t < 0.95; t += 0.03) for (let u = -0.11; u <= 0.11; u += 0.02) { const x = mix(f.p[a][0], f.p[b][0], t) + u * sh, y = mix(f.p[a][1], f.p[b][1], t); if (y < f.h - 2 && y > l.h + sh * 0.12 && inside(f, x, y)) { const c = pixel(f, x, y); (far(c, skin) < 11 ? flesh : legs).push(c); } }
  const low = main(legs), lower = low && legs.length > 60 && legs.length > flesh.length * 0.6 && low.share > 0.25 ? hex([0, 1, 2].map((k) => { const v = legs.filter((c) => far(c, low.c) < 26).map((c) => c[k]).sort((a, b) => a - b); return v[v.length >> 1]; })) : null;
  // Sleeves: from which point on is the arm bare?
  const ends = [[11, 13, 15], [12, 14, 16]].map(([a, b, c]) => { if (f.p[b][2] < 0.5 || f.p[b][0] < 0 || f.p[b][0] > f.w || f.p[b][1] > f.h) return null; const at = (t) => { const [i, j, u] = t < 0.5 ? [a, b, t * 2] : [b, c, t * 2 - 1]; return [mix(f.p[i][0], f.p[j][0], u), mix(f.p[i][1], f.p[j][1], u)]; }, r = Math.max(2, Math.round(sh * 0.035)); let run = 0, seen = 0; for (let t = 0.16; t <= 0.96; t += 0.04) { const [x, y] = at(t); if (x < r || y < r || x > f.w - r || y > f.h - r || !inside(f, x, y, 0.4)) break; seen = t; let n = 0, all = 0; for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { const q = pixel(f, x + u, y + v), g = lab(q), h = Math.atan2(g[2], g[1]) * 57.3; all++; if (far(q, skin) < 24 || (g[0] > 18 && Math.hypot(g[1], g[2]) > 12 && h > 15 && h < 80 && Math.abs(Math.atan2(lab(skin)[2], lab(skin)[1]) * 57.3 - h) < 16 && far(q, m.c) > 14)) n++; } if (n / all > 0.8) { if (++run === 3) return { t: t - 0.1 }; } else run = 0; } return seen > 0.6 ? { t: 1 } : null; }).filter(Boolean);
  const sleeve = ends.length ? Math.min(...ends.map((e) => e.t)) : null;
  const fleshy = (c) => { const q = lab(c), hue = Math.atan2(q[2], q[1]) * 57.3; return q[0] > 25 && q[0] < 88 && Math.hypot(q[1], q[2]) > 17 && hue > 38 && hue < 85; };
  // Face and neck: all skin that hangs together with the mouth.
  const mx = (f.p[9][0] + f.p[10][0]) / 2, my = (f.p[9][1] + f.p[10][1]) / 2, nose = f.p[0], down = Math.hypot(mx - nose[0], my - nose[1]), chin = my + down * 0.7, neck = new Uint8Array(f.w * f.h), todo = [], see = (x, y) => { if (x < 0 || y < 0 || x >= f.w || y >= f.h || y > l.s + sh * 0.7 || neck[y * f.w + x]) return; const c = pixel(f, x, y); if (Math.hypot(x - mx, y - my) > down * 1.6 && !bare(c, m.c, 30) && !(fleshy(c) && far(c, m.c) > 13)) return; neck[y * f.w + x] = 1; todo.push(x, y); };
  see(Math.round(mx), Math.round(my)); while (todo.length) { const y = todo.pop(), x = todo.pop(); see(x - 1, y); see(x + 1, y); see(x, y - 1); see(x, y + 1); }
  const dark = lab(m.c), hair = (c) => { const q = lab(c); if (locks && far(locks, m.c) > 24 && far(c, locks) < 17) return true; return (!over || Math.hypot(dark[1], dark[2]) > 30) && q[0] < 58 && Math.hypot(q[1], q[2]) < 24 && far(c, m.c) > 20 && dark[0] > 12; }; // hair that hangs over the top
  const s = sheet(f, { px, l, mirror: (x, y, c) => hair(c) || (lower && y > l.h - sh * 0.4 && all(x, y, low.c, 20)) || (over && pinkish < 0.04 && y > l.s + sh * 0.5 && all(x, y, skin, 16)) || (y < l.s + sh * 0.3 && Math.abs(x - l.sx) < sh * 0.5 && bare(c, m.c, 32) && lab(c)[0] < 76) || y < chin || neck[Math.round(clamp(y, 0, f.h - 1)) * f.w + Math.round(clamp(x, 0, f.w - 1))] || (y < l.s && far(c, m.c) > 24 && Math.abs(x - l.sx) < sh * 0.2), bare, top: m.c, over, quiet: !over && (coat || m.share > 0.5), half: sh / 2, hem: l.h, wide: () => 36 });
  // Cloth must never look like bare skin: a beige coat in warm light gets its lighter, greyer tone back.
  const tone = coat && far(m.c, skin) < 34 ? (() => { const l = m.c[0] * 0.3 + m.c[1] * 0.59 + m.c[2] * 0.11, to = clamp(l * 1.38, 150, 205); return m.c.map((v) => clamp((l + (v - l) * 0.42) * to / l, 0, 235)); })() : m.c;
  return s.top ? { coat, colour: hex(tone), plain: m.share > 0.82 && !over, over, lower, sleeve, canvas: s.canvas } : null;
}
