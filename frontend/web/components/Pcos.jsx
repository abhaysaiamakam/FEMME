'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import { api } from '../lib/api';
import { NAME, PART_OF } from '../lib/areas.js';
import { many, say } from '../lib/calendar.js';
import { dayOf } from '../lib/log.js';
import { ICON as I } from '../lib/icons.js';
import { LENS, SHOWN, SPANS, changesOf, cycleLead, cyclesOf, dayWord, daysIn, dosesOf, howWas, labName, labValue, labWords, labsOf, lastOf, leadOf, mayMiss, medWords, paperOf, paragraphs, partOf, rangeOf, runs, sameBody, scaleOf, sinceOf, tagOf } from '../lib/pcos.js';
import BodyView from './BodyView.jsx';
import { HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', RIGHT = 'M9 5l7 7-7 7', TICK = 'M6 12.5l4 4 8-9', SPACE = '/health/profile/me/modules/pcos', HOME = '/health/modules/pcos', SYM = '/health/symptoms', MED = '/health/medications';
const TOP = { at: [0, 6.45, 0.5], zoom: 4.9, rot: 0.3, tilt: 0.62 }; // looking down on her hair
const NONE = { today: false, last: null };

/** Everything about her PCOS together: where and when skin and hair change, her cycles, medicines, results and a summary to show. It lies over whatever opened it. */
export default function Pcos({ today, stage, night, covered, stamp, at = 0, onBody, onPeriods, onMeds, onDocs, onMeasure, onEvery, onMind, onConditions, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [doses, setDoses] = useState('');
  const [lens, setLens] = useState(0), [part, setPart] = useState('head'), [every, setEvery] = useState(false);
  const [sheet, setSheet] = useState(''), [one, setOne] = useState(null), [pick, setPick] = useState([]), [span, setSpan] = useState('6'), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), body = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), asked = useRef(0), working = useRef(false), mine = useRef(false), keys = useRef(new Map());
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her records
  /** The wider areas kept with her skin and hair entries, by entry; a page that cannot be read only leaves the exact places. */
  const areasOf = async () => {
    const out = new Map();
    for (let next = '', n = 0; n < 5; n += 1) {
      const page = await quiet(api('GET', `${HOME}?section=symptoms&limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`));
      for (const i of page?.data ?? []) if (i.bodyAreas) out.set(i.provenance.sourceId, i.bodyAreas.areas);
      next = page?.nextCursor;
      if (!next) break;
    }
    return out;
  };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let month;
      try { month = await api('GET', `${HOME}?from=${today.slice(0, 7)}-01`); } catch (error) { if (error.status !== 404) throw error; if (live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
      const [entries, history, meds, labs, conditions, weight, reads, areas] = await Promise.all([api('GET', SYM), api('GET', '/health/cycles/history'), api('GET', MED), quiet(api('GET', '/health/laboratory-results')), api('GET', '/health/conditions'), quiet(api('GET', '/health/measurements?type=WEIGHT&limit=1')), quiet(api('GET', '/content?language=en&healthDomain=pcos')), areasOf()]);
      if (!live.current || me !== turnNo.current) return;
      setOff(false);
      setData({ entries, history: history.cycles, meds, labs, conditions: conditions.filter((c) => c.termCode === 'PCOS'), weight: weight?.data[0] ?? null, reads: reads?.data ?? [], areas, month: Object.fromEntries(month.sections.map((s) => [s.section, s.total])) });
      count();
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  // how often she took what she linked; when it cannot be worked out it is simply not shown
  const count = async () => { const me = asked.current += 1; try { const got = await quiet(api('GET', `${HOME}/summary`)); if (live.current && me === asked.current) setDoses(dosesOf(got?.summary, today)); } catch (error) { lost(error); } };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) mine.current = false; else load(true); }, [stamp]);
  const changed = () => { mine.current = true; onChanged(); };

  // ---- what is on show
  const L = LENS[lens], cycles = useMemo(() => cyclesOf(data?.history ?? [], today, stage), [data?.history, today, stage]), shown = every ? cycles : cycles.slice(0, SHOWN), since = sinceOf(shown, today);
  const found = useMemo(() => LENS.map((l) => changesOf(data?.entries ?? [], data?.areas ?? new Map(), l.term, since, today)), [data, since, today]), F = found[lens], again = data ? lastOf(data.entries, L.term, today) : NONE, scale = scaleOf(shown);
  const look = (i) => { setLens(i); setToast(null); setPart(partOf(found[i].rows[0])); setTimeout(() => body.current?.look(), 0); };
  const first = useRef(true);
  useEffect(() => { if (data && first.current) { first.current = false; setPart(partOf(F.rows[0])); } }, [data]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ pcos: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet && !then.current) { window.history.pushState({ pcos: true }, ''); if (sheet === 'paper') { setErr(''); setSheet('doc'); } else shut(); return; }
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
  const shut = (saved) => { if (working.current && saved !== true) return; setSheet(''); setErr(''); goBack.current = true; };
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
  /** Today's entry, copied from her last one: the place, how much and what it was like. */
  const same = () => run('same', async () => {
    const from = again.last, areas = data.areas.get(from.id), rec = await once(SYM, { body: sameBody(from), now: () => ({ startedAt: new Date().toISOString() }) });
    if (areas?.length) try { await api('POST', `${HOME}/symptoms/${rec.id}/areas`, { areas }, crypto.randomUUID()); } catch (error) { if (error.status !== 409) { if (error.status !== 401) await quiet(api('DELETE', `${SYM}/${rec.id}`)); throw error; } }
    if (!live.current) return;
    setData((d) => ({ ...d, entries: [rec, ...d.entries], areas: areas ? new Map(d.areas).set(rec.id, areas) : d.areas })); shut(true); changed();
    tell('Logged for today', () => run('undo', async () => { await api('DELETE', `${SYM}/${rec.id}`); setData((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== rec.id) })); changed(); tell('Undone'); }));
  }, true);
  const ids = (data?.conditions ?? []).map((c) => c.id), linked = (data?.meds ?? []).filter((m) => ids.includes(m.conditionId)), now = (data?.meds ?? []).filter((m) => m.status === 'ACTIVE' || ids.includes(m.conditionId));
  /** Links or unlinks each medicine she changed, and says how to put every one back where it was. */
  const link = async (list) => { const done = []; for (const [m, to] of list) { const got = await api('PATCH', `${MED}/${m.id}`, { conditionId: to, expectedRevision: m.revision }); done.push([got, m.conditionId]); setData((d) => ({ ...d, meds: d.meds.map((x) => (x.id === got.id ? got : x)) })); } count(); return done; };
  const saveMeds = () => {
    const list = now.filter((m) => pick.includes(m.id) !== ids.includes(m.conditionId)).map((m) => [m, pick.includes(m.id) ? ids[0] : null]);
    if (!list.length) return shut();
    run('meds', async () => { const done = await link(list); shut(true); onChanged(); mine.current = true; tell('Saved', () => run('undo', async () => { await link(done); changed(); tell('Undone'); })); }, true);
  };
  const read = (r) => { open('read', { title: r.title }); run('read', async () => { const got = await api('GET', `/content/${r.key}?language=en`); if (live.current) setOne(got); }, true); };
  const report = (to) => run('read', async () => { const got = await api('GET', `${HOME}/report${rangeOf(to, today)}`); if (live.current) setOne({ paper: paperOf(got, data.conditions, linked), span: to }); }, true);
  const doctor = () => { open('doc'); setSpan('6'); report('6'); };
  const spans = (to) => { if (working.current) return; setSpan(to); report(to); };
  /** The browser's own print window, where she can also save it. A small page of its own, so nothing else is on the paper. */
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, add = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = 'My PCOS summary'; add(d.head, 'style', 'body{font:12pt/1.4 system-ui,sans-serif;color:#000;margin:0}h1{font-size:20pt;margin:0 0 4pt}h2{font-size:14pt;margin:16pt 0 4pt;break-after:avoid}p{margin:0 0 3pt;break-inside:avoid}b{display:inline-block;min-width:105pt;font-weight:600}');
    add(d.body, 'h1', 'My PCOS summary'); add(d.body, 'p', about);
    for (const p of one.paper) { add(d.body, 'h2', `${p.name}: ${p.count.toLowerCase()}`); for (const [day, text] of p.lines) { const l = add(d.body, 'p'); add(l, 'b', day); l.append(` ${text}`); } if (p.cut > 0) add(d.body, 'p', `${p.cut} more are not shown here.`); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };

  // ---- the page
  const wait = !!busy, plus = <Icon d={I.plus} size={22} width={2.2} />, chev = <Icon d={RIGHT} width={2} />, about = `Written on ${say.date(today)} ${today.slice(0, 4)}. ${span === 'all' ? 'Everything recorded' : `The last ${span} months`} in FEMME. These are her own entries. They were not checked by a doctor.`;
  const row = (key, name, what, tap, end = chev) => <li key={key}><button onClick={tap}><span><b>{name}</b><span className="s">{what}</span></span>{end}</button></li>;
  const place = (k) => tell(F.count[k] ? `${NAME[k]}: ${L.one} on ${many(F.count[k], 'day')}` : `${NAME[k]}: no ${L.one} logged here`);
  const picture = (glow, label) => <BodyView ref={body} part={part} own="head" cam={L.term === 'HAIR_LOSS' && part === 'head' ? TOP : undefined} glow={glow} night={night} label={label} onPart={setPart} onArea={off ? () => {} : place} onList={() => box.current?.focus()} />;
  const where = () => {
    const [title, sub] = leadOf(L, F, since, today), top = F.rows[0]?.n ?? 1;
    return (
      <div className="pcs"><h2 aria-live="polite">{title}</h2><p className="foot">{sub}</p>
        <div className="chips" role="group" aria-label="What to show">{LENS.map((l, i) => <button key={l.term} className="chip" aria-pressed={i === lens} onClick={() => look(i)}>{l.name}</button>)}</div>
        <div className="wh">{picture(F.glow, `A woman’s body, close up. ${F.rows.length ? F.rows.map((r) => `${r.name}, ${many(r.n, 'day')}`).join('. ') : `No ${L.one} logged`}`)}
          <div>{F.rows.length ? <div className="pcb">{F.rows.slice(0, 5).map((r) => <button key={r.id} aria-label={`${r.name}, ${many(r.n, 'day')}. Show it on the body`} onClick={() => { setToast(null); setPart(PART_OF[r.keys[0]]); setTimeout(() => body.current?.look(), 0); }}><b>{r.name}</b><span>{many(r.n, 'day')}</span><i><u style={{ width: `${(100 * r.n) / top}%` }} /></i></button>)}</div> : null}
            <div className="pca"><button className="add1" onClick={() => open('log')}>{plus}Log {L.one}</button></div></div></div>
      </div>
    );
  };
  const when = () => {
    const [title, sub] = cycleLead(cycles, stage), pct = (n) => `${(100 * n) / scale.max}%`, counted = cycles.filter((c) => c.length).length;
    return (
      <div className="pcs"><h2>{title}</h2><p className="foot">{sub}</p>
        {cycles.length ? <>
          <div className="pcx" aria-hidden="true">{scale.marks.map((n, i) => <span key={n} style={{ left: i ? pct(n) : 0 }}>{i ? n : 'Day 1'}</span>)}</div>
          <ul className="pcl">{shown.map((c) => { const marks = daysIn(c, F.days), tag = tagOf(c, stage); return (
            <li key={c.id}><button className="pcr" aria-label={`Cycle from ${dayWord(c.start, today)}. ${tag}. ${c.bleed ? `Period ${many(c.bleed, 'day')}` : 'The end of the period is not written down'}. ${marks.length ? `${L.name} on day ${runs(marks)}` : `No ${L.one} logged`}`} onClick={() => open('cycle', c)}>
              <span className="pch"><b>{dayWord(c.start, today).replace(/^./, (x) => x.toUpperCase())}</b><span>{tag}</span></span>
              <span className="pct"><span className={`pcw${c.open || c.aside ? ' open' : ''}`} style={{ width: pct(c.drawn) }} /><span className={`pcp${c.bleed ? '' : ' un'}`} style={{ width: pct(Math.min(c.bleed ?? 1, c.drawn)) }} />{marks.filter((n) => n <= c.drawn).map((n) => <i key={n} style={{ left: pct(n - 0.5) }} />)}</span>
            </button></li>); })}</ul>
          <p className="pck"><span><i />Period</span><span><i className="d" />You logged {L.one}</span></p></> : null}
        {cycles.length > SHOWN ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `Show all ${cycles.length}`}</button> : null}
        {counted < 2 && stage !== 'PREGNANT' ? <div className="pca"><button className="add1" onClick={onPeriods}>{plus}Add past periods</button></div> : null}
      </div>
    );
  };
  const month = (n, one1) => (n ? `${many(n, one1)} this month` : 'Nothing yet this month');
  const rest = () => {
    const labs = labsOf(data.labs ?? []), w = data.weight, wDay = w && (w.measuredOn?.value ?? w.measuredAt)?.slice(0, 10), m = data.month;
    return (
      <>
        <div className="pcs"><h2>Medicines for PCOS</h2>
          {linked.length ? <ul className="cdl">{linked.map((x) => row(x.id, x.name, `${medWords(x)}${x.status === 'ACTIVE' ? '' : '. Not taken now'}`, onMeds))}</ul> : <p className="foot">{!ids.length ? 'Add PCOS to your conditions first. Then you can say which medicines are for it.' : now.length ? `You have ${many(now.length, 'medicine')} in FEMME. Say which are for PCOS, and they will show here.` : 'You have no medicines in FEMME yet.'}</p>}
          {linked.length && doses ? <p className="foot">{doses}</p> : null}
          <button className="txt" onClick={() => (!ids.length ? onConditions() : now.length ? (setPick(linked.map((x) => x.id)), open('meds')) : onMeds())}>{!ids.length ? 'Open conditions' : !now.length ? 'Open medicines' : linked.length ? 'Change which ones' : 'Choose from my medicines'}</button></div>
        <div className="pcs"><h2>Blood tests</h2>{data.labs === null ? <p className="foot">These could not be read just now.</p> : labs.length ? <><p className="foot">Your latest results, with the range printed on the report.</p><ul className="cdl">{labs.map((g) => row(g.code, labName(g.list[0]), labWords(g.list[0], today), () => open('lab', g), <span className="rt">{labValue(g.list[0])}</span>))}</ul></> : <p className="foot">None yet. When you add a report and check its values, the ones about PCOS show here.</p>}<button className="txt" onClick={onDocs}>{labs.length ? 'Add or see my reports' : 'Add a report'}</button></div>
        <div className="pcs"><h2>Weight, sleep and mood</h2><ul className="cdl">
          {row('w', 'Weight', w ? `Last: ${Number(w.value)} ${w.unit}${wDay ? `, ${dayWord(wDay, today)}` : ''}` : 'Not recorded. Only if you want to.', onMeasure)}
          {row('s', 'Sleep, food and activity', month((m.sleep ?? 0) + (m.food ?? 0) + (m.activity ?? 0), 'record'), onEvery)}
          {row('m', 'Mood and stress', month(m['check-ins'], 'check-in'), onMind)}</ul></div>
        <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put all of this in one summary you can show{Capacitor.isNativePlatform() ? '' : ' or print'}.</p><button onClick={doctor}>Make my summary</button></div></div>
        {data.reads.length ? <div className="pcs"><h2>Good to read</h2><ul className="cdl">{data.reads.map((r) => row(r.key, r.title, 'General information', () => read(r)))}</ul></div> : null}
        <p className="foot">FEMME counts what you log. It gives no score, and does not say what caused what. This page has not been checked by a doctor yet.</p>
      </>
    );
  };

  // ---- the sheets
  const wrongSaid = err ? <p className="err" role="alert">{err}</p> : null, reading = <p className="cdo" role="status">Opening…</p>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={help} />;
    if (sheet === 'log') { const there = () => lead(() => onBody(L.at)); return again.today ? <><p className="cdo">You already logged {L.one} today.</p><div className="two"><button className="go" onClick={there}>Add another place</button></div></>
      : again.last ? <><p className="cdo">Last time, {dayWord(dayOf(again.last), today)}:</p><p className="cdo pcg">{again.last.bodyLocation}</p>{howWas(again.last) ? <p className="cdo s">{howWas(again.last)}</p> : null}{wrongSaid}<div className="two"><button className="go" disabled={wait} onClick={same}>{busy === 'same' ? 'Saving…' : 'Same today'}</button><button className="ln" disabled={wait} onClick={there}>Something different</button></div><p className="cdo s">“Something different” opens the body, so you can tap the exact place.</p></>
        : <><p className="cdo">Tap the exact place on the body, then say how much.</p><div className="two"><button className="go" onClick={there}>Show me the body</button></div></>; }
    if (sheet === 'cycle') { const miss = mayMiss(one, cycles); return <><p className="cdo">{one.paused ? (stage === 'PREGNANT' ? 'The last period before your pregnancy.' : 'The last period you logged.') : one.aside ? 'FEMME does not count this gap as one cycle, because of what else is in your records.' : one.open ? `Today is day ${one.day}.` : `This cycle took ${many(one.length, 'day')}.`}</p>
      <ul className="pcf">{[['Period', one.bleed ? many(one.bleed, 'day') : 'End not written down'], ...LENS.map((l, i) => { const d = daysIn(one, found[i].days); return [l.name, d.length ? `${d.length > 1 ? 'Days' : 'Day'} ${runs(d)}` : 'None logged']; })].map(([n, v]) => <li key={n}><span>{n}</span><b>{v}</b></li>)}</ul>
      {miss ? <p className="cdo">Was there a period in between that is not here? Adding it corrects the lengths.</p> : null}<div className="cde"><button className="txt" onClick={() => lead(onPeriods)}>{miss ? 'Add or change periods' : 'Change my periods'}</button></div></>; }
    if (sheet === 'meds') return <><p className="cdo">Choose the ones you take for PCOS. Only you or your doctor can know this.</p><ul className="cdl">{now.map((x) => { const on = pick.includes(x.id), other = x.conditionId && !ids.includes(x.conditionId); return <li key={x.id}><button aria-pressed={on} disabled={wait} onClick={() => setPick(on ? pick.filter((y) => y !== x.id) : [...pick, x.id])}><span><b>{x.name}</b><span className="s">{other ? 'Linked to another condition now. Choosing it moves it here.' : medWords(x)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.6} /></span></button></li>; })}</ul>{wrongSaid}<div className="two"><button className="go" disabled={wait} onClick={saveMeds}>{busy === 'meds' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'lab') return <><ul className="pcf">{one.list.map((r) => <li key={r.id}><span>{labWords(r, today)}</span><b>{labValue(r)}</b></li>)}</ul><p className="cdo s">These are the values on your reports. FEMME does not say what they mean for you. Ask your doctor.</p></>;
    if (sheet === 'read') return one.body ? <>{paragraphs(one.body).map((t) => <p className="cdo" key={t}>{t}</p>)}{one.sources?.length ? <p className="cdo s">From: {one.sources.map((s) => s.title).join('. ')}.</p> : null}</> : err ? wrongSaid : reading;
    if (sheet === 'doc') return <><div className="chips" role="group" aria-label="How far back?">{SPANS.map(([k, n]) => <button key={k} className="chip" aria-pressed={span === k} onClick={() => spans(k)}>{n}</button>)}</div>{err ? <>{wrongSaid}<div className="two"><button className="go" onClick={() => report(span)}>Try again</button></div></> : one?.span !== span ? reading : <><ul className="pcf">{one.paper.map((p) => <li key={p.key}><span>{p.name}</span><b>{p.count}</b></li>)}</ul><p className="cdo s">Notes you wrote with a record can be in it too. Nothing is sent. You choose who sees it.</p><div className="two"><button className="go" onClick={() => { setErr(''); setSheet('paper'); }}>Open my summary</button></div></>}</>;
    return <><p className="cdo s">{about}</p>{one.paper.filter((p) => p.n).map((p) => <div className="pcq" key={p.key}><h3>{p.name}: {p.count}</h3><ul>{p.lines.map(([d, t], i) => <li key={i}><span className="s">{d}</span>{t}</li>)}</ul>{p.cut > 0 ? <p className="s">{p.cut} more are not shown here.</p> : null}</div>)}{one.paper.some((p) => !p.n) ? <p className="cdo s">Nothing recorded{span === 'all' ? '' : ' in this time'}: {one.paper.filter((p) => !p.n).map((p) => p.name.toLowerCase().replace('pcos', 'PCOS')).join('; ')}.</p> : null}{Capacitor.isNativePlatform() ? null : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</>;
  };
  const title = { help: 'Get help now', log: again.today ? L.name : `${L.name} today?`, cycle: sheet === 'cycle' && one ? `${dayWord(one.start, today).replace(/^./, (x) => x.toUpperCase())}${one.open ? '' : ` to ${dayWord(one.last, today)}`}` : '', meds: 'Which are for PCOS?', lab: sheet === 'lab' && one ? labName(one.list[0]) : '', read: sheet === 'read' ? one?.title : '', doc: 'Your PCOS summary', paper: 'My PCOS summary' }[sheet];
  const inert = sheet || covered ? { inert: true } : {};

  return (
    <div className={`fm fu sg mj ev1 cd1 pc1${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>PCOS</h1><button className="help" onClick={() => open('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : off ? <section className="c1" aria-label="Your PCOS space"><div className="pcs"><h2>One place for your PCOS</h2><p className="foot">Your cycles, skin, hair, medicines and test results, side by side. It uses what you have already logged, so there is nothing to type again.</p>{picture({}, 'A woman’s head and shoulders')}<div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>
              : !data ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your PCOS space</p></section>
                : <><section className="c1" aria-label="Skin, hair and cycles">{where()}{when()}</section><section className="c2" aria-label="Medicines, results and your summary">{rest()}</section></>}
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
