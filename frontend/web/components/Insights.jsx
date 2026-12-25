'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/insights.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { NOTS, agrees, curve, dated, fromStart, halvesOf, headOf, hillOf, leadOf, listsFor, loggedOf, monthsIn, monthsOf, periodsOf, relationsOf, sameCount, startsOf, stateOf, symptomDays, topicsOf, usedOf, wayOf } from '../lib/insights.js';
import { clock, localDay } from '../lib/log.js';
import { ThemeButton, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18', TICK = 'M5 12.5l4.5 4.5L19 7.5', NONE = 'M6 12h12', ROW = 68, DOTS = 68; // more headaches than this are told in numbers only
const NEEDED = ['CROSS_CONDITION_INTELLIGENCE', 'LIFESTYLE_INSIGHTS'], LIST = { sleep: '/health/sleep', drink: '/health/hydration', checks: '/health/check-ins', move: '/health/activities' };
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
const low = (t) => (/^PCOS/.test(t) ? t : t[0].toLowerCase() + t.slice(1));

const Rows = ({ rows }) => <ul className="ixf">{rows.map(([a, b]) => <li key={a}><span>{a}</span><b>{b}</b></li>)}</ul>;
const Luck = ({ n, of, title, words, plain }) => <div className={`luk${plain ? ' e' : ''}`}><b><span>{title}</span><span>{words}</span></b>{of <= DOTS ? <div aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'f' : ''} />)}</div> : null}</div>;
const Drop = ({ on }) => <svg viewBox="0 0 40 50" aria-hidden="true"><path d="M20 4C27 15 35 23 35 32a15 15 0 0 1-30 0C5 23 13 15 20 4Z" fill={on ? 'var(--pd)' : 'none'} stroke={on ? 'var(--pd)' : 'var(--soft)'} strokeWidth="2" strokeDasharray={on ? undefined : '3 4'} /></svg>;

