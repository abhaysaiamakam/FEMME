'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/talk.css';
import { api } from '../lib/api';
import { daysSaid, draftRows, editorOf, gathered, leadsFor, nothingOf, quickFor, readAnswer, startersFor } from '../lib/talk.js';
import { HelpNow, Icon, Nav, ThemeButton, guidance, quiet } from './parts.jsx';
import { RIGHT, useSpace } from './space.jsx';
import TalkPast from './TalkPast.jsx';
import { aloudWanted, canSpeak, hush, onVoices, speak } from '../lib/voice.js';
import TalkVoice from './TalkVoice.jsx';
import VoiceMaker from './VoiceMaker.jsx';

const SEND = 'M12 19V5M5.500 11.500L12 5l6.500 6.500', MIC = 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21', PAST = 'M12 7.500V12l3 2M3.500 12a8.500 8.500 0 1 0 2.700-6.200M3.500 4v3.500H7', X = 'M6 6l12 12M18 6L6 18', NEW = 'M12 5v14M5 12h14';
const KINDS = { REPRODUCTIVE: 'Cycle and period records', CONDITIONS: 'Conditions and symptoms', MEDICATIONS: 'Medicines', LABS_AND_DOCUMENTS: 'Lab results', MEASUREMENTS: 'Measurements', PROFILE: 'Profile, allergies and family history', PREGNANCY: 'Pregnancy records', PREGNANCY_TRACKING: 'Pregnancy tools and feeding', DOCUMENT_EXTRACTS: 'Text from your documents', LIFESTYLE: 'Sleep, food, water and activity', BEHAVIOUR: 'Phone rhythms', JOURNAL: 'Your journal' };
const WHY = [['NOT_HELPFUL', 'It didn’t answer my question'], ['WRONG_RECORD', 'It used the wrong record'], ['UNSAFE', 'It felt unsafe'], ['OTHER', 'Something else']];
const ALLOW = ['AI_HEALTH_ASSISTANCE', 'AI_CATEGORY_ACCESS'];

