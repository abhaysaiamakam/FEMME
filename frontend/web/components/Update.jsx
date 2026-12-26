'use client';
import { useEffect, useRef, useState } from 'react';
import { registerPlugin } from '@capacitor/core';

import '../app/update.css';
import { phoneApp } from '../lib/api';
import { server } from '../lib/server.js';
import { onTheme, theme } from '../lib/theme.js';
import { isPutOff, newer, putOff } from '../lib/update.js';

const AppUpdate = registerPlugin('AppUpdate');
const HOUR = 36e5;
let asked = 0;

/** This app's version, and a newer one when the laptop offers it. */
export async function lookForUpdate() { const mine = await AppUpdate.version(), got = await phoneApp(); return { mine, reached: got.status === 200 || got.status === 404, next: got.status === 200 ? newer(mine.code, got.data) : null }; }
/** Settings asks for the offer here. */
export const showUpdate = (next) => window.dispatchEvent(new CustomEvent('femme-update', { detail: next }));

/** The phone app only: offers a newer FEMME when it opens. The phone fetches and checks it; Android asks her before it installs. */
export default function Update() {
  const [next, setNext] = useState(null), [step, setStep] = useState(''), [done, setDone] = useState(0), [night, setNight] = useState(false), first = useRef(null), was = useRef(null);
  useEffect(() => {
    const show = (offer) => { was.current = document.activeElement; setStep(''); setDone(0); setNight(theme() === 'dark'); setNext(offer); };
    const look = async () => {
      if (document.hidden || Date.now() - asked < HOUR) return;
      asked = Date.now();
      try { const { next: offer } = await lookForUpdate(); if (offer && !isPutOff(offer.code, Date.now())) show(offer); } catch { /* she can go on with the app she has */ }
    };
    const told = (ev) => show(ev.detail);
    look();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('femme-update', told);
    const stop = onTheme(() => setNight(theme() === 'dark')), on = AppUpdate.addListener('progress', (p) => setDone(p.percent));
    return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('femme-update', told); stop(); on.then((l) => l.remove()); };
  }, []);
  useEffect(() => { if (next) first.current?.focus({ preventScroll: true }); }, [next]);
  if (!next) return null;
  const busy = step === 'busy';
  const close = () => { if (busy) return; putOff(next.code, Date.now()); setNext(null); was.current?.focus?.({ preventScroll: true }); };
  const install = async () => {
    setDone(0); setStep('busy');
    try { const { allowed } = await AppUpdate.install({ url: `${server()}/phone-app/file`, sha256: next.sha256, code: next.code }); setStep(allowed ? 'ready' : 'allow'); } catch { setStep('failed'); }
  };
  const words = { allow: 'Switch on “Allow from this source” for FEMME, come back, and tap Update again. Android asks this once.', ready: 'Android now asks you to confirm. If you closed that, tap Update again.', failed: 'The update did not arrive whole, so nothing was changed. Try again when you have a good connection.' }[step];
  return (
    <div className={`fm fu sg up1${night ? ' night' : ''}`} onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }}>
      <button className="shade" aria-label="Later" tabIndex={-1} onClick={close} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="up-t">
        <h2 id="up-t" style={{ fontSize: 24 }}>A new FEMME is ready</h2>
        {next.about ? <p style={{ marginTop: 10, fontSize: 18 }}>{next.about}</p> : null}
        <p className="foot">{['Version', next.name, next.size && `· ${next.size}`].filter(Boolean).join(' ')}. You stay signed in, and nothing you saved is lost.</p>
        {busy ? <><div className="upb" role="progressbar" aria-label="Getting the update" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done}%` }} /></div><p className="foot">Getting it. {done}%</p></> : null}
        {words ? <p role={step === 'failed' ? 'alert' : 'status'} style={{ marginTop: 12, fontSize: 17 }}>{words}</p> : null}
        <div className="upa"><button className="go" ref={first} disabled={busy} onClick={install}>{step === 'failed' ? 'Try again' : 'Update'}</button>{busy ? null : <button className="txt" onClick={close}>Later</button>}</div>
      </div>
    </div>
  );
}
