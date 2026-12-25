'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/cycles.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { FIRST, basisOf, besideOf, changesOf, daysWords, leadOf, overlaysOf, piecesOf, rangeOf, repeatsOf, scaleOf, strandsOf } from '../lib/cycles.js';
import { shift } from '../lib/day.js';
import { ThemeButton, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18';
const SIGN = { up: 'M4 17l5-5 4 3 7-8M15 7h5v5', down: 'M4 7l5 5 4-3 7 8M15 17h5v-5', same: 'M4 9h16M4 15h16', loop: 'M20 12a8 8 0 1 1-2.500-5.800M20 4v4h-4', wait: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4.500l3 2' };
const OWN = 'It describes only what you logged. It is not a diagnosis, and it does not say why.', MORE = 12;
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

/** Her cycles side by side: how long each was, what changed, and any symptom laid over all of them. It lies over the Calendar. */
export default function Cycles({ today, stage, due, birth, night, covered, stamp, onLog, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [marks, setMarks] = useState({}), [noMarks, setNoMarks] = useState(false), [size, setSize] = useState(FIRST), [over, setOver] = useState('');
  const [sheet, setSheet] = useState(''), [one, setOne] = useState(null), [busy, setBusy] = useState(false), [looking, setLooking] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), closed = useRef(false), then = useRef(null), leave = useRef(null), turn = useRef(0), asked = useRef(false), reading = useRef(new Set());

  // ---- her periods and what the server worked out from them
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const load = async (again) => {
    const me = turn.current += 1;
    if (!again) setFailed('');
    try {
      const [history, summary, trends, patterns, centre] = await Promise.all([api('GET', '/health/cycles/history'), quiet(api('GET', '/health/cycles/summary')), quiet(api('GET', '/health/cycles/trends')), quiet(api('GET', '/health/cycles/patterns')), quiet(api('GET', '/consent/centre'))]);
      if (!live.current || me !== turn.current) return;
      if (again) { reading.current.clear(); setMarks({}); }
      setGot({ history, summary: summary?.analytics.state === 'AVAILABLE' ? summary : null, trends, patterns, permit: centre?.purposes.find((p) => p.key === 'CYCLE_INSIGHTS') ?? null });
      if (repeatsOf(patterns).waiting) lookFor();
    } catch (error) {
      if (lost(error) || me !== turn.current) return;
      if (again) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  /** Looking for what repeats happens in the background, so it is asked for once and then looked for a few times. */
  const lookFor = async () => {
    if (asked.current) return;
    asked.current = true; setLooking(true);
    try {
      await quiet(api('POST', '/health/cycles/patterns/refresh'));
      for (const wait of [1500, 3000, 5000, 8000]) {
        await sleep(wait);
        if (!live.current) return;
        const patterns = await quiet(api('GET', '/health/cycles/patterns'));
        if (!live.current) return;
        if (patterns) setGot((g) => (g ? { ...g, patterns } : g));
        if (patterns && !repeatsOf(patterns).waiting) break;
      }
    } catch (error) { lost(error); } finally { asked.current = false; if (live.current) setLooking(false); }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; load(true); } }, [stamp]);

  // ---- the strands, and what she logged on them
  const cycles = got?.history.cycles ?? [], last = cycles.reduce((day, c) => (c.periodStart > day ? c.periodStart : day), '');
  const pregnant = !!due, paused = pregnant || (stage === 'POSTPARTUM' && !(birth && last > birth));
  const every = useMemo(() => strandsOf(cycles, today, paused), [got, today, paused]), rows = every.slice(0, size), oldest = rows.at(-1)?.start;
  const readMarks = async () => {
    if (!oldest) return;
    setNoMarks(false);
    const pieces = piecesOf(every.at(-1).start, today).filter(([, b]) => b >= oldest).filter(([a]) => !reading.current.has(a));
    pieces.forEach(([a]) => reading.current.add(a));
    await Promise.all(pieces.map(async ([a, b]) => {
      try { const reply = await api('GET', `/health/calendar?from=${a}&to=${b}`); if (live.current) setMarks((m) => ({ ...m, [a]: reply.days })); } catch (error) { reading.current.delete(a); if (!lost(error)) setNoMarks(true); }
    }));
  };
  useEffect(() => { readMarks(); }, [oldest, got?.history]);
  const overlays = useMemo(() => overlaysOf(rows, Object.values(marks).flat()), [rows, marks]), laid = overlays.find((o) => o.key === over) ?? null;
  const range = paused ? null : rangeOf(got?.summary), words = got ? leadOf({ rows: every, summary: got.summary, trends: got.trends, paused, pregnant }) : null;
  const scale = scaleOf(rows, range), pct = (n) => `${Math.min(100, n / scale.max * 100).toFixed(2)}%`, band = range && range.count > 1 && range.low < scale.max;
  const found = repeatsOf(got?.patterns), told = [...found.rows.filter((r) => r.key !== 'none' && r.key !== 'few'), ...changesOf(got?.trends), ...found.rows.filter((r) => r.key === 'none' || r.key === 'few')], permit = found.ask && got?.permit?.policy ? got.permit : null;
  const blind = got && every.length > 1 && got.history.analytics.state === 'UNAVAILABLE';

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ cycles: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ cycles: true }, ''); shut(); return; }
    closed.current = true;
    onClose(then.current);
  };
  /** Back to the Calendar: `see` a day there, `edit` period days around one, or `home` all the way to Today. */
  const go = (next = null) => { if (sheet) setSheet(''); then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const key = (e) => {
      if (!sheet || covered) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], summary')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet, covered]);

  // ---- small things
  const tell = (text) => { if (!live.current) return; clearTimeout(timer.current); setToast(text); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const open = (k, what = null) => { if (!sheet) from.current = document.activeElement; setErr(''); setToast(''); setOne(what); setSheet(k); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); };
  const shut = () => { setSheet(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const soon = (what) => { if (sheet) shut(); tell(`${what} is not built yet. It is coming soon.`); };
  const allow = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await api('POST', '/consent/grant', { policyId: permit.policy.id, accepted: true });
      if (!live.current) return;
      shut(); await load(true); tell('Thank you. FEMME is looking now.');
    } catch (error) { if (!lost(error)) setErr(reach(error, 'That didn’t save.')); } finally { if (live.current) setBusy(false); }
  };
  const addOld = () => go({ edit: every.length ? shift(every.at(-1).start, -(range?.low ?? 28)) : today });
  const tab = (i, label) => { if (i === 0 || i === 3 || i === 4) go({ home: ['home', '', '', 'insights', 'ai'][i] }); else if (i === 1) go(); else onLog(''); };

  // ---- the screen
  const inert = covered || sheet ? { inert: true } : {};
  const title = { help: 'Get help now', one: one?.start && (one.now ? `Since ${say.date(one.start)}` : `From ${say.date(one.start)}${one.start.slice(0, 4) === today.slice(0, 4) ? '' : ` ${one.start.slice(0, 4)}`}`), how: one?.a, based: 'What this is based on', allow: 'May FEMME look for what repeats?' }[sheet] ?? '';
  const name = (r) => `${r.now ? `The cycle you are in now, since ${say.date(r.start)}, day ${r.days}` : `From ${say.date(r.start)} ${r.start.slice(0, 4)}${r.days === null ? '' : `, ${r.days} days`}`}${r.period ? `, period ${r.period} ${r.period === 1 ? 'day' : 'days'}` : ''}${r.missed ? ', a period may be missing' : ''}${laid ? laid.on.has(r.id) ? `, ${laid.name} on ${daysWords(laid.on.get(r.id))}` : `, ${laid.name} not logged` : ''}`;
  const strand = (r) => {
    const whole = r.days ?? r.period ?? 1, long = Math.max(whole, r.period ?? 0);
    return (
      <button key={r.id} className="row1" aria-label={name(r)} onClick={() => open('one', r)}>
        <span className="w">{r.label}{r.year ? <small>{r.year}</small> : null}</span>
        <span className="tr">
          <span className={`strand${r.missed ? ' gap' : ''}`} style={{ width: pct(long) }}>
            <span className="p" style={{ width: `${Math.min(100, (r.period ?? 1) / Math.min(long, scale.max) * 100).toFixed(2)}%` }} />
            {(laid?.on.get(r.id) ?? []).filter((d) => d <= scale.max).map((d) => <span className="dot3" key={d} style={{ left: `${((d - 0.5) / Math.min(long, scale.max) * 100).toFixed(2)}%` }} />)}
          </span>
          {r.now && band && r.days < range.low ? <span className="grow1" style={{ left: pct(r.days), width: pct(range.low - r.days) }} /> : null}
        </span>
        <span className="k">{r.days ?? ''}</span>
        {r.missed ? <span className="miss">A period may be missing here</span> : null}
      </button>
    );
  };
  const onIt = one && sheet === 'one' ? overlays.filter((o) => o.on.has(one.id)) : [], beside = one && sheet === 'one' ? besideOf(one, range, words?.usual) : '';

  return (
    <div className={`fm fu hy${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back to the Calendar" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Your cycles</h1><button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>Your cycles didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !got ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your cycles</p></section> : (
              <>
                <section className="l" aria-label="In short"><h2 className="lead1">{words.lead}</h2><p className="foot">{words.sub}</p>
                  {words.note ? <><p className="flag">{words.note}</p><div className="acts2"><button className="small" onClick={() => soon('Preparing for a visit')}>Prepare for a visit</button></div></> : null}
                  {blind ? <p className="flag" role="status">FEMME can’t work out changes right now. Your periods are all here. <button className="txt" onClick={() => load(true)}>Try again</button></p> : null}
                  {words.first ? <div className="acts2"><button className="go" onClick={addOld}>{every.length ? 'Add an earlier period' : 'Add a period'}</button></div> : null}
                </section>
                {rows.length ? (
                  <section className="l" aria-label="Each cycle, newest first">
                    {rows.length > 1 && overlays.length ? (
                      <><h2>Lay a symptom over them</h2>
                        <div className="chips" role="group" aria-label="Show on every cycle">{overlays.slice(0, 8).map((o) => <button key={o.key} className="chip" aria-pressed={o === laid} onClick={() => setOver(o === laid ? '' : o.key)}>{o.name}</button>)}</div>
                        <p className="foot" role="status">{laid ? `${laid.name} was logged in ${laid.on.size} of these ${rows.length} cycles.` : 'Choose one to see its days on every cycle.'}</p></>
                    ) : null}
                    {noMarks ? <p className="foot" role="status">Your symptoms could not load. <button className="txt" onClick={readMarks}>Try again</button></p> : null}
                    <div className="plot">
                      {band ? <div className="lane" aria-hidden="true"><span style={{ left: pct(range.low - 1), width: pct(Math.min(range.high, scale.max) - range.low + 1) }} /><b style={{ left: pct(range.low - 1) }}>{words.usual ? 'Usual' : 'Your range'}</b></div> : null}
                      {rows.map(strand)}
                      <div className="ax" aria-hidden="true">{scale.marks.map((d) => <span key={d} style={{ left: pct(d - 0.5) }}>{d}</span>)}</div>
                    </div>
                    <p className="key1" aria-hidden="true"><span><i style={{ background: 'var(--pd)' }} />Period</span><span><i style={{ background: 'var(--st)', boxShadow: 'inset 0 0 0 1.3px var(--soft)' }} />Rest of the cycle, in days</span></p>
                    {every.length > rows.length ? <button className="txt" onClick={() => setSize(size + MORE)}>Show older</button> : null}
                    {got.history.truncated && every.length <= rows.length ? <p className="foot">Only your most recent periods are shown here.</p> : null}
                  </section>
                ) : null}
                <section className="col" aria-label="What FEMME sees"><div>
                  {!paused && every.length > 1 && (told.length || found.ask || looking) ? (
                    <><h2>What has changed</h2>
                      <ul className="lst">
                        {told.map((t) => <li className="li" key={t.key}><button className="cr" onClick={() => open('how', t)}><Icon d={SIGN[t.icon]} size={24} width={1.7} /><span className="grow"><b>{t.a}</b><span className="s">{t.b}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>)}
                        {permit ? <li className="li"><button className="cr" onClick={() => open('allow')}><Icon d={SIGN.loop} size={24} width={1.7} /><span className="grow"><b>What repeats</b><span className="s">FEMME looks only if you allow it</span></span><Icon d={RIGHT} size={20} width={2} /></button></li> : null}
                        {looking ? <li className="li"><p className="cr" role="status" style={{ margin: 0 }}><Icon d={SIGN.loop} size={24} width={1.7} /><span className="grow"><b>What repeats</b><span className="s">FEMME is looking…</span></span></p></li> : null}
                      </ul></>
                  ) : null}
                  {every.length > 1 ? <div className="acts2"><button className="small" onClick={() => soon('Your doctor summary')}>Show my doctor</button><button className="small" onClick={addOld}>Add an earlier period</button></div> : null}
                  {every.length ? <button className="txt" style={{ marginTop: 14 }} onClick={() => open('based')}>What this is based on</button> : null}
                </div></section>
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={1} onTab={tab} />
      {sheet && !(sheet === 'allow' && !permit) ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'one' ? (
              <>
                <div className="nums">{one.days !== null ? <div><b>{one.days}</b><span>{one.now ? 'days so far' : 'days long'}</span></div> : null}{one.period ? <div><b>{one.period}</b><span>{one.period === 1 ? 'day' : 'days'} of period{one.flow ? `, ${one.flow}` : ''}</span></div> : null}</div>
                {one.period ? null : <p style={{ marginTop: 14 }}>Its last day is not marked yet.</p>}
                {beside ? <p style={{ marginTop: 14 }}>{beside}</p> : null}
                {onIt.length ? <ul className="lst">{onIt.map((o) => <li className="fx" key={o.key}><b>{o.name}</b><span className="s">On {daysWords(o.on.get(one.id))}</span></li>)}</ul> : noMarks ? null : <p className="foot">No symptoms logged in this cycle.</p>}
                <div className="acts2">{one.missed ? <button className="go" onClick={() => go({ edit: shift(one.start, Math.round(one.days / 2)) })}>Add the missing period</button> : <button className="go" onClick={() => go({ see: one.start })}>See it in my Calendar</button>}<button className="go2" onClick={() => go({ edit: one.start })}>Change the dates</button></div>
              </>
            ) : null}
            {sheet === 'how' ? <><p style={{ marginTop: 8 }}>{one.how}</p><p className="foot">{OWN}</p></> : null}
            {sheet === 'based' ? <><ul className="lst">{basisOf(got.summary, cycles).map(([a, b]) => <li className="fx" key={a}><b>{a}</b><span className="s">{b}</span></li>)}</ul><p className="foot">{OWN}</p></> : null}
            {sheet === 'allow' ? <><p style={{ marginTop: 8 }}>FEMME would look in your own cycle records for shorter or longer cycles that keep coming back, and for spotting around the same days. Nobody else sees them because of this. You can take this back.</p><details className="foot"><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 4 }}>Read the full permission</summary><p style={{ whiteSpace: 'pre-line' }}>{permit.policy.policyText}</p></details><button className="go wide" disabled={busy} onClick={allow}>{busy ? 'Saving…' : 'Yes, FEMME may look'}</button><button className="go2 wide" style={{ marginTop: 10 }} onClick={shut}>Not now</button></> : null}
            {err ? <p className="err" role="alert">{err}</p> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
