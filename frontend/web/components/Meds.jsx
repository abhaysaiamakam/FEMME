'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/meds.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ICON as I } from '../lib/icons.js';
import { clock } from '../lib/log.js';
import { dayWord } from '../lib/measures.js';
import { FORM, FORMS, HOW, PARTS, WEEK, byNeed, doneWords, doseBody, firstPart, formOf, goneWords, isLive, lastWords, linesOf, partOf, planProblem, planSteps, planWords, sumWords, tapPart, timeWord } from '../lib/meds.js';
import { Pill, useMedicine } from './Medicine.jsx';
import { HelpNow, Icon, Nav, guidance, helpResources } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
const PATH = '/health/medications', FAR = 30, zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const Plus = () => <Icon d={I.plus} size={22} width={2.2} />;
const Note = () => <p className="foot" style={{ marginTop: 14 }}>FEMME keeps your list. It never tells you to start, stop or change a medicine. If you miss one, your doctor or pharmacist can say what to do.</p>;
/** Her medicines: a pill box for one day, what she takes when needed, and her list. It lies over whatever opened it. */
export default function Meds({ today, night, covered, stamp, at = 0, onLog, onClose, onSignedOut }) {
  const [meds, setMeds] = useState(null), [failed, setFailed] = useState(''), [day, setDay] = useState(today), [part, setPart] = useState(-1), [now, setNow] = useState(() => new Date());
  const [sheet, setSheet] = useState(''), [form, setForm] = useState(null), [one, setOne] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]), [warn, setWarn] = useState(null);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), working = useRef(false), keys = useRef(new Map());
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her medicines
  const whole = async (m) => { const [schedules, doses] = await Promise.all([api('GET', `${PATH}/${m.id}/schedules`), api('GET', `${PATH}/${m.id}/doses`)]); return { ...m, schedules, doses }; };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const all = await Promise.all((await api('GET', PATH)).map(whole));
      if (live.current && me === turnNo.current) { setMeds(all.sort((a, b) => a.createdAt.localeCompare(b.createdAt))); setNow(new Date()); }
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); const tick = setInterval(() => live.current && setNow(new Date()), 60000); return () => clearInterval(tick); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; load(true); }, [stamp]);
  const isToday = day === today, colour = (m) => Math.max(0, (meds ?? []).findIndex((x) => x.id === m.id));
  const lines = useMemo(() => (meds ? linesOf(meds, day, now) : []), [meds, day, now]), shown = part >= 0 ? part : firstPart(lines), inPart = lines.filter((l) => l.part === shown);
  const active = (meds ?? []).filter(isLive), prn = active.filter((m) => byNeed(m, now)), gone = (meds ?? []).filter((m) => !isLive(m)), boxed = prn.length < active.length || lines.length > 0 || !isToday, picked = (meds ?? []).find((m) => m.id === one);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ meds: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet || (one && !then.current)) { window.history.pushState({ meds: true }, ''); if (sheet === 'when') step('add'); else if (sheet) shut(); else toList(); return; }
    closed.current = true;
    onClose(then.current, changed.current);
  };
  // one medicine opens over the list; going back finds the list where she left it
  const top = useRef(0), scroll = useRef(null), from = useRef('');
  const toOne = (id) => { top.current = scroll.current?.scrollTop ?? 0; from.current = id; setToast(null); setOne(id); };
  const toList = () => { setToast(null); setOne(''); };
  useEffect(() => {
    if (!scroll.current || !from.current) return;
    scroll.current.scrollTop = one ? 0 : top.current;
    (one ? head.current : scroll.current.querySelector(`[data-med="${from.current}"]`) ?? head.current)?.focus({ preventScroll: true });
  }, [one]);
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input, textarea')], first = all[0], end = all.at(-1);
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); end.focus(); } else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);

  // ---- small things
  const goBack = useRef(false);
  // once the sheet has gone from the page: back to what opened it, or to the title when that is gone too
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const show = (k) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(null); if (k === 'help' || k === 'warn') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const step = (k) => { setErr(''); setSheet(k); };
  const shut = (saved) => { if (working.current && saved !== true) return; setSheet(''); setErr(''); goBack.current = true; };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  const put = (id, fn) => { changed.current = true; setMeds((l) => l.map((m) => (m.id === id ? { ...m, ...fn(m) } : m))); };
  /** One thing at a time, so that two quick taps never save the same dose twice. */
  const run = async (what, work) => {
    if (working.current) return;
    working.current = true; setBusy(what); setNow(new Date());
    try { await work(); } catch (error) {
      if (lost(error)) return;
      if (error.status === 409 || error.status === 404) { load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else tell(words(error, 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never saves it twice. */
  const once = async (name, method, path, body) => {
    const key = keys.current.get(name) ?? crypto.randomUUID();
    keys.current.set(name, key);
    try { const got = await api(method, path, body, key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };

  // ---- marking doses
  const setDoses = (id, fn) => put(id, (m) => ({ doses: fn(m.doses) }));
  const post = async (med, body, name) => { const got = await once(name, 'POST', `${PATH}/${med.id}/doses`, body); setDoses(med.id, (d) => [got, ...d.filter((x) => x.id !== got.id)]); return got; };
  const drop = async (med, dose) => { await api('DELETE', `${PATH}/${med.id}/doses/${dose.id}`); setDoses(med.id, (d) => d.filter((x) => x.id !== dose.id)); };
  const patch = async (med, dose, status, takenAt) => { const got = await api('PATCH', `${PATH}/${med.id}/doses/${dose.id}`, { status, takenAt, expectedRevision: dose.revision }); setDoses(med.id, (d) => d.map((x) => (x.id === got.id ? got : x))); return got; };
  /** Saves one mark and gives back how to undo it. */
  const write = async (line, st) => {
    const { med, dose } = line;
    if (!st) { await drop(med, dose); return () => post(med, { status: dose.status, ...(dose.scheduleId && dose.scheduledFor ? { scheduleId: dose.scheduleId, scheduledFor: dose.scheduledFor } : {}), ...(dose.takenAt ? { takenAt: dose.takenAt } : {}), ...(dose.notes ? { notes: dose.notes } : {}) }, `back ${dose.id}`); }
    const body = doseBody(line, st, new Date());
    if (dose) { const got = await patch(med, dose, body.status, body.takenAt ?? null); return () => patch(med, got, dose.status, dose.takenAt); }
    const got = await post(med, body, `${line.key} ${st}`);
    return () => drop(med, got);
  };
  const mark = (list, st, said) => run(list[0].key, async () => {
    const undo = [];
    setPart(shown); // she stays where she tapped
    try { for (const line of list) undo.push(await write(line, st)); } catch (error) { if (!undo.length || error.status === 401 || !live.current) throw error; load(true); tell(words(error, `${undo.length} of ${list.length} saved, the rest did not.`)); return; }
    tell(said, () => run('undo', async () => { for (const back of undo.reverse()) await back(); tell('Undone'); }));
  });
  const took = (med) => run(`prn ${med.id}`, async () => { const got = await post(med, { status: 'TAKEN', takenAt: new Date().toISOString() }, `prn ${med.id}`); tell(`${med.name} taken at ${clock(got.takenAt)}`, () => run('undo', async () => { await drop(med, got); tell('Undone'); })); });

  // ---- adding and changing a medicine
  const open = (med = null) => { setForm({ ...formOf(med, new Date()), sure: false, more: false, added: false }); show('add'); };
  const set = (more) => { setErr(''); setForm((f) => ({ ...f, ...more })); };
  const next = () => {
    const name = form.name.trim();
    if (!name) return setErr('Write the name of the medicine.');
    if (!form.sure && meds.some((m) => m.id !== form.med?.id && isLive(m) && m.name.toLowerCase() === name.toLowerCase())) { setErr(`${name} is already in your list. Tap Next again to add it a second time.`); return setForm((f) => ({ ...f, sure: true })); }
    step('when');
  };
  const savePlan = async (med, steps) => {
    const path = `${PATH}/${med.id}/schedules`;
    if (steps.edit) return api('PATCH', `${path}/${steps.edit}`, steps.body);
    const made = await once(`plan ${med.id} ${JSON.stringify(steps.body)}`, 'POST', path, steps.body);
    try { for (const s of steps.end) await api('PATCH', `${path}/${s.id}`, { endsAt: s.endsAt }); for (const id of steps.drop) await api('DELETE', `${path}/${id}`); } catch (error) { await api('DELETE', `${path}/${made.id}`).catch(() => {}); throw error; } // never two plans at once
    return made;
  };
  const save = async () => {
    if (working.current) return;
    const wrong = planProblem(form);
    if (wrong) return setErr(wrong);
    working.current = true; setBusy('save'); setErr('');
    const mine = { name: form.name.trim(), strength: form.strength.trim() || null, formCode: form.form || null };
    let med = form.med, at0 = 'medicine', steps = null;
    try {
      if (!med) { const got = await once('new', 'POST', PATH, mine); med = { ...got, schedules: [], doses: [] }; changed.current = true; if (live.current) { setMeds((l) => [...l, med]); setForm((f) => ({ ...f, med, added: true })); } } else {
        const part1 = Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== (med[k] ?? null)));
        if (Object.keys(part1).length) { const got = await api('PATCH', `${PATH}/${med.id}`, part1); med = { ...med, ...got }; put(med.id, () => got); setForm((f) => ({ ...f, med })); }
      }
      at0 = 'times'; steps = planSteps(med, form, new Date(), zone());
      if (steps) await savePlan(med, steps);
      const full = await whole(med);
      if (!live.current) return;
      put(med.id, () => full); setNow(new Date());
      if (form.times.length && isToday) setPart(partOf(form.times[0]));
      setSheet(''); goBack.current = true;
      const added = form.added || !form.med, found = added ? await guidance(med) : null;
      if (!live.current) return;
      if (found) { setWarn(found); show('warn'); return; }
      if (added) tell(`${full.name} added`, () => run('undo', async () => { await api('DELETE', `${PATH}/${full.id}`); setMeds((l) => l.filter((m) => m.id !== full.id)); tell('Undone'); }));
      else tell(steps?.day > today ? `${full.name} changed. The new times start ${steps.day === shift(today, 1) ? 'tomorrow' : `on ${dayWord(steps.day, today)}`}.` : `${full.name} changed`);
    } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) load(true);
      setErr(words(error, at0 === 'times' ? 'The name is saved, but the times didn’t save. Please try again.' : 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** She no longer takes it: its times end now, and what she marked stays. */
  const stop = (med) => run('stop', async () => {
    const running = med.schedules.filter((s) => s.isActive && (!s.endsAt || new Date(s.endsAt) > new Date())), cut = new Date(), path = `${PATH}/${med.id}`;
    try {
      for (const s of running) await api('PATCH', `${path}/schedules/${s.id}`, new Date(s.startsAt) > cut ? { isActive: false } : { endsAt: cut.toISOString() });
      await api('PATCH', path, { status: 'DISCONTINUED', endedOn: { value: today, precision: 'DAY' } });
    } finally { changed.current = true; if (live.current) { const full = await whole(await api('GET', path)).catch(() => null); if (full) put(med.id, () => full); } }
    setSheet(''); goBack.current = true;
    tell(`${med.name} moved to Not taking now`, () => run('undo', async () => {
      await api('PATCH', path, { status: 'ACTIVE', endedOn: null });
      for (const s of running) await api('PATCH', `${path}/schedules/${s.id}`, { isActive: true, endsAt: s.endsAt });
      const full = await whole(await api('GET', path)); put(med.id, () => full); tell('Undone');
    }));
  });
  /** She takes it again, at the times she last had, from today. The days in between stay empty. */
  const again = (med) => run('again', async () => {
    const path = `${PATH}/${med.id}`, p = [...med.schedules].sort((a, b) => (b.endsAt ?? '9').localeCompare(a.endsAt ?? '9'))[0];
    await api('PATCH', path, { status: 'ACTIVE', endedOn: null });
    let told = `${med.name} is back in your list`;
    try {
      for (const s of med.schedules) if (s.isActive && !s.endsAt) await api('PATCH', `${path}/schedules/${s.id}`, { isActive: false });
      if (p && p.frequencyType !== 'ONCE') { const from = new Date(`${today}T00:00:00`), begin = p.endsAt && new Date(p.endsAt) >= from ? new Date(+new Date(p.endsAt) + 1000) : from; await once(`again ${med.id}`, 'POST', `${path}/schedules`, { frequencyType: p.frequencyType, timesOfDay: p.timesOfDay, daysOfWeek: p.daysOfWeek, intervalDays: p.intervalDays, startsAt: begin.toISOString(), timezone: zone() }); }
    } catch (error) { if (lost(error)) throw error; told = `${med.name} is back, but its times didn’t save. Open it to set them.`; }
    const full = await whole(await api('GET', path));
    put(med.id, () => full); setSheet(''); goBack.current = true; tell(told);
  });

  // ---- what she sees
  const inert = sheet || covered ? { inert: true } : {}, ready = inPart.filter((l) => !l.st && !l.later);
  const need = () => <><h3>When you need it</h3><ul className="mdd" style={{ marginTop: 12 }}>{prn.map((m) => <li key={m.id}><Pill form={m.formCode} i={colour(m)} /><span><b>{m.name}</b><span className="s">{lastWords(m, today)}</span></span><span className="bt"><button className="mdk" aria-label={`I took ${m.name} now`} disabled={!!busy} onClick={() => took(m)}>I took it</button></span></li>)}</ul></>;
  const list = (rows, sub, st) => <ul className="mdl">{rows.map((m) => <li key={m.id}><button data-med={m.id} onClick={() => toOne(m.id)}><Pill form={m.formCode} i={colour(m)} st={st} /><span><b>{m.name}</b><span className="s">{sub(m)}</span></span><Icon d={RIGHT} width={2} /></button></li>)}</ul>;
  const add = <div className="acts1"><button className="add1" onClick={() => open()}><Plus />Add a medicine</button></div>;
  const turn = (d) => { setDay(d); setPart(-1); setToast(null); };
  const dayBox = () => (
    <>
      <div className="pick"><button className="icon" aria-label="The day before" disabled={!!busy || day <= shift(today, -FAR)} onClick={() => turn(shift(day, -1))}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{dayWord(day, today)}<span className="s">{sumWords(lines)}</span></p><button className="icon" aria-label="The day after" disabled={!!busy || isToday} onClick={() => turn(shift(day, 1))}><Icon d={RIGHT} width={2} /></button></div>
      <div className="mdt" role="group" aria-label="Parts of the day">{PARTS.map(([name, , d], i) => { const here = lines.filter((l) => l.part === i), many4 = here.length > 4 ? 3 : 4; return <button key={name} className={`mdc${here.length && here.every((l) => l.st) ? ' done' : ''}`} aria-pressed={shown === i} aria-label={`${name}: ${here.length ? here.map((l) => l.med.name + (l.st === 'T' ? ' taken' : l.st ? ' skipped' : ', not marked')).join('; ') : 'nothing'}`} onClick={() => setPart(i)}><Icon d={d} size={20} width={1.8} /><span className="w">{here.slice(0, many4).map((l) => <Pill key={l.key} form={l.med.formCode} i={colour(l.med)} st={l.st} />)}{here.length > many4 ? <span>+{here.length - many4}</span> : null}</span>{name}</button>; })}</div>
      <div className="mdh"><h2>{PARTS[shown][0]}</h2>{ready.length > 1 ? <button className="txt" disabled={!!busy} onClick={() => mark(ready, 'T', 'All taken')}>Took all of these</button> : <p>{!inPart.length ? 'Nothing at this time' : inPart.every((l) => l.st) ? 'All marked' : inPart.every((l) => l.later || l.st) ? 'Later today' : ''}</p>}</div>
      {inPart.length ? <ul className="mdd u">{inPart.map((l) => (
        <li key={l.key}><Pill form={l.med.formCode} i={colour(l.med)} /><span><b>{l.med.name}</b><span className="s">{[l.med.strength, l.extra && !l.dose.scheduledFor ? '' : clock(l.at)].filter(Boolean).join(', ')}</span>{l.st ? <span className="s">{doneWords(l)}</span> : null}</span>
          {l.wait ? null : <span className="bt"><button className="mdk" aria-pressed={l.st === 'T'} aria-label={`${l.med.name}, ${clock(l.at)}, taken`} disabled={!!busy} onClick={() => mark([l], l.st === 'T' ? '' : 'T', `${l.med.name} ${l.st === 'T' ? 'unmarked' : 'taken'}`)}>{l.st === 'T' ? 'Taken' : 'I took it'}</button>
            {l.later || !l.scheduleId || (l.dose && !l.dose.scheduledFor) ? null : <button className="mdk q" aria-pressed={l.st === 'S'} aria-label={`${l.med.name}, ${clock(l.at)}, skipped`} disabled={!!busy} onClick={() => mark([l], l.st === 'S' ? '' : 'S', `${l.med.name} ${l.st === 'S' ? 'unmarked' : 'skipped'}`)}>{l.st === 'S' ? 'Skipped' : 'Skip'}</button>}</span>}
        </li>))}</ul> : null}
    </>
  );
  const main = () => (
    <>
      <section className="c1" aria-label={boxed ? 'Your day' : 'When you need it'}>{boxed ? dayBox() : prn.length ? need() : <p>You are not taking any medicines now.</p>}{boxed ? null : add}</section>
      <section className="c2" aria-label="Your list">
        {boxed && prn.length && isToday ? <div className="prn">{need()}</div> : null}
        {active.length ? <><h3>{many(active.length, 'medicine')}</h3>{list(active, (m) => [m.strength, planWords(m, now)].filter(Boolean).join('. '), '')}</> : null}
        {boxed ? add : null}
        {gone.length ? <><h3 className="gone">Not taking now</h3>{list(gone, (m) => goneWords(m, today), '-')}</> : null}
        <Note />
      </section>
    </>
  );

  const naming = () => {
    const all = form.more || FORMS.indexOf(form.form) > 7 ? FORMS : FORMS.slice(0, 8);
    return (
      <form onSubmit={(ev) => { ev.preventDefault(); next(); }} noValidate>
        <label className="mdf">Name<input className="inp" maxLength={180} autoComplete="off" placeholder="As written on the pack" value={form.name} onChange={(ev) => set({ name: ev.target.value, sure: false })} /></label>
        <label className="mdf">Strength <span>If you know it</span><input className="inp" maxLength={100} autoComplete="off" placeholder="500 mg" value={form.strength} onChange={(ev) => set({ strength: ev.target.value })} /></label>
        <p className="lab" id="md-form">What is it? <span>Only if you like</span></p>
        <div className="mds" role="group" aria-labelledby="md-form">{all.map((f) => <button type="button" key={f} aria-pressed={form.form === f} onClick={() => set({ form: form.form === f ? '' : f })}><Pill form={f} />{FORM[f][0]}</button>)}</div>
        {all.length < FORMS.length ? <button type="button" className="txt" onClick={() => set({ more: true })}>Ring, implant or pessary</button> : null}
        {err ? <p className="err" role="alert">{err}</p> : null}
        <div className="two"><button type="submit" className="go">Next</button></div>
      </form>
    );
  };
  const timing = () => {
    const i = form.med ? colour(form.med) : meds.length, timed = form.how && form.how !== 'AS_NEEDED';
    return (
      <form onSubmit={(ev) => { ev.preventDefault(); save(); }} noValidate>
        <p className="foot">{[form.name.trim(), form.strength.trim()].filter(Boolean).join(', ')}</p>
        <div className="chips" role="group" aria-label="How often?">{HOW.map(([k, name]) => <button type="button" key={k} className="chip" aria-pressed={form.how === k} onClick={() => set({ how: k })}>{name}</button>)}</div>
        {form.how === 'SELECTED_DAYS' ? <div className="mdw" role="group" aria-label="Which days?">{WEEK.map((name, d) => <button type="button" key={name} aria-pressed={form.days.includes(d + 1)} onClick={() => set({ days: form.days.includes(d + 1) ? form.days.filter((x) => x !== d + 1) : [...form.days, d + 1] })}>{name}</button>)}</div> : null}
        {form.how === 'EVERY_N_DAYS' ? <><div className="mdn"><button type="button" aria-label="Fewer days" disabled={form.every <= 2} onClick={() => set({ every: form.every - 1 })}>−</button><span aria-live="polite">Every {form.every} days</span><button type="button" aria-label="More days" disabled={form.every >= 365} onClick={() => set({ every: form.every + 1 })}>+</button></div>{form.med && !form.added ? null : <p className="foot">Counted from today.</p>}</> : null}
        {timed ? <>
          <p className="lab">Tap where it goes</p>
          <div className="mdt" role="group" aria-label="Which part of the day?">{PARTS.map(([name, , d], p) => { const inside = form.times.filter((t) => t && partOf(t) === p); return <button type="button" key={name} className="mdc" aria-pressed={!!inside.length} aria-label={name + (inside.length ? `, ${inside.map(timeWord).join(' and ')}` : '')} onClick={() => set({ times: tapPart(form.times, p) })}><Icon d={d} size={20} width={1.8} /><span className="w">{inside.slice(0, 4).map((t, k) => <Pill key={k} form={form.form} i={i} />)}</span>{name}</button>; })}</div>
          {form.times.length ? <div className="mdm">{form.times.map((t, k) => <label key={k}>{t ? PARTS[partOf(t)][0] : 'Set the time'}<input className="inp" type="time" value={t} onChange={(ev) => { const v = ev.target.value; set({ times: form.times.map((x, j) => (j === k ? v : x)) }); }} /></label>)}</div> : null}
        </> : form.how ? <p className="foot" style={{ marginTop: 14 }}>It will wait under “When you need it”. You tap it when you take one.</p> : null}
        {err ? <p className="err" role="alert">{err}</p> : null}
        <div className="two"><button type="submit" className="go" disabled={!!busy}>{busy === 'save' ? 'Saving…' : form.med && !form.added ? 'Save' : 'Add to my medicines'}</button><button type="button" className="ln" disabled={!!busy} onClick={() => step('add')}>Back</button></div>
      </form>
    );
  };
  const single = useMedicine({ med: picked, i: picked ? colour(picked) : 0, today, now, stamp, busy, err, setErr, run, tell, show, shut, lost, words, once, mark, took, open, stop, again, setMed: (got) => put(got.id, () => got) });
  const title = { help: 'Get help now', warn: warn?.title ?? 'Please get advice about this', add: form?.med && !form.added ? 'Change this medicine' : 'Add a medicine', when: 'When do you take it?', ...single.title }[sheet];

  return (
    <div className={`fm fu sg mj ev1 md1${night ? ' night' : ''}`}>
      <main className="scroll" ref={scroll} {...inert}>
        <header className="dh"><button className="icon" aria-label={picked ? 'Back to your medicines' : 'Back'} onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>{picked ? picked.name : 'Medicines'}</h1><button className="help" onClick={() => show('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !meds ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your medicines</p></section>
              : picked ? single.page(() => go()) : meds.length ? main() : (
                <>
                  <section className="c1" aria-label="Start here"><h2 className="lead">Your medicines, set out for the day</h2><p style={{ marginTop: 10 }}>Add what you take once. After that it is one tap a day. Vitamins and supplements count too.</p><button className="add1" style={{ marginTop: 20 }} onClick={() => open()}><Plus />Add a medicine</button></section>
                  <section className="c2" aria-label="About this list"><div className="mdt show" aria-hidden="true">{PARTS.map(([name]) => <div className="mdc" key={name}><span className="w" />{name}</div>)}</div><Note /></section>
                </>
              )}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your medicine is saved.</p><HelpNow resources={help} /></> : sheet === 'add' ? naming() : sheet === 'when' ? timing() : single.sheet(sheet)}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.what}</span>{toast.undo ? <button disabled={!!busy} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
