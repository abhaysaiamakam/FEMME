// How FEMME looks and feels on this device: the size of the words, how much moves, and the small buzz. Kept here only; nothing is sent.
const KEYS = { size: 'femme-size', calm: 'femme-calm', still: 'femme-still' }, heard = new Set(), REDUCE = /prefers-reduced-motion:\s*reduce/;
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const read = (k) => { try { return store()?.getItem(KEYS[k]) ?? ''; } catch { return ''; } };
export const SIZES = [['', 'Standard'], ['large', 'Larger'], ['huge', 'Largest']];
const now = { size: SIZES.some(([k]) => k === read('size')) ? read('size') : '', calm: read('calm') === '1' ? '1' : '', still: read('still') === '1' ? '1' : '' };
const show = () => { const d = globalThis.document?.documentElement; if (!d) return; for (const k of ['size', 'calm']) { if (now[k]) d.dataset[k] = now[k]; else delete d.dataset[k]; } };
export const device = () => ({ size: now.size, calm: !!now.calm, still: !!now.still });
export function setDevice(k, value) {
  now[k] = k === 'size' ? value : value ? '1' : '';
  try { if (now[k]) store()?.setItem(KEYS[k], now[k]); else store()?.removeItem(KEYS[k]); } catch { /* it still changes for this visit */ }
  show();
  for (const tell of heard) tell();
}
export function onDevice(tell) { heard.add(tell); return () => heard.delete(tell); }

/** Every screen already asks the device whether things may move. Her own choice answers too, so no screen has to ask twice. */
export function startDevice(w = globalThis.window) {
  show();
  if (!w?.matchMedia || w.matchMedia.hers) return;
  const real = w.matchMedia.bind(w);
  w.matchMedia = (q) => {
    const m = real(q);
    if (!REDUCE.test(q)) return m;
    const ears = new Map(), add = (tell) => { if (!tell || ears.has(tell)) return; const hear = () => (tell.handleEvent ? tell.handleEvent({ matches: !!now.calm || m.matches, media: q }) : tell({ matches: !!now.calm || m.matches, media: q })); ears.set(tell, hear); heard.add(hear); m.addEventListener?.('change', hear); }, drop = (tell) => { const hear = ears.get(tell); ears.delete(tell); heard.delete(hear); m.removeEventListener?.('change', hear); };
    return { media: q, get matches() { return !!now.calm || m.matches; }, addEventListener: (_, tell) => add(tell), removeEventListener: (_, tell) => drop(tell), addListener: add, removeListener: drop };
  };
  w.matchMedia.hers = true;
  const buzz = w.navigator?.vibrate?.bind(w.navigator);
  if (buzz) w.navigator.vibrate = (p) => (now.still ? false : buzz(p));
}
startDevice();
