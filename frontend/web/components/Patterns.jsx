'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/patterns.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { adds, daysOf, full, headline, loggedDays, monthsOf, nameOf, notYet, stateOf, triedOf, usualCount } from '../lib/patterns.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const SEARCH = '/health/pattern-discovery', STOPPED = '/health/periods-stopped', NONE = '/health/no-hormonal-medicines', up = (t) => t.replace(/^./, (c) => c.toUpperCase());
const x = (n) => ((n - 0.5) / 31) * 100;

/** Two lanes of one month: where the first thing began above, the second below, and a stem between two that belong together. */
const Month = ({ m }) => (
  <svg viewBox="0 0 310 46" preserveAspectRatio="none" aria-hidden="true">
    {m.logged.map(([a, b]) => <path key={a} className="lg" d={`M${(a - 1) * 10 + 1} 23H${b * 10 - 1}`} />)}
    {m.second.filter((s) => s.from).map((s) => <path key={s.n} className="tw" d={`M${s.at * 10 - 5} 11L${s.n * 10 - 5} 35`} />)}
  </svg>
);

/** Find my patterns: a careful search of her own records that she turns on herself, and the days behind whatever it finds. */
export default function Patterns({ today, night, covered, stamp, onDay, onPeriods, onHistory, onBody, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [closed, setClosed] = useState(''), [looking, setLooking] = useState(false), [come, setCome] = useState(''), [last, setLast] = useState(''), [hormones, setHormones] = useState(''), [all, setAll] = useState(false), turnNo = useRef(0);

  /** What is stored; a search that is out of date, or was never made, is made now. */
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      let [search, stopped, none, centre] = await Promise.all([api('GET', SEARCH), api('GET', STOPPED), api('GET', NONE), api('GET', '/consent/centre')]);
      const permit = centre.purposes.find((p) => p.key === 'CROSS_CONDITION_INTELLIGENCE'), allowed = !!permit?.decision.authorised;
      let finding = search.on && search.findingId ? await quiet(api('GET', `/health/findings/${search.findingId}`)) : null, shut2 = '';
      if (!sp.live.current || me !== turnNo.current) return;
      if (search.on && search.available && allowed && (!finding || finding.status !== 'CURRENT')) {
        setLooking(true);
        const run = await api('POST', `${SEARCH}/search`).catch((error) => { if (error.status === 401) throw error; return { status: 'LATER', words: error.status === 502 || !error.status ? 'FEMME can’t be reached right now.' : error.message }; });
        if (run.findingId) { finding = await api('GET', `/health/findings/${run.findingId}`); search = { ...search, findingId: run.findingId }; } else shut2 = run.status === 'LATER' && finding ? '' : run.words ?? run.status;
      }
      if (!sp.live.current || me !== turnNo.current) return;
      setClosed(shut2); setData({ search, stopped, none, permit, allowed, finding });
      setCome(stopped.stated ? 'stopped' : none.stated ? 'come' : ''); setLast(stopped.lastPeriodOn ?? ''); setHormones(none.stated ? 'no' : '');
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    } finally { if (sp.live.current && me === turnNo.current) setLooking(false); }
  };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, open, shut, setErr, wait, busy, err, one, sheet, lead } = sp;

  const state = data ? data.search.on && !data.allowed ? 'ask' : stateOf({ ...data, closed }) : '', result = data?.finding?.result, dateOk = /^\d{4}-\d{2}-\d{2}$/.test(last) && last <= today && last >= '1900-01-01';
  const ready = (come === 'stopped' && dateOk) || (come === 'come' && hormones === 'no');

  // ---- turning it on, changing her answers, turning it off
  /** Her answers are kept first, then the search is turned on: nothing is looked at before both. */
  const answers = async () => {
    if (come === 'stopped') { await api('PUT', STOPPED, { lastPeriodOn: last }); return; }
    if (data.stopped.stated) await api('DELETE', STOPPED);
    await api('PUT', NONE);
  };
  const start = () => run('start', async () => {
    try {
      if (!data.allowed) await api('POST', '/consent/grant', { policyId: data.permit.actions?.grantPolicyId ?? data.permit.policy.id, accepted: true });
      await answers();
      await api('PUT', SEARCH);
    } catch (error) { load(true); throw error; }
    if (!sp.live.current) return;
    if (sheet) shut(true);
    await load(true); sp.changed();
    setTimeout(() => { document.querySelector('.fp1 .scroll')?.scrollTo(0, 0); sp.head.current?.focus({ preventScroll: true }); }, 0);
  }, true);
  const stop = () => run('stop', async () => { await api('DELETE', SEARCH); if (!sp.live.current) return; shut(true); await load(true); tell('FEMME stopped looking. What it found is hidden.', undone(async () => { await api('PUT', SEARCH); await load(true); })); }, true);
  /** She does use hormones: nothing is kept about that, and an earlier “no” is taken back. */
  const uses = () => run('uses', async () => { if (data.none.stated) await api('DELETE', NONE); await api('DELETE', SEARCH); if (!sp.live.current) return; shut(true); await load(true); tell('FEMME stopped looking. Your answer was changed.'); }, true);

  const wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const pick = (value, now, set, name) => <button className="chip" aria-pressed={now === value} onClick={() => { setErr(''); set(value); }}>{name}</button>;
  const questions = () => (
    <>
      <div className="fpq" role="group" aria-label="Do your periods still come?"><h3>Do your periods still come?</h3><div className="chips">{pick('come', come, setCome, 'Yes, or now and then')}{pick('stopped', come, setCome, 'They stopped for good')}</div>
        {come === 'stopped' ? <label className="cdf">About when was the last one?<input className="inp" type="date" max={today} value={last} onChange={(e) => { setErr(''); setLast(e.target.value); }} /></label> : null}</div>
      {come === 'come' ? <div className="fpq" role="group" aria-label="Do you use hormones?"><h3>Do you use hormones?</h3><p className="foot">Such as the pill, a hormonal coil or an implant, or hormone treatment.</p><div className="chips">{pick('no', hormones, setHormones, 'No')}{pick('yes', hormones, setHormones, 'Yes')}</div>
        {hormones === 'yes' ? <p className="cdo" role="status">Then FEMME can’t do this search for now. Hormones can make how you feel follow their own rhythm, and FEMME couldn’t tell that from a pattern of yours. Everything else works as before.</p> : null}</div> : null}
    </>
  );

  // ---- the page
  const permission = data && !data.allowed ? <details className="foot ixd"><summary>Read the full permission</summary><p>{data.permit?.policy?.policyText}</p></details> : null;
  const ask = () => (
    <><section className="fpa"><div className="fpi" aria-hidden="true"><svg viewBox="0 0 300 92"><path className="lg" d="M6 46H294" /><path className="tw" d="M62 22L82 70M160 22V70M238 22L258 70" /><g className="a"><circle cx="62" cy="22" r="9" /><circle cx="160" cy="22" r="9" /><circle cx="238" cy="22" r="9" /><circle cx="112" cy="22" r="9" /></g><g className="b"><circle cx="82" cy="70" r="9" /><circle cx="160" cy="70" r="9" /><circle cx="258" cy="70" r="9" /><circle cx="24" cy="70" r="9" /></g></svg></div>
      <h2 className="fph">Does one thing keep coming with another?</h2><p className="cdo">FEMME can look through all your days for it. It is careful: most of the time nothing stands out, and that is a good answer too.</p>
      <ul className="pcf fpf"><li><span>It reads</span><b>Symptoms and periods</b></li><li><span>It never reads</span><b>Your journal</b></li><li><span>Who sees it</span><b>Only you</b></li></ul></section>
    <section className="fpb">{questions()}{wrong && !sheet ? wrong : null}<div className="two"><button className="go" disabled={!ready || wait} onClick={start}>{busy === 'start' ? 'Looking…' : 'Start looking'}</button></div><p className="foot">Your answers are used only for this search. You can stop at any time.</p>{permission}</section></>
  );
  const foot = () => <section className="pcs fpe"><h2>Your answers</h2><ul className="cdl"><li><button onClick={() => open('answers')}><span><b>{data.stopped.stated ? 'Periods stopped' : 'Periods still come'}</b><span className="s">{data.stopped.stated ? `Last one: ${full(data.stopped.lastPeriodOn)}` : 'No hormones used'}</span></span><Icon d={RIGHT} size={20} /></button></li></ul><button className="txt" onClick={() => open('stop')}>Stop looking for patterns</button></section>;
  const window = result ? `${full(result.window.from)} to ${full(result.window.to)}` : '', searched = result ? loggedDays(result.searchedDays) : 0;
  const later = result && result.window.to < today ? `It has looked at your days up to ${full(result.window.to)}. It looks in half-year steps, so newer days join at the next one.` : '';
  const Dots = ({ n, of }) => (of <= 60 ? <div className="fpd" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'f' : ''} />)}</div> : null);

  const found = () => result.patterns.map((p) => {
    const words = headline(p, result.withinDays), a = nameOf(p.first), b = nameOf(p.second, true), usual = usualCount(p), months = monthsOf(p, result), shown = all ? months : months.slice(0, 6), drawn = adds(p, result);
    return (
      <div className="fpp" key={`${p.first} ${p.second}`}>
        <section className="fpt"><h2 className="fph">{words.title}</h2><p className="cdo">{words.line}</p>
          {drawn ? <>
            <p className="fpk" aria-hidden="true"><span><i className="a" />{up(a)}</span><span><i className="b" />{up(b)}</span><span><i className="t" />Came together</span></p>
            <ul className="fpm">{shown.map((m) => <li key={m.key}><button aria-label={`${m.name} ${m.year}. ${up(a)} ${many(m.first.length, 'time')}, ${b} ${many(m.second.length, 'time')}, together ${many(m.second.filter((s) => s.from).length, 'time')}`} onClick={() => open('month', { m, p })}><span className="mo">{m.short}<small>{m.year}</small></span><span className="tk"><Month m={m} />{m.first.map((n) => <i key={`a${n}`} className="a" style={{ left: `${x(n)}%` }} />)}{m.second.map((s) => <i key={`b${s.n}`} className="b" style={{ left: `${x(s.n)}%` }} />)}</span></button></li>)}</ul>
            <p className="fpn" aria-hidden="true"><span>1st</span><span>Middle of the month</span><span>End</span></p>
            {months.length > 6 ? <button className="txt" onClick={() => setAll(!all)}>{all ? 'Show fewer months' : `Show all ${months.length} months`}</button> : null}
            <p className="foot">The thin line shows days you logged. FEMME leaves out the others. Tap a month to see its dates.</p></> : null}
        </section>
        <section className="fpc"><h2>Could it be chance?</h2><div className="fpl"><p><span>Yours</span><b>{p.hits} of {p.events}</b></p><Dots n={p.hits} of={p.events} /></div><div className="fpl e"><p><span>{data.stopped.stated ? 'If they came on any day' : 'From your cycle alone'}</span><b>about {usual} of {p.events}</b></p><Dots n={usual} of={p.events} /></div><p className="foot">It showed in the earlier and the later half of your days, and in the last year. That makes chance unlikely, but not impossible.</p>
          <h2>What this does not say</h2><p className="cdo">{up(a)} may not cause {b}. Something else can bring on both. FEMME found this by searching your records, not from medical research, and it is not a diagnosis.</p><p className="cdo">If it bothers you, show these dates to a doctor.</p>
          <div className="two"><button className="ln" onClick={() => lead(() => onBody(/headache/.test(p.second) ? 'head' : undefined))}>See or correct my symptoms</button></div>
          <p className="foot">{searched} days you logged, {window}. {later}</p></section>
      </div>
    );
  });
  const none = () => <><section className="fpa"><h2 className="fph">Nothing stood out</h2><p className="cdo">FEMME looked through {searched} days you logged and found nothing that keeps coming together. That is the usual answer.</p><p className="cdo">It does not mean that nothing is wrong. If something worries you, speak to a doctor.</p><h3 className="fps">What it looked for</h3><ul className="pcf fpf">{triedOf(result).map((t) => <li key={t}><span>{t}</span></li>)}</ul><p className="foot">{later || 'It looks again as you log more.'}</p></section>{foot()}</>;
  const early = () => { const [title, text, how] = notYet(data.finding); return <><section className="fpa"><h2 className="fph">{title}</h2><p className="cdo">{text}</p>{how ? <button className="add1" onClick={() => (how === 'periods' ? onPeriods() : onLog())}>{how === 'periods' ? 'Add past periods' : 'Log today'}</button> : null}<p className="foot">{many(data.finding.dataQuality.loggedDays, 'day')} logged so far. FEMME looks again when your records change.</p></section>{foot()}</>; };
  const shutOut = () => (closed === 'NOT_ELIGIBLE'
    ? <><section className="fpa"><h2 className="fph">FEMME can’t look just now</h2><p className="cdo">One of these in your records stops it:</p><ul className="fpu"><li>a hormonal method you use now</li><li>a pregnancy with no start date</li><li>{data.stopped.stated ? 'a period after the date you gave, or a last period that is too recent' : 'your answers about periods and hormones'}</li></ul><button className="add1" onClick={onHistory}>Check my health history</button></section>{foot()}</>
    : <><section className="fpa" role="alert"><h2 className="fph">The search didn’t run</h2><p className="cdo">{/^[A-Z_]+$/.test(closed) ? 'It is not available just now.' : closed} Your records are not affected.</p><button className="add1" onClick={() => load()}>Try again</button></section>{foot()}</>);
  const page = () => {
    if (looking && state !== 'found') return <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Looking through your days</p></section>;
    if (state === 'off') return <section className="fpa"><h2 className="fph">This search is not on offer yet</h2><p className="cdo">What FEMME may look for has to be approved first. Your other insights work as before.</p></section>;
    if (state === 'ask') return ask();
    if (state === 'closed' || state === 'wait') return shutOut();
    if (state === 'early') return early();
    return state === 'none' ? none() : <>{found()}{foot()}</>;
  };

  // ---- the sheets
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'stop') return <><p className="cdo">FEMME stops looking through your records, and what it found is hidden. Your records stay as they are. You can start again at any time.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={stop}>{busy === 'stop' ? 'Stopping…' : 'Stop looking'}</button><button className="ln" onClick={() => shut()}>Keep it on</button></div></>;
    if (sheet === 'answers') return <>{questions()}{wrong}<div className="two">{come === 'come' && hormones === 'yes' ? <button className="go" disabled={wait} onClick={uses}>{busy === 'uses' ? 'Saving…' : 'Save and stop looking'}</button> : <button className="go" disabled={!ready || wait} onClick={start}>{busy === 'start' ? 'Looking…' : 'Save and look again'}</button>}</div></>;
    const rows = daysOf(one.m, one.p);
    return rows.length ? <ul className="cdl">{rows.map((r) => <li key={r.day}><button onClick={() => lead(() => onDay(r.day))}><span><b>{full(r.day).replace(/ \d{4}$/, '')}</b><span className="s">{r.what}{r.together ? '. Came together' : ''}</span></span><Icon d={RIGHT} size={20} /></button></li>)}</ul> : <p className="cdo">Neither began in this month on a day FEMME looked at.</p>;
  };
  return <Space sp={sp} root="fp1" name="Find my patterns" at={3} night={night} opening="Opening your patterns" ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={{ stop: 'Stop looking for patterns?', answers: 'Your answers', month: one?.m ? `${one.m.name} ${one.m.year}` : '' }} inside={inside}>{data ? page() : null}</Space>;
}
