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
import { WEEKDAYS, choicesFor, clock, everyOf } from '../lib/followups.js';
import { amountsWith, controlFor, kindOf, quietWords } from '../lib/notices.js';
import { arcOf, dotsOf, nextUp, rowsOf, setBody, spot } from '../lib/reminders.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { NO_EMAIL } from './Proof.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const ASK = '/check-in-schedules', MEDS = '/health/medication-reminders', TIMES = [['Morning', '09:00'], ['Afternoon', '14:00'], ['Evening', '19:00']], PAUSE = [['ON', 'On'], ['DAY', 'Off until tomorrow'], ['WEEK', 'Off for a week'], ['OFF', 'Off']];
const SUN = 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400', MOON = 'M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z';
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const Flip = ({ name, sub, on, wait, onFlip }) => <button type="button" className="sws" role="switch" aria-checked={on} disabled={wait} onClick={onFlip}><span><b>{name}</b>{sub ? <span className="s">{sub}</span> : null}</span><span className="sk" aria-hidden="true" /></button>;

/** All her reminders on one day: a ring with noon at the top, then each one with its switch. `onOpen` opens another screen on top. */
export default function Reminders({ today, stage, night, covered, stamp, onOpen, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [form, setForm] = useState(null), [now, setNow] = useState(() => new Date()), turnNo = useRef(0);
  const read = async () => {
    const [plans, wishes, list, medPrefs, days, settings, prefs, conditions] = await Promise.all([api('GET', ASK), api('GET', `${ASK}/preferences`), api('GET', '/health/medications'), api('GET', `${MEDS}/preferences`), api('GET', '/health/logging-reminders'), api('GET', '/notifications/settings'), api('GET', '/health/profile/me/preferences'), quiet(api('GET', '/health/conditions'))]);
    const meds = await Promise.all(list.filter((m) => m.status === 'ACTIVE').map(async (m) => { const [schedules, set] = await Promise.all([api('GET', `/health/medications/${m.id}/schedules`), api('GET', `/health/medications/${m.id}/reminders`)]); return { ...m, schedules, set }; }));
    return { plans: plans.schedules, wishes, meds, medPrefs, days, settings, channels: prefs.notifications, conditions: conditions ?? [] };
  };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try { const got = await read(); if (sp.live.current && me === turnNo.current) { setNow(new Date()); setData(got); } } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, changed, shut, setErr, wait, busy, err, sheet } = sp;
  const again = async () => { const got = await read(); if (sp.live.current) { setNow(new Date()); setData(got); } }, set = (more) => { setErr(''); setForm((f) => ({ ...f, ...more })); };
  // a medicine changed on its own screen is read again when she comes back
  const was = useRef(covered);
  useEffect(() => { if (was.current && !covered) load(true); was.current = covered; }, [covered]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const S = data?.settings, rows = data ? rowsOf({ schedules: data.plans, meds: data.meds, days: data.days, conditions: data.conditions, quiet: S.quietHours, prefs: data.medPrefs }, today, now) : [];
  const whole = data ? kindOf('REMINDERS', S, data.channels, now.getTime()) : null, running = whole?.is === 'ON', up = nextUp(rows, hhmm(now)), choices = data ? choicesFor({ stage, conditions: data.conditions }) : [];

  // ---- all at once
  const channel = (name, enabled) => api('PUT', '/health/profile/me/preferences/notifications', { settings: [{ category: 'REMINDERS', channel: name, enabled }] });
  const control = async (is) => { if (is !== 'OFF' && !whole.inApp) await channel('IN_APP', true); await api('PUT', '/notifications/categories/REMINDERS', controlFor(is, Date.now())); await again(); };
  const pause = (is) => { if (is === whole.is) return undefined; const old = whole.is; return run('pause', async () => { await control(is); changed(); tell(is === 'ON' ? 'Your reminders are on' : is === 'OFF' ? 'Your reminders are off' : is === 'DAY' ? 'Quiet until tomorrow morning' : 'Quiet for a week', ['ON', 'DAY', 'WEEK', 'OFF'].includes(old) ? sp.undone(() => control(old)) : null); }); };

  // ---- one at a time
  const plan = async (r, on) => { const s = (await api('GET', ASK)).schedules.find((x) => x.id === r.id); if (s) await api('PATCH', `${ASK}/${r.id}`, { expectedVersion: s.version, enabled: on }); await again(); };
  const dose = async (r, more) => { const set1 = await api('GET', `/health/medications/${r.id}/reminders`); await api('PUT', `/health/medications/${r.id}/reminders`, setBody(set1, more)); await again(); };
  const flip = (r) => {
    if (r.kind === 'log') return sp.open('day', r);
    if (r.kind === 'med' && data.medPrefs.pausedAll) return tell('All medicine reminders are paused. Start them again first.');
    const { enabled, paused } = r.item.set ?? {};
    return run(r.key, async () => { if (r.kind === 'ask') await plan(r, !r.on); else await dose(r, r.on ? { enabled: false } : { enabled: true, paused: false }); changed(); tell(`${r.name}: ${r.on ? 'off' : 'on'}`, sp.undone(() => (r.kind === 'ask' ? plan(r, r.on) : dose(r, { enabled, paused })))); });
  };
  const endDay = () => run('day', async () => { await api('DELETE', `/health/logging-reminders/${sp.one.id}`); await again(); if (!sp.live.current) return; shut(true); changed(); tell('This reminder is off'); }, true);
  const medsAgain = () => run('meds', async () => { await api('PUT', `${MEDS}/preferences`, { ...data.medPrefs, pausedAll: false }); await again(); changed(); tell('Your medicine reminders are on again'); });
  const add = () => { setForm({ key: choices[0].key, days: [], at: '19:00', sure: false }); sp.open('ask'); };
  const change = (r) => { if (r.kind === 'med') return onOpen('medicines'); if (r.kind === 'log') return sp.open('day', r); setForm({ id: r.id, version: r.item.version, name: r.name, days: r.item.daysOfWeek, at: r.item.timeOfDay, on: r.on, sure: false }); return sp.open('ask'); };
  const keep = () => run('ask', async () => {
    const c = choices.find((x) => x.key === form.key), rule = { frequency: form.days.length ? 'WEEKLY' : 'DAILY', daysOfWeek: form.days, timeOfDay: form.at, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    const saved = form.id ? await api('PATCH', `${ASK}/${form.id}`, { expectedVersion: form.version, enabled: true, ...rule }) : await api('POST', ASK, { kind: c.kind, ...(c.trackingKind ? { trackingKind: c.trackingKind } : {}), ...(c.conditionId ? { conditionId: c.conditionId } : {}), ...rule });
    await again(); if (!sp.live.current) return; shut(true); changed(); tell(`${form.name ?? c.name}: ${everyOf(saved)}`);
  }, true);
  const remove = () => { if (!form.sure) return set({ sure: true }); return run('gone', async () => { await api('DELETE', `${ASK}/${form.id}`); await again(); if (!sp.live.current) return; shut(true); changed(); tell('Removed. What you logged stays'); }, true); };

  // ---- quiet hours and the rest
  const settings = (body, words) => run('set', async () => { const next = await api('PUT', '/notifications/settings', { ...body, expectedVersion: S.version ?? 0 }); if (!sp.live.current) return; setData((d) => ({ ...d, settings: next })); shut(true); tell(words); }, true);
  const quietly = (e) => { e.preventDefault(); if (form.enabled && form.start === form.end) return setErr('Choose two different times.'); const q = form.enabled ? { enabled: true, start: form.start, end: form.end } : { enabled: false }; return settings({ quietHours: q }, quietWords({ ...form })); };
  const wish = (more, words) => run('wish', async () => { const { inactivityPrompts, labFollowUpEnabled, labFollowUpDays } = { ...data.wishes, ...more }, next = await api('PUT', `${ASK}/preferences`, { inactivityPrompts, labFollowUpEnabled, labFollowUpDays }); if (!sp.live.current) return; setData((d) => ({ ...d, wishes: next })); tell(words); });
  const mail = () => run('mail', async () => { const next = await channel('EMAIL', !whole.mail); if (!sp.live.current) return; setData((d) => ({ ...d, channels: next.notifications })); tell(whole.mail ? 'No more emails for reminders' : 'Reminders also come by email'); });

  const chev = <Icon d={RIGHT} size={20} width={2} />, wrong = err ? <p className="err" role="alert">{err}</p> : null, dots = dotsOf(rows), [hx, hy] = spot(hhmm(now), 112);
  const head = !rows.length ? ['No reminders yet', ''] : !running ? ['Quiet', whole.is === 'OFF' ? 'Everything is off' : whole.words.replace('Quiet u', 'U')] : up.next ? [clock(up.next.t).replace(' ', '\u00a0'), up.next.name] : up.total ? ['Done', 'for today'] : ['Nothing', 'today'];
  const said = !rows.length ? 'Nothing is set up.' : `${up.total} ${up.total === 1 ? 'reminder' : 'reminders'} today. ${running ? up.next ? `Next: ${up.next.name}, ${clock(up.next.t)}.` : 'None left today.' : 'They are switched off now.'} ${quietWords(S?.quietHours ?? {})}.`;
  const page = () => <>
    <div className="yum"><section aria-label="Your day"><div className={`rmr${running ? '' : ' off'}`} role="img" aria-label={said}><svg viewBox="0 0 300 300" aria-hidden="true"><circle className="a" cx="150" cy="150" r="112" /><path className="q" d={arcOf(S.quietHours)} /><path className="h" d={`M${hx} ${hy}L${spot(hhmm(now), 136).join(' ')}`} />{dots.map((d) => (d.kind === 'med' ? <circle key={d.key} className="m" cx={d.x} cy={d.y} r="10" /> : <circle key={d.key} className="c" cx={d.x} cy={d.y} r="9" />))}<g transform="translate(139 2) scale(.92)"><path className="i" d={SUN} /></g><g transform="translate(139 276) scale(.92)"><path className="i" d={MOON} /></g></svg><p><b>{head[0]}</b>{head[1]}</p></div>
      {rows.length ? <><p className="rmk" aria-hidden="true"><span className="m">Medicine</span><span>Check-in</span><span className="q">Quiet hours</span></p>
        <div className="rmp" role="group" aria-label="All reminders">{PAUSE.map(([k, n]) => <button key={k} className="chip" aria-pressed={whole.is === k} disabled={wait} onClick={() => pause(k)}>{n}</button>)}</div></> : <><h2 className="fph trh">FEMME only reminds you if you ask</h2><p className="cdo">One small question at the time you choose, or a nudge for a medicine. You can stop at any time.</p></>}</section></div>
    <div className="wkr"><section aria-label="Your reminders"><h2>{rows.length ? 'Your reminders' : 'Start with one'}</h2>
      {data.medPrefs.pausedAll && data.meds.length ? <p className="rmn">All medicine reminders are paused. <button className="txt" disabled={wait} onClick={medsAgain}>Start them again</button></p> : null}
      {rows.length ? <ul className="drl rml">{rows.map((r) => <li key={r.key} className={r.on ? undefined : 'no'}><div><button className="drn" onClick={() => change(r)}><span><b>{r.name}</b><span className="s">{r.words}</span>{r.note ? <span className="s rmw">{r.note}</span> : null}</span></button><button className="drs" role="switch" aria-checked={r.on} aria-label={r.name} disabled={wait} onClick={() => flip(r)}><span className="sk" aria-hidden="true" /></button></div></li>)}</ul> : null}
      <button className="ln trg" onClick={add}>Add a check-in</button>{data.meds.length ? <p className="foot">Reminders can come late. For a medicine that must be on time, set an alarm too.</p> : <button className="txt rmb" onClick={() => onOpen('medicines')}>Add a medicine with times</button>}</section>
      <section aria-label="When they may come"><h2>When they may come</h2><ul className="yul"><li><button onClick={() => { setForm({ ...S.quietHours }); sp.open('quiet'); }}><span><b>{quietWords(S.quietHours)}</b><span className="s">{S.quietHours.enabled ? 'What comes then waits until it’s over' : 'They may come day and night'}</span></span>{chev}</button></li><li><button onClick={() => sp.open('most')}><span><b>{S.dailyLimit} a day at most</b><span className="s">Medicines are not counted</span></span>{chev}</button></li><li><button onClick={() => onOpen('follow')}><span><b>What FEMME points out</b><span className="s">How much it tells you by itself</span></span>{chev}</button></li></ul>
        {NO_EMAIL ? null : <Flip name="Also send an email" sub="Its title never says what it is about" on={whole.mail} wait={wait || whole.is === 'OFF'} onFlip={mail} />}</section>
      <section aria-label="Now and then"><h2>Now and then</h2><div className="rmo"><Flip name="After a new report" sub={data.wishes.labFollowUpEnabled ? `${data.wishes.labFollowUpDays === 1 ? 'A day' : `${data.wishes.labFollowUpDays} days`} after you check its values` : 'A nudge a few days after you check its values'} on={data.wishes.labFollowUpEnabled} wait={wait} onFlip={() => wish({ labFollowUpEnabled: !data.wishes.labFollowUpEnabled }, data.wishes.labFollowUpEnabled ? 'Switched off' : 'Switched on')} />
        {data.wishes.labFollowUpEnabled ? <div className="chips rmd" role="group" aria-label="How many days after?">{[1, 3, 7, 14].map((n) => <button key={n} className="chip" aria-pressed={data.wishes.labFollowUpDays === n} disabled={wait} onClick={() => wish({ labFollowUpDays: n }, 'Saved')}>{n === 1 ? '1 day' : `${n} days`}</button>)}</div> : null}
        <Flip name="When I have been away" sub="One message that asks if you still want your check-ins" on={data.wishes.inactivityPrompts} wait={wait} onFlip={() => wish({ inactivityPrompts: !data.wishes.inactivityPrompts }, data.wishes.inactivityPrompts ? 'Switched off' : 'Switched on')} /></div></section></div></>;

  const day = (d) => { const next = form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d].sort(); if (next.length) set({ days: next }); };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'ask' && form) return <>{form.id ? null : <><p className="psh" id="rm-a">What about?</p><div className="chips" role="group" aria-labelledby="rm-a">{choices.map((c) => <button key={c.key} className="chip" aria-pressed={form.key === c.key} onClick={() => set({ key: c.key })}>{c.name}</button>)}</div></>}
      <p className="psh" id="rm-b">How often?</p><div className="chips" role="group" aria-labelledby="rm-b"><button className="chip" aria-pressed={!form.days.length} onClick={() => set({ days: [] })}>Every day</button><button className="chip" aria-pressed={!!form.days.length} onClick={() => form.days.length || set({ days: [new Date(`${today}T12:00:00`).getDay() || 7] })}>Some days</button></div>
      {form.days.length ? <div className="days" role="group" aria-label="Which days?">{WEEKDAYS.map((d, i) => <button key={d} className="chip" aria-label={d} aria-pressed={form.days.includes(i + 1)} onClick={() => day(i + 1)}>{d.slice(0, 3)}</button>)}</div> : null}
      <p className="psh" id="rm-c">What time?</p><div className="chips" role="group" aria-labelledby="rm-c">{TIMES.map(([a, t]) => <button key={t} className="chip" aria-pressed={form.at === t} onClick={() => set({ at: t })}>{a}</button>)}</div><label className="cdf">Or your own time<input className="inp" type="time" value={form.at} onChange={(e) => e.target.value && set({ at: e.target.value })} /></label>
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={keep}>{busy === 'ask' ? 'Saving…' : form.id && !form.on ? 'Save and switch on' : 'Save'}</button></div>{form.id ? <>{form.sure ? <p className="foot" role="status">This also clears its history. What you logged stays.</p> : null}<button className="txt" disabled={wait} onClick={remove}>{form.sure ? 'Yes, remove it' : 'Remove this check-in'}</button></> : null}</>;
    if (sheet === 'quiet' && form) return <form onSubmit={quietly}><Flip name="Keep quiet hours" sub="Nothing comes in this time. It waits until it’s over." on={form.enabled} onFlip={() => set({ enabled: !form.enabled })} />{form.enabled ? <div className="cdd"><label className="cdf">From<input className="inp" type="time" required value={form.start} onChange={(e) => e.target.value && set({ start: e.target.value })} /></label><label className="cdf">Until<input className="inp" type="time" required value={form.end} onChange={(e) => e.target.value && set({ end: e.target.value })} /></label></div> : null}<p className="foot">Sign-in warnings still come.</p>{wrong}<div className="two"><button className="go" disabled={wait}>{wait ? 'Saving…' : 'Save'}</button></div></form>;
    if (sheet === 'most') return <><div className="pfo" role="radiogroup" aria-label="How many a day, at most?">{amountsWith(S.dailyLimit).map(([n, name]) => <button key={n} role="radio" aria-checked={S.dailyLimit === n} disabled={wait} onClick={() => settings({ dailyLimit: n }, `${n} a day at most`)}><span><b>{name}</b></span><i aria-hidden="true" /></button>)}</div><p className="foot">The rest wait for the next day. This counts for all of FEMME, not only for check-ins.</p>{wrong}</>;
    if (sheet === 'day') return <><p className="cdo">You asked FEMME to remind you to log on days that a link in Insights still needs. It ends by itself once nothing more is needed.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={endDay}>{wait ? 'One moment…' : 'Switch it off'}</button><button className="ln" onClick={() => shut()}>Keep it</button></div></>;
    return null;
  };
  return <Space sp={sp} root="yu1 dr1 pf1 ps1 tr1 rm1" name="Reminders" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your reminders" titles={{ ask: form?.id ? form.name : 'A new check-in', quiet: 'Quiet hours', most: 'How many a day, at most?', day: 'Switch this reminder off?' }} inside={inside}>{data ? page() : null}</Space>;
}
