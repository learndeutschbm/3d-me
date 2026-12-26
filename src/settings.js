// Choices that stay on this phone.
const BASE = { theme: 'light', sound: true, auto: true, quality: 'best', unit: '25.4', keep: true };
let now = { ...BASE };
try { now = { ...BASE, ...JSON.parse(localStorage.getItem('settings') || '{}') }; } catch { /* no storage: the usual choices */ }
export const setting = (k) => now[k];
export function choose(k, v) { now = { ...now, [k]: v }; try { localStorage.setItem('settings', JSON.stringify(now)); } catch { /* kept until the app closes */ } if (k === 'theme') paint(); }
const night = matchMedia('(prefers-color-scheme: dark)');
function paint() {
  const dark = now.theme === 'dark' || (now.theme === 'auto' && night.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]').content = dark ? '#14211e' : '#e4e9e2';
}
night.addEventListener('change', paint); paint();
