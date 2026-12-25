'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import { api } from '../lib/api';
import { MONTHS, NOWS, already, backBody, changeBody, formOf, freshForm, holdWords, inOrder, isOver, kindOf, kindsFor, lower, nameOf, newBody, ribbon, scaleOf, spaceOf, tellOf } from '../lib/conditions.js';
import { ICON as I } from '../lib/icons.js';
import { HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', RIGHT = 'M9 5l7 7-7 7', PATH = '/health/conditions', SPACES = '/health/profile/me/modules', READY = ['pcos', 'endometriosis', 'migraine', 'thyroid', 'pmdd', 'adenomyosis', 'menopause']; // the spaces that have a screen of their own
const Chips = ({ label, list, value, onPick }) => <div className="chips" role="group" aria-label={label}>{list.map(([k, name]) => <button type="button" key={k} className="chip" aria-pressed={value === k} onClick={() => onPick(k)}>{name}</button>)}</div>;

/** Her conditions over the years, only as she tells them, and the space each can have. It lies over whatever opened it. */
export default function Conditions({ today, stage, night, covered, at = 0, onSpace, onLog, onClose, onSignedOut }) {
  const [list, setList] = useState(null), [modules, setModules] = useState([]), [held, setHeld] = useState({}), [asks, setAsks] = useState([]), [failed, setFailed] = useState('');
  const [sheet, setSheet] = useState(''), [form, setForm] = useState(null), [one, setOne] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), working = useRef(false), keys = useRef(new Map());
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her conditions
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [mine, spaces, questions] = await Promise.all([api('GET', PATH), quiet(api('GET', SPACES)), quiet(api('GET', '/health/condition-mentions'))]);
      if (!live.current || me !== turnNo.current) return;
      setList(mine); if (spaces) setModules(spaces); setAsks(questions?.data ?? []);
      count(mine, spaces ?? modules);
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  // how much each open space holds; a number that cannot be read is simply not shown
  const count = async (mine, spaces) => {
    const open = [...new Set(mine.map((c) => spaceOf(c, spaces)).filter((m) => m?.enabled).map((m) => m.key))];
    try { const got = await Promise.all(open.map((key) => quiet(api('GET', `/health/modules/${key}`)))); if (live.current) setHeld(Object.fromEntries(open.map((key, i) => [key, got[i] ? holdWords(got[i]) : null]))); } catch (error) { lost(error); }
  };
  useEffect(() => { load(); }, []);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ conditions: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ conditions: true }, ''); if (sheet === 'sure' && !form.straight) step('add'); else if (sheet === 'edit' || sheet === 'drop') step('one'); else shut(); return; }
    closed.current = true;
    onClose(then.current, changed.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input, select, textarea')], first = all[0], end = all.at(-1);
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); end.focus(); } else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);

  // ---- small things
  const goBack = useRef(false);
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const show = (k) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(null); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const step = (k) => { setErr(''); setSheet(k); };
  const shut = (saved) => { if (working.current && saved !== true) return; setSheet(''); setErr(''); goBack.current = true; };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  const set = (o) => { setErr(''); setForm((f) => ({ ...f, ...o })); };
  const put = (c) => setList((l) => l.map((x) => (x.id === c.id ? c : x)));
  /** One thing at a time, so that two quick taps never save twice. In a sheet, what went wrong is said there. */
  const run = async (what, work, inSheet) => {
    if (working.current) return;
    working.current = true; setBusy(what); setErr('');
    try { await work(); changed.current = true; } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) { working.current = false; setSheet(''); goBack.current = true; load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else if (inSheet) setErr(words(error, 'That didn’t save.')); else tell(words(error, 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never adds it twice. */
  const once = async (path, body) => {
    const name = path + JSON.stringify(body), key = keys.current.get(name) ?? crypto.randomUUID();
    keys.current.set(name, key);
    try { const got = await api('POST', path, body, key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };

  // ---- what she can do
  const c = (list ?? []).find((x) => x.id === one) ?? null, kind = kindOf(c), space = c ? spaceOf(c, modules) : null;
  const open = (x) => { setOne(x.id); show('one'); };
  const startAdd = (k) => { setForm({ ...freshForm(k), straight: !!k }); show(k ? 'sure' : 'add'); };
  const next = () => {
    if (!nameOf(form)) return setErr('Choose one, or write its name.');
    const twin = already(form, list);
    if (twin) return setErr(isOver(twin) ? `${twin.name} is in your past ones. Open it there to change it.` : `${twin.name} is already here.`);
    step('sure');
  };
  const add = () => {
    if (!form.sure) return setErr('Choose one of the three.');
    const made = newBody(form, today);
    if (made.error) return setErr(made.error);
    run('add', async () => {
      const { moduleOffer, ...got } = await once(PATH, made.body);
      setList((l) => [...l, got]); shut(true);
      tell(`${got.name} added`, () => run('undo', async () => { await api('DELETE', `${PATH}/${got.id}`); setList((l) => l.filter((x) => x.id !== got.id)); tell('Undone'); }));
    }, true);
  };
  const change = (body, what) => run('edit', async () => {
    const back = backBody(c, body);
    put(await api('PATCH', `${PATH}/${c.id}`, body)); shut(true);
    tell(what, () => run('undo', async () => { put(await api('PATCH', `${PATH}/${c.id}`, back)); tell('Undone'); }));
  }, true);
  const saveEdit = () => { const made = changeBody(c, form, today); if (made.error) return setErr(made.error); if (!Object.keys(made.body).length) return shut(); change(made.body, 'Changed'); };
  const over = () => change({ status: 'RESOLVED', resolvedOn: { value: today.slice(0, 7), precision: 'MONTH' } }, `${c.name} is marked as over`);
  const drop = () => run('drop', async () => { await api('DELETE', `${PATH}/${c.id}`); setList((l) => l.filter((x) => x.id !== c.id)); shut(true); tell(`${c.name} removed`); }, true);
  const turn = async (key, enabled) => { const got = await api('PUT', `${SPACES}/${key}`, { enabled }), all = modules.map((m) => (m.key === key ? { ...m, ...got } : m)); setModules(all); count(list, all); };
  const flip = (enabled) => run('space', async () => { await turn(space.key, enabled); shut(true); if (enabled && READY.includes(space.key)) return onSpace(space.key); tell(enabled ? `Your ${lower(kind.name)} space is ready` : `Your ${lower(kind.name)} space is off. Nothing in it was deleted.`, () => run('undo', async () => { await turn(space.key, !enabled); tell('Undone'); })); }, true);
  const reply = (q, yes) => run('ask', async () => {
    const got = await api('POST', `/health/condition-mentions/${q.id}/answer`, { answer: yes ? 'YES' : 'NO' });
    setAsks((l) => l.filter((x) => x.conditionCode !== q.conditionCode));
    if (!yes) return tell('OK. FEMME will not ask about it again.');
    await load(true); tell(`${got.name ?? q.conditionName} added. Tap it to say how it is now.`);
  });

  // ---- the page
  const now = inOrder(list ?? []), past = (list ?? []).filter(isOver), scale = scaleOf(list ?? [], today), ask = asks[0], off = !!busy;
  const colour = (x) => list.findIndex((y) => y.id === x.id) % 5, spaces = [...new Map((list ?? []).map((x) => [spaceOf(x, modules), x]).filter(([m]) => m?.enabled).map(([m, x]) => [m.key, [m, x]])).values()];
  const strips = (rows) => (
    <ul>{rows.map((x) => { const r = ribbon(x, scale); return (
      <li key={x.id}><button className="cdb" aria-label={r.full} onClick={() => open(x)}><span className="cdh"><b>{x.name}</b><span>{r.said}</span></span>
        <span className="cdt" style={{ '--k': `var(--r${colour(x)})` }}>{scale.ticks.map((t) => <i key={t.y} style={{ left: `${t.x}%` }} />)}<span className={`cdr ${r.look}${r.width === null ? ' on' : ''}`} style={{ left: r.look === 'chk' ? '78%' : `${r.left}%`, ...(r.width === null ? {} : { width: `${r.width}%` }) }} /></span></button></li>
    ); })}</ul>
  );
  const note = [now.some((x) => ribbon(x, scale).look === 'fade') ? 'A ribbon that fades in has no start date yet. Tap it to add one.' : now.some((x) => ribbon(x, scale).look !== 'chk') ? 'Each ribbon starts when you were told.' : '', now.some((x) => x.status === 'UNDER_INVESTIGATION') ? 'Dashes mean it is still being checked.' : ''].filter(Boolean).join(' ');
  const main = () => (
    <>
      <section className="c1" aria-label="Your conditions">
        {ask ? <div className="cdq" role="group" aria-label="A question about your report"><h2>{ask.conditionCode === 'PERIMENOPAUSE_MENOPAUSE' ? 'Are you in perimenopause or menopause?' : `Do you have ${lower(ask.conditionName) === 'thyroid condition' ? 'a thyroid condition' : lower(ask.conditionName)}?`}</h2><p>One of your reports says:</p><blockquote>{ask.sentence}</blockquote><p>FEMME adds it only if you say yes.</p><div className="two"><button className="go" disabled={off} onClick={() => reply(ask, true)}>Yes, add it</button><button className="ln" disabled={off} onClick={() => reply(ask, false)}>No</button></div></div> : null}
        {list.length ? <>
          <h2 className="cdbig">{now.length === 1 ? 'One condition' : now.length ? `${now.length} conditions` : 'Nothing going on now'}</h2>{note ? <p className="foot">{note}</p> : null}
          <div className="cdy" aria-hidden="true">{scale.ticks.map((t) => <span key={t.y} style={{ left: `${t.x}%` }}>{t.y}</span>)}<span className="cdn">Now</span></div>
          {strips(now)}{past.length ? <><h3 className="cdp">In the past</h3>{strips(past)}</> : null}
          <button className="add1 cda" onClick={() => startAdd()}><Icon d={I.plus} size={22} width={2.2} />Add a condition</button>
        </> : <>
          <h2 className="cdbig">Are you living with any of these?</h2><p className="foot">Choose one to keep it here. If none fit, that is fine too.</p>
          <ul className="cdl">{kindsFor(stage).map((k) => <li key={k.code}><button onClick={() => startAdd(k)}><span><b>{k.name}</b><span className="s">{k.about}</span></span><Icon d={RIGHT} width={2} /></button></li>)}</ul>
          <button className="add1 cda" onClick={() => startAdd()}><Icon d={I.plus} size={22} width={2.2} />Something else</button>
        </>}
      </section>
      <section className="c2" aria-label="Your spaces and privacy">
        {spaces.length ? <div className="cds"><h3>Your spaces</h3><p className="foot">Everything about one condition, together.</p><ul className="cdl">{spaces.map(([m, x]) => <li key={m.key}><button onClick={() => (READY.includes(m.key) ? onSpace(m.key) : open(x))}><span><b>{kindOf(x).name}</b><span className="s">{held[m.key] || kindOf(x).about}</span></span><Icon d={RIGHT} width={2} /></button></li>)}</ul></div> : null}
        <div className="cds"><h3>Only what you tell FEMME</h3><p className="foot">FEMME never decides that you have a condition. You add it, change it or remove it, and nobody sees it unless you share it.</p></div>
      </section>
    </>
  );

  // ---- the sheets
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, more = held[space?.key];
  const when = () => <><p className="lab">When were you told?</p><Chips label="When were you told?" list={[['T', 'This month'], ['P', 'Earlier'], ['N', 'Not sure']]} value={form.w} onPick={(w) => set({ w })} />
    {form.w === 'P' ? <div className="cdd"><label className="cdf">Year<input className="inp" inputMode="numeric" maxLength={4} placeholder={String(+today.slice(0, 4) - 5)} value={form.y} onChange={(ev) => set({ y: ev.target.value.replace(/\D/g, '') })} /></label><label className="cdf">Month <span>If you know</span><select className="inp" value={form.m} onChange={(ev) => set({ m: +ev.target.value })}><option value={0}>Not sure</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label></div> : null}</>;
  const body = () => {
    if (sheet === 'help') return <HelpNow resources={help} />;
    if (sheet === 'add') return <form onSubmit={(ev) => { ev.preventDefault(); next(); }} noValidate><Chips label="Common ones" list={kindsFor(stage).map((k) => [k.code, k.name])} value={form.own ? '' : form.kind} onPick={(k) => set({ kind: k, own: '' })} /><label className="cdf">Or write its name<input className="inp" maxLength={160} autoComplete="off" placeholder="As your doctor said it" value={form.own} onChange={(ev) => set({ own: ev.target.value })} /></label>{wrong}<div className="two"><button type="submit" className="go">Next</button></div></form>;
    if (sheet === 'sure') return <form onSubmit={(ev) => { ev.preventDefault(); add(); }} noValidate><Chips label="Has a doctor told you?" list={[['ACTIVE', 'Yes'], ['UNDER_INVESTIGATION', 'It is being checked'], ['NO', 'No, I wonder if I do']]} value={form.sure} onPick={(sure) => set({ sure })} />
      {form.sure === 'ACTIVE' ? when() : null}
      {form.sure === 'NO' ? <><p className="cdo">Then FEMME will not add it. Log what you feel, and you will have something clear to show a doctor.</p><div className="two"><button type="button" className="go" onClick={() => { shut(); onLog(); }}>Log a symptom</button></div></> : <>{wrong}<div className="two"><button type="submit" className="go" disabled={off}>{busy === 'add' ? 'Saving…' : 'Add it'}</button>{form.straight ? null : <button type="button" className="ln" disabled={off} onClick={() => step('add')}>Back</button>}</div></>}</form>;
    if (!c) return null;
    if (sheet === 'one') return <><p className="cdo">{tellOf(c)}</p>{c.description ? <p className="cdo">{c.description}</p> : null}
      {!kind ? <p className="cdo s">There is no special space for this one yet. FEMME still keeps it in your history.</p> : !space ? null : space.enabled ? <p className="cdo s">{more ? `In your ${lower(kind.name)} space: ${more}.` : more === '' ? `Your ${lower(kind.name)} space has nothing in it yet.` : `Your ${lower(kind.name)} space is on.`}{READY.includes(space.key) ? '' : ' Its own screen is coming next.'}</p>
        : <><p className="cdo s">A space keeps everything about it together: {/^[A-Z]{2}/.test(kind.about) ? kind.about : kind.about[0].toLowerCase() + kind.about.slice(1)}.</p>{wrong}<div className="two"><button className="go" disabled={off} onClick={() => flip(true)}>{busy === 'space' ? 'Starting…' : `Start my ${lower(kind.name)} space`}</button></div></>}
      {space?.enabled ? wrong : null}{space?.enabled && READY.includes(space.key) ? <div className="two"><button className="go" disabled={off} onClick={() => { shut(); setTimeout(() => onSpace(space.key), 0); }}>Open my {lower(kind.name)} space</button></div> : null}<div className="cde"><button className="txt" disabled={off} onClick={() => { setForm(formOf(c)); step('edit'); }}>Change this</button>{space?.enabled ? <button className="txt" disabled={off} onClick={() => flip(false)}>Turn off its space</button> : null}<button className="txt" disabled={off} onClick={() => step('drop')}>Remove it</button></div></>;
    if (sheet === 'edit') return <form onSubmit={(ev) => { ev.preventDefault(); saveEdit(); }} noValidate><p className="lab">How is it now?</p><Chips label="How is it now?" list={NOWS} value={form.status} onPick={(status) => set({ status })} />{form.status === 'UNDER_INVESTIGATION' ? null : when()}<label className="cdf">A note <span>Only if you like</span><textarea className="inp" rows={2} maxLength={2000} placeholder="What helps, who looks after it" value={form.note} onChange={(ev) => set({ note: ev.target.value })} /></label>{wrong}<div className="two"><button type="submit" className="go" disabled={off}>{busy === 'edit' ? 'Saving…' : 'Save'}</button></div></form>;
    return <><p className="cdo">Your symptoms, medicines and results stay, but they will no longer be linked to it. Check-ins about it stop. This cannot be undone.</p>{isOver(c) ? null : <p className="cdo s">If it is over, you can mark it as over instead.</p>}{wrong}<div className="two"><button className="go" disabled={off} onClick={drop}>{busy === 'drop' ? 'Removing…' : 'Remove'}</button>{isOver(c) ? null : <button className="ln" disabled={off} onClick={over}>Mark as over</button>}</div></>;
  };
  const title = { help: 'Get help now', add: 'What is it called?', sure: sheet === 'sure' ? `Has a doctor told you that you have ${lower(nameOf(form) || '')}?` : '', one: c?.name, edit: c?.name, drop: `Remove ${lower(c?.name ?? '')}?` }[sheet];
  const inert = sheet || covered ? { inert: true } : {};

  return (
    <div className={`fm fu sg mj ev1 cd1${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Conditions</h1><button className="help" onClick={() => show('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !list ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your conditions</p></section> : main()}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet && title ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {body()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.what}</span>{toast.undo ? <button disabled={off} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
