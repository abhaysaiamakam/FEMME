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
import '../app/migraine.css';
import { api } from '../lib/api';
import { NAME } from '../lib/areas.js';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { REPLY, dosesBy, periodsOf } from '../lib/endo.js';
import { ICON as I } from '../lib/icons.js';
import { dayOf } from '../lib/log.js';
import { AREAS, GUESS, MOST, PAPER, ROWS, SKY, SOON, URGENT, WITH, answersOf, aroundOf, attackMore, attacksOf, clockOf, guessesOf, headOf, leadOf, lineOf, longWords, monthsOf, pad, placeWords, plainLine, sinceOf, tabletsOf, unmarkedOf, whenWords, withOf, wrongTimes } from '../lib/migraine.js';
import { SPANS, dayWord, paperOf, rangeOf } from '../lib/pcos.js';
import BodyView from './BodyView.jsx';
import { HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', RIGHT = 'M9 5l7 7-7 7', TICK = 'M6 12.5l4 4 8-9', MOON = 'M19 14.500A8 8 0 0 1 9.500 5a8 8 0 1 0 9.500 9.500z', SPACE = '/health/profile/me/modules/migraine', HOME = '/health/modules/migraine', SYM = '/health/symptoms', MED = '/health/medications';
const up = (t) => t.replace(/^./, (x) => x.toUpperCase()), low = (t) => t[0].toLowerCase() + t.slice(1), onDay = (d, today) => dayWord(d, today).replace(/^(?=\d)/, 'on ');
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x)), flip = (l, k) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]);
const Pick = ({ name, items, off }) => <div className="chips" role="group" aria-label={name}>{items.map(([k, label, on, tap]) => <button type="button" key={k} className="chip" aria-pressed={on} disabled={off} onClick={tap}>{label}</button>)}</div>;

