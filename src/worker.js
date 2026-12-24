import { parseTemplate, reconstruct } from './recon.js';
let tpl;
onmessage = async ({ data }) => {
  try {
    if (!tpl) {
      const r = await fetch('/models/head.bin');
      if (!r.ok) throw new Error('head.bin ' + r.status);
      tpl = parseTemplate(await r.arrayBuffer());
    }
    const res = reconstruct(tpl, data, (step) => postMessage({ step }));
    postMessage({ done: res });
  } catch (e) { postMessage({ error: String(e.stack || e) }); }
};
