'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/thyroid.css';
import '../app/meno.css';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { clock, dayOf } from '../lib/log.js';
import { CLOSE, DAY, FLUSH, KNOW, NIGHT, PAPER, SOON, STRENGTH, closePart, daysWith, flushesOf, lastPeriod, leadOf, monthOne, onDay, openPart, partsOf, seriesOf, startsOf, todays } from '../lib/meno.js';
import { cyclesOf, dayWord, medWords, paperOf } from '../lib/pcos.js';
import { at, ticksOf } from '../lib/thyroid.js';
import { HelpNow, Icon, guidance, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, native, useDoctor, useSpace } from './space.jsx';

const SPACE = '/health/profile/me/modules/menopause', HOME = '/health/modules/menopause', SYM = '/health/symptoms', MED = '/health/medications';
const LOCK = 'M7 11V8a5 5 0 0 1 10 0v3M5.500 11h13v9h-13z', SUN = 'M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400';
const GAPS = 5, up = (t) => t.replace(/^./, (c) => c.toUpperCase());

/** Perimenopause and menopause: one tap for a hot flush, then flushes, nights and periods on the same twelve months. It never says which stage she is in. */
export default function Meno({ today, stage, night, covered, stamp, onBody, onPeriods, onMeds, onMeasure, onEvery, onMind, onConditions, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [sum, setSum] = useState(null), [fresh, setFresh] = useState(''), [look, setLook] = useState('flush'), [pick, setPick] = useState([]);
  const turnNo = useRef(0), asked = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let month;
      try { month = await api('GET', `${HOME}?from=${today.slice(0, 8)}01&to=${today}`); } catch (error) { if (error.status !== 404) throw error; if (sp.live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [entries, history, meds, conditions, weight] = await Promise.all([api('GET', SYM), api('GET', '/health/cycles/history'), quiet(api('GET', MED)), api('GET', '/health/conditions'), quiet(api('GET', '/health/measurements?type=WEIGHT&limit=1'))]);
      if (!sp.live.current || me !== turnNo.current) return;
      setOff(false); setData({ entries, history: history.cycles, meds: meds ?? [], conditions: conditions.filter((c) => c.termCode === 'PERIMENOPAUSE_MENOPAUSE'), weight: weight?.data[0] ?? null, month: Object.fromEntries(month.sections.map((s) => [s.section, s.total])) });
      count();
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, lead, wait, busy, err, one, sheet } = sp;
  // weight by month; when it cannot be worked out it is simply not shown
  const count = async () => { const me = asked.current += 1; try { const got = await quiet(api('GET', `${HOME}/summary`)); if (sp.live.current && me === asked.current) setSum(got?.summary ?? null); } catch (error) { sp.lost(error); } };

  // ---- what is on show
  const entries = data?.entries ?? [], flushes = useMemo(() => flushesOf(data?.entries ?? [], today), [data?.entries, today]), series = useMemo(() => seriesOf(data?.entries ?? [], today), [data?.entries, today]), ticks = useMemo(() => ticksOf(today), [today]);
  const cycles = useMemo(() => cyclesOf(data?.history ?? [], today, stage), [data?.history, today, stage]), starts = startsOf(cycles, ticks[0].first, today), three = shift(today, -90), parts = partsOf(flushes, three), now = todays(flushes, today), last = now.find((e) => e.id === fresh) ?? null;
  const some = series.filter((f) => f.n), F = some.find((f) => f.key === look) ?? some[0] ?? null, tall = Math.max(4, ...(F?.months ?? []).map((m) => m.n)), gaps = cycles.filter((c) => c.length).slice(0, GAPS), long = Math.max(35, ...gaps.map((c) => c.length));
  const ids = (data?.conditions ?? []).map((c) => c.id), linked = (data?.meds ?? []).filter((m) => ids.includes(m.conditionId)), meds = (data?.meds ?? []).filter((m) => m.status === 'ACTIVE' || ids.includes(m.conditionId)), close = new Set(entries.filter((e) => CLOSE.some(([k]) => k === e.termCode)).map((e) => e.id));
  const doctor = useDoctor(sp, { home: HOME, name: 'menopause', today, paperFrom: (raw) => paperOf(openPart(raw, close), data.conditions, linked, { ...PAPER, more: (i) => { const e = entries.find((x) => x.id === i.provenance?.sourceId); return e?.startedAt ? `At ${clock(e.startedAt)}` : ''; } }), own: close.size ? { title: 'Add vaginal and bladder symptoms', about: 'Left out unless you turn this on.', said: 'Vaginal and bladder symptoms are in it.', part: (raw) => closePart(raw, close) } : undefined });

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  const list = (make) => setData((d) => ({ ...d, entries: make(d.entries) }));
  const away = (id) => async () => { await api('DELETE', `${SYM}/${id}`); list((l) => l.filter((x) => x.id !== id)); };
  const heed = async (got) => { const found = await guidance(got); if (found && sp.live.current) sp.urgent(found); };
  /** One tap keeps the time. How strong it was can be said after, or not at all. */
  const flush = () => run('flush', async () => {
    const got = await sp.once(SYM, { name: 'Hot flushes', termCode: FLUSH }, () => ({ startedAt: new Date().toISOString() }));
    if (!sp.live.current) return;
    list((l) => [got, ...l]); setFresh(got.id); changed(); tell(`Hot flush at ${clock(got.startedAt)}`, undone(away(got.id))); await heed(got);
  });
  const strong = (k) => run('strong', async () => { const was = last, got = await api('PATCH', `${SYM}/${was.id}`, { severity: was.severity === k ? null : k, expectedRevision: was.revision }); if (!sp.live.current) return; list((l) => l.map((x) => (x.id === got.id ? { ...x, ...got } : x))); changed(); await heed(got); });
  const today4 = onDay(entries, [...NIGHT, ...DAY, ...CLOSE], today);
  /** A plain entry of today can be taken back with the same tap; one with more in it is opened in Log. */
  const flip = ([code, title, word]) => run(code, async () => {
    const had = today4.get(code);
    if (had.length) {
      if (had.length > 1 || had[0].description || had[0].severity || had[0].bodyLocation) return tell('You logged this with more details. Change it in Log.');
      await away(had[0].id)(); if (!sp.live.current) return;
      changed(); return tell('Taken back', undone(async () => { const got = await api('POST', SYM, { name: title, termCode: code, ...(had[0].startedAt ? { startedAt: had[0].startedAt } : { startedOn: { value: today, precision: 'DAY' } }) }, crypto.randomUUID()); list((l) => [got, ...l]); }));
    }
    const got = await sp.once(SYM, { name: title, termCode: code, startedOn: { value: today, precision: 'DAY' } }); if (!sp.live.current) return;
    list((l) => [got, ...l]); changed(); tell(`${word}: saved for today`, undone(away(got.id))); await heed(got);
  }, !!sheet);
  const link = async (all) => { const done = []; for (const [m, to] of all) { const got = await api('PATCH', `${MED}/${m.id}`, { conditionId: to, expectedRevision: m.revision }); done.push([got, m.conditionId]); setData((d) => ({ ...d, meds: d.meds.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); } return done; };
  const saveMeds = () => { const all = meds.filter((m) => pick.includes(m.id) !== ids.includes(m.conditionId)).map((m) => [m, pick.includes(m.id) ? ids[0] : null]); if (!all.length) return shut(); run('meds', async () => { const done = await link(all); shut(true); changed(); tell('Saved', undone(() => link(done))); }, true); };

  // ---- the page
  const chev = <Icon d={RIGHT} width={2} />, row = (key, title, what, tap, end = chev) => <li key={key}><button disabled={wait} onClick={tap}><span><b>{title}</b>{what ? <span className="s">{what}</span> : null}</span>{end}</button></li>;
  const chips = (all, label) => <div className="chips" role="group" aria-label={label}>{all.map((a) => <button key={a[0]} className="chip" disabled={wait} aria-pressed={today4.get(a[0]).length > 0} onClick={() => flip(a)}>{a[2]}</button>)}</div>;
  const [title, sub] = leadOf(flushes, today), [pTitle, pSub] = lastPeriod(cycles, today);
  const daily = () => (
    <>
      <div className="pcs"><button className="mnf" disabled={wait} onClick={flush}><span className="mni" aria-hidden="true"><Icon d={SUN} size={30} width={2} /></span><span><b>{busy === 'flush' ? 'Saving…' : 'Hot flush now'}</b><span>One tap keeps the time</span></span></button>
        {last ? <div className="mns"><p id="mn-s">How strong was it? You can skip this.</p><div className="chips" role="group" aria-labelledby="mn-s">{STRENGTH.map(([k, n]) => <button key={k} className="chip" disabled={wait} aria-pressed={last.severity === k} onClick={() => strong(k)}>{n}</button>)}</div></div> : null}
        {now.length ? <p className="foot"><b>{now.length} today</b>{now.some((e) => e.startedAt) ? `: ${now.filter((e) => e.startedAt).map((e) => clock(e.startedAt)).reverse().join(', ')}` : ''}</p> : null}
        <button className="txt" onClick={onBody}>Add one from earlier, or show where</button></div>
      <div className="pcs"><h2>Last night and today</h2>{chips([...NIGHT, ...DAY], 'Last night and today')}<p className="foot">Tap what you noticed. Tap again to take it back.</p></div>
    </>
  );
  const picture = () => (
    <div className="pcs"><h2>Your last 12 months</h2><p className="foot">Your periods and how you felt, on the same months.</p>
      {some.length > 1 ? <div className="chips" role="group" aria-label="What to show">{some.map((f) => <button key={f.key} className="chip" aria-pressed={f.key === F.key} onClick={() => setLook(f.key)}>{f.name}</button>)}</div> : null}
      <div className="thx">
        {starts.length ? <><p className="thl"><b>Periods</b><span>the day each one began</span></p><div className="mnp" aria-hidden="true">{starts.map((p) => <i key={p.id} style={{ left: `${at(p.day, today)}%` }} />)}</div></> : null}
        {F ? <p className="thl"><b>{F.name}</b><span>days in each month</span></p> : null}
        <div className="thm" role="group" aria-label="Open a month">{ticks.map((t, i) => { const n = F?.months[i].n ?? 0, p = starts.filter((x) => x.day.slice(0, 7) === t.first.slice(0, 7)).length; return <button key={t.first} aria-label={`${t.name}${n ? `. ${F.name} on ${many(n, 'day')}` : ''}${p ? `. ${many(p, 'period')} began` : ''}`} onClick={() => open('month', t)}>{F ? <span><u style={{ height: `${(100 * n) / tall}%` }}>{n ? <b>{n}</b> : null}</u></span> : null}<small>{t.letter}</small></button>; })}</div>
      </div>
      <p className="foot">Tap a month to see everything in it. An empty month can mean nothing was logged.</p></div>
  );
  const when = () => { const top = Math.max(1, ...parts.rows.map((r) => r.n)); return (
    <div className="pcs"><h2>When hot flushes come</h2>{parts.timed ? <><ul className="mnw">{parts.rows.map((r) => <li key={r.name}><span><b>{r.name}</b><span className="s">{r.sub}</span></span><i><u style={{ width: `${(100 * r.n) / top}%` }} /></i><b>{r.n}</b></li>)}</ul><p className="foot">Since {dayWord(three, today)}.{parts.untimed ? ` ${parts.untimed} more ${parts.untimed === 1 ? 'has' : 'have'} no time, so ${parts.untimed === 1 ? 'it is' : 'they are'} not in these.` : ''}</p></> : <p className="foot">Use the button above when one comes. Its time collects here.</p>}</div>
  ); };
  const w = data?.weight, wDay = w && (w.measuredOn?.value ?? w.measuredAt)?.slice(0, 10), m = data?.month ?? {}, monthly = (n, what) => (n ? `${many(n, what)} this month` : 'Nothing yet this month');
  const side = () => (
    <>
      <div className="pcs"><h2>{pTitle}</h2><p className="foot">{pSub}</p>
        {gaps.length ? <><p className="lab">Days from one period to the next</p><ul className="mng">{gaps.map((c) => <li key={c.id}><span>{up(dayWord(c.start, today))}</span><i><u style={{ width: `${(100 * c.length) / long}%` }} /></i><b>{c.length}</b></li>)}</ul></> : null}
        <button className="txt" onClick={onPeriods}>{cycles.length ? 'Add or change periods' : 'Add my periods'}</button></div>
      <div className="pcs"><button className="own" onClick={() => open('close')}><span className="lk"><Icon d={LOCK} size={22} /></span><span><b>Vaginal and bladder symptoms</b><span className="s">In their own quiet place</span></span>{chev}</button></div>
      <div className="pcs"><h2>Medicines for this</h2>{linked.length ? <ul className="cdl">{linked.map((x) => row(x.id, x.name, `${medWords(x)}${x.status === 'ACTIVE' ? '' : '. Not taken now'}`, onMeds))}</ul> : <p className="foot">{!ids.length ? 'Add perimenopause or menopause to your conditions first. Then you can say which medicines are for it.' : meds.length ? 'None chosen. Only add one if you take it for this.' : 'You have no medicines in FEMME yet.'}</p>}
        <button className="txt" onClick={() => (!ids.length ? onConditions() : meds.length ? (setPick(linked.map((x) => x.id)), open('meds')) : onMeds())}>{!ids.length ? 'Open conditions' : !meds.length ? 'Open medicines' : linked.length ? 'Change which ones' : 'Choose from my medicines'}</button></div>
      <div className="pcs"><h2>Sleep, mood and weight</h2><ul className="cdl">{row('s', 'Sleep, activity and food', monthly((m.sleep ?? 0) + (m.activity ?? 0) + (m.food ?? 0), 'record'), onEvery)}{row('m', 'Mood and energy', monthly(m['check-ins'], 'check-in'), onMind)}{row('w', 'Weight', w ? `Last: ${Number(w.value)} ${w.unit}${wDay ? `, ${dayWord(wDay, today)}` : ''}` : 'Not recorded. Only if you want to.', onMeasure)}</ul></div>
      <div className="pcs"><h2>Good to know</h2><ul className="cdl">{KNOW.map(([t, body]) => row(t, t, '', () => open('know', { title: t, body })))}{row('soon', 'When to tell a doctor', '', () => open('help'))}</ul></div>
      <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put your flushes, nights and periods in one summary you can show{native() ? '' : ' or print'}.</p><button onClick={doctor.start}>Make my summary</button></div></div>
      <p className="foot">FEMME shows what you logged. It does not say which stage you are in. This page has not been checked by a doctor yet.</p>
    </>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const inside = () => {
    if (sheet === 'help') return <><HelpNow resources={sp.help} /><p className="lab" style={{ fontWeight: 600 }}>Tell a doctor soon if you have</p><ul className="thu">{SOON.map((t) => <li key={t}>{t}</li>)}</ul><p className="cdo s">From the NHS page on menopause. Not yet checked by a doctor for FEMME. If you feel very unwell, call now.</p></>;
    if (sheet === 'doc' || sheet === 'paper') return doctor.inside();
    if (sheet === 'month') { const rows = monthOne(one.first, { series, starts, flushes, cycles, summary: sum, today }); return rows.length ? <><ul className="pcf">{rows.map(([n, v], i) => <li key={i}><span>{n}</span><b>{v}</b></li>)}</ul><p className="cdo s">Side by side, as you logged it. It does not say why.</p></> : <p className="cdo">Nothing was logged in {say.month(one.first)}.</p>; }
    if (sheet === 'close') { const from = shift(today, -90); return <><p className="cdo">These can come with this time of life, and can be hard to bring up. You can keep them here.</p><p className="lab" style={{ fontWeight: 600 }}>Today</p>{chips(CLOSE, 'Today')}{wrong}<ul className="pcf">{CLOSE.map(([k, , n]) => { const c = daysWith(entries, k, from, today); return <li key={k}><span>{n}</span><b>{c ? many(c, 'day') : 'Not logged'}</b></li>; })}</ul><p className="cdo s">Since {dayWord(from, today)}. They are left out of the months above and out of your summary, unless you add them there. They are ordinary symptoms: if you ever share your symptoms with someone, these are part of that.</p></>; }
    if (sheet === 'meds') return <><p className="cdo">Choose the ones you take for this. Only you or your doctor can know that.</p><ul className="cdl">{meds.map((x) => { const on = pick.includes(x.id), other = x.conditionId && !ids.includes(x.conditionId); return <li key={x.id}><button aria-pressed={on} disabled={wait} onClick={() => setPick((p) => (on ? p.filter((k) => k !== x.id) : [...p, x.id]))}><span><b>{x.name}</b><span className="s">{other ? 'Linked to another condition now. Choosing it moves it here.' : medWords(x)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>; })}</ul>{wrong}<div className="two"><button className="go" disabled={wait} onClick={saveMeds}>{busy === 'meds' ? 'Saving…' : 'Save'}</button></div></>;
    return <><p className="cdo">{one.body}</p><p className="cdo s">From NHS and NICE pages. General information, not yet checked by a doctor for FEMME.</p></>;
  };
  const titles = { ...doctor.titles, month: sheet === 'month' ? one?.name : '', close: 'Vaginal and bladder symptoms', meds: 'Which are for this?', know: sheet === 'know' ? one?.title : '' };
  return (
    <Space sp={sp} root="ty1 mn1" name="Menopause" night={night} ready={failed ? 'failed' : off ? 'off' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={titles} inside={inside}
      off={<section className="c1" aria-label="Your menopause space"><div className="pcs"><h2>One place for the changes</h2><p className="foot">Hot flushes, nights, moods and changing periods on the same months. It uses what you have already logged, so there is nothing to type again.</p><div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>}>
      {data ? <><section className="c1" aria-label="Hot flushes, today and the last 12 months"><div className="pcs mnl"><h2>{title}</h2><p className="foot">{sub}</p></div>{daily()}{some.length || starts.length ? picture() : null}{when()}</section><section className="c2" aria-label="Periods, medicines and your summary">{side()}</section></> : null}
    </Space>
  );
}
