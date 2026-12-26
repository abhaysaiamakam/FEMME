'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/you.css';
import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { LIFE, STAGES, ageOn, changesOf, countries, countryName, formOf, goalName, goalsLeft, initial, known, lifeDiff, lifeForm, lifeWords, stageName, viaWeeks, wrongWith } from '../lib/profile.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, TICK, useSpace } from './space.jsx';

const ME = '/health/profile/me', PLUS = 'M12 5v14M5 12h14';
/** A woman with no profile yet is not an error: she fills it in here. */
const mineOrNone = async () => { try { return await api('GET', ME); } catch (error) { if (error.status === 404) return null; throw error; } };

/** Who she is, where she is in life, her goals and her everyday life, and the way to everything else FEMME knows. `onOpen` opens another screen on top. */
export default function Profile({ today, night, covered, stamp, onOpen, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [form, setForm] = useState(formOf(null)), [life, setLife] = useState(lifeForm(null)), [own, setOwn] = useState(''), [pick, setPick] = useState(''), turnNo = useRef(0), lands = useMemo(countries, []);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try {
      const [who, stage, goals, living, sections] = await Promise.all([mineOrNone(), quiet(api('GET', '/life-stage')), quiet(api('GET', `${ME}/goals`)), quiet(api('GET', `${ME}/lifestyle`)), quiet(api('GET', `${ME}/completeness`))]);
      if (sp.live.current && me === turnNo.current) setData({ who, stage: stage?.current ?? null, goals: goals?.items ?? null, life: living, sections: sections?.sections ?? null });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { stop: 'goal' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, wait, busy, err, one, sheet } = sp;
  const part = (o) => setData((d) => ({ ...d, ...o })), sections = async () => { const got = await quiet(api('GET', `${ME}/completeness`)); if (got && sp.live.current) part({ sections: got.sections }); };

  // ---- who she is
  const edit = () => { setForm(formOf(data.who)); open('who'); }, set = (o) => { setErr(''); setForm((f) => ({ ...f, ...o })); };
  const save = () => {
    const was = data.who, bad = wrongWith(form, was, today); if (bad) return setErr(bad);
    const diff = changesOf(form, was); if (!Object.keys(diff).length) return shut();
    return run('save', async () => {
      const got = await api('PUT', ME, { ...diff, ...(was ? { expectedRevision: was.revision } : {}) }); if (!sp.live.current) return;
      part({ who: got }); shut(true); changed();
      const back = was ? Object.fromEntries(Object.keys(diff).map((k) => [k, was[k]])) : null;
      tell('Saved', back && Object.values(back).every(Boolean) ? undone(async () => part({ who: await api('PUT', ME, { ...back, expectedRevision: got.revision }) })) : null);
    }, true);
  };

  // ---- where she is
  const stage = data?.stage?.stage ?? 'UNSET';
  const toStage = () => {
    if (!pick || pick === stage) return shut();
    if (viaWeeks(stage, pick)) { shut(); return setTimeout(() => onOpen('weeks'), 0); }
    return run('stage', async () => { await sp.once('/life-stage/transitions', { stage: pick }); const now = await api('GET', '/life-stage'); if (!sp.live.current) return; const was = stage; part({ stage: now.current }); shut(true); changed(); tell('Your stage is changed', was === 'UNSET' ? null : undone(async () => { await api('POST', '/life-stage/transitions', { stage: was }, crypto.randomUUID()); part({ stage: (await api('GET', '/life-stage')).current }); })); }, true);
  };

  // ---- her goals
  const goals = data?.goals ?? [], now = goals.filter((g) => g.status === 'ACTIVE'), done = goals.filter((g) => g.status === 'ACHIEVED');
  const putGoal = (g) => part({ goals: goals.some((x) => x.id === g.id) ? goals.map((x) => (x.id === g.id ? g : x)) : [g, ...goals] }), swap = (g) => setData((d) => ({ ...d, goals: d.goals.map((x) => (x.id === g.id ? g : x)) }));
  const addGoal = (goalKey, customText) => run(`g${goalKey}`, async () => { const got = await sp.once(`${ME}/goals`, { goalKey, ...(customText ? { customText } : {}) }); if (!sp.live.current) return; putGoal(got); setOwn(''); shut(true); tell('Goal added', undone(async () => { await api('DELETE', `${ME}/goals/${got.id}`); setData((d) => ({ ...d, goals: d.goals.filter((x) => x.id !== got.id) })); })); }, true);
  const mark = (g, status) => run(g.id, async () => { const got = await api('PATCH', `${ME}/goals/${g.id}`, { status, expectedRevision: g.revision }); if (!sp.live.current) return; swap(got); if (sheet) shut(true); tell(status === 'ACHIEVED' ? 'Well done. You reached this goal' : status === 'ACTIVE' ? 'Back on your list' : 'Put away', undone(async () => swap(await api('PATCH', `${ME}/goals/${g.id}`, { status: g.status, expectedRevision: got.revision })))); }, !!sheet);

  // ---- her everyday life
  const item = data?.life?.item ?? null, lines = lifeWords(item);
  const saveLife = () => {
    const diff = lifeDiff(life, item); if (!Object.keys(diff).length) return shut();
    return run('save', async () => { const got = await api('PUT', `${ME}/lifestyle`, { ...diff, ...(item ? { expectedRevision: item.revision } : {}) }); if (!sp.live.current) return; part({ life: { ...data.life, item: got } }); shut(true); sections(); tell('Saved', undone(async () => { const back = Object.fromEntries(Object.keys(diff).map((k) => [k, item?.[k] ?? null])); const was = item ? await api('PUT', `${ME}/lifestyle`, { ...back, expectedRevision: got.revision }) : (await api('DELETE', `${ME}/lifestyle`), null); setData((d) => ({ ...d, life: { ...d.life, item: was } })); sections(); })); }, true);
  };
  const openLife = () => { setLife(lifeForm(item)); open('life'); };

  const who = data?.who, age = ageOn(who?.dateOfBirth, today), wrong = err ? <p className="err" role="alert">{err}</p> : null, chev = <Icon d={RIGHT} size={20} width={2} />, plus = <Icon d={PLUS} size={20} width={2.2} />, knows = known(data?.sections ?? []);
  const to = (k) => (k === 'life' ? openLife() : onOpen(k));
  const link = (k, name, about) => <li key={k}><button onClick={() => onOpen(k)}><span><b>{name}</b><span className="s">{about}</span></span>{chev}</button></li>;
  const page = () => <>
    <div className="yum"><section className="pfw" aria-label="About you"><span className="pfa" aria-hidden="true">{initial(who?.displayName) || <Icon d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20c.700-4 3.600-6 7.500-6s6.800 2 7.500 6" size={44} width={1.8} />}</span><div><h2>{who?.displayName || 'What should FEMME call you?'}</h2>
      <p>{[age === null ? '' : `${age} years old`, who?.countryCode ? countryName(who.countryCode) : ''].filter(Boolean).join(', ') || 'Your birthday and country are optional'}</p>{who?.dateOfBirth ? <p className="s">Born on {say.date(who.dateOfBirth)} {who.dateOfBirth.slice(0, 4)}</p> : null}</div></section>
      <button className="ln pfe" onClick={edit}>{who ? 'Change' : 'Fill it in'}</button>
      {data.stage ? <button className="pfs" onClick={() => { setPick(stage); open('stage'); }}><span><span className="s">Where you are now</span><b>{stageName(stage)}</b></span><u>Change</u></button> : null}
      <ul className="yul">{link('personal', 'Make FEMME yours', 'Your buttons, the order, how it talks')}{link('doctor', 'Doctor summary', 'A PDF of your history to take with you')}{link('year', 'Your year', 'A garden grown from what you logged')}</ul></div>
    <div className="wkr">
      {data.goals ? <section aria-label="Your goals"><h2>Your goals</h2>{now.length ? <ul className="pfg">{now.map((g) => <li key={g.id}><button className="bgk" role="checkbox" aria-checked={false} aria-label={`Reached: ${goalName(g)}`} disabled={wait} onClick={() => mark(g, 'ACHIEVED')}><span className="bx" aria-hidden="true">{busy === g.id ? <Icon d={TICK} size={20} width={2.6} /> : null}</span><span>{goalName(g)}</span></button><button className="bge" aria-label={`Put away: ${goalName(g)}`} onClick={() => open('stop', g)}>{chev}</button></li>)}</ul> : <p className="cdo">What would you like FEMME to help with? One is enough.</p>}
        <button className="add1" onClick={() => { setOwn(''); open('goal'); }}>{plus}Add a goal</button>{done.length ? <details className="pfd"><summary>Reached: {done.length}</summary><ul>{done.map((g) => <li key={g.id}><span>{goalName(g)}</span><button className="txt" disabled={wait} aria-label={`Put back: ${goalName(g)}`} onClick={() => mark(g, 'ACTIVE')}>Put back</button></li>)}</ul></details> : null}</section> : null}
      {data.life ? <section aria-label="Everyday life"><h2>Everyday life</h2>{lines.length ? <dl className="pfl">{lines.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl> : <p className="cdo">Moving, food, sleep and stress in general. Answer only what you like.</p>}<button className="txt" onClick={openLife}>{lines.length ? 'Change' : 'Add a few lines'}</button></section> : null}
      {knows.length ? <section aria-label="What FEMME knows"><h2>What FEMME knows</h2><p className="cdo s">What doctors often ask. Leaving something out is fine.</p><ul className="pfk">{knows.map((k) => <li key={k.key}><button onClick={() => to(k.to)}><span className={`pft${k.done ? ' on' : ''}`} aria-hidden="true">{k.done ? <Icon d={TICK} size={18} width={2.6} /> : null}</span><span>{k.name}</span><span className="s">{k.said}</span>{chev}</button></li>)}</ul></section> : null}
      <section aria-label="Your records"><h2>Your records</h2><ul className="yul">{link('history', 'Health history', 'Allergies, family, operations, birth control')}{link('conditions', 'Conditions', 'What you live with')}{link('medicines', 'Medicines', 'What you take')}</ul></section>
      <section aria-label="Privacy and security"><h2>Privacy and security</h2><ul className="yul">{link('privacy', 'Privacy', 'What FEMME may do with your records')}{link('security', 'Security', 'Your devices, and a second lock')}{link('data', 'Your data', 'Take a copy, or delete your account')}</ul></section></div></>;

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'who') return <><label className="cdf">Your name<input className="inp" autoComplete="given-name" maxLength={100} value={form.displayName} onChange={(e) => set({ displayName: e.target.value })} /></label><label className="cdf">Your birthday<input className="inp" type="date" max={today} min="1900-01-01" value={form.dateOfBirth} onChange={(e) => set({ dateOfBirth: e.target.value })} /></label><label className="cdf">Your country<select className="inp" value={form.countryCode} onChange={(e) => set({ countryCode: e.target.value })}><option value="">Not chosen</option>{lands.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label><p className="foot">Only the name is needed. Your birthday helps FEMME show what fits your age. Nobody else sees this.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'stage') return <><p className="cdo s">Today changes with it. Everything you recorded stays.</p><div className="pfo" role="radiogroup" aria-label="Where you are now">{STAGES.map(([k, n, about]) => <button key={k} role="radio" aria-checked={pick === k} onClick={() => { setErr(''); setPick(k); }}><span><b>{n}</b><span className="s">{about}</span></span><i aria-hidden="true" /></button>)}</div>{viaWeeks(stage, pick) ? <p className="foot">FEMME asks a few gentle questions about it first. You can skip any of them.</p> : null}{wrong}<div className="two"><button className="go" disabled={wait || !pick} onClick={toStage}>{busy === 'stage' ? 'Saving…' : viaWeeks(stage, pick) ? 'Continue' : 'Save'}</button></div></>;
    if (sheet === 'goal') return <><div className="pfn">{goalsLeft(goals).map(([k, n]) => <button key={k} className="chip" disabled={wait} onClick={() => addGoal(k)}>{busy === `g${k}` ? 'Adding…' : n}</button>)}</div><label className="cdf">Or in your own words<input className="inp" maxLength={200} value={own} onChange={(e) => { setErr(''); setOwn(e.target.value); }} /></label>{wrong}<div className="two"><button className="go" disabled={wait || !own.trim()} onClick={() => addGoal('OTHER', own.trim())}>{busy === 'gOTHER' ? 'Adding…' : 'Add my goal'}</button></div></>;
    if (sheet === 'stop') return <><p className="cdo">“{goalName(one)}” leaves your list. You can add it again at any time.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={() => mark(one, 'ARCHIVED')}>Put it away</button><button className="ln" onClick={() => shut()}>Keep it</button></div></>;
    if (sheet === 'life') return <><p className="cdo s">In general, not today. Tap an answer again to take it back.</p>{LIFE.map(([k, name, l]) => <div className="pfq" key={k} role="group" aria-label={name}><h3>{name}</h3><div>{l.map(([v, n]) => <button key={v} className="chip" aria-pressed={life[k] === v} onClick={() => { setErr(''); setLife({ ...life, [k]: life[k] === v ? '' : v }); }}>{n}</button>)}</div></div>)}{wrong}<div className="two"><button className="go" disabled={wait} onClick={saveLife}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
    return null;
  };
  return <Space sp={sp} root="yu1 pf1" name="Your profile" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your profile" titles={{ who: 'About you', stage: 'Where are you now?', goal: 'Add a goal', stop: 'Put this goal away?', life: 'Everyday life' }} inside={inside}>{data ? page() : null}</Space>;
}
