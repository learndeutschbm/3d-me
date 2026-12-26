import { parseTemplate, reconstruct } from './recon.js';
import { makeChild } from './child.js';
import { restyle, ownLong } from './style.js';
import { openEyes, straightEyes } from './eyes.js';
let tpl;
function dress({ res, name, eyes }) { const r = eyes ? openEyes(tpl, res, eyes) : res; return name === 'own' ? { ...r, pos: r.pos.slice() } : restyle(tpl, r, name); }
onmessage = async ({ data }) => {
  try {
    if (!tpl) {
      const r = await fetch('/models/head.bin');
      if (!r.ok) throw new Error('head.bin ' + r.status);
      tpl = parseTemplate(await r.arrayBuffer());
    }
    const res = data.child ? makeChild(tpl, ...data.child) : data.style ? dress(data.style) : ownLong(tpl, straightEyes(tpl, reconstruct(tpl, data, (step, stage, part) => postMessage({ step, stage, part }))));
    postMessage({ done: res }, [res.texture.data.buffer, res.relief.buffer, res.skinArea.buffer, res.eyes.buffer, res.pos.buffer]);
  } catch (e) { postMessage({ error: String(e.stack || e) }); }
};
