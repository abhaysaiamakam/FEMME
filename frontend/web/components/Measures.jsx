'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/measures.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { hhmm, instant } from '../lib/everyday.js';
import { ICON as I } from '../lib/icons.js';
import { KINDS, ORDER, SPANS, chartOf, chartWords, convert, dayWord, farOff, metaFor, nearest, nudge, numberOf, problem, readingsOf, retype, shown, spark, startSpan, tagCode, tagOf, tagsOf, typed, unitWord, whenWords, wordOf, wordsOf } from '../lib/measures.js';
import { unitFor } from '../lib/units.js';
import { ThemeButton, HelpNow, Icon, Nav, guidance, helpResources } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
const PATH = '/health/measurements', ALL = ['bp', ...ORDER], few = 10;
const Plus = () => <Icon d={I.plus} size={22} width={2.2} />;
const Note = () => <p className="foot" style={{ marginTop: 14 }}>FEMME keeps these numbers for you. It does not say if one is high or low. Your doctor or midwife can tell you what is right for you.</p>;
const rowsOf = (kind, saved) => (kind === 'bp' ? [saved.systolic, saved.diastolic] : [saved]);

/** Blood pressure, weight, glucose, temperature, pulse and height: what she measured, over time. It lies over whatever opened it. */
export default function Measures({ today, night, covered, stamp, start = '', only = '', at = 0, onLog, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [view, setView] = useState(only), [span, setSpan] = useState({}), [sel, setSel] = useState(null), [long, setLong] = useState(few);
  const [sheet, setSheet] = useState(''), [form, setForm] = useState(null), [sure, setSure] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]), [warn, setWarn] = useState(null), [more, setMore] = useState('');
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), reading = useRef(false), page = useRef(null), gone = useRef(new Set());
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her readings
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const all = await Promise.all(ALL.map((k) => Promise.all(KINDS[k].types.map((t) => api('GET', `${PATH}?type=${t}&limit=100`)))));
      if (!live.current || me !== turnNo.current) return;
      setGot(Object.fromEntries(ALL.map((k, i) => [k, { rows: all[i].flatMap((r) => r.data), next: all[i].map((r) => r.nextCursor) }]))); setMore('');
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; load(true); }, [stamp]);
  const lists = useMemo(() => got && Object.fromEntries(ALL.map((k) => [k, readingsOf(k, got[k].rows)])), [got]);
  const kind = view || 'bp', list = lists?.[kind] ?? [], spanAt = view ? span[kind] ?? startSpan(list, today) : startSpan(list, today), days = SPANS[spanAt][1];
  // older readings are read only when the time she looks at, or the list, reaches them
  const left = got ? got[kind].next.some(Boolean) : false, oldest = list.filter((r) => r.day).at(-1)?.day ?? today, short = left && (oldest >= shift(today, -days) || (view && list.length < long));
  const older = async () => {
    if (reading.current) return;
    reading.current = true; setMore('reading');
    const k = kind, me = turnNo.current;
    try {
      const parts = await Promise.all(KINDS[k].types.map((t, i) => (got[k].next[i] ? api('GET', `${PATH}?type=${t}&limit=100&cursor=${got[k].next[i]}`) : { data: [], nextCursor: null })));
      reading.current = false;
      if (!live.current) return;
      setMore('');
      if (me === turnNo.current) setGot((g) => ({ ...g, [k]: { rows: [...g[k].rows, ...parts.flatMap((p) => p.data).filter((r) => !gone.current.has(r.id) && !g[k].rows.some((o) => o.id === r.id))], next: parts.map((p) => p.nextCursor) } }));
    } catch (error) { reading.current = false; if (!lost(error)) { if (error.status === 400) load(true); else setMore('failed'); } }
  };
  useEffect(() => { if (short && !more) older(); }, [short, kind, got, more]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ measures: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  const look = (k) => { setView(k); setSel(null); setLong(few); setMore(''); setToast(''); page.current?.scrollTo(0, 0); setTimeout(() => live.current && head.current?.focus({ preventScroll: true }), 0); };
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet || (view && view !== only && !then.current)) { window.history.pushState({ measures: true }, ''); if (sheet) shut(); else look(''); return; }
    closed.current = true;
    onClose(then.current, changed.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], one = all[0], end = all.at(-1);
      if (ev.shiftKey && document.activeElement === one) { ev.preventDefault(); end.focus(); } else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); one.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);
  const opened = useRef(false);
  useEffect(() => { if (lists && KINDS[start] && !opened.current) { opened.current = true; open(start); } }, [lists]);

  // ---- small things
  const goBack = useRef(false), back = () => { goBack.current = true; };
  // once the sheet has gone from the page: back to what opened it, or to the title when that button is gone too
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what) => { if (!live.current) return; clearTimeout(timer.current); setToast(what); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const show = (k) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(''); setSure(false); if (k !== 'edit') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const shut = () => { if (busy) return; setSheet(''); setErr(''); back(); };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else go('ai'); };
  const set = (part) => { setErr(''); setSure(false); setForm((f) => ({ ...f, asked: false, ...part })); };
  /** Opens the sheet for a new reading, or for one she logged. Her last number is only a hint, so an old one is never saved again by accident. */
  const open = (k, r = null, more = {}) => {
    const units = KINDS[k].units, near = lists[k].find((x) => units.some(([c]) => c === x.unit)), unit = r ? (units.some(([c]) => c === r.unit) ? r.unit : units[0][0]) : unitFor(k) ?? near?.unit ?? units[0][0];
    const v = r && k !== 'bp' ? (r.unit === unit ? wordsOf(r) : shown(k, convert(r.v, r.unit, unit), unit)) : '', bp = r && k === 'bp', day = r ? r.day ?? '' : today, time = r ? (r.at ? hhmm(r.at) : '') : hhmm(Date.now());
    setForm({ kind: k, rec: r, key: crypto.randomUUID(), pulseKey: crypto.randomUUID(), unit, v, sys: bp ? String(r.v) : '', dia: bp ? String(r.w) : '', pul: '', tag: r ? tagCode(r) : null, day, time, own: false, asked: false, first: { v, unit, day, time, sys: bp ? String(r.v) : '', dia: bp ? String(r.w) : '' }, ...more });
    show('edit');
  };
  const keep = (k, saved) => { changed.current = true; const rows = rowsOf(k, saved); setGot((g) => ({ ...g, [k]: { ...g[k], rows: [...rows, ...g[k].rows.filter((o) => !rows.some((n) => n.id === o.id))] } })); };

  // ---- saving
  const save = async () => {
    if (busy) return;
    const { kind: k, rec, first } = form, bp = k === 'bp', wrong = problem(k, form);
    if (wrong) return setErr(wrong);
    const pulse = bp && !rec && form.pul ? numberOf(form.pul) : null;
    if (bp && !rec && form.pul && pulse === null) return setErr('Check the pulse, or leave it empty.');
    if (!form.day && (!rec || form.time || first.day)) return setErr('Choose the day.');
    if (form.day > today || (form.day && form.time && instant(form.day, form.time) > new Date())) return setErr('That time has not come yet.');
    const odd = (bp ? [['bp', numberOf(form.sys), 'mm[Hg]'], ['bp', numberOf(form.dia), 'mm[Hg]'], ...(pulse ? [['pulse', pulse, '/min']] : [])] : [[k, numberOf(form.v), form.unit]]).find(([q, v, u]) => farOff(q, v, u));
    if (odd && !form.asked) { setForm((f) => ({ ...f, asked: true })); return setErr(`Is ${odd[1]} right? If it is, tap Save again.`); }
    const moved = !rec || form.day !== first.day || form.time !== first.time, when = moved ? (form.time ? { measuredAt: instant(form.day, form.time).toISOString() } : { measuredOn: { value: form.day, precision: 'DAY' } }) : {};
    const four = (n) => Number(n.toFixed(bp ? 1 : 4));
    const value = bp ? (!rec || form.sys !== first.sys || form.dia !== first.dia ? { systolic: four(numberOf(form.sys)), diastolic: four(numberOf(form.dia)) } : {}) : !rec || form.v !== first.v || form.unit !== first.unit ? { value: four(numberOf(form.v)), unit: form.unit } : {};
    const body = { ...value, ...when, ...metaFor(k, form.tag, rec) };
    if (rec && !Object.keys(body).length) { shut(); return tell('Nothing changed'); }
    setBusy('save'); setErr('');
    try {
      const path = bp ? `${PATH}/blood-pressure` : PATH;
      const saved = rec ? await api('PATCH', `${path}/${rec.id}`, { ...body, expectedRevision: rec.revision }) : await api('POST', path, { ...body, ...(bp ? { unit: 'mmHg' } : { type: KINDS[k].types[0] }) }, form.key);
      if (!live.current) return;
      keep(k, saved); setSel(null);
      let beat = null, missed = null;
      if (pulse) { try { beat = await api('POST', PATH, { type: 'HEART_RATE', value: four(pulse), unit: '/min', ...when }, form.pulseKey); if (live.current) keep('pulse', beat); } catch (error) { if (lost(error)) return; missed = error; } }
      if (!live.current) return;
      setBusy(''); setSheet(''); back();
      const found = await guidance(saved) ?? await guidance(beat);
      if (!live.current) return;
      if (found) { setWarn(found); show('warn'); if (missed) tell('Your pulse didn’t save. You can add it on its own.'); return; }
      if (missed) { open('pulse', null, { v: form.pul, day: form.day, time: form.time, key: form.pulseKey }); setErr(words(missed, 'Your blood pressure is saved, but the pulse didn’t save.')); return; }
      tell(`${KINDS[k].name} saved`);
    } catch (error) {
      if (lost(error)) return;
      if (error.status && error.status !== 502) setForm((f) => f && { ...f, key: crypto.randomUUID() }); // refused, so the next try is a new one
      if (error.status === 409 || error.status === 404) await refresh();
      if (live.current) setErr(error.status === 409 ? 'This changed somewhere else, so it was read again. Please save once more.' : words(error, 'That didn’t save.'));
    } finally { if (live.current) setBusy(''); }
  };
  /** After a clash: her newest version of the reading, so that saving once more works. */
  const refresh = async () => {
    const { kind: k, rec } = form;
    await load(true);
    if (!rec) return;
    try { const now = readingsOf(k, rowsOf(k, await api('GET', `${PATH}${k === 'bp' ? '/blood-pressure' : ''}/${rec.id}`)))[0]; if (live.current && now) setForm((f) => f && { ...f, rec: now }); } catch (error) { lost(error); }
  };
  const cut = async () => {
    if (busy) return;
    if (!sure) return setSure(true);
    const { kind: k, rec } = form;
    setBusy('cut'); setErr('');
    try {
      await api('DELETE', `${PATH}${k === 'bp' ? '/blood-pressure' : ''}/${rec.id}`);
      if (!live.current) return;
      changed.current = true;
      setGot((g) => ({ ...g, [k]: { ...g[k], rows: g[k].rows.filter((r) => { const out = k === 'bp' ? r.pairingId === rec.id : r.id === rec.id; if (out) gone.current.add(r.id); return !out; }) } }));
      setSheet(''); setSel(null); back(); tell('Reading removed');
    } catch (error) { if (!lost(error)) { if (error.status === 404) load(true); setErr(words(error, 'That wasn’t removed.')); } } finally { if (live.current) setBusy(''); }
  };

  // ---- what she sees
  const inert = sheet || covered ? { inert: true } : {}, fresh = lists && ALL.every((k) => !lists[k].length);
  const waiting = more === 'failed' ? <p className="foot" role="alert">Older readings could not load. <button className="txt" onClick={() => setMore('')}>Try again</button></p> : more === 'reading' || short ? <p className="foot" role="status">Reading older ones…</p> : null;
  const chart = lists && !fresh ? chartOf(kind, list, days, today) : null;
  const plot = () => {
    const at0 = chart.rows.findIndex((r) => r.id === sel), i = at0 < 0 ? chart.rows.length - 1 : at0, r = chart.rows[i], bp = kind === 'bp', tight = !bp && chart.rows.length > 24 ? ' m' : '', wide = `clamp(2px, ${(52 / chart.rows.length).toFixed(2)}%, var(--bw))`, tag = tagOf(r), top = chart.marks[i];
    const touch = (ev) => { const b = ev.currentTarget.getBoundingClientRect(); if (ev.detail) setSel(nearest(chart.marks, ((ev.clientX - b.left) / b.width) * 100)); };
    return {
      read: (
        <>
          <p className="val">{wordsOf(r)}<small>{unitWord(r)}</small></p>
          <div className="vr"><p aria-live="polite">{whenWords(r, today)}{tag ? `, ${tag.toLowerCase()}` : ''}</p>{chart.rows.length > 1 ? <><button className="icon" aria-label="Earlier reading" disabled={!i} onClick={() => setSel(chart.rows[i - 1].id)}><Icon d={LEFT} width={2} /></button><button className="icon" aria-label="Later reading" disabled={i === chart.rows.length - 1} onClick={() => setSel(chart.rows[i + 1].id)}><Icon d={RIGHT} width={2} /></button></> : null}</div>
        </>
      ),
      draw: (
        <>
          <div className="pl">
            <div className="yax" aria-hidden="true">{chart.ticks.map((t) => <span key={t.name} style={{ top: `${t.y}%` }}>{t.name}</span>)}</div>
            <button className="pb" tabIndex={-1} aria-label={chartWords(kind, chart, today)} onClick={touch}>
              {chart.ticks.map((t) => <i key={t.name} style={{ top: `${t.y}%` }} />)}
              {chart.line ? <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={chart.line} /></svg> : null}
              {chart.marks.map((m) => <span key={m.id} className={`${bp ? 'bar1' : 'dot1'}${m.hollow ? ' o' : ''}${tight}${m.id === r.id ? ' on' : ''}`} style={{ left: `${m.x}%`, top: `${m.y}%`, ...(bp ? { height: `${m.h}%`, ...(m.id === r.id ? {} : { width: wide }) } : {}) }} />)}
              <span className={`tp${bp ? '' : ' d'}`} style={{ left: `${top.x}%`, top: `${top.y}%` }}>{top.top}</span>{bp ? <span className="bt" style={{ left: `${top.x}%`, top: `${top.y + top.h}%` }}>{top.low}</span> : null}
            </button>
            <div className="dts" aria-hidden="true">{chart.dates.map((d) => <span key={d}>{d}</span>)}</div>
          </div>
          {bp ? <p className="ky"><span><i className="bar1" />Top of the bar is the top number, bottom is the bottom number</span></p> : null}
          {kind === 'sugar' ? <p className="ky"><span><i className="dot1" />{chart.rows.every((x) => ['BEFORE_FOOD', 'AFTER_FOOD'].includes(tagCode(x))) ? 'Before food' : 'Before food, or not after'}</span><span><i className="dot1 o" />After food</span></p> : null}
          {chart.mixed ? <p className="ky">The chart shows all of them in {wordOf(kind, chart.unit)}.</p> : null}
        </>
      ),
    };
  };
  const nothing = () => <><h2 className="lead" style={{ marginTop: view ? 22 : 12 }}>{short ? 'One moment' : list.length ? 'Nothing in this time' : 'No readings yet'}</h2>{short ? null : <p className="foot">{list.length ? (list[0].day ? `Your last one was ${dayWord(list[0].day, today).replace(/^[TY]/, (c) => c.toLowerCase())}.` : 'These have no day, so they are only in the list.') : 'Add one and it will show here.'}</p>}</>;
  const home = () => {
    const p = chart ? plot() : null;
    return (
      <>
        <section className="c1" aria-label="Blood pressure">
          <h3>Blood pressure</h3>{p ? <>{p.read}{p.draw}</> : nothing()}{waiting}
          <div className="acts1"><button className="add1" onClick={() => open('bp')}><Plus />Add a reading</button>{list.length ? <button className="txt" onClick={() => look('bp')}>See all of them</button> : null}</div>
        </section>
        <section className="c2" aria-label="Your other measurements">
          <h3>Everything else</h3>
          <ul className="kr">{ORDER.map((k) => { const r = lists[k][0], line = spark(k, lists[k]), name = KINDS[k].name; return <li key={k}><button className="kb" onClick={() => (r ? look(k) : open(k))}><span><span className="n1">{name}</span>{r ? <><b>{wordsOf(r)}</b><em>{unitWord(r)}</em><span className="s">{whenWords(r, today)}{tagOf(r) ? `, ${tagOf(r).toLowerCase()}` : ''}</span></> : <em className="no">Nothing yet</em>}</span>{line ? <svg width="78" height="32" viewBox="0 0 78 32" aria-hidden="true"><path d={line} /></svg> : null}</button><button className="pa1" aria-label={`Add ${name.toLowerCase()}`} onClick={() => open(k)}><Plus /></button></li>; })}</ul>
          <Note />
        </section>
      </>
    );
  };
  const inside = () => {
    const p = chart ? plot() : null, part = list.slice(0, long);
    return (
      <>
        <section className="c1" aria-label={`${KINDS[kind].name} over time`}>
          {p ? p.read : null}
          {list.length ? <div className="sp3" role="group" aria-label="How far back">{SPANS.map(([name], i) => <button key={name} aria-pressed={spanAt === i} onClick={() => { setSpan((s) => ({ ...s, [kind]: i })); setSel(null); setMore(''); }}>{name}</button>)}</div> : null}
          {p ? p.draw : nothing()}{waiting}
          <div className="acts1"><button className="add1" onClick={() => open(kind)}><Plus />{KINDS[kind].add}</button></div>
          {kind === 'temp' ? <p className="foot">Your waking temperature for ovulation is kept with your fertility signs. <button className="txt" onClick={() => go('signs')}>Open fertility signs</button></p> : null}
        </section>
        <section className="c2" aria-label="All readings">
          {list.length ? (
            <>
              <h3>{left ? 'Your readings' : many(list.length, 'reading')}</h3>
              <ul className="rl">{part.map((r) => { const inner = <><b>{wordsOf(r)}{kind === 'bp' ? null : <small>{unitWord(r)}</small>}</b><span>{whenWords(r, today)}{tagOf(r) ? <span className="s">{tagOf(r)}</span> : null}</span></>; return <li key={r.id}>{kind === 'bp' && !r.paired ? <div className="rr">{inner}</div> : <button className="rr" onClick={() => open(kind, r)}>{inner}<em>Change</em></button>}</li>; })}</ul>
              {list.length > long || left ? <button className="txt" style={{ marginTop: 8 }} disabled={more === 'reading'} onClick={() => { setMore(''); setLong(long + 20); }}>Show earlier ones</button> : null}
            </>
          ) : null}
          <Note />
        </section>
      </>
    );
  };

  const field = (name, label, hint, cls = '', zeros = '00') => <label className={cls}><span>{label}<small>{hint}</small></span><input inputMode="numeric" autoComplete="off" placeholder={zeros} value={form[name]} onChange={(ev) => set({ [name]: typed(ev.target.value).slice(0, 5) })} /></label>;
  const edit = () => {
    const k = form.kind, tags = tagsOf(k), units = KINDS[k].units, near = form.rec ? null : lists[k].find((r) => units.some(([c]) => c === r.unit)) ?? null, i = units.findIndex(([c]) => c === form.unit), step = KINDS[k].step?.[i], old = near ? shown(k, convert(near.v, near.unit, form.unit), form.unit) : '';
    return (
      <form onSubmit={(ev) => { ev.preventDefault(); save(); }} noValidate>
        {k === 'bp' ? <><p className="foot">Copy the numbers from your monitor.</p><div className="mon"><div className="lcd">{field('sys', 'Top number', 'SYS, mmHg', '', '000')}{field('dia', 'Bottom number', 'DIA, mmHg')}{form.rec ? null : field('pul', 'Pulse', 'If it shows one', 'p3')}</div></div></> : (
          <>
            <div className="one1"><button type="button" aria-label={`${step} less`} onClick={() => set({ v: nudge(k, form.v, form.unit, near, -1) })}>−</button><input inputMode="decimal" autoComplete="off" aria-label={`${KINDS[k].name}, ${wordOf(k, form.unit)}`} placeholder={old || '0'} value={form.v} onChange={(ev) => set({ v: typed(ev.target.value) })} /><button type="button" aria-label={`${step} more`} onClick={() => set({ v: nudge(k, form.v, form.unit, near, 1) })}>+</button></div>
            {near ? <p className="foot ctr">Last time it was {old} {wordOf(k, form.unit)}</p> : null}
            {units.length > 1 ? <div className="un1" role="group" aria-label="Unit">{units.map(([c, w]) => <button type="button" key={c} className="chip" aria-pressed={form.unit === c} onClick={() => set({ unit: c, v: c === form.first.unit && form.rec && form.v === retype(k, form.first.v, form.first.unit, form.unit) ? form.first.v : retype(k, form.v, form.unit, c) })}>{w}</button>)}</div> : <div className="un1"><p>{units[0][1]}</p></div>}
          </>
        )}
        {tags.length ? <><p className="lab" id="ms-tag">{k === 'bp' ? 'Which arm?' : 'When was it?'} <span>Only if you like</span></p><div className={`th${tags.length === 2 ? ' arms' : ''}`} role="group" aria-labelledby="ms-tag">{tags.map(([c, w]) => <button type="button" key={c} aria-pressed={form.tag === c} onClick={() => set({ tag: form.tag === c ? null : c })}>{w}</button>)}</div></> : null}
        <p className="lab">Day and time <span>The time is optional</span></p>
        <div className="wn"><input className="inp" type="date" aria-label="Day" max={today} value={form.day} onChange={(ev) => { const day = ev.target.value; set({ day, ...(form.own || form.rec ? {} : { time: day === today ? hhmm(Date.now()) : '' }) }); }} /><input className="inp" type="time" aria-label="Time, optional" value={form.time} onChange={(ev) => set({ time: ev.target.value, own: true })} /></div>
        {err ? <p className="err" role="alert">{err}</p> : null}{sure ? <p className="foot" role="status">Remove this reading? It can’t be undone.</p> : null}
        <div className="two"><button type="submit" className="go" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save'}</button>{form.rec ? <button type="button" className="ln" disabled={!!busy} onClick={cut}>{busy === 'cut' ? 'Removing…' : sure ? 'Yes, remove' : 'Remove'}</button> : null}</div>
      </form>
    );
  };
  const title = { help: 'Get help now', warn: warn?.title ?? 'Please get advice about this', edit: form?.rec ? 'Change this reading' : KINDS[form?.kind]?.name }[sheet];

  return (
    <div className={`fm fu sg mj ev1 ms1${night ? ' night' : ''}`}>
      <main className="scroll" ref={page} {...inert}>
        <header className="dh"><button className="icon" aria-label={view && view !== only ? 'Back to Measurements' : 'Back'} onClick={() => (view && view !== only ? look('') : go())}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>{view ? KINDS[view].name : 'Measurements'}</h1><button className="help" onClick={() => show('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !lists ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your measurements</p></section>
              : view ? inside() : fresh ? (
                <>
                  <section className="c1" aria-label="Start here"><h2 className="lead">Keep your numbers in one place</h2><p style={{ marginTop: 10 }}>Blood pressure from a home monitor, your weight, a temperature when you feel unwell. Add only what you measure.</p><button className="add1" style={{ marginTop: 20 }} onClick={() => open('bp')}><Plus />Add blood pressure</button></section>
                  <section className="c2" aria-label="Other measurements"><h3>Or start with</h3><ul className="fk1">{ORDER.map((k) => <li key={k}><button onClick={() => open(k)}>{KINDS[k].name}<Plus /></button></li>)}</ul></section>
                </>
              ) : home()}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your reading is saved.</p><HelpNow resources={help} /></> : edit()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
