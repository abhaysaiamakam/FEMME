/** Light or dark, chosen by her and kept on this device. Light until she says otherwise. */
const KEY = 'femme-theme', heard = new Set();
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export const readTheme = () => { try { return store()?.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
let now = readTheme();
const show = () => { if (globalThis.document) document.documentElement.dataset.theme = now; };
show();
export const theme = () => now;
export function setTheme(next) {
  now = next === 'dark' ? 'dark' : 'light';
  try { store()?.setItem(KEY, now); } catch { /* it still changes for this visit */ }
  show();
  for (const tell of heard) tell();
}
export const flipTheme = () => setTheme(now === 'dark' ? 'light' : 'dark');
export function onTheme(tell) { heard.add(tell); return () => heard.delete(tell); }
