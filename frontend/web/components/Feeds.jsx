'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/care.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { MILK, SIDES, UNITS, ago, aloud, amountOf, begin, bodyOf, clear, doneOf, feeding, formOf, hers, lastOf, lastSide, localDay, localTime, long, nameOf, sideTime, startOf, sumOf, swap, weekOf, wrongWith } from '../lib/feeds.js';
import { running } from '../lib/kicks.js';
import { hour } from '../lib/visits.js';
import { HelpNow, Icon } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const HOME = '/health/feeding', LEFT = 'M15 5l-7 7 7 7', WORRY = 'If a breast is hard, red, hot or painful, you have a fever, your baby will not feed or seems unwell, or you are worried about anything, contact your midwife, doctor or maternity unit now. Do not wait until the next appointment, and do not rely on this app.';

/** Her feeding log. She taps a side and it keeps the time; bottles are written down in the unit she used. It never says that a feed was enough. */
export default function Feeds({ today, birthId, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const key = birthId ?? 'mine', [got, setGot] = useState(null), [failed, setFailed] = useState(''), [end, setEnd] = useState(today), [day, setDay] = useState(today), [on, setOn] = useState(() => feeding(key)), [now, setNow] = useState(() => Date.now()), [form, setForm] = useState(formOf({ kind: 'BREAST', day: today })), turnNo = useRef(0), late = useRef('');
  const load = async (quietly, to = end) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setGot(null); }
    try {
      const week = (last) => api('GET', `${HOME}?from=${shift(last, -6)}&to=${last}`).then((r) => r.data), [recent, seen] = await Promise.all([week(today), to === today ? null : week(to)]);
      if (sp.live.current && me === turnNo.current) setGot({ recent, seen: seen ?? recent, end: to });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) { sp.tell('This could not be refreshed. What you see may be a little old.'); if (got) setEnd(got.end); } else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'edit' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), on ? 1000 : 20_000); return () => clearInterval(t); }, [!!on]);
  const turn = (n) => { const to = shift(end, n * 7), last = to > today ? today : to; setEnd(last); setDay(last); load(true, last); };

  // ---- the one that is on
  const press = (side) => { const t = Date.now(); if (navigator.vibrate) { try { navigator.vibrate(18); } catch { /* not allowed here */ } } sp.setToast(null); setNow(t); if (!on) return setOn(begin(key, side, t)); if (on.parts.at(-1).side !== side) setOn(swap(key, t)); };
  const finish = () => { const t = Date.now(); late.current = long(on, t) ? 'This one ran for a long time. Check the minutes.' : ''; setForm({ ...formOf({ kind: 'BREAST', day: today }), ...doneOf(on, t) }); open('done'); };
  const forget = () => { clear(); setOn(null); shut(); tell('The timer was cleared. Nothing was saved.'); };

  // ---- writing it down
  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const add = (kind, side = '') => { const t = Date.now(), unit = (got?.recent ?? []).find((f) => f.amountUnit)?.amountUnit ?? 'ML'; late.current = ''; setForm({ ...formOf({ kind, day }), side, unit, time: day === today ? localTime(t) : '' }); open('add'); };
  const edit = (f) => { late.current = ''; setForm(formOf(f)); open('edit', f); };
  const drop1 = (id) => api('DELETE', `${HOME}/${id}`);
  const save = () => {
    const bad = wrongWith(form, localDay(Date.now()) > today ? localDay(Date.now()) : today); if (bad) return setErr(bad);
    const body = bodyOf(form), was = sheet === 'edit' ? one : null;
    if (was && JSON.stringify(bodyOf(formOf(was))) === JSON.stringify(body)) return shut();
    return run('save', async () => {
      // an entry is replaced, not altered: the new one is kept first, so nothing can be lost in between
      const saved = await sp.once(HOME, body); if (was) await drop1(was.id); if (!sp.live.current) return;
      if (sheet === 'done') { clear(); setOn(null); }
      changed(); const said = saved.day <= end && saved.day >= shift(end, -6) ? saved.day : null; if (said) setDay(said); await load(true);
      if (saved.guidance && !was?.concern) return sp.urgent(saved.guidance);
      shut(true); tell(was ? 'Changed' : 'Feed saved', undone(async () => { if (was) await api('POST', HOME, bodyOf(formOf(was)), crypto.randomUUID()); await drop1(saved.id); await load(true); }));
    }, true);
  };
  const drop = () => run('drop', async () => { const was = one; await drop1(was.id); if (!sp.live.current) return; shut(true); changed(); await load(true); tell('Deleted', undone(async () => { await api('POST', HOME, bodyOf(formOf(was)), crypto.randomUUID()); await load(true); })); }, true);

  // ---- the page
  const recent = got?.recent ?? [], last = lastOf(recent, now), side = lastSide(recent, now), live = on?.parts.at(-1).side, week = got ? weekOf(got.seen, got.end) : [], here = week.find((d) => d.day === day) ?? week[0], wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const half = (s) => { const is = live === s, ms = on ? sideTime(on, s, now) : 0; return <button className={`fds ${s === 'LEFT' ? 'lt' : 'rt'}${is ? ' on' : ''}`} aria-pressed={is} aria-label={is ? `${SIDES[s]}, feeding now` : on ? `Switch to the ${SIDES[s].toLowerCase()} side` : `Start on the ${SIDES[s].toLowerCase()} side`} onClick={() => press(s)}><span className="fdn">{SIDES[s]}</span>{on ? <b>{running(ms)}</b> : <b className="w">Start</b>}<span className="fdt">{on ? (is ? 'Feeding now' : 'Tap to switch') : side === s ? 'Used last' : ''}</span></button>; };
  const name = (d) => (d === today ? 'Today' : d === shift(today, -1) ? 'Yesterday' : say.long(d));
  const page = () => <>
    <div className="fdm">
      <button className="kka" onClick={() => open('worry')}><span><b>Sore, hot breast, or baby won’t feed?</b>See who to call now.</span><Icon d={RIGHT} width={2} /></button>
      <p className="fdl" role="status">{on ? <>Feeding for <b>{running(now - on.parts[0].from)}</b></> : last ? <>Last feed <b>{ago(now - startOf(last))}</b>. {nameOf(last)}{amountOf(last) ? `, ${amountOf(last)}` : ''}.</> : 'Tap the side you start on.'}</p>
      <div className="fdp">{half('LEFT')}{half('RIGHT')}</div>
      {on ? <div className="two"><button className="go" onClick={finish}>Finish this feed</button></div> : <div className="fdb"><button onClick={() => add('EXPRESSED_MILK')}>Expressed milk</button><button onClick={() => add('FORMULA')}>Formula</button><button onClick={() => add('BREAST')}>Add an earlier one</button></div>}
    </div>
    <div className="wkr"><section aria-label="Seven days"><div className="fdh"><h2>{end === today ? 'The last 7 days' : `Week to ${say.date(end)}`}</h2><span><button className="icon" aria-label="One week back" onClick={() => turn(-1)}><Icon d={LEFT} width={2} /></button><button className="icon" aria-label="One week ahead" disabled={end === today} onClick={() => turn(1)}><Icon d={RIGHT} width={2} /></button></span></div>
      <div className="fdx" aria-hidden="true">{['12 am', '6 am', '12 pm', '6 pm'].map((t) => <span key={t}>{t}</span>)}</div>
      <ul className="fdw">{week.map((d) => <li key={d.day}><button aria-pressed={here?.day === d.day} aria-label={`${say.long(d.day)}: ${sumOf(d.feeds)}`} onClick={() => setDay(d.day)}><span className="fdd">{d.day === today ? 'Today' : `${say.long(d.day).slice(0, 3)} ${Number(d.day.slice(8))}`}</span><span className="fdr">{d.marks.map((m) => <i key={m.id} className={`${m.shape}${m.concern ? ' c' : ''}`} style={{ left: `${m.x}%` }} />)}</span><b>{d.feeds.length || '–'}</b></button></li>)}</ul>
      <p className="fdk" aria-hidden="true"><span><i className="l" />Left</span><span><i className="r" />Right</span><span><i className="b" />Both</span><span><i className="m" />Bottle</span></p></section>
      {here ? <section aria-label={name(here.day)}><h2>{name(here.day)}</h2><p className="cdo">{sumOf(here.feeds)}</p>{here.feeds.length ? <ul className="cdl">{here.feeds.map((f) => <li key={f.id}><button className="fdo" aria-label={`Change: ${aloud(f)}`} onClick={() => edit(f)}><span><b>{nameOf(f)}</b><span className="s">{[amountOf(f), f.concern ? 'You were worried' : '', f.note].filter(Boolean).join('. ')}</span></span><span className="fdc">{hour(f.startTime)}</span></button></li>)}</ul> : null}<button className="txt" onClick={() => add('BREAST')}>Add a feed to this day</button></section> : null}
      <p className="foot">Your own record. FEMME never says that a feed or a day was enough, too much or too little. Ask your midwife or doctor if you are unsure.</p></div></>;

  // ---- the sheets
  const milk = form.kind !== 'BREAST', own = milk ? hers(recent, form.unit) : [];
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'worry') return <><p className="kkg">{WORRY}</p><a className="kkl" href="tel:112">Call 112</a><p className="foot">112 is the emergency number in India. Use it if you can’t reach your care team, or if your baby or you seem very unwell.</p></>;
    if (['add', 'edit', 'done'].includes(sheet)) return <>{late.current ? <p className="cdo" role="status">{late.current}</p> : null}
      {sheet === 'done' ? null : <div className="chips" role="group" aria-label="What was it?">{[['BREAST', 'Breast'], ...Object.entries(MILK)].map(([k, n]) => <button key={k} className="chip" aria-pressed={form.kind === k} onClick={() => set({ kind: k })}>{n}</button>)}</div>}
      {milk ? <><div className="vs2"><label className="cdf">How much?<input className="inp" type="number" inputMode="decimal" min="0.1" max="2000" step="any" value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></label><div className="cdf" role="group" aria-label="Unit">Unit<div className="seg">{Object.entries(UNITS).map(([k, n]) => <button key={k} aria-pressed={form.unit === k} onClick={() => set({ unit: k })}>{n}</button>)}</div></div></div>{own.length ? <div className="chips" role="group" aria-label="Your last amounts">{own.map((n) => <button key={n} className="chip" aria-pressed={Number(form.amount) === n} onClick={() => set({ amount: String(n) })}>{n} {UNITS[form.unit]}</button>)}</div> : null}</>
        : <><p className="lab">Which side?</p><div className="chips" role="group" aria-label="Which side?">{Object.entries(SIDES).map(([k, n]) => <button key={k} className="chip" aria-pressed={form.side === k} onClick={() => set({ side: form.side === k ? '' : k })}>{n}</button>)}</div><label className="cdf">Minutes <span>Only if you know</span><input className="inp" type="number" inputMode="numeric" min="1" max="240" value={form.minutes} onChange={(e) => set({ minutes: e.target.value })} /></label></>}
      <div className="vs2"><label className="cdf">Day<input className="inp" type="date" max={today} value={form.day} onChange={(e) => set({ day: e.target.value })} /></label><label className="cdf">Started<input className="inp" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} /></label></div>
      <button className="sws" role="switch" aria-checked={form.concern} onClick={() => set({ concern: !form.concern })}><span><b>I’m worried about it</b><span className="s">Pain, a fever, or the baby won’t feed. FEMME shows who to call.</span></span><span className="sk" aria-hidden="true" /></button>
      <label className="cdf">A note <span>Only if you like</span><input className="inp" autoComplete="off" maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} /></label>
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>{sheet === 'done' ? <button className="ln" onClick={() => shut()}>Go on feeding</button> : null}</div>
      {sheet === 'edit' ? <div className="cde"><button className="txt" onClick={() => { setErr(''); setSheet('drop'); }}>Delete this feed</button></div> : sheet === 'done' ? <div className="cde"><button className="txt" disabled={wait} onClick={forget}>Throw it away</button></div> : null}</>;
    if (sheet === 'drop') return <><p className="cdo">{aloud(one)}</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('edit')}>Keep it</button></div></>;
    return null;
  };
  return <Space sp={sp} root="fd1" name="Feeding log" night={night} ready={failed ? 'failed' : got ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your feeding log" titles={{ worry: 'Call now', add: 'Add a feed', edit: 'Change this feed', done: 'Save this feed', drop: 'Delete this feed?' }} inside={inside}>{got ? page() : null}</Space>;
}
