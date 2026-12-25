'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/documents.css';
import '../app/you.css';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { LANGS, PARTS, SPANS, STARTS, VISIT_WITH_FINDINGS, chartName, countWords, covers, dayOf, dayYear, forName, fromOf, pages, partsFor, purposesFor, readPart, spanOf, switched, why } from '../lib/doctor.js';
import { HelpNow, Icon } from './parts.jsx';
import SeeFile from './SeeFile.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const MOST = 40, DOWN = 'M5 9l7 7 7-7', X = 'M6 6l12 12M18 6L6 18', PDF = 'application/pdf';
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The summary she takes to a doctor: choose what it is for, see every line that goes in, leave out what she likes, and make the PDF. `start` brings the words of a visit. */
export default function Doctor({ today, stage, start, night, covered, stamp, onLog, onClose, onSignedOut }) {
  const [list, setList] = useState(null), [failed, setFailed] = useState(''), [draft, setDraft] = useState(null), [wide, setWide] = useState(''), [all, setAll] = useState(false), [words, setWords] = useState({ reason: '', questions: [''], day: '' }), first = useRef(start), fresh = useRef(false), alone = useRef(!!start), turnNo = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setList(null); }
    try {
      const got = await api('GET', '/reports'); if (!sp.live.current || me !== turnNo.current) return;
      const f = first.current; first.current = null;
      if (f) { const made = await sp.once('/reports', { purpose: f.purpose ?? 'APPOINTMENT', from: fromOf('6', today), ...(f.findings ? { sections: VISIT_WITH_FINDINGS } : {}), ...(f.reason ? { reason: f.reason } : {}), ...(f.questions?.length ? { questions: f.questions.slice(0, 10).map((q) => q.slice(0, 300)) } : {}), ...(f.day ? { appointmentDate: f.day } : {}) }); if (!sp.live.current) return; setDraft(made); }
      setList(got);
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else { if (start && !list) first.current = start; setFailed(error.status ? error.message : 'FEMME can’t be reached right now.'); }
    }
  };
  // one summary is a page of its own. One she only looked at, and changed nothing in, is not kept.
  const leaveDraft = () => { const d = draft; setDraft(null); setWide(''); if (fresh.current && d?.version === 1 && d.status === 'DRAFT') { api('DELETE', `/reports/${d.id}`).then(() => sp.live.current && load(true), () => {}); } else load(true); };
  const sp = useSpace({ covered, stamp, load, back: () => { if (!draft || alone.current) return false; leaveDraft(); return true; }, onChanged: () => {}, onLog, onClose, onSignedOut }), { run, tell, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  const top = () => document.querySelector('.dr1 .scroll')?.scrollTo(0, 0);

  // ---- one summary
  const begin = (purpose) => run(`new${purpose}`, async () => { const got = await sp.once('/reports', { purpose, from: fromOf('6', today) }); if (!sp.live.current) return; fresh.current = true; alone.current = false; setDraft(got); setWide(''); top(); });
  const goOn = (id) => run(id, async () => { const got = await api('GET', `/reports/${id}`); if (!sp.live.current) return; fresh.current = false; alone.current = false; if (got.status === 'EXPIRED') { load(true); return tell('It was kept for 7 days and is gone now. Please start a new one.'); } setDraft(got); setWide(''); top(); });
  const put = (what, body, inSheet, said, back) => run(what, async () => { const got = await api('PUT', `/reports/${draft.id}`, { expectedVersion: draft.version, ...body }); if (!sp.live.current) return; setDraft(got); if (inSheet) shut(true); if (said) tell(said, back ? () => run('undo', async () => { const was = await api('PUT', `/reports/${draft.id}`, { expectedVersion: got.version, ...back }); if (sp.live.current) { setDraft(was); tell('Undone'); } }) : null); }, inSheet);
  const pick = draft?.selection, parts = pick ? partsFor(pick.sections, stage) : [], shown = Object.fromEntries((draft?.preview?.sections ?? []).map((s) => [s.key, readPart(s)])), left = (pick?.removed ?? []).filter((k) => !k.startsWith('section:'));
  const flip = (key) => { const next = switched(pick.sections, key); if (!next.length) return tell('Keep at least one part.'); if (wide === key) setWide(''); put(`s${key}`, { sections: next }); };
  const drop = (row) => put(`r${row.key}`, { remove: [row.key] }, false, 'Left out', { restore: [row.key] });
  const write = () => { setWords({ reason: pick.reason ?? '', questions: pick.questions.length ? pick.questions : [''], day: pick.appointmentDate ?? '' }); open('words'); };
  const keepWords = () => { const questions = words.questions.map((q) => q.trim()).filter(Boolean), sections = switched(pick.sections.filter((k) => k !== 'HER_WORDS'), 'HER_WORDS'); put('save', { reason: words.reason.trim() || null, questions, appointmentDate: words.day || null, ...(questions.length || words.reason.trim() ? { sections } : {}) }, true); };
  const setQ = (i, text) => { setErr(''); setWords((w) => ({ ...w, questions: w.questions.map((q, j) => (j === i ? text : q)) })); };

  const make = () => run('make', async () => {
    let got = await api('POST', `/reports/${draft.id}/approve`, { modelHash: draft.modelHash, expectedVersion: draft.version });
    const hash = draft.modelHash;
    for (let i = 0; i < 80 && ['APPROVED', 'RENDERING'].includes(got.status) && sp.live.current; i += 1) { await sleep(i < 10 ? 300 : 700); got = await api('GET', `/reports/${draft.id}`); }
    if (!sp.live.current) return;
    if (got.status === 'FAILED') { setDraft({ ...draft, status: 'FAILED', failureCode: got.failureCode }); return; }
    const now = await api('GET', '/reports'); if (!sp.live.current) return;
    setList(now); alone.current = false; setDraft(null); setWide(''); top();
    const done = now.reports.find((r) => r.modelHash === hash); if (done && got.status === 'READY') open('see', { path: `/reports/artefacts/${done.id}/download`, name: forName(done.purpose), id: done.id, done }); else tell('It is still being made. It will be in your list in a moment.');
  });
  /** A summary that could not be made cannot be changed any more, so the same choices start a new one. */
  const again = () => run('again', async () => { const { purpose, sections, range, language, includeIdentity, includeLoss, reason, questions, appointmentDate, removed } = pick; let got = await sp.once('/reports', { purpose, sections, ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}), language, includeIdentity, includeLoss, ...(reason ? { reason } : {}), questions, ...(appointmentDate ? { appointmentDate } : {}) }); if (removed.length || !range.from) got = await api('PUT', `/reports/${got.id}`, { expectedVersion: got.version, from: range.from, remove: removed }); api('DELETE', `/reports/${draft.id}`).catch(() => {}); if (sp.live.current) { fresh.current = false; setDraft(got); top(); } });
  const discard = () => run('drop', async () => { await api('DELETE', one.done ? `/reports/artefacts/${one.done.id}` : `/reports/${one.id}`); if (!sp.live.current) return; setList((l) => ({ drafts: l.drafts.filter((d) => d.id !== one.id), reports: l.reports.filter((r) => r.id !== one.done?.id) })); shut(true); if (draft) { alone.current = false; setDraft(null); load(true); } tell('Deleted'); }, true);

  const chev = <Icon d={RIGHT} size={20} width={2} />, wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const home = () => <>
    <div className="yum"><h2 className="fph">What is it for?</h2><p className="cdo">FEMME gathers what you recorded. You see every line, and leave out what you like, before anything is made.</p>
      <ul className="yul">{purposesFor(stage).map((p) => <li key={p.key}><button disabled={wait} onClick={() => begin(p.key)}><span><b>{p.name}</b><span className="s">{busy === `new${p.key}` ? 'Gathering your records…' : p.about}</span></span>{chev}</button></li>)}</ul></div>
    <div className="wkr">
      <section aria-label="Ready to show"><h2>Ready to show</h2>{list.reports.length ? <ul className="drf">{list.reports.map((r) => <li key={r.id}><button onClick={() => open('see', { path: `/reports/artefacts/${r.id}/download`, name: forName(r.purpose), id: r.id, done: r })}><span className="dri" aria-hidden="true">PDF</span><span><b>{forName(r.purpose)}</b><span className="s">Made on {dayYear(r.generatedAt)}. {pages(r)}</span></span></button><button className="bge" aria-label={`Delete: ${forName(r.purpose)}, made on ${dayYear(r.generatedAt)}`} onClick={() => open('drop', { done: r, name: forName(r.purpose) })}><Icon d={X} size={20} width={2} /></button></li>)}</ul> : <p className="cdo">Nothing yet. Your finished summaries stay here, exactly as you made them.</p>}</section>
      {list.drafts.length ? <section aria-label="Not finished"><h2>Not finished</h2><ul className="drf">{list.drafts.map((d) => <li key={d.id}><button disabled={wait} onClick={() => goOn(d.id)}><span><b>{forName(d.purpose)}</b><span className="s">{d.status === 'FAILED' ? 'The PDF could not be made' : `Kept until ${say.date(dayOf(d.expiresAt))}`}</span></span>{chev}</button><button className="bge" aria-label={`Delete: ${forName(d.purpose)}, not finished`} onClick={() => open('drop', { id: d.id, name: forName(d.purpose) })}><Icon d={X} size={20} width={2} /></button></li>)}</ul></section> : null}
      <p className="foot">Only you can see these. FEMME sends nothing to anyone.</p></div></>;

  const bars = (c) => { const most = Math.max(...c.points.map((p) => p.value), 1), few = c.points.slice(-12), label = (l) => { const m = /^(?:20)?(\d{2})-(\d{2})/.exec(l); return m ? say.short(`20${m[1]}-${m[2]}-01`) : l; }; return <figure className="drb"><figcaption>{chartName(c)}</figcaption><div role="img" aria-label={few.map((p) => `${label(p.label)}: ${p.value}`).join(', ')}>{few.map((p, i) => <span key={p.label}><b>{p.value}</b><i style={{ height: `${Math.max(2, (p.value / most) * 74)}px` }} /><em>{i % 2 && few.length > 7 ? '' : label(p.label)}</em></span>)}</div></figure>; };
  const part = (key) => {
    const on = pick.sections.includes(key), p = shown[key] ?? { rows: [], count: 0, more: 0, notes: [], chart: null }, opened = wide === key, rows = opened ? p.rows.slice(0, all ? p.rows.length : MOST) : [], name = PARTS[key][0];
    return <li key={key} className={on ? '' : 'no'}><div><button className="drn" aria-expanded={opened} disabled={!on || (!p.rows.length && !p.notes.length)} onClick={() => { setAll(false); setWide(opened ? '' : key); }}><span><b>{name}</b><span className="s">{busy === `s${key}` ? 'One moment…' : on ? countWords(key, p) : 'Left out'}</span></span>{on && p.rows.length ? <Icon d={DOWN} size={20} width={2} /> : null}</button><button className="drs" role="switch" aria-checked={on} aria-label={name} disabled={wait} onClick={() => flip(key)}><span className="sk" aria-hidden="true" /></button></div>
      {opened ? <>{p.chart ? bars(p.chart) : null}{p.notes.map((n) => <p className="cdo s" key={n}>{n}</p>)}<ul className="drr">{rows.map((r) => <li key={r.key}><span><b>{r.a}</b>{r.b ? <span className="s">{r.b}</span> : null}</span><button aria-label={`Leave out: ${[r.a, r.b].filter(Boolean).join(', ')}`} disabled={wait} onClick={() => drop(r)}><Icon d={X} size={18} width={2} /></button></li>)}</ul>{p.rows.length > rows.length ? <button className="txt" onClick={() => setAll(true)}>Show all {p.rows.length}</button> : null}{p.more ? <p className="foot">{many(p.more, 'older entry', 'older entries')} {p.more === 1 ? 'does' : 'do'} not fit. The PDF says so.</p> : null}</> : null}</li>;
  };
  const span = pick ? spanOf(pick.range.from, today) : '', model = draft?.preview, said = pick ? [pick.reason, ...pick.questions].filter(Boolean) : [];
  const page = () => (draft.status === 'FAILED' || !model ? <section className="whole" role="alert"><h2>The PDF wasn’t made</h2><p style={{ margin: '8px 0 14px' }}>{why(draft.failureCode)}</p><div className="two"><button className="go" disabled={wait} onClick={again}>Change it and try again</button></div>{wrong}</section> : <>
    <div className="yum"><section className="drp" aria-label="Your summary"><div><p className="drt">{forName(draft.purpose)}</p><p className="s">{pick.includeIdentity ? [model.identity?.name, model.identity?.dateOfBirth && `born ${dayYear(model.identity.dateOfBirth)}`].filter(Boolean).join(', ') || 'No name in your profile yet' : 'Without your name'}</p><p className="s">{covers(pick.range)}{pick.appointmentDate ? `. For ${say.long(pick.appointmentDate)}` : ''}</p>
      {said.length ? <ul>{said.map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="drq">Nothing in your own words yet.</p>}<button className="txt" onClick={write}>{said.length ? 'Change my words' : 'Add my questions'}</button></div></section>
      <div className="chips" role="group" aria-label="How far back?">{SPANS.map(([k, n]) => <button key={k} className="chip" aria-pressed={span === k} disabled={wait} onClick={() => span !== k && put(`t${k}`, { from: fromOf(k, today) })}>{n}</button>)}</div>
      <div className="two"><button className="go" disabled={wait} onClick={make}>{busy === 'make' ? 'Making your PDF…' : 'Make the PDF'}</button><button className="ln" disabled={wait} onClick={() => open('see', { path: `/reports/${draft.id}/preview.pdf?v=${draft.version}`, name: 'A first look' })}>See it first</button></div><p className="foot">These are your own entries. No doctor has checked them, and FEMME sends them to no one.</p></div>
    <div className="wkr"><section aria-label="What goes in"><h2>What goes in</h2><ul className="drl">{parts.map(part)}</ul>
      {left.length ? <p className="drx"><span>{many(left.length, 'line')} left out</span><button className="txt" disabled={wait} onClick={() => put('back', { restore: left }, false, 'Put back')}>Put {left.length === 1 ? 'it' : 'them'} back</button></p> : null}</section>
      <section aria-label="More choices"><h2>More choices</h2><button className="sws" role="switch" aria-checked={pick.includeIdentity} disabled={wait} onClick={() => put('id', { includeIdentity: !pick.includeIdentity })}><span><b>My name and birthday</b><span className="s">So the doctor knows whose it is</span></span><span className="sk" aria-hidden="true" /></button>
        <button className="sws" role="switch" aria-checked={pick.includeLoss} disabled={wait} onClick={() => put('loss', { includeLoss: !pick.includeLoss })}><span><b>Pregnancies that ended</b><span className="s">Only if you want the doctor to read about them here</span></span><span className="sk" aria-hidden="true" /></button>
        <p className="drg" id="dr-lang">Headings of the PDF in</p><div className="chips" role="group" aria-labelledby="dr-lang">{LANGS.map(([k, n]) => <button key={k} className="chip" lang={k} aria-pressed={pick.language === k} disabled={wait} onClick={() => pick.language !== k && put(`l${k}`, { language: k })}>{n}</button>)}</div>
        <button className="txt dre" onClick={() => open('drop', { id: draft.id, name: forName(draft.purpose) })}>Delete this summary</button></section></div></>);

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'see') return <><SeeFile path={one.path} mime={PDF} name={one.name} onSignedOut={onSignedOut} />{one.done ? null : <p className="foot">It says “draft” until you make the PDF.</p>}</>;
    if (sheet === 'drop') return <><p className="cdo">{one.done ? `The PDF “${one.name}” of ${dayYear(one.done.generatedAt)} goes. This can’t be undone.` : `“${one.name}” goes, with the words you wrote for it.`} Your records stay as they are.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={discard}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => shut()}>Keep it</button></div></>;
    if (sheet === 'words') return <><label className="cdf">Why are you going?<textarea className="inp" rows={2} maxLength={2000} value={words.reason} onChange={(e) => { setErr(''); setWords({ ...words, reason: e.target.value }); }} /></label>
      <p className="drg">What do you want to ask?</p>{words.questions.map((q, i) => <label className="cdf drw" key={i}><span className="vh">Question {i + 1}</span><textarea className="inp" rows={2} maxLength={300} value={q} onChange={(e) => setQ(i, e.target.value)} /></label>)}
      <div className="chips" role="group" aria-label="Questions to start from">{STARTS.filter((q) => !words.questions.includes(q)).map((q) => <button key={q} className="chip" disabled={words.questions.length >= 10 && !words.questions.includes('')} onClick={() => setWords((w) => { const at = w.questions.findIndex((x) => !x.trim()); return { ...w, questions: at < 0 ? [...w.questions, q] : w.questions.map((x, j) => (j === at ? q : x)) }; })}>{q}</button>)}</div>
      {words.questions.length < 10 ? <button className="txt" onClick={() => setWords({ ...words, questions: [...words.questions, ''] })}>Another question</button> : null}
      <label className="cdf">Day of the visit<input className="inp" type="date" value={words.day} onChange={(e) => setWords({ ...words, day: e.target.value })} /></label>{wrong}<div className="two"><button className="go" disabled={wait} onClick={keepWords}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
    return null;
  };
  return <Space sp={sp} root="yu1 dr1" name="Doctor summary" night={night} ready={failed ? 'failed' : list ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening={start ? 'Gathering your records' : 'Opening your summaries'} titles={{ see: one?.name ?? '', drop: 'Delete this summary?', words: 'In your own words' }} inside={inside}>{list ? (draft ? page() : home()) : null}</Space>;
}
