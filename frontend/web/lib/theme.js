/** Light or dark, chosen by her and kept on this device. Light until she says otherwise, at every hour. The welcome screens are always dark, whatever she chose. */
const KEY = 'femme-theme', IN = 'femme-inside', heard = new Set();
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export const readTheme = () => { try { return store()?.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
const inside = () => { try { return store()?.getItem(IN) === '1'; } catch { return false; } };
let now = readTheme(), welcome = !!globalThis.document && !inside();
const show = () => { if (globalThis.document) document.documentElement.dataset.theme = theme(); };
export const theme = () => (welcome ? 'dark' : now);
show();
/** Said by the page: she is on the welcome screens, or inside. Remembered, so the first picture next time already has the right colours. */
export function onWelcome(yes) {
  try { if (yes) store()?.removeItem(IN); else store()?.setItem(IN, '1'); } catch { /* only the first moment could differ */ }
  if (welcome === yes) return;
  welcome = yes; show();
  for (const tell of heard) tell();
}
export function setTheme(next) {
  now = next === 'dark' ? 'dark' : 'light';
  try { store()?.setItem(KEY, now); } catch { /* it still changes for this visit */ }
  show();
  for (const tell of heard) tell();
}
export const flipTheme = () => setTheme(now === 'dark' ? 'light' : 'dark');
export function onTheme(tell) { heard.add(tell); return () => heard.delete(tell); }