/** FEMME AI: she asks about her own records, or tells it something to write down. Nothing is saved until she says so, and every answer says where it came from. */
export default function Talk({ today, period, stage, night, covered, stamp, chat, onChat, onOpen, onLog, onChanged, onClose, onSignedOut }) {
  const [ready, setReady] = useState('wait'), [failed, setFailed] = useState(''), [model, setModel] = useState(false), [permits, setPermits] = useState([]), [starters, setStarters] = useState([]);
  const [said, setSaid] = useState([]), [cards, setCards] = useState({}), [right, setRight] = useState({}), [waiting, setWaiting] = useState([]), [asking, setAsking] = useState(false), [text, setText] = useState(''), [over, setOver] = useState(''), [all, setAll] = useState({}), [form, setForm] = useState({}), [aloud, setAloud] = useState('');
  const id = useRef(chat), end = useRef(null), field = useRef(null), busyAsk = useRef(false), fresh = useRef(0);
  const load = async (quietly) => {
    if (!quietly) { setFailed(''); setReady('wait'); }
    try {
      const [status, centre, mine, pending] = await Promise.all([api('GET', '/ai/status'), api('GET', '/consent/centre'), quiet(api('GET', '/health/conditions')), quiet(api('GET', '/ai/drafts'))]);
      const old = id.current && !quietly ? await quiet(api('GET', `/ai/conversations/${id.current}`)) : null;
      if (!sp.live.current) return;
      if (id.current && !quietly && !old) keep(null);
      setModel(status.available); setPermits(centre.purposes.filter((p) => ALLOW.includes(p.key)));
      setStarters(startersFor({ stage, conditions: (Array.isArray(mine) ? mine : mine?.data ?? []).map((c) => c.name ?? c.conditionText ?? '') }));
      if (!quietly) { setSaid(old?.messages.map(kept) ?? []); setWaiting(pending?.drafts ?? []); }
      setReady(status.consentGranted ? 'open' : 'off');
    } catch (error) { if (!sp.lost(error) && !quietly) { setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.'); setReady('failed'); } }
  };
  const sp = useSpace({ covered: covered || !!over, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { sheet, open, shut, run, tell, wait, one, err } = sp;
  const keep = (next) => { id.current = next; onChat(next); };
  const kept = (m) => ({ key: m.id, id: m.id, mine: m.role === 'USER', content: m.content });
  const [, voiced] = useState(0);
  useEffect(() => { const stop = onVoices(() => voiced((n) => n + 1)), away = () => { if (document.hidden) { hush(); setAloud(''); } }; document.addEventListener('visibilitychange', away); return () => { stop(); document.removeEventListener('visibilitychange', away); hush(); }; }, []);
  // the newest words are what she came for
  useEffect(() => { if (said.length && !over) end.current?.scrollIntoView({ block: said.at(-1).mine || asking ? 'end' : 'nearest', behavior: 'instant' }); }, [asking]);
  useEffect(() => { const last = said.at(-1); if (last && !last.mine && last.fresh && last.fresh !== fresh.current) { fresh.current = last.fresh; document.querySelector(`[data-said="${last.key}"]`)?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } }, [said]);

  // ---- asking
  const send = async (question, key = crypto.randomUUID(), spoken = false) => {
    const words = question.trim(); if (!words || busyAsk.current) return;
    busyAsk.current = true; hush(); setAloud(''); setAsking(true); setText('');
    setSaid((s) => [...s.filter((m) => m.key !== key), { key, mine: true, content: words }]);
    try {
      if (!id.current) keep((await api('POST', '/ai/conversations')).id);
      let r;
      for (let i = 0; !r; i += 1) try { r = await api('POST', `/ai/conversations/${id.current}/messages`, { question: words, clientMessageId: key }); } catch (error) { if (error.status !== 409 || i > 20 || !sp.live.current) throw error; await new Promise((done) => setTimeout(done, 1500)); }
      if (!sp.live.current) return;
      const m = { key: r.messageId, id: r.messageId, content: r.answer, reply: r, fresh: Date.now() };
      setCards((c) => ({ ...c, ...Object.fromEntries((r.drafts ?? []).map((d) => [d.id, d])) }));
      setWaiting((w) => w.filter((d) => !(r.drafts ?? []).some((x) => x.id === d.id)));
      setSaid((s) => [...s, m]);
      if (spoken === true && aloudWanted()) say(m);
      return r;
    } catch (error) {
      if (sp.lost(error)) return;
      if (error.status === 403) { load(); return; }
      if (error.status === 404) keep(null);
      setSaid((s) => s.map((x) => (x.key === key ? { ...x, lost: /^AI_QUESTION_LIMIT/.test(error.code ?? '') ? `You have asked as many questions as FEMME AI takes in ${/DAY/.test(error.code) ? 'a day' : 'an hour'}. Please come back later.` : error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.' } : x)));
    } finally { busyAsk.current = false; if (sp.live.current) setAsking(false); }
  };
  const fresh1 = () => { if (asking) return; hush(); keep(null); setSaid([]); setAll({}); setWaiting([]); quiet(api('GET', '/ai/drafts')).then((r) => sp.live.current && setWaiting(r?.drafts ?? []), sp.lost); field.current?.focus(); };
  const say = (m) => {
    if (aloud === m.key) { hush(); setAloud(''); return; }
    const a = readAnswer(m.content, today, m.reply?.screen?.guidanceShown), words = [...a.urgent, ...a.text.map((t) => t.text), ...a.groups.flatMap((g) => [g.title, ...g.lines.slice(0, 6).map((l) => `${l.title}. ${l.more} ${daysSaid(l.days, today)}`)]), ...a.questions, ...(a.kind === 'draft' ? (m.reply?.drafts ?? []).flatMap((d) => [`${d.label}. ${draftRows(d, today).map((r) => `${r.label}: ${r.value}`).join('. ')}`, d.question ?? 'Is this right?']) : [])].filter(Boolean).join('. ').replace(/([.?!])\. /g, '$1 ');
    if (!speak(words, () => sp.live.current && setAloud(''))) return tell('This device has no voice to read with.');
    setAloud(m.key);
  };
  const rate = (m, rating) => run('rate', async () => { await api('POST', `/ai/messages/${m.id}/feedback`, { rating }); if (!sp.live.current) return; setSaid((s) => s.map((x) => (x.key === m.key ? { ...x, rated: rating } : x))); if (sheet) shut(true); tell('Thank you. Your answer is stored with this reply.'); }, !!sheet);

  // ---- what she told it to write down
  const put = (d) => { setCards((c) => ({ ...c, [d.id]: d })); setWaiting((w) => w.map((x) => (x.id === d.id ? d : x))); };
  const gone = async (d, error) => { if (error.status === 409 || error.status === 410 || error.status === 404) { const now = await quiet(api('GET', `/ai/drafts/${d.id}`)).catch(() => null); if (sp.live.current) { if (now) put(now); if (sheet) shut(true); tell(error.status === 410 ? error.message : 'This changed since you saw it. Please look at it again.'); } return; } throw error; };
  /** Saves one entry: 'again' when it needs a second look, the help to show when what she saved calls for it, otherwise 'saved'. */
  const write = async (d) => {
    const token = d.action ? (await api('POST', `/ai/drafts/${d.id}/confirmation`, { expectedRevision: d.revision })).token : undefined;
    const got = await api('POST', `/ai/drafts/${d.id}/confirm`, { expectedRevision: d.revision, ...(token ? { confirmationToken: token } : {}) });
    if (!sp.live.current) return 'saved';
    put(got.draft);
    if (got.needsSecondConfirm) return 'again';
    sp.changed(); return (await guidance(got).catch(() => null)) ?? 'saved';
  };
  const save = (d) => run(`save${d.id}`, async () => { try { const got = await write(d); if (!sp.live.current || got === 'again') return; tell(d.action ? 'Changed' : 'Saved to your records'); if (got !== 'saved') sp.urgent(got); } catch (error) { await gone(d, error); } });
  const drop = (d) => run(`drop${d.id}`, async () => { try { put(await api('DELETE', `/ai/drafts/${d.id}`)); } catch (error) { await gone(d, error); } });
  /** She says it is right before it can be saved. A changed draft has to be read again; one with a second step stays agreed. */
  const agreed = (d) => d.reviewed || right[d.id] === d.revision;
  const change = (d) => { setForm({}); open('edit', d); };
  const store = () => run('edit', async () => {
    const fields = Object.fromEntries(Object.entries(form).map(([k, v]) => { const f = one.fields.find((x) => x.name === k), kind = editorOf(f).type; return [k, kind === 'number' ? Number(v) : v]; }).filter(([, v]) => v !== '' && !Number.isNaN(v)));
    try { const d = Object.keys(fields).length ? await api('PATCH', `/ai/drafts/${one.id}`, { expectedRevision: one.revision, fields }) : one; if (!sp.live.current) return; put(d); shut(true); } catch (error) { await gone(one, error); }
  }, true);

  // ---- permission
  const allow = () => run('allow', async () => { for (const p of permits) if (!p.decision?.authorised) await api('POST', '/consent/grant', { policyId: p.actions?.grantPolicyId ?? p.policy.id, accepted: true }); if (!sp.live.current) return; sp.changed(); await load(); });

  // ---- the parts
  const inert = sheet || covered || over ? { inert: true } : {}, place = (at) => { if (at === 'home' || at === 'insights') sp.go(at); else sp.lead(() => onOpen(at)); };
  const lastOf = {}; said.forEach((m, i) => (m.reply?.drafts ?? []).forEach((d) => { lastOf[d.id] = i; }));
  const firstRecords = said.findIndex((m) => !m.mine && readAnswer(m.content, today).kind === 'records');
  const Card = (d, asks) => {
    const done = d.status === 'CONFIRMED', off = d.status === 'DISCARDED' || d.status === 'EXPIRED', now = sp.busy === `save${d.id}`;
    return (
      <section className={`tkc${done ? ' ok' : off ? ' no' : ''}`} key={d.id} aria-label={d.label}>
        <h3>{d.label}<span>{done ? 'Saved' : off ? (d.status === 'EXPIRED' ? 'Too old to save' : 'Not saved') : 'Not saved yet'}</span></h3>
        <dl>{draftRows(d, today).map((r) => <div key={r.name}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl>
        {d.effects && !off && !done ? <p className="s">{d.effects}</p> : null}
        {d.notices.map((n) => <p className="s" key={n}>{n}</p>)}
        {done || off ? null : <>
          {d.missing.length && !(asks && d.question) ? <p className="s">Something is still needed. Tell FEMME AI, or change it here.</p> : null}
          {d.canConfirm && !d.reviewed ? <button type="button" className="sws tkok" role="switch" aria-checked={agreed(d)} disabled={wait || asking} onClick={() => setRight((r) => ({ ...r, [d.id]: agreed(d) ? null : d.revision }))}><span><b>{d.action ? 'Yes, I want this' : 'Yes, this is right'}</b><span className="s">Nothing is saved before you say so</span></span><span className="sk" aria-hidden="true" /></button> : null}
          <div className="tkb"><button className="go" disabled={!d.canConfirm || !agreed(d) || wait || asking} onClick={() => save(d)}>{now ? 'Saving…' : d.action ? 'Make this change' : d.clinical ? (d.reviewed ? 'Yes, save it' : 'I have read this') : 'Save'}</button>{d.fields.some(editorOf) ? <button className="go2" disabled={wait || asking} onClick={() => change(d)}>Change</button> : null}<button className="txt" disabled={wait || asking} onClick={() => drop(d)}>Don’t save</button></div>
        </>}
      </section>
    );
  };
  const Line = (l, i) => { const inner = <><span className="grow"><b>{l.title}</b>{l.more ? <span className="s">{l.more}</span> : null}{l.days.length ? <span className="s">{daysSaid(l.days, today)}</span> : null}</span>{l.at ? <Icon d={RIGHT} size={20} /> : null}</>; return <li key={i}>{l.at ? <button disabled={wait} onClick={() => place(l.at)}>{inner}</button> : <div>{inner}</div>}</li>; };
  const Answer = (m, i) => {
    const a = readAnswer(m.content, today, m.reply?.screen?.guidanceShown), asked = said.slice(0, i).findLast((x) => x.mine)?.content ?? '', why = m.reply?.fallbackReason, drafts = (m.reply?.drafts ?? []).filter((d) => lastOf[d.id] === i).map((d) => cards[d.id] ?? d), last = i === said.length - 1 && !asking;
    const all1 = a.groups.flatMap((g) => g.lines), none = a.kind === 'records' ? nothingOf(asked, all1) : '', lines = none ? [] : all1, cut = a.kind === 'records' && !all[m.key] ? 4 : 99, leads = a.kind === 'records' || a.kind === 'words' ? leadsFor(asked) : [], question = drafts.find((d) => d.question && d.status === 'PENDING')?.question;
    const intro = why === 'GUARD_REJECTED' ? 'FEMME AI wrote an answer, but it didn’t pass its own safety check. This is what your records say.' : !model && i === firstRecords ? 'No language model is connected here, so FEMME AI can’t write its own answer. This is what your records say.' : why === 'TIMEOUT' || why === 'PROVIDER_ERROR' ? 'FEMME AI couldn’t write an answer just now. This is what your records say.' : 'This is what your records say.';
    return (
      <li className="tka" key={m.key} data-said={m.key}>
        <span className="vh">FEMME AI answered:</span>
        {a.urgent.length ? <div className="tku" role="alert">{a.urgent.map((u) => <p key={u}>{u}</p>)}<a href="tel:112">Call 112</a></div> : null}
        {a.kind === 'records' ? <p>{none ? none : lines.length ? intro : `${!model && i === firstRecords ? 'No language model is connected here, so FEMME AI can’t write its own answer. ' : ''}${leads.length ? 'What you asked about is kept here:' : 'Nothing in your records names this.'}`}</p> : null}
        {a.kind === 'visit' ? <p>What you have recorded, to take with you.</p> : null}
        {a.kind === 'draft' ? (drafts.length ? <p>This is what FEMME AI understood. Nothing is saved until you save it.</p> : m.reply ? <p className="s">The entry is further down, with what you added.</p> : <p>FEMME AI wrote this up for you to check. What you saved is in your records.</p>) : a.text.map((t, n) => <p key={n} className="tkt">{t.text}</p>)}
        {drafts.map((d) => Card(d, last))}
        {question && last ? <><p className="tkq">{question.replace(/ You can say.*$/, '')}</p>{quickFor(question).length ? <div className="chips">{quickFor(question).map((q) => <button className="chip" key={q} disabled={wait} onClick={() => send(q)}>{q}</button>)}</div> : null}</> : null}
        {none ? null : a.groups.map((g, n) => <div key={n}>{g.title ? <h3>{g.title}</h3> : null}<ul className="tkl">{g.lines.slice(0, cut).map(Line)}</ul></div>)}
        {lines.length > cut ? <button className="txt" onClick={() => setAll((x) => ({ ...x, [m.key]: true }))}>Show {lines.length - cut} more</button> : null}
        {a.questions.length ? <><h3>Questions you may want to ask</h3><ul className="tkn">{a.questions.map((q) => <li key={q}>{q}</li>)}</ul></> : null}
        {leads.length ? <div className="tkg">{leads.map(([to, name]) => <button className="small" key={to} onClick={() => place(to)}>{name}</button>)}</div> : null}
        {a.care.length ? <p className="s">{a.care[0]}</p> : null}
        {a.kind === 'draft' ? null : <div className="tkf">{a.sources.length || a.about.length || lines.length ? <button className="txt" onClick={() => open('about', m)}>Where this came from</button> : null}{canSpeak() ? <button className="txt" aria-pressed={aloud === m.key} onClick={() => say(m)}>{aloud === m.key ? 'Stop reading' : 'Read aloud'}</button> : null}{m.rated ? null : <><button className="txt" disabled={wait} onClick={() => rate(m, 'HELPFUL')}>Helpful</button><button className="txt" disabled={wait} onClick={() => open('why', m)}>Not helpful</button></>}</div>}
      </li>
    );
  };
  const permit = <section className="tk0">
    <h2 className="tkh">Ask about your own records</h2>
    <p>FEMME AI can find what you wrote down, put it together, and write new entries for you. It needs your permission first.</p>
    <ul className="tkn"><li>It reads only the kinds of records you allow. You can change them at any time.</li><li>It never saves anything until you say so.</li><li>It cannot diagnose you, or change a medicine.</li></ul>
    <button className="go wide" disabled={wait || !permits.length} onClick={allow}>{sp.busy === 'allow' ? 'One moment…' : 'Allow FEMME AI'}</button>
    <details className="foot ixd"><summary>Read the full permission</summary>{permits.map((p) => <div key={p.key}><b>{p.title}</b><p>{p.policy?.policyText}</p></div>)}</details>
  </section>;
  const start = <section className="tk0">
    <h2 className="tkh">What would you like to know?</h2>
    <p>FEMME AI looks only at what you recorded and allowed.{model ? '' : ' No language model is connected here, so it shows your records instead of writing its own answer.'}</p>
    <ul className="tks">{starters.map((q) => <li key={q}><button disabled={asking} onClick={() => send(q)}><span>{q}</span><Icon d={RIGHT} size={20} /></button></li>)}</ul>
    <div className="tkw"><h3>Or tell it what to write down</h3><p>“I have had a headache since morning.”</p><button className="small" disabled={asking} onClick={() => { setText('I have had a headache since morning'); field.current?.focus(); }}>Try this one</button></div>
  </section>;
  const about = () => { const a = readAnswer(one.content, today), u = one.reply?.used, barred = (u?.leftOut ?? []).filter((x) => x.reason === 'NOT_ALLOWED_BY_HER'); return <>
    {u?.used?.some((x) => x.records) ? <><p className="cdo s">FEMME AI looked through these to answer you:</p><ul className="pcf">{u.used.filter((x) => x.records).map((x) => <li key={x.category}><span>{KINDS[x.category] ?? x.category}</span><b>{x.records}</b></li>)}</ul></> : null}
    {barred.length ? <p className="cdo">Not read, because you have not allowed it: {barred.map((x) => (KINDS[x.category] ?? x.category).toLowerCase()).join(', ')}.</p> : null}
    {a.sources.length ? <><h3 className="tk3">Records named in the answer</h3><ul className="tkn">{a.sources.map((s) => <li key={s.token}>{s.token}: {s.from.replace('entered by her', 'entered by you').replace('her records', 'your records')}</li>)}</ul></> : null}
    {a.about.length ? <><h3 className="tk3">About this answer</h3><ul className="tkn">{gathered(a.about).map((x) => <li key={x}>{x}</li>)}</ul></> : null}
    <details className="foot ixd"><summary>Read it exactly as FEMME wrote it</summary><p style={{ whiteSpace: 'pre-line' }}>{one.content}</p></details></>; };
  const edit = () => <>{one.fields.map((f) => { const e = editorOf(f), v = form[f.name] ?? f.value; if (!e) return null; const set = (x) => setForm({ ...form, [f.name]: x }); return e.type === 'pick' ? <div className="fld" key={f.name}><h3 id={`tk-${f.name}`}>{f.label}</h3><div className="chips" role="group" aria-labelledby={`tk-${f.name}`}>{e.of.map(([k, n]) => <button className="chip" key={String(k)} aria-pressed={v === k} onClick={() => set(k)}>{n}</button>)}</div></div> : <label className="cdf" key={f.name}>{f.label}<input className="inp" type={e.type} inputMode={e.type === 'number' ? 'decimal' : undefined} max={e.type === 'date' && !/^(startsOn)$/.test(f.name) ? today : undefined} maxLength={e.type === 'text' ? 160 : undefined} value={v} onChange={(ev) => set(ev.target.value)} /></label>; })}
    {err ? <p className="err" role="alert">{err}</p> : null}<div className="two"><button className="go" disabled={wait} onClick={store}>{wait ? 'Saving…' : 'Use this'}</button></div><p className="foot">It is still a draft. Save it from the chat.</p></>;
  const titles = { help: 'When to get help', warn: sp.warn?.title ?? 'Please get advice about this', about: 'Where this came from', edit: one?.label, why: 'What was wrong?', voice: 'FEMME’s voice' };
  const typed = (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) { ev.preventDefault(); ev.currentTarget.form?.requestSubmit(); } };
  const back = (next) => { setOver(''); if (next && next !== 'ai') setTimeout(() => sp.go(next), 0); };

  return (
    <>
      <div className={`fm fu sg mj ev1 cd1 pc1 en1 tk1${night ? ' night' : ''}`}>
        <main className="scroll" {...inert}>
          <header className="tkhd"><h1 tabIndex={-1} ref={sp.head}>FEMME AI</h1>{ready === 'open' ? <>{said.length ? <button className="icon" aria-label="Start a new chat" disabled={asking} onClick={fresh1}><Icon d={NEW} width={2} /></button> : null}<button className="icon" aria-label="Chats and memory" onClick={() => { hush(); setOver('past'); }}><Icon d={PAST} /></button></> : null}<button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></header>
          <div className="tki">
            {ready === 'failed' ? <section className="tk0" role="alert"><h2>This didn’t open</h2><p>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
              : ready === 'wait' ? <section className="wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening FEMME AI</p></section>
                : ready === 'off' ? permit : <>
                  {said.length ? null : start}
                  <ol className="tkm" aria-live="polite">{said.map((m, i) => (m.mine ? <li className="tky" key={m.key}><span className="vh">You said:</span><p>{m.content}</p>{m.lost ? <div role="alert"><span className="s">{m.lost}</span><button className="txt" disabled={asking} onClick={() => send(m.content, m.key)}>Try again</button></div> : null}</li> : Answer(m, i)))}</ol>
                  {asking ? <p className="tkz" role="status"><i /><i /><i /><span>Looking through your records</span></p> : null}
                  {waiting.length && !asking ? <section className="tkv"><h2>Waiting for you</h2><p className="s">You told FEMME AI about {waiting.length === 1 ? 'this' : 'these'} earlier.</p>{waiting.map((d) => Card(cards[d.id] ?? d))}</section> : null}
                </>}
            <div ref={end} />
          </div>
        </main>
        {ready === 'open' ? <form className="tkp" {...inert} onSubmit={(ev) => { ev.preventDefault(); if (matchMedia('(pointer: coarse)').matches) field.current?.blur(); send(text); }}>
          {aloud ? <p className="tkq" role="status"><i /><i /><i /><span>FEMME AI is speaking</span><button type="button" className="txt" onClick={() => open('voice')}>Voice</button><button type="button" className="txt" onClick={() => { hush(); setAloud(''); }}>Stop</button></p> : null}
          <label className="vh" htmlFor="tk-ask">Ask, or tell FEMME AI something</label>
          <div><textarea id="tk-ask" ref={field} rows={1} maxLength={2000} placeholder="Ask, or tell it something" value={text} onKeyDown={typed} onChange={(ev) => setText(ev.target.value)} />
            {text.trim() ? <button className="tkr" type="submit" aria-label="Send" disabled={asking}><Icon d={SEND} width={2.2} /></button> : <button className="tkr" type="button" aria-label="Speak instead" disabled={asking} onClick={() => { hush(); setAloud(''); setOver('voice'); }}><Icon d={MIC} width={2} /></button>}</div>
          <p>FEMME AI can be wrong. It never replaces a doctor.</p>
        </form> : null}
        <Nav hidden={inert} at={4} onTab={(i, name) => (i === 4 ? document.querySelector('.tk1 .scroll')?.scrollTo({ top: 0, behavior: 'smooth' }) : sp.tab(i, name))} />
        {sheet && titles[sheet] ? <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => shut()} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={titles[sheet]} ref={sp.box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{titles[sheet]}</h2><button className="icon" aria-label="Close" autoFocus onClick={() => shut()}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={sp.help} /> : sheet === 'voice' ? <VoiceMaker /> : sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{sp.warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={sp.help} /></> : sheet === 'about' ? about() : sheet === 'edit' ? edit() : <><div className="cdl">{WHY.map(([k, n]) => <button key={k} disabled={wait} onClick={() => rate(one, k)}><b>{n}</b></button>)}</div>{err ? <p className="err" role="alert">{err}</p> : null}</>}
          </div>
        </> : null}
        {sp.toast ? <div className="toast" role="status"><span>{sp.toast.what}</span></div> : null}
      </div>
      {over === 'past' ? <TalkPast today={today} night={night} covered={covered} now={id.current} onPick={(next) => { keep(next); setAll({}); load(); }} onGone={(which) => { if (which === 'all' || which === id.current) { keep(null); setSaid([]); } }} onOff={() => load()} onLog={onLog} onChanged={() => {}} onClose={back} onSignedOut={onSignedOut} /> : null}
      {over === 'voice' ? <TalkVoice today={today} period={period} night={night} covered={covered} onAsk={(words) => send(words, undefined, 'live')} onKeep={write} onChange={async (d, fields) => { const got = await api('PATCH', `/ai/drafts/${d.id}`, { expectedRevision: d.revision, fields }); put(got); return got; }} onDrop={async (d) => put(await api('DELETE', `/ai/drafts/${d.id}`))} onClose={back} onLog={onLog} onSignedOut={onSignedOut} /> : null}
    </>
  );
}
