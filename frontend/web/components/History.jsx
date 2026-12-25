'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/history.css';
import { api } from '../lib/api';
import { BAD, BIRTH, ENDED, FRESH, KIND, OFTEN, OTHERS, PARTS, SAID, STAY, TREE, WAYS, WHO, allergyWords, answerPath, backBody, byGravity, changeBody, formOf, grave, has, label, low, methodName, methodWords, nameOf, newBody, newest, pregnancyName, pregnancyWords, shared, small, tellOf, withReason, wrong, yearOf } from '../lib/history.js';
import { ICON as I } from '../lib/icons.js';
import { HelpNow, Icon, Nav, helpResources } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', RIGHT = 'M9 5l7 7-7 7', LISTS = ['al', 'fa', 'pr', 'bc'];
const NONE = { al: 'None I know of', op: 'No, and no conditions either', fa: 'Nothing I know of', pr: 'Never pregnant', bc: 'Never used any' };
const ASK = { al: 'Has a medicine, a food or anything else ever given you a reaction?', op: 'Have you had an operation, a treatment in hospital or a night there?', pr: 'Any pregnancy, however it ended. Only if you want to.', bc: 'What you use now, or used before.', fp: 'Doctors often ask how old you were.' };
const ADD = { al: 'Add an allergy', op: 'Add one', pr: 'Add a pregnancy', bc: 'Add a method', fp: 'Add my age' }, TITLE = { al: 'Allergies', op: 'Operations and hospital stays', pr: 'Pregnancies', bc: 'Birth control', fp: 'First period' };

