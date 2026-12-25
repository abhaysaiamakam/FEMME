'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/documents.css';
import '../app/labs.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { fileName } from '../lib/documents.js';
import { PLACE, bandsOf, betweenWords, datesOf, lineOf, offersFor, printedLine, resultSaid, rowWords, rulerOf, spotsOf, unknownOf } from '../lib/labs.js';
import CheckValues from './CheckValues.jsx';
import SeeFile from './SeeFile.jsx';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const LAB = '/health/laboratory-results', up = (t) => t.replace(/^./, (c) => c.toUpperCase());
const Ruler = ({ p }) => { const r = rulerOf(p); return r ? <span className="lbr" aria-hidden="true"><i style={{ left: `${r.l}%`, width: `${r.r - r.l}%` }} /><b style={{ left: `${r.dot}%` }} /></span> : <span className="lbr no" aria-hidden="true" />; };

/** Lab trends: each test over time, every value beside the range its own report printed. What a value means is for her doctor to say. */
export default function Labs({ today, night, covered, stamp, onDocs, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [test, setTest] = useState(''), [spot, setSpot] = useState(''), [check, setCheck] = useState(''), [typed, setTyped] = useState('');
  const turnNo = useRef(0), top = useRef(null);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [all, { panels }] = await Promise.all([api('GET', LAB), api('GET', `${LAB}/panels`)]), codes = panels.flatMap((g) => g.tests.map((t) => t.code)), got = await Promise.all(codes.map((code) => quiet(api('GET', `${LAB}/series/${code}`))));
      if (!sp.live.current || me !== turnNo.current) return;
      const lines = new Map(codes.map((code, i) => [code, got[i] && lineOf(got[i], today)]));
      setData({ all, lines, groups: panels.map((g) => ({ name: g.display, tests: g.tests.map((t) => lines.get(t.code)).filter((l) => l && (l.all.length || l.undated.length)) })).filter((g) => g.tests.length), missed: got.some((g) => !g) });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered: covered || !!check, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, wait, busy, err, one, sheet } = sp;

  // ---- which test is on show: the one she chose, or the one with the most to see
  const tests = (data?.groups ?? []).flatMap((g) => g.tests), L = tests.find((l) => l.code === test) ?? [...tests].sort((a, b) => b.drawn.length - a.drawn.length)[0] ?? null, unknown = useMemo(() => unknownOf(data?.all ?? []), [data]);
  const spots = L?.drawn.length ? spotsOf(L.drawn) : [], sel = L ? spots.find((p) => p.id === spot) ?? L.all.find((p) => p.id === spot) ?? spots.at(-1) ?? L.all.at(-1) ?? L.undated[0] : null, raw = data?.all.find((r) => r.id === sel?.id), aside = L ? [...L.all.filter((p) => p.apart), ...L.undated] : [];
  const choose = (l) => { setTest(l.code); setSpot(''); setTimeout(() => { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 0); };

  // ---- the report it came from, and a printed name FEMME does not know
  const paper = (id) => { open('see', { id }); api('GET', `/health/documents/${id}`).then((doc) => sp.live.current && sp.setOne({ id, doc }), (error) => { if (!sp.lost(error)) setErr(error.status === 404 ? 'You removed this report. The result stays in your records.' : sp.words(error, 'That didn’t open.')); }); };
  const naming = async (u) => { setTyped(''); open('name', { u }); try { const terms = []; const got = await api('GET', '/health/vocabularies/laboratory-test?limit=100'); terms.push(...got.terms.filter((t) => t.status === 'ACTIVE')); if (sp.live.current) sp.setOne({ u, terms }); } catch (error) { if (!sp.lost(error)) setErr(sp.words(error, 'That didn’t open.')); } };
  /** Every result with this printed name is put with the test she says it is. The report’s own words stay. */
  const put = async (list, code) => { for (const r of list) await api('PUT', `${LAB}/${r.id}/test`, { code, expectedRevision: r.revision }); };
  const name = (code) => run('name', async () => {
    const ids = one.u.list.map((r) => r.id);
    try { await put(one.u.list, code); } catch (error) { load(true); throw error; }
    if (!sp.live.current) return;
    shut(true); changed(); await load(true); if (code) { setTest(code); setSpot(''); }
    tell(code ? `Put with ${one.terms.find((t) => t.code === code).display.replace(/\s*\(.*\)$/, '')}` : 'Kept as printed. FEMME will not ask again.', undone(async () => { const now = await api('GET', LAB); await put(now.filter((r) => ids.includes(r.id)), null); await load(true); }));
  }, true);

  // ---- the page
  const chart = () => (
    <div className="lbx" role="group" aria-label={`${L.short} over time`}>
      <div className="lbc">
        {bandsOf(spots).map((b) => <span key={b.key} className="lbb" aria-hidden="true" style={{ left: `${b.l}%`, width: `${b.w}%`, bottom: `${b.b}%`, height: `${b.h}%` }}>{b.top === null ? null : <em>{b.top}</em>}{b.low === null ? null : <em>{b.low}</em>}</span>)}
        {spots.length > 1 ? <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={spots.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${100 - p.b}`).join('')} vectorEffect="non-scaling-stroke" /></svg> : null}
        {spots.map((p, i) => <button key={p.id} className="lbp" style={{ left: `${p.x}%`, bottom: `${p.b}%` }} aria-pressed={sel.id === p.id} aria-label={`${up(p.when)}: ${p.said}. ${PLACE[p.place] ?? printedLine(p)}`} onClick={() => setSpot(p.id)}><i />{spots.length < 8 || sel.id === p.id || !i || i === spots.length - 1 ? <b className={p.b > 84 ? 'u' : ''}>{p.value}</b> : null}</button>)}
      </div>
      <div className="lbd" aria-hidden="true">{datesOf(spots).map((d) => <span key={d.id} style={{ left: `${d.x}%` }}>{d.day}<small>{d.year}</small></span>)}</div>
      {spots.some((p) => p.ends) ? <p className="pck"><span><i className="d" />Your result</span><span><i className="lbk" />Range printed on the report</span></p> : null}
    </div>
  );
  const hero = () => (
    <section className="lbh" aria-label={L.name}>
      <h2 tabIndex={-1} ref={top}>{L.short}</h2>{L.name !== L.short ? <p className="s lbn">{up(/\((.*)\)/.exec(L.name)?.[1] ?? '')}{L.unit ? `, in ${L.unit}` : ''}</p> : L.unit ? <p className="s lbn">In {L.unit}</p> : null}
      {spots.length ? chart() : null}
      <div className="lbs" aria-live="polite"><p className="lbv">{sel.value}<small>{sel.unit}</small></p><p><b>{up(sel.when)}</b><span>{PLACE[sel.place] ? `${PLACE[sel.place]}: ${sel.printed}` : sel.printed ? `The report printed: ${sel.printed}` : 'That report printed no range'}.</span>{sel.apart ? <span>{sel.apart}</span> : null}{sel.flag ? <span>The lab printed “{sel.flag}” beside it.</span> : null}</p></div>
      <div className="lba">{sel.doc ? <><button className="ln" onClick={() => paper(sel.doc)}>See the report</button><button className="txt" onClick={() => setCheck(sel.doc)}>Fix or remove it</button></> : null}{raw?.testMapping === 'CHOSEN' ? <button className="txt" onClick={() => naming({ name: raw.testName, list: data.all.filter((r) => r.testMapping === 'CHOSEN' && r.testCode === L.code && r.testName === raw.testName) })}>Not {L.short}?</button> : null}</div>
      {spots.length ? <p className="foot">{betweenWords(L)}</p> : null}
      {aside.length ? <><h3>Not on the picture</h3><ul className="lbo">{aside.map((p) => <li key={p.id}><button aria-pressed={sel.id === p.id} onClick={() => setSpot(p.id)}><span><b>{p.said}</b><span className="s">{up(p.when)}. {p.apart || 'Its day is not known.'}</span></span></button></li>)}</ul></> : null}
    </section>
  );
  const list = () => (
    <div className="lbl">
      {data.missed ? <p className="foot">Some tests could not be read just now. <button className="txt" onClick={() => load()}>Try again</button></p> : null}
      {data.groups.map((g) => <section className="pcs" key={g.name}><h2>{g.name}</h2><ul className="lbw">{g.tests.map((l) => { const p = l.all.at(-1) ?? l.undated[0], n = l.all.length + l.undated.length; return <li key={l.code}><button aria-pressed={L.code === l.code} onClick={() => choose(l)}><span className="lbt"><b>{l.short}</b><span className="s">{rowWords(p)}</span></span><span className="lbz"><b>{p.said}</b><span className="s">{many(n, 'result')}</span></span><Ruler p={p} /></button></li>; })}</ul></section>)}
      {unknown.length ? <section className="pcs"><h2>Names FEMME does not know</h2><p className="foot">Your reports print these in their own way. Tell FEMME which test each one is, and it can join the others.</p><ul className="cdl">{unknown.map((u) => <li key={u.name}><button onClick={() => naming(u)}><span><b>{u.name}</b><span className="s">{u.list.length > 1 ? `${many(u.list.length, 'result')}, last: ` : ''}{resultSaid(u.list[0])}{u.asked ? '. Kept as printed' : ''}</span></span>{u.asked ? <Icon d={RIGHT} size={20} /> : <span className="rt lbq">Choose</span>}</button></li>)}</ul></section> : null}
      <section className="pcs"><button className="add1" onClick={onDocs}>Add another report</button><p className="foot">FEMME shows each value as its report printed it. Labs use different ranges, and being inside or outside one is not a diagnosis. Ask your doctor what it means for you.</p></section>
    </div>
  );
  const page = L ? <><div className="lbm">{hero()}</div>{list()}</> : unknown.length ? <div className="whole">{list()}</div> : (
    <section className="pcs lbe"><svg viewBox="0 0 260 120" aria-hidden="true"><rect x="10" y="38" width="240" height="46" rx="14" /><path d="M36 74 92 50l52 18 72-26" /><circle cx="36" cy="74" r="8" /><circle cx="92" cy="50" r="8" /><circle cx="144" cy="68" r="8" /><circle cx="216" cy="42" r="8" /></svg><h2>See your results over time</h2><p className="cdo">Add a blood test or another lab report. Once you have checked its values, each test gets its own line here, beside the range your lab printed.</p><button className="add1" onClick={onDocs}>Add a report</button></section>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, opening = wrong ?? <p className="cdo" role="status">Opening…</p>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'see') return one?.doc ? <SeeFile id={one.doc.id} mime={one.doc.mimeType} name={fileName(one.doc)} onSignedOut={onSignedOut} /> : opening;
    if (!one?.terms) return opening;
    const offers = offersFor(one.u.name, one.terms, typed);
    return <><p className="cdo">Your report says “{one.u.name}”, {resultSaid(one.u.list[0])}. Choose the same test only if you are sure. The report’s own words are kept.</p>
      <label className="cdf">Find a test<input className="inp" value={typed} maxLength={60} placeholder="Glucose, iron, TSH" onChange={(e) => { setErr(''); setTyped(e.target.value); }} /></label>
      {offers.length ? <ul className="cdl lbf">{offers.slice(0, 20).map((t) => <li key={t.code}><button disabled={wait} onClick={() => name(t.code)}><span><b>{t.display}</b></span></button></li>)}</ul> : <p className="cdo s">{typed.trim() ? 'FEMME knows no test with that name.' : 'Type a part of its name.'}</p>}
      {wrong}{busy === 'name' ? <p className="cdo s" role="status">Saving…</p> : null}{one.u.list.some((r) => r.testMapping !== 'DECLINED') ? <div className="two"><button className="ln" disabled={wait} onClick={() => name(null)}>None of these, keep it as printed</button></div> : null}</>;
  };
  return (
    <>
      <Space sp={sp} root="dc1 lt1" name="Lab results" night={night} opening="Opening your results" ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={{ see: 'The report', name: 'Which test is this?' }} inside={inside}>{data ? page : null}</Space>
      {check ? <CheckValues id={check} today={today} night={night} covered={covered} onLog={onLog} onChanged={onChanged} onClose={(next) => { if (!sp.live.current) return; setCheck(''); load(true); if (next) sp.go(next); else setTimeout(() => sp.head.current?.focus({ preventScroll: true }), 0); }} onSignedOut={onSignedOut} /> : null}
    </>
  );
}
