'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { AMOUNTS, REASONS, SUPPORT, WEEKDAYS, aboutOf, againAt, amountOf, answeredToday, choicesFor, everyOf, laterChoices, nextOf, plain, quietReasons, stepsOf, supportOf, waitingOf, weekOf, whyOf } from '../lib/followups.js';
import { ICON as I } from '../lib/icons.js';
import { MOODS } from '../lib/moods.js';
import { ThemeButton, Face, HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18', LOOK_FOR = 60_000;
const TIMES = [['Morning', '09:00'], ['Afternoon', '14:00'], ['Evening', '19:00']];
const rowsOf = (reply) => (Array.isArray(reply) ? reply : reply?.data ?? null);
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
const Small = ({ mood }) => <span className="fc" style={{ background: mood.bg }}><svg viewBox="23 21 54 54" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }}>{mood.art.map((p, i) => <path key={i} d={p.d} fill={p.f} stroke={p.s} strokeWidth={p.w} opacity={p.o} />)}</svg></span>;

/** Follow-ups and check-ins: the question she asked to be asked, the one thing FEMME noticed, and her say over both. It lies over Today. */
export default function FollowUps({ onVisit, onDoctor, onDocs, onMeds, today, stage, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [missing, setMissing] = useState(false), [now, setNow] = useState(() => Date.now());
  const [mine, setMine] = useState(null), [picked, setPicked] = useState(false), [early, setEarly] = useState(''), [names, setNames] = useState({});
  const [sheet, setSheet] = useState(''), [form, setForm] = useState(null), [amount, setAmount] = useState('BALANCED'), [draft, setDraft] = useState(''), [sure, setSure] = useState(false), [why, setWhy] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]), [care, setCare] = useState(null);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turn = useRef(0), logging = useRef(null), working = useRef(false), unchecked = useRef(false);

  // ---- her check-ins and what FEMME noticed
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const load = async (again) => {
    const me = turn.current += 1;
    if (!again) setFailed('');
    try {
      const [schedules, history, feed, settings, conditions, moods, centre] = await Promise.all([api('GET', '/check-in-schedules'), api('GET', '/check-in-occurrences?limit=50'), quiet(api('GET', '/proactive/today')), quiet(api('GET', '/proactive/settings')), quiet(api('GET', '/health/conditions')), quiet(api('GET', '/health/check-ins?limit=100')), quiet(api('GET', '/consent/centre'))]);
      const done = answeredToday(history.data, today), record = done && await quiet(api('GET', `/health/check-ins/${done.wellbeingCheckInId}`));
      if (!live.current || me !== turn.current) return;
      setMissing(!feed || !settings || !conditions || !moods || !centre);
      setMine(record?.rating ? { id: record.id, mood: record.rating - 1, revision: record.revision, note: record.note ?? '' } : null);
      setNow(Date.now());
      setGot({ schedules: schedules.schedules, history: history.data, items: feed?.items ?? [], settings, conditions: rowsOf(conditions) ?? [], moods: rowsOf(moods) ?? [], permit: centre?.purposes.find((p) => p.key === 'PERSONAL_HEALTH_MANAGEMENT') ?? null });
    } catch (error) {
      if (lost(error) || me !== turn.current) return;
      if (again) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  // a check-in can arrive while she is here
  useEffect(() => {
    const again = () => { if (!document.hidden && !sheet && !covered && !working.current) load(true); }, every = setInterval(again, LOOK_FOR);
    document.addEventListener('visibilitychange', again); // the phone was put away and taken out again
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', again); };
  }, [sheet, covered]);

  // one change at a time; a session that has ended goes back to sign-in, anything else is told in words
  const work = async (job, words, inSheet) => {
    if (working.current) return undefined;
    working.current = true; setBusy(true); setErr('');
    try { return await job(); } catch (error) {
      if (lost(error)) return undefined;
      const text = reach(error, words);
      if (inSheet) setErr(text); else tell(text);
      if (error.status === 409 || error.status === 404) load(true);
      return undefined;
    } finally { working.current = false; if (live.current) setBusy(false); }
  };

  // coming back from Quick log with something saved answers the check-in that sent her there
  const seen = useRef(stamp);
  useEffect(() => {
    if (stamp === seen.current) return;
    seen.current = stamp;
    const id = logging.current; logging.current = null;
    if (id) work(async () => { await api('POST', `/check-in-occurrences/${id}/answer`, {}); await load(true); tell('Saved. That check-in is done.'); }, 'What you logged is saved, but the check-in is still open.'); else load(true);
  }, [stamp]);
  const log = (part, id = null) => { logging.current = id; if (sheet) shut(); setToast(null); onLog(part); };

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ follow: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ follow: true }, ''); shut(); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next) => { then.current = next; window.history.back(); };
  useEffect(() => {
    const key = (e) => {
      if (!sheet || covered) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], textarea, input')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet, covered]);

  // ---- small things
  const tell = (words, undo) => { if (!live.current) return; clearTimeout(timer.current); setToast({ words, undo }); timer.current = setTimeout(() => live.current && setToast(null), 5000); };
  const open = (k) => { if (!sheet) from.current = document.activeElement; setErr(''); setSure(false); setToast(null); setSheet(k); if (k === 'help' || k === 'care') helpResources().then((r) => live.current && setHelp(r), lost); };
  const shut = () => { setSheet(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const soon = (what) => { if (sheet) shut(); tell(`${what} is not built yet. It is coming soon.`); };
  /** FEMME's approved safety rules looked at what she saved: their own words come before anything else. */
  const cared = async (saved) => { const words = await guidance(saved); if (!words || !live.current) return false; setCare(words); open('care'); return true; };

  // ---- the check-in
  const { ready, later } = got ? waitingOf(got.history.filter((o) => got.schedules.some((s) => s.enabled && s.id === o.scheduleId)), now) : { ready: [], later: [] };
  const due = ready[0] ?? later.find((o) => o.id === early) ?? null, feeling = due ? due.kind === 'WELLBEING' : !!mine;
  const feel = (i) => {
    if (busy || (!due && mine?.mood === i && !unchecked.current)) return;
    if (navigator.vibrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) { try { navigator.vibrate(12); } catch { /* not allowed here */ } }
    const before = mine;
    setMine({ ...(due ? {} : mine), mood: i }); setPicked(true);
    work(async () => {
      try {
        let id = before?.id, revision = before?.revision;
        if (due) {
          id = (await api('POST', `/check-in-occurrences/${due.id}/answer`, { kind: 'MOOD', rating: i + 1 })).wellbeingCheckInId;
          setGot((g) => ({ ...g, history: g.history.map((o) => (o.id === due.id ? { ...o, canRespond: false, status: 'ANSWERED', wellbeingCheckInId: id, answeredAt: new Date().toISOString() } : o)) }));
          unchecked.current = true; // kept, but the safety rules have not seen it yet: the same face can be tapped again
          revision = (await api('GET', `/health/check-ins/${id}`)).revision;
        }
        // answering a check-in does not look at the safety rules by itself, so the record is always saved through the address that does
        const saved = await api('PATCH', `/health/check-ins/${id}`, { rating: i + 1, expectedRevision: revision });
        unchecked.current = false;
        if (!live.current) return;
        setMine({ id, mood: i, revision: saved.revision, note: saved.note ?? '' });
        setEarly('');
        await cared(saved);
        load(true); onChanged();
      } catch (error) { if (live.current) { setMine(before); setPicked(false); load(true); } throw error; }
    }, unchecked.current || due ? 'That didn’t save fully. Please tap how you feel again.' : 'That didn’t save.');
  };
  const putOff = (hours) => work(async () => { const o = await api('POST', `/check-in-occurrences/${due.id}/later`, { hours }); shut(); setEarly(''); await load(true); tell(againAt(o.deferUntil, today)); onChanged(); }, 'That didn’t save.', true);
  const skip = () => work(async () => { await api('POST', `/check-in-occurrences/${due.id}/skip`); setEarly(''); await load(true); tell('Skipped, and that is fine.'); onChanged(); }, 'That didn’t save.');
  const doneIt = () => work(async () => { await api('POST', `/check-in-occurrences/${due.id}/answer`, {}); await load(true); tell('Done.'); onChanged(); }, 'That didn’t save.');
  const keepWords = (e) => {
    e.preventDefault();
    work(async () => { const saved = await api('PATCH', `/health/check-ins/${mine.id}`, { note: draft.trim() || null, expectedRevision: mine.revision }); if (!live.current) return; setMine({ ...mine, revision: saved.revision, note: saved.note ?? '' }); if (!(await cared(saved))) { shut(); tell('Your words are saved.'); } onChanged(); }, 'That didn’t save. Your words are still here.', true);
  };

  // ---- what FEMME noticed
  const item = got?.items[0] ?? null, one = item?.kind === 'FOLLOW_UP_EPISODE' ? names[item.id]?.[0] : null;
  const act = (action, body) => api('POST', `/proactive/items/${item.id}/${action}`, body ?? {});
  const drop = () => setGot((g) => ({ ...g, items: g.items.slice(1) }));
  useEffect(() => {
    if (!item || names[item.id]) return;
    Promise.all(item.support.filter((s) => SUPPORT[s.type]).slice(0, 20).map(async (s) => { const r = await quiet(api('GET', `${SUPPORT[s.type]}/${s.id}`)); return r && { id: s.id, type: s.type, record: r, ...supportOf(s.type, r) }; }))
      .then((all) => live.current && setNames((n) => ({ ...n, [item.id]: all.filter(Boolean) })), lost);
  }, [item?.id]);
  const nextWeek = () => { const was = item; return work(async () => { await act('snooze'); drop(); onChanged(); tell('FEMME will bring this back in a week.', () => work(async () => { await api('POST', `/proactive/items/${was.id}/open`, {}); setToast(null); await load(true); onChanged(); }, 'That didn’t work.')); }, 'That didn’t save.'); };
  const no = (reason) => work(async () => { const r = await act('dismiss', { reason }); shut(); drop(); tell(r.message ?? 'Thank you. FEMME won’t show this one again.'); onChanged(); }, 'That didn’t save.', true);
  const stopped = () => {
    if (!one) return tell('This entry could not be opened. Try again in a moment.');
    const path = `/health/symptoms/${one.id}`, id = item.id;
    return work(async () => {
      const saved = await api('PATCH', path, { endedOn: { value: today, precision: 'DAY' }, expectedRevision: one.record.revision });
      await quiet(api('POST', `/proactive/items/${id}/act`, {}));
      drop(); onChanged();
      if (!(await cared(saved))) tell(`${one.record.name} now ends today.`, () => work(async () => { await api('PATCH', path, { endedOn: null, expectedRevision: saved.revision }); setNames((n) => ({ ...n, [id]: undefined })); setToast(null); await load(true); onChanged(); }, 'That didn’t work.'));
      // the server then sees that the entry has ended and takes its own note back
      quiet(api('POST', `/proactive/items/${id}/open`, {})).catch(() => null);
    }, 'That didn’t save.');
  };
  const step = (to) => {
    if (to.soon) return soon(to.soon);
    if (to.end) return stopped();
    if (to.week) return nextWeek();
    quiet(act('act')).catch(() => null);
    if (to.visit) { if (sheet) shut(); return onVisit(); }
    if (to.doctor) { if (sheet) shut(); return onDoctor(); }
    if (to.docs) { if (sheet) shut(); return onDocs(); }
    if (to.ai) return go('ai');
    if (to.meds) { if (sheet) shut(); return onMeds(); }
    if (to.log !== undefined) return log(to.log);
    return go(to.periods ? 'periods' : 'calendar');
  };
  const look = () => work(async () => {
    try {
      const r = await api('POST', '/proactive/look');
      await load(true);
      tell(r.items.length ? 'FEMME found something for you.' : r.sentence ?? 'FEMME looked and found nothing worth raising right now.');
      onChanged();
    } catch (error) { if (error.status === 429) return tell('You have asked FEMME to look five times today. Try again tomorrow.'); throw error; }
    return undefined;
  }, 'FEMME could not look.');

  // ---- her say
  const set = got?.settings ? amountOf(got.settings) : null, on = set !== null && set !== 'OFF', words = AMOUNTS.find(([k]) => k === set);
  // most of what FEMME can point out needs this one permission, and without it FEMME has not looked at all
  const permit = got?.permit?.policy ? got.permit : null, unasked = !!permit && !permit.decision.authorised;
  const allow = () => work(async () => {
    await api('POST', '/consent/grant', { policyId: permit.policy.id, accepted: true });
    shut();
    const found = await quiet(api('POST', '/proactive/look')).catch(() => null);
    await load(true); onChanged();
    tell(found?.items.length ? 'Thank you. FEMME found something for you.' : 'Thank you. FEMME will tell you when something is worth your time.');
  }, 'That didn’t save.', true);
  const keepAmount = (inSheet) => work(async () => {
    const settings = await api('PUT', '/proactive/settings', { preset: amount });
    setGot((g) => ({ ...g, settings }));
    if (inSheet) shut();
    await load(true); onChanged();
    if (amount !== 'OFF' && unasked) return open('allow');
    return tell(amount === 'OFF' ? 'FEMME will stay quiet.' : 'Done. You can change this any time.');
  }, 'That didn’t save.', inSheet);
  const whyQuiet = async () => { setWhy(null); open('quiet'); try { const w = await api('GET', '/proactive/why'); if (live.current) setWhy(w); } catch (error) { if (!lost(error)) setErr(reach(error, 'This could not load.')); } };
  const choices = got ? choicesFor({ stage, conditions: got.conditions }) : [];
  const add = () => { setForm({ key: choices[0].key, days: [], at: '19:00' }); open('add'); };
  const change = (s) => { setForm({ id: s.id, version: s.version, name: aboutOf(s, got.conditions).name, days: s.daysOfWeek, at: s.timeOfDay, enabled: s.enabled }); open('add'); };
  const keep = () => {
    const rule = { frequency: form.days.length ? 'WEEKLY' : 'DAILY', daysOfWeek: form.days, timeOfDay: form.at, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    return work(async () => {
      const c = choices.find((x) => x.key === form.key);
      const saved = form.id ? await api('PATCH', `/check-in-schedules/${form.id}`, { expectedVersion: form.version, enabled: true, ...rule }) : await api('POST', '/check-in-schedules', { kind: c.kind, ...(c.trackingKind ? { trackingKind: c.trackingKind } : {}), ...(c.conditionId ? { conditionId: c.conditionId } : {}), ...rule });
      shut(); await load(true); tell(`${aboutOf(saved, got.conditions).name}: ${everyOf(saved)}`); onChanged();
    }, 'That didn’t save.', true);
  };
  const flip = (s) => work(async () => { const saved = await api('PATCH', `/check-in-schedules/${s.id}`, { expectedVersion: s.version, enabled: !s.enabled }); setGot((g) => ({ ...g, schedules: g.schedules.map((x) => (x.id === s.id ? saved : x)) })); load(true); onChanged(); }, 'That didn’t save.');
  const removeIt = () => { if (!sure) return setSure(true); return work(async () => { await api('DELETE', `/check-in-schedules/${form.id}`); shut(); await load(true); tell('Check-in removed. What you logged stays.'); onChanged(); }, 'That didn’t work.', true); };
  const dayTap = (d) => setForm((f) => { const days = f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d].sort(); return days.length ? { ...f, days } : f; });

  // ---- what is shown
  const inert = covered || sheet ? { inert: true } : {}, about = due && aboutOf(got.history.find((o) => o.id === due.id) && { ...due, conditionId: got.schedules.find((s) => s.id === due.scheduleId)?.conditionId }, got.conditions);
  const at = due && got.schedules.find((s) => s.id === due.scheduleId), active = got?.schedules.some((s) => s.enabled), none = got && !got.schedules.length;
  const heading = due ? about.ask : mine ? `You feel ${MOODS[mine.mood].label.toLowerCase()}` : none ? 'Shall FEMME check in with you?' : active ? 'Nothing to answer now' : 'Your check-ins are off';
  const under = due ? `${about.name}${at ? `, ${everyOf(at).replace('Every', 'every')}` : ''}` : mine ? busy && !mine.id ? 'Saving…' : picked ? MOODS[mine.mood].reply : 'You answered this today. Tap another face to change it.' : none ? 'One small question, on the days and at the time you choose. Stop whenever you like.' : active ? later.length ? againAt(later[0].deferUntil, today) : nextOf(got.schedules, got.conditions, now, today) : 'Switch one on below whenever you like.';
  const amounts = (list) => <fieldset className="ops"><legend className="aloud">How much FEMME points out</legend>{list.map(([k, a, b]) => <label className="op" key={k}><input type="radio" name="amount" checked={amount === k} onChange={() => setAmount(k)} /><span><b>{a}</b><span className="s">{b}</span></span></label>)}</fieldset>;
  const title = { help: 'Get help now', care: care?.title ?? 'Please get advice about this', why: 'Why this?', no: 'What is not right?', later: 'When shall I ask again?', amount: 'What FEMME points out', quiet: 'Why so little?', allow: 'May FEMME look at your records?', words: 'What’s behind it?', add: form?.id ? form.name : 'A new check-in' }[sheet];
  const tab = (i, label) => { if (i === 0) go(''); else if (i === 1) go('calendar'); else if (i === 2) log(''); else if (i === 3) go('insights'); else go('ai'); };

  return (
    <div className={`fm fu${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back to Today" onClick={() => go('')}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Follow-ups</h1><button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>Follow-ups didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !got ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your follow-ups</p></section> : (
              <>
                <section className="ask l" aria-label="Your check-in">
                  <h2>{heading}</h2><p className="under" role="status">{under}</p>
                  {feeling ? (
                    <div className="moods" role="group" aria-label="How are you feeling?">
                      {MOODS.map((m, i) => { const mark = !due && mine?.mood === i; return (
                        <button key={m.label} className={`mood${mark ? ' on' : !due && mine ? ' off' : ''}`} style={{ '--react': picked ? m.react : 'none' }} aria-pressed={mark} onClick={() => feel(i)}><Face mood={m} />{mark && picked ? <span className="burst" aria-hidden="true">{Array.from({ length: 10 }, (_, k) => <i key={k} style={{ '--a': `${k * 36}deg`, background: m.bits[k % 2] }} />)}</span> : null}{m.label}</button>
                      ); })}
                    </div>
                  ) : null}
                  {due ? (
                    <div className="acts2">
                      {feeling ? null : <>{about.part !== null ? <button className="go" onClick={() => log(about.part, due.id)}>Log it</button> : null}<button className={about.part !== null ? 'go2' : 'go'} disabled={busy} onClick={doneIt}>I’ve done it</button></>}
                      {due.laterLeft > 0 ? <button className="small" disabled={busy} onClick={() => open('later')}>Answer later</button> : null}
                      <button className="small bare" disabled={busy} onClick={skip}>Skip this one</button>
                    </div>
                  ) : mine ? <div className="acts2"><button className="small" disabled={!mine.id} onClick={() => { setDraft(mine.note); open('words'); }}>{mine.note ? 'Change your words' : 'Add a few words'}</button></div>
                    : none ? <div className="acts2"><button className="go" onClick={add}>Set a check-in</button></div>
                      : later.length ? <div className="acts2"><button className="small" onClick={() => setEarly(later[0].id)}>Answer it now</button></div> : null}
                  {missing ? <p role="status" style={{ marginTop: 14 }}>Some of this could not load. <button className="txt" onClick={() => load(true)}>Try again</button></p> : null}
                </section>
                {on && item ? (
                  <section className="l" aria-label="FEMME noticed">
                    <div className="panel">
                      <h2>{plain(item.title)}</h2>
                      {one ? <p className="about">{one.name}{one.text ? `. ${one.text}` : ''}</p> : null}
                      {item.lines.map((l) => <p key={l}>{plain(l)}</p>)}
                      <div className="pb">{stepsOf(item).map(([name, to], i) => <button key={name} className={i ? 'pgo2' : 'pgo'} disabled={busy} onClick={() => step(to)}>{name}</button>)}</div>
                      <div className="pt"><button className="txt" onClick={() => open('why')}>Why this?</button>{stepsOf(item).some(([, to]) => to.week) ? null : <button className="txt" disabled={busy} onClick={nextWeek}>Next week</button>}<button className="txt" onClick={() => open('no')}>Not for me</button></div>
                    </div>
                    {got.items.length > 1 ? <p className="foot">{got.items.length - 1} more after this.</p> : null}
                  </section>
                ) : on && unasked ? <section className="l" aria-label="FEMME noticed"><h2>FEMME can’t look yet</h2><p className="foot">You switched this on, but FEMME does not have your permission to look at your records.</p><div className="acts2"><button className="small" onClick={() => open('allow')}>See what it asks</button></div></section>
                  : on ? <section className="l" aria-label="FEMME noticed"><h2>Nothing else for now</h2><p className="foot">FEMME will tell you when something is worth your time.</p><div className="acts2"><button className="small" disabled={busy} onClick={look}>{busy ? 'One moment…' : 'Look at my records now'}</button></div></section>
                  : none && set === 'OFF' ? (
                    <section className="l" aria-label="Pointing things out"><h2 style={{ fontSize: 23, textWrap: 'balance' }}>May FEMME point things out to you?</h2><p className="foot">It looks only at what you allowed, and speaks at most twice a week. It never says what is causing something.</p>{amounts(AMOUNTS.slice(0, 3))}<div className="acts2"><button className="go" disabled={busy || amount === 'OFF'} onClick={() => keepAmount(false)}>Yes, do this</button></div></section>
                  ) : null}
                <div className="col">
                  {got.moods.length || got.schedules.length ? <section aria-label="Your last 7 days"><h2>Your last 7 days</h2><ul className="week">{weekOf(got.moods, today).map((d) => <li key={d.day}><span className="aloud">{`${say.long(d.day)}: ${d.mood === null ? 'no mood logged' : MOODS[d.mood].label}`}</span>{d.mood === null ? <span className={d.name === 'Today' ? 'fc now' : 'fc no'} /> : <Small mood={MOODS[d.mood]} />}<span aria-hidden="true">{d.name}</span></li>)}</ul></section> : null}
                  {got.schedules.length ? (
                    <section aria-label="Your check-ins"><h2>Your check-ins</h2>
                      <ul className="lst">{got.schedules.map((s) => { const a = aboutOf(s, got.conditions); return <li className="li" key={s.id}><button className="cr" aria-label={`Change ${a.name}, ${s.enabled ? everyOf(s) : 'off'}`} onClick={() => change(s)}><Icon d={I[a.icon]} size={26} width={1.7} /><span className="grow"><b>{a.name}</b><span className="s">{s.enabled ? everyOf(s) : 'Off'}</span></span></button><button className="sw" role="switch" aria-checked={s.enabled} aria-label={a.name} disabled={busy} onClick={() => flip(s)}><i /></button></li>; })}</ul>
                      <div className="acts2"><button className="small" onClick={add}>Add a check-in</button></div>
                      <p className="foot">Reminders can come late, or not at all. For medicines, set an alarm you trust.</p>
                    </section>
                  ) : null}
                  {set !== null && !(none && set === 'OFF') ? (
                    <section aria-label="What FEMME points out"><h2>What FEMME points out</h2>
                      <ul className="lst">
                        <li className="li"><button className="cr" onClick={() => { setAmount(set === 'MIXED' || set === 'OFF' ? 'BALANCED' : set); open('amount'); }}><span className="grow"><b>{words?.[1] ?? 'Your own mix'}</b><span className="s">{set === 'OFF' ? 'Choose what FEMME may tell you about' : words?.[2] ?? 'You chose these one by one'}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>
                        {on ? <li className="li"><button className="cr" onClick={whyQuiet}><span className="grow"><b>Why so little?</b><span className="s">What FEMME looked at and left out</span></span><Icon d={RIGHT} size={20} width={2} /></button></li> : null}
                      </ul>
                    </section>
                  ) : null}
                </div>
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} onTab={tab} />
      {sheet && !(['why', 'no'].includes(sheet) && !item) && !(sheet === 'later' && !due) ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'care' ? <p style={{ marginTop: 8, fontSize: 18 }}>{care?.body}</p> : null}
            {sheet === 'help' || sheet === 'care' ? <HelpNow resources={help} /> : null}
            {sheet === 'why' ? <><p className="foot">{whyOf(item)}</p>{names[item.id]?.length ? <ul className="lst">{names[item.id].map((r) => <li className="op" key={r.id} style={{ cursor: 'default' }}><span><b>{r.name}</b>{r.text ? <span className="s">{r.text}</span> : null}</span></li>)}</ul> : null}{item.estimate ? <p className="foot">This is an estimate, not a promise.</p> : null}</> : null}
            {sheet === 'no' ? <><p className="foot">It helps FEMME say less, and better.</p><div className="ops">{REASONS.map(([k, a]) => <button className="op" key={k} disabled={busy} onClick={() => no(k)}><span className="grow"><b>{a}</b></span><Icon d={RIGHT} size={20} width={2} /></button>)}</div></> : null}
            {sheet === 'later' ? <><p className="foot">{due.laterLeft === 1 ? 'You can put this off once more.' : 'You can put this off twice.'}</p><div className="ops">{laterChoices(Date.now()).map((c) => <button className="op" key={c.name} disabled={busy} onClick={() => putOff(c.hours)}><span className="grow"><b>{c.name}</b></span><Icon d={RIGHT} size={20} width={2} /></button>)}</div></> : null}
            {sheet === 'amount' ? <><p className="foot">At most one a day and two a week, whichever you choose. More only if you ask FEMME to look.</p>{amounts(AMOUNTS)}<button className="go wide" disabled={busy} onClick={() => keepAmount(true)}>{busy ? 'Saving…' : 'Save'}</button></> : null}
            {sheet === 'quiet' ? <><p className="foot">{why?.summary ?? (err ? '' : 'Looking…')}</p>{why ? quietReasons(why).length ? <ul className="lst">{quietReasons(why).map((r) => <li className="op" key={r.code} style={{ cursor: 'default' }}><span><b>{r.sentence}</b><span className="s">{r.text}</span></span></li>)}</ul> : <p className="foot">Nothing has been left out in the last 14 days.</p> : null}{why?.whatFemmeLooksAt.length ? <p className="foot">It looks at {why.whatFemmeLooksAt.join(', ')}, and only where you gave permission.</p> : null}</> : null}
            {sheet === 'allow' ? <><p style={{ marginTop: 8 }}>To point things out, FEMME needs to look at the symptoms, periods, medicines, goals and visits you logged. Nobody else sees them because of this.</p><details className="foot"><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 4 }}>Read the full permission</summary><p style={{ whiteSpace: 'pre-line' }}>{permit?.policy.policyText}</p></details><button className="go wide" disabled={busy} onClick={allow}>{busy ? 'Saving…' : 'Yes, FEMME may look'}</button><button className="go2 wide" style={{ marginTop: 10 }} onClick={shut}>Not now</button></> : null}
            {sheet === 'words' ? (
              <form onSubmit={keepWords}>
                <label htmlFor="fu-words" style={{ display: 'block', marginTop: 8, color: 'var(--soft)' }}>Only you see this. A few words are enough.</label>
                <textarea id="fu-words" className="note" maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <button className="go wide" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                <p style={{ marginTop: 12, fontSize: 16 }}>FEMME does not watch these notes. If you are in danger, <button type="button" className="txt" onClick={() => open('help')}>get help now</button>.</p>
              </form>
            ) : null}
            {sheet === 'add' ? (
              <>
                {form.id ? null : <div className="fld"><h3 id="fu-a">What about?</h3><div className="chips" role="group" aria-labelledby="fu-a">{choices.map((c) => <button key={c.key} className="chip" aria-pressed={form.key === c.key} onClick={() => setForm((f) => ({ ...f, key: c.key }))}>{c.name}</button>)}</div></div>}
                <div className="fld"><h3 id="fu-b">How often?</h3><div className="chips" role="group" aria-labelledby="fu-b"><button className="chip" aria-pressed={!form.days.length} onClick={() => setForm((f) => ({ ...f, days: [] }))}>Every day</button><button className="chip" aria-pressed={!!form.days.length} onClick={() => form.days.length || setForm((f) => ({ ...f, days: [new Date(`${today}T12:00:00`).getDay() || 7] }))}>Some days</button></div>
                  {form.days.length ? <div className="days" role="group" aria-label="Which days?">{WEEKDAYS.map((d, i) => <button key={d} className="chip" aria-label={d} aria-pressed={form.days.includes(i + 1)} onClick={() => dayTap(i + 1)}>{d.slice(0, 3)}</button>)}</div> : null}</div>
                <div className="fld"><h3 id="fu-c">What time?</h3><div className="chips" role="group" aria-labelledby="fu-c">{TIMES.map(([a, t]) => <button key={t} className="chip" aria-pressed={form.at === t} onClick={() => setForm((f) => ({ ...f, at: t }))}>{a}</button>)}<input className="tm" type="time" aria-label="Another time" value={form.at} onChange={(e) => e.target.value && setForm((f) => ({ ...f, at: e.target.value }))} /></div></div>
                <button className="go wide" disabled={busy} onClick={keep}>{busy ? 'Saving…' : form.id ? form.enabled ? 'Save' : 'Save and switch on' : 'Set this check-in'}</button>
                {form.id ? <div style={{ textAlign: 'center', marginTop: 8 }}>{sure ? <p role="status">This also clears its history. What you logged stays.</p> : null}<button className="txt" disabled={busy} onClick={removeIt}>{sure ? 'Yes, remove it' : 'Remove this check-in'}</button></div> : null}
              </>
            ) : null}
            {err ? <p className="err" role="alert">{err}</p> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.words}</span>{toast.undo ? <button disabled={busy} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
