'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/calendar.css';
import { api } from '../lib/api';
import { changedDays, dayLine, dayRows, estimates, facts, gap, lensesFor, many, marksOf, monthDays, monthOf, moodLine, noteFor, planChanges, readDay, say, spansOf, symptomLine, symptomList, tapDay, turn, usualLength, weekOf, weekStart, yearLine } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ICON as I } from '../lib/icons.js';
import { MOODS } from '../lib/moods.js';
import Cycles from './Cycles.jsx';
import Day from './Day.jsx';
import { ThemeButton, HelpNow, Icon, LIFEBUOY, Nav, helpResources, quiet } from './parts.jsx';

const DROP = 'M12 3.500c4 5 6 7.500 6 10.500a6 6 0 0 1-12 0c0-3 2-5.500 6-10.500z';
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], KEYS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const PETAL = (level) => 13 + (level ?? 0) * 5; // no strength given is drawn at the smallest size and named without one
const OLDEST = 60, SIX_MONTHS = 183;
const rowsOf = (reply) => (Array.isArray(reply) ? reply : reply?.data ?? null);
const yearOf = (day) => day.slice(0, 4);
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

const Small = ({ mood }) => (
  <span className="fc" style={{ background: mood.bg, borderColor: mood.bg }}>
    <svg viewBox="23 21 54 54" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }}>{mood.art.map((p, i) => <path key={i} d={p.d} fill={p.f} stroke={p.s} strokeWidth={p.w} opacity={p.o} />)}</svg>
  </span>
);

