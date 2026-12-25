'use client';
import { useState } from 'react';

import { api } from '../lib/api';
import { digits, proven, provedUntil, spareLooksRight } from '../lib/security.js';

/** A copy that sends no email (docker-compose.yml): anything that ends in a link by email is not offered there, or she could never come back. */
export const NO_EMAIL = process.env.NEXT_PUBLIC_NO_EMAIL === 'on';
/** Hands her a file on the website. */
export function handOver(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); }

/** Asks that it is really her: the password, or a second step when she has one. What she types is held only until it is used. */
export function useProof(mfa) {
  const [pw, setPw] = useState(''), [code, setCode] = useState(''), [spare, setSpare] = useState(false), step = mfa && !proven();
  const clear = () => { setPw(''); setCode(''); setSpare(false); };
  const full = (both) => (!mfa || both ? !!pw : true) && (!step || (spare ? spareLooksRight(code) : code.length === 6));
  /** Runs the work with what proves it is her. A code that was used is not sent twice. */
  const run = async (work) => {
    if (step) { try { provedUntil((await api('POST', '/auth/mfa/step-up', spare ? { recoveryCode: code.trim() } : { code })).validUntil); } finally { setCode(''); } }
    try { return await work(mfa ? {} : { password: pw }); } catch (error) { if (error.code === 'MFA_STEP_UP_REQUIRED') provedUntil(null); throw error; }
  };
  const fields = (both) => <>{!mfa || both ? <label className="cdf">Your password<input className="inp" type="password" autoComplete="current-password" maxLength={128} value={pw} onChange={(e) => setPw(e.target.value)} /></label> : null}
    {step ? <><label className="cdf">{spare ? 'One of your spare codes' : 'The 6 digits from your authenticator app'}<input className="inp trc" inputMode={spare ? 'text' : 'numeric'} autoComplete="one-time-code" autoCapitalize="none" maxLength={spare ? 16 : 11} value={code} onChange={(e) => setCode(spare ? e.target.value : digits(e.target.value))} /></label><button type="button" className="txt" onClick={() => { setSpare(!spare); setCode(''); }}>{spare ? 'Use my app instead' : 'I don’t have my phone'}</button></> : null}</>;
  return { pw, setPw, clear, full, run, fields };
}
