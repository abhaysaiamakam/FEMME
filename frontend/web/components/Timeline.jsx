'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/timeline.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { pastOf, sourceOf } from '../lib/daybook.js';
import { ICON as I } from '../lib/icons.js';
import { VIEWS, askOf, filterWords, placeOf, rowsOf, shelvesOf, symptomsOf, whenWords, wordsOf } from '../lib/timeline.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const PATH = '/health/timeline', LEADS = { conditions: 'Open Conditions', history: 'Open Health history', meds: 'Open Medicines', docs: 'Open Documents', labs: 'See it over time' }, NONE = {};

/** Her whole history as one line, newest first. It only shows her records: to change one she opens it. */
export default function Timeline({ today, night, covered, stamp, onOpen, onDay, onLog, onChanged, onClose, onSignedOut }) {
  const [view, setView] = useState('big'), [filter, setFilter] = useState(NONE), [data, setData] = useState(null), [failed, setFailed] = useState(''), [more, setMore] = useState(''), [draft, setDraft] = useState(NONE), [picks, setPicks] = useState(null), [past, setPast] = useState(null);
  const turnNo = useRef(0), end = useRef(null), next = useRef(null);
  const read = async (quietly, v = view, f = filter) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    setMore('');
    try {
      const [got, loose] = await Promise.all([api('GET', `${PATH}?${askOf(v, f)}`), f.from || f.to ? null : quiet(api('GET', `${PATH}/undated?${askOf(v, f)}`))]);
      // read again as far down as she had come, so that coming back leaves her where she was
      while (quietly && got.pageInfo.nextCursor && got.data.length < (data?.items.length ?? 0) && me === turnNo.current) { const older = await api('GET', `${PATH}?${askOf(v, f, got.pageInfo.nextCursor)}`); got.data.push(...older.data); got.pageInfo = older.pageInfo; }
      if (sp.live.current && me === turnNo.current) setData({ items: got.data, cursor: got.pageInfo.nextCursor, loose: loose?.data ?? [], undated: got.undatedCount });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const load = (quietly) => read(quietly);
  const sp = useSpace({ covered, stamp, load, up: NONE, onChanged, onLog, onClose, onSignedOut }), { open, shut, lead, setErr, err, one, sheet } = sp;

  // ---- older ones are read as she comes near them
  next.current = async () => {
    if (!data?.cursor || more === 'busy') return;
    const me = turnNo.current; setMore('busy');
    try {
      const got = await api('GET', `${PATH}?${askOf(view, filter, data.cursor)}`);
      if (!sp.live.current || me !== turnNo.current) return;
      setData((d) => { const had = new Set(d.items.map((x) => x.id)); return { ...d, items: [...d.items, ...got.data.filter((x) => !had.has(x.id))], cursor: got.pageInfo.nextCursor }; }); setMore('');
    } catch (error) { if (!sp.lost(error) && me === turnNo.current) setMore('failed'); }
  };
  useEffect(() => {
    if (!data?.cursor || !end.current || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver((all) => { if (all.some((x) => x.isIntersecting) && !more) next.current(); }, { rootMargin: '700px 0px' });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [data, more]);

  // ---- what is on show
  const only = filter.condition || filter.symptom, said = filterWords(filter), shelves = useMemo(() => shelvesOf(data?.items ?? [], today, !!data?.cursor), [data, today]), loose = useMemo(() => rowsOf(data?.loose ?? []), [data]);
  const show = (v) => { if (v === view && !only) return; const f = only ? { ...filter, condition: undefined, symptom: undefined } : filter; setView(v); setFilter(f); read(false, v, f); };
  const narrow = async () => { setDraft(filter); setErr(''); open('find'); if (picks) return; try { const [conditions, symptoms] = await Promise.all([quiet(api('GET', '/health/conditions')), quiet(api('GET', '/health/symptoms'))]); if (sp.live.current) setPicks({ conditions: (conditions ?? []).filter((c) => !c.duplicateOfId), symptoms: symptomsOf(symptoms ?? []) }); } catch (error) { sp.lost(error); } };
  const apply = (f) => { if (f.from && f.to && f.from > f.to) return setErr('The first day is after the last one.'); shut(); setFilter(f); read(false, view, f); };
  const see = (row) => { setPast(null); open('one', row); };
  const before = async (x) => { setErr(''); try { const got = await api('GET', `/health/records/${x.history.recordType}/${x.history.recordId}/revisions`); if (sp.live.current) setPast({ id: x.id, lines: pastOf({ recordType: x.history.recordType, revisions: got.revisions ?? got.data ?? [] }, today) }); } catch (error) { if (!sp.lost(error)) setErr(sp.words(error, 'That didn’t open.')); } };

  const row = (r) => <li key={r.key} className={r.small ? 'sm' : 'bg'}><button onClick={() => see(r)}><span className="tmi" aria-hidden="true">{r.small ? null : <Icon d={I[r.icon]} size={22} />}</span><span><b>{r.name}</b>{r.detail ? <span className="s">{r.detail}</span> : null}{r.items.every((x) => x.dateMatch === 'POSSIBLE' && /MONTH|YEAR/.test(x.datePrecision)) ? <span className="s">May be in this time: only a part of its date is known</span> : null}</span></button></li>;
  const views = <div className="chips tmv" role="group" aria-label="What to show">{VIEWS.map(([k, n]) => <button key={k} className="chip" aria-pressed={!only && view === k} onClick={() => show(k)}>{n}</button>)}</div>;
  const line = () => (
    <div className="tml">
      {shelves.map((m) => <section key={m.key} aria-label={`${m.title} ${m.year}`} className={m.key === 'next' ? 'nx' : ''}><h2>{m.title}{m.year ? <span> {m.year}</span> : null}</h2>
        {m.days.map((d) => <div className={`tmd${d.day === today ? ' now' : ''}`} key={d.day}><p className="tmw">{d.exact ? <><b>{d.name}</b><span>{d.day === today ? 'Today' : d.week.slice(0, 3)}</span>{m.key === 'next' ? <span>{whenWords(d.day, today).split(' ')[2]?.slice(0, 3)}</span> : null}</> : <span className="ls">{d.loose}</span>}</p><ul>{d.rows.map(row)}</ul></div>)}</section>)}
      {data.cursor ? <div ref={end} className="tme">{more === 'failed' ? <><p>Older ones could not be read just now.</p><button className="ln" onClick={() => { setMore(''); next.current(); }}>Try again</button></> : <button className="ln" disabled={more === 'busy'} onClick={() => next.current()}>{more === 'busy' ? 'Reading older ones…' : 'Show older ones'}</button>}</div> : shelves.length ? <p className="tme foot">{said ? 'That is all of it.' : 'This is where your history begins. Older things can be added in Health history.'}</p> : null}
      {loose.length && !data.cursor ? <section aria-label="Without a date"><h2>Without a date</h2><div className="tmd"><p className="tmw" /><ul>{loose.map(row)}</ul></div>{data.undated > data.loose.length ? <p className="foot">{many(data.undated - data.loose.length, 'more')} without a date {data.undated - data.loose.length === 1 ? 'is' : 'are'} not shown here.</p> : null}</section> : null}
    </div>
  );
  const bare = said || view !== 'big' ? <section className="pcs tm0"><h2>Nothing here{said ? ` for ${said}` : ' yet'}</h2><p className="cdo">{said ? 'Try a longer time, or something else.' : 'What you log or add shows here on its own.'}</p>{said ? <button className="ln" onClick={() => apply(NONE)}>Show everything again</button> : <button className="add1" onClick={onLog}>Log something</button>}</section>
    : <section className="pcs tm0"><svg viewBox="0 0 120 150" aria-hidden="true"><path d="M60 146V22" /><circle cx="60" cy="24" r="9" /><circle cx="60" cy="74" r="7" /><circle cx="60" cy="120" r="5" /></svg><h2>Your history starts here</h2><p className="cdo">Periods, reports, medicines, visits and anything you log will come together on one line, in order. You never need to enter it twice.</p><button className="add1" onClick={onLog}>Log something</button><button className="txt" onClick={() => onOpen('history')}>Add something from the past</button></section>;
  const page = (
    <><div className="tms"><p className="tmh">Everything you recorded, in order. Newest first.</p>{views}<div className="tmf"><button className="ln" onClick={narrow}><Icon d="M4 7h16M7 12h10M10 17h4" size={20} width={2.2} />{said ? 'Change' : 'Choose a time or condition'}</button>{said ? <p><b>{up(said)}</b><button className="txt" onClick={() => apply(NONE)}>Clear</button></p> : null}</div></div>
      {!data ? <p className="cdo tmo" role="status">Reading your history…</p> : shelves.length || loose.length ? line() : bare}</>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, chip = (k, v, name) => { const on = (draft[k]?.id ?? draft[k]?.code) === (v.id ?? v.code); return <button key={name + (v.id ?? v.code)} className="chip" aria-pressed={on} onClick={() => setDraft({ ...draft, condition: undefined, symptom: undefined, ...(on ? {} : { [k]: v }) })}>{name}</button>; };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'find') return <>
      {picks?.conditions.length ? <><p className="lab">One of your conditions</p><div className="chips" role="group" aria-label="One of your conditions">{picks.conditions.map((c) => chip('condition', { id: c.id, name: c.name }, c.name))}</div></> : null}
      {picks?.symptoms.length ? <><p className="lab">One symptom</p><div className="chips" role="group" aria-label="One symptom">{picks.symptoms.map((s) => chip('symptom', { code: s.code, name: s.name }, s.name))}</div></> : null}
      {!picks ? <p className="cdo s" role="status">Reading your conditions and symptoms…</p> : null}
      <div className="tmr"><label className="cdf">From<input className="inp" type="date" value={draft.from ?? ''} onChange={(e) => { setErr(''); setDraft({ ...draft, from: e.target.value }); }} /></label><label className="cdf">To<input className="inp" type="date" value={draft.to ?? ''} onChange={(e) => { setErr(''); setDraft({ ...draft, to: e.target.value }); }} /></label></div>
      <button className="sws" role="switch" aria-checked={!!draft.guesses} onClick={() => setDraft({ ...draft, guesses: !draft.guesses })}><span><b>Show FEMME’s estimates too</b><span className="s">Such as when a period may start. They are marked. You see them under Everything and Periods.</span></span><span className="sk" aria-hidden="true" /></button>
      {wrong}<div className="two"><button className="go" onClick={() => apply(draft)}>Show</button>{filterWords(draft) ? <button className="ln" onClick={() => apply(NONE)}>Clear all</button> : null}</div></>;
    const x = one.items[0], day = placeOf(x), whole = day.length === 10 && day <= today, sources = [...new Set(one.items.map((y) => sourceOf(y.provenance)))], edited = one.items.filter((y) => y.revision?.edited && y.history), copies = one.items.reduce((n, y) => n + (y.relationships?.setAsideDuplicateIds?.length ?? 0), 0);
    const changes = edited.map((y) => (past?.id === y.id ? <ul key={y.id} className="pcf">{past.lines.map((t, i) => <li key={i}><span>{t}</span></li>)}</ul> : <button key={y.id} className="txt" onClick={() => before(y)}>What {edited.length > 1 ? `“${wordsOf(y).name}”` : 'it'} said before you changed it</button>));
    return <><p className="cdo">{day ? up(whenWords(day, today)) : 'No date was given'}{one.detail && one.items.length === 1 ? `. ${one.detail}` : ''}</p>
      {one.items.length > 1 ? <ul className="pcf tmp">{one.items.map((y) => { const w = wordsOf(y); return <li key={y.id}><span>{w.name}</span><b>{w.detail}</b></li>; })}</ul> : null}
      <p className="cdo s">{one.guess ? 'Worked out by FEMME from your earlier periods. It is not a record of something that happened.' : sources.join('. ')}{one.guess ? '' : '.'}{x.dateBasis === 'RECORDED_AT' && !one.guess ? ' Shown on the day you added it, because it has no date of its own.' : ''}{copies ? ` ${many(copies, 'copy', 'copies')} of this ${copies === 1 ? 'was' : 'were'} put aside.` : ''}</p>
      {edited.length > 2 ? <details className="tmx"><summary>Changes you made to {edited.length} of them</summary>{changes}</details> : changes}
      {wrong}<div className="two tmg">{one.to ? <button className="go" onClick={() => lead(() => onOpen(one.to))}>{LEADS[one.to]}</button> : null}{whole ? <button className={one.to ? 'ln' : 'go'} onClick={() => lead(() => onDay(day))}>See the whole day</button> : null}</div></>;
  };
  return <Space sp={sp} root="tm1" name="Timeline" night={night} ready={failed ? 'failed' : 'open'} failed={failed} onRetry={() => load()} titles={{ find: 'What are you looking for?', one: one?.name ?? '' }} inside={inside}>{page}</Space>;
}
const up = (t) => t.replace(/^./, (c) => c.toUpperCase());
