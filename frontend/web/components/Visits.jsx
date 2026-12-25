'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/care.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { EMPTY, NAMES, NOTES, STARTS, bodyOf, changesOf, formOf, kindFor, leaf, lineOf, recordsOf, sorted, until, whole, wrongWith } from '../lib/visits.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, native, useSpace } from './space.jsx';

const HOME = '/health/appointments', PLUS = 'M12 5v14M5 12h14', FEW = 5;

/** Her visits: the next one, getting ready for it, and what was said. `start` opens one of them, or a new one on a day. */
export default function Visits({ today, stage, pregnancyId, start, night, covered, stamp, onLog, onDoctor, onChanged, onClose, onSignedOut }) {
  const [list, setList] = useState(null), [failed, setFailed] = useState(''), [at, setAt] = useState(null), [brief, setBrief] = useState(null), [notes, setNotes] = useState(null), [lost2, setLost2] = useState(false), [form, setForm] = useState(EMPTY), [line, setLine] = useState({ kind: 'QUESTION', text: '' }), [every, setEvery] = useState(false), turnNo = useRef(0), first = useRef(start), alone = useRef(!!start?.id), notesOf = (id) => `${HOME}/${id}/notes`;
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setList(null); }
    try {
      const got = (await api('GET', HOME)).data; if (!sp.live.current || me !== turnNo.current) return;
      setList(got);
      const f = first.current; first.current = null;
      if (f?.id && got.some((v) => v.id === f.id)) read(f.id); else if (f?.id) { alone.current = false; sp.tell('That visit is no longer there.'); } else if (f?.add) add(f.day); else if (at) read(at, true);
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  // one visit is a page of its own: Back leads to the list, unless she came straight to it
  const sp = useSpace({ covered, stamp, load, up: { drop: at ? 'edit' : '', off: 'line' }, back: () => { if (!at || alone.current) return false; setAt(null); return true; }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  const read = async (id, quietly) => {
    if (!quietly) { setAt(id); setBrief(null); setNotes(null); }
    setLost2(false);
    try { const [b, n] = await Promise.all([quiet(api('GET', `${HOME}/${id}/preparation`)), api('GET', notesOf(id))]); if (sp.live.current) { setBrief(b); setNotes(n.data); } } catch (error) { if (!sp.lost(error)) setLost2(true); }
  };
  const enter = (id) => { alone.current = false; read(id); document.querySelector('.vs1 .scroll')?.scrollTo(0, 0); };
  const put = (v) => setList((l) => (l.some((x) => x.id === v.id) ? l.map((x) => (x.id === v.id ? v : x)) : [...l, v]));

  // ---- a visit
  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const add = (day = '') => { setForm({ ...EMPTY, day: day ?? '' }); open('add'); };
  const now = at ? (list ?? []).find((v) => v.id === at) ?? null : null;
  const save = () => {
    const was = sheet === 'edit' ? now : null, bad = wrongWith(form, was); if (bad) return setErr(bad);
    if (!was) return run('save', async () => { const got = await sp.once(HOME, bodyOf(form, { kind: kindFor(stage), ...(stage === 'PREGNANT' && pregnancyId ? { pregnancyId } : {}) })); if (!sp.live.current) return; put(got); shut(true); changed(); tell('Visit added', undone(async () => { await api('DELETE', `${HOME}/${got.id}`); setAt(null); setList((l) => l.filter((x) => x.id !== got.id)); })); }, true);
    const diff = changesOf(form, was); if (!Object.keys(diff).length) return shut();
    return run('save', async () => {
      const got = await api('PATCH', `${HOME}/${was.id}`, { ...diff, expectedRevision: was.revision }); if (!sp.live.current) return;
      put(got); shut(true); changed();
      const back = Object.fromEntries(Object.keys(diff).map((k) => [k, was[k] ?? ''])); tell('Changed', back.startTime === '' ? null : undone(async () => put(await api('PATCH', `${HOME}/${was.id}`, { ...back, expectedRevision: got.revision }))));
    }, true);
  };
  const mark = (v, status) => run(`${status}${v.id}`, async () => { const got = await api('PATCH', `${HOME}/${v.id}`, { status, expectedRevision: v.revision }); if (!sp.live.current) return; put(got); changed(); tell(status === 'ATTENDED' ? 'Written down: you went' : 'Written down: it did not happen', undone(async () => put(await api('PATCH', `${HOME}/${v.id}`, { status: v.status, expectedRevision: got.revision })))); });
  const drop = () => run('drop', async () => { await api('DELETE', `${HOME}/${now.id}`); if (!sp.live.current) return; const id = now.id; alone.current = false; setAt(null); setList((l) => l.filter((x) => x.id !== id)); shut(true); changed(); tell('Visit deleted'); }, true);

  // ---- her lines about it
  const putLine = (n) => setNotes((l) => (l.some((x) => x.id === n.id) ? l.map((x) => (x.id === n.id ? n : x)) : [...l, n])), dropLine = (id) => setNotes((l) => l.filter((x) => x.id !== id));
  const write = (kind, n = null) => { setLine({ kind, text: n?.text ?? '', was: n }); open('line'); };
  const saveLine = () => {
    const text = line.text.trim(), was = line.was, path = notesOf(at); if (!text) return setErr('Write a few words first.');
    if (was && text === was.text) return shut();
    return run('save', async () => {
      const got = was ? await api('PATCH', `${path}/${was.id}`, { text, expectedRevision: was.revision }) : await sp.once(path, { kind: line.kind, text }); if (!sp.live.current) return;
      putLine(got); shut(true); tell(was ? 'Changed' : 'Added', undone(async () => { if (was) putLine(await api('PATCH', `${path}/${was.id}`, { text: was.text, expectedRevision: got.revision })); else { await api('DELETE', `${path}/${got.id}`); dropLine(got.id); } }));
    }, true);
  };
  const offLine = () => run('drop', async () => { const was = line.was, path = notesOf(at); await api('DELETE', `${path}/${was.id}`); if (!sp.live.current) return; dropLine(was.id); shut(true); tell('Deleted', undone(async () => { let got = await api('POST', path, { kind: was.kind, text: was.text }, crypto.randomUUID()); if (was.done) got = await api('PATCH', `${path}/${got.id}`, { done: true, expectedRevision: got.revision }); putLine(got); })); }, true);
  const tick = (n) => run(n.id, async () => { const got = await api('PATCH', `${notesOf(at)}/${n.id}`, { done: !n.done, expectedRevision: n.revision }); if (sp.live.current) putLine(got); });

  // ---- the list
  const s = list ? sorted(list, today) : null, wrong = err ? <p className="err" role="alert">{err}</p> : null, plus = <Icon d={PLUS} size={20} width={2.2} />;
  const row = (v, said) => <li key={v.id}><button className="vsr" onClick={() => enter(v.id)}><span className="vsd"><b>{leaf(v.day).day}</b>{say.short(v.day)}</span><span className="vsx"><b>{v.title}</b><span className="s">{said}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>;
  const page = () => { const n = s.next, l = n && leaf(n.day), past = every ? s.past : s.past.slice(0, FEW); return <>
    <div className="vsm">{n ? <section className="vsn" aria-label="Your next visit"><p className="vsu">{until(n.day, today)}</p><div className="vsl"><div className="vsc" aria-hidden="true"><span>{l.month}</span><b>{l.day}</b><span>{l.week}</span></div><div><h2>{n.title}</h2><p>{lineOf(n) || 'No time added yet'}</p><p className="vh">{say.long(n.day)}</p></div></div><button className="go" onClick={() => enter(n.id)}>Get ready for it</button></section>
      : <section className="vs0"><h2 className="fph">No visit planned</h2><p className="cdo">Add one, and keep your questions for it in the same place.</p></section>}<button className="add1" onClick={() => add()}>{plus}Add a visit</button></div>
    <div className="wkr">
      {s.asked.length ? <section aria-label="Did you go?"><h2>Did you go?</h2><ul className="vsa">{s.asked.map((v) => <li key={v.id}><p><b>{v.title}</b><span className="s">{say.long(v.day)}</span></p><div><button className="chip" disabled={wait} aria-label={`I went: ${v.title}`} onClick={() => mark(v, 'ATTENDED')}>I went</button><button className="chip" disabled={wait} aria-label={`It didn’t happen: ${v.title}`} onClick={() => mark(v, 'CANCELLED')}>It didn’t happen</button></div></li>)}</ul></section> : null}
      {s.coming.length ? <section aria-label="After that"><h2>After that</h2><ul className="vsk">{s.coming.map((v) => row(v, [until(v.day, today), lineOf(v)].filter(Boolean).join('. ')))}</ul></section> : null}
      {s.past.length ? <section aria-label="Before"><h2>Before</h2><ul className="vsk">{past.map((v) => row(v, v.status === 'ATTENDED' ? ['You went', v.clinicianName].filter(Boolean).join('. ') : 'It didn’t happen'))}</ul>{s.past.length > FEW ? <button className="txt" aria-expanded={every} onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `See all ${s.past.length}`}</button> : null}</section> : null}
      {list.length ? null : <p className="cdo">Afterwards you can write down what was said, so it is there next time.</p>}
    </div></>; };

  // ---- one visit
  const take = recordsOf(brief), of = (k) => (notes ?? []).filter((n) => n.kind === k), open1 = brief?.openFollowUps ?? [];
  const group = (k, ticks) => { const items = of(k); return <section className="vsg" key={k} aria-label={NOTES[k][0]}><h2>{NOTES[k][0]}</h2>{k === 'MEDICINE_CHANGE' && items.length ? <p className="cdo s">This is only a note. Your medicines list in FEMME stays as it is.</p> : null}{items.length ? <ul>{items.map((n) => <li key={n.id}>{ticks ? <button className="bgk" role="checkbox" aria-checked={n.done} disabled={busy === n.id} onClick={() => tick(n)}><span className="bx" aria-hidden="true">{n.done ? <Icon d={TICK} size={20} width={2.6} /> : null}</span><span>{n.text}</span></button> : <p className="vsp">{n.text}</p>}<button className="bge" aria-label={`Change: ${n.text}`} onClick={() => write(k, n)}><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul> : null}<button className="txt" onClick={() => write(k)}>{items.length && k === 'QUESTION' ? 'Add another question' : NOTES[k][2]}</button></section>; };
  const visit = () => { const ahead = now.status === 'PLANNED' && now.day >= today, l = leaf(now.day); return <>
    <div className="vsm"><section className="vsn" aria-label={now.title}><p className="vsu">{now.status === 'ATTENDED' ? 'You went' : now.status === 'CANCELLED' ? 'It didn’t happen' : until(now.day, today)}</p><div className="vsl"><div className="vsc" aria-hidden="true"><span>{l.month}</span><b>{l.day}</b><span>{l.week}</span></div><div><h2>{now.title}</h2><p>{lineOf(now) || 'No time added yet'}</p><p className="vh">{say.long(now.day)}</p></div></div>{now.note ? <p className="vsp">{now.note}</p> : null}
      <div className="bga">{notes && ahead ? <button className="go" onClick={() => open('paper')}>Show at the visit</button> : null}{now.status === 'PLANNED' && now.day <= today ? <button className="chip" disabled={wait} onClick={() => mark(now, 'ATTENDED')}>I went</button> : null}{notes && ahead ? <button className="chip" onClick={() => onDoctor({ reason: now.title, day: now.day, questions: of('QUESTION').filter((n) => !n.done).map((n) => n.text) })}>Make a doctor summary</button> : null}<button className="chip" onClick={() => { setForm(formOf(now)); open('edit'); }}>Change the visit</button></div></section>
      <p className="foot">Do not wait for a visit if you are worried now. Contact your doctor or midwife, or call 112.</p></div>
    <div className="wkr">{lost2 ? <section role="alert"><p className="cdo">Your notes for this visit didn’t open.</p><button className="txt" onClick={() => read(at)}>Try again</button></section> : !notes ? <p className="cdo" role="status">Opening your notes…</p> : <>
      {ahead ? <>{group('QUESTION', true)}{open1.length ? <section className="vsg" aria-label="Still to do from before"><h2>Still to do from before</h2><ul>{open1.map((f) => <li key={f.id}><p className="vsp">{f.text}<span className="s">{f.from.title}, {say.date(f.from.day)}</span></p></li>)}</ul></section> : null}
        {take.length ? <section className="vsg" aria-label="From your records"><h2>From your records</h2><ul>{take.map((t) => <li key={t}><p className="vsp">{t}</p></li>)}</ul><p className="foot">Your own entries, not checked by a doctor. They are not a sign that something is wrong or right.</p></section> : null}{group('VISIT_SUMMARY')}</>
        : <>{group('VISIT_SUMMARY')}{group('FOLLOW_UP', true)}{group('MEDICINE_CHANGE')}{of('QUESTION').length ? group('QUESTION', true) : null}</>}</>}</div></>; };

  // ---- the sheets
  const waiting = of('QUESTION').filter((n) => !n.done), paperAbout = `Written in FEMME on ${say.date(today)} ${today.slice(0, 4)}. These are my own entries. They were not checked by a doctor.`;
  const parts = [['What I want to ask', waiting.map((n) => n.text)], ['Still to do from before', open1.map((f) => f.text)], ['From my records', take]].filter(([, l]) => l.length);
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, put1 = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = now.title; put1(d.head, 'style', 'body{font:13pt/1.45 system-ui,sans-serif;color:#000;margin:0}h1{font-size:22pt;margin:0 0 4pt}h2{font-size:15pt;margin:16pt 0 3pt;break-after:avoid}p{margin:0 0 4pt;break-inside:avoid}');
    put1(d.body, 'h1', now.title); put1(d.body, 'p', whole(now)); put1(d.body, 'p', paperAbout);
    for (const [name, l] of parts) { put1(d.body, 'h2', name); for (const x of l) put1(d.body, 'p', x); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };
  const box = (k, label, more) => <label className="cdf">{label}<input className="inp" autoComplete="off" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} {...more} /></label>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'add' || sheet === 'edit') return <>{sheet === 'add' ? <div className="chips" role="group" aria-label="What is it for?">{NAMES(stage).map((n) => <button key={n} className="chip" aria-pressed={form.title === n} onClick={() => set({ title: n })}>{n}</button>)}</div> : null}
      {box('title', 'What is it for?', { maxLength: 120 })}<div className="vs2">{box('day', 'Day', { type: 'date' })}{box('startTime', 'Time', { type: 'time' })}</div>{box('clinicianName', 'Who will you see?', { maxLength: 120 })}{box('place', 'Where?', { maxLength: 160 })}<label className="cdf">A note for yourself<textarea className="inp" rows={2} maxLength={500} value={form.note} onChange={(e) => set({ note: e.target.value })} /></label>{sheet === 'add' ? <p className="foot">Only the first two are needed. FEMME does not book the visit for you.</p> : null}
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div>{sheet === 'edit' ? <div className="cde">{now.status === 'PLANNED' ? <button className="txt" disabled={wait} onClick={() => { shut(); mark(now, 'CANCELLED'); }}>It’s cancelled</button> : null}<button className="txt" onClick={() => { setErr(''); setSheet('drop'); }}>Delete this visit</button></div> : null}</>;
    if (sheet === 'drop') return <><p className="cdo">“{now?.title}” and everything you wrote for it goes. This can’t be undone.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('edit')}>Keep it</button></div></>;
    if (sheet === 'line') return <>{!line.was && STARTS[line.kind] ? <div className="chips" role="group" aria-label="Lines to start from">{STARTS[line.kind].map((t) => <button key={t} className="chip" aria-pressed={line.text === t} onClick={() => { setErr(''); setLine({ ...line, text: t }); }}>{t}</button>)}</div> : null}<label className="cdf">{NOTES[line.kind][1]}<textarea className="inp" rows={3} maxLength={500} value={line.text} onChange={(e) => { setErr(''); setLine({ ...line, text: e.target.value }); }} /></label>{line.kind === 'MEDICINE_CHANGE' ? <p className="foot">This is only a note. It does not change your medicines list, and FEMME never tells you to start or stop a medicine.</p> : null}{wrong}<div className="two"><button className="go" disabled={wait} onClick={saveLine}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div>{line.was ? <div className="cde"><button className="txt" disabled={wait} onClick={offLine}>Delete this</button></div> : null}</>;
    if (sheet === 'paper') return <div className="bgq"><p className="cdo s">{whole(now)}. {paperAbout}</p>{parts.length ? parts.map(([name, l]) => <section key={name}><h3>{name}</h3>{l.map((x) => <p key={x}>{x}</p>)}</section>) : <p className="cdo">Nothing written yet. Add a question first.</p>}{native() || !parts.length ? null : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</div>;
    return null;
  };
  return <Space sp={sp} root="vs1" name={now ? 'Your visit' : 'Appointments'} night={night} ready={failed ? 'failed' : list ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your visits" titles={{ add: 'Add a visit', edit: 'Change the visit', drop: 'Delete this visit?', line: NOTES[line.kind][line.was ? 0 : 2], paper: now?.title ?? '' }} inside={inside}>{list ? (now ? visit() : page()) : null}</Space>;
}
