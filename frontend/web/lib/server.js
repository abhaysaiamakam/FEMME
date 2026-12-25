// Where the phone app finds FEMME. The address is packed into the app; if that one does not answer, she can type another, which stays on this phone.
const KEY = 'femme-server', BAKED = (process.env.NEXT_PUBLIC_FEMME_SERVER || '').replace(/\/+$/, '');
const kept = () => { try { return globalThis.localStorage?.getItem(KEY) || ''; } catch { return ''; } };
export const baked = () => BAKED;
/** The website's address, or a developer's own API over the cable when none was packed. Calls go through the website's /api doorway. */
export const site = () => kept() || BAKED;
export const server = () => { const at = site(); return at ? `${at}/api` : 'http://127.0.0.1:4000'; };
export const keepSite = (at) => { try { if (at && at !== BAKED) localStorage.setItem(KEY, at); else localStorage.removeItem(KEY); } catch { /* it lasts until the app is closed */ } };
/** What she typed as a web address, or '' when it is none. Always encrypted: her records travel over it. */
export function siteFrom(text) {
  const t = text.trim().replace(/^http:\/\//i, 'https://');
  try {
    const url = new URL(/^https:\/\//i.test(t) ? t : `https://${t}`);
    return url.protocol === 'https:' && !url.username && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname) && /[a-z]/i.test(url.hostname.split('.').at(-1)) ? url.origin : '';
  } catch { return ''; }
}