/** Insights: what keeps coming back across her records, what was only put side by side, and the days behind it. */
export default function Insights({ onDoctor, today, stage, due, night, covered, stamp, leaving, onFind, onRhythms, onLog, onDay, onPeriods, onBody, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [counting, setCounting] = useState(false), [view, setView] = useState('in'), [topic, setTopic] = useState(''), [thread, setThread] = useState(null), [period, setPeriod] = useState(null);
  const [lists, setLists] = useState({}), [noList, setNoList] = useState(''), [proof, setProof] = useState(null), [noProof, setNoProof] = useState('');
  const [sheet, setSheet] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), scroll = useRef(null), closed = useRef(false), then = useRef(null), leave = useRef(null), turn = useRef(0), tried = useRef(false), asked = useRef(new Set()), place = useRef(0), know = useRef(null), busyCount = useRef(false);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };

  // ---- what the server found, and the records it was found in
  const load = async (again) => {
    const me = turn.current += 1;
    if (!again) setFailed('');
    try {
      const [centre, history, entries, labs] = await Promise.all([api('GET', '/consent/centre'), api('GET', '/health/cycles/history'), api('GET', '/health/symptoms'), quiet(api('GET', '/health/laboratory-results'))]);
      const permits = NEEDED.map((key) => centre.purposes.find((p) => p.key === key)).filter(Boolean), allowed = !!permits.find((p) => p.key === NEEDED[0])?.decision.authorised;
      const relations = relationsOf(allowed ? await api('GET', '/health/findings?take=100') : []);
      if (!live.current || me !== turn.current) return null;
      asked.current.clear(); setLists({}); setProof(null);
      setGot({ permits, allowed, cycles: history.cycles, entries: Array.isArray(entries) ? entries : entries.data, labs: Array.isArray(labs) ? labs : labs?.data ?? [], relations });
      // a count that is out of date, or was never made, is made now: once
      if (allowed && !tried.current && ([...relations.values()].some((f) => f.status !== 'CURRENT') || (!relations.size && history.cycles.length > 1))) { tried.current = true; count(relations, true); }
      return relations;
    } catch (error) {
      if (lost(error) || me !== turn.current) return null;
      if (again) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
      return null;
    }
  };
  /** Asks the server to count again, then reads what it found. */
  const count = async (before, silent) => {
    if (busyCount.current) return null;
    busyCount.current = true;
    setCounting(true);
    try {
      await api('POST', '/health/findings/refresh');
      if (!live.current) return null;
      const after = await load(true);
      if (after && !silent) tell(sameCount(before, after) ? 'Counted again. Nothing changed.' : 'Counted again.');
      return after;
    } catch (error) { if (!lost(error) && !silent) tell(reach(error, 'That didn’t work.')); return null; } finally { busyCount.current = false; if (live.current) setCounting(false); }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; tried.current = false; load(true); } }, [stamp]);

  /** A longer list is only read when she opens a picture that needs it. */
  const read = async (name) => {
    if (asked.current.has(name)) return;
    asked.current.add(name);
    const me = turn.current;
    try {
      let rows = [];
      if (name === 'doses') { const meds = await api('GET', '/health/medications'); rows = (await Promise.all((Array.isArray(meds) ? meds : meds.data).map((m) => api('GET', `/health/medications/${m.id}/doses`)))).flatMap((r) => (Array.isArray(r) ? r : r.data)); }
      else { let next = ''; do { const page = await api('GET', `${LIST[name]}?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`); rows.push(...page.data); next = page.nextCursor; } while (next && live.current); }
      if (live.current && me === turn.current) setLists((l) => ({ ...l, [name]: rows }));
    } catch (error) { asked.current.delete(name); if (!lost(error)) setNoList(reach(error, 'These could not load.')); }
  };
  const readProof = async (id) => {
    setNoProof('');
    try { const answer = await api('GET', `/health/findings/${id}/evidence`); if (live.current) setProof({ id, answer }); } catch (error) { if (!lost(error)) setNoProof(reach(error, 'What it used could not load.')); }
  };

  const relations = got?.relations ?? new Map(), found = useMemo(() => headOf(relations), [got]), starts = useMemo(() => (got ? startsOf(got.cycles, today) : []), [got, today]), whole = Math.max(0, starts.length - 1);
  const state = got ? stateOf({ relations, allowed: got.allowed, stage, cycles: whole }) : '';
  const periods = useMemo(() => (found?.count ? periodsOf({ cycles: got.cycles, days: symptomDays(got.entries, 'HEADACHE'), window: found.window, ...found.finding.result.window, pregnantSince: due ? localDay(new Date(new Date(`${due.slice(0, 10)}T12:00:00`).getTime() - 280 * 864e5)) : null }) : []), [got, found, due]);
  const drawn = agrees(periods, found?.count), hill = drawn ? hillOf(periods, found.window) : [], tallest = Math.max(1, ...hill.map((h) => h.count));
  const topics = useMemo(() => (got ? topicsOf({ relations, entries: got.entries, labs: got.labs, today }) : []), [got, today]), T = topics.find((t) => t.key === topic) ?? topics[0];
  const windows = [...relations.values()].map((f) => f.result.window), span = windows.length ? monthsIn(windows.map((w) => w.from).sort()[0], windows.map((w) => w.to).sort().at(-1)).length : 0;
  const late = [...relations.values()].some((f) => f.status !== 'CURRENT'), latest = [...relations.values()].map((f) => f.computedAt).sort().at(-1), missingLife = got?.allowed && got.permits.some((p) => p.key === NEEDED[1] && !p.decision.authorised);
  const lead = found?.count ? leadOf(found, stage) : null, way = wayOf(found, whole);
  const pair = thread?.kind === 'pair' ? thread : null, ready = pair && listsFor(pair).every((n) => lists[n]), months = useMemo(() => (ready ? monthsOf(pair, { ...lists, symptoms: got.entries }) : null), [ready, pair, lists, got]);
  useEffect(() => { if (view === 'ev' && found && proof?.id !== found.finding.id) readProof(found.finding.id); if (view === 'ev' && got && !found?.repeats) setView('in'); }, [view, found, got]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ insights: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    const out = then.current || leaving();
    if (!out && (sheet || view === 'ev')) { window.history.pushState({ insights: true }, ''); if (sheet) shut(); else show('in'); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next = null) => { if (sheet) setSheet(''); then.current = next; setTimeout(() => window.history.back(), 0); };
  const show = (next) => {
    if (next === 'ev') place.current = scroll.current?.scrollTop ?? 0;
    setView(next); setToast('');
    setTimeout(() => { scroll.current?.scrollTo({ top: next === 'ev' ? 0 : place.current }); (next === 'in' && know.current?.isConnected ? know.current : head.current)?.focus({ preventScroll: true }); }, 0);
  };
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
  const open = (k) => { if (!sheet) from.current = document.activeElement; setErr(''); setToast(''); setSheet(k); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); };
  const shut = () => { setSheet(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  /** From a sheet to another screen on top: the sheet closes first. */
  const lead2 = (work) => { setSheet(''); work(); };
  const tapThread = (t) => { if (t.kind === 'repeats') { know.current = document.activeElement; show('ev'); return; } setThread(t); setNoList(''); if (t.kind === 'pair') listsFor(t).forEach(read); open('thread'); };
  const allow = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      for (const p of got.permits.filter((x) => !x.decision.authorised)) await api('POST', '/consent/grant', { policyId: p.actions?.grantPolicyId ?? p.policy.id, accepted: true });
      if (!live.current) return;
      if (sheet) shut();
      tried.current = true;
      const done = await count(relations, true);
      if (!done) await load(true);
      tell(done ? done.size ? 'Thank you. This is what FEMME found.' : 'Thank you. FEMME will look as you log more.' : 'Thank you. FEMME could not look just now. Try “Count again” in a while.');
    } catch (error) { if (!lost(error)) { setErr(reach(error, 'That didn’t save.')); load(true); } } finally { if (live.current) setBusy(false); }
  };
  const visit = () => { if (sheet) shut(); onDoctor(found?.repeats ? { findings: true, reason: 'My headaches seem to come around my period.' } : null); };
  const tab = (i, label) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) { if (view === 'ev') show('in'); else scroll.current?.scrollTo({ top: 0, behavior: 'smooth' }); } else go('ai'); };

  // ---- the parts
  const inert = covered || sheet ? { inert: true } : {}, helpButton = <><button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></>, near = found?.window ?? { daysBefore: 2, daysAfter: 2 };
  const when = latest ? `Counted ${localDay(latest) === today ? 'today' : `on ${dated(localDay(latest), today)}`}, ${clock(latest)}.` : '';
  const banner = late && state !== 'off' ? <div className="ban" role="status"><b>Your records changed</b>{counting ? 'FEMME is counting again. This is from before the change.' : 'This is from before the change.'}{counting ? null : <> <button className="txt" onClick={() => count(relations)}>Count again</button></>}</div> : null;
  const texts = (list) => <details className="foot ixd"><summary>Read the full permission</summary>{list.map((p) => <div key={p.key}><b>{p.title}</b><p>{p.policy?.policyText}</p></div>)}</details>;
  const doctor = found?.count ? <div className="ixs"><div className="doc1"><h2>Seeing your doctor?</h2><p>Take this with you: {found.count.withEvent} of {found.count.cycles} periods, with the dates.</p><button onClick={visit}>Prepare for my visit</button></div></div> : null;
  const logToday = <div className="ixb"><button className="small" onClick={() => onLog()}>Log today</button></div>;

  const insights = () => (
    <div className="in">
      <section className="c1" aria-label="What keeps coming back">
        {banner}
        {state === 'full' || state === 'none' ? (
          <div className="ixs"><h2 className="big">{lead[0]}</h2><p className="foot">{lead[1]}</p>
            {state === 'full' && drawn ? (
              <><div className="hill" role="img" aria-label={`Periods with a headache on each day around the first day. ${hill.filter((h) => h.count).map((h) => `${fromStart(h.n)}: ${h.count}`).join('. ')}`}>
                <span className="bd" style={{ left: `${((7 - near.daysBefore) / 15) * 100}%`, width: `${((near.daysBefore + near.daysAfter + 1) / 15) * 100}%` }} />
                <ol>{hill.map((h) => <li key={h.n} className={`${h.close ? 'in1' : ''}${h.count ? '' : ' z'}`}><span>{h.close && h.count ? h.count : ''}</span><i style={{ height: `${Math.round((76 * h.count) / tallest)}%` }} /></li>)}</ol>
                <span className="bs" /><span className="dr" /><span className="pl0 a">A week before</span><span className="pl0 b">Period starts</span><span className="pl0 c">A week after</span>
              </div><p className="foot">The numbers show how many of {stage === 'PREGNANT' ? 'those' : 'your'} {periods.length} periods had a headache on that day.</p></>
            ) : null}
            {state === 'full' ? <div className="ixb"><button className="add1" onClick={(e) => { know.current = e.currentTarget; show('ev'); }}>How does FEMME know?</button></div> : <><p className="foot ixc">Cycles in which you logged</p><Rows rows={loggedOf(relations)} /></>}
          </div>
        ) : null}
        {state === 'early' ? (
          <><div className="ixs"><h2 className="big">{way.have} of {way.need} cycles so far</h2><p className="foot">With {way.need} full cycles, FEMME can check if something keeps coming back. Fewer could just be luck.</p>
            <div className="six" role="img" aria-label={`${way.have} of ${way.need} cycles done`} style={{ '--n': way.need }}>{Array.from({ length: way.need }, (_, i) => <span key={i}><Drop on={i < way.have} />{i < way.have && starts[starts.length - 1 - way.have + i] ? say.month(starts[starts.length - 1 - way.have + i].periodStart).slice(0, 3) : ''}</span>)}</div>
            <div className="ixb"><button className="add1" onClick={onPeriods}>Add past periods</button></div></div>
          <div className="ixs"><h2 className="m">Good days count too</h2><p className="foot">If you log only when something hurts, FEMME cannot tell those days from the rest. A tap on an ordinary day helps.</p>{logToday}</div></>
        ) : null}
        {state === 'days' ? <div className="ixs"><h2 className="big">Good days count too</h2><p className="foot">You logged headaches, but not many ordinary days. Without those, FEMME cannot tell if headaches come at one time or all the time. About {found.needed.daysPerCycle} ordinary days in each cycle are enough. A tap on how you feel counts.</p>{logToday}</div> : null}
        {state === 'little' ? <div className="ixs"><h2 className="big">{topics.length ? 'Your records, side by side' : 'Nothing to put together yet'}</h2><p className="foot">{topics.length ? 'FEMME checks if headaches keep coming back with your period. It has too little for that, but it can count what you logged.' : 'As you log how you feel, FEMME can show what comes together, and when.'}</p>{logToday}</div> : null}
        {state === 'wait' ? <div className="ixs"><h2 className="big">{topics.length ? 'Your records, side by side' : 'This part waits for now'}</h2><p className="foot">FEMME looks for what keeps coming back with your periods. {stage === 'PREGNANT' ? 'That waits while you are pregnant.' : 'That can start again when your periods come back.'} Everything you log is kept.</p>{topics.length ? null : logToday}</div> : null}
        {state === 'off' ? (
          <div className="ixs"><h2 className="big">May FEMME look across your records?</h2><p className="foot">It would check if things keep happening together, like headaches and your period.</p>
            <Rows rows={[['Periods and symptoms', 'Yes'], ['Sleep, water, mood, activity', 'Yes'], ['Medicines and blood tests', 'Yes'], ['Your journal', 'Never']]} />
            <div className="two"><button className="go" disabled={busy} onClick={allow}>{busy ? 'Looking…' : 'Yes, look'}</button><button className="go2" onClick={() => go()}>Not now</button></div>
            {err && !sheet ? <p className="err" role="alert">{err}</p> : null}
            <p className="foot">Only you see it. You can stop any time.</p>{texts(got.permits.filter((p) => !p.decision.authorised))}</div>
        ) : null}
      </section>
      <section className="c2" aria-label="More">
        {T ? (
          <div className="ixs"><h2 className="m">What goes with what</h2><p className="foot">{span > 1 ? `FEMME compared these over ${span} months. ` : ''}{state === 'full' ? 'A thick thread keeps coming back. A thin one is only side by side.' : 'A thin thread means they are only side by side.'}</p>
            <div className="chips" role="group" aria-label="Choose one">{topics.map((t) => <button key={t.key} className="chip" aria-pressed={t === T} onClick={() => setTopic(t.key)}>{t.name}</button>)}</div>
            <div className="thr"><span className="kn">{T.name}{T.sub ? <small>{T.sub}</small> : null}</span>
              <svg viewBox={`0 0 40 ${ROW * T.threads.length}`} preserveAspectRatio="none" aria-hidden="true">{T.threads.map((t, i) => <path key={t.key} d={curve(i, T.threads.length, ROW)} fill="none" stroke={t.kind === 'repeats' ? 'var(--pd)' : 'var(--soft)'} strokeWidth={t.kind === 'repeats' ? 6 : 1.5} strokeDasharray={t.kind === 'need' ? '2 5' : undefined} strokeLinecap="round" />)}</svg>
              <ul>{T.threads.map((t) => <li key={t.key} className={t.kind === 'repeats' ? 'r1' : ''}><button aria-label={`${T.name} and ${low(t.name)}. ${t.sub}`} onClick={() => tapThread(t)}><span><b>{t.name}</b><span className="s">{t.sub}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul></div>
            {missingLife ? <p className="foot">Your sleep, water, mood and activity are not looked at. <button className="txt" onClick={() => open('allow')}>Include them</button></p> : null}
          </div>
        ) : null}
        <div className="ixs"><h2 className="m">Look further</h2><ul className="ixm"><li><button onClick={onFind}><span><b>Find my patterns</b><span className="s">Does one thing keep coming with another?</span></span><Icon d={RIGHT} size={20} width={2} /></button></li><li><button onClick={onRhythms}><span><b>My daily rhythms</b><span className="s">Your phone days and what you log, beside your usual</span></span><Icon d={RIGHT} size={20} width={2} /></button></li></ul></div>
        {state === 'full' ? doctor : null}
        {state !== 'off' && latest ? <p className="foot">{when} <button className="txt" disabled={counting} onClick={() => count(relations)}>{counting ? 'Counting…' : 'Count again'}</button></p> : null}
        {T ? <p className="foot">Things that happen together. FEMME does not say one causes the other.</p> : null}
        {counting && !latest ? <p className="foot" role="status">FEMME is looking…</p> : null}
      </section>
    </div>
  );

  const evidence = () => {
    const n = found.count, used = proof?.id === found.finding.id ? usedOf(proof.answer, found.finding, starts.length) : null, at = (d) => `${((d + 7) / 14) * 100}%`;
    return (
      <div className="in">
        <section className="c1" aria-label="The records behind it">
          {banner}
          <div className="ixs"><h2>{n.withEvent} of {n.cycles} periods had a headache close to the first day</h2>
            {drawn ? (
              <><p className="foot">Each line is one period, lined up on its first day. Tap one to see its dates.</p>
                <div className="lnx" aria-hidden="true"><span><i>1 week </i>before</span><b>Day 1</b><span><i>1 week </i>after</span></div>
                <div className="lin"><span className="lx" aria-hidden="true"><span className="bd" style={{ left: `calc(${at(-near.daysBefore)} - 10px)`, width: `calc(${((near.daysBefore + near.daysAfter) / 14) * 100}% + 20px)` }} /><span className="st" style={{ left: '50%' }} /></span>
                  <ol>{[...periods].reverse().map((p) => <li key={p.start} className={p.hit ? '' : 'no'}><button aria-label={`Period from ${dated(p.start, today)}. ${p.hit ? `Headache: ${p.days.filter((d) => d.close).map((d) => low(fromStart(d.n))).join(', ')}` : 'No headache close to the first day'}`} onClick={() => { setPeriod(p); open('period'); }}><span>{Number(p.start.slice(8))} {say.month(p.start).slice(0, 3)}</span><span className="tr">{p.days.map((d) => <i key={d.n} className={d.close ? 'k' : ''} style={{ left: at(d.n) }} />)}</span><span className="ok"><Icon d={p.hit ? TICK : NONE} size={p.hit ? 20 : 18} width={p.hit ? 2.4 : 2} /></span></button></li>)}</ol></div>
                <p className="ixk" aria-hidden="true"><span><i className="d" />Headache</span><span><i className="p" />First day of period</span><span><i className="w" />{near.daysBefore} days either side</span></p></>
            ) : <p className="foot">The dates cannot be drawn until this is counted again. <button className="txt" disabled={counting} onClick={() => count(relations)}>{counting ? 'Counting…' : 'Count again'}</button></p>}
          </div>
        </section>
        <section className="c2" aria-label="How sure, and what was used">
          {found.luck ? <div className="ixs"><h2 className="m">Could it be luck?</h2><p className="foot">You had {found.luck.all} headaches. Days in a row count as one.</p><Luck n={found.luck.near} of={found.luck.all} title="Yours, close to day 1" words={`${found.luck.near} of ${found.luck.all}`} /><Luck plain n={found.luck.chance} of={found.luck.all} title="If they came on any day" words={`about ${found.luck.chance} of ${found.luck.all}`} /><p className="foot">Luck alone would rarely give this many. {halvesOf(n)}</p></div> : null}
          <div className="ixs"><h2 className="m">What it used</h2>{used ? <Rows rows={used} /> : noProof ? <p className="foot" role="alert">{noProof} <button className="txt" onClick={() => readProof(found.finding.id)}>Try again</button></p> : <p className="foot" role="status">Opening what it used…</p>}<div className="ixb"><button className="txt" onClick={() => onBody('head')}>See or correct my headaches</button></div></div>
          <div className="ixs"><h2 className="m">What this does not tell you</h2><ul className="not">{NOTS.map(([a, b]) => <li key={a}><b>{a}</b>{b}</li>)}</ul></div>
          {doctor}
          <p className="foot">{when} It changes when your records change. The method has not been checked by a doctor yet.</p>
        </section>
      </div>
    );
  };

  const title = { help: 'Get help now', thread: thread && T ? `${T.name} ${thread.key === 'headache-around-medicine-start' ? 'after' : 'and'} ${low(thread.name)}` : '', period: period ? `Period from ${dated(period.start, today)}` : '', allow: 'Include sleep, water, mood and activity?' }[sheet] ?? '';
  return (
    <div className={`fm fu ix1${night ? ' night' : ''}`}>
      <main className="scroll" ref={scroll} {...inert}>
        {view === 'ev' ? <header className="dh ev1"><button className="icon" aria-label="Back to Insights" onClick={() => show('in')}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>How FEMME knows</h1>{helpButton}</header> : <header className="ixt"><h1 tabIndex={-1} ref={head}>Insights</h1>{helpButton}</header>}
        {failed ? <div className="in"><section className="whole" role="alert"><h2>Insights didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section></div>
          : !got ? <div className="in"><section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening what FEMME found</p></section></div>
            : view === 'ev' && found?.repeats ? evidence() : insights()}
      </main>
      <Nav hidden={inert} at={3} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div className="sh1"><h2>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'thread' && pair ? (
              noList ? <p className="cns" role="alert">{noList} <button className="txt" onClick={() => { setNoList(''); listsFor(pair).forEach(read); }}>Try again</button></p>
                : !months ? <p className="cns" role="status">Putting them side by side…</p> : (
                  <><p className="cns">Each column is one month.</p><p className="ixk"><span><i />{months.first}</span><span><i className="o" />{months.second}</span></p>
                    <div className="mir" style={{ '--n': months.months.length }} role="img" aria-label={months.aloud}>{months.months.map((m) => <div key={m.month}><span>{m.a}<i style={{ height: `${m.ah}%` }} /></span><span><i style={{ height: `${m.bh}%` }} />{m.b}</span></div>)}</div>
                    <p className="mirx"><span>{months.from}</span><span>{months.to}</span></p>{months.most ? <p className="cns">{months.most}</p> : null}{months.blank ? <p className="cns">{months.blank}</p> : null}
                    <p className="cns s">FEMME only puts these side by side. It does not call them a pattern, and it does not rule one out.</p></>
                )
            ) : null}
            {sheet === 'thread' && thread && !pair ? <><p className="cns">{thread.how}</p><Rows rows={thread.rows} /><p className="cns s">{thread.end}</p></> : null}
            {sheet === 'period' && period ? <><p className="cns">{period.hit ? 'A headache came close to the first day.' : 'No headache was logged close to the first day.'}</p><Rows rows={[...(period.bled ? [['Bled for', `${period.bled} ${period.bled === 1 ? 'day' : 'days'}`]] : []), ...period.days.map((d) => [`Headache, ${say.date(d.day)}`, fromStart(d.n)])]} /><div className="two"><button className="go" onClick={() => lead2(() => onDay(period.start))}>Open this in my calendar</button></div></> : null}
            {sheet === 'allow' ? <><p className="cns">FEMME would look for links between them and your other records, like headaches or your cycle. Only you see it. You can stop any time.</p>{texts(got.permits.filter((p) => !p.decision.authorised))}<div className="two"><button className="go" disabled={busy} onClick={allow}>{busy ? 'Saving…' : 'Yes, include them'}</button><button className="go2" onClick={shut}>Not now</button></div>{err ? <p className="err" role="alert">{err}</p> : null}</> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
