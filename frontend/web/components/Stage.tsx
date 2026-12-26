'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

import '../app/today.css';
import { isFromGoogle } from '../lib/google.js';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { onTheme, onWelcome, theme } from '../lib/theme.js';
import { isDemonstration, api, renewSession, setAccessToken, unreachable } from '../lib/api';

const LiveFlow = dynamic(() => import('./LiveFlow.jsx'), { ssr: false });
const Lost = dynamic(() => import('./Lost.jsx'), { ssr: false });
const Update = dynamic(() => import('./Update.jsx'), { ssr: false });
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
  // the phone's own clock and battery are light on a dark screen, dark on a light one
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let was = '', soon = 0;
    const tell = () => {
      soon = 0;
      // the pregnancy page opens with a dark picture under the clock, whatever the theme
      const page = [...document.querySelectorAll('.fm .scroll')].at(-1); // a screen opened over another comes last
      const deep = (page?.querySelector('.womb')?.getBoundingClientRect().bottom ?? 0) > 40;
      const style = deep || theme() === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
      if (style !== was) { was = style; SystemBars.setStyle({ style }).catch(() => {}); }
      // once a page is scrolled, its words must not run behind the clock
      page?.closest('.fm')?.toggleAttribute('data-scrolled', !deep && page.scrollTop > 6);
    };
    const later = () => { soon ||= requestAnimationFrame(tell); };
    tell();
    const stop = onTheme(later);
    const seen = new MutationObserver(later);
    seen.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('scroll', later, { capture: true, passive: true });
    return () => { stop(); seen.disconnect(); cancelAnimationFrame(soon); document.removeEventListener('scroll', later, { capture: true }); };
  }, [at]);
  // the phone's Back button: one screen back, or close what is open. False means there is nowhere left to go back to
  useEffect(() => {
    const w = window as unknown as { femmeBack?: () => boolean };
    w.femmeBack = () => {
      if (Object.keys(window.history.state ?? {}).some((k) => !k.startsWith('__'))) { window.history.back(); return true; }
      const on = document.querySelector('[role="dialog"]');
      if (on) { (document.activeElement ?? on).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
      const step = document.querySelector<HTMLButtonElement>('#femme-welcome button[aria-label="Back"]:not([disabled])');
      if (step) { step.click(); return true; }
      return false;
    };
    return () => { delete w.femmeBack; };
  }, []);
  const again = () => { setAt('checking'); (checked = signedInBefore()).then(setAt); };
  const toDay = useCallback(() => setAt('today'), []);
  const signedOut = useCallback(() => { setAccessToken(null); setAt('flow'); }, []);
  if (at === 'today') return <><Today onSignedOut={signedOut} />{Capacitor.isNativePlatform() ? <Update /> : null}</>;
  if (at === 'lost') return <Lost onAgain={again} onWelcome={() => setAt('flow')} />;
  return <main style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: 'var(--o-back)' }}>{at === 'flow' || at === 'setup' ? <Welcome onDay={toDay} setup={at === 'setup'} /> : null}</main>;
}

/** The first screens are drawn at phone size and scaled to whatever window they are in. */
function Welcome({ onDay, setup }: { onDay: () => void; setup: boolean }) {
  const [scale, setScale] = useState(1), [lift, setLift] = useState<number | null>(null);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    let wide = 0, tall = 0;
    const fit = () => {
      const w = window.innerWidth, h = window.innerHeight, on = document.activeElement as HTMLElement | null, typing = on?.tagName === 'INPUT';
      if (w !== wide || h > tall) { wide = w; tall = h; }
      // the keyboard is open: the page stays its size, and moves up only as far as the field she is in needs
      const open = typing && h < tall - 120 && w < 900, high = open ? tall : h, by = Math.min(w / 390, high / 844), cover = high / 844;
      const next = cover > by && cover * 390 < w * 1.1 ? cover : by; // a slightly taller phone is filled, not framed
      setScale(next);
      if (!open || !on) return setLift(null);
      const box = document.getElementById('femme-welcome')!.getBoundingClientRect(), bottom = (on.getBoundingClientRect().bottom - box.top) * (844 / box.height) * next;
      setLift(Math.min(0, h - 60 - bottom));
    };
    const moved = () => { if (document.activeElement?.tagName === 'INPUT') fit(); };
    fit();
    window.addEventListener('resize', fit);
    document.addEventListener('focusin', moved);
    const tick = setInterval(() => setDemo(isDemonstration()), 1000);
    return () => { window.removeEventListener('resize', fit); document.removeEventListener('focusin', moved); clearInterval(tick); };
  }, []);
  return (
    <div id="femme-welcome" style={{ position: 'absolute', left: '50%', top: lift === null ? '50%' : lift, width: 390, height: 844, transformOrigin: lift === null ? '50% 50%' : '50% 0', transform: `translate(-50%, ${lift === null ? '-50%' : '0'}) scale(${scale})` }}>
      <LiveFlow onDay={onDay} setup={setup} />
      {demo ? <div role="note" style={{ position: 'absolute', left: 0, right: 0, bottom: 'max(4px, env(safe-area-inset-bottom))', textAlign: 'center', fontSize: 11, fontFamily: "'Anek Latin', system-ui, sans-serif", color: 'var(--o-soft)', pointerEvents: 'none' }}>Demonstration. Not clinically reviewed.</div> : null}
    </div>
  );
}
