// Two people: compare their faces, or imagine their child.
import { analyse, TRIANGLES } from './detect.js';
import { openCamera, cameraSupported } from './camera.js';
import { Viewer } from './viewer.js';
import { compare } from './compare.js';

const $ = (id) => document.getElementById(id);
const CLOTH = ['#d9573a', '#2f6f8f', '#e0a52e', '#4f8a5b', '#8a5a9c'];

export function setupPair({ say, screen, ask, readPhoto, thumb, save }) {
  const people = [1, 2].map((n) => ({ kind: 'front', name: `Person ${n}`, short: `Person ${n} of 2`, intro: `Person ${n}: look at the camera.`, view: null }));
  let views, kid, match, busy = false, seed = [0, 0, 0, 0, 0, 0, 0], cloth = CLOTH[0], hair = 'short', later;

  function draw() {
    $('people').replaceChildren(...people.map((p, i) => {
      const card = document.createElement('div'); card.className = 'person';
      const pic = document.createElement('div'); pic.className = 'pic' + (p.view ? '' : ' guide'); pic.style.backgroundImage = `url(${p.big || '/poses/front.webp'})`;
      const h = document.createElement('b'); h.textContent = p.name + (p.view ? ' ✓' : '');
      const cam = document.createElement('button'); cam.textContent = 'Camera'; cam.onclick = () => shoot(i); cam.hidden = !cameraSupported();
      const label = document.createElement('label'), file = document.createElement('input'); label.className = 'btn'; label.textContent = 'Gallery';
      Object.assign(file, { type: 'file', accept: 'image/*' }); file.dataset.person = i; file.onchange = () => { add(i, file.files[0]); }; label.append(file);
      card.append(pic, h, cam, label); return card;
    }));
    $('pair-go').disabled = !people.every((p) => p.view);
  }

  async function accept(p, photo, live) {
    const v = await analyse(photo, false);
    if (v.error) return 'No face found. Try a closer, brighter photo.';
    if (Math.abs(v.yaw) > 13) return 'The head is turned. Look straight at the camera, so both faces can be compared fairly.';
    p.view = { ...v, kind: 'front', live: !!live }; p.big = thumb(photo, v, 360); p.res = null;
    return '';
  }
  async function add(i, file) {
    if (!file || busy) return;
    busy = true; say('Checking the photo…');
    try {
      let photo; try { photo = await readPhoto(file); } catch { say('This file could not be opened as a photo. Try a JPG or PNG.', 6000); return; }
      await new Promise((r) => setTimeout(r, 30));
      const wrong = await accept(people[i], photo); say(wrong, 8000);
    } catch (e) { console.error(e); say('The photo could not be checked. Try again.', 6000); } finally { busy = false; draw(); }
  }
  async function shoot(i) {
    if (busy) return;
    busy = true; let open = true;
    try { await openCamera({ turns: [], next: () => open ? { ...people[i], first: true } : null, take: async (photo) => { const wrong = await accept(people[i], photo, true); if (!wrong) open = false; return wrong; }, skip: () => { open = false; } }); }
    catch (e) { console.error(e); say('The live camera does not work here. Use “Gallery” instead.', 7000); } finally { busy = false; draw(); }
  }

  async function go() {
    if (busy) return;
    busy = true; say(''); $('pair-go').textContent = 'Working…'; $('pair-go').disabled = true;
    try {
      for (const p of people) p.res ??= await ask([{ ...p.view, mesh: TRIANGLES }]);
      match = compare(people[0].res, people[1].res);
      screen('duo');
      views ??= ['duo-a', 'duo-b'].map((id) => new Viewer($(id)));
      for (const v of views) v.tight = true;
      views.forEach((v, i) => { v.show(people[i].res); v.setDifference(match.far); });
      link(); look('photo');
      $('match').textContent = `${match.total}%`;
      $('parts').replaceChildren(...Object.values(match.parts).map((p) => {
        const r = document.createElement('div'), n = document.createElement('span'), m = document.createElement('meter'), v = document.createElement('span');
        r.className = 'part'; n.textContent = p.name; Object.assign(m, { min: 0, max: 100, value: p.score }); m.setAttribute('aria-label', p.name); v.textContent = `${p.score}%`; r.append(n, m, v); return r;
      }));
      $('notes').textContent = match.notes.length ? `Person 2 next to person 1: ${match.notes.join(', ').toLowerCase()}.` : 'The proportions of both faces are nearly the same.';
      tab('compare'); kid = null; seed = seed.map(() => 0);
    } catch (e) { console.error(e); screen('pair'); say('The faces could not be compared. Try other photos.', 7000); }
    finally { busy = false; $('pair-go').textContent = 'Compare and create'; draw(); }
  }

  // Turning one head turns the other.
  let linked = false;
  function link() {
    if (linked) return; linked = true;
    views.forEach((v, i) => v.controls.addEventListener('change', () => {
      const o = views[1 - i]; if (v.following || o.following) return;
      o.following = true; o.camera.position.copy(v.camera.position); o.controls.target.copy(v.controls.target); o.controls.update(); o.following = false;
    }));
  }
  const look = (l) => { views.forEach((v) => v.setLook(l)); document.querySelectorAll('[data-duo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.duo === l)); $('legend').hidden = l !== 'heat'; };

  function tab(t) {
    document.querySelectorAll('[data-pair]').forEach((b) => b.setAttribute('aria-selected', b.dataset.pair === t));
    $('page-compare').hidden = t !== 'compare'; $('page-child').hidden = t !== 'child';
    if (t === 'child' && !kid) child(true);
  }

  let running = false, again = false;
  async function child(first) {
    if (running) { again = true; return; }
    running = true; $('kid-wait').hidden = !first;
    try {
      do {
        again = false;
        const [a, b] = people.map((p) => ({ bare: p.res.bare, look: p.res.look }));
        const res = await ask({ child: [a, b, { mix: +$('lean').value, age: (+$('age').value - 3) / 7, hair, traits: seed, cloth }] });
        const fresh = !kid; kid ??= new Viewer($('kid')); const at = !fresh && kid.res && kid.camera.position.clone();
        kid.show(res); if (at) kid.camera.position.copy(at); else kid.camera.position.x = 14;
      } while (again);
    } catch (e) { console.error(e); say('The figure could not be made. Try again.', 6000); } finally { running = false; $('kid-wait').hidden = true; }
  }
  const soon = () => { clearTimeout(later); later = setTimeout(child, 160); };

  document.querySelectorAll('[data-pair]').forEach((b) => { b.onclick = () => tab(b.dataset.pair); });
  document.querySelectorAll('[data-duo]').forEach((b) => { b.onclick = () => look(b.dataset.duo); });
  document.querySelectorAll('[data-hair]').forEach((b) => { b.onclick = () => { hair = b.dataset.hair; document.querySelectorAll('[data-hair]').forEach((o) => o.setAttribute('aria-pressed', o === b)); child(); }; });
  $('age').oninput = () => { $('age-is').textContent = `${$('age').value} years`; soon(); };
  $('lean').oninput = soon;
  $('another').onclick = () => { seed = seed.map(() => (Math.random() - 0.5) * 1.1); cloth = CLOTH[(CLOTH.indexOf(cloth) + 1) % CLOTH.length]; child(); };
  $('pair-go').onclick = go;
  $('kid-png').onclick = (e) => save(e.target, () => kid.portrait(), 'child-portrait.png');
  $('kid-glb').onclick = (e) => save(e.target, () => kid.glb(), 'child-3d.glb');
  $('kid-stl').onclick = (e) => { const mm = parseFloat($('kid-size').value) * +$('kid-unit').value; if (!(mm >= 20 && mm <= 1000)) { say('Choose a height from 0.8 to 39 inches (2 to 100 cm).', 6000); return; } save(e.target, () => kid.stl(mm, false), `child-${Math.round(mm)}mm.stl`); };
  draw();
  return { people, get kid() { return kid; }, get views() { return views; }, get match() { return match; } };
}
