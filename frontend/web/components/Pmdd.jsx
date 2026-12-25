'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/pmdd.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { cyclesOf, dayWord, medWords, paperOf, paragraphs } from '../lib/pcos.js';
import { ASK, LEVELS, PAPER, SHOWN, bodyOf, countOf, cycleWords, dailyPaper, daysOf, doneWords, levelOf, linesOf, marksOf, nameOf, placeOf, scaleOf, sizeOf, tapOf } from '../lib/pmdd.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, native, useDoctor, useSpace } from './space.jsx';

const SPACE = '/health/profile/me/modules/pmdd', HOME = '/health/modules/pmdd', DAYS = `${HOME}/days`, MED = '/health/medications';
const LEFT = 'M15 5l-7 7 7 7', LOCK = 'M7 11V8a5 5 0 0 1 10 0v3M5.500 11h13v9h-13z', up = (t) => t.replace(/^./, (c) => c.toUpperCase());
/** Every daily answer she has, a hundred at a time; five pages reach back more than a year. */
const everyDay = async () => { const all = []; let before = ''; for (let i = 0; i < 5; i += 1) { const got = await api('GET', `${DAYS}?limit=100${before ? `&before=${before}` : ''}`); all.push(...got.data); before = got.nextBefore; if (!before) break; } return new Map(all.map((e) => [e.day, e])); };

