'use client';
import { useSyncExternalStore } from 'react';
import { ApiError, api, isDemonstration } from '../lib/api';
import { ICON } from '../lib/icons.js';
import { flipTheme, onTheme, theme } from '../lib/theme.js';

export const quiet = (promise) => promise.catch((error) => { if (error instanceof ApiError && error.status === 401) throw error; return null; });

export const Icon = ({ d, size = 24, width = 1.8 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}><path d={d} /></svg>;
export const LIFEBUOY = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8.4a3.6 3.6 0 1 0 0 7.200 3.6 3.6 0 0 0 0-7.200M5.600 5.600l3.800 3.800M14.600 14.600l3.800 3.800M18.400 5.600l-3.800 3.800M9.400 14.600l-3.800 3.800';
const SUN = 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400', MOON = 'M20 14.200A8.200 8.200 0 0 1 9.800 4a8.200 8.200 0 1 0 10.200 10.200z';
/** Light or dark, in the right corner of every screen. The picture is what a tap brings. */
export const ThemeButton = () => { const dark = useSyncExternalStore(onTheme, theme, () => 'light') === 'dark'; return <button type="button" className="icon thswitch" aria-label={dark ? 'Use the light theme' : 'Use the dark theme'} onClick={flipTheme}><Icon d={dark ? SUN : MOON} size={23} width={1.9} /></button>; };
const TABS = [['Today', ICON.today], ['Calendar', ICON.visit], ['Log', ICON.plus], ['Insights', ICON.chart], ['FEMME AI', ICON.chat]];

export const Face = ({ mood }) => (
  <span className="disc" style={{ background: mood.bg }}>
    <svg width="60" height="60" viewBox="0 0 100 100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }}>
      <g className="head">{mood.art.map((p, i) => <path key={i} d={p.d} fill={p.f} stroke={p.s} strokeWidth={p.w} opacity={p.o} />)}</g>
    </svg>
  </span>
);

export const Nav = ({ hidden, onTab, at = 0, rail }) => (
  <nav className={rail ? 'nav rail' : 'nav'} aria-label="Main" {...hidden}>
    <div className="brand">FEMME</div>
    {TABS.map(([label, icon], i) => (
      <button key={label} className={`tab${i === 2 ? ' plus' : ''}`} aria-current={i === at ? 'page' : undefined} onClick={() => onTab(i, label)}><span className="pill"><Icon d={icon} width={1.9} /></span>{label}</button>
    ))}
    {isDemonstration() ? <div className="demo" role="note">Demonstration. Not clinically reviewed.</div> : null}
  </nav>
);

export const helpResources = () => quiet(api('GET', '/health/safety/help?language=en')).then((help) => (help?.resources ?? []).filter((r) => /\d{3}/.test(r.contact)), () => []);

/** The approved words for the most urgent safety rule a saved record matched, or null when none did. */
export async function guidance(saved) {
  const found = saved?.safety?.matches ?? [];
  if (!found.length) return null;
  const order = ['EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN'], worst = [...found].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))[0];
  return (await quiet(api('GET', `/content/${worst.guidanceContentKey}?language=en`)).catch(() => null)) ?? { body: '' };
}

export const HelpNow = ({ resources }) => (
  <>
    <p style={{ marginTop: 10, fontSize: 18 }}>FEMME cannot judge an emergency. If something feels wrong, or you are in danger, call now.</p>
    <a href="tel:112" style={{ display: 'grid', placeItems: 'center', height: 60, borderRadius: 30, marginTop: 18, background: 'var(--wine)', color: 'var(--onwine)', fontWeight: 600, fontSize: 20, textDecoration: 'none' }}>Call 112</a>
    <p style={{ marginTop: 12, color: 'var(--soft)', fontSize: 16 }}>112 is the emergency number in India.</p>
    {resources.map((r) => <p key={r.key} style={{ marginTop: 12 }}><b>{r.service}</b>: {r.contact}{r.hours ? `, ${r.hours}` : ''}</p>)}
  </>
);