/** What doctors ask about, in one place and only as she tells it. It lies over whatever opened it. */
export default function History({ today, night, covered, at = 0, onLog, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [lit, setLit] = useState('');
  const [path, setPath] = useState([]), [form, setForm] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), working = useRef(false), keys = useRef(new Map());
  const here = path.at(-1) ?? null, sheet = here?.sheet ?? '', k = here?.k ?? 'al';
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her history
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [medical, first, ...lists] = await Promise.all([api('GET', '/health/profile/me/medical-history'), api('GET', PARTS.fp), ...LISTS.map((part) => api('GET', PARTS[part]))]);
      if (!live.current || me !== turnNo.current) return;
      setData({ rows: { op: medical.events, ...Object.fromEntries(LISTS.map((part, i) => [part, lists[i].items])) }, fp: first.item, conditions: medical.conditions.length, said: { op: medical.assertion?.kind, fp: first.assertion?.kind, ...Object.fromEntries(LISTS.map((part, i) => [part, lists[i].assertion?.kind])) } });
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ health: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet && !then.current) { window.history.pushState({ health: true }, ''); if (working.current) return; if (path.length > 1) { setErr(''); setPath((p) => p.slice(0, -1)); } else shut(); return; }
    closed.current = true;
    onClose(then.current, changed.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], first = all[0], end = all.at(-1);
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); end.focus(); } else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);

  // ---- small things
  const goBack = useRef(false);
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const open = (step, start = null) => { if (!path.length) last.current = document.activeElement; setErr(''); setToast(null); if (step.sheet === 'help') helpResources().then((r) => live.current && setHelp(r), lost); if (start) setForm(start); setPath((p) => [...p, step]); };
  const shut = (saved) => { if (working.current && saved !== true) return; setPath([]); setErr(''); goBack.current = true; };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  const set = (o) => { setErr(''); setForm((f) => ({ ...f, ...o })); };
  const rows = data?.rows ?? { al: [], op: [], fa: [], pr: [], bc: [] }, x = here?.id ? (rows[k] ?? []).find((y) => y.id === here.id) ?? null : null;
  const put = (part, change) => setData((d) => ({ ...d, rows: { ...d.rows, [part]: change(d.rows[part]) } })), setSaid = (part, kind) => setData((d) => ({ ...d, said: { ...d.said, [part]: kind } }));
  const swap = (part, got) => put(part, (l) => l.map((y) => (y.id === got.id ? got : y)));
  /** One thing at a time, so that two quick taps never save twice. In a sheet, what went wrong is said there. */
  const run = async (what, work, inSheet) => {
    if (working.current) return;
    working.current = true; setBusy(what); setErr('');
    try { await work(); changed.current = true; } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) { working.current = false; if (path.length) shut(); load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else if (inSheet) setErr(words(error, 'That didn’t save.')); else tell(words(error, 'That didn’t save.'));
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never adds it twice. */
  const once = async (where, body) => {
    const name = where + JSON.stringify(body), key = keys.current.get(name) ?? crypto.randomUUID();
    keys.current.set(name, key);
    try { const got = await api('POST', where, body, key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };

  // ---- what she can do
  const add = (part, more) => open({ sheet: 'form', k: part }, { ...FRESH[part], ...more }), see = (part, y) => () => open({ sheet: 'one', k: part, id: y.id });
  const save = () => {
    if (k === 'fp') return saveFirst();
    const bad = wrong(k, form, rows[k], x, today);
    if (bad) return setErr(bad);
    if (!x) return run('save', async () => {
      const got = await once(PARTS[k], newBody(k, form)), before = data.said[k];
      put(k, (l) => [got, ...l]); setSaid(k, null); shut(true);
      tell('Added', () => run('undo', async () => { await api('DELETE', `${PARTS[k]}/${got.id}`); put(k, (l) => l.filter((y) => y.id !== got.id)); if (before && !rows[k].length) { await api('PUT', answerPath(k), { kind: before }); setSaid(k, before); } tell('Undone'); }));
    }, true);
    const body = changeBody(k, x, form);
    if (!Object.keys(body).length) return shut();
    run('save', async () => {
      const got = await api('PATCH', `${PARTS[k]}/${x.id}`, withReason(k, x, body));
      swap(k, got); shut(true);
      tell('Changed', () => run('undo', async () => { swap(k, await api('PATCH', `${PARTS[k]}/${x.id}`, withReason(k, got, backBody(x, body)))); tell('Undone'); }));
    }, true);
  };
  const saveFirst = () => {
    const was = data.fp, bad = wrong('fp', form, [], was, today), body = changeBody('fp', was, form);
    if (bad) return setErr(bad);
    if (!Object.keys(body).length) return shut();
    run('save', async () => {
      const got = await api('PUT', PARTS.fp, withReason('fp', was, body)), before = data.said.fp;
      setData((d) => ({ ...d, fp: got, said: { ...d.said, fp: null } })); shut(true);
      tell('Saved', () => run('undo', async () => { const back = await api('PUT', PARTS.fp, withReason('fp', got, was ? backBody(was, body) : { menarcheAgeYears: null })); setData((d) => ({ ...d, fp: back })); if (before) { await api('PUT', answerPath('fp'), { kind: before }); setSaid('fp', before); } tell('Undone'); }));
    }, true);
  };
  const drop = () => run('drop', async () => { await api('DELETE', `${PARTS[k]}/${x.id}`); put(k, (l) => l.filter((y) => y.id !== x.id)); shut(true); tell('Removed'); }, true);
  const answer = (part, kind) => run('answer', async () => {
    await api('PUT', answerPath(part), { kind }); setSaid(part, kind);
    tell(kind === 'NONE_KNOWN' ? 'Saved' : 'OK. This part stays empty.', () => run('undo', async () => { await api('DELETE', answerPath(part)); setSaid(part, null); tell('Undone'); }));
  });
  const unsay = (part) => run('answer', async () => { await api('DELETE', answerPath(part)); setSaid(part, null); });

  // ---- the page
  const off = !!busy, plus = <Icon d={I.plus} size={22} width={2.2} />, chev = <Icon d={RIGHT} width={2} />;
  const row = (part, y, name, what) => <li key={y.id}><button onClick={see(part, y)}><span><b>{name}</b><span className="s">{what}</span></span>{chev}</button></li>;
  const dated = (part, y, year, name, what) => <li key={y.id}><button className="hhy" onClick={see(part, y)}><span className="yr">{year || '—'}</span><span><b>{name}</b><span className="s">{what}</span></span>{chev}</button></li>;
  const answers = (part, first) => <>{first}{part !== 'fp' && (part !== 'op' || !data.conditions) ? <button className="ln" disabled={off} onClick={() => answer(part, 'NONE_KNOWN')}>{NONE[part]}</button> : null}<button className="txt" disabled={off} onClick={() => answer(part, 'PREFER_NOT_TO_SAY')}>I’d rather not say</button></>;
  const saidWords = (part) => (data.said[part] === 'PREFER_NOT_TO_SAY' ? 'You’d rather not say. That is fine.' : SAID[part]);
  const part = (name, full, there) => (
    <div className="hhs" role="group" aria-label={TITLE[name]}><h2>{TITLE[name]}</h2>
      {full ? there : data.said[name] ? <><p className="foot">{saidWords(name)}</p><div className="hha"><button className="txt" disabled={off} onClick={() => unsay(name)}>Change my answer</button></div></>
        : <><p className="foot">{ASK[name]}</p><div className="hha">{answers(name, <button className="add1" onClick={() => (name === 'fp' ? open({ sheet: 'form', k: 'fp' }, formOf('fp', data.fp)) : add(name))}>{plus}{ADD[name]}</button>)}</div></>}
      {full && name !== 'fp' ? <div className="hha"><button className="add1" onClick={() => add(name)}>{plus}{ADD[name]}</button></div> : null}
    </div>
  );
  const node = (r) => {
    const theirs = rows.fa.filter((y) => y.relative === r), on = lit && theirs.some((y) => has(y, lit)), name = label(WHO, r), spot = TREE[r];
    return <button key={r} className={`hhn${theirs.length ? ' has' : ''}${lit ? (on ? ' lit' : ' dim') : ''}`} style={spot ? { left: `${spot[0]}%`, top: spot[1] } : undefined} aria-label={theirs.length ? `${name}: ${theirs.map((y) => y.conditionText).join(', ')}` : `${name}: nothing added. Add`} onClick={() => (theirs.length ? open({ sheet: 'person', k: 'fa', who: r }) : add('fa', { r }))}><i aria-hidden="true">{theirs.length || '+'}</i>{name}</button>;
  };
  const family = () => {
    const groups = shared(rows.fa), more = OTHERS.filter((r) => rows.fa.some((y) => y.relative === r)), said = !rows.fa.length && data.said.fa;
    return (
      <div className="hhs" role="group" aria-label="Your family"><h2>Your family</h2><p className="foot">{rows.fa.length ? 'The number is how many things you have added. Tap anyone.' : said ? saidWords('fa') : 'Has anyone related to you by blood had a long-term illness? Tap them to add it.'}</p>
        <div className="hht"><svg viewBox="0 0 100 476" preserveAspectRatio="none" aria-hidden="true"><path d="M12.5 24H37.5M62.5 24H87.5M25 24V144M75 24V144M25 144H75M50 144V262M17 244H83M17 244V262M83 244V262M50 300V362M33 362H67M33 362V380M67 362V380" /></svg>{Object.keys(TREE).map(node)}<div className="hhu">You</div></div>
        {more.length ? <div className="hho">{more.map(node)}</div> : null}
        {groups.length ? <><h3>What your family has had</h3><p className="foot">Tap one to see who. It does not mean you will have it too.</p><ul className="cdl">{groups.map((g) => <li key={g.key}><button aria-pressed={lit === g.key} onClick={() => setLit(lit === g.key ? '' : g.key)}><span><b>{g.name}</b><span className="s">{g.words}</span></span></button></li>)}</ul></> : null}
        <div className="hha">{rows.fa.length ? <button className="add1" onClick={() => add('fa', { pick: true })}>{plus}Add a relative</button> : said ? <><button className="add1" onClick={() => add('fa', { pick: true })}>{plus}Add a relative</button><button className="txt" disabled={off} onClick={() => unsay('fa')}>Change my answer</button></> : answers('fa', <button className="add1" onClick={() => add('fa', { pick: true })}>{plus}Add a relative</button>)}</div>
      </div>
    );
  };
  const main = () => {
    const al = byGravity(rows.al), worst = al.filter(grave), rest = al.filter((y) => !grave(y)), age = data.fp?.menarcheAgeYears, since = yearOf(data.fp?.menarcheOn);
    return (
      <>
        <section className="c1" aria-label="Allergies, operations and family">
          {part('al', al.length > 0, <>{worst.map((y) => <button key={y.id} className="hhz" onClick={see('al', y)}><b>{y.substance}</b><span>{allergyWords(y)}</span><span className="hhw">Could be life-threatening</span></button>)}{rest.length ? <ul className="cdl">{rest.map((y) => row('al', y, y.substance, allergyWords(y)))}</ul> : null}<p className="foot" style={{ marginTop: 12 }}>FEMME does not check your medicines against these. Tell every doctor and chemist.</p></>)}
          {part('op', rows.op.length > 0, <ul className="cdl">{newest('op', rows.op).map((y) => dated('op', y, yearOf(y.occurredOn), y.title, [label(STAY, y.type), y.facilityName].filter(Boolean).join('. ')))}</ul>)}
          {family()}
        </section>
        <section className="c2" aria-label="Pregnancies, birth control and first period">
          {part('pr', rows.pr.length > 0, <ul className="cdl">{newest('pr', rows.pr).map((y) => dated('pr', y, y.status === 'ONGOING' ? 'Now' : yearOf(y.endedOn), pregnancyName(y), pregnancyWords(y)))}</ul>)}
          {part('bc', rows.bc.length > 0, <ul className="cdl">{newest('bc', rows.bc).map((y) => dated('bc', y, yearOf(y.startedOn), methodName(y), methodWords(y)))}</ul>)}
          {part('fp', !!(age || since), <><p className="foot">{age ? `You were ${age}.` : `In ${since}.`}</p><div className="hha"><button className="txt" onClick={() => open({ sheet: 'form', k: 'fp' }, formOf('fp', data.fp))}>Change</button></div></>)}
          <div className="hhs"><h2>Conditions and medicines</h2><p className="foot">These have their own pages.</p><div className="hha" style={{ gap: '4px 22px' }}><button className="txt" onClick={() => go('conditions')}>Conditions</button><button className="txt" onClick={() => go('medicines')}>Medicines</button></div></div>
          <div className="hhs"><h2>Yours to keep or share</h2><p className="foot">Leave out anything you like. Nobody sees this unless you share it.</p></div>
        </section>
      </>
    );
  };

  // ---- the sheets
  const wrongSaid = err ? <p className="err" role="alert">{err}</p> : null;
  const chips = (name, field, list, more) => <><p className="lab">{name}{more?.hint ? <span> {more.hint}</span> : null}</p><div className="chips" role="group" aria-label={name}>{list.map(([v, n]) => <button type="button" key={v} className="chip" aria-pressed={form[field] === v && !(more?.or && form[more.or].trim())} onClick={() => set({ [field]: more?.free && form[field] === v ? '' : v, ...(more?.or ? { [more.or]: '' } : {}) })}>{n}</button>)}</div></>;
  const line = (name, field, hint, sample, digits, max = 200) => <label className="cdf">{name}{hint ? <> <span>{hint}</span></> : null}<input className="inp" autoComplete="off" inputMode={digits ? 'numeric' : 'text'} maxLength={digits || max} placeholder={sample} value={form[field]} onChange={(ev) => set({ [field]: digits ? ev.target.value.replace(/\D/g, '') : ev.target.value })} /></label>;
  const year = (name, field = 'y') => line(name, field, 'If you know', String(+today.slice(0, 4) - 5), 4);
  const fields = {
    al: () => <>{line('What do you react to?', 'n', '', 'Penicillin, peanuts, dust')}{chips('What kind is it?', 'cat', KIND)}{line('What happens?', 're', 'Only if you like', 'Rash, swelling, sneezing', 0, 500)}{chips('How bad was the worst time?', 'sev', BAD)}{x ? chips('Do you still react to it?', 'st', [['ACTIVE', 'Yes'], ['RESOLVED', 'Not any more']]) : chips('Are you sure?', 'sus', [['', 'It has happened'], ['Y', 'I only suspect it']])}{year('Since which year?')}</>,
    op: () => <>{chips('What was it?', 't', STAY)}{line(form.t === 'HOSPITAL_ADMISSION' ? 'What were you in hospital for?' : 'What was done?', 'n', '', form.t === 'HOSPITAL_ADMISSION' ? 'Dengue fever' : form.t === 'TREATMENT' ? 'Iron drip' : 'Appendix removed', 0, 180)}{year('Which year?')}{form.t === 'TREATMENT' ? null : line('Where?', 'w', 'Only if you like', 'The hospital’s name')}</>,
    fa: () => <>{form.pick || x ? chips('Who is it?', 'r', WHO) : null}{OTHERS.includes(form.r) ? line(form.r === 'OTHER' ? 'Who are they to you?' : 'Which one?', 'd', form.r === 'OTHER' ? '' : 'Only if you like', form.r === 'OTHER' ? 'Great-grandmother' : 'Mother’s side', 0, 100) : null}{chips('What have they had?', 'n', OFTEN.map((n) => [n, n]), { or: 'own' })}{line('Or write it', 'own', '', 'In your own words')}{line('How old were they when it began?', 'age', 'If you know', '45', 3)}</>,
    pr: () => <>{chips('How did it end?', 'out', ENDED)}{form.out === 'OTHER' ? line('In your own words', 'own', '', '') : null}{year('Which year did it end?')}{form.out && form.out !== 'UNDISCLOSED' ? line('How many weeks?', 'wk', 'If you know', '39', 2) : null}{['LIVE_BIRTH', 'STILLBIRTH'].includes(form.out) ? <>{chips('How was the birth?', 'mode', BIRTH, { free: true, hint: 'Only if you like' })}{chips('How many babies?', 'many', [['1', 'One'], ['2', 'Twins'], ['3', 'Triplets']], { free: true, hint: 'Only if you like' })}</> : null}</>,
    bc: () => <>{x ? null : chips('Which one?', 'n', WAYS)}{form.n === 'OTHER' ? line('What is it?', 'own', '', '') : null}{chips('Do you use it now?', 'now', [['Y', 'Yes'], ['N', 'Not any more']])}{year('From which year?')}{form.now === 'N' ? year('Until which year?', 'ey') : null}</>,
    fp: () => <>{line('How old were you?', 'age', '', '13', 2)}{data.fp?.menarcheAgeYears ? <p className="foot" style={{ marginTop: 10 }}>Leave it empty to remove it.</p> : null}</>,
  };
  const body = () => {
    if (sheet === 'help') return <HelpNow resources={help} />;
    if (sheet === 'form') return <form onSubmit={(ev) => { ev.preventDefault(); save(); }} noValidate>{k === 'pr' ? <p className="cdo s">Fill in only what you want to.</p> : null}{fields[k]()}{wrongSaid}<div className="two"><button type="submit" className="go" disabled={off}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></form>;
    if (sheet === 'person') return <><ul className="cdl">{rows.fa.filter((y) => y.relative === here.who).map((y) => row('fa', y, y.conditionText, [y.relativeDetail, y.onsetAgeYears != null ? `From the age of ${y.onsetAgeYears}` : 'No age added'].filter(Boolean).join('. ')))}</ul><div className="two"><button className="go" onClick={() => add('fa', { r: here.who })}>Add another</button></div></>;
    if (!x) return null;
    if (sheet === 'one') return <>{tellOf(k, x).filter(Boolean).map((t) => <p className="cdo" key={t}>{t}</p>)}{x.status === 'ONGOING' ? <div className="two"><button className="go" onClick={() => go('home')}>Open Today</button></div> : <div className="cde"><button className="txt" onClick={() => open({ sheet: 'form', k, id: x.id }, formOf(k, x))}>Change this</button><button className="txt" onClick={() => open({ sheet: 'drop', k, id: x.id })}>Remove it</button></div>}</>;
    return <><p className="cdo">{k === 'pr' ? 'It goes from your history and your timeline, with everything you kept for it, photos too.' : k === 'fa' ? 'It goes from your history.' : 'It goes from your history and your timeline.'} This cannot be undone.</p>{wrongSaid}<div className="two"><button className="go" disabled={off} onClick={drop}>{busy === 'drop' ? 'Removing…' : 'Remove'}</button><button className="ln" disabled={off} onClick={() => shut()}>Keep it</button></div></>;
  };
  const title = sheet === 'help' ? 'Get help now' : sheet === 'person' ? `Your ${here.who === 'OTHER' ? 'wider family' : small(label(WHO, here.who))}` : sheet === 'form' ? (x ? (k === 'bc' ? nameOf(k, x) : 'Change this') : { al: 'Add an allergy', op: 'Add an operation or stay', fa: form?.pick || !form?.r || form.r === 'OTHER' ? 'Add a relative' : `What has your ${small(label(WHO, form.r))} had?`, pr: 'Add a pregnancy', bc: 'Add birth control', fp: 'Your first period' }[k]) : x ? (sheet === 'drop' ? k === 'pr' ? 'Remove this pregnancy?' : `Remove ${low(nameOf(k, x))}?` : nameOf(k, x)) : '';
  const inert = sheet || covered ? { inert: true } : {};

  return (
    <div className={`fm fu sg mj ev1 cd1 hh1${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Health history</h1><button className="help" onClick={() => open({ sheet: 'help' })}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !data ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your history</p></section> : main()}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet && title ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => shut()} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={`${sheet}${path.length}`} aria-label="Close" autoFocus onClick={() => shut()}><Icon d={X} width={2} /></button></div>
            {body()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status"><span>{toast.what}</span>{toast.undo ? <button disabled={off} onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
