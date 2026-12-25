'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/adeno.css';
import { ALSO, FLOW, KNOW, MOST, PAPER, SHOWN, SOON, betweenOf, dayWords, daysWith, flowAt, leadOf, levelOn, mineOn, painWord, periodsBy, placeOf, privatePaper, tagOf, widest } from '../lib/adeno.js';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { IMPACT, dosesBy, painDays, painMore, periodsOf, stopsOf, whereWords } from '../lib/endo.js';
import { cyclesOf, dayWord, medWords, paperOf, sinceOf } from '../lib/pcos.js';
import { HelpNow, Icon, guidance, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, native, useDoctor, useSpace, wholeMeds } from './space.jsx';

const SPACE = '/health/profile/me/modules/adenomyosis', HOME = '/health/modules/adenomyosis', BLED = '/health/bleeding-days', SYM = '/health/symptoms', MED = '/health/medications', TOLD = '/health/modules/pain';
const LEFT = 'M15 5l-7 7 7 7', DROP = 'M12 3.200c3.500 4.300 5.800 7.200 5.800 10.300a5.800 5.800 0 0 1-11.600 0c0-3.100 2.300-6 5.800-10.300z', up = (t) => t.replace(/^./, (c) => c.toUpperCase()), byDay = (list) => new Map(list.map((e) => [e.day, e]));
/** How heavy each day was, a hundred at a time; five pages reach back years. */
const everyDay = async () => { const all = []; let before = ''; for (let i = 0; i < 5; i += 1) { const got = await api('GET', `${BLED}?limit=100${before ? `&before=${before}` : ''}`); all.push(...got.data); before = got.nextBefore; if (!before) break; } return byDay(all); };