/** Calendar: what she recorded, day by day, with estimates always drawn and named as estimates. */
export default function Calendar({ onVisit, onDoctor, today, stage, cycle, due, pregnancyId, night, startEdit, startDay, covered, stamp, onClose, onLog, onSigns, onTrying, onMind, onEvery, onChanged, onSignedOut }) {
  const [years, setYears] = useState({}), [records, setRecords] = useState(null), [visits, setVisits] = useState([]), [birth, setBirth] = useState(null);
  const [failed, setFailed] = useState(''), [missing, setMissing] = useState(false), [withdrawn, setWithdrawn] = useState(false), [waiting, setWaiting] = useState(false);
  const [month, setMonth] = useState(monthOf(startDay ?? today)), [sel, setSel] = useState(startDay ?? today), [year, setYear] = useState(false), [lens, setLens] = useState(''), [sym, setSym] = useState('');
  const [edit, setEdit] = useState(null), [tip, setTip] = useState(''), [full, setFull] = useState(false), [past, setPast] = useState(false), [saving, setSaving] = useState(false), [sheet, setSheet] = useState(''), [help, setHelp] = useState([]), [toast, setToast] = useState('');
  const live = useRef(true), asked = useRef(new Set()), timer = useRef(0), from = useRef(null), box = useRef(null), grid = useRef(null), swipe = useRef(null), wantFocus = useRef(false), head = useRef(null), keys = useRef(new Map()), begun = useRef(false), scroll = useRef(null), fromDay = useRef(null), fromPast = useRef(null), afterDay = useRef('');

  // ---- her records, a year at a time
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const readYear = async (y) => {
    asked.current.add(y);
    try {
      const got = await api('GET', `/health/calendar?from=${y}-01-01&to=${y}-12-31`);
      if (!live.current) return null;
      setYears((all) => ({ ...all, [y]: got }));
      setWithdrawn(!!got.permissionWithdrawn);
      return got;
    } catch (error) { asked.current.delete(y); throw error; }
  };
  const load = async (again) => {
    if (!again) setFailed('');
    const first = [...new Set([yearOf(shift(today, -SIX_MONTHS)), yearOf(today), yearOf(shift(today, 60)), ...(startDay ? [yearOf(startDay)] : [])])], open = again ? [...new Set([...first, ...asked.current])] : first;
    try {
      const [cycles, , appointments, overview] = await Promise.all([api('GET', '/health/cycles'), Promise.all(open.map(readYear)), quiet(api('GET', '/health/appointments')), stage === 'POSTPARTUM' ? quiet(api('GET', '/health/postpartum/overview')) : null]);
      if (!live.current) return;
      setRecords(rowsOf(cycles) ?? []);
      setMissing(!appointments);
      setVisits((rowsOf(appointments) ?? []).filter((v) => v.status !== 'CANCELLED'));
      setBirth(overview?.birth?.endedOn ?? null);
    } catch (error) {
      if (lost(error)) return;
      if (again) tell('The calendar could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  /** After her period days change the server works out a new estimate in the background, so it is looked for a few times. */
  const lookAgain = async () => {
    setWaiting(true);
    for (const wait of [1500, 3000, 5000, 8000]) {
      await sleep(wait);
      if (!live.current) return;
      const state = await quiet(api('GET', '/health/cycle-predictions/status')).catch(() => null);
      if (state && !['RECALCULATING', 'WAITING'].includes(state.state)) break;
    }
    if (!live.current) return;
    await load(true);
    if (live.current) setWaiting(false);
    onChanged();
  };

  useEffect(() => {
    live.current = true;
    load();
    head.current?.focus({ preventScroll: true });
    // the phone's back button closes this screen, or what is open on it, instead of leaving FEMME
    window.history.pushState({ calendar: true }, '');
    const gone = () => leave.current();
    window.addEventListener('popstate', gone);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', gone); };
  }, []);
  const leave = useRef(null), then = useRef('');
  /** All the way out: to Today, or to another tab. */
  const out = (next) => { then.current = next; setTimeout(() => window.history.back(), 0); };
  leave.current = () => {
    if (covered || full || past) return; // Quick log, the full day or her cycles are on top and answers for itself
    if (saving || sheet || edit) { window.history.pushState({ calendar: true }, ''); if (sheet) shut(); else if (edit && !saving) stop(changedDays(marks, edit) ? 'Your changes were not saved.' : ''); } else onClose(then.current);
  };
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; load(true); } }, [stamp]);
  useEffect(() => {
    const y = yearOf(month);
    if (records && !asked.current.has(y)) readYear(y).catch((error) => { if (!lost(error)) tell(`${y} could not load. Try again in a moment.`); });
  }, [month, records]);
  useEffect(() => {
    const key = (e) => {
      if (!sheet) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href]')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet]);

  /** The full day closed: back to its button, on to marking period days, or all the way to Today. */
  const dayClosed = (home) => {
    setFull(false);
    const next = afterDay.current;
    afterDay.current = '';
    if (home) out(home); else if (next) setTimeout(start, 0); else setTimeout(() => fromDay.current?.focus({ preventScroll: true }), 0);
  };

  /** Her cycles closed: back to their button, to a day here, to marking period days, or all the way to Today. */
  const pastClosed = (next) => {
    setPast(false);
    if (next?.home) out(next.home);
    else if (next?.edit) setTimeout(() => { start(); setMonth(limit(monthOf(next.edit)) ?? monthOf(today)); }, 0);
    else if (next?.see) { setYear(false); setSel(next.see); setMonth(limit(monthOf(next.see)) ?? monthOf(today)); scroll.current?.scrollTo({ top: 0 }); setTimeout(() => head.current?.focus({ preventScroll: true }), 0); } else setTimeout(() => fromPast.current?.focus({ preventScroll: true }), 0);
  };

  // ---- small things
  const tell = (words) => { clearTimeout(timer.current); setToast(words); timer.current = setTimeout(() => live.current && setToast(''), 4500); };
  const open = (k) => { if (!sheet) from.current = document.activeElement; setToast(''); setSheet(k); helpResources().then((r) => live.current && setHelp(r)); };
  const shut = () => { setSheet(''); setTimeout(() => from.current?.focus?.({ preventScroll: true }), 0); };
  const soon = (what) => tell(`${what} is not built yet. It is coming soon.`);
  const limit = (m) => (m < `${Number(yearOf(today)) - OLDEST}-01-01` || m > turn(monthOf(today), 12) ? null : m);
  const move = (n) => { const next = limit(turn(month, year ? n * 12 : n)); if (next) { setMonth(next); if (!year && !edit && next === monthOf(today) && monthOf(sel) !== next) setSel(today); } else if (year && n > 0) setMonth(monthOf(today)); };
  const home = () => { setMonth(monthOf(today)); setSel(today); setYear(false); scroll.current?.scrollTo({ top: 0 }); };

  // ---- everything worked out from her records
  const days = useMemo(() => new Map(Object.values(years).flatMap((y) => y.days).map((d) => [d.date, readDay(d)])), [years]);
  const spans = useMemo(() => spansOf(records ?? [], days), [records, days]), marks = useMemo(() => marksOf(spans), [spans]);
  const est = useMemo(() => estimates({ days, cycle: waiting && !Object.values(years).some((y) => y.days.some((d) => d.estimated.length)) ? null : cycle, today }), [days, cycle, today, waiting]);
  const usual = useMemo(() => usualLength(spans), [spans]);
  const lenses = lensesFor({ stage, cycle, due }), view = lenses.some(([k]) => k === lens) ? lens : lenses[0][0];
  const y = yearOf(month), last = shift(turn(month, 1), -1), ready = !!years[y];
  const symptoms = useMemo(() => (year ? symptomList(days, `${y}-01-01`, `${y}-12-31`) : symptomList(days, shift(today, -SIX_MONTHS), today)), [days, year, y, today]), picked = symptoms.find((s) => s.key === sym) ?? symptoms[0];
  const shown = edit ?? marks, needed = cycle?.firstEstimate?.periodDatesStillNeeded ?? 0;

  // ---- marking period days
  const start = () => { setEdit(new Set(marks)); setYear(false); setToast(''); setTip(''); scroll.current?.scrollTo({ top: 0 }); setTimeout(() => head.current?.focus({ preventScroll: true }), 0); };
  const stop = (words) => { setEdit(null); setTip(''); keys.current.clear(); if (words) tell(words); setTimeout(() => head.current?.focus({ preventScroll: true }), 0); };
  useEffect(() => { if (records && startEdit && !begun.current) { begun.current = true; start(); } }, [records]);
  const mark = (day) => {
    const { marks: next, filled } = tapDay(edit, day, usual ?? 5, today);
    setEdit(next);
    setTip(filled > 1 ? `${filled} days filled in${usual ? ', your usual length' : ' to start you off'}. Tap any day to change it.` : '');
  };
  const plan = useMemo(() => (edit ? planChanges(spans, edit) : null), [edit, spans]);
  const save = async () => {
    if (saving || !plan) return;
    const work = plan.add.length + plan.change.length + plan.remove.length;
    if (!work) return stop('');
    setSaving(true);
    let urgent = false, done = 0;
    try {
      for (const { record, ...part } of plan.change) { const saved = await api('PATCH', `/health/cycles/${record.id}`, { ...part, expectedRevision: record.revision }); done += 1; urgent ||= !!saved.safety?.matches?.length; }
      for (const body of plan.add) {
        // the same period sent again after a lost answer is not saved twice
        const id = `${body.periodStart}/${body.periodEnd}`;
        if (!keys.current.has(id)) keys.current.set(id, crypto.randomUUID());
        const saved = await api('POST', '/health/cycles', body, keys.current.get(id)); done += 1; urgent ||= !!saved.safety?.matches?.length;
      }
      for (const record of plan.remove) { await api('DELETE', `/health/cycles/${record.id}`); done += 1; }
      if (!live.current) return;
      await load(true);
      if (!live.current) return;
      stop('Your period days are saved.');
      if (cycle) lookAgain(); else onChanged();
      if (urgent) open('help');
    } catch (error) {
      if (lost(error)) return;
      const cycles = await quiet(api('GET', '/health/cycles')).catch(() => null);
      if (!live.current) return;
      if (rowsOf(cycles)) setRecords(rowsOf(cycles));
      if (done) onChanged();
      tell(error.status === 409 ? 'Something changed since you opened this. Please check the days and save again.' : `${done ? 'Only some of your changes saved.' : 'That didn’t save.'} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'} Your marks are still here.`);
    } finally { if (live.current) setSaving(false); }
  };

  // ---- moving with the keyboard
  const cells = monthDays(month), spot = cells.includes(sel) ? sel : cells.includes(today) ? today : cells[0];
  const press = (e) => {
    const step = KEYS[e.key], day = e.target.closest?.('[data-day]')?.dataset.day;
    if (!step || !day) return;
    const next = shift(day, step);
    if (edit && next > today) return;
    if (!limit(monthOf(next))) return;
    e.preventDefault();
    wantFocus.current = true;
    setSel(next); setMonth(monthOf(next));
  };
  useEffect(() => { if (wantFocus.current) { wantFocus.current = false; grid.current?.querySelector(`[data-day="${sel}"]`)?.focus(); } }, [sel, month]);
  const up = (e) => { const a = swipe.current; swipe.current = null; if (a && Math.abs(e.clientX - a[0]) > 60 && Math.abs(e.clientY - a[1]) < 50) move(e.clientX < a[0] ? 1 : -1); };

  // ---- one day on the month
  const big = !edit && view !== 'cycle' && view !== 'weeks';
  const cell = (day) => {
    const info = days.get(day), future = day > today, isPeriod = shown.has(day), week = view === 'weeks' && !edit ? weekOf(day, due) : null, here = week !== null && week === weekOf(today, due);
    const kind = isPeriod ? 'per' : edit ? '' : est.next.has(day) && view !== 'weeks' ? 'est' : view === 'cycle' && est.fertile.has(day) ? 'fert' : here ? 'week' : '';
    const same = (d) => (kind === 'per' ? shown.has(d) : kind === 'est' ? est.next.has(d) && !shown.has(d) : kind === 'fert' ? est.fertile.has(d) && !shown.has(d) && !est.next.has(d) : weekOf(d, due) === week);
    const on = !edit && day === sel, visit = !edit && ['cycle', 'weeks', 'bleeding', 'flushes'].includes(view) && visits.some((v) => v.day === day), tag = !edit && view === 'weeks' ? weekStart(day, due) : null;
    const hit = view === 'symptoms' && picked ? info?.symptoms.get(picked.key) : null, small = !edit && (view === 'cycle' || view === 'weeks') && info && [...info.symptoms.values()].length > 0;
    const label = `${say.long(day)}${edit ? `${day === today ? ', today' : ''}${isPeriod ? ', period day' : ', not marked'}` : facts({ day, today, info, marks, spans, est, visits, moods: MOODS, due, birth }).map((x) => `, ${x}`).join('')}`;
    return (
      <button key={day} type="button" data-day={day} className={`d${on ? ' sel' : ''}${day === today ? ' now' : ''}${future ? ' fut' : ''}${isPeriod ? ' isper' : ''}`} aria-label={label} aria-pressed={edit ? isPeriod : on} aria-current={day === today ? 'date' : undefined} tabIndex={day === spot ? 0 : -1} disabled={!!edit && (future || saving)} onClick={() => { setSel(day); if (edit) mark(day); }}>
        {kind ? <span className={`band ${kind}${same(shift(day, -1)) ? '' : ' a'}${same(shift(day, 1)) ? '' : ' z'}`} /> : null}
        {!edit && view === 'cycle' && day === est.ovulation ? <span className="ovu" /> : null}
        <span className="nm">{Number(day.slice(8))}</span>
        <span className="gl">
          {!edit && view === 'mood' && info && info.mood !== null ? <Small mood={MOODS[info.mood]} /> : null}
          {!edit && hit ? <i className="leaf" style={{ width: PETAL(hit.level), height: PETAL(hit.level) }} /> : null}
          {!edit && (view === 'bleeding' || (view === 'cycle' && !isPeriod)) && info && info.flow !== null ? <svg width={view === 'cycle' ? 13 : 12 + info.flow * 4} height={view === 'cycle' ? 13 : 12 + info.flow * 4} viewBox="5 3 14 18" fill="var(--wine)" aria-hidden="true"><path d={DROP} /></svg> : null}
          {!edit && view === 'flushes' && info?.flushes ? <span className={`fl f${Math.min(3, info.flushes)}`}>{info.flushes}</span> : null}
          {tag ? <span className="tagw">wk {tag}</span> : null}
          {small ? <i className="leaf" /> : null}
          {visit ? <span className="vis" /> : null}
          {!edit && view === 'bleeding' && day === birth ? <span className="tagw">Birth</span> : null}
          {!edit && view === 'weeks' && day === due ? <span className="tagw">Due</span> : null}
        </span>
      </button>
    );
  };

  const mini = (first) => {
    const own = spans.filter((s) => monthOf(s.start) === first), pad = new Date(`${first}T00:00:00Z`).getUTCDay();
    return (
      <button key={first} type="button" className={`mini${first === monthOf(today) ? ' here' : ''}`} aria-label={`${say.monthYear(first)}${own.length ? `, period started ${own.map((s) => say.date(s.start)).join(' and ')}` : ', no period logged'}`} onClick={() => { setMonth(limit(first) ?? monthOf(today)); setYear(false); }}>
        <b>{say.short(first)}</b>
        <span className="mc" aria-hidden="true">
          {Array.from({ length: pad }, (_, i) => <i key={i} />)}
          {monthDays(first).map((d) => {
            const info = days.get(d), per = marks.has(d);
            if (view === 'mood') return info && info.mood !== null ? <i key={d} className="m" style={{ backgroundColor: MOODS[info.mood].bg }} /> : <i key={d} className={d > today ? 'q' : 'o'} />;
            if (view === 'symptoms') { const hit = picked && info?.symptoms.has(picked.key); return <i key={d} className={`${per ? 'l' : ''}${hit ? ' s' : ''}` || (d > today ? 'q' : 'o')} />; }
            const marked = view === 'flushes' ? info?.flushes : view === 'bleeding' ? info?.flow != null : false;
            return <i key={d} className={per ? 'p' : marked ? 's' : est.next.has(d) && view === 'cycle' ? 'e' : view === 'weeks' && (d === due) ? 'b' : view === 'bleeding' && d === birth ? 'b' : view === 'weeks' && weekOf(d, due) !== null ? 'w' : d > today ? 'q' : 'o'} />;
          })}
        </span>
      </button>
    );
  };

  // ---- the words around it
  const months = Array.from({ length: 12 }, (_, i) => turn(`${y}-01-01`, i)), inView = (set) => cells.some((d) => set.has(d));
  const per = ['per', 'Period'], line = ['ln', 'Period'], visitKey = ['vs', 'Visit'];
  const anyVisit = visits.some((v) => monthOf(v.day) === month), symptomHere = cells.some((d) => days.get(d)?.symptoms.size);
  const legend = view === 'mood' ? (year ? MOODS.map((m) => ['', m.label, m.bg]) : inView(marks) ? [line] : [])
    : view === 'symptoms' ? [picked && ['pt', year ? picked.name : 'Bigger is stronger'], marks.size && line]
      : year ? [marks.size && per, view === 'cycle' && [...est.next].some((d) => yearOf(d) === y) && ['est', 'May start'], view === 'flushes' && ['pt', 'Hot flushes'], view === 'bleeding' && ['pt', 'Bleeding'], view === 'weeks' && ['week', 'Pregnancy']]
        : [view === 'flushes' && ['fl f2', 'Hot flushes that day'], view === 'bleeding' && ['dr', 'Bigger is heavier'], inView(shown) && (big ? line : per), view !== 'weeks' && inView(est.next) && ['est', 'May start'], view === 'cycle' && inView(est.fertile) && ['fert', 'Fertile, estimate'], view === 'weeks' && month === monthOf(today) && ['week', 'This week'], !big && symptomHere && ['pt', 'Symptom'], anyVisit && visitKey];
  const words = view === 'mood' ? (moodLine(days, year ? `${y}-01-01` : month, year ? `${y}-12-31` : last, year ? y : say.month(month)) || (year ? `No moods logged in ${y}.` : `No moods logged in ${say.month(month)} yet. Your faces will show here, one for each day.`))
    : view === 'symptoms' ? (picked ? symptomLine(picked, marks, year ? `in ${y}` : 'in the last 6 months') : year ? `No symptoms logged in ${y}.` : 'No symptoms logged in the last 6 months. They will bloom here as you log them.')
      : year && view === 'cycle' ? yearLine(spans, y, !!cycle) : '';
  const info = days.get(sel), away = gap(today, sel), rows = dayRows({ info, moods: MOODS }), own = visits.filter((v) => v.day === sel), sub = dayLine({ day: sel, today, stage, spans, est, info, due, birth, cycling: !!cycle });
  const note = noteFor({ stage, cycle, due, est, waiting, withdrawn }), changed = edit ? changedDays(marks, edit) : 0, removed = plan?.remove.length ?? 0;
  const inert = covered || sheet || full || past ? { inert: true } : {}, atHome = month === monthOf(today);
  const next = !!limit(turn(month, 1)), nextYear = Number(y) <= Number(yearOf(today)) && !!limit(`${Number(y) + 1}-01-01`);

  const tab = (i, label) => {
    if (edit) return tell('Save or cancel your period days first.');
    if (i === 0 || i === 3 || i === 4) return out(['home', '', '', 'insights', 'ai'][i]);
    if (i === 1) return home();
    if (i === 2) return onLog(today);
    return soon(label);
  };
  if (!records) {
    return (
      <div className={`fm cal${night ? ' night' : ''}`}>
        {failed ? <main className="wait" role="alert"><h1>Calendar didn’t open</h1><p>{failed}</p><button className="go" onClick={() => load()}>Try again</button><button className="txt" onClick={() => window.history.back()}>Back to Today</button></main> : <main className="wait" role="status"><span className="bud" aria-hidden="true" /><p>Opening your calendar</p></main>}
      </div>
    );
  }
  return (
    <>
    <div className={`fm cal${night ? ' night' : ''}${edit ? ' editing' : ''}`}>
      <main className="scroll" ref={scroll} {...inert}>
        <header className="top">
          <h1 tabIndex={-1} ref={head}>{edit ? 'Your period days' : 'Calendar'}</h1>
          {edit ? null : <button className="yr" onClick={() => setYear(!year)}>{year ? 'Month' : 'Year'}</button>}
          <button className="help" onClick={() => open('help')}><Icon d={LIFEBUOY} size={20} width={2} />Help</button><ThemeButton />
        </header>
        <section className="month" aria-label={year ? 'Year' : 'Month'}>
          {edit ? <p className="tip" role="status">{tip || 'Tap the first day of a period. Tap a marked day to clear it.'}</p> : <div className="seg" role="group" aria-label="Show on the calendar">{lenses.map(([k, label]) => <button key={k} aria-pressed={k === view} onClick={() => setLens(k)}>{label}</button>)}</div>}
          {!edit && view === 'symptoms' && symptoms.length ? <div className="chips" role="group" aria-label="Symptom">{symptoms.map((s) => <button key={s.key} className="chip" aria-pressed={s === picked} onClick={() => setSym(s.key)}>{s.name}</button>)}</div> : null}
          <div className="mhead">
            <button className="icon" aria-label={year ? 'Previous year' : 'Previous month'} onClick={() => move(-1)}><Icon d="M15 5l-7 7 7 7" width={2} /></button>
            <h2 aria-live="polite">{year ? y : say.monthYear(month)}</h2>
            <button className="icon" aria-label={year ? 'Next year' : 'Next month'} disabled={year ? !nextYear : !next} onClick={() => move(1)}><Icon d="M9 5l7 7-7 7" width={2} /></button>
            {!edit && (year ? y !== yearOf(today) : !atHome) ? <button className="txt" onClick={() => { setMonth(monthOf(today)); setSel(today); }}>Today</button> : null}
          </div>
          {year ? <div className="year">{months.map(mini)}</div> : (
            <>
              <div className="wd" aria-hidden="true">{WEEK.map((d) => <span key={d}>{d}</span>)}</div>
              <div className={`grid${big ? ' big' : ''}`} ref={grid} role="group" aria-label={say.monthYear(month)} onKeyDown={press} onPointerDown={(e) => { swipe.current = [e.clientX, e.clientY]; }} onPointerUp={up} onPointerCancel={() => { swipe.current = null; }}>
                {Array.from({ length: new Date(`${month}T00:00:00Z`).getUTCDay() }, (_, i) => <span key={i} />)}
                {cells.map(cell)}
              </div>
            </>
          )}
          {!ready ? <p className="count" role="status">Opening {y}…</p> : !edit && words ? <p className="count" aria-live="polite">{words}</p> : null}
          {edit ? null : <ul className="legend" aria-label="What the marks mean">{legend.filter(Boolean).map(([k, label, bg]) => <li key={label}><i className={`key ${k}`} style={bg ? { backgroundColor: bg } : undefined} aria-hidden="true" />{label}</li>)}</ul>}
        </section>
        {edit || year ? null : (
          <section className="day" aria-label="The day you chose">
            {needed > 0 ? <div className="panel" style={{ marginBottom: 22 }}><h2>Add {many(needed, 'past period')}</h2><p>Mark roughly when {needed === 1 ? 'it was' : 'they were'}. Then FEMME can use your own history for a better estimate.</p><button className="pgo" style={{ margin: '14px 0 8px' }} onClick={start}>Mark them on the calendar</button></div> : null}
            <div aria-live="polite">
              <div className="dt"><h2>{say.long(sel)}</h2><span>{away === 0 ? 'Today' : away === 1 ? 'Tomorrow' : away === -1 ? 'Yesterday' : ''}</span></div>
              {sub ? <p style={{ marginTop: 5 }}>{sub}</p> : null}
              {rows.length || own.length ? (
                <ul>
                  {own.map((v) => <li className="row" key={v.id}><Icon d={I.visit} size={26} width={1.7} /><div className="rt"><b>{v.title || 'Visit'}</b><span>{[v.startTime, v.status === 'ATTENDED' ? 'You went' : away > 1 ? `In ${many(away, 'day')}` : 'Visit'].filter(Boolean).join(', ')}</span></div><button className="small" aria-label={`${away >= 0 ? 'Prepare' : 'Open'}: ${v.title || 'visit'}`} onClick={() => onVisit({ id: v.id })}>{away >= 0 ? 'Prepare' : 'Open'}</button></li>)}
                  {rows.map(([icon, a, b]) => <li className="row" key={a}><Icon d={I[icon]} size={26} width={1.7} /><div className="rt"><b>{a}</b><span>{b}</span></div></li>)}
                </ul>
              ) : away <= 0 && ready ? <p style={{ color: 'var(--soft)', marginTop: 8 }}>No mood, symptom or bleeding logged {away === 0 ? 'yet today' : 'for this day'}.</p> : null}
            </div>
            <div className="btns">
              {away <= 0 ? <button className="go" onClick={() => onLog(sel)}>Add to this day</button> : <button className="go" onClick={() => onVisit({ add: true, day: sel })}>Add a visit</button>}
              {ready ? <button className="go2" ref={fromDay} onClick={() => { setToast(''); setFull(true); }}>See the day</button> : null}
            </div>
          </section>
        )}
        {edit ? null : (
          <section className="more" aria-label="About this calendar">
            {missing ? <p role="status">Your visits could not load. <button className="txt" onClick={() => load(true)}>Try again</button></p> : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}><button className="small" onClick={start}>{cycle ? 'Edit period days' : 'Add or fix period days'}</button><button className="small" ref={fromPast} onClick={() => { setToast(''); setPast(true); }}>Your cycles over time</button><button className="small" onClick={() => { setToast(''); onSigns(sel); }}>Fertility signs</button><button className="small" onClick={() => { setToast(''); onMind(sel, 'back'); }}>Moods and journal</button><button className="small" onClick={() => { setToast(''); onEvery(sel, 'back'); }}>Sleep, water, food and activity</button>{!stage || ['TRACKING', 'CONCEIVING', 'PREGNANCY_ENDED', 'UNSET'].includes(stage) ? <button className="small" onClick={() => { setToast(''); onTrying(); }}>{stage === 'CONCEIVING' ? 'Trying to conceive' : 'Planning a pregnancy?'}</button> : null}</div>
            <p role={waiting ? 'status' : undefined}>{note}</p>
          </section>
        )}
      </main>
      <Nav hidden={inert} at={1} rail={!!edit} onTab={tab} />
      {edit ? (
        <div className="tray" {...inert}>
          <div className="st" role="status"><b>{saving ? 'Saving…' : changed ? `${many(changed, 'day')} changed` : 'No changes yet'}</b>{removed ? <span>{many(removed, 'period')} will be removed</span> : null}</div>
          <button className="txt" disabled={saving} onClick={() => stop('')}>Cancel</button>
          <button className="go" disabled={saving} onClick={save}>{changed ? 'Save' : 'Done'}</button>
        </div>
      ) : null}
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Get help now" ref={box}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>Get help now</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d="M6 6l12 12M18 6L6 18" width={2} /></button></div>
            <HelpNow resources={help} />
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
    {past ? <Cycles onVisit={onVisit} onDoctor={onDoctor} today={today} stage={stage} due={due} birth={birth} night={night} covered={covered} stamp={stamp} onLog={() => onLog(today)} onClose={pastClosed} onSignedOut={onSignedOut} /> : null}
    {full ? <Day onVisit={onVisit} onMind={() => onMind(sel)} onEvery={() => onEvery(sel)} day={sel} today={today} stage={stage} cycle={cycle} due={due} birth={birth} spans={spans} est={est} days={days} visits={visits} pregnancyId={pregnancyId} night={night} covered={covered} stamp={stamp} onDay={(d) => { setSel(d); setMonth(monthOf(d)); }} onLog={onLog} onPeriods={() => { afterDay.current = 'edit'; window.history.back(); }} onChanged={() => { if (live.current) load(true); onChanged(); }} onFail={(words) => live.current && tell(words)} onClose={dayClosed} onSignedOut={onSignedOut} /> : null}
    </>
  );
}
