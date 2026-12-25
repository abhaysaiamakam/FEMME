// Google sign-in on the website: she goes to Google's own page and comes back to '/' with a signed token after '#',
// which browsers never send to a server. The phone app uses the phone's account picker instead.
const KEEP = 'femme-google', LASTS = 10 * 60e3;
const random = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The address of Google's page. What must match on the way back is kept in this tab only. */
export function toGoogle(clientId, origin, store, now = Date.now()) {
  const state = random(), nonce = random();
  store.setItem(KEEP, JSON.stringify({ state, nonce, at: now }));
  // only the signed token that says who she is: no access to anything in her Google account
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: `${origin}/`, response_type: 'id_token', scope: 'openid email', prompt: 'select_account', state, nonce })}`;
}

export const isFromGoogle = (hash) => { const back = new URLSearchParams(hash.replace(/^#/, '')); return back.has('state') && (back.has('id_token') || back.has('error')); };

/** What came back: { idToken }, { cancelled }, or { failed } when it does not belong to a sign-in this tab began. Works once. */
export function fromGoogle(hash, store, now = Date.now()) {
  const back = new URLSearchParams(hash.replace(/^#/, ''));
  let began = null;
  try { began = JSON.parse(store.getItem(KEEP)); } catch { /* treated as not begun here */ }
  store.removeItem(KEEP);
  if (!began || back.get('state') !== began.state || now - began.at > LASTS) return { failed: true };
  if (back.get('error')) return back.get('error') === 'access_denied' ? { cancelled: true } : { failed: true };
  const idToken = back.get('id_token');
  try {
    const { nonce } = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return nonce === began.nonce ? { idToken } : { failed: true };
  } catch { return { failed: true }; }
}
