'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/birth.css';
import { api } from '../lib/api';
import { PRIVATE, bagOf, groupsOf, packed, planOf, saidOf, sectionOf, titleOf, wrongWith } from '../lib/bag.js';
import { say } from '../lib/calendar.js';
import { HelpNow, Icon } from './parts.jsx';
import { RIGHT, Space, TICK, native, useSpace } from './space.jsx';

const PLUS = 'M12 5v14M5 12h14', NEW = { text: '', group: '', own: '' };

/** Her hospital bag and her birth plan: two short lists of her own lines. Ticking is instant and is sent behind it. */
export default function Bag({ today, pregnancyId, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [items, setItems] = useState(null), [failed, setFailed] = useState(''), [side, setSide] = useState('bag'), [left, setLeft] = useState(false), [form, setForm] = useState(NEW), turnNo = useRef(0), lines = useRef(new Map()), HOME = `/health/pregnancy/${pregnancyId}/plan-items`;
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setItems(null); }
    try { const got = (await api('GET', HOME)).data; if (sp.live.current && me === turnNo.current) setItems(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'edit' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  const put = (got) => setItems((l) => (l.some((x) => x.id === got.id) ? l.map((x) => (x.id === got.id ? got : x)) : [...l, got])), change = (id, part) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...part } : x)));

  /** Taps on one line are sent in turn, each with the number the last one gave back; other lines never wait for it. */
  const tick = (item) => {
    const done = !item.done, line = lines.current.get(item.id) ?? { last: Promise.resolve(), revision: item.revision, open: 0 };
    lines.current.set(item.id, line); line.open += 1; change(item.id, { done });
    line.last = line.last.then(async () => {
      try { const got = await api('PATCH', `${HOME}/${item.id}`, { done, expectedRevision: line.revision }); line.revision = got.revision; if (sp.live.current) change(item.id, { revision: got.revision }); } catch (error) {
        if (sp.lost(error)) return;
        if (error.status === 404 || error.status === 409) load(true); else change(item.id, { done: !done });
        tell(error.status === 404 || error.status === 409 ? 'This changed somewhere else, so it was read again.' : `“${item.text}” was not saved. Please try again.`);
      } finally { line.open -= 1; if (!line.open) lines.current.delete(item.id); }
    });
  };
  const start = () => run('start', async () => { const got = await api('POST', `${HOME}/default-checklist`, {}); if (sp.live.current) setItems((l) => [...l, ...got.data]); });
  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const add = (group = '', text = '') => { setForm({ ...NEW, group, text }); open('add'); };
  const edit = (item) => { setForm({ ...NEW, group: item.section, text: item.text }); open('edit', item); };
  const isPlan = side === 'plan';
  const save = () => {
    const bad = wrongWith(form); if (bad) return setErr(bad);
    const text = form.text.trim(), section = sectionOf(form);
    if (sheet === 'add') return run('save', async () => { const got = await sp.once(HOME, { kind: isPlan ? 'BIRTH_PLAN' : 'CHECKLIST', section, text }); if (!sp.live.current) return; put(got); shut(true); tell('Added', undone(async () => { await api('DELETE', `${HOME}/${got.id}`); setItems((l) => l.filter((x) => x.id !== got.id)); })); }, true);
    if (text === one.text && section === one.section) return shut();
    return run('save', async () => {
      const was = one, got = await api('PATCH', `${HOME}/${was.id}`, { text, section, expectedRevision: items.find((x) => x.id === was.id)?.revision ?? was.revision }); if (!sp.live.current) return;
      put(got); shut(true); tell('Changed', undone(async () => { put(await api('PATCH', `${HOME}/${was.id}`, { text: was.text, section: was.section, expectedRevision: got.revision })); }));
    }, true);
  };
  const drop = () => run('drop', async () => {
    const was = items.find((x) => x.id === one.id) ?? one; await api('DELETE', `${HOME}/${was.id}`); if (!sp.live.current) return;
    setItems((l) => l.filter((x) => x.id !== was.id)); shut(true);
    tell('Deleted', undone(async () => { let got = await api('POST', HOME, { kind: was.kind, section: was.section, text: was.text }, crypto.randomUUID()); if (was.done) got = await api('PATCH', `${HOME}/${got.id}`, { done: true, expectedRevision: got.revision }); put(got); }));
  }, true);

  // ---- the page
  const all = items ?? [], count = packed(all), part = count[1] ? count[0] / count[1] : 0, plan = planOf(all), written = plan.filter((p) => p.lines.length);
  const wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const drawing = <svg className="bgs" viewBox="0 0 220 190" aria-hidden="true"><defs><clipPath id="bg-in"><path d="M26 62h168l12 104a16 16 0 0 1-16 18H30a16 16 0 0 1-16-18z" /></clipPath></defs><path className="hd" d="M72 78V46a38 38 0 0 1 76 0v32" /><path className="bd" d="M26 62h168l12 104a16 16 0 0 1-16 18H30a16 16 0 0 1-16-18z" /><g clipPath="url(#bg-in)"><path className="fl" style={{ transform: `translateY(${184 - part * 122}px)` }} d="M-220 6C-190-4-160-4-130 6S-70 16-40 6 20-4 50 6 110 16 140 6 200-4 230 6 290 16 320 6V200H-220Z" /></g></svg>;
  const bag = () => (count[1] ? <>
    <div className="bgm"><div className="bgp">{drawing}<div><p className="bgn"><b>{count[0]}</b> of {count[1]}</p><p role="status">{saidOf(count)}</p></div></div><div className="bga"><button className="add1" onClick={() => add('Other')}><Icon d={PLUS} size={20} width={2.2} />Add something</button><button className="chip" aria-pressed={left} onClick={() => setLeft(!left)}>Only what’s left</button></div></div>
    <div className="wkr">{bagOf(all).map(([name, list]) => { const seen = left ? list.filter((x) => !x.done) : list; return seen.length ? <section className="bgg" key={name} aria-label={name}><h2>{name}</h2><ul>{seen.map((x) => <li key={x.id}><button className="bgk" role="checkbox" aria-checked={x.done} onClick={() => tick(x)}><span className="bx" aria-hidden="true">{x.done ? <Icon d={TICK} size={20} width={2.6} /> : null}</span><span>{x.text}</span></button><button className="bge" aria-label={`Change ${x.text}`} onClick={() => edit(x)}><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul></section> : null; })}{left && count[0] === count[1] ? <p className="cdo">Nothing is left. The bag can wait by the door.</p> : null}<p className="foot">Your hospital may give you its own list. Ask what they already have there.</p></div></>
    : <section className="bg0">{drawing}<h2>Pack it before you need it</h2><p className="cdo">Start with FEMME’s list of everyday things, then take out or add whatever you like.</p><div className="two"><button className="go" disabled={wait} onClick={start}>{busy === 'start' ? 'Adding…' : 'Start with this list'}</button><button className="ln" onClick={() => add('Other')}>Start my own</button></div></section>);
  const wishes = () => <><div className="bgm"><h2 className="fph">How I would like it to be</h2><p className="cdo">Write only what matters to you. Talk it through with your midwife or doctor, and expect that some of it may change on the day.</p>{written.length ? <div className="bga"><button className="add1" onClick={() => open('paper')}>Show my plan</button></div> : null}</div>
    <div className="wkr">{plan.map((p) => <section className="bgg pl" key={p.key} aria-label={p.title}><h2>{p.title}</h2>{p.lines.length ? <ul>{p.lines.map((x) => <li key={x.id}><button className="bgw" onClick={() => edit(x)}><span>{x.text}</span><Icon d={RIGHT} size={20} width={2} /></button></li>)}</ul> : null}<button className="txt" aria-label={`Write about: ${p.title}`} onClick={() => add(p.key)}>{p.lines.length ? 'Add another' : 'Write this part'}</button></section>)}</div></>;
  const page = () => <><div className="seg" role="group" aria-label="What to see"><button aria-pressed={!isPlan} onClick={() => setSide('bag')}>Hospital bag</button><button aria-pressed={isPlan} onClick={() => setSide('plan')}>Birth plan</button></div>{isPlan ? wishes() : bag()}</>;

  // ---- the sheets
  const about = `Written in FEMME, ${say.date(today)} ${today.slice(0, 4)}. ${PRIVATE}`;
  /** The browser's own print window, where she can also save it. */
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, put1 = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = 'My birth plan'; put1(d.head, 'style', 'body{font:13pt/1.45 system-ui,sans-serif;color:#000;margin:0}h1{font-size:22pt;margin:0 0 4pt}h2{font-size:15pt;margin:16pt 0 3pt;break-after:avoid}p{margin:0 0 4pt;break-inside:avoid}');
    put1(d.body, 'h1', 'My birth plan'); put1(d.body, 'p', about);
    for (const p of written) { put1(d.body, 'h2', p.title); for (const x of p.lines) put1(d.body, 'p', x.text); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };
  const fields = () => {
    const starts = isPlan && sheet === 'add' ? plan.find((p) => p.key === form.group)?.starts ?? [] : [], groups = isPlan ? plan.map((p) => p.key) : groupsOf(all);
    return <>{starts.length ? <><p className="lab">Start from one of these, or write your own</p><div className="chips" role="group" aria-label="Lines to start from">{starts.map((s) => <button key={s} className="chip" aria-pressed={form.text === s} onClick={() => set({ text: s })}>{s.replace(/: $/, '…')}</button>)}</div></> : null}
      <label className="cdf">{isPlan ? 'In your words' : 'What to pack'}{isPlan ? <textarea className="inp" rows={3} maxLength={300} value={form.text} onChange={(e) => set({ text: e.target.value })} /> : <input className="inp" autoComplete="off" maxLength={300} value={form.text} placeholder="A shawl from home" onChange={(e) => set({ text: e.target.value })} />}</label>
      {isPlan && sheet === 'add' ? null : <><p className="lab">Where does it belong?</p><div className="chips" role="group" aria-label="Where does it belong?">{groups.map((g) => <button key={g} className="chip" aria-pressed={form.group === g} onClick={() => set({ group: g })}>{isPlan ? titleOf(g) : g}</button>)}<button className="chip" aria-pressed={form.group === '+'} onClick={() => set({ group: '+' })}>A new group</button></div>{form.group === '+' ? <label className="cdf">Name of the group<input className="inp" autoComplete="off" maxLength={60} value={form.own} onChange={(e) => set({ own: e.target.value })} /></label> : null}</>}
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
  };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'add') return fields();
    if (sheet === 'edit') return <>{fields()}<div className="cde"><button className="txt" disabled={wait} onClick={() => { setErr(''); setSheet('drop'); }}>Delete this</button></div></>;
    if (sheet === 'drop') return <><p className="cdo">“{one.text}” goes from your {isPlan ? 'birth plan' : 'list'}.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('edit')}>Keep it</button></div></>;
    if (sheet === 'paper') return <div className="bgq"><p className="cdo s">{about}</p>{written.map((p) => <section key={p.key}><h3>{p.title}</h3>{p.lines.map((x) => <p key={x.id}>{x.text}</p>)}</section>)}{native() ? <p className="cdo s">Show this screen to your midwife or doctor.</p> : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</div>;
    return null;
  };
  return <Space sp={sp} root="bg1" name="Birth bag and plan" night={night} ready={failed ? 'failed' : items ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your lists" titles={{ add: isPlan ? titleOf(form.group) : 'Add to your bag', edit: isPlan ? titleOf(one?.section) : 'Change this', drop: 'Delete this?', paper: 'My birth plan' }} inside={inside}>{items ? page() : null}</Space>;
}
