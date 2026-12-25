'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/rhythms.css';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { askPhone, phoneState, sendPhoneDays } from '../lib/phone.js';
import { OFFERED, PLACE, aboutOf, amount, barSaid, barsOf, firstOf, kindsOf, lineFor, soFar, switchesOf, timeOf, titleOf, wroteOf } from '../lib/rhythms.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const LEFT = 'M15 5l-7 7 7 7', HOME = '/health/behaviour';

const rank = (c) => { const i = OFFERED.indexOf(c.signal); return i < 0 ? 9 : i; };

/** My daily rhythms: what her phone counted beside her own usual, and what she writes down herself. Never a score, never a conclusion about her. */
export default function Rhythms({ today, night, covered, stamp, onEveryday, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [phone, setPhone] = useState({ app: false, supported: false, allowed: false }), [pick, setPick] = useState(''), [day, setDay] = useState(''), [want, setWant] = useState(null), turnNo = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [settings, centre, wrote, here] = await Promise.all([api('GET', `${HOME}/signals`), api('GET', '/consent/centre'), quiet(api('GET', '/health/lifestyle/observations?days=30')), phoneState()]);
      let { data: days } = await api('GET', `${HOME}/days`);
      // the phone app adds the days that are over before anything is compared
      if (here.allowed && settings.consented && await sendPhoneDays(today, { settings, kept: days, again: true }).catch(() => 0)) days = (await api('GET', `${HOME}/days`)).data;
      const { changes } = await api('GET', `${HOME}/changes`);
      if (!sp.live.current || me !== turnNo.current) return;
      setPhone(here); setData({ settings, days, changes, wrote: wrote ? wroteOf(wrote.logs) : null, permit: centre.purposes.find((p) => p.key === 'BEHAVIOURAL_SIGNALS') });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { gone: 'keep' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, open, shut, setErr, wait, busy, err, sheet, } = sp;
  // she comes back from the phone's own settings page
  useEffect(() => { const back = () => { if (!document.hidden && phone.app && data?.settings.consented) load(true); }; document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back); }, [phone.app, data]);

  const signals = data?.settings.signals ?? [], shown = switchesOf(signals), on = signals.filter((s) => s.enabled).map((s) => s.key), active = !!data?.settings.consented && on.length > 0, chosen = want ?? (active ? on : shown.map((s) => s.key));
  const changes = (data?.changes ?? []).filter((c) => c.signal !== 'APP_CATEGORY_MINUTES').sort((a, b) => rank(a) - rank(b)), C = changes.find((c) => c.signal === pick) ?? firstOf(changes), bars = C ? barsOf(data.days, C.signal, today) : null, kinds = data && on.includes('APP_CATEGORY_MINUTES') ? kindsOf(data.days, today) : null, at = bars ? bars.list.findIndex((b) => b.day === day) : -1, sel = bars?.list[at], step1 = (by) => setDay(bars.list[at < 0 ? bars.list.length - 1 : at + by].day);

  // ---- her switches
  const save = (enabled) => run('save', async () => {
    try {
      if (enabled.length && !data.settings.consented) await api('POST', '/consent/grant', { policyId: data.permit.actions?.grantPolicyId ?? data.permit.policy.id, accepted: true });
      await api('PUT', `${HOME}/signals`, { platform: 'ANDROID', enabled });
      if (!enabled.length && data.permit?.decision.currentDecisionId && data.settings.consented) await api('POST', `/consent/${data.permit.decision.currentDecisionId}/withdraw`);
    } catch (error) { load(true); throw error; }
    if (!sp.live.current) return;
    if (sheet) shut(true);
    setWant(null); await load(true); sp.changed();
    if (!active || !enabled.length) document.querySelector('.rh1 .scroll')?.scrollTo(0, 0);
    tell(enabled.length ? 'Saved' : 'Switched off. Nothing more is taken from your phone.');
  }, true);
  const wipe = () => run('wipe', async () => { await api('DELETE', `${HOME}/days`); if (!sp.live.current) return; shut(true); await load(true); sp.changed(); tell('Deleted. FEMME keeps no days from your phone now.'); }, true);
  const settings = () => run('phone', async () => { try { await askPhone(); } catch { tell('This phone has no page for it.'); } });
  const flip = (k) => { setErr(''); setWant(chosen.includes(k) ? chosen.filter((c) => c !== k) : [...chosen, k]); };
  const switches = () => <div className="rhs">{shown.map((s) => <button key={s.key} className="sws" role="switch" aria-checked={chosen.includes(s.key)} onClick={() => flip(s.key)}><span><b>{titleOf(s)}</b><span className="s">{aboutOf(s)}</span></span><span className="sk" aria-hidden="true" /></button>)}</div>;

  // ---- the page
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, up = (k) => { setPick(k); setDay(''); setTimeout(() => document.querySelector('.rh1 .rhh')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 0); };
  const ask = () => (
    <section className="rha"><h2 className="fph">See your phone days beside your own usual</h2><p className="cdo">Nights can get later, or days busier, without you noticing. FEMME can show when a week looks different from your last ones.</p>
      <h3>Choose what it may count</h3>{switches()}
      <ul className="pcf rhf"><li><span>Kept</span><b>One number a day</b></li><li><span>Never taken</span><b>App names, messages, what you type, where you are</b></li></ul>
      {!phone.app ? <p className="cdo rhw">The numbers come from the FEMME app on an Android phone. A website can’t read them, but it can show them here.</p> : !phone.supported ? <p className="cdo rhw">This phone is too old to give these numbers.</p> : null}
      {sheet ? null : wrong}<div className="two"><button className="go" disabled={!chosen.length || wait} onClick={() => save(chosen)}>{busy === 'save' ? 'Saving…' : 'Turn on'}</button></div>
      <details className="foot ixd"><summary>Read the full permission</summary><p>{data.permit?.policy?.policyText}</p></details></section>
  );
  const step = phone.app && phone.supported && !phone.allowed ? <div className="rhn"><h3>One more step</h3><p>Android asks you itself. In the list, choose FEMME and switch it on, then come back.</p><button onClick={settings} disabled={wait}>Open phone settings</button></div> : null;
  const chart = () => {
    const usual = C.usual === undefined ? null : (C.usual / bars.top) * 100;
    return (
      <><div className="rhc" role="group" aria-label={`${titleOf(C)}, the last five weeks`}>
        {usual === null ? null : <span className={`rhu${usual > 80 ? ' lo' : ''}`} style={{ bottom: `${usual}%` }} aria-hidden="true"><em>Usual {amount(C.signal, C.usual)}</em></span>}
        <ol onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setDay(bars.list[Math.max(0, Math.min(bars.list.length - 1, Math.floor(((e.clientX - box.left) / box.width) * bars.list.length)))].day); }}>{bars.list.map((b) => <li key={b.day} className={day === b.day ? 'on' : ''}><span className="vh">{barSaid(b, C.signal)}</span><i className={`${b.week ? 'w' : ''}${b.value === null ? ' no' : ''}`} style={{ height: b.value === null ? undefined : `${b.h}%` }} /></li>)}</ol>
      </div>
      <div className="rhd" aria-hidden="true"><span>{say.date(bars.list[0].day)}</span><span>The last 7 days</span></div>
      <div className="rhv"><button className="icon" aria-label="The day before" disabled={at === 0} onClick={() => step1(-1)}><Icon d={LEFT} /></button><p aria-live="polite">{sel ? <><b>{sel.value === null ? 'No number' : amount(C.signal, sel.value)}</b><span>{say.long(sel.day)}</span></> : <span>Tap a day to see its number</span>}</p><button className="icon" aria-label="The day after" disabled={at === bars.list.length - 1} onClick={() => step1(1)}><Icon d={RIGHT} /></button></div></>
    );
  };
  const hero = () => (
    <section className="rhh" aria-label={titleOf(C)}><p className="rhk">{titleOf(C)}</p><h2 className="fph">{PLACE[C.state]}</h2><p className="cdo">{lineFor(C)}</p>
      {bars.counted ? chart() : <p className="cdo rhw">{phone.app ? phone.allowed ? 'Your first days appear once the phone has counted a whole one.' : '' : 'No days have come from your phone yet. Open the FEMME app on your Android phone once, and they appear here.'}</p>}
      {C.state === 'HIGHER' || C.state === 'LOWER' ? <p className="foot">Weeks change for many reasons: a trip, an exam, a good series. FEMME can’t tell why, and it says nothing about your health.</p> : null}</section>
  );
  const wrote = () => (
    <section className="pcs"><h2>What you write down yourself</h2>{data.wrote === null ? <p className="foot">This could not be read just now. <button className="txt" onClick={() => load()}>Try again</button></p> : data.wrote.length ? <><p className="foot">Days with an entry in the last 30, and in the 30 before.</p><ul className="rht">{data.wrote.map((r) => <li key={r.key}><span><b>{r.name}</b>{r.more ? <span className="s">{r.more}</span> : null}</span><span className="rhp" role="img" aria-label={`${many(r.days, 'day')}, before that ${r.before}`}><i style={{ width: `${(r.days / 30) * 100}%` }} /><i className="p" style={{ width: `${(r.before / 30) * 100}%` }} /></span><span className="n"><b>{r.days}</b><small>{r.before}</small></span></li>)}</ul><p className="foot">An empty day is not a missed day. You may just not have written it down.</p></> : <p className="cdo">Sleep, water, food and movement you log are counted here.</p>}<button className="txt" onClick={onEveryday}>Open sleep, water, food and activity</button></section>
  );
  const others = () => (
    <div className="rho">
      {changes.length > 1 && data.days.length ? <section className="pcs"><h2>Your phone this week</h2><ul className="cdl">{changes.map((c) => <li key={c.signal}><button aria-pressed={c === C} onClick={() => up(c.signal)}><span><b>{titleOf(c)}</b><span className="s">{c.state === 'NOT_ENOUGH_DATA' ? soFar(c) : PLACE[c.state]}</span></span>{c.recent === undefined ? null : <span className="rhz">{amount(c.signal, c.recent)}</span>}</button></li>)}</ul></section> : null}
      {kinds && data.days.length ? <section className="pcs"><h2>Where the time went</h2>{kinds.rows.length ? <><p className="foot">An average day of the last week. FEMME never knows which app it was.</p><ul className="rhg">{kinds.rows.map((r) => <li key={r.key}><span>{r.name}<b>{timeOf(r.value)}</b></span><i style={{ width: `${r.w}%` }} /></li>)}</ul></> : <p className="cdo">Nothing counted in the last 7 days.</p>}</section> : null}
      {wrote()}
      <section className="pcs"><h2>What FEMME takes from your phone</h2><p className="cdo">{on.length === 1 ? 'One number' : `${many(on.length, 'thing')}, each as one number`} a day. It is kept apart from your health records.</p><button className="ln rhl" onClick={() => { setWant(null); open('keep'); }}>Change or delete</button></section>
    </div>
  );
  const page = () => (active ? <><div className="rhm">{step}{C ? hero() : <section className="rhh"><h2 className="fph">Time by kind of app</h2><p className="cdo">This is the only one you switched on, so there is nothing to compare with your usual.</p></section>}</div>{others()}</> : <>{ask()}<div className="rho">{wrote()}{data.days.length ? <section className="pcs"><h2>Earlier days are still kept</h2><p className="cdo">You switched this off, and {many(new Set(data.days.map((d) => d.day)).size, 'day')} from before {data.days.length ? 'are' : 'is'} still here.</p><button className="ln rhl" onClick={() => open('gone')}>Delete them</button></section> : null}</div></>);

  // ---- the sheets
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'gone') return <><p className="cdo">Every number FEMME got from your phone is deleted, for all days. This can’t be undone. Sleep, food and the rest you wrote yourself stay.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={wipe}>{busy === 'wipe' ? 'Deleting…' : 'Delete them all'}</button><button className="ln" onClick={() => (active ? sp.setSheet('keep') : shut())}>Keep them</button></div></>;
    return <>{switches()}{wrong}<div className="two"><button className="go" disabled={wait || !want} onClick={() => save(chosen)}>{busy === 'save' ? 'Saving…' : chosen.length ? 'Save' : 'Switch it all off'}</button></div>{data.days.length ? <button className="txt" onClick={() => { setErr(''); sp.setSheet('gone'); }}>Delete the days already kept</button> : null}</>;
  };
  return <Space sp={sp} root="fp1 rh1" name="My daily rhythms" at={3} night={night} opening="Opening your days" ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={{ keep: 'What FEMME may count', gone: 'Delete the days from your phone?' }} inside={inside}>{data ? page() : null}</Space>;
}
