'use client';
import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { isFemme } from '../lib/api';
import { baked, keepSite, site, siteFrom } from '../lib/server.js';

/** FEMME did not answer. On a phone she can also say where it is now, which is only kept once FEMME has answered there. */
export default function Lost({ onAgain, onWelcome }) {
  const phone = Capacitor.isNativePlatform(), none = phone && !site(), [open, setOpen] = useState(none), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const join = async (e) => {
    e.preventDefault();
    const at = siteFrom(text);
    if (!at) return setErr('That is not a web address. It looks like name.workers.dev');
    setBusy(true); setErr('');
    if (await isFemme(at)) { keepSite(at); return onAgain(); }
    setBusy(false); return setErr('FEMME did not answer there. Check the letters, and that the computer is on.');
  };
  return (
    <div className="fm"><main className="wait" role="alert">
      <h1>{none ? 'Where is your FEMME?' : 'FEMME can’t be reached'}</h1><p>{none ? 'Type the address it shows on the computer.' : phone ? 'Check your internet, and that FEMME is running on the computer.' : 'Check your internet, then try again.'}</p>
      {open ? <form className="lostf" onSubmit={join}><label>Address<input className="field" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck="false" autoComplete="off" value={text} aria-invalid={!!err} aria-describedby="lost-e" onChange={(e) => { setText(e.target.value); setErr(''); }} /></label><p id="lost-e" role="alert">{err}</p><button className="go" disabled={busy}>{busy ? 'Looking…' : 'Connect'}</button></form> : <button className="go" onClick={onAgain}>Try again</button>}
      {phone && !open ? <button className="txt" onClick={() => setOpen(true)}>Use another address</button> : null}
      {phone && open && !none ? <button className="txt" onClick={() => { if (site() !== baked() && baked()) { keepSite(''); onAgain(); } else setOpen(false); }}>{site() !== baked() && baked() ? 'Use the usual address' : 'Back'}</button> : null}
      {phone ? null : <button className="txt" onClick={onWelcome}>Go to the welcome screens</button>}
    </main></div>
  );
}