/** Her adenomyosis: how heavy each day of a period was and how much it hurt, day beside day. It measures no blood and never says too heavy. */
export default function Adeno({ today, stage, night, covered, stamp, onBody, onPeriods, onMeds, onMind, onConditions, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [day, setDay] = useState(today), [guess, setGuess] = useState(null), [every, setEvery] = useState(false), [pick, setPick] = useState([]);
  const turnNo = useRef(0), form = useRef(null);
  /** What she said about each pain, by entry. When a page cannot be read, the parts that need it say so. */
  const detailsOf = async (from) => {
    const out = new Map();
    for (let next = '', n = 0; n < 10; n += 1) {
      const page = await quiet(api('GET', `${HOME}?section=symptoms&from=${from}&limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`));
      if (!page) return { out, whole: false };
      for (const i of page.data) if (i.painDetail) out.set(i.provenance.sourceId, i.painDetail);
      next = page.nextCursor;
      if (!next) break;
    }
    return { out, whole: true };
  };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let month;
      try { month = await api('GET', `${HOME}?from=${today.slice(0, 8)}01&to=${today}`); } catch (error) { if (error.status !== 404) throw error; if (sp.live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [flow, history, entries, meds, conditions] = await Promise.all([everyDay(), api('GET', '/health/cycles/history'), api('GET', SYM), wholeMeds(), api('GET', '/health/conditions')]);
      const told = await detailsOf(sinceOf(cyclesOf(history.cycles, today, stage).slice(0, MOST), today));
      if (!sp.live.current || me !== turnNo.current) return;
      setOff(false); setData({ flow, history: history.cycles, entries, meds: meds ?? [], details: told.out, whole: told.whole, conditions: conditions.filter((c) => c.termCode === 'ADENOMYOSIS'), endo: conditions.some((c) => c.termCode === 'ENDOMETRIOSIS'), checks: month.sections.find((s) => s.section === 'check-ins')?.total ?? 0 });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, lead, wait, busy, err, one, sheet } = sp;

  // ---- what is on show
  const cycles = useMemo(() => cyclesOf(data?.history ?? [], today, stage).slice(0, MOST), [data?.history, today, stage]), entries = data?.entries ?? [], flow = data?.flow ?? new Map(), since = sinceOf(cycles, today);
  const pains = useMemo(() => painDays(data?.entries ?? [], data?.details ?? new Map(), periodsOf(data?.history ?? []), since, today), [data, since, today]);
  const heavy = useMemo(() => daysWith(data?.entries ?? [], ['HEAVY_BLEEDING']), [data?.entries]), also = useMemo(() => Object.fromEntries(ALSO.map(([k]) => [k, daysWith(data?.entries ?? [], [k])])), [data?.entries]);
  const periods = periodsBy(cycles, { flow, heavy, pains, also }), shown = periods.slice(0, every ? MOST : SHOWN), wide = widest(shown), between = betweenOf(periods, { flow, heavy, pains }, since, today), stops = stopsOf(pains);
  const mine = flow.get(day), level = guess ? guess.level : flowAt(mine?.intensity), hurt = pains.find((p) => p.day === day) ?? null, late = day < since;
  const ids = (data?.conditions ?? []).map((c) => c.id), linked = (data?.meds ?? []).filter((m) => ids.includes(m.conditionId)), meds = (data?.meds ?? []).filter((m) => m.status === 'ACTIVE' || ids.includes(m.conditionId)), doses = useMemo(() => dosesBy(data?.meds ?? []), [data?.meds]);
  const doctor = useDoctor(sp, { home: HOME, name: 'adenomyosis', today, paperFrom: (raw) => paperOf(raw, data.conditions, linked, { ...PAPER, more: (i) => painMore(i, false, doses) }), own: pains.some((p) => p.own.length) ? { title: 'Add my private answers', about: 'Pain with sex, opening bowels or passing urine. Left out unless you turn this on.', said: 'Her private answers are in it.', part: privatePaper } : undefined });

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  const put = (d, e) => setData((x) => { const next = new Map(x.flow); if (e) next.set(d, e); else next.delete(d); return { ...x, flow: next }; });
  /** One tap says how heavy; the same tap again takes it back. */
  const setFlow = (i) => { if (wait) return; const d = day, was = flow.get(d), want = flowAt(was?.intensity) === i ? -1 : i; setGuess({ level: want }); run('flow', async () => {
    try {
      const got = want < 0 ? null : was ? await api('PATCH', `${BLED}/${was.id}`, { intensity: FLOW[i][0], expectedRevision: was.revision }) : await sp.once(BLED, { day: d, intensity: FLOW[i][0] });
      if (!got) await api('DELETE', `${BLED}/${was.id}`);
      if (!sp.live.current) return;
      put(d, got); changed();
      tell(got ? `${FLOW[i][1]} saved for ${dayWord(d, today)}` : `Taken back for ${dayWord(d, today)}`, undone(async () => {
        if (!was) { await api('DELETE', `${BLED}/${got.id}`); return put(d, null); }
        put(d, got ? await api('PATCH', `${BLED}/${was.id}`, { intensity: was.intensity, expectedRevision: got.revision }) : await api('POST', BLED, { day: d, intensity: was.intensity }, crypto.randomUUID()));
      }));
    } finally { if (sp.live.current) setGuess(null); }
  }); };
  const list = (make) => setData((x) => ({ ...x, entries: make(x.entries) }));
  /** Bloated or tired on this day. Only a plain entry can be taken back here; one with more in it is opened in Log. */
  const flip = ([code, title, word]) => run(code, async () => {
    const had = mineOn(entries, code, day), d = day;
    if (had.length) {
      if (had.length > 1 || had[0].description || had[0].severity || had[0].bodyLocation) return tell(`You logged this with more details. Change it in Log.`);
      await api('DELETE', `${SYM}/${had[0].id}`); if (!sp.live.current) return;
      list((l) => l.filter((x) => x.id !== had[0].id)); changed();
      return tell('Taken back', undone(async () => { const got = await api('POST', SYM, { name: title, termCode: code, ...(had[0].startedAt ? { startedAt: had[0].startedAt } : { startedOn: { value: d, precision: 'DAY' } }) }, crypto.randomUUID()); list((l) => [got, ...l]); }));
    }
    const got = await sp.once(SYM, { name: title, termCode: code, startedOn: { value: d, precision: 'DAY' } }); if (!sp.live.current) return;
    list((l) => [got, ...l]); changed(); tell(`${word} saved for ${dayWord(d, today)}`, undone(async () => { await api('DELETE', `${SYM}/${got.id}`); list((l) => l.filter((x) => x.id !== got.id)); }));
    const found = await guidance(got); if (found && sp.live.current) sp.urgent(found);
  });
  const keep = (id, d) => setData((x) => ({ ...x, details: new Map(x.details).set(id, { ...x.details.get(id), ...d }) }));
  const setImpact = async (entry, k) => { const had = data.details.get(entry.id)?.id, d = had ? await api('GET', `${TOLD}/details/${had}`) : await sp.once(`${TOLD}/symptoms/${entry.id}/details`, { details: {} }), got = await api('PATCH', `${TOLD}/details/${d.id}`, { details: { dailyImpact: k }, expectedRevision: d.revision }); keep(entry.id, got); return d; };
  const saveImpact = (i) => run('impact', async () => {
    const { entry } = one, was = data.details.get(entry.id)?.dailyImpact ?? null, d = await setImpact(entry, IMPACT[i][0]); if (!sp.live.current) return;
    shut(true); changed(); tell('Saved', undone(async () => { const now = await api('GET', `${TOLD}/details/${d.id}`); keep(entry.id, await api('PATCH', `${TOLD}/details/${d.id}`, { details: { dailyImpact: was }, expectedRevision: now.revision })); }));
  }, true);
  const toDay = (d) => { setDay(d); shut(); setTimeout(() => { form.current?.closest('.scroll')?.scrollTo(0, 0); form.current?.focus({ preventScroll: true }); }, 60); };
  const link = async (all) => { const done = []; for (const [m, to] of all) { const got = await api('PATCH', `${MED}/${m.id}`, { conditionId: to, expectedRevision: m.revision }); done.push([got, m.conditionId]); setData((d) => ({ ...d, meds: d.meds.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); } return done; };
  const saveMeds = () => { const all = meds.filter((m) => pick.includes(m.id) !== ids.includes(m.conditionId)).map((m) => [m, pick.includes(m.id) ? ids[0] : null]); if (!all.length) return shut(); run('meds', async () => { const done = await link(all); shut(true); changed(); tell('Saved', undone(() => link(done))); }, true); };

  // ---- the page
  const chev = <Icon d={RIGHT} width={2} />, row = (key, title, what, tap, end = chev) => <li key={key}><button disabled={wait} onClick={tap}><span><b>{title}</b>{what ? <span className="s">{what}</span> : null}</span>{end}</button></li>, place = placeOf(day, periods, cycles, today);
  const [title, sub] = leadOf(periods, today);
  const daily = () => (
    <div className="pcs"><div className="adh"><button className="icon" aria-label="The day before" onClick={() => setDay(shift(day, -1))}><Icon d={LEFT} width={2} /></button><h2 ref={form} tabIndex={-1} aria-live="polite">{day === today ? 'Today' : up(dayWord(day, today))}</h2><button className="icon" aria-label="The day after" disabled={day >= today} onClick={() => setDay(shift(day, 1))}><Icon d={RIGHT} width={2} /></button></div>
      {place ? <p className="foot adc">{place}</p> : null}
      <p className="lab" id="ad-f">How heavy {day === today ? 'is' : 'was'} the bleeding?</p>
      <div className="adf" role="group" aria-labelledby="ad-f">{FLOW.map(([k, n], i) => <button key={k} className={`f${i}`} aria-pressed={level === i} disabled={wait && busy !== 'flow'} onClick={() => setFlow(i)}><span aria-hidden="true"><svg viewBox="0 0 24 24"><path d={DROP} /></svg></span>{n}</button>)}</div>
      {level < 0 ? <p className="foot">{heavy.has(day) ? 'You logged heavy bleeding as a symptom on this day, so it counts as heavy.' : 'No bleeding? Leave it empty.'}</p> : null}
      <div className="chips ada" role="group" aria-label="Also on this day">{ALSO.map((a) => <button key={a[0]} className="chip" disabled={wait} aria-pressed={also[a[0]].has(day)} onClick={() => flip(a)}>{a[2]}</button>)}</div>
      <ul className="cdl">{late ? null : hurt ? <>{row('p', painWord(hurt), whereWords(hurt), () => onBody(day))}{data.whole ? row('i', 'What it stopped you doing', hurt.impact === null ? 'Not said yet' : IMPACT[hurt.impact][2], () => open('impact', { entry: hurt.entry, day })) : null}</> : row('p', 'Add pain', 'Tap where it hurts on the body', () => onBody(day))}</ul></div>
  );
  const pic = (p) => (
    <li key={p.id}><button className="pcr" aria-label={`Period from ${dayWord(p.start, today)}. ${tagOf(p)}. ${p.days.map((d) => `Day ${d.n}: ${dayWords(d)}`).join('. ')}. Open the days`} onClick={() => open('period', p)}>
      <span className="pch"><b>{up(dayWord(p.start, today))}</b><span>{tagOf(p)}</span></span>
      <span className="adg" style={{ gridTemplateColumns: `repeat(${wide}, minmax(0, 1fr))` }}>{p.days.map((d) => <span key={d.day}><span className="adb"><u className={d.level === null ? 'un' : `h${d.level}`} /></span><span className={`adp${d.pain ? '' : ' no'}`}>{d.pain ? d.pain.score ?? '•' : ''}</span></span>)}</span></button></li>
  );
  const picture = () => (
    <div className="pcs"><h2>Your periods, day by day</h2>
      {periods.length ? <><p className="foot">A taller bar is a heavier day. The number under it is your pain that day, out of 10.</p>
        <ul className="pcl">{shown.map(pic)}</ul>
        <div className="adg adx" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${wide}, minmax(0, 1fr))` }}>{Array.from({ length: wide }, (_, i) => <span key={i}>{i ? i + 1 : 'Day 1'}</span>)}</div>
        <p className="pck adk">{FLOW.map(([k, n], i) => <span key={k}><i className={`h${i}`} />{n}</span>)}<span><i className="un" />Not said</span><span><i className="pn" />Pain</span></p>
        <p className="foot">Tap a period to see its days, or to add what is missing.</p>
        {periods.length > SHOWN ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `Show ${periods.length} periods`}</button> : null}</>
        : <><p className="foot">Add the periods you remember. Each one becomes a line here, one bar for each day.</p><div className="pca"><button className="add1" onClick={onPeriods}>Add my periods</button></div></>}</div>
  );
  const side = () => (
    <>
      {cycles.length ? <div className="pcs"><h2>Between your periods</h2><ul className="pcf"><li><span>Pain</span><b>{between.hurt.length ? many(between.hurt.length, 'day') : 'None logged'}</b></li><li><span>Bleeding or spotting</span><b>{between.bled.length ? many(between.bled.length, 'day') : 'None logged'}</b></li></ul><p className="foot">Since {dayWord(since, today)}.</p>{between.bled.length + between.hurt.length ? <button className="txt" onClick={() => open('between')}>See the days</button> : null}</div> : null}
      {!data.whole ? <div className="pcs"><h2>What it stopped you doing</h2><p className="foot">Your answers could not be read just now.</p><button className="txt" onClick={() => load(true)}>Try again</button></div> : pains.length ? <div className="pcs"><h2>{stops.title}</h2><p className="foot">{stops.rows.length ? 'Each dot is one day with pain.' : 'Say it for one day, and it starts to show here.'}</p>
        {stops.rows.length ? <ul className="stp">{stops.rows.map((r) => <li key={r.k}><b>{r.name}</b><span className={`dots s${r.k}`} aria-hidden="true">{Array.from({ length: r.n }, (_, i) => <i key={i} />)}</span><span>{r.n ? many(r.n, 'day') : 'No days'}</span></li>)}</ul> : null}
        {stops.unsaid.length ? <button className="txt" onClick={() => open('impact', { entry: stops.unsaid[0].entry, day: stops.unsaid[0].day })}>{many(stops.unsaid.length, 'pain day')} without an answer</button> : null}</div> : null}
      <div className="pcs"><h2>Medicines for adenomyosis</h2>{linked.length ? <ul className="cdl">{linked.map((x) => row(x.id, x.name, `${medWords(x)}${x.status === 'ACTIVE' ? '' : '. Not taken now'}`, onMeds))}</ul> : <p className="foot">{!ids.length ? 'Add adenomyosis to your conditions first. Then you can say which medicines are for it.' : meds.length ? 'None chosen yet. Tablets for pain or bleeding can go here.' : 'You have no medicines in FEMME yet.'}</p>}
        <button className="txt" onClick={() => (!ids.length ? onConditions() : meds.length ? (setPick(linked.map((x) => x.id)), open('meds')) : onMeds())}>{!ids.length ? 'Open conditions' : !meds.length ? 'Open medicines' : linked.length ? 'Change which ones' : 'Choose from my medicines'}</button></div>
      <div className="pcs"><h2>Energy</h2><ul className="cdl">{row('e', 'Energy and tiredness', data.checks ? `${many(data.checks, 'check-in')} this month` : 'Nothing yet this month', onMind)}</ul></div>
      <div className="pcs"><h2>Good to know</h2><ul className="cdl">{KNOW.map(([t, body]) => row(t, t, '', () => open('know', { title: t, body })))}</ul></div>
      <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put your heavy days, pain and medicines in one summary you can show{native() ? '' : ' or print'}.</p><button onClick={doctor.start}>Make my summary</button></div></div>
      <p className="foot">{data.endo ? 'Pain you log here is the same pain you see in Endometriosis. You only log it once. ' : ''}FEMME counts what you log. It does not measure your bleeding or say what causes it. This page has not been checked by a doctor yet.</p>
    </>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const inside = () => {
    if (sheet === 'help') return <><HelpNow resources={sp.help} /><p className="lab" style={{ fontWeight: 600 }}>Get urgent medical advice for</p><p className="cdo">{SOON}.</p><p className="cdo s">From the NHS page on adenomyosis. Not yet checked by a doctor for FEMME. If you feel very unwell, call now.</p></>;
    if (sheet === 'doc' || sheet === 'paper') return doctor.inside();
    if (sheet === 'impact') { const now = data.details.get(one.entry.id)?.dailyImpact; return <><p className="cdo">{up(dayWord(one.day, today))}. Think of work, study, home or seeing people.</p><div className="big4" role="group" aria-label="What it stopped">{IMPACT.map(([k, said], i) => <button key={k} aria-pressed={now === k} disabled={wait} onClick={() => (now === k ? shut() : saveImpact(i))}>{said}</button>)}</div>{busy === 'impact' ? <p className="cdo s" role="status">Saving…</p> : null}{wrong}</>; }
    if (sheet === 'period') return <>{one.ended ? null : <p className="cdo">The last day of this period is not written down.</p>}<ul className="cdl">{one.days.map((d) => row(d.day, `${say.date(d.day)}, day ${d.n}`, dayWords(d), () => toDay(d.day)))}</ul><p className="cdo s">Tap a day to add or change it.</p><button className="txt" onClick={() => lead(onPeriods)}>Change my periods</button></>;
    if (sheet === 'between') { const all = [...new Set([...between.bled, ...between.hurt])].sort().reverse(); return <><ul className="cdl">{all.map((d) => { const p = pains.find((x) => x.day === d), n = levelOn(d, flow, heavy); return row(d, up(dayWord(d, today)), [n === null ? '' : FLOW[n][1], p ? painWord(p) : ''].filter(Boolean).join('. '), () => toDay(d)); })}</ul><p className="cdo s">If a period is missing here, <button className="txt" onClick={() => lead(onPeriods)}>add it</button>.</p></>; }
    if (sheet === 'meds') return <><p className="cdo">Choose the ones you take for adenomyosis. Only you or your doctor can know this.</p><ul className="cdl">{meds.map((x) => { const on = pick.includes(x.id), other = x.conditionId && !ids.includes(x.conditionId); return <li key={x.id}><button aria-pressed={on} disabled={wait} onClick={() => setPick((p) => (on ? p.filter((k) => k !== x.id) : [...p, x.id]))}><span><b>{x.name}</b><span className="s">{other ? 'Linked to another condition now. Choosing it moves it here.' : medWords(x)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>; })}</ul>{wrong}<div className="two"><button className="go" disabled={wait} onClick={saveMeds}>{busy === 'meds' ? 'Saving…' : 'Save'}</button></div></>;
    return <><p className="cdo">{one.body}</p><p className="cdo s">From NHS and NICE pages. General information, not yet checked by a doctor for FEMME.</p></>;
  };
  const titles = { ...doctor.titles, impact: 'What did it stop you doing?', period: sheet === 'period' && one ? `From ${dayWord(one.start, today)}` : '', between: 'Between your periods', meds: 'Which are for adenomyosis?', know: sheet === 'know' ? one?.title : '' };
  return (
    <Space sp={sp} root="ad1" name="Adenomyosis" night={night} ready={failed ? 'failed' : off ? 'off' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={titles} inside={inside}
      off={<section className="c1" aria-label="Your adenomyosis space"><div className="pcs"><h2>Heavy days and painful days, together</h2><p className="foot">Each period laid out day by day: how heavy it was, and how much it hurt. It uses what you have already logged, so there is nothing to type again.</p><div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>}>
      {data ? <><section className="c1" aria-label="Your last period, today and your periods"><div className="pcs adl"><h2>{title}</h2><p className="foot">{sub}</p></div>{daily()}{picture()}</section><section className="c2" aria-label="Between periods, medicines and your summary">{side()}</section></> : null}
    </Space>
  );
}