/** Her migraines: one tap when one starts, a dim screen while it lasts, one tap when it stops, and her months side by side afterwards. It lies over whatever opened it. */
export default function Migraine({ today, stage, night: dark, covered, stamp, at = 0, onBody, onPeriods, onMeds, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [off, setOff] = useState(false), [failed, setFailed] = useState(''), [meds, setMeds] = useState(null), [now, setNow] = useState(() => Date.now()), [calm, setCalm] = useState(false);
  const [rows, setRows] = useState(ROWS), [older, setOlder] = useState(false), [more, setMore] = useState(false), [sheet, setSheet] = useState(''), [one, setOne] = useState(null), [form, setForm] = useState({}), [near, setNear] = useState(null), [span, setSpan] = useState('6');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]), [warn, setWarn] = useState(null);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), body = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), asked = useRef(0), working = useRef(false), mine = useRef(false), keys = useRef(new Map()), inner = useRef(false), rest = useRef(null);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
  const night = dark || calm;

  // ---- her records
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const episodes = [];
      for (let next = '', n = 0; n < 5; n += 1) {
        let page;
        try { page = await api('GET', `${HOME}/episodes?limit=100${next ? `&after=${next}` : ''}`); } catch (error) { if (error.status !== 404 || n) throw error; if (live.current && me === turnNo.current) { setOff(true); setData(null); } return; }
        episodes.push(...page.data); next = page.nextAfter;
        if (!next) break;
      }
      const [entries, history, conditions] = await Promise.all([api('GET', SYM), api('GET', '/health/cycles/history'), api('GET', '/health/conditions')]);
      if (!live.current || me !== turnNo.current) return;
      setOff(false); setNow(Date.now()); setData({ episodes, entries, history: history.cycles, conditions: conditions.filter((c) => c.termCode === 'MIGRAINE') });
      named();
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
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
  const attacks = useMemo(() => attacksOf(data?.episodes ?? [], now), [data?.episodes, now]), periods = useMemo(() => periodsOf(data?.history ?? []), [data?.history]), doses = useMemo(() => dosesBy(meds ?? []), [meds]);
  const since = sinceOf(today, rows), shown = useMemo(() => attacks.filter((a) => a.day >= since && a.day <= today), [attacks, since, today]), spots = useMemo(() => headOf(shown), [shown]), months = useMemo(() => monthsOf(attacks, periods, today, rows), [attacks, periods, today, rows]);
  const going = attacks.find((a) => a.going) ?? null, a1 = attacks.find((a) => a.id === one?.id) ?? null, unmarked = useMemo(() => unmarkedOf(data?.entries ?? [], data?.episodes ?? [], since, today), [data, since, today]);
  const answers = useMemo(() => answersOf(attacks, doses), [attacks, doses]), said = answers.filter((x) => x.response), ask = meds ? answers.find((x) => !x.response) : null;
  /** Started, never ended, and too long ago to still show a running clock. */
  const openEnd = attacks.find((a) => a.start && !a.over && !a.going && a.day >= shift(today, -14)) ?? null;
  useEffect(() => { if (!going) { setCalm(false); return undefined; } const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t); }, [going?.id]);
  useEffect(() => { if (calm) rest.current?.focus({ preventScroll: true }); }, [calm]);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ migraine: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if ((sheet || calm) && !then.current) { window.history.pushState({ migraine: true }, ''); if (sheet === 'paper') { setErr(''); setSheet('doc'); } else if (sheet) shut(); else setCalm(false); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], a = all[0], z = all.at(-1);
      if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); } else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);

  // ---- small things
  const goBack = useRef(false);
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const open = (k, what = null) => { if (!sheet) { last.current = document.activeElement; inner.current = false; } setErr(''); setToast(null); setOne(what); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  /** A small question opened from one migraine goes back to it. */
  const shut = (saved) => { if (working.current && saved !== true) return; setErr(''); if (inner.current) { inner.current = false; setSheet('one'); return; } setSheet(''); goBack.current = true; };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  const lead = (work) => { inner.current = false; shut(); setTimeout(work, 0); };
  /** One thing at a time, so that two quick taps never save twice. In a sheet, what went wrong is said there. */
  const run = async (what, work, inSheet) => {
    if (working.current) return;
    working.current = true; setBusy(what); setErr('');
    try { await work(); } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) { working.current = false; inner.current = false; if (sheet) shut(); load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else if (inSheet) setErr(words(error, what === 'read' ? 'That didn’t open.' : 'That didn’t save.')); else tell(words(error, 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never adds it twice. */
  const once = async (path, body1, late) => {
    const name = path + JSON.stringify(body1), kept = keys.current.get(name) ?? { key: crypto.randomUUID(), more: late?.() ?? {} };
    keys.current.set(name, kept);
    try { const got = await api('POST', path, { ...body1, ...kept.more }, kept.key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };
  const put = (e) => { setNow(Date.now()); setData((d) => ({ ...d, episodes: [e, ...d.episodes.filter((x) => x.id !== e.id)] })); return e; };
  const drop = (id) => setData((d) => ({ ...d, episodes: d.episodes.filter((x) => x.id !== id) }));
  const read = async (id) => put(await api('GET', `${HOME}/episodes/${id}`));
  /** Changes the headache itself. What the safety rules say about it is always shown. */
  const patch = async (a, body1) => { const is = await api('GET', `${HOME}/episodes/${a.id}`), got = await api('PATCH', `${SYM}/${is.headache.id}`, { ...body1, expectedRevision: is.headache.revision }); await read(a.id); return guidance(got); };
  const detail = async (a, details) => { const is = await api('GET', `${HOME}/episodes/${a.id}`); return put(await api('PATCH', `${HOME}/episodes/${a.id}`, { details, expectedRevision: is.revision })); };
  const urgent = (found) => { setWarn(found); helpResources().then((r) => live.current && setHelp(r), lost); inner.current = false; setSheet('warn'); };
  const undone = (work) => () => run('undo', async () => { await work(); changed(); tell('Undone'); });

  // ---- what she can do
  const start = () => run('open', async () => { await api('PUT', SPACE, { enabled: true }); await load(); onChanged(); });
  const began = () => run('begin', async () => {
    const rec = await once(`${HOME}/episodes`, { name: 'Migraine' }, () => ({ startedAt: new Date().toISOString() })), e = await read(rec.migraineEpisode.id);
    if (!live.current) return;
    setSheet(''); setCalm(true); changed(); tell('Started. FEMME is keeping the time.', undone(async () => { await api('DELETE', `${SYM}/${e.headache.id}`); drop(e.id); setCalm(false); }));
    const found = await guidance(rec); if (found && live.current) urgent(found);
  });
  const stopAt = (a, end) => run('end', async () => {
    const wrong = wrongTimes(a.start, end, Date.now()); if (wrong) return setErr(wrong);
    const found = await patch(a, { endedAt: new Date(end).toISOString() }); if (!live.current) return;
    changed(); setCalm(false); if (found) return urgent(found);
    setForm({ triggers: a.e.triggers, weather: a.e.weather, after: true }); setSheet('why');
  }, true);
  const saveWhy = () => run('why', async () => {
    const a = a1, was = { triggers: a.e.triggers, weather: a.e.weather }, to = { triggers: form.triggers, weather: form.weather };
    if (!same(was.triggers, to.triggers) || !same(was.weather, to.weather)) { await detail(a, to); if (!live.current) return; changed(); tell('Saved', undone(() => detail(a, was))); }
    shut(true);
  }, true);
  const saveFeel = () => run('feel', async () => {
    const a = a1, was = Object.fromEntries([...WITH.map(([k]) => [k, a.e[k]]), ['headAreas', a.e.headAreas]]), to = { headAreas: form.areas, ...Object.fromEntries(WITH.filter(([k]) => form[k] !== (a.e[k] === true)).map(([k]) => [k, form[k] ? true : null])) };
    const moved = !same(was.headAreas, to.headAreas) || Object.keys(to).length > 1, harder = form.score !== a.score; let found = null;
    if (moved) await detail(a, to); if (harder) found = await patch(a, { painScore: form.score });
    if (!live.current) return;
    if (moved || harder) { changed(); tell('Saved', undone(async () => { if (moved) await detail(a, was); if (harder) await patch(a, { painScore: a.score }); })); }
    if (found) urgent(found); else shut(true);
  }, true);
  const saveTimes = () => run('times', async () => {
    const a = a1, from = Date.parse(`${form.day}T${form.time}`), to = form.endDay || form.endTime ? Date.parse(`${form.endDay}T${form.endTime}`) : null, wrong = wrongTimes(from, to, Date.now()); if (wrong) return setErr(wrong);
    const h = a.h, was = { ...(h.startedAt ? { startedAt: h.startedAt } : { startedOn: { value: h.startedOn.value.slice(0, 10), precision: 'DAY' } }), endedAt: h.endedAt }, found = await patch(a, { startedAt: new Date(from).toISOString(), endedAt: to === null ? null : new Date(to).toISOString() });
    if (!live.current) return;
    changed(); if (found) return urgent(found); shut(true); tell('Saved', undone(() => patch(a, was)));
  }, true);
  const saveTook = () => run('took', async () => {
    const a = a1, id = form.pick; let dose = id.startsWith('d:') ? { id: id.slice(2) } : null, made = null;
    if (!dose) {
      const when = Date.parse(`${form.day}T${form.time}`); if (!Number.isFinite(when)) return setErr('Choose the day and time you took it.'); if (when > Date.now()) return setErr('It can’t be in the future.');
      made = dose = await once(`${MED}/${id}/doses`, { status: 'TAKEN', takenAt: new Date(when).toISOString() });
    }
    let link;
    try { link = await once(`${HOME}/episodes/${a.id}/medicines`, { doseLogId: dose.id }); } catch (error) { if (made && error.status) await quiet(api('DELETE', `${MED}/${id}/doses/${made.id}`)); throw error; }
    await read(a.id); named(); if (!live.current) return;
    changed(); shut(true); tell('Added to this migraine', undone(async () => { await api('DELETE', `${HOME}/medicines/${link.id}`); if (made) await api('DELETE', `${MED}/${id}/doses/${made.id}`); await read(a.id); named(); }));
  }, true);
  const saveReply = () => run('reply', async () => {
    const x = one.answer, response = REPLY[form.choice][0], got = await api('PATCH', `${HOME}/medicines/${x.id}`, { response, expectedRevision: x.revision });
    await read(x.attack.id); if (!live.current) return;
    changed(); shut(true); tell('Saved', undone(async () => { await api('PATCH', `${HOME}/medicines/${x.id}`, { response: x.response, expectedRevision: got.revision }); await read(x.attack.id); }));
  }, true);
  const unlink = () => run('unlink', async () => { const x = one.answer; await api('DELETE', `${HOME}/medicines/${x.id}`); await read(x.attack.id); if (!live.current) return; changed(); shut(true); tell('Taken off this migraine. The dose is still in Medicines.', undone(async () => { await api('POST', `${HOME}/episodes/${x.attack.id}/medicines`, { doseLogId: x.dose, response: x.response }, crypto.randomUUID()); await read(x.attack.id); })); }, true);
  /** Marks a headache from the log as a migraine, or takes the mark off again. The headache stays either way. */
  const mark = (entry) => run(`mark${entry.id}`, async () => { const had = data.episodes.find((e) => e.symptomEntryId === entry.id); if (had) { await api('DELETE', `${HOME}/episodes/${had.id}`); drop(had.id); } else put(await once(`${HOME}/headaches/${entry.id}/episode`, {})); changed(); }, true);
  const unmark = () => run('unmark', async () => {
    const { e } = a1; await api('DELETE', `${HOME}/episodes/${e.id}`); if (!live.current) return;
    inner.current = false; shut(true); drop(e.id); load(true); changed();
    tell('Kept as a headache, not a migraine', undone(async () => {
      const got = await api('POST', `${HOME}/headaches/${e.symptomEntryId}/episode`, { details: Object.fromEntries(['nausea', 'lightSensitivity', 'soundSensitivity', 'headAreas', 'triggers', 'triggerNote', 'weather', 'weatherNote'].map((k) => [k, e[k]])) }, crypto.randomUUID());
      for (const m of e.medicines) await api('POST', `${HOME}/episodes/${got.id}/medicines`, { doseLogId: m.doseLogId, response: m.response }, crypto.randomUUID());
      await read(got.id);
    }));
  }, true);
  const wipe = () => run('wipe', async () => { const { e } = a1; await api('DELETE', `${SYM}/${e.headache.id}`); if (!live.current) return; inner.current = false; shut(true); setData((d) => ({ ...d, episodes: d.episodes.filter((x) => x.id !== e.id), entries: d.entries.filter((x) => x.id !== e.headache.id) })); changed(); tell('Deleted'); }, true);

  // ---- opening one
  const step = (k, a, more1 = {}, from = sheet === 'one') => { if (!sheet) { last.current = document.activeElement; setToast(null); } inner.current = from; setErr(''); setOne({ id: a.id, ...more1 }); setSheet(k); };
  const askFeel = (a, from) => { setForm({ score: a.score, areas: a.areas, ...Object.fromEntries(WITH.map(([k]) => [k, a.e[k] === true])) }); step('feel', a, {}, from); };
  const askWhy = (a) => { setForm({ triggers: a.e.triggers, weather: a.e.weather }); step('why', a); };
  const askTimes = (a) => { const s = a.start ? pad(a.start) : { day: a.day, time: '' }, e = a.end ? pad(a.end) : { day: a.start ? '' : a.day, time: '' }; setForm({ day: s.day, time: s.time, endDay: e.day, endTime: e.time }); step('times', a); };
  const askEnd = (a) => { const n = pad(Date.now()); setForm({ day: n.day, time: n.time, late: !a.going }); step('end', a, {}, false); };
  const tookList = (a) => { const linked = new Set(attacks.flatMap((x) => x.e.medicines.map((m) => m.doseLogId))); return [...[...doses.values()].filter((d) => d.taken && d.day === a.day && !linked.has(d.id)).slice(0, 4).map((d) => [`d:${d.id}`, d.name, 'Already marked as taken']), ...tabletsOf(meds ?? []).map((m) => [m.id, m.name, m.strength])]; };
  const askTook = (a, from) => { const n = a.going || a.day === today ? pad(Date.now()) : a.start ? pad(a.start) : { day: a.day, time: '' }; setForm({ pick: '', day: n.day, time: n.time }); step('took', a, {}, from); };
  const askReply = (x) => { setForm({ choice: REPLY.findIndex(([k]) => k === x.response) }); step('reply', x.attack, { answer: x }); };
  /** One migraine, with her own records from around it read when it opens. */
  const show = async (a) => {
    step('one', a, {}, false); setNear(null); setForm({});
    try { const [night1, day1] = await Promise.all([`section=sleep&from=${shift(a.day, -1)}&to=${shift(a.day, -1)}`, `section=check-ins&from=${a.day}&to=${a.day}`].map((q) => quiet(api('GET', `${HOME}?${q}&limit=20`)))), rest1 = await Promise.all(['hydration', 'food'].map((s) => quiet(api('GET', `${HOME}?section=${s}&from=${a.day}&to=${a.day}&limit=50`)))); if (live.current) setNear({ id: a.id, list: aroundOf([night1, day1, ...rest1].flatMap((p) => p?.data ?? []), a.day, periods) }); } catch (error) { lost(error); }
  };
  const ids = (data?.conditions ?? []).map((c) => c.id), linked = (meds ?? []).filter((m) => ids.includes(m.conditionId));
  const report = (to) => run('read', async () => { const got = await api('GET', `${HOME}/report${rangeOf(to, today)}`); if (live.current) setOne({ raw: got, span: to }); }, true);
  const doctor = () => { open('doc'); setSpan('6'); report('6'); };
  const spans = (to) => { if (working.current) return; setSpan(to); report(to); };
  const paper = useMemo(() => { if (!one?.raw) return []; const by = new Map(attacks.map((a) => [a.h.id, a])); return paperOf(one.raw, data.conditions, linked, { ...PAPER, more: (i) => (i.type.startsWith('SYMPTOM') && i.title === 'Headache' || i.migraineEpisode ? attackMore(i, by, doses) : '') }); }, [one, doses, attacks, data?.conditions]);
  /** The browser's own print window, where she can also save it. */
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, add = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = 'My migraine summary'; add(d.head, 'style', 'body{font:12pt/1.4 system-ui,sans-serif;color:#000;margin:0}h1{font-size:20pt;margin:0 0 4pt}h2{font-size:14pt;margin:16pt 0 4pt;break-after:avoid}p{margin:0 0 3pt;break-inside:avoid}b{display:inline-block;min-width:105pt;font-weight:600}');
    add(d.body, 'h1', 'My migraine summary'); add(d.body, 'p', about);
    for (const p of paper) { add(d.body, 'h2', `${p.name}: ${p.count.toLowerCase()}`); for (const [day, text] of p.lines) { const l = add(d.body, 'p'); add(l, 'b', day); l.append(` ${text}`); } if (p.cut > 0) add(d.body, 'p', `${p.cut} more are not shown here.`); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };

  // ---- the page
  const wait = !!busy, plus = <Icon d={I.plus} size={22} width={2.2} />, chev = <Icon d={RIGHT} width={2} />, about = `Written on ${say.date(today)} ${today.slice(0, 4)}. ${span === 'all' ? 'Everything recorded' : `The last ${span} months`} in FEMME. These are her own entries. They were not checked by a doctor.`;
  const soFar = going && now - going.start >= 6e4 ? longWords(now - going.start) : 'Just started';
  const row = (key, name, what, tap, end = chev) => <li key={key}><button disabled={wait} onClick={tap}><span><b>{name}</b>{what ? <span className="s">{what}</span> : null}</span>{end}</button></li>;
  const beginning = <button className="add1" disabled={wait} onClick={began}>{busy === 'begin' ? 'Starting…' : 'One is starting now'}</button>;
  const top = () => {
    const [title, sub] = leadOf(attacks, since, today);
    if (going) return <div className="pcs mig"><h2>Migraine since {clockOf(going.start)}{going.day === today ? '' : `, ${dayWord(going.day, today)}`}</h2><p className="mgt">{soFar}</p><div className="mgb"><button className="add1" disabled={wait} onClick={() => askEnd(going)}>It’s over</button><button className="ln" onClick={() => setCalm(true)}><Icon d={MOON} size={20} width={1.8} />Dim screen</button></div></div>;
    return <div className="pcs"><h2 aria-live="polite">{title}</h2><p className="foot">{sub}</p><div className="mgb">{beginning}<button className="ln" onClick={onBody}>It already happened</button></div>
      {openEnd ? <button className="own" onClick={() => askEnd(openEnd)}><span className="lk"><Icon d="M12 7v5l3.500 2M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17z" size={22} /></span><span><b>When did it stop?</b><span className="s">The one from {whenWords(openEnd, today).replace(/^\w/, (x) => x.toLowerCase())}</span></span>{chev}</button> : null}</div>;
  };
  const grid = () => (
    <div className="pcs"><h2>Month by month</h2><p className="foot">Each line is one month. A taller bar is a stronger migraine.</p>
      <ul className="pcl enc">{months.map((m) => { const pct = (n) => `${(100 * n) / 31}%`; return (
        <li key={m.first}><button className="pcr" aria-label={`${say.month(m.first)}. ${m.days.length ? `Migraine on ${m.days.map((d) => `the ${d.n}`).join(', ')}` : 'None logged'}${m.runs.length ? `. Period on ${m.runs.map(([a, b]) => (a === b ? a : `${a} to ${b}`)).join(', ')}` : ''}`} onClick={() => open('month', m)}>
          <span className="pch"><b>{say.month(m.first)}{m.first.slice(0, 4) === today.slice(0, 4) ? '' : ` ${m.first.slice(0, 4)}`}</b><span>{m.days.length ? many(m.days.length, 'day') : 'none logged'}</span></span>
          <span className="ent"><span className={`enw${m.until < m.length ? ' cut' : ''}`} style={{ width: pct(m.until) }} />{m.days.map((d) => <u key={d.n} className={`pduring${d.tall === null ? ' na' : ''}`} style={{ left: pct(d.n - 0.5), height: `${d.tall === null ? 34 : Math.max(8, d.tall * 10)}%` }} />)}{m.runs.map(([a, b]) => <span key={a} className="pz" style={{ left: pct(a - 1), width: pct(b - a + 1) }} />)}</span>
        </button></li>); })}</ul>
      <div className="pcx" aria-hidden="true">{[1, 10, 20, 31].map((n, i) => <span key={n} style={{ left: i ? `${(100 * n) / 31}%` : 0 }}>{i ? n : 'Day 1'}</span>)}</div>
      <p className="pck"><span><i className="e1" />Migraine</span><span><i className="e3" />Period</span></p>
      <button className="txt" onClick={() => setRows(rows === ROWS ? MOST : ROWS)}>{rows === ROWS ? 'Show 12 months' : 'Show fewer months'}</button>
    </div>
  );
  const place = (k) => tell(spots.count[k] ? `${NAME[k]}: on ${many(spots.count[k], 'migraine')}` : `${NAME[k]}: none logged here`);
  const picture = <BodyView ref={body} part="head" own="head" glow={off ? {} : spots.glow} night={night} label={`A woman’s head. ${spots.rows.length ? spots.rows.map((r) => `${r.name}, ${r.n}`).join('. ') : 'No place logged'}`} onPart={() => {}} onArea={off ? () => {} : place} onList={() => box.current?.focus()} />;
  const where = () => { const most = spots.rows[0]?.n ?? 1; return (
    <div className="pcs"><h2>Where it hurts</h2><p className="foot">{spots.rows.length ? `From your migraines since ${say.month(since)}. Slide to turn.` : 'Add the place to a migraine, and it lights up here.'}</p>
      <div className="wh">{picture}{spots.rows.length ? <div className="pcb still">{spots.rows.slice(0, 5).map((r) => <div key={r.id}><b>{r.name}</b><span>{many(r.n, 'time')}</span><i><u style={{ width: `${(100 * r.n) / most}%` }} /></i></div>)}</div> : null}</div></div>); };
  const side = () => {
    const came = withOf(shown), guesses = guessesOf(shown), list = attacks.slice(0, older ? 40 : 4);
    return (
      <>
        {list.length ? <div className="pcs"><h2>Each one</h2><ul className="cdl">{list.map((a) => row(a.id, whenWords(a, today), lineOf(a), () => show(a)))}</ul>{attacks.length > 4 ? <button className="txt" onClick={() => setOlder(!older)}>{older ? 'Show fewer' : 'Show older ones'}</button> : null}</div> : null}
        {unmarked.length ? <div className="pcs"><h2>{many(unmarked.length, 'headache')} not marked</h2><p className="foot">You logged {unmarked.length === 1 ? 'it' : 'them'} since {say.month(since)}. Only you can say which were migraines.</p><button className="txt" onClick={() => open('mark', { list: unmarked.slice(0, 30) })}>Go through {unmarked.length === 1 ? 'it' : 'them'}</button></div> : null}
        {came.length ? <div className="pcs"><h2>What came with it</h2><ul className="pcf">{came.map((w) => <li key={w.k}><span>{w.name}</span><b>{w.n} of {shown.length}</b></li>)}</ul></div> : null}
        {guesses.length ? <div className="pcs"><h2>What you think played a part</h2><p className="foot">Your guesses, not causes.</p><ul className="pcf">{guesses.slice(0, 5).map((g) => <li key={g.k}><span>{g.name}</span><b>{many(g.n, 'time')}</b></li>)}</ul></div> : null}
        {attacks.length ? <div className="pcs"><h2>What you said after a medicine</h2><p className="foot">{said.length ? 'This is how it felt to you. It does not show that a medicine works.' : ask ? 'Say if it helped, so you remember when you see your doctor.' : 'Open a migraine and add what you took. Later you can say if it helped.'}</p>
          {said.length ? <ul className="cdl">{said.slice(0, more ? 30 : 3).map((x) => row(x.id, x.said, `${x.name}, ${dayWord(x.day, today)}`, () => askReply(x)))}</ul> : null}{said.length > 3 ? <button className="txt" onClick={() => setMore(!more)}>{more ? 'Show fewer' : 'Show older answers'}</button> : null}
          {ask ? <div className="pca"><button className="ln" onClick={() => askReply(ask)}>{`Did ${ask.name} help ${onDay(ask.day, today)}?`}</button></div> : null}</div> : null}
        <div className="pcs"><h2>Your period and your headaches</h2><p className="foot">Insights looks at whether they come close together, and says how sure it is.</p><button className="txt" onClick={() => go('insights')}>Open Insights</button>{periods.length || stage === 'PREGNANT' ? null : <button className="txt" style={{ marginLeft: 20 }} onClick={onPeriods}>Add my periods</button>}</div>
        <div className="pcs"><div className="pcd"><h2>Seeing your doctor?</h2><p>Put the days, how long they lasted and what you took in one summary you can show{Capacitor.isNativePlatform() ? '' : ' or print'}.</p><button onClick={doctor}>Make my summary</button></div></div>
        <p className="foot">FEMME counts what you log. It does not say what causes a migraine, or tell you to start or stop a medicine. For a sudden or very different headache, <button className="txt" onClick={() => open('help')}>see when to get help</button>. This page has not been checked by a doctor yet.</p>
      </>
    );
  };

  // ---- the sheets
  const wrongSaid = err ? <p className="err" role="alert">{err}</p> : null, reading = <p className="cdo" role="status">Opening…</p>, set = (o) => { setErr(''); setForm((f) => ({ ...f, ...(typeof o === 'function' ? o(f) : o) })); };
  const save = (what, tap, can = true, skip) => <>{wrongSaid}<div className="two"><button className="go" disabled={wait || !can} onClick={tap}>{busy === what ? 'Saving…' : 'Save'}</button>{skip ? <button className="ln" disabled={wait} onClick={() => shut()}>{skip}</button> : null}</div></>;
  const moment = (label, day, time, d, t) => <div className="cdd mgd"><label className="cdf">{label}<input className="inp" type="date" max={today} value={day} onChange={(ev) => set({ [d]: ev.target.value })} /></label><label className="cdf">Time<input className="inp" type="time" value={time} onChange={(ev) => set({ [t]: ev.target.value })} /></label></div>;
  const signs = <><p className="lab" style={{ fontWeight: 600 }}>Call for help now if</p><ul className="mgl">{URGENT.map((t) => <li key={t}>{t}</li>)}</ul></>;
  const inside = () => {
    if (sheet === 'help') return <><HelpNow resources={help} />{signs}<p className="lab" style={{ fontWeight: 600 }}>See a doctor soon if</p><ul className="mgl">{SOON.map((t) => <li key={t}>{t}</li>)}</ul><p className="cdo s">From the NHS migraine page. Not yet checked by a doctor for FEMME.</p></>;
    if (sheet === 'warn') return <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={help} /></>;
    if (sheet === 'month') return one.days.length ? <ul className="cdl">{[...one.days].reverse().flatMap((d) => d.list).map((a) => attacks.find((x) => x.id === a.id)).filter(Boolean).map((a) => row(a.id, whenWords(a, today), lineOf(a), () => show(a)))}</ul> : <p className="cdo">No migraines logged in this month.</p>;
    if (sheet === 'mark') return <><p className="cdo">Tap the ones that were migraines.</p><ul className="cdl">{one.list.map((e) => <li key={e.id}><button aria-pressed={data.episodes.some((x) => x.symptomEntryId === e.id)} disabled={wait} onClick={() => mark(e)}><span><b>{up(dayWord(dayOf(e), today))}</b><span className="s">{plainLine(e)}</span></span><span className="tick"><Icon d={TICK} size={20} width={2.4} /></span></button></li>)}</ul>{wrongSaid}<div className="two"><button className="go" onClick={() => shut()}>Done</button></div></>;
    if (sheet === 'doc') return <><div className="chips" role="group" aria-label="How far back?">{SPANS.map(([k, n]) => <button key={k} className="chip" aria-pressed={span === k} onClick={() => spans(k)}>{n}</button>)}</div>{err ? <>{wrongSaid}<div className="two"><button className="go" onClick={() => report(span)}>Try again</button></div></> : one?.span !== span ? reading : <><ul className="pcf">{paper.map((p) => <li key={p.key}><span>{p.name}</span><b>{p.count}</b></li>)}</ul><p className="cdo s">Notes you wrote with a record can be in it too. Nothing is sent. You choose who sees it.</p><div className="two"><button className="go" onClick={() => { setErr(''); setSheet('paper'); }}>Open my summary</button></div></>}</>;
    if (sheet === 'paper') return <><p className="cdo s">{about}</p>{paper.filter((p) => p.n).map((p) => <div className="pcq" key={p.key}><h3>{p.name}: {p.count}</h3><ul>{p.lines.map(([d, t], i) => <li key={i}><span className="s">{d}</span>{t}</li>)}</ul>{p.cut > 0 ? <p className="s">{p.cut} more are not shown here.</p> : null}</div>)}{paper.some((p) => !p.n) ? <p className="cdo s">Nothing recorded{span === 'all' ? '' : ' in this time'}: {paper.filter((p) => !p.n).map((p) => p.name.toLowerCase()).join('; ')}.</p> : null}{Capacitor.isNativePlatform() ? null : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</>;
    if (!a1) return null;
    if (sheet === 'end') return <><p className="cdo">It started {whenWords(a1, today).replace(/^\w/, (x) => x.toLowerCase())}.</p>{form.late ? <>{moment('It stopped on', form.day, form.time, 'day', 'time')}{wrongSaid}<div className="two"><button className="go" disabled={wait} onClick={() => stopAt(a1, Date.parse(`${form.day}T${form.time}`))}>{busy === 'end' ? 'Saving…' : 'Save'}</button></div></> : <>{wrongSaid}<div className="two"><button className="go" disabled={wait} onClick={() => stopAt(a1, Date.now())}>{busy === 'end' ? 'Saving…' : 'Just now'}</button><button className="ln" disabled={wait} onClick={() => set({ late: true })}>Earlier</button></div></>}</>;
    if (sheet === 'why') return <><p className="cdo">{form.after ? 'Time saved. ' : ''}Choose any you think of. These are your guesses, not causes.</p><Pick name="What may have played a part" off={wait} items={GUESS.map(([k, n]) => [k, n, form.triggers.includes(k), () => set((f) => ({ triggers: flip(f.triggers, k) }))])} /><p className="lab">What was the weather like?</p><Pick name="Weather" off={wait} items={SKY.map(([k, n]) => [k, n, form.weather.includes(k), () => set((f) => ({ weather: flip(f.weather, k) }))])} />{save('why', saveWhy, true, form.after ? 'Skip this' : '')}</>;
    if (sheet === 'feel') return <><p className="lab" style={{ marginTop: 10 }}>How strong, out of 10?</p><div className="ten" role="group" aria-label="How strong, out of 10">{Array.from({ length: 10 }, (_, i) => <button key={i} aria-pressed={form.score === i + 1} disabled={wait} onClick={() => set({ score: form.score === i + 1 && a1.score === null ? null : i + 1 })}>{i + 1}</button>)}</div><p className="lab">Anything with it?</p><Pick name="Anything with it" off={wait} items={WITH.map(([k, n]) => [k, n, form[k], () => set((f) => ({ [k]: !f[k] }))])} /><p className="lab">Where is it?</p><Pick name="Where is it" off={wait} items={AREAS.map(([k, n]) => [k, n, form.areas.includes(k), () => set((f) => ({ areas: flip(f.areas, k) }))])} />{save('feel', saveFeel)}</>;
    if (sheet === 'times') return <>{moment('It started on', form.day, form.time, 'day', 'time')}{moment('It stopped on', form.endDay, form.endTime, 'endDay', 'endTime')}<p className="cdo s">Leave the end empty if it is not over, or you don’t remember.</p>{save('times', saveTimes)}</>;
    if (sheet === 'took') { const list = tookList(a1); return !meds ? reading : !list.length ? <><p className="cdo">You have no medicines in FEMME yet. Add the one you take, then come back here.</p><div className="two"><button className="go" onClick={() => lead(onMeds)}>Add a medicine</button></div></> : <><ul className="cdl">{list.map(([k, n, s]) => <li key={k}><button aria-pressed={form.pick === k} disabled={wait} onClick={() => set({ pick: k })}><span><b>{n}</b>{s ? <span className="s">{s}</span> : null}</span><span className="tick"><Icon d={TICK} size={20} width={2.4} /></span></button></li>)}</ul>{form.pick && !form.pick.startsWith('d:') ? moment('You took it on', form.day, form.time, 'day', 'time') : null}{save('took', saveTook, !!form.pick)}<div className="cde"><button className="txt" disabled={wait} onClick={() => lead(onMeds)}>It isn’t in this list</button></div></>; }
    if (sheet === 'reply') return <><p className="cdo">{one.answer.name}, taken {onDay(one.answer.day, today)}.</p><div className="big4" role="group" aria-label="Did it help">{REPLY.map(([k, n], i) => <button key={k} aria-pressed={form.choice === i} disabled={wait} onClick={() => set({ choice: i })}>{n}</button>)}</div>{save('reply', saveReply, form.choice >= 0)}<div className="cde"><button className="txt" disabled={wait} onClick={unlink}>Take it off this migraine</button></div></>;
    const a = a1, came = WITH.filter(([k]) => a.e[k]).map(([, , n]) => low(n)), feel = [a.strength, placeWords(a), came.length ? up(came.join(', ')) : ''].filter(Boolean).join('. '), why = [...a.e.triggers.map((c) => GUESS.find(([k]) => k === c)?.[1]), ...a.e.weather.map((c) => SKY.find(([k]) => k === c)?.[1])].filter(Boolean).join(', '), took = answers.filter((x) => x.attack.id === a.id);
    return <><ul className="cdl">
      {row('t', a.ms ? longWords(a.ms) : a.going ? 'Not over yet' : 'How long it lasted', a.start ? `${clockOf(a.start)}${a.end ? ` to ${clockOf(a.end)}${pad(a.end).day === a.day ? '' : `, ${dayWord(pad(a.end).day, today)}`}` : '. No end added'}` : 'Add when it started and stopped', () => askTimes(a))}
      {row('f', 'How it felt', feel || 'Add how strong, where and what came with it', () => askFeel(a))}
      {row('w', 'What you think played a part', why || 'Add your guess', () => askWhy(a))}
      {took.map((x) => row(x.id, x.name, x.response ? x.said : 'Say if it helped', () => askReply(x)))}
      {row('m', 'I took something', took.length ? 'Add another' : 'Add a medicine', () => askTook(a), plus)}
    </ul>
    {near?.id !== a.id ? null : near.list.length ? <><p className="lab" style={{ fontWeight: 600 }}>Around it, from your records</p><ul className="pcf">{near.list.map(([n, v]) => <li key={n}><span>{n}</span><b>{v}</b></li>)}</ul><p className="cdo s">Shown side by side. It does not say why it came.</p></> : null}
    {a.h.description ? <p className="cdo s">You wrote: {a.h.description}</p> : null}{wrongSaid}
    {form.sure ? <><p className="cdo">Delete this migraine and its headache? This can’t be undone.</p><div className="two"><button className="go" disabled={wait} onClick={wipe}>{busy === 'wipe' ? 'Deleting…' : 'Delete it'}</button><button className="ln" disabled={wait} onClick={() => set({ sure: false })}>Keep it</button></div></> : <div className="cde mge1"><button className="txt" disabled={wait} onClick={unmark}>It wasn’t a migraine</button><button className="txt" disabled={wait} onClick={() => set({ sure: true })}>Delete</button></div>}</>;
  };
  const title = { help: 'When to get help', warn: warn?.title ?? 'Please get advice about this', month: sheet === 'month' && one?.first ? `${say.month(one.first)} ${one.first.slice(0, 4)}` : '', mark: 'Which were migraines?', doc: 'Your migraine summary', paper: 'My migraine summary', end: 'When did it stop?', why: 'Did anything play a part?', feel: 'How does it feel?', times: 'When was it?', took: 'What did you take?', reply: 'Did it help?', one: a1 ? whenWords(a1, today) : '' }[sheet];
  const inert = sheet || covered ? { inert: true } : {}, under = sheet || covered || calm ? { inert: true } : {};

  return (
    <div className={`fm fu sg mj ev1 cd1 pc1 en1 mi1${night ? ' night' : ''}${calm ? ' calm' : ''}`}>
      <main className="scroll" {...under}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Migraine</h1><button className="help" onClick={() => open('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : off ? <section className="c1" aria-label="Your migraine space"><div className="pcs"><h2>One place for your migraines</h2><p className="foot">One tap when it starts and one when it stops. FEMME keeps the time, and your screen goes dim while it lasts.</p>{picture}<div className="pca"><button className="add1" disabled={wait} onClick={start}>{busy === 'open' ? 'Opening…' : 'Open my space'}</button></div><p className="foot">You can turn it off any time in Conditions. Your records stay.</p></div></section>
              : !data ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your migraine space</p></section>
                : <><section className="c1" aria-label="Now, and month by month">{top()}{attacks.length ? grid() : null}{where()}</section><section className="c2" aria-label="Each migraine, medicines and your summary">{side()}</section></>}
        </div>
      </main>
      <Nav hidden={under} at={at} onTab={tab} />
      {calm && going ? (
        <section className="mgq" aria-label="Dim screen" {...inert}>
          <div><h2 tabIndex={-1} ref={rest}>Since {clockOf(going.start)}</h2><p className="mgt">{soFar}</p></div>
          <div className="mga"><button className="big" disabled={wait} onClick={() => askEnd(going)}>It’s over</button><button disabled={wait} onClick={() => askTook(going, false)}>I took something</button><button disabled={wait} onClick={() => askFeel(going, false)}>{going.score === null ? 'Say how it feels' : `How it feels: ${going.score} of 10`}</button></div>
          <div className="mgz"><button className="txt" onClick={() => setCalm(false)}>Leave this screen</button><button className="txt" onClick={() => open('help')}>When to get help</button></div>
        </section>
      ) : null}
      {sheet && title ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => shut()} />
          <div className={`sheet${sheet === 'paper' ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={sheet} aria-label={inner.current ? 'Back to this migraine' : 'Close'} autoFocus onClick={() => shut()}><Icon d={inner.current ? BACK : X} width={2} /></button></div>
            {inside()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.what}</span>{toast.undo ? <button disabled={wait} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
