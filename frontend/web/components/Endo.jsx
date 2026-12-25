'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import { api } from '../lib/api';
import { NAME, PART_OF } from '../lib/areas.js';
import { many, say } from '../lib/calendar.js';
import { IMPACT, LENS, LINES, MOST, PAPER, POS, PRIVATE, REPLY, answersOf, askAbout, dosesBy, inCycle, lastPain, lastWords, leadOf, othersOf, painDays, painMore, partFor, periodsOf, sameBody, seen as seenIn, spanWords, spotsOf, stopsOf, strengthOf, strongest, whenOf, whereWords } from '../lib/endo.js';
import { ICON as I } from '../lib/icons.js';
import { dayOf } from '../lib/log.js';
import { SPANS, cyclesOf, dayWord, paperOf, rangeOf, scaleOf, sinceOf, tagOf } from '../lib/pcos.js';
import BodyView from './BodyView.jsx';
import { HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', RIGHT = 'M9 5l7 7-7 7', LOCK = 'M7 11V8a5 5 0 0 1 10 0v3M5.500 11h13v9h-13z', SPACE = '/health/profile/me/modules/endometriosis', HOME = '/health/modules/endometriosis', SYM = '/health/symptoms', MED = '/health/medications', TOLD = '/health/modules/pain';
const CLOSE = { at: [0, 0.54, 0.5], zoom: 3.3, rot: 0.16, tilt: 0 }; // the lower half of her tummy
const up = (t) => t.replace(/^./, (x) => x.toUpperCase()), onDay = (d, today) => dayWord(d, today).replace(/^(?=\d)/, 'on ');

/** Everything about her endometriosis together: where it hurts, whether that was in a period, what it stopped her doing, what she said after a medicine, and a summary to show. It lies over whatever opened it. */
export default function Endo({ today, stage, night, covered, stamp, at = 0, onBody, onPeriods, onMeds, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [meds, setMeds] = useState(null);
  const [lens, setLens] = useState(0), [part, setPart] = useState('tummy'), [every, setEvery] = useState(false), [older, setOlder] = useState(false);
  const [sheet, setSheet] = useState(''), [one, setOne] = useState(null), [choice, setChoice] = useState(null), [span, setSpan] = useState('6'), [own, setOwn] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]), [warn, setWarn] = useState(null);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), body = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), asked = useRef(0), working = useRef(false), mine = useRef(false), keys = useRef(new Map()), after = useRef(null), made = useRef(new Map());
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her records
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
      try { await api('GET', `${HOME}?from=${today.slice(0, 7)}-01`); } catch (error) { if (error.status !== 404) throw error; if (live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [entries, history, conditions] = await Promise.all([api('GET', SYM), api('GET', '/health/cycles/history'), api('GET', '/health/conditions')]);
      const told = await detailsOf(sinceOf(cyclesOf(history.cycles, today, stage).slice(0, MOST), today));
      if (!live.current || me !== turnNo.current) return;
      setOff(false); made.current = new Map();
      setData({ entries, history: history.cycles, details: told.out, whole: told.whole, conditions: conditions.filter((c) => c.termCode === 'ENDOMETRIOSIS') });
      named();
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  /** Her medicines with their doses: the names for her answers, and which dose to ask about. */
  const named = async () => {
    const me = asked.current += 1;
    try {
      const list = await quiet(api('GET', MED)), whole = await Promise.all((list ?? []).slice(0, 15).map(async (m) => ({ ...m, doses: (await quiet(api('GET', `${MED}/${m.id}/doses`))) ?? [] })));
      if (live.current && me === asked.current) setMeds(whole);
    } catch (error) { lost(error); }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) mine.current = false; else load(true); }, [stamp]);
  const changed = () => { mine.current = true; onChanged(); };

  // ---- what is on show
  const cycles = useMemo(() => cyclesOf(data?.history ?? [], today, stage).slice(0, MOST), [data?.history, today, stage]), since = sinceOf(cycles, today), scale = scaleOf(cycles);
  const days = useMemo(() => painDays(data?.entries ?? [], data?.details ?? new Map(), periodsOf(data?.history ?? []), since, today), [data, since, today]);
  const shown = seenIn(days, lens), spots = useMemo(() => spotsOf(seenIn(days, lens)), [days, lens]), doses = useMemo(() => dosesBy(meds ?? []), [meds]);
  const answers = useMemo(() => answersOf(data?.entries ?? [], data?.details ?? new Map(), doses), [data, doses]), ask = data?.whole && meds ? askAbout(days, answers, doses, today) : null, again = data ? lastPain(data.entries, today) : { today: null, last: null };
  const look = (i) => { setLens(i); setToast(null); setPart(partFor(spotsOf(seenIn(days, i)).rows)); setTimeout(() => body.current?.look(), 0); };
  const first = useRef(true);
  useEffect(() => { if (data && first.current) { first.current = false; setPart(partFor(spots.rows)); } }, [data]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ endo: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet && !then.current) { window.history.pushState({ endo: true }, ''); if (sheet === 'paper') { setErr(''); setSheet('doc'); } else shut(); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href]')], a = all[0], z = all.at(-1);
      if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); } else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);

  // ---- small things
  const goBack = useRef(false);
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const open = (k, what = null) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(null); setOne(what); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const shut = (saved) => { if (working.current && saved !== true) return; setSheet(''); setErr(''); goBack.current = true; const next = after.current; after.current = null; next?.(); };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  /** Another screen opens on top; coming back lands on the button that led there. */
  const lead = (work) => { shut(); setTimeout(work, 0); };
  /** One thing at a time, so that two quick taps never save twice. In a sheet, what went wrong is said there. */
  const run = async (what, work, inSheet) => {
    if (working.current) return;
    working.current = true; setBusy(what); setErr('');
    try { await work(); } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) { working.current = false; if (sheet) shut(); load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else if (inSheet) setErr(words(error, what === 'read' ? 'That didn’t open.' : 'That didn’t save.')); else tell(words(error, 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never adds it twice. */
  const once = async (path, what) => {
    const name = path + JSON.stringify(what.body), kept = keys.current.get(name) ?? { key: crypto.randomUUID(), more: what.now?.() ?? {} };
    keys.current.set(name, kept);
    try { const got = await api('POST', path, { ...what.body, ...kept.more }, kept.key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  /** Kept beside the page too, so an Undo pressed later knows of a record made since. */
  const keep = (id, d) => { made.current.set(id, d.id); setData((x) => ({ ...x, details: new Map(x.details).set(id, { ...x.details.get(id), ...d }) })); };
  /** The record that holds what she said about one pain; it is made the first time there is something to say. */
  const detailFor = async (entry) => { const had = made.current.get(entry.id) ?? data.details.get(entry.id)?.id; return had ? api('GET', `${TOLD}/details/${had}`) : once(`${TOLD}/symptoms/${entry.id}/details`, { body: { details: {} } }); };
  const map = () => lead(() => onBody());
  /** Today's entry, copied from her last one: the place, how strong and what it felt like. The private answers are never copied. */
  const same = () => run('same', async () => {
    const from = again.last, feels = data.details.get(from.id)?.feels ?? [], rec = await once(SYM, { body: sameBody(from), now: () => ({ startedAt: new Date().toISOString() }) });
    let told = null;
    if (feels.length) try { told = await api('POST', `${TOLD}/symptoms/${rec.id}/details`, { details: { feels } }, crypto.randomUUID()); } catch (error) { if (error.status === 401) throw error; await quiet(api('DELETE', `${SYM}/${rec.id}`)); throw error; }
    if (!live.current) return;
    setData((d) => ({ ...d, entries: [rec, ...d.entries], details: told ? new Map(d.details).set(rec.id, told) : d.details })); changed();
    after.current = () => tell('Pain logged for today', () => run('undo', async () => { await api('DELETE', `${SYM}/${rec.id}`); setData((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== rec.id) })); changed(); tell('Undone'); }));
    const found = await guidance(rec);
    if (!live.current) return;
    if (found) { setWarn(found); helpResources().then((r) => live.current && setHelp(r), lost); setSheet('warn'); } else { setOne({ entry: rec, day: today }); setChoice(null); setSheet('impact'); }
  }, true);
  const setImpact = async (entry, k) => { const d = await detailFor(entry); keep(entry.id, d); const got = await api('PATCH', `${TOLD}/details/${d.id}`, { details: { dailyImpact: k }, expectedRevision: d.revision }); keep(entry.id, got); };
  const saveImpact = () => run('impact', async () => {
    const { entry } = one, was = data.details.get(entry.id)?.dailyImpact ?? null; await setImpact(entry, IMPACT[choice][0]); if (!live.current) return;
    const plain = !after.current; shut(true); changed(); if (plain) tell('Saved', () => run('undo', async () => { await setImpact(entry, was); changed(); tell('Undone'); }));
  }, true);
  const saveReply = () => run('reply', async () => {
    const response = REPLY[choice][0], entry = one.entry ?? data.entries.find((e) => data.details.get(e.id)?.id === one.detail), d = await detailFor(entry); keep(entry.id, d);
    const was = d.medicines.find((m) => m.doseLogId === one.id);
    if (was) await api('PATCH', `${TOLD}/medicines/${was.id}`, { response, expectedRevision: was.revision }); else await once(`${TOLD}/details/${d.id}/medicines`, { body: { doseLogId: one.id, response } });
    const fresh = async () => keep(entry.id, await api('GET', `${TOLD}/details/${d.id}`));
    await fresh(); if (!live.current) return;
    shut(true); changed();
    tell('Saved', () => run('undo', async () => { const now = (await api('GET', `${TOLD}/details/${d.id}`)).medicines.find((m) => m.doseLogId === one.id); if (now) await (was ? api('PATCH', `${TOLD}/medicines/${now.id}`, { response: was.response, expectedRevision: now.revision }) : api('DELETE', `${TOLD}/medicines/${now.id}`)); await fresh(); changed(); tell('Undone'); }));
  }, true);
  const ids = (data?.conditions ?? []).map((c) => c.id), linked = (meds ?? []).filter((m) => ids.includes(m.conditionId));
  const report = (to) => run('read', async () => { const got = await api('GET', `${HOME}/report${rangeOf(to, today)}`); if (live.current) setOne({ raw: got, span: to }); }, true);
  const doctor = () => { open('doc'); setSpan('6'); setOwn(false); report('6'); };
  const spans = (to) => { if (working.current) return; setSpan(to); report(to); };
  const paper = useMemo(() => (one?.raw ? paperOf(one.raw, data.conditions, linked, { ...PAPER, more: (i) => painMore(i, own, doses) }) : []), [one, own, doses, data?.conditions]);
  /** The browser's own print window, where she can also save it. A small page of its own, so nothing else is on the paper. */
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, add = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = 'My endometriosis summary'; add(d.head, 'style', 'body{font:12pt/1.4 system-ui,sans-serif;color:#000;margin:0}h1{font-size:20pt;margin:0 0 4pt}h2{font-size:14pt;margin:16pt 0 4pt;break-after:avoid}p{margin:0 0 3pt;break-inside:avoid}b{display:inline-block;min-width:105pt;font-weight:600}');
    add(d.body, 'h1', 'My endometriosis summary'); add(d.body, 'p', about);
    for (const p of paper) { add(d.body, 'h2', `${p.name}: ${p.count.toLowerCase()}`); for (const [day, text] of p.lines) { const l = add(d.body, 'p'); add(l, 'b', day); l.append(` ${text}`); } if (p.cut > 0) add(d.body, 'p', `${p.cut} more are not shown here.`); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };

  // ---- the page
  const wait = !!busy, plus = <Icon d={I.plus} size={22} width={2.2} />, chev = <Icon d={RIGHT} width={2} />, about = `Written on ${say.date(today)} ${today.slice(0, 4)}. ${span === 'all' ? 'Everything recorded' : `The last ${span} months`} in FEMME. These are her own entries. They were not checked by a doctor.`;
  const row = (key, name, what, tap, end = chev) => <li key={key}><button onClick={tap}><span><b>{name}</b>{what ? <span className="s">{what}</span> : null}</span>{end}</button></li>;
  const place = (k) => tell(spots.count[k] ? `${NAME[k]}: ${LENS[lens].none} on ${many(spots.count[k], 'day')}` : `${NAME[k]}: no ${LENS[lens].none} logged here`);
  const show = (r) => { if (!r.keys.length) return tell(`${r.name}: this place is inside, so it can’t be shown on the body.`); setToast(null); setPart(PART_OF[r.keys[0]]); setTimeout(() => body.current?.look(), 0); };
  const picture = (glow, label) => <BodyView ref={body} part={part} own="tummy" cam={part === 'tummy' ? CLOSE : undefined} glow={glow} night={night} label={label} onPart={setPart} onArea={off ? () => {} : place} onList={() => box.current?.focus()} />;
  const where = () => {
    const [title, sub] = leadOf(lens, shown, spots.rows, since, today), top = spots.rows[0]?.n ?? 1;
    return (
      <div className="pcs"><h2 aria-live="polite">{title}</h2><p className="foot">{sub}</p>
        <div className="chips" role="group" aria-label="Which pain to show">{LENS.map((l, i) => <button key={l.name} className="chip" aria-pressed={i === lens} onClick={() => look(i)}>{l.name}</button>)}</div>
        <div className="wh">{picture(spots.glow, `A woman’s body, tummy and hips. ${spots.rows.length ? spots.rows.map((r) => `${r.name}, ${many(r.n, 'day')}`).join('. ') : 'No pain with a place logged'}`)}
          <div>{spots.rows.length ? <div className="pcb">{spots.rows.slice(0, 5).map((r) => <button key={r.id} aria-label={`${r.name}, ${many(r.n, 'day')}. Show it on the body`} onClick={() => show(r)}><b>{r.name}</b><span>{many(r.n, 'day')}</span><i><u style={{ width: `${(100 * r.n) / top}%` }} /></i></button>)}</div> : null}
            <div className="pca"><button className="add1" onClick={() => (again.today || !again.last || stage === 'PREGNANT' || stage === 'POSTPARTUM' ? onBody() : open('log'))}>{plus}Log pain</button></div></div></div>
      </div>
    );
  };
  const when = () => {
    const w = whenOf(days, cycles, stage), pct = (n) => `${(100 * n) / scale.max}%`, lines = cycles.slice(0, every ? MOST : LINES), placed = w.during + w.outside;
    return (
      <div className="pcs"><h2>{w.title}</h2>
        {!cycles.length ? <><p className="foot">Add the periods you remember, and FEMME can show which pain days were in one.</p><div className="pca"><button className="add1" onClick={onPeriods}>{plus}Add my periods</button></div></> : <>
          {placed ? <><div className="spl" aria-hidden="true">{w.during ? <i style={{ flex: w.during }} /> : null}{w.outside ? <i className="o" style={{ flex: w.outside }} /> : null}</div><p className="spk"><span><b>{many(w.during, 'day')}</b>in your period</span><span><b>{many(w.outside, 'day')}</b>on other days</span></p></> : null}
          {w.wait ? <p className="foot">{w.wait}</p> : null}{w.missing ? <button className="txt" onClick={onPeriods}>Add or complete periods</button> : null}
          <p className="foot">Each line is one cycle, from one period to the next. A taller bar is stronger pain.</p>
          <ul className="pcl enc">{lines.map((c) => { const marks = inCycle(c, days), tag = tagOf(c, stage); return (
            <li key={c.id}><button className="pcr" aria-label={`Cycle from ${dayWord(c.start, today)}, ${tag}. ${marks.length ? `Pain on ${marks.map((d) => `day ${d.n}${d.strength ? `, ${d.strength}` : ''}`).join('; ')}` : 'No pain logged'}`} onClick={() => open('cycle', c)}>
              <span className="pch"><b>{up(dayWord(c.start, today))}</b><span>{marks.length ? (strongest(marks) ? `strongest ${strongest(marks).replace(/ of 10$/, '').toLowerCase()}` : many(marks.length, 'pain day')) : 'no pain logged'}</span></span>
              <span className="ent"><span className={`enw${c.open || c.aside ? ' open' : ''}`} style={{ width: pct(c.drawn) }} />{marks.filter((d) => d.n <= c.drawn).map((d) => <u key={d.n} className={`p${d.pos.toLowerCase()}${d.score === null ? ' na' : ''}${LENS[lens].pos && LENS[lens].pos !== d.pos ? ' dim' : ''}`} style={{ left: pct(d.n - 0.5), height: `${d.score === null ? 34 : Math.max(8, d.score * 10)}%` }} />)}<span className={`pz${c.bleed ? '' : ' un'}`} style={{ width: pct(Math.min(c.bleed ?? 1, c.drawn)) }} /></span>
            </button></li>); })}</ul>
          <div className="pcx" aria-hidden="true">{scale.marks.map((n, i) => <span key={n} style={{ left: i ? pct(n) : 0 }}>{i ? n : 'Day 1'}</span>)}</div>
          <p className="pck"><span><i className="e3" />Period</span><span><i className="e1" />Pain in it</span><span><i className="e2" />Pain on other days</span></p>
          {cycles.length > LINES ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer cycles' : `Show ${cycles.length} cycles`}</button> : null}
        </>}
      </div>
    );
  };
  const rest = () => {
    const stops = stopsOf(days), others = othersOf(data.entries, since, today), un = stops.unsaid, answer = () => { setChoice(null); open('impact', { entry: un[0].entry, day: un[0].day }); };
    return (
      <>
        {!data.whole ? <div className="pcs"><h2>What it stopped you doing</h2><p className="foot">Your answers could not be read just now.</p><button className="txt" onClick={() => load(true)}>Try again</button></div> : days.length ? <div className="pcs"><h2>{stops.title}</h2>
          <p className="foot">{stops.rows.length ? 'Each dot is one day with pain.' : 'Say it for one day, and it starts to show here.'}</p>
          {stops.rows.length ? <ul className="stp">{stops.rows.map((r) => <li key={r.k}><b>{r.name}</b><span className={`dots s${r.k}`} aria-hidden="true">{Array.from({ length: r.n }, (_, i) => <i key={i} />)}</span><span>{r.n ? many(r.n, 'day') : 'No days'}</span></li>)}</ul> : null}
          {un.length ? <button className="txt" onClick={answer}>{`${many(un.length, 'pain day')} without an answer`}</button> : null}</div> : null}
        {data.whole ? <div className="pcs"><h2>What you said after a medicine</h2>
          {answers.length ? <><p className="foot">This is how it felt to you. It does not show that a medicine works.</p><ul className="cdl">{answers.slice(0, older ? 30 : 3).map((a) => row(a.id, a.said, `${a.name}, ${dayWord(a.day, today)}`, () => { setChoice(REPLY.findIndex(([k]) => k === a.response)); open('reply', a); }))}</ul></> : <p className="foot">{ask ? 'Say if it helped, so you remember when you see your doctor.' : 'When you mark a medicine as taken on a day with pain, you can say here if it helped.'}</p>}
          {answers.length > 3 ? <button className="txt" onClick={() => setOlder(!older)}>{older ? 'Show fewer' : 'Show older answers'}</button> : null}
          <div className="pca">{ask ? <button className="ln" onClick={() => { setChoice(null); open('reply', ask); }}>{`Did ${ask.name} help ${onDay(ask.day, today)}?`}</button> : answers.length ? null : <button className="txt" onClick={onMeds}>Open medicines</button>}</div></div> : null}
        <div className="pcs"><h2>What else you logged</h2>{others.length ? <ul className="cdl">{others.map((o) => row(o.name, o.name, `${many(o.n, 'day')} since ${say.month(since)}`, () => onBody('all')))}</ul> : <><p className="foot">Nothing else yet. Tiredness, an upset tummy, bladder symptoms and low mood show here.</p><button className="txt" onClick={() => onBody('all')}>Log one</button></>}</div>
        {data.whole ? <div className="pcs"><button className="own" onClick={() => open('private')}><span className="lk"><Icon d={LOCK} size={22} /></span><span><b>Private answers</b><span className="s">Pain with sex, opening bowels or passing urine. Only you can see them.</span></span>{chev}</button></div> : null}
        <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put the days, places and what you felt in one summary you can show{Capacitor.isNativePlatform() ? '' : ' or print'}.</p><button onClick={doctor}>Make my summary</button></div></div>
        <p className="foot">FEMME counts what you log. It does not say what causes your pain, or tell you to start or stop a medicine. If something feels wrong, <button className="txt" onClick={() => open('help')}>get help now</button>. This page has not been checked by a doctor yet.</p>
      </>
    );
  };

  // ---- the sheets
  const wrongSaid = err ? <p className="err" role="alert">{err}</p> : null, reading = <p className="cdo" role="status">Opening…</p>;
  const pickOne = (list, name) => <div className="big4" role="group" aria-label={name}>{list.map(([k, said], i) => <button key={k} aria-pressed={choice === i} disabled={wait} onClick={() => setChoice(i)}>{said}</button>)}</div>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={help} />;
    if (sheet === 'warn') return <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={help} /></>;
    if (sheet === 'log') { const l = again.last; return <><p className="cdo">Last time, {dayWord(dayOf(l), today)}:</p><p className="cdo pcg">{lastWords(l)}</p>{strengthOf(l) ? <p className="cdo s">{strengthOf(l)}</p> : null}{wrongSaid}<div className="two"><button className="go" disabled={wait} onClick={same}>{busy === 'same' ? 'Saving…' : 'Same today'}</button><button className="ln" disabled={wait} onClick={map}>Something different</button></div><p className="cdo s">“Something different” opens the body, so you can tap the exact place.</p></>; }
    if (sheet === 'impact') return <><p className="cdo">{one.day === today ? 'Today. ' : `${up(dayWord(one.day, today))}. `}Think of work, study, home or seeing people.</p>{pickOne(IMPACT, 'What it stopped')}{wrongSaid}<div className="two"><button className="go" disabled={wait || choice === null} onClick={saveImpact}>{busy === 'impact' ? 'Saving…' : 'Save'}</button><button className="ln" disabled={wait} onClick={() => shut()}>Skip this</button></div></>;
    if (sheet === 'reply') return <><p className="cdo">{one.name}, taken {onDay(one.day, today)}.</p>{pickOne(REPLY, 'Did it help')}{wrongSaid}<div className="two"><button className="go" disabled={wait || choice === null} onClick={saveReply}>{busy === 'reply' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'cycle') { const marks = inCycle(one, days); return <><p className="cdo">{tagOf(one, stage)}. {one.bleed ? `Period ${many(one.bleed, 'day')}` : 'The last day of this period is not written down'}.</p>{marks.length ? <ul className="pcf">{marks.map((d) => <li key={d.day}><span>{up(dayWord(d.day, today))}<span className="s">{[whereWords(d), POS[d.pos], d.impact === null ? '' : `Stopped you doing: ${IMPACT[d.impact][2].toLowerCase()}`].filter(Boolean).join('. ')}</span></span><b>{d.strength}</b></li>)}</ul> : <p className="cdo">No pain logged in this cycle.</p>}<div className="cde"><button className="txt" onClick={() => lead(onPeriods)}>Change my periods</button></div></>; }
    if (sheet === 'private') return <><p className="cdo">You can add these when you log pelvic pain on the body. They are not used in Insights, and nobody you share records with can see them. They go in a summary only if you add them.</p><ul className="pcf">{PRIVATE.map(([k, name]) => { const n = days.filter((d) => d.own.includes(k)).length; return <li key={k}><span>{name}</span><b>{n ? many(n, 'day') : 'Not logged'}</b></li>; })}</ul><p className="cdo s">Counted since {say.date(since)}.</p></>;
    if (sheet === 'doc') return <><div className="chips" role="group" aria-label="How far back?">{SPANS.map(([k, n]) => <button key={k} className="chip" aria-pressed={span === k} onClick={() => spans(k)}>{n}</button>)}</div>{err ? <>{wrongSaid}<div className="two"><button className="go" onClick={() => report(span)}>Try again</button></div></> : one?.span !== span ? reading : <><ul className="pcf">{paper.map((p) => <li key={p.key}><span>{p.name}</span><b>{p.count}</b></li>)}</ul><button className="sws" role="switch" aria-checked={own} onClick={() => setOwn(!own)}><span><b>Add my private answers</b><span className="s">Left out unless you turn this on</span></span><span className="sk" /></button><p className="cdo s">Notes you wrote with a record can be in it too. Nothing is sent. You choose who sees it.</p><div className="two"><button className="go" onClick={() => { setErr(''); setSheet('paper'); }}>Open my summary</button></div></>}</>;
    return <><p className="cdo s">{about}{own ? ' Your private answers are in it.' : ''}</p>{paper.filter((p) => p.n).map((p) => <div className="pcq" key={p.key}><h3>{p.name}: {p.count}</h3><ul>{p.lines.map(([d, t], i) => <li key={i}><span className="s">{d}</span>{t}</li>)}</ul>{p.cut > 0 ? <p className="s">{p.cut} more are not shown here.</p> : null}</div>)}{paper.some((p) => !p.n) ? <p className="cdo s">Nothing recorded{span === 'all' ? '' : ' in this time'}: {paper.filter((p) => !p.n).map((p) => p.name.toLowerCase()).join('; ')}.</p> : null}{Capacitor.isNativePlatform() ? null : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</>;
  };
  const title = { help: 'Get help now', warn: warn?.title ?? 'Please get advice about this', log: 'Pain today?', impact: 'What did it stop you doing?', reply: 'Did it help?', cycle: sheet === 'cycle' && one ? spanWords(one, today) : '', private: 'Only for you', doc: 'Your pain summary', paper: 'My endometriosis summary' }[sheet];
  const inert = sheet || covered ? { inert: true } : {};

  return (
    <div className={`fm fu sg mj ev1 cd1 pc1 en1${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Endometriosis</h1><button className="help" onClick={() => open('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : off ? <section className="c1" aria-label="Your endometriosis space"><div className="pcs"><h2>One place for your endometriosis</h2><p className="foot">Where it hurts, when, what it stops you doing and what you said after a medicine. It uses what you have already logged, so there is nothing to type again.</p>{picture({}, 'A woman’s body, tummy and hips')}<div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>
              : !data ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your endometriosis space</p></section>
                : <><section className="c1" aria-label="Pain, places and cycles">{where()}{when()}</section><section className="c2" aria-label="What it stops, medicines and your summary">{rest()}</section></>}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet && title ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => shut()} />
          <div className={`sheet${sheet === 'paper' ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={() => shut()}><Icon d={X} width={2} /></button></div>
            {inside()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.what}</span>{toast.undo ? <button disabled={wait} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
