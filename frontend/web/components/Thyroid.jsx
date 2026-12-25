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
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { doneWords, doseBody, linesOf } from '../lib/meds.js';
import { dayWord, dosesOf, medWords, paperOf } from '../lib/pcos.js';
import { FEEL, KNOW, PAPER, SOON, TESTS, TODAY, at, barsOf, dateWords, energyToday, feltOf, leadOf, monthOne, pointsOf, printedWords, ticksOf, todayOf, topOf } from '../lib/thyroid.js';
import { HelpNow, Icon, guidance, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, native, useDoctor, useSpace, wholeMeds } from './space.jsx';

const SPACE = '/health/profile/me/modules/thyroid', HOME = '/health/modules/thyroid', MED = '/health/medications', LAB = '/health/laboratory-results', CHECK = '/health/check-ins', SYM = '/health/symptoms';
const clock = (d) => { const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

/** Her thyroid: each result beside the range its own report printed, lined up with her tablets and how she felt. It judges no result and says nothing about a dose. */
export default function Thyroid({ today, stage, night, covered, stamp, onMeds, onDocs, onMeasure, onEvery, onMind, onConditions, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [sum, setSum] = useState(null), [test, setTest] = useState(''), [feel, setFeel] = useState('tired'), [spot, setSpot] = useState(null), [pick, setPick] = useState([]), [guess, setGuess] = useState(0);
  const turnNo = useRef(0), asked = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let month;
      try { month = await api('GET', `${HOME}?from=${today.slice(0, 8)}01&to=${today}`); } catch (error) { if (error.status !== 404) throw error; if (sp.live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [entries, meds, labs, conditions, checks, weight] = await Promise.all([api('GET', SYM), wholeMeds(), quiet(api('GET', LAB)), api('GET', '/health/conditions'), quiet(api('GET', `${CHECK}?limit=50`)), quiet(api('GET', '/health/measurements?type=WEIGHT&limit=1'))]);
      const have = TESTS.filter(([code]) => labs?.some((r) => r.testCode === code && !r.duplicateOfId && r.verification !== 'REJECTED')), lines = await Promise.all(have.map(([code]) => quiet(api('GET', `${LAB}/series/${code}`))));
      if (!sp.live.current || me !== turnNo.current) return;
      setOff(false); setData({ entries, meds, conditions: conditions.filter((c) => c.termCode === 'THYROID_CONDITION'), checks: checks?.data ?? [], weight: weight?.data[0] ?? null, series: Object.fromEntries(have.map(([code], i) => [code, pointsOf(lines[i])])), unread: labs === null || lines.includes(null), month: Object.fromEntries(month.sections.map((s) => [s.section, s.total])) });
      count();
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, lead, wait, busy, err, one, sheet } = sp;
  // doses and weight by month; when it cannot be worked out it is simply not shown
  const count = async () => { const me = asked.current += 1; try { const got = await quiet(api('GET', `${HOME}/summary`)); if (sp.live.current && me === asked.current) setSum(got?.summary ?? null); } catch (error) { sp.lost(error); } };

  // ---- what is on show
  const ids = (data?.conditions ?? []).map((c) => c.id), meds = data?.meds ?? [], linked = meds.filter((m) => ids.includes(m.conditionId)), now = meds.filter((m) => m.status === 'ACTIVE' || ids.includes(m.conditionId));
  const due = linesOf(linked, today, new Date()).filter((l) => !l.extra), felt = useMemo(() => feltOf(data?.entries ?? [], today), [data?.entries, today]), ticks = useMemo(() => ticksOf(today), [today]), bars = barsOf(linked, today);
  const series = data?.series ?? {}, tests = TESTS.filter(([code]) => series[code]?.all.length), code = tests.some(([k]) => k === test) ? test : tests[0]?.[0] ?? '', S = series[code], shown = (S?.drawn ?? []).filter((p) => p.day >= ticks[0].first && p.day <= today), top = topOf(shown), sel = shown.find((p) => p.id === spot) ?? shown.at(-1) ?? null, name = tests.find(([k]) => k === code)?.[1] ?? '';
  const F = felt.find((f) => f.key === feel && f.n) ?? felt.find((f) => f.n) ?? felt[0], tall = Math.max(4, ...F.months.map((m) => m.n)), energy = energyToday(data?.checks ?? [], today), level = guess || energy?.rating || 0, did = todayOf(data?.entries ?? [], today);
  const doctor = useDoctor(sp, { home: HOME, name: 'thyroid', today, paperFrom: (raw) => paperOf(raw, data.conditions, linked, PAPER) });

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  const again = async () => { const got = await wholeMeds(); if (sp.live.current && got) setData((d) => ({ ...d, meds: got })); count(); };
  const take = (l) => run(l.key, async () => {
    const path = `${MED}/${l.med.id}/doses`, d = l.dose;
    if (l.st) { await api('DELETE', `${path}/${d.id}`); await again(); changed(); return tell('Unmarked', undone(async () => { await api('POST', path, { status: d.status, ...(d.scheduleId && d.scheduledFor ? { scheduleId: d.scheduleId, scheduledFor: d.scheduledFor } : {}), ...(d.takenAt ? { takenAt: d.takenAt } : {}) }, crypto.randomUUID()); await again(); })); }
    const body = doseBody(l, 'T', new Date()), got = d ? await api('PATCH', `${path}/${d.id}`, { status: body.status, takenAt: body.takenAt ?? null, expectedRevision: d.revision }) : await sp.once(path, body);
    await again(); changed(); tell(`${l.med.name} marked as taken`, undone(async () => { if (d) await api('PATCH', `${path}/${d.id}`, { status: d.status, takenAt: d.takenAt, expectedRevision: got.revision }); else await api('DELETE', `${path}/${got.id}`); await again(); }));
  });
  const checks = (make) => setData((d) => ({ ...d, checks: make(d.checks) }));
  const setEnergy = (n) => { if (n === energy?.rating || wait) return; setGuess(n); run('energy', async () => {
    try {
      const was = energy, got = was ? await api('PATCH', `${CHECK}/${was.id}`, { rating: n, expectedRevision: was.revision }) : await sp.once(`${CHECK}/quick`, { kind: 'ENERGY', rating: n }, () => ({ occurredAt: new Date().toISOString() }));
      if (!sp.live.current) return;
      checks((l) => [got, ...l.filter((x) => x.id !== got.id)]); changed();
      tell('Energy saved', undone(async () => { if (was) { const back = await api('PATCH', `${CHECK}/${was.id}`, { rating: was.rating, expectedRevision: got.revision }); checks((l) => l.map((x) => (x.id === back.id ? back : x))); } else { await api('DELETE', `${CHECK}/${got.id}`); checks((l) => l.filter((x) => x.id !== got.id)); } }));
      const found = await guidance(got); if (found && sp.live.current) sp.urgent(found);
    } finally { if (sp.live.current) setGuess(0); }
  }); };
  const entries = (make) => setData((d) => ({ ...d, entries: make(d.entries) }));
  const saveFelt = () => run('felt', async () => {
    const made = [];
    try { for (const [termCode, title] of TODAY) if (pick.includes(termCode)) made.push(await sp.once(SYM, { name: title, termCode }, () => ({ startedAt: new Date().toISOString() }))); } catch (error) { if (made.length) { entries((l) => [...made, ...l]); setPick((p) => p.filter((k) => !made.some((m) => m.termCode === k))); changed(); } throw error; }
    if (!sp.live.current) return;
    entries((l) => [...made, ...l]); shut(true); changed();
    tell('Logged for today', undone(async () => { for (const m of made) await api('DELETE', `${SYM}/${m.id}`); entries((l) => l.filter((x) => !made.some((m) => m.id === x.id))); }));
    for (const m of made) { const found = await guidance(m); if (found && sp.live.current) { sp.urgent(found); break; } }
  }, true);
  /** Links or unlinks each medicine she changed, and says how to put every one back where it was. */
  const link = async (list) => { const done = []; for (const [m, to] of list) { const got = await api('PATCH', `${MED}/${m.id}`, { conditionId: to, expectedRevision: m.revision }); done.push([got, m.conditionId]); setData((d) => ({ ...d, meds: d.meds.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); } count(); return done; };
  const saveMeds = () => { const list = now.filter((m) => pick.includes(m.id) !== ids.includes(m.conditionId)).map((m) => [m, pick.includes(m.id) ? ids[0] : null]); if (!list.length) return shut(); run('meds', async () => { const done = await link(list); shut(true); changed(); tell('Saved', undone(() => link(done))); }, true); };

  // ---- the page
  const chev = <Icon d={RIGHT} width={2} />, row = (key, title, what, tap, end = chev) => <li key={key}><button disabled={wait} onClick={tap}><span><b>{title}</b>{what ? <span className="s">{what}</span> : null}</span>{end}</button></li>;
  const [title, sub] = leadOf(series, today), doseLine = dosesOf(sum, today);
  const daily = () => (
    <div className="pcs"><h2>Today</h2>
      {due.length ? <ul className="cdl thd">{due.map((l) => <li key={l.key}><button aria-pressed={!!l.st} disabled={wait} aria-label={`${l.med.name}, ${clock(l.at)}, ${l.st ? doneWords(l) : 'not marked yet'}`} onClick={() => take(l)}><span><b>{l.med.name}</b><span className="s">{[l.med.strength, l.st ? doneWords(l) : clock(l.at)].filter(Boolean).join(', ')}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>)}</ul> : null}
      <p className="lab" id="th-en">How is your energy?</p>
      <div className="lv" role="group" aria-labelledby="th-en">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= level ? 'f' : ''} disabled={wait && busy !== 'energy'} aria-pressed={level === n} aria-label={`${n} of 5${n === 1 ? ', no energy' : n === 5 ? ', full of energy' : ''}`} onClick={() => setEnergy(n)}>{n}</button>)}</div>
      <p className="ends"><span>None</span><span>Full of it</span></p>
      <button className="txt" onClick={() => { setPick([]); open('felt'); }}>Tired, low, or something else?</button></div>
  );
  const picture = () => (
    <div className="pcs"><h2>Your last 12 months</h2><p className="foot">Results, tablets and how you felt, on the same months. Side by side only: it does not say one led to another.</p>
      {tests.length > 1 ? <div className="chips" role="group" aria-label="Which result">{tests.map(([k, n]) => <button key={k} className="chip" aria-pressed={k === code} onClick={() => { setTest(k); setSpot(null); }}>{n}</button>)}</div> : null}
      <div className="thx">
        {shown.length ? <><p className="thl"><b>{name}</b><span>{S.unit}</span></p>
          <div className="thc"><i className="thy">{top}</i>
            {shown.map((p) => (p.range ? <span key={`r${p.id}`} className="thr" style={{ left: `${at(p.day, today)}%`, bottom: `${(100 * p.range[0]) / top}%`, height: `${(100 * (p.range[1] - p.range[0])) / top}%` }} /> : null))}
            {shown.map((p) => <button key={p.id} className="thp" aria-pressed={sel?.id === p.id} aria-label={`${name}, ${dateWords(p, today)}: ${p.said}. ${printedWords(p)}`} style={{ left: `${at(p.day, today)}%`, bottom: `${(100 * p.y) / top}%` }} onClick={() => setSpot(p.id)}><i />{shown.length < 7 || sel?.id === p.id ? <b className={at(p.day, today) > 94 ? 'e' : at(p.day, today) < 6 ? 's' : ''}>{p.y}</b> : null}</button>)}</div></> : tests.length ? <p className="foot">No {name} result in these months. Older ones are under Your results.</p> : null}
        {bars.length ? <><p className="thl"><b>Tablets</b></p><div className="thb">{bars.map((b) => <div key={b.id}><span style={{ left: `${b.l}%`, width: `${Math.max(2, b.r - b.l)}%` }} className={b.since ? '' : 'o'} /><em style={b.l > 55 ? { right: `${100 - b.r}%`, textAlign: 'right' } : { left: `${b.l}%` }}>{b.name}{b.strength ? ` ${b.strength}` : ''}</em></div>)}</div></> : null}
        {felt.some((f) => f.n) ? <p className="thl"><b>{F.name}</b><span>days in each month</span></p> : null}
        <div className="thm" role="group" aria-label="Open a month">{ticks.map((t, i) => { const n = F.months[i].n; return <button key={t.first} aria-label={`${t.name}${n ? `. ${F.name} on ${many(n, 'day')}` : ''}`} onClick={() => open('month', t)}>{felt.some((f) => f.n) ? <span><u style={{ height: `${(100 * n) / tall}%` }}>{n ? <b>{n}</b> : null}</u></span> : null}<small>{t.letter}</small></button>; })}</div>
      </div>
      {sel ? <p className="ths" aria-live="polite"><b>{dateWords(sel, today).replace(/^./, (x) => x.toUpperCase())}: {sel.said}</b><span>{printedWords(sel)}</span></p> : null}
      {shown.some((p) => p.range) ? <p className="pck"><span><i className="d" />Your result</span><span><i className="tr" />Range printed on that report</span></p> : null}
      {felt.filter((f) => f.n).length > 1 ? <><p className="lab">Show the days you felt</p><div className="chips" role="group" aria-label="Which feeling">{felt.filter((f) => f.n).map((f) => <button key={f.key} className="chip" aria-pressed={f.key === F.key} onClick={() => setFeel(f.key)}>{f.name}</button>)}</div></> : null}
      <p className="foot">Tap a month to see everything in it.</p></div>
  );
  const w = data?.weight, wDay = w && (w.measuredOn?.value ?? w.measuredAt)?.slice(0, 10), m = data?.month ?? {}, monthly = (n, what) => (n ? `${many(n, what)} this month` : 'Nothing yet this month');
  const side = () => (
    <>
      <div className="pcs"><h2>Your results</h2>{data.unread ? <p className="foot">Some results could not be read just now.</p> : null}{tests.length ? <ul className="cdl">{tests.map(([k, n]) => { const p = series[k].all.at(-1); return row(k, n, `${dateWords(p, today).replace(/^./, (x) => x.toUpperCase())}. ${printedWords(p)}`, () => open('lab', { code: k, name: n }), <span className="rt">{p.said}</span>); })}</ul> : data.unread ? null : <p className="foot">When you add a report and check its values, TSH, T3 and T4 show here.</p>}<button className="txt" onClick={onDocs}>{tests.length ? 'Add or see my reports' : 'Add a report'}</button></div>
      <div className="pcs"><h2>Medicines for your thyroid</h2>{linked.length ? <ul className="cdl">{linked.map((x) => row(x.id, x.name, `${medWords(x)}${x.status === 'ACTIVE' ? '' : '. Not taken now'}`, onMeds))}</ul> : <p className="foot">{!ids.length ? 'Add your thyroid condition first. Then you can say which medicines are for it.' : now.length ? `You have ${many(now.length, 'medicine')} in FEMME. Say which are for your thyroid, and they will show here.` : 'You have no medicines in FEMME yet.'}</p>}
        {linked.length && doseLine ? <p className="foot">{doseLine}</p> : null}
        <button className="txt" onClick={() => (!ids.length ? onConditions() : now.length ? (setPick(linked.map((x) => x.id)), open('meds')) : onMeds())}>{!ids.length ? 'Open conditions' : !now.length ? 'Open medicines' : linked.length ? 'Change which ones' : 'Choose from my medicines'}</button></div>
      <div className="pcs"><h2>Weight, sleep and mood</h2><ul className="cdl">
        {row('w', 'Weight', w ? `Last: ${Number(w.value)} ${w.unit}${wDay ? `, ${dayWord(wDay, today)}` : ''}` : 'Not recorded. Only if you want to.', onMeasure)}
        {row('s', 'Sleep', monthly(m.sleep, 'night'), onEvery)}{row('m', 'Mood and energy', monthly(m['check-ins'], 'check-in'), onMind)}</ul></div>
      <div className="pcs"><h2>Good to know</h2><ul className="cdl">{(stage === 'PREGNANT' || stage === 'CONCEIVING' ? [KNOW[1], KNOW[0], KNOW[2]] : KNOW).map(([t, body]) => row(t, t, '', () => open('know', { title: t, body })))}</ul></div>
      <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put your results, tablets and how you felt in one summary you can show{native() ? '' : ' or print'}.</p><button onClick={doctor.start}>Make my summary</button></div></div>
      <p className="foot">FEMME shows each result as it was printed. It does not say what a result means for you, or anything about your dose. This page has not been checked by a doctor yet.</p>
    </>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, save = (what, tap, can = true) => <>{wrong}<div className="two"><button className="go" disabled={wait || !can} onClick={tap}>{busy === what ? 'Saving…' : 'Save'}</button></div></>, flip = (k) => setPick((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const inside = () => {
    if (sheet === 'help') return <><HelpNow resources={sp.help} /><p className="lab" style={{ fontWeight: 600 }}>See a doctor soon if you notice</p><ul className="thu">{SOON.map((t) => <li key={t}>{t}</li>)}</ul><p className="cdo s">From NICE guidance on thyroid disease. Not yet checked by a doctor for FEMME. If you feel very unwell, or cannot breathe or swallow, call now.</p></>;
    if (sheet === 'doc' || sheet === 'paper') return doctor.inside();
    if (sheet === 'felt') return <><p className="cdo">Choose any you noticed today.</p><div className="chips" role="group" aria-label="How you feel today">{TODAY.map(([k, , n]) => <button key={k} className="chip" disabled={wait || did.has(k)} aria-pressed={pick.includes(k) || did.has(k)} onClick={() => flip(k)}>{n}</button>)}</div>{did.size && TODAY.some(([k]) => did.has(k)) ? <p className="cdo s">What you already logged today stays marked. You can change it in Log.</p> : null}{save('felt', saveFelt, pick.length > 0)}</>;
    if (sheet === 'month') { const rows = monthOne(one.first, { series, felt, meds: linked, summary: sum, today }); return rows.length ? <><ul className="pcf">{rows.map(([n, v], i) => <li key={i}><span>{n}</span><b>{v}</b></li>)}</ul><p className="cdo s">Side by side, as you recorded it. It does not say why.</p></> : <p className="cdo">Nothing about your thyroid was recorded in {say.month(one.first)}.</p>; }
    if (sheet === 'lab') return <><ul className="pcf">{[...series[one.code].all].reverse().map((p) => <li key={p.id}><span>{dateWords(p, today).replace(/^./, (x) => x.toUpperCase())}<span className="s">{printedWords(p)}</span></span><b>{p.said}</b></li>)}</ul><p className="cdo s">These are the values on your reports. FEMME does not say what they mean for you. Ask your doctor.</p></>;
    if (sheet === 'meds') return <><p className="cdo">Choose the ones you take for your thyroid. Only you or your doctor can know this.</p><ul className="cdl">{now.map((x) => { const on = pick.includes(x.id), other = x.conditionId && !ids.includes(x.conditionId); return <li key={x.id}><button aria-pressed={on} disabled={wait} onClick={() => flip(x.id)}><span><b>{x.name}</b><span className="s">{other ? 'Linked to another condition now. Choosing it moves it here.' : medWords(x)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>; })}</ul>{save('meds', saveMeds)}</>;
    return <><p className="cdo">{one.body}</p><p className="cdo s">From NHS and NICE pages. General information, not yet checked by a doctor for FEMME.</p></>;
  };
  const titles = { ...doctor.titles, felt: 'What did you notice today?', month: sheet === 'month' ? one?.name : '', lab: sheet === 'lab' ? one?.name : '', meds: 'Which are for your thyroid?', know: sheet === 'know' ? one?.title : '' };
  return (
    <Space sp={sp} root="ty1" name="Thyroid" night={night} ready={failed ? 'failed' : off ? 'off' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={titles} inside={inside}
      off={<section className="c1" aria-label="Your thyroid space"><div className="pcs"><h2>One place for your thyroid</h2><p className="foot">Your results, your tablets and how you feel, lined up on the same months. It uses what you have already logged, so there is nothing to type again.</p><div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>}>
      {data ? <><section className="c1" aria-label="Your last result, today and the last 12 months"><div className="pcs thh"><h2>{title}</h2><p className="foot">{sub}</p></div>{daily()}{tests.length || bars.length || felt.some((f) => f.n) ? picture() : null}</section><section className="c2" aria-label="Results, medicines and your summary">{side()}</section></> : null}
    </Space>
  );
}
