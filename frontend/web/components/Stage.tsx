'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

import '../app/today.css';
import { isFromGoogle } from '../lib/google.js';
import { onWelcome } from '../lib/theme.js';
import { isDemonstration, api, renewSession, setAccessToken, unreachable } from '../lib/api';

const LiveFlow = dynamic(() => import('./LiveFlow.jsx'), { ssr: false });
const Today = dynamic(() => import('./Today.jsx'), { ssr: false });

/** Someone who signed in before goes straight to her day, or back to the start of setting up when she had not finished it. */
async function signedInBefore(): Promise<At> {
  if (new URLSearchParams(window.location.search).get('screen')) return 'flow'; // an email link was opened
  if (isFromGoogle(window.location.hash)) return 'flow'; // she is on her way back from Google
  if (!(await renewSession())) return unreachable() ? 'lost' : 'flow';
  try {
    const { status } = await api('GET', '/onboarding/me');
    return status === 'COMPLETED' || status === 'SKIPPED' ? 'today' : 'setup';
  } catch (error) { if ((error as { status?: number }).status !== 401) return 'lost'; }
  setAccessToken(null);
  return 'flow';
}
type At = 'checking' | 'flow' | 'setup' | 'today' | 'lost';
let checked: Promise<At> | null = null;

export default function Stage() {
  const [at, setAt] = useState<At>('checking');
  useEffect(() => { (checked ??= signedInBefore()).then(setAt); }, []);
  useLayoutEffect(() => { if (at !== 'checking') onWelcome(at === 'flow' || at === 'setup'); }, [at]);
  const again = () => { setAt('checking'); (checked = signedInBefore()).then(setAt); };
  const toDay = useCallback(() => setAt('today'), []);
  const signedOut = useCallback(() => { setAccessToken(null); setAt('flow'); }, []);
  if (at === 'today') return <Today onSignedOut={signedOut} />;
  if (at === 'lost') return <div className="fm"><main className="wait" role="alert"><h1>FEMME can’t be reached</h1><p>Check your internet, then try again.</p><button className="go" onClick={again}>Try again</button><button className="txt" onClick={() => setAt('flow')}>Go to the welcome screens</button></main></div>;
  return <main style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: 'var(--o-back)' }}>{at === 'flow' || at === 'setup' ? <Welcome onDay={toDay} setup={at === 'setup'} /> : null}</main>;
}

/** The first screens are drawn at phone size and scaled to whatever window they are in. */
function Welcome({ onDay, setup }: { onDay: () => void; setup: boolean }) {
  const [scale, setScale] = useState(1);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 390, window.innerHeight / 844));
    fit();
    window.addEventListener('resize', fit);
    const tick = setInterval(() => setDemo(isDemonstration()), 1000);
    return () => { window.removeEventListener('resize', fit); clearInterval(tick); };
  }, []);
  return (
    <div style={{ position: 'absolute', left: '50%', top: '50%', width: 390, height: 844, transform: `translate(-50%, -50%) scale(${scale})` }}>
      <LiveFlow onDay={onDay} setup={setup} />
      {demo ? <div role="note" style={{ position: 'absolute', left: 0, right: 0, bottom: 4, textAlign: 'center', fontSize: 11, fontFamily: "'Anek Latin', system-ui, sans-serif", color: 'var(--o-soft)', pointerEvents: 'none' }}>Demonstration. Not clinically reviewed.</div> : null}
    </div>
  );
}
