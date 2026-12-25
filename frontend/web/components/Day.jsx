'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/day.css';
import { api } from '../lib/api';
import { dayLine, gap, many, say, STRONG } from '../lib/calendar.js';
import { LEVELS, READ, itemsFor, nearDays, partsOf, pastOf, readBook, stripOf, stripWords, takeOf, whenOf, windowOf, along } from '../lib/daybook.js';
import { shift } from '../lib/day.js';
import { ICON as I } from '../lib/icons.js';
import { MOODS } from '../lib/moods.js';
import { ThemeButton, HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18', HOLD = 5000;
const upper = (text) => text[0].toUpperCase() + text.slice(1), rowsOf = (reply) => (Array.isArray(reply) ? reply : reply?.data ?? null);
const Art = ({ mood }) => <svg viewBox="23 21 54 54" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }}>{mood.art.map((p, i) => <path key={i} d={p.d} fill={p.f} stroke={p.s} strokeWidth={p.w} opacity={p.o} />)}</svg>;
const Petals = ({ level }) => <i className="pets" aria-hidden="true">{STRONG.map((s, i) => <i key={s} className={i <= level ? 'leaf' : 'leaf off'} />)}</i>;

/** Day details: everything she recorded on one day, where each thing came from, and a way to put it right. It lies over the Calendar. */
export default function Day({ onVisit, day, today, stage, cycle, due, birth, spans, est, days, visits, pregnancyId, night, covered, stamp, onDay, onClose, onLog, onMind, onEvery, onPeriods, onChanged, onFail, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [missing, setMissing] = useState(false), [prep, setPrep] = useState({});
  const [sheet, setSheet] = useState(''), [item, setItem] = useState(null), [past, setPast] = useState(null), [gone, setGone] = useState(() => new Set()), [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null), [help, setHelp] = useState([]), [care, setCare] = useState(null), [draft, setDraft] = useState(''), [err, setErr] = useState(''), [now, setNow] = useState(() => Date.now());
  const live = useRef(true), turn = useRef(0), timer = useRef(0), waiting = useRef(null), from = useRef(null), box = useRef(null), head = useRef(null), scroll = useRef(null), leave = useRef(null), home = useRef(false), post = useRef(null), swipe = useRef(null), closed = useRef(false);
  const away = gap(today, day), future = away > 0, here = got?.day === day ? got : null;

  // ---- her records
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const load = async (again) => {
    const mine = turn.current += 1;
    setFailed('');
    if (future) return;
    try {
      const { from: a, to: b } = windowOf(day), items = [];
      let cursor = '';
      do { const page = await api('GET', `/health/timeline?from=${a}&to=${b}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`); items.push(...page.data); cursor = page.pageInfo.nextCursor; } while (cursor && items.length < 500);
      let short = !!cursor;
      const read = new Map();
      const [feeds, kicks] = await Promise.all([
        stage === 'POSTPARTUM' ? quiet(api('GET', `/health/feeding?from=${day}&to=${day}`)) : [],
        pregnancyId ? quiet(api('GET', `/health/pregnancy/${pregnancyId}/movement-sessions`)) : [],
        ...itemsFor(items, day).filter((x) => READ[x.type]).map(async (x) => { const id = x.provenance.sourceId, record = await quiet(api('GET', `${READ[x.type]}/${id}`)); if (record) read.set(id, record); else short = true; }),
      ]);
      if (!live.current || mine !== turn.current) return;
      setMissing(short || !feeds || !kicks);
      setNow(Date.now());
      setGot({ day, ...readBook({ day, items, read, feeds: rowsOf(feeds) ?? [], kicks: rowsOf(kicks) ?? [], moods: MOODS }) });
    } catch (error) {
      if (lost(error) || mine !== turn.current) return;
      if (again) tell('This day could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); scroll.current?.scrollTo({ top: 0 }); }, [day]);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; load(true); } }, [stamp]);
  const own = visits.filter((v) => v.day === day);
  useEffect(() => { if (future) for (const v of own) if (!(v.id in prep)) quiet(api('GET', `/health/appointments/${v.id}/preparation`)).then((p) => live.current && setPrep((all) => ({ ...all, [v.id]: p })), lost); }, [day, visits]);

  // ---- taking something away: it waits a few seconds, so Undo keeps the very same record
  const settle = () => {
    const w = waiting.current;
    if (!w) return null;
    waiting.current = null;
    clearTimeout(w.timer);
    return api('DELETE', w.path).then(() => onChanged(), (error) => {
      if (error.status === 404) return onChanged();
      if (error.status === 401) return onSignedOut();
      const words = `${w.name} was not removed. ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
      if (live.current) { back(w.path); tell(words); } else onFail(words);
      return undefined;
    });
  };
  const back = (path) => setGone((all) => { const next = new Set(all); next.delete(path); return next; });
  const remove = (r) => {
    settle();
    const name = r.one ? (r.name.endsWith('of water') ? 'One glass of water' : 'One drink') : r.name;
    setGone((all) => new Set(all).add(r.remove));
    shut();
    waiting.current = { path: r.remove, name, timer: setTimeout(settle, HOLD) };
    tell(`${name} removed`, () => { clearTimeout(waiting.current?.timer); waiting.current = null; back(r.remove); setToast(null); }, HOLD);
    setTimeout(() => head.current?.focus({ preventScroll: true }), 0);
  };
  const flush = useRef(null); flush.current = settle;

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ day: true }, '');
    const pop = () => leave.current(), hide = () => { if (document.hidden) flush.current(); };
    window.addEventListener('popstate', pop);
    document.addEventListener('visibilitychange', hide);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); document.removeEventListener('visibilitychange', hide); };
  }, []);
  leave.current = async () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ day: true }, ''); shut(); return; }
    closed.current = true;
    const last = settle();
    onClose(home.current);
    if (last) await last;
  };
  useEffect(() => {
    const key = (e) => {
      if (!sheet) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], textarea')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet]);

  // ---- small things
  const tell = (words, undo, hold = 4500) => { clearTimeout(timer.current); setToast({ words, undo }); timer.current = setTimeout(() => live.current && setToast(null), hold); };
  const open = (k) => { if (!sheet) from.current = document.activeElement; setErr(''); setSheet(k); if (k === 'help' || k === 'care') helpResources().then((r) => live.current && setHelp(r), lost); };
  const shut = () => { setSheet(''); setItem(null); setPast(null); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const soon = (what) => tell(`${what} is not built yet. It is coming soon.`);
  const go = (to) => { settle(); setToast(null); onDay(to); };
  const log = (part) => { settle(); shut(); onLog(day, part); };
  const up = (e) => { const a = swipe.current; swipe.current = null; if (a && Math.abs(e.clientX - a[0]) > 70 && Math.abs(e.clientY - a[1]) < 40) go(shift(day, e.clientX < a[0] ? 1 : -1)); };

  // ---- one record
  const history = async (r) => {
    if (past) return setPast(null);
    try { const reply = await api('GET', `/health/records/${r.history.recordType}/${r.history.recordId}/revisions`); if (live.current) setPast(pastOf(reply, today)); } catch (error) { if (!lost(error)) setPast(['The earlier versions could not load. Try again in a moment.']); }
    return undefined;
  };
  const strength = async (r, i) => {
    const next = r.level === i ? null : LEVELS[i];
    setBusy(true); setErr('');
    try {
      const saved = await api('PATCH', `/health/symptoms/${r.recordId}`, { severity: next, expectedRevision: r.revision });
      if (!live.current) return;
      setPast(null);
      await load(true);
      onChanged();
      // FEMME's approved safety rules looked at the change. Their own words are shown.
      const words = await guidance(saved);
      if (words && live.current) { setCare(words); open('care'); }
    } catch (error) {
      if (lost(error)) return;
      if (error.status === 409 || error.status === 404) load(true);
      setErr(error.status === 409 ? 'This changed somewhere else, so FEMME loaded it again. Please check it.' : error.status && error.status !== 502 ? error.message : 'That didn’t save. FEMME can’t be reached right now.');
    } finally { if (live.current) setBusy(false); }
  };

  // ---- her own words
  const write = (w) => { post.current = w ?? { kind: 'journal', key: crypto.randomUUID() }; setDraft(w?.text ?? ''); open('write'); };
  const keep = async (e) => {
    e.preventDefault();
    const w = post.current, text = draft.trim();
    if (busy) return;
    if (!text && w.kind === 'journal') return setErr(w.id ? 'To take these words away, use Remove.' : 'Write a few words first.');
    setBusy(true); setErr('');
    try {
      if (w.kind === 'note') await api('PATCH', `/health/check-ins/${w.id}`, { note: text || null, expectedRevision: w.revision });
      else if (w.id) await api('PATCH', `/health/journal/${w.id}`, { content: text, expectedRevision: w.revision });
      else await api('POST', '/health/journal', { content: text, ...(day === today ? { occurredAt: new Date().toISOString() } : { occurredOn: { value: day, precision: 'DAY' } }) }, w.key);
      if (!live.current) return;
      shut(); tell('Your words are saved.'); load(true); onChanged();
    } catch (error) {
      if (lost(error)) return;
      setErr(error.status === 409 ? 'This changed somewhere else. Close it, check the day, and try again.' : `That didn’t save. ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'} Your words are still here.`);
    } finally { if (live.current) setBusy(false); }
    return undefined;
  };

  // ---- what is shown
  const rows = useMemo(() => (here?.rows ?? []).flatMap((r) => {
    if (!gone.has(r.remove)) return [r];
    return r.one ? [{ ...r, waiting: true }] : [];
  }), [here, gone]);
  const face = here?.face ?? null, words = (here?.words ?? []).filter((w) => !gone.has(`/health/journal/${w.id}`)), strip = useMemo(() => stripOf(rows), [rows]), parts = partsOf(rows), near = future ? null : nearDays({ day, spans, days, cycling: !!cycle && !due });
  const line = dayLine({ day, today, stage, spans, est, info: days.get(day), due, birth, cycling: !!cycle }), mood = face && MOODS[face.mood], open1 = item && (rows.find((r) => r.id === item) ?? null), visited = own.filter(() => !future);
  const bare = !future && here && !rows.length && !face && !words.length && !visited.length, minute = Math.round((now - +new Date(`${day}T00:00:00`)) / 6e4), word = away === 0 ? 'today' : away === 1 ? 'tomorrow' : away === -1 ? 'yesterday' : future ? `in ${many(away, 'day')}` : `${many(-away, 'day')} ago`;
  const inert = covered || sheet ? { inert: true } : {}, name = say.long(day), title = { help: 'Get help now', care: care?.title ?? 'Please get advice about this', write: post.current?.kind === 'note' ? 'What’s behind it?' : 'Your words', item: open1?.name ?? '' }[sheet];
  const tab = (i, label) => { if (i === 0 || i === 3 || i === 4) { home.current = ['home', '', '', 'insights', 'ai'][i]; window.history.back(); } else if (i === 1) window.history.back(); else log(''); };
  const canGo = away < 365, more = open1?.strength && open1.level !== null ? open1.detail.split(', ').slice(1).join(', ') : open1?.detail;

  return (
    <div className={`fm dy${night ? ' night' : ''}`}>
      <main className="scroll" ref={scroll} {...inert} onPointerDown={(e) => { swipe.current = e.pointerType === 'touch' ? [e.clientX, e.clientY] : null; }} onPointerUp={up} onPointerCancel={() => { swipe.current = null; }}>
        <header className="dh">
          <button className="icon" aria-label="Back to the calendar" onClick={() => window.history.back()}><Icon d={BACK} width={2} /></button>
          <button className="icon" aria-label="The day before" onClick={() => go(shift(day, -1))}><Icon d={LEFT} width={2} /></button>
          <div className="ttl"><h1 tabIndex={-1} ref={head} aria-label={`${name}, ${word}`}>{say.date(day)}{day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}</h1><span aria-hidden="true">{name.split(' ')[0]}, {word}</span></div>
          <button className="icon" aria-label="The day after" disabled={!canGo} onClick={() => go(shift(day, 1))}><Icon d={RIGHT} width={2} /></button>
          <button className="help" onClick={() => open('help')}>Help</button><ThemeButton />
        </header>
        <span className="aloud" role="status">{here || future ? `${name}, ${word}` : ''}</span>
        <div className="in">
          {failed ? <section className="a1" role="alert"><h2>This day didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : future ? (
              <>
                <section className="a1"><h2 className="big2">{line.split('. ')[0].replace(/\.$/, '') || (own.length ? 'You have a visit' : 'A day to come')}</h2>{line.includes('. ') ? <p className="under">{line.slice(line.indexOf('. ') + 2)}</p> : null}</section>
                {own.map((v) => { const { take, ask } = takeOf(prep[v.id]); return (
                  <section className="a2" key={v.id} aria-label={v.title || 'Your visit'}>
                    <div className="panel"><h2>{v.title || 'Your visit'}</h2><p>{[v.startTime && whenOf({ t: Number(v.startTime.slice(0, 2)) * 60 + Number(v.startTime.slice(3, 5)) }, day), v.clinicianName, v.place].filter(Boolean).join(', ') || 'No time added yet'}</p><button className="pgo" style={{ margin: '14px 0 8px' }} onClick={() => onVisit({ id: v.id })}>Prepare for this visit</button></div>
                    {take.length ? <><h2 className="gap">Ready to take with you</h2><ul className="lst">{take.map((x) => <li key={x}>{x}</li>)}</ul></> : null}
                    {ask.length ? <><h2 className="gap">Your questions</h2><ul className="lst">{ask.map((x, i) => <li key={i}>{x}</li>)}</ul></> : null}
                    {prep[v.id]?.note && take.length ? <p className="foot">{prep[v.id].note}</p> : null}
                  </section>
                ); })}
                {own.length ? null : <p className="a2" style={{ fontSize: 18 }}>Nothing is planned for this day.</p>}
              </>
            ) : !here ? <section className="a1 wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening the day</p></section> : (
              <>
                <section className="a1" aria-label="How the day was">
                  {face ? (
                    <div className="who"><button className="big" style={{ background: mood.bg }} aria-label="Change how you felt" onClick={() => log('mood')}><Art mood={mood} /></button><div style={{ flex: 1, minWidth: 0 }}><h2>You felt {mood.label.toLowerCase()}</h2>{line ? <p>{line}</p> : null}</div></div>
                  ) : <><h2 className="big2">{line.split('. ')[0].replace(/\.$/, '') || (bare ? 'A quiet page' : 'Your day')}</h2>{line.includes('. ') ? <p className="under">{line.slice(line.indexOf('. ') + 2)}</p> : null}</>}
                  {bare ? <p style={{ marginTop: 8, fontSize: 18 }}>{away === 0 ? 'Nothing logged yet today. Add something whenever you like.' : 'You logged nothing on this day, and that is fine. If you remember something, you can still add it.'}</p> : face ? null : <button className="small" style={{ marginTop: 14 }} onClick={() => log('mood')}>Add how you felt</button>}
                  <div><button className="txt" onClick={() => { settle(); onMind(); }}>Mood, energy, stress and journal</button></div>
                  <div><button className="txt" onClick={() => { settle(); onEvery(); }}>Sleep, water, food and activity</button></div>
                  {words.map((w) => <p className="words" key={w.id}>{w.text} <button className="txt" aria-label="Change your words" onClick={() => write(w)}>Change</button></p>)}
                  {strip.any ? (
                    <div style={{ marginTop: 20 }}>
                      <div className="rib" role="img" aria-label={stripWords(rows, day)}>
                        {strip.nights.map((n) => <span key={n.id} className="slp" style={{ left: `${n.left}%`, width: `${n.width}%` }} />)}
                        {away === 0 ? <><span className="rest" style={{ left: `${along(minute)}%` }} /><span className="nw" style={{ left: `${along(minute)}%` }} /></> : null}
                        {strip.marks.map((m) => <span key={m.id} className="dt" style={{ left: `${m.left}%`, top: m.line ? 8 : 42 }}><Icon d={I[m.icon]} size={20} width={1.7} /></span>)}
                      </div>
                      <div className="hrs" aria-hidden="true"><span style={{ left: 0 }}>9 pm</span>{[[360, '6 am'], [720, '12 noon'], [1080, '6 pm']].map(([t, w]) => <span key={w} className="mid" style={{ left: `${along(t)}%` }}>{w}</span>)}<span style={{ right: 0 }}>12 am</span></div>
                    </div>
                  ) : null}
                  {missing ? <p role="status" style={{ marginTop: 14 }}>Some of this day could not load. <button className="txt" onClick={() => load(true)}>Try again</button></p> : null}
                </section>
                {rows.length || visited.length ? (
                  <section className="a2" aria-label="What you logged">
                    {visited.length ? <div className="grp"><h3>Visits</h3><ul>{visited.map((v) => <li key={v.id}><button className="ent" onClick={() => onVisit({ id: v.id })}><Icon d={I.visit} size={26} width={1.7} /><span className="tx"><b>{v.title || 'Visit'}</b><span>{v.status === 'ATTENDED' ? 'You went' : 'Planned'}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul></div> : null}
                    {parts.map((g) => (
                      <div className="grp" key={g.name}><h3>{g.name}</h3><ul>
                        {g.list.map((r) => (
                          <li key={r.id}><button className="ent" aria-haspopup="dialog" onClick={() => { setItem(r.id); setPast(null); open('item'); }}><Icon d={I[r.icon]} size={26} width={1.7} /><span className="tx"><b>{r.name}</b>{r.detail || r.waiting ? <span>{r.level != null ? <Petals level={r.level} /> : null}{r.waiting ? 'Removing one' : r.detail}</span> : null}</span>{r.t !== null && r.end == null ? <span className="tm">{whenOf(r, day)}</span> : null}<Icon d={RIGHT} size={20} width={2} /></button></li>
                        ))}
                      </ul></div>
                    ))}
                  </section>
                ) : null}
                {near ? (
                  <section className="same a3" aria-label={near.title}>
                    <h2>{near.title}</h2>
                    <ul>{near.rows.map((r) => <li key={r.day}><button className="sm" aria-label={`Open ${say.date(r.day)}: ${r.mood === null ? '' : `felt ${MOODS[r.mood].label.toLowerCase()}. `}${r.text}`} onClick={() => go(r.day)}>{r.mood === null ? <span className="fc no" /> : <span className="fc" style={{ background: MOODS[r.mood].bg }}><Art mood={MOODS[r.mood]} /></span>}<span className="tx"><b>{say.date(r.day)}</b><span>{r.text}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul>
                    <p className="foot">Only what you logged, side by side. FEMME does not say one thing caused another.{pregnancyId ? ' If your baby is moving less than usual, call your care team now. Do not wait to compare days.' : ''}</p>
                  </section>
                ) : null}
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={1} rail onTab={tab} />
      <div className="tray" {...inert}>{future ? <button className="go" onClick={() => onVisit({ add: true, day })}>Add a visit</button> : <><button className="go" onClick={() => log('')}>Add to this day</button><button className="go2" onClick={() => write(words.find((w) => w.kind === 'journal'))}>Write about it</button></>}</div>
      {sheet && (sheet !== 'item' || open1) ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'care' ? <p style={{ marginTop: 8, fontSize: 18 }}>{care?.body}</p> : null}
            {sheet === 'help' || sheet === 'care' ? <HelpNow resources={help} /> : null}
            {sheet === 'write' ? (
              <form onSubmit={keep}>
                <label htmlFor="day-words" style={{ display: 'block', marginTop: 8, color: 'var(--soft)' }}>Only you see this. A few words are enough.</label>
                <textarea id="day-words" className="note" maxLength={post.current?.kind === 'note' ? 2000 : 10000} value={draft} onChange={(e) => setDraft(e.target.value)} aria-describedby={err ? 'day-err' : undefined} />
                {err ? <p id="day-err" role="alert" style={{ marginTop: 8, fontWeight: 600 }}>{err}</p> : null}
                <div className="two"><button className="go" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>{post.current?.kind === 'journal' && post.current.id ? <button type="button" className="go2" disabled={busy} onClick={() => remove({ name: 'Your words', remove: `/health/journal/${post.current.id}` })}>Remove</button> : null}</div>
                <p style={{ marginTop: 12, fontSize: 16 }}>FEMME does not watch these notes. If you are in danger, <button type="button" className="txt" onClick={() => open('help')}>get help now</button>.</p>
              </form>
            ) : null}
            {sheet === 'item' ? (
              <div style={{ marginTop: 8 }}>
                {open1.strength ? <><p id="how">How strong was it?</p><div className="lv" role="group" aria-labelledby="how">{STRONG.map((s, i) => <button key={s} aria-pressed={open1.level === i} disabled={busy} onClick={() => strength(open1, i)}><span className="pw"><i className={i <= (open1.level ?? -1) ? 'leaf' : 'leaf off'} style={{ width: 14 + i * 4, height: 14 + i * 4 }} /></span>{upper(s)}</button>)}</div></> : null}
                <dl>
                  <div className="fact"><dt>When</dt><dd>{whenOf(open1, day) || 'That day, no time given'}</dd></div>
                  {more ? <div className="fact"><dt>Details</dt><dd>{upper(more)}</dd></div> : null}
                  {open1.note ? <div className="fact"><dt>You wrote</dt><dd>{open1.note}</dd></div> : null}
                  <div className="fact"><dt>Came from</dt><dd>{open1.source}</dd></div>
                  {open1.history ? <div className="fact"><dt>Changes</dt><dd>You changed this <button className="txt see" aria-expanded={!!past} onClick={() => history(open1)}>{past ? 'Hide' : 'See how'}</button>{past?.map((p, i) => <span className="was" key={i}>{p}</span>)}</dd></div> : null}
                </dl>
                {err ? <p role="alert" style={{ marginTop: 10, fontWeight: 600 }}>{err}</p> : null}
                <div className="two">
                  {open1.edit === 'days' ? <button className="go" onClick={() => { shut(); onPeriods(); }}>Edit period days</button> : open1.edit ? <button className="go" onClick={() => log(open1.edit)}>Change in Log</button> : null}
                  {open1.remove && !open1.waiting ? <button className="go2" disabled={busy} onClick={() => remove(open1)}>{open1.one ?? 'Remove'}</button> : null}
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.words}</span>{toast.undo ? <button onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
