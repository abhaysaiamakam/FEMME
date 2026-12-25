'use client';
import { useEffect, useRef, useState } from 'react';

import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { changesOf, daysOffered, doubtsOf, endOf, fileName, flagWords, formOf, formProblem, longDay, markOf, offerWords, rangeWords, readingOf, resultForm, typeName, unclearWords, valueWords } from '../lib/documents.js';
import SeeFile from './SeeFile.jsx';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, useSpace } from './space.jsx';

const LABS = '/health/laboratory-results', FIELDS = [['testName', 'Name of the test', 255], ['value', 'Value', 255], ['unit', 'Unit', 100], ['referenceRange', 'Range printed beside it', 255]];

/** One value at a time, beside the line it was printed on. Only her yes makes it a result, and there is no "yes to all". */
export default function CheckValues({ id, today, night, covered, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [at, setAt] = useState(''), [form, setForm] = useState(null), [sure, setSure] = useState(false), [day, setDay] = useState(''), [asked, setAsked] = useState(false), [own, setOwn] = useState('');
  const [wide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 960), turnNo = useRef(0), top = useRef(null), moved = useRef(false);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [doc, read, all] = await Promise.all([api('GET', `/health/documents/${id}`), api('GET', `/health/documents/${id}/observations`), api('GET', LABS)]);
      if (!sp.live.current || me !== turnNo.current) return;
      const labs = all.filter((r) => r.sourceDocumentId === id), known = labs.find((r) => r.collectedOn?.precision === 'DAY')?.collectedOn.value ?? '';
      setData({ doc, read, labs }); if (known) setDay((d) => d || known);
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp: 0, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, changed, open, shut, setErr, busy, wait, err, sheet } = sp;
  const doc = data?.doc, list = data?.read.observations ?? [], labs = data?.labs ?? [], left = list.filter((o) => o.reviewStatus === 'PENDING_REVIEW'), now = left.find((o) => o.id === at) ?? left[0] ?? null, end = endOf(list);
  const offers = daysOffered(data?.read.dateSuggestions, doc), step = !data ? '' : !left.length ? 'end' : !day && !asked ? 'day' : 'value', undated = labs.filter((r) => !r.collectedOn?.value);
  // after each answer the next question is read out and shown from its top
  useEffect(() => { if (!moved.current) return; moved.current = false; top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView?.({ block: 'nearest' }); }, [now?.id, step]);

  // ---- what she can do
  const fresh = () => { setForm(null); setSure(false); setErr(''); };
  const date = async (result, value) => api('PATCH', `${LABS}/${result.id}`, { collectedOn: { value, precision: 'DAY' }, expectedRevision: result.revision });
  const dateAll = async (value, some) => { for (const r of some) { const got = await date(r, value); if (sp.live.current) setData((d) => ({ ...d, labs: d.labs.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); } };
  /** The day the sample was taken: hers to say. It goes on every result of this paper that she keeps. */
  const choose = (o) => {
    if (o.day > today) return setErr('That date has not come yet.');
    run('day', async () => {
      if (o.kind && doc.documentOn?.value !== o.day) { const got = await quiet(api('POST', `/health/documents/${id}/date-suggestions/accept`, { kind: o.kind, date: o.day })); if (got && sp.live.current) setData((d) => ({ ...d, doc: { ...d.doc, ...got } })); }
      await dateAll(o.day, step === 'end' ? labs : undated);
      if (!sp.live.current) return;
      moved.current = !sheet; setDay(o.day); setAsked(true); setOwn(''); changed(); if (sheet) { shut(true); tell('The date is saved'); }
    }, true);
  };
  const answer = (action, more = {}) => run(action, async () => {
    const o = now, got = await api('POST', `/health/documents/${id}/observations/${o.id}/review`, { action, ...more });
    if (!sp.live.current) return;
    const kept = action === 'REJECTED' ? null : { ...o.original, ...more };
    let result = null;
    // the value is safe already; a date that did not go through is offered again at the end
    if (got.laboratoryResultId) { try { result = await api('GET', `${LABS}/${got.laboratoryResultId}`); if (day) result = { ...result, ...(await date(result, day)) }; } catch (error) { if (error.status === 401) throw error; } }
    if (!sp.live.current) return;
    moved.current = true; fresh(); changed();
    setData((d) => ({ ...d, labs: result ? [...d.labs, result] : d.labs, read: { ...d.read, observations: d.read.observations.map((x) => (x.id === o.id ? { ...x, reviewStatus: got.reviewStatus, reviewed: kept ?? { testName: null }, laboratoryResult: { id: got.laboratoryResultId, state: got.laboratoryResultId ? 'PRESENT' : 'NOT_PROMOTED' } } : x)) } }));
    if (got.laboratoryResultId && !result) load(true);
  }, true);
  const fix = () => { const bad = formProblem(form); if (bad) return setErr(bad); const more = changesOf(now.original, form); answer(Object.keys(more).length ? 'CORRECTED' : 'CONFIRMED', more); };
  const result = labs.find((r) => r.id === sp.one) ?? null;
  const mend = () => {
    const bad = formProblem(form); if (bad) return setErr(bad);
    const more = changesOf({ ...resultForm(result) }, form); if (!Object.keys(more).length) return shut();
    run('mend', async () => { const got = await api('PATCH', `${LABS}/${result.id}`, { ...more, expectedRevision: result.revision }); if (!sp.live.current) return; setData((d) => ({ ...d, labs: d.labs.map((x) => (x.id === got.id ? { ...x, ...got } : x)) })); shut(true); changed(); tell('Changed'); }, true);
  };
  const drop = () => run('drop', async () => { const was = result.id; await api('DELETE', `${LABS}/${was}`); if (!sp.live.current) return; setData((d) => ({ ...d, labs: d.labs.filter((x) => x.id !== was) })); shut(true); setSure(false); changed(); tell('Removed from your results'); }, true);

  // ---- the parts
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, fields = <div className="ckf">{FIELDS.map(([k, n, most]) => <label className="cdf" key={k}>{n}<input className="inp" maxLength={most} value={form?.[k] ?? ''} autoComplete="off" onChange={(e) => { setErr(''); setForm({ ...form, [k]: e.target.value }); }} /></label>)}</div>;
  const days = (list2) => <><div className="ckd">{list2.map((o) => <button key={o.day} disabled={wait} aria-pressed={day === o.day} onClick={() => choose(o)}><b>{longDay(o.day)}</b><span>{offerWords(o)}</span></button>)}</div><label className="cdf">{list2.length ? 'Another day' : 'The day'}<input className="inp" type="date" max={today} value={own} onChange={(e) => { setErr(''); setOwn(e.target.value); }} /></label></>;
  const saveOwn = own ? <button className="go" disabled={wait} onClick={() => choose({ day: own, kind: '' })}>Use this day</button> : null, whole = wide ? null : <button className="txt ckw" onClick={() => open('see')}>See the whole paper</button>;
  const dots = <div className="ckp"><p>{many(left.length, 'value')} left to check</p><div role="group" aria-label="Go to a value">{list.map((o, i) => { const open1 = o.reviewStatus === 'PENDING_REVIEW', state = open1 ? 'not checked yet' : o.reviewStatus === 'REJECTED' ? 'left out' : 'checked'; return <button key={o.id} className={open1 ? '' : o.reviewStatus === 'REJECTED' ? 'x' : 'k'} aria-current={now?.id === o.id ? 'step' : undefined} disabled={!open1 || wait} aria-label={`${i + 1}, ${readingOf(o).testName}, ${state}`} onClick={() => { fresh(); setAt(o.id); }}><i /></button>; })}</div></div>;
  const asking = () => <section className="ckc"><h2 tabIndex={-1} ref={top}>When was the sample taken?</h2><p className="foot">The date goes on every result from this paper, so they line up over time.{unclearWords(offers) ? ` ${unclearWords(offers)}` : ''}</p>{days(offers)}{wrong}<div className="two">{saveOwn}<button className="ln" disabled={wait} onClick={() => { moved.current = true; setErr(''); setAsked(true); }}>I don’t know</button></div>{whole}</section>;
  const value = () => {
    const o = now, r = o.original, [a, b, c] = markOf(r.evidence, r), doubt = doubtsOf(o.reading), flag = flagWords(r);
    return <section className="ckc">{dots}
      <div className="ckl"><span>As printed{data.read.pageCount > 1 ? `, page ${o.sourcePage}` : ''}</span><p>{a}{b ? <mark>{b}</mark> : null}{c.replace(/(\d) ([-–]) (\d)/g, '$1\u00a0$2\u00a0$3')}</p></div>
      {form ? <><h2 tabIndex={-1} ref={top}>What does the paper say?</h2>{fields}{wrong}<div className="two"><button className="go" disabled={wait} onClick={fix}>{busy ? 'Saving…' : 'Save what I wrote'}</button><button className="ln" disabled={wait} onClick={fresh}>Go back</button></div></>
        : <><div className="ckr"><p className="s">FEMME read</p><h2 tabIndex={-1} ref={top}>{r.testName}</h2><p className="ckv">{r.value}{r.unit ? <small>{r.unit}</small> : null}</p><p className="s">{rangeWords(r)}.{flag ? ` ${flag}.` : ''}</p>{doubt ? <p className="ckt">{doubt}</p> : null}</div>
          {sure ? <div className="ban"><b>Leave this one out?</b>It will not be a result, and this paper will not ask again. The paper itself is kept.{wrong}<div className="two"><button className="ln" disabled={wait} onClick={() => answer('REJECTED')}>{busy === 'REJECTED' ? 'Saving…' : 'Leave it out'}</button><button className="ln" disabled={wait} onClick={fresh}>Go back</button></div></div>
            : <>{wrong}<div className="cka"><button className="go" disabled={wait} onClick={() => answer('CONFIRMED')}>{busy === 'CONFIRMED' ? 'Saving…' : 'Yes, it matches'}</button><button className="ln" disabled={wait} onClick={() => { setErr(''); setForm(formOf(r)); }}>Fix it</button><button className="ln" disabled={wait} onClick={() => { setErr(''); setSure(true); }}>Not a result</button></div></>}{whole}</>}
    </section>;
  };
  const done = () => {
    return <section className="ckc"><h2 className="ckh" tabIndex={-1} ref={top}>{!list.length ? 'No test results in this one' : end.kept ? `${many(end.kept, 'result')} checked by you` : 'Nothing was kept from this paper'}</h2>
      <p className="foot">{!list.length ? 'FEMME looked and found none. The file is kept.' : [end.fixed ? `${end.fixed} you fixed` : '', end.out ? `${end.out} left out` : ''].filter(Boolean).join(', ').concat(end.fixed || end.out ? '.' : 'They are in your records now.')}</p>
      {labs.length ? undated.length ? <div className="ban"><b>{many(undated.length, 'result')} {undated.length === 1 ? 'has' : 'have'} no date yet</b>Without one, {undated.length === 1 ? 'it cannot' : 'they cannot'} be placed in time.<div className="two">{day ? <button className="ln" disabled={wait} onClick={() => choose({ day, kind: '' })}>Use {longDay(day)}</button> : <button className="ln" onClick={() => { setOwn(''); open('day'); }}>Add the date</button>}</div></div> : <div className="cdl ckq"><button onClick={() => { setOwn(''); open('day'); }}><span><span className="s">Sample taken</span><b>{day ? longDay(day) : 'Different days'}</b></span><span className="rt1">Change</span></button></div> : null}
      <ul className="cdl ckz">{list.map((o) => { const lab = labs.find((r) => r.id === o.laboratoryResult.id), r = lab ? resultForm(lab) : readingOf(o), out = o.reviewStatus === 'REJECTED'; return <li key={o.id}>{lab ? <button onClick={() => { setForm(resultForm(lab)); setSure(false); open('fix', lab.id); }}><Icon d={TICK} size={22} width={2.2} /><span className="dct"><b>{r.testName}</b><span className="s">{rangeWords(r, 'Printed range')}</span></span><span className="ckn">{valueWords(r)}</span><Icon d={RIGHT} size={18} /></button> : <p><span className="dct"><b>{r.testName}</b><span className="s">{out ? 'Left out' : 'No longer in your results'}</span></span><span className="ckn">{valueWords(r)}</span></p>}</li>; })}</ul>
      <p className="foot">FEMME does not say what a value means for you. Ask your doctor.</p>{wrong}<div className="two"><button className="go" onClick={() => sp.go()}>Done</button></div>{whole}</section>;
  };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'see') return <SeeFile id={doc.id} mime={doc.mimeType} name={fileName(doc)} onSignedOut={onSignedOut} />;
    if (sheet === 'day') return <>{days(offers)}{wrong}{saveOwn ? <div className="two">{saveOwn}</div> : null}</>;
    if (sheet === 'fix' && result) return <>{fields}{wrong}{sure ? <div className="ban dcg"><b>Remove this result?</b>It leaves your records for good. The paper is kept.<div className="two"><button className="ln" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Removing…' : 'Remove it'}</button><button className="ln" disabled={wait} onClick={() => setSure(false)}>Keep it</button></div></div> : <div className="two"><button className="go" disabled={wait} onClick={mend}>{busy === 'mend' ? 'Saving…' : 'Save'}</button><button className="ln" disabled={wait} onClick={() => { setErr(''); setSure(true); }}>Remove</button></div>}</>;
    return null;
  };
  return (
    <Space sp={sp} root="dc1 ck1" name={step === 'end' ? typeName(doc?.type) : 'Check the values'} night={night} opening="Opening what FEMME read" ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={{ see: doc ? fileName(doc) : '', day: 'When was the sample taken?', fix: 'Change this result' }} inside={inside}>
      {data ? <>{step === 'day' ? asking() : step === 'value' ? value() : done()}{wide ? <aside className="ckx" aria-label="The paper"><SeeFile id={doc.id} mime={doc.mimeType} name={fileName(doc)} onSignedOut={onSignedOut} /></aside> : null}</> : null}
    </Space>
  );
}
