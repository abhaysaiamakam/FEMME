'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/conceive.css';
import { api, isDemonstration } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { DOCTOR, FACTS, RESULTS, SAID, TIPS, estimatesOf, headOf, lastPeriod, pathOf, petalsOf, readDay, testLine, whereOf } from '../lib/conceive.js';
import { shift } from '../lib/day.js';
import { daysOf, wordsOf } from '../lib/signs.js';
import { HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', INFO = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.500M12 7.500v.2', TICK = 'M5 12.500l4.500 4.500L19 7.500', STRIP = 'M7 10h50a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z';
const PIC = {
  signs: { w: 'M11 25a5 5 0 1 0 10 0 5 5 0 1 0-10 0z', k: 'M23.500 20.500L50 6a4 4 0 0 1 4 7L26 28.500a10 10 0 1 1-2.500-8zM33 15l2 4M40 11.500l2 4' }, test: { k: STRIP },
  sex: { k: 'M22 19h20a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H22a2 2 0 0 1-2-2V21a2 2 0 0 1 2-2zM25.500 19v-5a6.500 6.500 0 0 1 13 0v5M32 25v3.500' }, since: { k: 'M20 9h24a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H20a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3zM17 17h30M25 6v6M39 6v6' },
  POSITIVE: { k: `${STRIP}M29 15v10M37 15v10` }, NEGATIVE: { k: `${STRIP}M29 15v10` }, UNCLEAR: { k: `${STRIP}M29 15v10M37 17v1M37 21v1` }, INVALID: { k: `${STRIP}M28 16l8 8M36 16l-8 8` },
};
const Pic = ({ of }) => <svg className="gl" viewBox="0 0 64 40" aria-hidden="true">{Object.entries(PIC[of]).map(([k, d]) => <path key={k} className={k} d={d} />)}</svg>;
const Petal = ({ egg }) => <svg viewBox="0 0 40 112" aria-hidden="true"><path className="bd" d="M20 110C6 88-3 62 4 36 8 21 15 10 20 3c5 7 12 18 16 33 7 26-2 52-16 74z" /><path className="rib" d="M20 104C20 80 20 50 20 20M20 92C13 74 10 56 12 38M20 92C27 74 30 56 28 38" />{egg ? <circle className="egg" cx="20" cy="78" r="6.5" /> : null}</svg>;
const NAMES = { help: 'Get help now', test: 'Pregnancy test', sex: 'Days you had sex', since: 'Trying to conceive', how: 'About your fertile days', doc: 'When to see a doctor', baby: 'Start your pregnancy' };
const F = '/health/fertility', ENDS = [['PAUSED', 'Pause for now', 'Start again whenever you like'], ['PREGNANT', 'I’m pregnant', 'Move on to your pregnancy'], ['STOPPED', 'Stop', 'End this. Everything you logged is kept']];
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

/** Trying to conceive: her estimated fertile days, her tests and her own choices. It lies over whatever opened it. */
export default function Conceive({ today, stage, night, covered, stamp, at = 0, onLog, onSigns, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [sheet, setSheet] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]);
  const [when, setWhen] = useState('today'), [date, setDate] = useState(today), [basis, setBasis] = useState('LAST_PERIOD'), [sure, setSure] = useState(false);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), closed = useRef(false), then = useRef(null), leave = useRef(null), turn = useRef(0), keys = useRef({}), later = useRef([]), made = useRef(null);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const key = (name) => (keys.current[name] ??= crypto.randomUUID());

  // ---- what she logged and what the server estimates
  const load = async (quietly) => {
    const me = turn.current += 1;
    if (!quietly) setFailed('');
    try {
      const [trying, tests, attempts, history, calendar, signs] = await Promise.all([api('GET', `${F}/trying-periods`), api('GET', `${F}/pregnancy-tests?limit=50`), api('GET', `${F}/attempts?limit=100`), api('GET', '/health/cycles/history'), quiet(api('GET', `/health/calendar?from=${shift(today, -60)}&to=${shift(today, 60)}`)), quiet(api('GET', `/health/reproductive-observations?from=${shift(today, -1)}&to=${today}&limit=100`))]);
      if (live.current && me === turn.current) setData({ trying: trying.data, tests: tests.data, attempts, cycles: history.cycles, calendar, signs: signs?.data ?? null });
    } catch (error) {
      if (lost(error) || me !== turn.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp), mine = useRef(false);
  // a new sign or period can move the estimate, which is worked out in the background, so it is read again a little later
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) { mine.current = false; return; } load(true); later.current.forEach(clearTimeout); later.current = [3000, 9000].map((ms) => setTimeout(() => live.current && load(true), ms)); }, [stamp]);

  const d = data, open = d?.trying.find((t) => !t.endedOn) ?? null, newest = d ? [...d.trying].sort((a, b) => b.startedOn.localeCompare(a.startedOn))[0] ?? null : null;
  const est = estimatesOf(d?.calendar, lastPeriod(d?.cycles, today)?.periodStart), where = d ? whereOf({ ...d, est, today }) : null, positive = where === 'POSITIVE' ? [...d.tests].sort((a, b) => b.day.localeCompare(a.day)).find((t) => t.result === 'POSITIVE') : null;
  const [lead, sub] = d ? !d.calendar && where === 'NONE' ? ['Your estimates could not load', 'Everything else here still works.'] : headOf({ where, est, today, paused: newest?.endedOn, test: positive?.day, cycles: d.cycles, denied: !!d.calendar?.estimatesSuppressed }) : ['', ''];
  const petals = d ? petalsOf({ where, est, today }) : null, path = d ? pathOf({ where, est, cycles: d.cycles, today }) : [], line = d ? testLine({ ...d, where, est, today }) : null, sexDays = new Map(d?.attempts.data.map((a) => [a.day, a.id]));
  const week = Array.from({ length: 7 }, (_, i) => shift(today, i - 6)), thisWeek = week.filter((x) => sexDays.has(x)).length, testOn = d?.tests.find((t) => t.day === date) ?? null;

  const signLine = () => {
    if (!d.signs) return 'Temperature, tests and mucus';
    const all = daysOf(d.signs), now = wordsOf(all.get(today), 'CELSIUS'), was = all.get(shift(today, -1))?.test.some((t) => t.valueCode === 'POSITIVE');
    if (all.get(today)?.test.some((t) => t.valueCode === 'POSITIVE')) return 'Ovulation test positive today';
    if (was) return 'Ovulation test positive yesterday';
    const n = [now.temp, now.test, now.mucus, now.more].filter(Boolean).length;
    return n ? `${many(n, 'sign')} logged today` : 'Nothing logged today';
  };

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ conceive: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); later.current.forEach(clearTimeout); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ conceive: true }, ''); shut(); return; }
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
  const tell = (what) => { if (!live.current) return; clearTimeout(timer.current); setToast(what); timer.current = setTimeout(() => live.current && setToast(''), 6000); };
  const show = (k) => {
    if (!sheet) from.current = document.activeElement;
    setErr(''); setToast(''); setSure(false); keys.current = {};
    if (k === 'test') setDate(today);
    if (k === 'since') setDate(open.startedOn);
    if (k === 'baby') { setBasis('LAST_PERIOD'); setDate(lastPeriod(d.cycles, today)?.periodStart ?? ''); }
    if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost);
    setSheet(k);
  };
  const shut = () => { setSheet(''); setErr(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const soon = (what) => tell(`${what} is not built yet. It is coming soon.`);
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else soon(name); };

  // ---- saving: the server first, then the screen
  const work = async (job, done, { stay, tellAll } = {}) => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await job();
      if (!live.current) return;
      await load(true);
      if (!live.current) return;
      if (!stay) shut();
      if (done) tell(done);
      keys.current = {};
      if (tellAll) { mine.current = true; onChanged(); }
    } catch (error) {
      if (lost(error)) return;
      if (error.status === 409) load(true);
      setErr(reach(error, 'That didn’t save.'));
    } finally { if (live.current) setBusy(false); }
  };
  /** Her stage changes only on her own choice here; one she already has is fine. */
  const stageTo = async (next, support) => { try { await api('POST', '/life-stage/transitions', { stage: next, ...(support ? { supportingRecord: support } : {}) }, key(next)); } catch (error) { if (error.status !== 409) throw error; } };
  const onlyNew = !stage || ['TRACKING', 'PREGNANCY_ENDED', 'UNSET'].includes(stage);
  const begin = () => {
    const r = when === 'today' ? { day: today } : readDay(date, today);
    if (r.error) return setErr(r.error);
    work(async () => {
      await api('PUT', '/health/profile/me/modules/fertility', { enabled: true });
      const t = made.current ?? await api('POST', `${F}/trying-periods`, { startedOn: r.day }, key(`start${r.day}`));
      made.current = t;
      if (onlyNew) await stageTo('CONCEIVING', { kind: 'TRYING_PERIOD', id: t.id });
      made.current = null;
    }, 'Started. You can change this any time', { tellAll: true });
  };
  const resume = () => work(async () => {
    await api('PUT', '/health/profile/me/modules/fertility', { enabled: true });
    // the same day: the pause is taken back; a later day: a new start
    if (newest.endedOn === today) await api('PATCH', `${F}/trying-periods/${newest.id}`, { endedOn: null, expectedRevision: newest.revision }); else await api('POST', `${F}/trying-periods`, { startedOn: today }, key('again'));
    if (onlyNew) await stageTo('CONCEIVING');
  }, 'Welcome back', { tellAll: true });
  const saveSince = () => { const r = readDay(date, today); if (r.error) return setErr(r.error); if (r.day === open.startedOn) return shut(); work(() => api('PATCH', `${F}/trying-periods/${open.id}`, { startedOn: r.day, expectedRevision: open.revision }), 'Saved'); };
  const end = (ending) => {
    if (ending === 'PREGNANT') return show('baby');
    work(async () => { await api('PATCH', `${F}/trying-periods/${open.id}`, { endedOn: today, ending, expectedRevision: open.revision }); if (ending === 'STOPPED' && stage === 'CONCEIVING') await stageTo('TRACKING'); }, ending === 'PAUSED' ? 'Paused. Start again whenever you like' : 'Stopped. Everything you logged is kept', { tellAll: true });
  };
  const saveTest = (result) => {
    const r = readDay(date, today);
    if (r.error) return setErr(r.error);
    if (testOn?.result === result) return shut();
    work(async () => { if (testOn) await api('PATCH', `${F}/pregnancy-tests/${testOn.id}`, { result, expectedRevision: testOn.revision }); else await api('POST', `${F}/pregnancy-tests`, { day: r.day, result }, key(`test${r.day}${result}`)); }, SAID[result]);
  };
  const dropTest = () => work(() => api('DELETE', `${F}/pregnancy-tests/${testOn.id}`), 'Removed');
  const sexLog = (enabled) => work(() => api('PUT', `${F}/attempts/setting`, { enabled }), enabled ? '' : 'Turned off. Your days are kept until you delete them', { stay: enabled });
  const sexDay = (day) => work(() => (sexDays.has(day) ? api('DELETE', `${F}/attempts/${sexDays.get(day)}`) : api('POST', `${F}/attempts`, { day }, key(`sex${day}${Date.now()}`))), '', { stay: true });
  const sexWipe = () => { if (!sure) return setSure(true); work(() => api('DELETE', `${F}/attempts`), 'All days deleted'); };
  /** She moves on to pregnancy: one new pregnancy, dated from what she gives here. A step that failed is tried again, never made twice. */
  const pregnancy = useRef({});
  const startBaby = async () => {
    const ok = basis === 'LAST_PERIOD' ? readDay(date, today, 300) : /^\d{4}-\d{2}-\d{2}$/.test(date) && date > today && date <= shift(today, 294) ? { day: date } : { error: 'Choose the due date your doctor or midwife gave you.' };
    if (ok.error) return setErr(ok.error);
    if (busy) return;
    setBusy(true); setErr('');
    const did = pregnancy.current;
    try {
      did.id ??= (await api('POST', '/health/profile/me/pregnancies', { status: 'ONGOING' }, did.key ??= crypto.randomUUID())).id;
      if (did.dated !== ok.day) { await api('POST', `/health/pregnancy/${did.id}/dating`, { basis: basis === 'LAST_PERIOD' ? 'LAST_PERIOD' : 'CLINICIAN_DUE_DATE', basisDate: ok.day }, crypto.randomUUID()); did.dated = ok.day; }
      await stageTo('PREGNANT', { kind: 'PREGNANCY', id: did.id });
      if (open && !did.ended) { await api('PATCH', `${F}/trying-periods/${open.id}`, { endedOn: today, ending: 'PREGNANT', expectedRevision: open.revision }); did.ended = true; }
      if (!live.current) return;
      mine.current = true; onChanged(); closed.current = false; setSheet(''); go('pregnant');
      // the sheet is gone before the page steps back, so back leaves the screen
    } catch (error) { if (!lost(error)) { setErr(reach(error, 'That didn’t finish.')); if (error.status === 409) load(true); } } finally { if (live.current) setBusy(false); }
  };

  // ---- the screen
  const inert = covered || sheet ? { inert: true } : {}, rows = !!open;
  const Row = ({ of, name, text, tap, go: label, has }) => <button className="sr" onClick={tap}><Pic of={of} /><span><b>{name}</b><span className="s">{text}</span></span><span className={`ad${has ? ' has' : ''}`}>{label}</span></button>;
  const note = <p className="foot">General advice, based on NHS guidance. Not clinically reviewed.</p>;
  const dated = (label, extra) => <input className="dt" type="date" aria-label={label} aria-invalid={!!err} value={date} onChange={(e) => { setDate(e.target.value); setErr(''); }} {...extra} />;
  const problem = err ? <p className="err" role="alert">{err}</p> : null;

  return (
    <div className={`fm fu sg tc${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Trying to conceive</h1><button className="help" onClick={() => show('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !d ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your days</p></section> : (
              <>
                <section className="l" aria-label="In short">
                  <h2 className="lead1">{lead}</h2><p className="foot">{sub}{!d.calendar && where === 'NONE' ? <> <button className="txt" onClick={() => load(true)}>Try again</button></> : null}</p>
                  {where === 'START' ? (
                    <>
                      <p className="lab">When did you start?</p>
                      <div className="chips" role="group" aria-label="When did you start?">{[['today', 'Today'], ['day', 'An earlier day']].map(([k, name]) => <button key={k} className="chip" aria-pressed={when === k} onClick={() => { setWhen(k); setErr(''); if (k === 'day' && date === today) setDate(shift(today, -30)); }}>{name}</button>)}</div>
                      {when === 'day' ? dated('The day you started', { max: today }) : null}
                      {sheet ? null : problem}
                      <button className="go wide" disabled={busy} onClick={begin}>{busy ? 'Starting…' : 'Start'}</button>
                      <p className="foot">You can pause or stop whenever you like. Your periods and signs stay as they are.</p>
                    </>
                  ) : null}
                  {where === 'PAUSED' ? <>{sheet ? null : problem}<button className="go wide" disabled={busy} onClick={resume}>{busy ? 'Starting…' : 'Start again'}</button></> : null}
                  {where === 'POSITIVE' ? (
                    <>
                      <div className="two"><button className="go" onClick={() => show('baby')}>Start my pregnancy</button><button className="ln" onClick={() => go()}>Not yet</button></div>
                      <p className="foot">FEMME changes nothing until you choose.</p>
                      <p style={{ marginTop: 18 }}><b style={{ fontWeight: 600 }}>Sharp, sudden belly pain, heavy bleeding, or feeling faint?</b> Don’t wait.</p><button className="txt" onClick={() => show('help')}>Get help now</button>
                    </>
                  ) : null}
                </section>
                {petals ? (
                  <section className="l" aria-label={petals.red ? 'Your next period' : 'Your fertile days'}>
                    <div className="hd2"><h3>{petals.red ? 'Your next period' : 'Your fertile days'}</h3>{petals.red ? null : <button className="how" onClick={() => show('how')}><Icon d={INFO} size={22} />Explain this</button>}</div>
                    <ol className={`pts${petals.days.length < 7 ? ' few' : ''}`}>{petals.days.map((p) => <li key={p.day} className={`pt${petals.red ? ' red' : ''}${p.now ? ' now' : p.gone ? ' gone' : ''}`}><Petal egg={p.egg} /><span aria-hidden="true">{p.week}</span><b aria-hidden="true">{p.date}</b><span className="hear">{p.says}</span></li>)}</ol>
                    {petals.days.some((p) => p.egg) ? <p className="key"><i aria-hidden="true" />You may ovulate around these days</p> : null}
                    {path.length ? <ol className="way" aria-label="This cycle">{path.map((p) => <li key={p.name} className={p.on ? 'on' : ''} aria-current={p.on ? 'step' : undefined}><b>{p.name}</b>{p.when}</li>)}</ol> : null}
                    <p className="foot">{petals.red ? 'An estimate from what you logged. It can come earlier or later.' : 'An estimate from what you logged. It can be wrong, and you can get pregnant on other days too.'}</p>
                  </section>
                ) : null}
                {rows ? (
                  <section className="r" aria-label="Your log"><h3>Your log</h3>
                    <div className="rows">
                      <Row of="signs" name="Fertility signs" text={signLine()} go="Open" has tap={() => onSigns()} />
                      <Row of="test" name="Pregnancy test" text={line.text} go={line.has ? 'Change' : 'Add'} has={line.has} tap={() => show('test')} />
                      <Row of="sex" name="Days you had sex" text={d.attempts.enabled ? thisWeek ? `${many(thisWeek, 'day')} in the last week` : 'Private, nothing this week' : d.attempts.data.length ? 'Private, and turned off' : 'Private, and off for now'} go={d.attempts.enabled ? 'Open' : 'Set up'} has tap={() => show('sex')} />
                      <Row of="since" name={`Trying since ${say.date(open.startedOn)}${open.startedOn.slice(0, 4) === today.slice(0, 4) ? '' : ` ${open.startedOn.slice(0, 4)}`}`} text="Change, pause or stop" go="Change" has tap={() => show('since')} />
                    </div>
                  </section>
                ) : null}
                {where === 'PAUSED' ? null : (
                  <section className="l" aria-label="Good to know"><h3>{where === 'START' ? 'Good to know first' : 'Good to do now'}</h3>
                    <ul className="tips">{TIPS.map(([a, b]) => <li className="tip" key={a}><b>{a}</b>{b}</li>)}</ul>
                    {where === 'POSITIVE' ? null : <button className="txt" style={{ marginTop: 12 }} onClick={() => show('doc')}>When to see a doctor</button>}{note}
                  </section>
                )}
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={NAMES[sheet]} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{NAMES[sheet]}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'test' ? (
              <>
                <p className="lab">Day of the test</p>{dated('Day of the test', { max: today })}
                <div className="ops" role="group" aria-label="Result">{RESULTS.map(([c, name, what]) => { const is = testOn?.result === c; return <button key={c} className="op1" aria-pressed={is} disabled={busy} onClick={() => saveTest(c)}><Pic of={c} /><span><b>{name}</b><span className="s">{what}</span></span>{is ? <Icon d={TICK} width={2.4} /> : null}</button>; })}</div>
                {testOn ? <button className="txt" disabled={busy} onClick={dropTest}>Remove this test</button> : null}{problem}
                <p className="foot">Tests are most reliable from the first day your period is late.{where === 'NONE' ? ' If you are not sure when that is, test at least 21 days after you last had sex without contraception.' : ''} A negative is less certain than a positive.</p>{note}
              </>
            ) : null}
            {sheet === 'sex' && !d.attempts.enabled ? (
              <>
                <p style={{ marginTop: 14 }}>Some people like to note the days they had sex, to look back on. It is off unless you turn it on.</p>
                <ul className="lst"><li className="fx"><b>Only the date is saved</b><span className="s">Nothing else is asked.</span></li><li className="fx"><b>It changes nothing</b><span className="s">FEMME does not use it for any estimate.</span></li><li className="fx"><b>You can delete it all</b><span className="s">At any time.</span></li></ul>
                {problem}<button className="go wide" disabled={busy} onClick={() => sexLog(true)}>{busy ? 'Turning on…' : 'Turn on'}</button>
                {d.attempts.data.length ? <button className="txt" disabled={busy} onClick={sexWipe}>{sure ? 'Yes, delete every day' : 'Delete the days you logged'}</button> : null}
              </>
            ) : null}
            {sheet === 'sex' && d.attempts.enabled ? (
              <>
                <p style={{ marginTop: 14 }}>Tap a day to add it or take it away.</p>
                <div className="wk7" role="group" aria-label="The last seven days">{week.map((x) => <button key={x} disabled={busy} aria-pressed={sexDays.has(x)} aria-label={say.long(x)} onClick={() => sexDay(x)}>{x === today ? 'Today' : say.long(x).slice(0, 3)}<b>{Number(x.slice(8))}</b></button>)}</div>
                <p className="foot">Only the date is saved, and no estimate uses it.</p>{problem}
                {sure ? <p role="status" style={{ marginTop: 12 }}>This deletes every day you logged here. It cannot be undone.</p> : null}
                <div className="two"><button className="ln" disabled={busy} onClick={() => sexLog(false)}>Turn off</button>{d.attempts.data.length ? <button className="ln" disabled={busy} onClick={sexWipe}>{sure ? 'Yes, delete all' : 'Delete all'}</button> : null}</div>
              </>
            ) : null}
            {sheet === 'since' && open ? (
              <>
                <p className="lab">Started</p>{dated('The day you started', { max: today })}{problem}<button className="go wide" disabled={busy} onClick={saveSince}>{busy ? 'Saving…' : 'Save'}</button>
                <p className="lab">Something changed?</p><div className="ops">{ENDS.map(([k, name, what]) => <button key={k} className="op1 bare1" disabled={busy} onClick={() => end(k)}><span><b>{name}</b><span className="s">{what}</span></span></button>)}</div>
              </>
            ) : null}
            {sheet === 'baby' ? (
              <>
                <p style={{ marginTop: 14 }}>FEMME works out your weeks from one date. You can correct it later.</p>
                <div className="chips" role="group" aria-label="Which date do you have?">{[['LAST_PERIOD', 'My last period'], ['DUE', 'My due date']].map(([k, name]) => <button key={k} className="chip" aria-pressed={basis === k} onClick={() => { setBasis(k); setErr(''); setDate(k === 'DUE' ? '' : lastPeriod(d.cycles, today)?.periodStart ?? ''); }}>{name}</button>)}</div>
                <p className="lab">{basis === 'DUE' ? 'The due date your doctor or midwife gave you' : 'First day of your last period'}</p>{dated(basis === 'DUE' ? 'Due date' : 'First day of your last period', basis === 'DUE' ? { min: today } : { max: today })}{problem}
                <button className="go wide" disabled={busy} onClick={startBaby}>{busy ? 'Starting…' : 'Start my pregnancy'}</button>
                <p className="foot">Your Today screen will follow your pregnancy. Everything you logged before stays.</p>
              </>
            ) : null}
            {sheet === 'how' || sheet === 'doc' ? <><ul className="lst">{(sheet === 'how' ? FACTS : DOCTOR).map(([a, b]) => <li className="fx" key={a}><b>{a}</b><span className="s">{b}</span></li>)}</ul>{note}{isDemonstration() ? <p className="foot">Demonstration only.</p> : null}</> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
