'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/documents.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { ACCEPT, STAGES, TYPES, daysOffered, docWhen, fileName, fileProblem, kindOf, labelFor, longDay, partialWords, pastOf, readingOf, shelvesOf, sizeWords, standing, tagName, toCheck, typeName, unclearWords, valueWords } from '../lib/documents.js';
import { localDay } from '../lib/log.js';
import CheckValues from './CheckValues.jsx';
import SeeFile from './SeeFile.jsx';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, native, useSpace } from './space.jsx';

const DOCS = '/health/documents', WAYS = { type: 'one', label: 'one', visit: 'one', past: 'one', gone: 'one', see: 'one' }, STAY = ['APPOINTMENT', 'PROCEDURE', 'HOSPITAL_ADMISSION'], EVERY = 2500, LONGEST = 60;
const CLIP = 'M7 3.500h7l4 4V20.500H7zM14 3.500v4h4M12.500 17.500v-6M9.800 14l2.700-2.700L15.200 14', CAM = 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 10.200a3.200 3.200 0 1 0 0 6.400 3.200 3.200 0 0 0 0-6.400';

/** A small paper with a hint of what is on it. */
const Paper = ({ type }) => (
  <span className="dpp" aria-hidden="true">{type === 'PRESCRIPTION' ? <b>Rx</b> : <svg viewBox="0 0 32 40" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">{type === 'LAB_REPORT' ? <path d="M7 14h9M22 14h3M7 21h7M22 21h3M7 28h10M22 28h3" /> : type === 'SCAN_REPORT' ? <path d="M16 12 7 27c5 4.500 13 4.500 18 0zM12.500 24c2 1.500 5 1.500 7 0" strokeLinejoin="round" /> : <path d="M7 14h18M7 21h18M7 28h11" />}</svg>}</span>
);

/** Every report, prescription and scan in one place. FEMME reads values only when she lets it, and none counts until she has checked it. */
export default function Documents({ today, night, covered, stamp, start, onConditions, onLabs, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [show, setShow] = useState(''), [check, setCheck] = useState(''), [file, setFile] = useState(null), [form, setForm] = useState(null), [info, setInfo] = useState(null), [words, setWords] = useState(''), [redate, setRedate] = useState('');
  const turnNo = useRef(0), pickFile = useRef(null), pickPhoto = useRef(null), sent = useRef(''), polls = useRef(0), touch = native() || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const all = async () => { const docs = []; let next = ''; for (let i = 0; i < 20; i += 1) { const got = await api('GET', `${DOCS}?limit=100${next ? `&cursor=${next}` : ''}`); docs.push(...got.data); next = got.nextCursor; if (!next) break; } return docs; };
      const [docs, tags, centre, asks] = await Promise.all([all(), quiet(api('GET', '/health/document-tags')), quiet(api('GET', '/consent/centre')), quiet(api('GET', '/health/condition-mentions'))]);
      const reads = Object.fromEntries(await Promise.all(docs.filter((d) => d.status === 'AWAITING_REVIEW').map(async (d) => [d.id, await quiet(api('GET', `${DOCS}/${d.id}/observations`))])));
      if (!sp.live.current || me !== turnNo.current) return;
      setData({ docs, reads, tags: tags?.tags ?? [], permit: centre?.purposes?.find((p) => p.key === 'DOCUMENT_REVIEW') ?? null, asks: asks?.data ?? [] });
      return docs;
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered: covered || !!check, stamp, load, up: WAYS, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setSheet, setErr, busy, wait, err, one, sheet } = sp;
  const docs = data?.docs ?? [], reads = data?.reads ?? {}, permit = data?.permit, allowed = !!permit?.decision.authorised, doc = docs.find((d) => d.id === one) ?? null, reading = docs.some((d) => d.status === 'PROCESSING');
  const put = (got) => setData((d) => ({ ...d, docs: d.docs.map((x) => (x.id === got.id ? { ...x, ...got } : x)) }));

  // ---- while FEMME reads one, look again every few seconds; after a while she is told she can leave
  useEffect(() => {
    if (!reading) { polls.current = 0; return; }
    const t = setInterval(async () => {
      if (document.hidden || polls.current >= LONGEST) return;
      polls.current += 1;
      try {
        for (const d of docs.filter((x) => x.status === 'PROCESSING')) {
          const got = await api('GET', `${DOCS}/${d.id}`);
          if (got.status === 'PROCESSING' || !sp.live.current) continue;
          const read = got.status === 'AWAITING_REVIEW' ? await quiet(api('GET', `${DOCS}/${d.id}/observations`)) : null, asks = await quiet(api('GET', '/health/condition-mentions'));
          if (!sp.live.current) return;
          setData((x) => ({ ...x, docs: x.docs.map((y) => (y.id === got.id ? got : y)), reads: { ...x.reads, [got.id]: read }, asks: asks?.data ?? x.asks }));
          const n = toCheck(read).length; tell(got.status === 'FAILED' ? 'FEMME could not read that one. The file is safe.' : n ? `FEMME read ${many(n, 'value')}. Please check ${n === 1 ? 'it' : 'them'}.` : 'FEMME found no test results in it. The file is kept.');
        }
      } catch (error) { sp.lost(error); }
    }, EVERY);
    return () => clearInterval(t);
  }, [reading, docs]);

  // ---- adding one
  const chosen = (ev) => {
    const got = ev.target.files?.[0]; ev.target.value = '';
    if (!got) return;
    const bad = fileProblem(got);
    if (bad) return tell(bad);
    if (file?.url) URL.revokeObjectURL(file.url);
    const type = kindOf(got); sent.current = crypto.randomUUID();
    setFile({ file: got.type === type ? got : new File([got], got.name, { type }), url: type.startsWith('image/') ? URL.createObjectURL(got) : '' }); setForm({ type: '', read: allowed, day: '' }); open('add');
  };
  useEffect(() => { if (data && start === 'add') document.getElementById('dc-add')?.focus(); }, [!!data]);
  useEffect(() => () => { if (file?.url) URL.revokeObjectURL(file.url); }, [file]);
  const permitted = async () => { if (!allowed) await api('POST', '/consent/grant', { policyId: permit.actions?.grantPolicyId ?? permit.policy.id, accepted: true }); };
  /** Values already read stay, for her to check; nothing more is read. */
  const stop = () => run('stop', async () => { await api('POST', `/consent/${permit.decision.currentDecisionId}/withdraw`); if (!sp.live.current) return; await load(true); tell('FEMME will not read any more files', undone(async () => { await api('POST', '/consent/grant', { policyId: permit.policy.id, accepted: true }); await load(true); })); });
  const save = () => {
    if (!form.type) return setErr('Please say what it is. You can change it later.');
    if (form.day && form.day > today) return setErr('That date has not come yet.');
    run('add', async () => {
      const body = new FormData(); body.set('type', form.type); if (form.day) { body.set('documentOn[value]', form.day); body.set('documentOn[precision]', 'DAY'); } body.set('file', file.file, file.file.name || `photo.${file.file.type.split('/')[1]}`);
      const got = await api('POST', DOCS, body, sent.current);
      let late = '';
      if (form.read) try { await permitted(); await api('POST', `${DOCS}/${got.id}/process`); } catch (error) { if (error.status === 401) throw error; late = ' FEMME could not start reading it. Open it to try again.'; }
      if (!sp.live.current) return;
      shut(true); setShow(''); changed(); await load(true);
      const twin = got.duplicateOf ? docs.find((d) => d.id === got.duplicateOf) : null;
      tell(got.duplicateOf ? `You already had this file${twin ? `, ${docWhen(twin, today, localDay).replace(/^A/, 'a')}` : ''}. Both are kept.${late}` : `Added.${late || (form.read ? ' FEMME is reading it now.' : '')}`, undone(async () => { await api('DELETE', `${DOCS}/${got.id}`); await load(true); }));
    }, true);
  };

  // ---- one document
  const see = (d) => { open('one', d.id); setInfo(null); setRedate(''); more(d); };
  const more = async (d) => { try { const [tags, read] = await Promise.all([quiet(api('GET', `${DOCS}/${d.id}/tags`)), quiet(api('GET', `${DOCS}/${d.id}/observations`))]); if (sp.live.current) setInfo({ id: d.id, tags: tags?.tags ?? [], read }); } catch (error) { sp.lost(error); } };
  const mine = info?.id === doc?.id ? info : null, read = doc ? reads[doc.id] ?? mine?.read : null, stand = doc ? standing(doc, read) : null, offered = daysOffered(read?.dateSuggestions, null), askDay = !!doc && offered.length > 0 && (!doc.documentOn?.value || redate === doc.id);
  const ask = (d) => run('process', async () => { await permitted(); await api('POST', `${DOCS}/${d.id}/process`); if (!sp.live.current) return; shut(true); changed(); await load(true); tell('FEMME is reading it now.'); }, true);
  const setType = (type) => run('type', async () => { const was = doc, got = await api('PATCH', `${DOCS}/${was.id}/type`, { type, expectedType: was.type }); if (!sp.live.current) return; put(got); setSheet('one'); changed(); tell('Changed', undone(async () => put(await api('PATCH', `${DOCS}/${was.id}/type`, { type: was.type, expectedType: type })))); }, true);
  const agree = (yes) => run('type', async () => { const got = yes ? await api('POST', `${DOCS}/${doc.id}/type-suggestion/accept`, { type: doc.typeSuggestion.type }) : await api('DELETE', `${DOCS}/${doc.id}/type-suggestion`); if (!sp.live.current) return; put(got); if (yes) { changed(); tell(`Changed to ${typeName(got.type).toLowerCase()}`); } }, true);
  const setDay = (o) => run('day', async () => { const got = await api('POST', `${DOCS}/${doc.id}/date-suggestions/accept`, { kind: o.kind, date: o.day }); if (!sp.live.current) return; put(got); setRedate(''); changed(); }, true);
  const tagged = async (tags) => { setInfo((i) => ({ ...i, tags })); const all = await quiet(api('GET', '/health/document-tags')); if (all && sp.live.current) setData((d) => ({ ...d, tags: all.tags })); };
  const addTag = (body) => run('tag', async () => { const got = await api('POST', `${DOCS}/${doc.id}/tags`, body); if (!sp.live.current) return; setWords(''); await tagged(got.tags); setSheet('one'); }, true);
  const dropTag = (t) => run('tag', async () => { const id = doc.id, back = t.kind === 'CONDITION' ? { conditionId: t.conditionId } : t.kind === 'LIFE_STAGE' ? { lifeStage: t.lifeStage } : { label: t.label }, got = await api('DELETE', `${DOCS}/${id}/tags/${t.id}`); if (!sp.live.current) return; if (show === t.id) setShow(''); await tagged(got.tags); tell(`${tagName(t)} removed`, undone(async () => tagged((await api('POST', `${DOCS}/${id}/tags`, { kind: t.kind, ...back })).tags))); }, true);
  const link = (id) => run('visit', async () => { put(await api('PATCH', `${DOCS}/${doc.id}/interaction`, { healthEventId: id })); if (!sp.live.current) return; changed(); setSheet('one'); }, true);
  const gone = () => run('gone', async () => { const id = doc.id; await api('DELETE', `${DOCS}/${id}`); if (!sp.live.current) return; shut(true); changed(); setData((d) => ({ ...d, docs: d.docs.filter((x) => x.id !== id) })); tell('Removed for good'); }, true);
  /** Lists a small sheet needs are read when it opens. */
  const [aside, setAside] = useState({}), part = (k, path) => { setErr(''); setSheet(k); setAside((a) => ({ ...a, [k]: null })); api('GET', path).then((got) => sp.live.current && setAside((a) => ({ ...a, [k]: got })), (error) => { if (!sp.lost(error)) setErr(sp.words(error, 'That didn’t open.')); }); };
  const filter = async (t) => { setErr(''); if (show === t.id) return setShow(''); setShow(t.id); try { const got = await api('GET', `${DOCS}?limit=100&tagId=${t.id}`); if (sp.live.current) setData((d) => ({ ...d, tagged: { ...d.tagged, [t.id]: got.data.map((x) => x.id) } })); } catch (error) { if (!sp.lost(error)) { setShow(''); tell(sp.words(error, 'That didn’t open.')); } } };

  // ---- the page
  const stands = useMemo(() => new Map(docs.map((d) => [d.id, standing(d, reads[d.id])])), [docs, reads]), queue = docs.filter((d) => stands.get(d.id).key === 'check'), first = queue[0], lines = first ? toCheck(reads[first.id]) : [];
  const kinds = TYPES.filter(([k]) => docs.some((d) => d.type === k)), tags = (data?.tags ?? []).filter((t) => t.documents), byTag = data?.tagged?.[show], on = docs.filter((d) => !show || d.type === show || byTag?.includes(d.id)), shelves = shelvesOf(on, localDay);
  const adding = <div className="dcb"><button className="add1" id="dc-add" onClick={() => pickFile.current.click()}><Icon d={CLIP} />{touch ? 'Choose a file' : 'Add a file'}</button>{touch ? <button className="ln dcl" onClick={() => pickPhoto.current.click()}><Icon d={CAM} />Take a photo</button> : null}<input ref={pickFile} type="file" accept={ACCEPT} hidden aria-label="Choose a file" onChange={chosen} /><input ref={pickPhoto} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden aria-label="Take a photo" onChange={chosen} /></div>;
  const hero = first ? (
    <section className="dch" aria-label="Waiting for you">
      <h2>{lines.length ? `${many(lines.length, 'value')} ${lines.length === 1 ? 'is' : 'are'} waiting for you` : 'A report is waiting for you'}</h2><p className="foot">FEMME read {lines.length === 1 ? 'it' : 'them'} {first.documentOn?.value ? `from your ${typeName(first.type).toLowerCase()} of ${docWhen(first, today, localDay).replace(/^To/, 'to').replace(/^Ye/, 'ye')}` : `from the ${typeName(first.type).toLowerCase()} you ${docWhen(first, today, localDay).replace(/^A/, 'a')}`}. {lines.length === 1 ? 'It does' : 'They do'} not count until you say {lines.length === 1 ? 'it is' : 'they are'} right.</p>
      <button className="dps" onClick={() => setCheck(first.id)}><span className="dpl">{lines.slice(0, 4).map((o) => <span key={o.id}><i aria-hidden="true" /><b>{readingOf(o).testName}</b><span>{valueWords(readingOf(o))}</span></span>)}{lines.length > 4 ? <span className="mo">and {lines.length - 4} more</span> : null}</span><span className="dpg">Check {lines.length === 1 ? 'it' : 'them'} now</span></button>
      {queue.length > 1 ? <p className="foot">{many(queue.length - 1, 'more document')} {queue.length === 2 ? 'waits' : 'wait'} after this.</p> : null}
    </section>
  ) : null;
  const row = (d) => { const s = stands.get(d.id), asks = data.asks.some((q) => q.documentId === d.id); return <li key={d.id}><button onClick={() => see(d)}><Paper type={d.type} /><span className="dct"><b>{typeName(d.type)}</b><span className="s">{docWhen(d, today, localDay)}</span><span className="s dcn">{fileName(d)}</span></span><span className={`dcq ${s.key}`}>{s.text}{asks ? <em>1 question</em> : null}</span></button></li>; };
  const about = (
    <section className="pcs c2"><h2>Reading your reports</h2>{!permit ? <p className="foot">This could not be read just now.</p> : allowed ? <><button className="sws" role="switch" aria-checked disabled={wait} onClick={stop}><span><b>FEMME may read files I ask it to</b><span className="s">You check every value it finds.</span></span><span className="sk" aria-hidden="true" /></button></> : <p className="foot">FEMME can keep your files without reading them. If you want it to find the values for you, turn that on when you add one.</p>}<p className="foot">Your files are kept privately. No one else can see them unless you share them.</p>
      {data?.asks.length ? <div className="ban"><b>{data.asks.length === 1 ? `One of your documents names ${data.asks[0].conditionName}` : `Your documents name ${many(data.asks.length, 'condition')}`}</b>Should FEMME add {data.asks.length === 1 ? 'it' : 'them'} to your conditions? Nothing is added without your yes. <button className="txt" onClick={onConditions}>Answer in Conditions</button></div> : null}</section>
  );
  const over = docs.some((d) => d.status === 'CONFIRMED') ? <button className="txt" onClick={onLabs}>See your results over time</button> : null;
  const page = !docs.length ? (
    <><section className="pcs dce"><span className="dcz" aria-hidden="true"><Paper type="SCAN_REPORT" /><Paper type="PRESCRIPTION" /><Paper type="LAB_REPORT" /></span><h2>Keep your reports in one place</h2><p className="cdo">Blood tests, prescriptions, scans and hospital papers. Take a photo or add a PDF. When a doctor asks, everything is here.</p>{adding}<p className="foot">PDF, JPEG, PNG or WebP, up to 25 MB.</p></section>{about}</>
  ) : (
    <>{hero ? <div className="whole">{hero}</div> : null}<section className="pcs dcm">{adding}{over}
      {kinds.length > 1 || tags.length ? <div className="chips dcf" role="group" aria-label="Show only">{[['', 'All'], ...(kinds.length > 1 ? kinds.map(([k, , n]) => [k, n]) : [])].map(([k, n]) => <button key={n} className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{n}</button>)}{tags.map((t) => <button key={t.id} className="chip" aria-pressed={show === t.id} onClick={() => filter(t)}>{tagName(t)}</button>)}</div> : null}
      {tags.some((t) => t.id === show) && !byTag ? <p className="cdo" role="status">Opening…</p> : shelves.map((s) => <div className="dcy" key={s.year}><h2>{s.year}</h2><ul className="dcw">{s.list.map(row)}</ul></div>)}
      {reading && polls.current >= LONGEST ? <p className="foot">Reading is taking longer than usual. You can leave. It will be here when you come back.</p> : null}</section>{about}</>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, line = (k, name, more2, go) => <button key={k} onClick={go}><span><b>{name}</b>{more2 ? <span className="s">{more2}</span> : null}</span><Icon d={RIGHT} size={20} /></button>, opening = err ? wrong : <p className="cdo" role="status">Opening…</p>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'add') return <>
      <div className="dca">{file.url ? <img src={file.url} alt="The picture you chose" /> : <Paper type={form.type || 'OTHER'} />}<p><b>{file.file.name || 'Your photo'}</b><span className="s">{sizeWords(file.file.size)}</span></p></div>
      <p className="lab" id="dc-what">What is it?</p><div className="chips" role="group" aria-labelledby="dc-what">{TYPES.map(([k, n]) => <button key={k} className="chip" aria-pressed={form.type === k} onClick={() => { setErr(''); setForm({ ...form, type: k }); }}>{n}</button>)}</div>
      <label className="cdf">The date on it <span>if you know it</span><input className="inp" type="date" max={today} value={form.day} onChange={(e) => { setErr(''); setForm({ ...form, day: e.target.value }); }} /></label>
      {permit ? <button className="sws" role="switch" aria-checked={form.read} onClick={() => setForm({ ...form, read: !form.read })}><span><b>Let FEMME read the values</b><span className="s">You check each one before it counts.</span></span><span className="sk" aria-hidden="true" /></button> : null}
      {permit && form.read && !allowed ? <div className="cdo s"><p>By saving, you let FEMME read values in the files you ask it to read. You can take this back.</p><details className="dcd"><summary>Read the full permission</summary><p>{permit.policy?.policyText}</p></details></div> : null}
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'add' ? 'Sending…' : permit && form.read && !allowed ? 'Allow and save' : 'Save'}</button></div></>;
    if (!doc) return <p className="cdo">This document is no longer here.</p>;
    if (sheet === 'one') return <>
      <p className={`dcq big ${stand.key}`}>{stand.text}</p>
      {stand.key === 'check' ? <div className="two"><button className="go" onClick={() => { shut(); setTimeout(() => setCheck(doc.id), 0); }}>Check {stand.n ? many(stand.n, 'value') : 'the values'}</button></div> : stand.key === 'done' ? <div className="two"><button className="go" onClick={() => { shut(); setTimeout(() => setCheck(doc.id), 0); }}>See what you checked</button></div>
        : stand.key === 'none' ? <p className="cdo">FEMME looked for test results and found none. That is usual for prescriptions, scans and letters. The file is kept.</p>
          : stand.key === 'reading' ? <p className="cdo">This usually takes a few seconds. You can close this.</p>
            : <><p className="cdo">{stand.key === 'failed' ? 'This can happen when a file is locked with a password, is damaged, or the photo is not sharp. Your file is safe.' : 'FEMME has not looked inside it.'}</p>{permit ? <><div className="two"><button className="go" disabled={wait} onClick={() => ask(doc)}>{busy === 'process' ? 'Starting…' : `${allowed ? '' : 'Allow and '}${stand.key === 'failed' ? 'try again' : allowed ? 'Read the values for me' : 'read the values'}`.replace(/^./, (c) => c.toUpperCase())}</button></div>{allowed ? null : <details className="cdo s dcd"><summary>Read the full permission</summary><p>{permit.policy?.policyText}</p></details>}</> : null}</>}
      {doc.typeSuggestion ? <div className="ban dcg"><b>This looks like: {typeName(doc.typeSuggestion.type).toLowerCase()}</b>You saved it as {typeName(doc.type).toLowerCase()}.<div className="two"><button className="ln" disabled={wait} onClick={() => agree(true)}>Change it</button><button className="ln" disabled={wait} onClick={() => agree(false)}>Keep mine</button></div></div> : null}
      {askDay ? <div className="ban dcg"><b>Which date is it from?</b>{unclearWords(offered) || 'FEMME found this on the paper.'}<div className="two">{offered.map((o) => <button key={o.day} className="ln dcx" disabled={wait} onClick={() => setDay(o)}>{longDay(o.day)}<span className="s">{o.kind === 'COLLECTED' ? 'Sample taken' : 'Report printed'}</span></button>)}</div></div> : null}
      {wrong}
      <ul className="pcf"><li><span>Date on it</span><b>{doc.documentOn?.value ? partialWords(doc.documentOn, today).replace(/^./, (c) => c.toUpperCase()) : 'None yet'}{!askDay && offered.some((o) => o.day !== doc.documentOn?.value) ? <button className="txt dcj" onClick={() => setRedate(doc.id)}>Change the date</button> : null}</b></li><li><span>You added it</span><b>{partialWords({ value: localDay(doc.uploadedAt) }, today).replace(/^./, (c) => c.toUpperCase())}</b></li><li><span>File</span><b className="dcn">{fileName(doc)}<span className="s">{sizeWords(doc.fileSize)}</span></b></li></ul>
      <p className="lab">Your labels</p>{mine ? <div className="chips">{mine.tags.map((t) => <button key={t.id} className="chip dcr" disabled={wait} aria-label={`Remove the label ${tagName(t)}`} onClick={() => dropTag(t)}>{tagName(t)}<Icon d="M7 7l10 10M17 7L7 17" size={16} width={2.2} /></button>)}<button className="chip usu" onClick={() => { setWords(''); part('label', '/health/conditions'); }}>Add a label</button></div> : <p className="cdo s" role="status">Opening…</p>}
      <div className="cdl">{line('see', 'See the file', '', () => { setErr(''); setSheet('see'); })}{line('type', 'Change what it is', typeName(doc.type), () => { setErr(''); setSheet('type'); })}{line('visit', 'Put it with an operation or hospital stay', doc.healthEventId ? 'It is with one now' : '', () => part('visit', '/health/events'))}{line('past', 'What happened to it', '', () => part('past', `${DOCS}/${doc.id}/events`))}{line('gone', 'Remove it for good', '', () => { setErr(''); setSheet('gone'); })}</div></>;
    if (sheet === 'see') return <SeeFile id={doc.id} mime={doc.mimeType} name={fileName(doc)} onSignedOut={onSignedOut} />;
    if (sheet === 'type') return <><div className="chips">{TYPES.map(([k, n]) => <button key={k} className="chip" aria-pressed={doc.type === k} disabled={wait} onClick={() => (k === doc.type ? setSheet('one') : setType(k))}>{n}</button>)}</div>{wrong}</>;
    if (sheet === 'label') { const has = mine?.tags ?? [], conds = (aside.label ?? []).filter((c) => !has.some((t) => t.conditionId === c.id)), used = data.tags.filter((t) => t.label && !has.some((x) => x.id === t.id)); return <><p className="cdo s">Labels help you find it again. Only you see them.</p>{used.length ? <><p className="lab">Labels you use</p><div className="chips">{used.map((t) => <button key={t.id} className="chip" disabled={wait} onClick={() => addTag({ kind: t.kind, label: t.label })}>{t.label}</button>)}</div></> : null}{conds.length ? <><p className="lab">One of your conditions</p><div className="chips">{conds.map((c) => <button key={c.id} className="chip" disabled={wait} onClick={() => addTag({ kind: 'CONDITION', conditionId: c.id })}>{c.name}</button>)}</div></> : null}
      <p className="lab">A part of life</p><div className="chips">{Object.entries(STAGES).filter(([k]) => !has.some((t) => t.lifeStage === k)).map(([k, n]) => <button key={k} className="chip" disabled={wait} onClick={() => addTag({ kind: 'LIFE_STAGE', lifeStage: k })}>{n}</button>)}</div>
      <label className="cdf">Your own words<input className="inp" maxLength={80} value={words} placeholder="A clinic, a doctor, anything" onChange={(e) => { setErr(''); setWords(e.target.value); }} /></label>{wrong}<div className="two"><button className="go" disabled={wait || !words.trim()} onClick={() => addTag(labelFor(data.tags, words))}>Add this label</button></div></>; }
    if (sheet === 'visit') { if (!aside.visit) return opening; const list = aside.visit.filter((e) => STAY.includes(e.type)); return <>{list.length ? <div className="cdl">{list.map((e) => <button key={e.id} disabled={wait} aria-pressed={doc.healthEventId === e.id} onClick={() => link(e.id)}><span><b>{e.title}</b><span className="s">{partialWords(e.occurredOn, today).replace(/^./, (c) => c.toUpperCase())}</span></span>{doc.healthEventId === e.id ? <Icon d="M6 12.500l4 4 8-9" size={22} width={2.2} /> : null}</button>)}</div> : <p className="cdo">You have no operations or hospital stays in FEMME yet. Add one in Health history first, and it will show here.</p>}{wrong}{doc.healthEventId ? <div className="two"><button className="ln" disabled={wait} onClick={() => link(null)}>Take it off</button></div> : null}</>; }
    if (sheet === 'past') return aside.past ? <ul className="pcf">{pastOf(aside.past.events, today, localDay).map(([d, t], i) => <li key={i}><span>{t}</span><b>{d}</b></li>)}</ul> : opening;
    if (sheet === 'gone') return <><p className="cdo">The file and everything FEMME read in it are deleted. This cannot be undone.</p><p className="cdo">Results you already said were right stay in your records.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={gone}>{busy === 'gone' ? 'Removing…' : 'Remove for good'}</button><button className="ln" disabled={wait} onClick={() => setSheet('one')}>Keep it</button></div></>;
    return null;
  };
  const titles = { add: 'Add a document', one: doc ? typeName(doc.type) : 'Document', see: doc ? fileName(doc) : '', type: 'What is it?', label: 'Add a label', visit: 'Which one is it from?', past: 'What happened to it', gone: 'Remove this document?' };
  return (
    <>
      <Space sp={sp} root="dc1" name="Documents" night={night} opening="Opening your documents" ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} titles={titles} inside={inside}>{data ? page : null}</Space>
      {check ? <CheckValues id={check} today={today} night={night} covered={covered} onLog={onLog} onChanged={onChanged} onClose={(next) => { if (!sp.live.current) return; setCheck(''); load(true); if (next) sp.go(next); else setTimeout(() => sp.head.current?.focus({ preventScroll: true }), 0); }} onSignedOut={onSignedOut} /> : null}
    </>
  );
}
