'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import { api, isDemonstration } from '../lib/api';
import { gap, range, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { CERVIX, MUCUS, NOTICED, TESTS, WAYS, dayNumber, daysOf, degrees, factsOf, fertileDays, habitOf, headOf, planMore, plotOf, readTemp, unitName, viewsOf, wordsOf } from '../lib/signs.js';
import { degreesFor } from '../lib/units.js';
import { ThemeButton, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18', INFO = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.500M12 7.500v.2', TICK = 'M5 12.500l4.500 4.500L19 7.500';
const PADS = 'M0 9h11a11 11 0 0 1 0 22H0zM64 9H53a11 11 0 0 0 0 22h11z', STRIP = 'M7 10h50a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z', TWO = 'M27 15v10M29 15v10';
const DROP = 'M27 13c3 5 4 7 4 8.500a4 4 0 0 1-8 0c0-1.500 1-3.500 4-8.500zM38 20c3 5 4 7 4 8.500a4 4 0 0 1-8 0c0-1.500 1-3.500 4-8.500z';
// each picture: f finger and thumb, w wet, v a strand between them, k outline
const PIC = {
  temp: { w: 'M11 25a5 5 0 1 0 10 0 5 5 0 1 0-10 0z', k: 'M23.500 20.500L50 6a4 4 0 0 1 4 7L26 28.500a10 10 0 1 1-2.500-8zM33 15l2 4M40 11.500l2 4' }, test: { k: STRIP }, mucus: { f: PADS }, more: { k: 'M32 10v20M22 20h20' },
  POSITIVE: { k: `${STRIP}${TWO}M43 15v10M45 15v10` }, NEGATIVE: { k: `${STRIP}${TWO}M44 18v4` }, INCONCLUSIVE: { k: `${STRIP}M29 17.500a3 3 0 1 1 4.500 2.500c-1 .7-1.500 1-1.500 2M32 25.500v.2` }, INVALID: { k: `${STRIP}M28 16l8 8M36 16l-8 8` },
  DRY: { f: PADS }, STICKY: { f: PADS, v: 'M23 20l5-3M41 20l-5 3M23 24l4 1M41 24l-4-1' }, CREAMY: { f: PADS, w: 'M22 20c0-7 20-7 20 0s-20 7-20 0z' }, WATERY: { f: PADS, w: DROP }, EGG_WHITE: { f: PADS, v: 'M21 16c6 7 16 7 22 0M21 22c6 9 16 9 22 0' },
};
const Pic = ({ of }) => <svg className="gl" viewBox="0 0 64 40" aria-hidden="true">{Object.entries(PIC[of]).map(([k, d]) => <path key={k} className={k} d={d} />)}</svg>;
const NAMES = { temp: 'Temperature', test: 'Ovulation test', mucus: 'Cervical mucus', more: 'More signs' }, URL = '/health/reproductive-observations';
const ABOUT = [['Temperature', 'It often rises a little after ovulation, so it looks back, not ahead. Illness, alcohol and short sleep can move it. FEMME does not mark a rise for you, but a clear one can move its estimated fertile days.'], ['Ovulation test', 'It finds a hormone that rises before ovulation. A positive test can move your estimated fertile days, but it is not proof that you ovulated. With PCOS, tests can stay positive for longer.'], ['Cervical mucus', 'It often gets wetter and stretchier in the days before ovulation. Medicines and infections can change it.'], ['Not for preventing pregnancy', 'Nothing here tells you a day is safe. A doctor or nurse can help you choose contraception.']];
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

/** Her fertility signs, one cycle at a time: what she logged, drawn day by day, and the four things she can add. It lies over whatever opened it. */
export default function Signs({ today, stage, cycle, due, at: startDay, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [cycles, setCycles] = useState(null), [failed, setFailed] = useState(''), [got, setGot] = useState({ all: {}, read: {} }), [birth, setBirth] = useState(null), [slow, setSlow] = useState(''), [fertile, setFertile] = useState([]), [estimated, setEstimated] = useState(false), [fresh, setFresh] = useState(0), [n, setN] = useState(0), [whole, setWhole] = useState(false), [sel, setSel] = useState(startDay ?? today), [unit, setUnit] = useState(null);
  const [sheet, setSheet] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]), [text, setText] = useState(''), [way, setWay] = useState('ORAL'), [want, setWant] = useState({ cervix: {}, noticed: [] }), [again, setAgain] = useState(false);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), closed = useRef(false), then = useRef(null), leave = useRef(null), turn = useRef(0), key = useRef(''), later = useRef([]), roll = useRef(null);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const pregnant = !!due, estimates = !!cycle && !pregnant;

  // ---- her periods, then what she logged in the cycle on show
  const load = async (quietly) => {
    const me = turn.current += 1;
    if (!quietly) setFailed('');
    try { const [reply, overview] = await Promise.all([api('GET', '/health/cycles/history'), stage === 'POSTPARTUM' ? quiet(api('GET', '/health/postpartum/overview')) : null]);
      if (!live.current || me !== turn.current) return;
      setBirth(overview?.birth?.endedOn ?? null); setCycles(reply.cycles);
      if (quietly && view) { setGot((g) => ({ ...g, read: { [view.from]: true } })); read(view); }
    } catch (error) {
      if (lost(error) || me !== turn.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp), mine = useRef(false);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) mine.current = false; else load(true); }, [stamp]);
  const last = (cycles ?? []).reduce((day, c) => (c.periodStart > day ? c.periodStart : day), ''), paused = pregnant || stage === 'MENOPAUSE' || (stage === 'POSTPARTUM' && !(birth && last > birth));
  const views = useMemo(() => (cycles ? viewsOf(cycles, today, { paused, pregnant }) : []), [cycles, today, paused, pregnant]), view = views[Math.min(n, views.length - 1)] ?? null, records = !!view && !!got.read[view.from];
  const read = async (v) => {
    setSlow('');
    try {
      let all = [], cursor = '';
      for (let page = 0; page < 10; page += 1) {
        const reply = await api('GET', `${URL}?from=${v.from}&to=${v.last}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        all = [...all, ...reply.data]; cursor = reply.pageInfo.nextCursor;
        if (!cursor) break;
      }
      if (live.current) setGot((g) => ({ read: { ...g.read, [v.from]: true }, all: { ...Object.fromEntries(Object.entries(g.all).filter(([, r]) => r.observedOn < v.from || r.observedOn > v.last)), ...Object.fromEntries(all.map((r) => [r.id, r])) } }));
    } catch (error) { if (!lost(error)) setSlow(reach(error, 'Your signs could not load.')); }
  };
  useEffect(() => { if (view && !records) read(view); }, [view, records]);
  useEffect(() => {
    if (!estimates || !views[0]?.start) { setFertile([]); setEstimated(true); return; }
    quiet(api('GET', `/health/calendar?from=${views[0].from}&to=${views[0].to}`)).then((reply) => { if (live.current) { setFertile(fertileDays(reply)); setEstimated(!!reply); } }, lost);
  }, [views, estimates, fresh]);
  // a day asked for from outside opens the cycle that holds it
  const placed = useRef(false);
  useEffect(() => { if (views.length && !placed.current) { placed.current = true; const i = views.findIndex((v) => sel >= v.from && sel <= v.last); if (i > 0) setN(i); else if (i < 0) setSel(views[0].last); } }, [views]);

  const days = useMemo(() => daysOf(Object.values(got.all)), [got]), habit = habitOf(days), shown = unit ?? degreesFor() ?? habit.unit, day = view && sel >= view.from && sel <= view.last ? sel : view?.last, on = days.get(day), words = wordsOf(on, shown);
  const plot = view ? plotOf(view, days, shown, view === views[0] ? fertile : []) : null, pct = (v) => `${v.toFixed(2)}%`;
  const top = views[0] && got.read[views[0].from] ? headOf({ view: views[0], days, today, pregnant, any: days.size > 0, stopped: stage === 'MENOPAUSE' }) : null, number = view ? dayNumber(view, day) : null, isToday = day === today, bare = pregnant && !view?.start && !days.size; // nothing to show and nothing to track

  // the day she picked is kept in the middle of the chart
  const placedAt = useRef('');
  useEffect(() => {
    const el = roll.current, on = el?.querySelector('.co.on');
    if (!on || whole) { placedAt.current = ''; return; }
    const here = el.getBoundingClientRect(), it = on.getBoundingClientRect();
    el.scrollTo({ left: el.scrollLeft + it.left - here.left - (here.width - it.width) / 2, behavior: placedAt.current === view.from ? 'smooth' : 'instant' });
    placedAt.current = view.from;
  }, [day, whole, view, bare]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ signs: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); later.current.forEach(clearTimeout); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ signs: true }, ''); shut(); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (e) => {
      if (!sheet || covered) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered]);

  // ---- small things
  const tell = (what) => { if (!live.current) return; clearTimeout(timer.current); setToast(what); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const open = (k) => {
    from.current = document.activeElement; setErr(''); setToast(''); setAgain(false); key.current = crypto.randomUUID();
    if (k === 'temp') { const r = on?.temp.at(-1), start = r ? degrees(r.numericValue, r.temperatureUnit, shown) : null; setText(start === null ? '' : start.toFixed(2)); setWay(r?.measurementMethod ?? habit.way); }
    if (k === 'more') setWant({ cervix: { ...on?.cervix.at(-1)?.details }, noticed: NOTICED.map(([c]) => c).filter((c) => on?.noticed.some((r) => r.indicatorCode === c)) });
    if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost);
    setSheet(k);
  };
  const shut = () => { setSheet(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const turnTo = (i) => { const v = views[i]; setN(i); setSel(v.last === today ? today : shift(v.from, Math.min(13, gap(v.from, v.last)))); };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(day); else if (i === 3) go('insights'); else go('ai'); };

  // ---- saving: each change goes to the server first, and only then to the picture
  const put = (record) => setGot((g) => ({ ...g, all: { ...g.all, [record.id]: record } }));
  const drop = (id) => setGot((g) => ({ ...g, all: Object.fromEntries(Object.entries(g.all).filter(([k]) => k !== id)) }));
  const work = async (done, job) => {
    if (busy) return;
    setBusy(true); setErr('');
    let changed = false;
    try { await job(() => { changed = true; }); if (!live.current) return; shut(); tell(done); } catch (error) { if (!lost(error)) setErr(reach(error, 'That didn’t save.')); } finally { if (live.current) setBusy(false); if (changed && live.current) { mine.current = true; onChanged(); lookAgain(); } }
  };
  const write = async (had, body, touched, id = key.current) => { const record = had ? await api('PATCH', `${URL}/${had.id}`, body) : await api('POST', URL, { observedOn: day, ...body }, id); touched(); if (live.current) put(record); };
  const remove = async (id, touched) => { try { await api('DELETE', `${URL}/${id}`); } catch (error) { if (error.status !== 404) throw error; } touched(); if (live.current) drop(id); };
  /** A sign can move the estimate, which is worked out in the background, so it is read again a little later. */
  const lookAgain = () => { later.current.forEach(clearTimeout); later.current = [2000, 5000, 10000].map((ms) => setTimeout(() => live.current && setFresh((x) => x + 1), ms)); };
  const saveTemp = () => {
    const r = readTemp(text, shown);
    if (r.error) return setErr(r.error);
    work('Temperature saved', (touched) => write(on?.temp.at(-1), { ...(on?.temp.length ? {} : { type: 'BASAL_BODY_TEMPERATURE' }), numericValue: r.value, temperatureUnit: shown, measurementMethod: way }, touched));
  };
  const choose = (kind, code, name) => { const had = again ? null : on?.[kind].at(-1); if (had?.valueCode === code) return shut(); work(`${name} saved`, (touched) => write(had, had ? { valueCode: code } : { type: kind === 'test' ? 'OVULATION_TEST' : 'CERVICAL_MUCUS', valueCode: code, ...(kind === 'test' && isToday ? { observedAt: new Date().toISOString() } : {}) }, touched)); };
  const saveMore = () => { const plan = planMore(on, want); if (!plan.length) return shut(); work('Saved', async (touched) => { for (const [i, step] of plan.entries()) { if (step.do === 'DELETE') await remove(step.id, touched); else await write(step.id ? step : null, step.body, touched, `${key.current}-${i}`); } }); };
  const nudge = (by) => { const now = readTemp(text, shown).value ?? habit.value ?? null; setErr(''); setText((now === null ? degrees(36.5, 'CELSIUS', shown) : text ? now + by : degrees(now, habit.unit, shown)).toFixed(2)); };
  const swap = (next) => { const r = readTemp(text, shown); if (!r.error) setText(degrees(r.value, shown, next).toFixed(2)); setErr(''); setUnit(next); };

  // ---- the screen
  const inert = covered || sheet ? { inert: true } : {}, title = { ...NAMES, help: 'Get help now', how: 'How to read your chart', about: 'What these signs can and can’t tell you' }[sheet] ?? '', newest = on?.[sheet]?.at?.(-1);
  const Pick = ({ children, sub, back, next, a, b, live: say1 }) => <div className="pick"><button className="icon" aria-label={a} disabled={!back} onClick={back || undefined}><Icon d={LEFT} width={2} /></button><p aria-live={say1 ? 'polite' : undefined}>{children}<span className="s">{sub}</span></p><button className="icon" aria-label={b} disabled={!next} onClick={next || undefined}><Icon d={RIGHT} width={2} /></button></div>;
  const chip = (id, name, is, tap) => <button key={id} className="chip" aria-pressed={is} onClick={tap}>{name}</button>;
  const spoken = (d) => { const w = wordsOf(days.get(d), shown), k = dayNumber(view, d); return [`${say.long(d)}${k ? `, day ${k}` : ''}`, w.temp, w.test && `ovulation test ${w.test}`, w.mucus && `mucus ${w.mucus}`, w.more].filter(Boolean).join(', '); };
  const tick = (d, k) => (k ? k === 1 || k % 5 === 0 : gap(view.from, d) % 5 === 0), dashes = (kind) => (whole ? null : plot.empty(kind).map((x) => <span className="non" key={x} style={{ left: pct(x) }} />));
  const arrows = (e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!by) return; e.preventDefault(); const d = shift(day, by); if (d < view.from || d > view.last) return; setSel(d); e.currentTarget.querySelector(`[data-day="${d}"]`)?.focus({ preventScroll: true }); };

  return (
    <div className={`fm fu sg${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Fertility signs</h1><button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>Your signs didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !view ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your signs</p></section> : (
              <>
                <section className="l" aria-label="In short"><h2 className="lead1">{top?.lead ?? 'Your fertility signs'}</h2><p className="foot" role={slow ? 'alert' : undefined}>{slow ? <>{slow} <button className="txt" onClick={() => read(view)}>Try again</button></> : top?.sub ?? 'Reading what you logged…'}</p></section>
                {bare ? null : <section className="l" aria-label="Signs over time">
                  <Pick a="Earlier cycle" b="Later cycle" sub={view.sub} back={n < views.length - 1 && (() => turnTo(n + 1))} next={n > 0 && (() => turnTo(n - 1))}>{view.title}</Pick>
                  <div className="bar2"><div className="seg" role="group" aria-label="How much to show"><button aria-pressed={!whole} onClick={() => setWhole(false)}>Day by day</button><button aria-pressed={whole} onClick={() => setWhole(true)}>Whole cycle</button></div><button className="how" onClick={() => open('how')}><Icon d={INFO} size={22} />Explain this</button></div>
                  <div className="sc" ref={roll}><div className={`tk${whole ? ' all' : ''}`} style={{ width: whole ? 'calc(100% - 42px)' : plot.size * 50 }}>
                    {plot.band ? <div className="wash" style={{ left: pct(plot.band.left), width: pct(plot.band.width) }} /> : null}
                    <div role="group" aria-label="Days" onKeyDown={arrows}>{range(view.from, view.to).map((d) => { const k = dayNumber(view, d), future = d > view.last; return <button key={d} data-day={d} className={`co${d === day ? ' on' : ''}${future ? ' ft' : ''}`} style={{ left: pct(plot.x(d) - 50 / plot.size), width: pct(100 / plot.size) }} tabIndex={d === day ? 0 : -1} disabled={future} aria-pressed={d === day} aria-label={spoken(d)} onClick={() => setSel(d)}>{whole ? <span>{tick(d, k) ? k ?? Number(d.slice(8)) : ''}</span> : <><span>{d === today ? 'Today' : say.long(d).slice(0, 3)}</span><b>{Number(d.slice(8))}</b><span>{k ? `day ${k}` : say.short(d).slice(0, 3)}</span></>}</button>; })}</div>
                    <div className="hd" /><div className="ev" aria-hidden="true">{plot.period ? <span className="pe" style={{ left: 0, width: pct(plot.period.width) }}><b>Period</b></span> : null}{plot.band ? <span className="fe" style={{ left: pct(plot.band.left), width: pct(plot.band.width) }}><b>{whole ? 'Fertile?' : 'Fertile days, estimated'}</b></span> : null}</div>
                    <div className="lt">Temperature<small>{unitName(shown)}</small></div><div className="t" aria-hidden="true">{whole ? plot.ticks.map((t) => <span className="gr" key={t.y} style={{ top: pct(t.y) }}><b>{t.name}</b></span>) : null}<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d={plot.line} /></svg>{plot.points.map((q) => <span key={q.day}><span className="p1" style={{ left: pct(q.x), top: pct(q.y) }} />{whole ? null : <em style={{ left: pct(q.x), top: pct(q.y) }}>{q.name}</em>}</span>)}{dashes('temp')}</div>
                    <div className="lt">Ovulation test{whole ? <small>filled is positive</small> : null}</div><div className="te" aria-hidden="true">{plot.tests.map((t) => <i key={t.day} className={t.kind} style={{ left: pct(t.x) }}>{{ y: '+', n: '−', q: '?' }[t.kind]}</i>)}{dashes('test')}</div>
                    <div className="lt">Cervical mucus{whole ? <small>taller is stretchier</small> : null}</div><div className="mu" aria-hidden="true">{plot.mucus.map((m) => (whole ? <i className="br" key={m.day} style={{ left: pct(m.x), height: `${m.level * 20}%` }} /> : <span className="mk" key={m.day} style={{ left: pct(m.x) }}><Pic of={m.code} />{m.name}</span>))}{dashes('mucus')}</div>
                  </div></div>
                </section>}
                <section className="r" aria-label="The day you picked">
                  {bare ? null : <>
                  <Pick live a="Day before" b="Day after" sub={number ? `Day ${number} of ${view.now ? 'this' : 'that'} cycle` : 'No cycle running'} back={day > view.from && (() => setSel(shift(day, -1)))} next={day < view.last && (() => setSel(shift(day, 1)))}>{isToday ? `Today, ${say.date(day)}` : say.long(day)}</Pick>
                  <div className="rows">{Object.entries(NAMES).map(([k, name]) => {
                    const has = words[k], pic = k === 'test' ? on?.test.at(-1)?.valueCode : k === 'mucus' ? on?.mucus.at(-1)?.valueCode : null, body = <><Pic of={pic ?? k} /><span><b>{name}</b><span className="s">{has || (records ? k === 'more' && !pregnant ? 'Cervix, ovulation pain, sex drive' : 'Not logged' : 'Reading…')}</span></span></>;
                    return pregnant && !has ? <div className="sr" key={k}>{body}</div> : <button className="sr" key={k} disabled={!records} onClick={() => open(k)}>{body}<span className={`ad${has ? ' has' : ''}`}>{has ? 'Change' : 'Add'}</span></button>;
                  })}</div></>}
                  {plot.band ? <p className="foot">The yellow bar is an estimate from what you logged, {say.date(plot.band.from)} to {say.date(plot.band.to)}. It can be wrong, so do not use it to prevent pregnancy.</p> : estimates && estimated && view === views[0] ? <p className="foot">No estimated fertile days right now. With your permission, FEMME works them out from enough regular periods or a positive ovulation test.</p> : null}
                  <button className="txt" style={{ marginTop: 14 }} onClick={() => open('about')}>What these signs can and can’t tell you</button>
                </section>
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={1} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><div><h2 style={{ fontSize: 24 }}>{title}</h2>{NAMES[sheet] ? <p className="s">{isToday ? 'Today' : say.long(day)}{number ? `, day ${number}` : ''}</p> : null}</div><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'temp' ? (
              <form noValidate onSubmit={(e) => { e.preventDefault(); saveTemp(); }}>
                <div className="num"><button type="button" aria-label="A little lower" onClick={() => nudge(-0.01)}>−</button><input inputMode="decimal" autoComplete="off" aria-label={`Temperature in ${unitName(shown)}`} aria-invalid={!!err} placeholder={shown === 'CELSIUS' ? '36.50' : '97.70'} maxLength={6} value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} /><button type="button" aria-label="A little higher" onClick={() => nudge(0.01)}>+</button></div>
                <div className="chips" style={{ justifyContent: 'center' }} role="group" aria-label="Unit">{['CELSIUS', 'FAHRENHEIT'].map((u) => <button type="button" key={u} className="chip" aria-pressed={shown === u} onClick={() => shown !== u && swap(u)}>{unitName(u)}</button>)}</div>
                <p className="lab">Measured</p><div className="chips" role="group" aria-label="Measured">{WAYS.map(([c, name]) => <button type="button" key={c} className="chip" aria-pressed={way === c} onClick={() => setWay(c)}>{name}</button>)}</div>
                <p className="foot">Easiest to compare when you take it on waking, before you get up, the same way each day.</p>
                {err ? <p className="err" role="alert">{err}</p> : null}
                <button className="go wide" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              </form>
            ) : null}
            {sheet === 'test' || sheet === 'mucus' ? (
              <>
                {again ? <p className="foot">Add your next test for this day.</p> : null}
                <div className="ops" role="group" aria-label={title}>{(sheet === 'test' ? TESTS : MUCUS).map(([c, name, what]) => { const is = !again && newest?.valueCode === c; return <button key={c} className="op1" aria-pressed={is} disabled={busy} onClick={() => choose(sheet, c, name)}><Pic of={c} /><span><b>{name}</b><span className="s">{what}</span></span>{is ? <Icon d={TICK} width={2.4} /> : null}</button>; })}</div>
                <p className="foot">{sheet === 'mucus' ? 'Look before you wash. If you see more than one kind, pick the wettest.' : 'Tests differ, so go by the leaflet that came with yours.'}</p>
                {sheet === 'test' && newest && !again ? <button className="txt" onClick={() => { setAgain(true); key.current = crypto.randomUUID(); }}>I took another test this day</button> : null}
              </>
            ) : null}
            {sheet === 'more' ? (
              <>
                {CERVIX.map(([k, name, list]) => <div key={k}><p className="lab">{name}</p><div className="chips" role="group" aria-label={name}>{list.map(([c, label]) => chip(c, label, want.cervix[k] === c, () => setWant((w) => ({ ...w, cervix: { ...w.cervix, [k]: w.cervix[k] === c ? '' : c } }))))}</div></div>)}
                <p className="lab">I also noticed</p><div className="chips" role="group" aria-label="I also noticed">{NOTICED.map(([c, label]) => chip(c, label, want.noticed.includes(c), () => setWant((w) => ({ ...w, noticed: w.noticed.includes(c) ? w.noticed.filter((x) => x !== c) : [...w.noticed, c] }))))}</div>
                <p className="foot">Spotting and tender breasts are in Log, with your other symptoms.</p>
                <button className="go wide" disabled={busy} onClick={saveMore}>{busy ? 'Saving…' : 'Save'}</button>
              </>
            ) : null}
            {sheet === 'how' ? (
              <>
                <div className="mine"><b>{view.now && view.start ? 'In this cycle' : `From ${view.title.replace('The last', 'the last')}`}</b>{factsOf(view, days, shown, plot.band).map((x) => <p key={x}>{x}</p>)}</div>
                <ul className="exp">
                  <li><span className="sw1" style={{ border: '2px solid var(--ink)' }}>25</span><span><b>Each column is one day</b>Read down it to see everything from that day. Tap it to add or change something.</span></li>
                  <li><span className="sw1" style={{ background: 'var(--pd)', color: 'var(--onpd)' }}>Period</span><span><b>Red bar</b>The days of your period.</span></li>
                  <li><span className="sw1" style={{ background: 'var(--fe)', color: 'var(--feink)' }}>Fertile</span><span><b>Yellow bar</b>Days you may be more likely to get pregnant. FEMME estimates them, so they can be wrong.</span></li>
                  <li><svg className="gl" viewBox="0 0 64 40" aria-hidden="true"><path d="M8 29L24 26 40 13 56 10" style={{ fill: 'none', stroke: 'var(--pd)', strokeWidth: 2.6 }} />{[[8, 29], [24, 26], [40, 13], [56, 10]].map(([a, b]) => <circle key={a} cx={a} cy={b} r="4" style={{ fill: 'var(--pd)' }} />)}</svg><span><b>Red dots</b>Your temperature. Higher up is warmer. It often goes up a little after ovulation.</span></li>
                  <li><span className="te" style={{ margin: 0 }} aria-hidden="true"><i className="y" style={{ left: 15 }}>+</i><i style={{ left: 49 }}>−</i></span><span><b>Plus and minus</b>Plus is a positive ovulation test, minus is negative, and ? is not clear. A plus means a hormone has risen.</span></li>
                  <li><Pic of="EGG_WHITE" /><span><b>Finger and thumb</b>How your mucus felt between them. Watery and egg white often come before ovulation.</span></li>
                  <li><span style={{ display: 'grid', placeItems: 'center' }} aria-hidden="true"><span style={{ width: 10, height: 2, background: 'var(--soft)' }} /></span><span><b>Small dash</b>Nothing logged. That is fine.</span></li>
                </ul>
                <p className="foot">In Whole cycle the same signs are drawn smaller, so you can see the shape of the month. Filled circles are positive tests, and taller blue bars are stretchier mucus.</p>
                {isDemonstration() ? <p className="foot">Demonstration. Not clinically reviewed.</p> : null}
              </>
            ) : null}
            {sheet === 'about' ? <><ul className="lst">{ABOUT.map(([a, b]) => <li className="fx" key={a}><b>{a}</b><span className="s">{b}</span></li>)}</ul>{isDemonstration() ? <p className="foot">Demonstration. Not clinically reviewed.</p> : null}</> : null}
            {newest && !again && sheet !== 'more' ? <button className="txt" disabled={busy} onClick={() => work('Removed', (touched) => remove(newest.id, touched))}>Remove this {sheet === 'temp' ? 'reading' : sheet === 'test' ? 'test' : 'entry'}</button> : null}
            {err && sheet !== 'temp' ? <p className="err" role="alert">{err}</p> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