/** Her PMDD: five private questions a day, laid on the cycles she recorded. It names no pattern, and help is always one tap away, whatever she answers. */
export default function Pmdd({ today, stage, night, covered, stamp, onPeriods, onMeds, onEvery, onMind, onConditions, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [day, setDay] = useState(today), [draft, setDraft] = useState({}), [ask, setAsk] = useState('irritability'), [after, setAfter] = useState(false), [every, setEvery] = useState(false), [pick, setPick] = useState([]), [note, setNote] = useState('');
  const turnNo = useRef(0), line = useRef(Promise.resolve()), waiting = useRef(0), held = useRef(new Map()), form = useRef(null);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let month;
      try { month = await api('GET', `${HOME}?from=${today.slice(0, 8)}01&to=${today}`); } catch (error) { if (error.status !== 404) throw error; if (sp.live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [days, history, entries, meds, conditions, reads] = await Promise.all([everyDay(), api('GET', '/health/cycles/history'), api('GET', '/health/symptoms'), quiet(api('GET', MED)), api('GET', '/health/conditions'), quiet(api('GET', '/content?language=en&healthDomain=pmdd'))]);
      if (!sp.live.current || me !== turnNo.current) return;
      if (!waiting.current) held.current = days;
      setOff(false); setData({ days: held.current, history: history.cycles, entries, meds: meds ?? [], conditions: conditions.filter((c) => c.termCode === 'PMDD'), reads: (reads?.items ?? reads?.data ?? (Array.isArray(reads) ? reads : [])).slice(0, 3), month: Object.fromEntries(month.sections.map((s) => [s.section, s.total])) });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, lead, wait, busy, err, one, sheet } = sp;

  // ---- what is on show
  const cycles = useMemo(() => cyclesOf(data?.history ?? [], today, stage), [data?.history, today, stage]), lines = linesOf(cycles, today, every), scale = scaleOf(lines), days = data?.days ?? new Map(), Q = ASK.find(([k]) => k === ask), first = lines.at(-1)?.start ?? today;
  const now = draft[day] ? { ...days.get(day), ...draft[day] } : days.get(day), body = bodyOf(data?.entries ?? [], first, today), ids = (data?.conditions ?? []).map((c) => c.id), linked = (data?.meds ?? []).filter((m) => ids.includes(m.conditionId)), meds = (data?.meds ?? []).filter((m) => m.status === 'ACTIVE' || ids.includes(m.conditionId));
  const doctor = useDoctor(sp, { home: HOME, name: 'PMDD', today, paperFrom: (raw) => paperOf(raw, data.conditions, linked, PAPER), own: { title: 'Add my daily answers', about: 'They are private. They are left out unless you turn this on.', said: 'Her private daily answers are in it.', part: dailyPaper } });

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  const paint = (d, make) => setDraft((x) => { const next = make({ ...x[d] }), out = { ...x }; if (Object.keys(next).length) out[d] = next; else delete out[d]; return out; });
  /** Each tap shows at once and is saved in turn, so quick answers never overtake each other. Only she can read these, so no other part of FEMME is told. */
  const tap = (d, key, level) => {
    const was = levelOf(now, key), want = was === level ? 'NOT_SAID' : level;
    paint(d, (x) => ({ ...x, [key]: want })); setNote('Saving…'); waiting.current += 1;
    line.current = line.current.then(async () => {
      try {
        const e = held.current.get(d);
        if (want === 'NOT_SAID' ? !levelOf(e, key) : levelOf(e, key) === want) return;
        const act = tapOf(e, key, want === 'NOT_SAID' ? levelOf(e, key) : want), next = new Map(held.current);
        if (act.do === 'remove') { await api('DELETE', `${DAYS}/${e.id}`); next.delete(d); } else { const got = act.do === 'add' ? await sp.once(DAYS, { day: d, ...act.body }) : await api('PATCH', `${DAYS}/${e.id}`, { ...act.body, expectedRevision: e.revision }); next.set(d, got); }
        held.current = next;
        if (sp.live.current) { setData((x) => x && { ...x, days: next }); setNote(waiting.current > 1 ? 'Saving…' : next.has(d) ? 'Saved. Only you can see this.' : 'Taken back. Nothing is kept for this day.'); }
      } catch (error) {
        if (sp.lost(error)) return;
        setNote('');
        if ([404, 409].includes(error.status)) { const fresh = await everyDay().catch(() => null); if (fresh) held.current = fresh; if (sp.live.current) setData((x) => x && { ...x, days: held.current }); tell('This changed somewhere else, so it was read again. Please check it.'); } else tell(sp.words(error, 'That didn’t save.'));
      } finally { waiting.current -= 1; if (sp.live.current) paint(d, (x) => { if (x[key] === want) delete x[key]; return x; }); }
    });
  };
  const turn = (d) => { setDay(d); setNote(''); };
  const toDay = (d) => { turn(d); shut(); setTimeout(() => { form.current?.closest('.scroll')?.scrollTo(0, 0); form.current?.focus({ preventScroll: true }); }, 60); };
  const link = async (list) => { const done = []; for (const [m, to] of list) { const got = await api('PATCH', `${MED}/${m.id}`, { conditionId: to, expectedRevision: m.revision }); done.push([got, m.conditionId]); setData((d) => ({ ...d, meds: d.meds.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); } return done; };
  const saveMeds = () => { const list = meds.filter((m) => pick.includes(m.id) !== ids.includes(m.conditionId)).map((m) => [m, pick.includes(m.id) ? ids[0] : null]); if (!list.length) return shut(); run('meds', async () => { const done = await link(list); shut(true); changed(); tell('Saved', undone(() => link(done))); }, true); };
  const read = (r) => { open('read', { title: r.title }); run('read', async () => { const got = await api('GET', `/content/${r.key}?language=en`); if (sp.live.current) sp.setOne(got); }, true); };

  // ---- the page
  const chev = <Icon d={RIGHT} width={2} />, row = (key, title, what, press) => <li key={key}><button disabled={wait} onClick={press}><span><b>{title}</b>{what ? <span className="s">{what}</span> : null}</span>{chev}</button></li>, monthly = (n, what) => (n ? `${many(n, what)} this month` : 'Nothing yet this month');
  const daily = () => (
    <div className="pcs pmf"><div className="pmh"><button className="icon" aria-label="The day before" onClick={() => turn(shift(day, -1))}><Icon d={LEFT} width={2} /></button><h2 ref={form} tabIndex={-1} aria-live="polite">{day === today ? 'How was today?' : up(dayWord(day, today))}</h2><button className="icon" aria-label="The day after" disabled={day >= today} onClick={() => turn(shift(day, 1))}><Icon d={RIGHT} width={2} /></button></div>
      {placeOf(day, cycles, today) ? <p className="foot pmc">{placeOf(day, cycles, today)}</p> : null}
      {ASK.map(([key, title]) => <div className="pmq" key={key}><p id={`pm-${key}`}>{title}</p><div role="group" aria-labelledby={`pm-${key}`}>{LEVELS.map(([k, n], i) => <button key={k} className={`l${i}`} aria-pressed={levelOf(now, key) === k} onClick={() => tap(day, key, k)}>{n}</button>)}</div></div>)}
      <p className="foot" role="status">{note || doneWords(now)}</p>
      <div className="pmn"><p><b>If you feel unsafe, or it is too much,</b> you do not have to wait. FEMME is not an emergency service.</p><button onClick={() => open('help')}>Get help now</button></div></div>
  );
  const pic = (c) => {
    const marks = marksOf(c, days, ask), size = sizeOf(c), late = after && !c.weeks, blank = late && (c.open || c.aside), shiftBy = late ? scale.max - size : 0, x = (n) => `${((n - 1 + shiftBy) / scale.max) * 100}%`, w = `${100 / scale.max}%`;
    return <li key={c.id}><button className="pcr" aria-label={`${cycleWords(c, marks, Q[2], today)} Open the days`} onClick={() => open('cycle', c)}><span className="pch"><b>{nameOf(c, today)}</b><span>{c.weeks ? '' : c.paused ? 'Last one logged' : c.aside ? 'Not counted' : c.open ? `Day ${c.day} today` : many(c.length, 'day')}</span></span>
      {blank ? <span className="foot pmb">{c.open ? 'Waits for your next period' : 'The next period is not certain'}</span> : <span className="pmt"><i className="bg" style={{ left: x(1), width: `${(size / scale.max) * 100}%` }} />{c.bleed ? <i className="pz" style={{ left: x(1), width: `${(Math.min(c.bleed, size) / scale.max) * 100}%` }} /> : null}{marks.map((m) => <u key={m.day} className={`h${m.h}`} style={{ left: x(m.n), width: w }} />)}</span>}</button></li>;
  };
  const picture = () => (
    <div className="pcs"><h2>{cycles.length ? 'Through your cycle' : 'Your days'}</h2><p className="foot">Your own answers, one question at a time. FEMME does not call it a pattern.</p>
      <div className="chips" role="group" aria-label="Which question">{ASK.map(([k, , n]) => <button key={k} className="chip" aria-pressed={k === ask} onClick={() => setAsk(k)}>{n}</button>)}</div>
      <ul className="pcl">{lines.map(pic)}</ul>
      <div className="pmx" aria-hidden="true">{cycles.length ? null : <><span style={{ left: 0 }}>5 weeks ago</span><span style={{ right: 0 }}>Today</span></>}{(cycles.length ? scale.marks : []).map((m) => <span key={m} style={after ? { right: `${((m - 1) / scale.max) * 100}%`, textAlign: 'right' } : { left: `${((m - 1) / scale.max) * 100}%` }}>{m === 1 ? (after ? '1 day before' : 'Day 1') : m}</span>)}</div>
      <p className="pck"><span><i className="k0" />None</span><span><i className="k1" />A little</span><span><i className="k2" />Quite a lot</span><span><i className="k3" />Severe</span>{cycles.length ? <span><i className="kp" />Period</span> : null}</p>
      <p className="foot">An empty space is a day with no answer. It does not mean none.</p>
      {cycles.length > 1 ? <button className="sws" role="switch" aria-checked={after} onClick={() => setAfter(!after)}><span><b>Line up on the next period</b><span className="s">Counts back from the period that followed</span></span><span className="sk" aria-hidden="true" /></button> : null}
      {cycles.length > SHOWN ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `Show all ${cycles.length}`}</button> : null}
      {cycles.length ? null : <button className="txt" onClick={onPeriods}>Add my periods</button>}</div>
  );
  const side = () => (
    <>
      <div className="pcs"><h2>Your body in these weeks</h2>{body.length ? <><ul className="pcf">{body.map((b) => <li key={b.name}><span>{b.name}</span><b>{many(b.n, 'day')}</b></li>)}</ul><p className="foot">Counted since {dayWord(first, today)}, from symptoms you logged.</p></> : <p className="foot">Tiredness, bloating, sore breasts or headaches you log show here.</p>}<button className="txt" onClick={onLog}>Log a symptom</button></div>
      <div className="pcs"><h2>Medicines for PMDD</h2>{linked.length ? <ul className="cdl">{linked.map((x) => row(x.id, x.name, `${medWords(x)}${x.status === 'ACTIVE' ? '' : '. Not taken now'}`, onMeds))}</ul> : <p className="foot">{!ids.length ? 'Add PMDD to your conditions first. Then you can say which medicines are for it.' : meds.length ? 'None chosen. Only add one if you take it for PMDD.' : 'You have no medicines in FEMME yet.'}</p>}
        <button className="txt" onClick={() => (!ids.length ? onConditions() : meds.length ? (setPick(linked.map((x) => x.id)), open('meds')) : onMeds())}>{!ids.length ? 'Open conditions' : !meds.length ? 'Open medicines' : linked.length ? 'Change which ones' : 'Choose from my medicines'}</button></div>
      <div className="pcs"><h2>Sleep, mood and stress</h2><ul className="cdl">{row('s', 'Sleep and activity', monthly((data.month.sleep ?? 0) + (data.month.activity ?? 0), 'record'), onEvery)}{row('m', 'Mood, energy and stress', monthly(data.month['check-ins'], 'check-in'), onMind)}</ul></div>
      <div className="pcs"><button className="own" onClick={() => open('private')}><span className="lk"><Icon d={LOCK} size={22} /></span><span><b>Only for you</b><span className="s">Who can see your daily answers</span></span>{chev}</button></div>
      <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put your periods, symptoms and medicines in one summary you can show{native() ? '' : ' or print'}. You choose if your daily answers go in.</p><button onClick={doctor.start}>Make my summary</button></div></div>
      {data.reads.length ? <div className="pcs"><h2>Good to read</h2><ul className="cdl">{data.reads.map((r) => row(r.key, r.title, 'General information', () => read(r)))}</ul></div> : null}
      <p className="foot">These are your own words for each day. They are not a test and give no diagnosis. This page has not been checked by a doctor yet.</p>
    </>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, flip = (k) => setPick((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const inside = () => {
    if (sheet === 'help') return <><HelpNow resources={sp.help} /><p className="lab" style={{ fontWeight: 600 }}>If you want to talk to someone</p><p className="cdo">Tele-MANAS is India’s free mental health line. It is open day and night.</p><a className="pmt4" href="tel:14416">Call 14416</a></>;
    if (sheet === 'doc' || sheet === 'paper') return doctor.inside();
    if (sheet === 'cycle') { const list = daysOf(one, days); return <><p className="cdo"><b>{Q[2]}</b></p><ul className="pcf">{countOf(one, marksOf(one, days, ask)).map(([n, v]) => <li key={n}><span>{n}</span><b>{v}</b></li>)}</ul>{list.length ? <><p className="lab" style={{ fontWeight: 600 }}>Each day you wrote about</p><ul className="cdl">{list.map((d) => row(d.day, `${up(dayWord(d.day, today))}${one.weeks ? '' : `, day ${d.n}`}`, d.said, () => toDay(d.day)))}</ul></> : <p className="cdo">You have not written about any day here.</p>}{one.weeks ? null : <button className="txt" onClick={() => lead(onPeriods)}>Change my periods</button>}</>; }
    if (sheet === 'meds') return <><p className="cdo">Choose the ones you take for PMDD. Only you or your doctor can know this.</p><ul className="cdl">{meds.map((x) => { const on = pick.includes(x.id), other = x.conditionId && !ids.includes(x.conditionId); return <li key={x.id}><button aria-pressed={on} disabled={wait} onClick={() => flip(x.id)}><span><b>{x.name}</b><span className="s">{other ? 'Linked to another condition now. Choosing it moves it here.' : medWords(x)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>; })}</ul>{wrong}<div className="two"><button className="go" disabled={wait} onClick={saveMeds}>{busy === 'meds' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'private') return <><p className="cdo">Your five daily answers can be read only from your own account. Nobody you share records with can see them, and they are not in your timeline or Insights.</p><p className="cdo">They go in a summary only if you add them yourself.</p><p className="cdo">Symptoms, sleep and medicines are ordinary records. You can choose to share those.</p></>;
    return one?.body ? <>{paragraphs(one.body).map((t) => <p className="cdo" key={t}>{t}</p>)}{one.sources?.length ? <p className="cdo s">From: {one.sources.map((s) => s.title).join('. ')}.</p> : null}</> : err ? wrong : <p className="cdo" role="status">Opening…</p>;
  };
  const titles = { ...doctor.titles, help: 'Get help now', cycle: sheet === 'cycle' && one ? nameOf(one, today) : '', meds: 'Which are for PMDD?', private: 'Only for you', read: sheet === 'read' ? one?.title : '' };
  return (
    <Space sp={sp} root="pm1" name="PMDD" night={night} ready={failed ? 'failed' : off ? 'off' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={titles} inside={inside}
      off={<section className="c1" aria-label="Your PMDD space"><div className="pcs"><h2>A quiet place for the hard days</h2><p className="foot">Five short questions a day, laid on your cycle. Your answers are private: nobody else can see them.</p><div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>}>
      {data ? <><section className="c1" aria-label="Your day and your cycles">{daily()}{picture()}</section><section className="c2" aria-label="Your body, medicines and summary">{side()}</section></> : null}
    </Space>
  );
}
