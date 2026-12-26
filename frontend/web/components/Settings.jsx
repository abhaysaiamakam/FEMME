'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/you.css';
import '../app/trust.css';
import '../app/settings.css';
import { api } from '../lib/api';
import { SIZES, device, onDevice, setDevice } from '../lib/device.js';
import { otherClock } from '../lib/notices.js';
import { setTheme, theme } from '../lib/theme.js';
import { UNITS, setUnits } from '../lib/units.js';
import { HelpNow, Icon } from './parts.jsx';
import { Flip } from './Reminders.jsx';
import { RIGHT, Space, native, useSpace } from './space.jsx';
import { aloudWanted, canSpeak, keepAloud, onVoices } from '../lib/voice.js';
import VoiceMaker from './VoiceMaker.jsx';
import { lookForUpdate, showUpdate } from './Update.jsx';

const PREFS = '/health/profile/me/preferences', here = () => Intl.DateTimeFormat().resolvedOptions().timeZone, town = (zone) => (zone ?? '').split('/').at(-1).replace(/_/g, ' '), SUN = 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400', MOON = 'M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z';

/** How FEMME looks, feels and counts. What concerns this device changes at once and stays here; her units go with her account. */
export default function Settings({ night, covered, stamp, onOpen, onLog, onChanged, onClose, onSignedOut }) {
  const [prefs, setPrefs] = useState(null), [failed, setFailed] = useState(''), [mine, setMine] = useState(device), [aloud, setAloud] = useState(aloudWanted), [voice, setVoice] = useState(canSpeak), turnNo = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    setFailed('');
    try { const got = await api('GET', PREFS); if (sp.live.current && me === turnNo.current) { setPrefs(got); setUnits(got); } } catch (error) { if (!sp.lost(error) && me === turnNo.current && !quietly) setFailed(error.status ? error.message : 'FEMME can’t be reached right now.'); }
  };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, wait, sheet } = sp;
  useEffect(() => onDevice(() => setMine(device())), []);
  // some browsers find their voices a moment later
  useEffect(() => onVoices(() => setVoice(canSpeak())), []);

  const put = async (body) => { const now = await api('GET', PREFS), got = await api('PATCH', PREFS, { expectedVersion: now.version, ...body }); if (!sp.live.current) return; setPrefs((p) => ({ ...p, ...got })); setUnits(got); };
  const unit = (key, code, name) => { const old = prefs[key]; if (old === code) return undefined; return run(key, async () => { await put({ [key]: code }); tell(`New entries start in ${name}`, sp.undone(() => put({ [key]: old }))); }); };
  const clock = () => run('zone', async () => { await put({ timeZone: here() }); tell(`FEMME now uses the time in ${town(here())}`); });
  const speak = () => { const next = !aloud; setAloud(next); keepAloud(next); };

  const update = () => run('update', async () => { const { mine: app, reached, next } = await lookForUpdate(); if (!sp.live.current) return; if (next) showUpdate(next); else tell(reached ? `You have the newest FEMME, ${app.name}` : 'FEMME can’t be reached right now'); });
  const chev = <Icon d={RIGHT} size={20} width={2} />, go = (name, about, to) => <li><button onClick={() => onOpen(to)}><span><b>{name}</b><span className="s">{about}</span></span>{chev}</button></li>, dark = theme() === 'dark', touch = typeof window !== 'undefined' && !!navigator.vibrate && window.matchMedia('(pointer:coarse)').matches;
  const face = (is, name, d) => <button className={`stf ${is}`} role="radio" aria-checked={dark === (is === 'dark')} onClick={() => setTheme(is)}><i aria-hidden="true"><Icon d={d} size={26} width={1.6} /><u /><u /><s /></i><b>{name}</b></button>;
  const page = () => <>
    <div className="yum"><section aria-label="Light or dark"><h2 className="fph">Make it easy on your eyes</h2><div className="stt" role="radiogroup" aria-label="Light or dark">{face('light', 'Light', SUN)}{face('dark', 'Dark', MOON)}</div></section>
      <section className="sta" aria-label="Size of the words"><div role="radiogroup" aria-label="Size of the words">{SIZES.map(([k, n], i) => <button key={k} role="radio" aria-checked={mine.size === k} aria-label={n} onClick={() => setDevice('size', k)}><span style={{ fontSize: [24, 32, 42][i] }} aria-hidden="true">Aa</span><b>{n}</b></button>)}</div></section></div>
    <div className="wkr"><section aria-label="Movement and sound"><h2>Movement and sound</h2><div className="stw"><Flip name="Less movement" sub="Flowers and pages stay still" on={mine.calm} onFlip={() => setDevice('calm', !mine.calm)} />
      {touch ? <Flip name="A small buzz when I tap" sub="For moods, kicks and timers" on={!mine.still} onFlip={() => setDevice('still', !mine.still)} /> : null}
      {voice ? <Flip name="FEMME AI speaks back" sub="When you speak to it, it answers aloud" on={aloud} onFlip={speak} /> : null}</div><p className="foot">These stay on this device.</p></section>
      {voice ? <section aria-label="FEMME’s voice"><h2>FEMME’s voice</h2><VoiceMaker /></section> : null}
      <section aria-label="Units"><h2>Units</h2>{prefs ? <><p className="cdo">For new entries. What you saved stays as you wrote it.</p>{UNITS.map(([key, name, list]) => <div className="stu" key={key}><span id={key}>{name}</span><div className="seg" role="group" aria-labelledby={key}>{list.map(([code, word]) => <button key={code} aria-pressed={(prefs[key] ?? list[0][0]) === code} disabled={wait} onClick={() => unit(key, code, word)}>{word}</button>)}</div></div>)}</> : failed ? <p className="cdo" role="alert">{failed} <button className="txt" onClick={() => load()}>Try again</button></p> : <p className="cdo" role="status">Opening…</p>}</section>
      {prefs ? <section aria-label="Time and language"><h2>Time and language</h2><dl className="pfl"><div><dt>Your time</dt><dd>{prefs.timeZone ? town(prefs.timeZone) : 'Not set'}</dd></div><div><dt>Language</dt><dd>English</dd></div></dl>{!prefs.timeZone || otherClock(prefs.timeZone, Date.now()) ? <><p className="foot">{prefs.timeZone ? `This device is in ${town(here())}. Reminders and quiet hours follow the time above.` : 'Reminders and quiet hours need to know your time.'}</p><button className="ln trg" disabled={wait} onClick={clock}>Use the time in {town(here())}</button></> : null}</section> : null}
      <section aria-label="More choices"><h2>More choices</h2><ul className="yul">{go('Reminders', 'When and how often', 'reminders')}{go('Make FEMME yours', 'Your buttons, and the order of Today', 'personal')}{go('Privacy and security', 'Permissions, devices and your data', 'privacy')}{go('Help and learn', 'Short articles, and answers about FEMME', 'learn')}</ul></section>
      <section aria-label="About FEMME"><h2>About FEMME</h2><p className="cdo">This is a demonstration. Its health texts have not been checked by a doctor yet. FEMME does not diagnose, and it is not for emergencies.</p>{native() ? <button className="ln trg" disabled={wait} onClick={update}>Check for an update</button> : null}</section></div></>;
  return <Space sp={sp} root="yu1 dr1 pf1 ps1 tr1 st1" name="Settings" night={night} ready="open" titles={{}} inside={() => (sheet === 'help' ? <HelpNow resources={sp.help} /> : null)}>{page()}</Space>;
}
