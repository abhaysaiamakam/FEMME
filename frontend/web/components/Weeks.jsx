'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/weeks.css';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ENDED } from '../lib/history.js';
import { age, reading, warningsFor } from '../lib/pregnancy.js';
import { BASES, DATE_ASK, KINDS, baseName, bellyAt, careWith, datingBody, datingWrong, endBody, endWrong, glowOf, inWeek, kindAt, kindName, partName, placeOf, rangeFor, stageAfter } from '../lib/weeks.js';
import BodyView from './BodyView.jsx';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const LEFT = 'M15 5l-7 7 7 7', LIST = '/health/profile/me/pregnancies', VIEW = { rot: 0.82, tilt: 0.03, zoom: 1.03, at: [0, -0.1, 0.3] };
const NEW = { basis: '', date: '', weeks: '', days: '', embryo: '' };

/** Week by week: her body as it changes, what the reviewed reading says about each week, and what she noticed herself. It never says what is normal for her. */
export default function Weeks({ today, night, covered, stamp, onLog, onKicks, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [chosen, setChosen] = useState(null), [texts, setTexts] = useState({}), [every, setEvery] = useState(false), [form, setForm] = useState(null), turnNo = useRef(0), asked = useRef(new Set()), body = useRef(null);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const mine = (await api('GET', LIST)).items.find((p) => p.status === 'ONGOING') ?? null, home = mine ? `/health/pregnancy/${mine.id}` : '';
      const [sum, notes, dating] = mine ? await Promise.all([api('GET', `${home}/summary`), api('GET', `${home}/body-changes`), api('GET', `${home}/dating`)]) : [null, { data: [] }, { entries: [] }];
      const over = mine ? '' : (await quiet(api('GET', '/life-stage')))?.suggestions?.find((x) => x.code === 'PREGNANCY_RECORD_ENDED')?.basedOn.id ?? '';
      if (!sp.live.current || me !== turnNo.current) return;
      setData({ over, mine, home, sum: sum?.state === 'DATED' ? sum : null, notes: notes.data, entries: dating.entries });
      if (sum?.state === 'DATED') read(chosen ?? sum.gestationalAge.weeks);
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'note', undate: 'dates', date: 'dates', end: 'dates' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, setOne, wait, busy, err, one, sheet } = sp;

  // ---- the week on show
  const sum = data?.sum, total = sum?.gestationalAge.totalDays ?? 0, mine = Math.floor(total / 7), due = sum?.estimatedDueDate, [lo, hi] = rangeFor(mine), week = Math.min(hi, Math.max(lo, chosen ?? mine)), here = week === mine, notes = data?.notes ?? [];
  const keyOf = (w) => `pregnancy-home-week-${String(w).padStart(2, '0')}`;
  /** null: there is no reading for it. undefined: on its way, or it could not be read. */
  const read = (w) => { const k = keyOf(w); if (w < 5 || w > 40 || asked.current.has(k)) return; asked.current.add(k); api('GET', `/content/${k}?language=en`).then((item) => sp.live.current && setTexts((t) => ({ ...t, [k]: item })), (error) => { if (error.status !== 404) asked.current.delete(k); if (!sp.lost(error)) setTexts((t) => ({ ...t, [k]: error.status === 404 ? null : 'lost' })); }); };
  const slow = useRef(0), to = (w) => { const next = Math.min(hi, Math.max(lo, w)); setChosen(next === mine ? null : next); setEvery(false); clearTimeout(slow.current); slow.current = setTimeout(() => sp.live.current && read(next), 120); };
  const glow = useMemo(() => (due ? glowOf(notes, due, week) : {}), [notes, due, week]), text = texts[keyOf(week)], words = reading(text === 'lost' ? null : text), own = due ? inWeek(notes, due, week) : [];

  // ---- her notes
  const write = (category = '', note = null) => { setForm(note ? { category: note.category, note: note.note, day: note.day } : { category, note: '', day: today }); if (note) { setErr(''); setOne(note); setSheet('write'); } else open('write'); };
  const put = (list) => setData((d) => ({ ...d, notes: [...list].sort((a, b) => b.day.localeCompare(a.day) || String(b.createdAt).localeCompare(String(a.createdAt))) }));
  const PATH = `${data?.home}/body-changes`;
  const save = () => {
    if (!form.category) return setErr('Choose what has changed.');
    if (!form.note.trim()) return setErr('Write a few words about it.');
    if (!form.day || form.day > today) return setErr('Choose a day that has already come.');
    const now = { day: form.day, category: form.category, note: form.note.trim() }, was = one;
    run('note', async () => {
      if (was) {
        const part = Object.fromEntries(Object.entries(now).filter(([k, v]) => was[k] !== v));
        if (!Object.keys(part).length) return shut(true);
        const got = await api('PATCH', `${PATH}/${was.id}`, { ...part, expectedRevision: was.revision }); if (!sp.live.current) return;
        put([got, ...notes.filter((n) => n.id !== was.id)]); shut(true); changed();
        return tell('Changed', undone(async () => { const back = await api('PATCH', `${PATH}/${was.id}`, { ...Object.fromEntries(Object.keys(part).map((k) => [k, was[k]])), expectedRevision: got.revision }); setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === back.id ? back : n)) })); }));
      }
      const got = await sp.once(PATH, now); if (!sp.live.current) return;
      put([got, ...notes]); shut(true); changed(); if (due) to(Math.min(hi, Math.max(lo, +(placeOf(got.day, due).match(/\d+/)?.[0] ?? mine))));
      tell('Saved', undone(async () => { await api('DELETE', `${PATH}/${got.id}`); setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== got.id) })); }));
    }, true);
  };
  const drop = () => run('drop', async () => {
    const was = one; await api('DELETE', `${PATH}/${was.id}`); if (!sp.live.current) return;
    put(notes.filter((n) => n.id !== was.id)); shut(true); changed();
    tell('Deleted', undone(async () => { const got = await api('POST', PATH, { day: was.day, category: was.category, note: was.note }, crypto.randomUUID()); setData((d) => ({ ...d, notes: [got, ...d.notes].sort((a, b) => b.day.localeCompare(a.day)) })); }));
  }, true);

  // ---- the date her weeks are counted from, and the end of the pregnancy
  const saveDate = () => {
    const bad = datingWrong(F, today); if (bad) return setErr(bad);
    run('date', async () => {
      // a pregnancy she never wrote down is made first, once
      const id = data.mine?.id ?? (await sp.once(LIST, { status: 'ONGOING' })).id, got = await sp.once(`/health/pregnancy/${id}/dating`, datingBody(F)); if (!sp.live.current) return;
      setChosen(null); shut(true); await load(true); changed(); document.querySelector('.wk1 .scroll')?.scrollTo(0, 0);
      tell(got.governing ? 'Saved. Your weeks follow this date now.' : 'Saved. The due date you were given is still the one used.');
    }, true);
  };
  const undate = () => run('drop', async () => { await api('DELETE', `${data.home}/dating/${one.id}`); if (!sp.live.current) return; setChosen(null); shut(true); await load(true); changed(); tell('Deleted'); }, true);
  /** The record first, then her stage. If the second part fails, trying again does only that part. */
  const finish = () => {
    const bad = endWrong(form, today); if (bad) return setErr(bad);
    run('end', async () => {
      if (data.mine.status === 'ONGOING') { const got = await api('PATCH', `${LIST}/${data.mine.id}`, endBody(form, data.mine.revision)); if (!sp.live.current) return; setData((d) => ({ ...d, mine: { ...d.mine, ...got, status: 'ENDED' } })); data.mine.status = 'ENDED'; }
      const stage = stageAfter(form.out), now = await api('GET', '/life-stage');
      if (now.current?.stage !== stage) await sp.once('/life-stage/transitions', { stage, supportingRecord: { kind: 'PREGNANCY', id: data.mine.id } });
      if (!sp.live.current) return;
      shut(true); changed(); sp.go('home');
    }, true);
  };

  // ---- the page
  const F = { ...NEW, ...form };
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); }, chev = <Icon d={RIGHT} width={2} />;
  const chips = (name, field, list) => <div className="chips" role="group" aria-label={name}>{list.map(([v, n]) => <button key={v} className="chip" aria-pressed={F[field] === v} onClick={() => set({ [field]: v })}>{n}</button>)}</div>;
  const line = (label, field, more) => <label className="cdf">{label}<input className="inp" autoComplete="off" value={F[field]} onChange={(e) => set({ [field]: e.target.value })} {...more} /></label>;
  const row = (n, where) => <li key={n.id}><button onClick={() => open('note', n)}><span><b>{n.note}</b><span className="s">{[kindName(n.category), where ? placeOf(n.day, due) : null, say.date(n.day)].filter(Boolean).join(', ')}</span></span>{chev}</button></li>;
  const picture = `A woman’s body in week ${week} of pregnancy${own.length ? `. You noted: ${own.map((n) => kindName(n.category)).join(', ')}` : ''}`;
  const hero = () => (
    <section className="wkh" aria-label="Your week">
      <BodyView ref={body} part="" own="" cam={VIEW} bump={bellyAt(week)} glow={glow} night={night} label={picture} hint={notes.length ? '' : 'Tap where something has changed.'} onPart={(p) => write(kindAt(p))} onArea={() => {}} onList={() => write()} />
      <div className="wkt"><h2 aria-live="polite">Week {week}</h2><p>{here ? `${age(total)} today` : partName(week)}</p></div>
      <div className="wks"><button className="icon" aria-label="The week before" disabled={week <= lo} onClick={() => to(week - 1)}><Icon d={LEFT} width={2} /></button><input type="range" min={lo} max={hi} step="1" value={week} aria-label="Choose a week" aria-valuetext={`Week ${week}`} style={{ '--at': `${((week - lo) / (hi - lo)) * 100}%` }} onChange={(e) => to(+e.target.value)} /><button className="icon" aria-label="The week after" disabled={week >= hi} onClick={() => to(week + 1)}><Icon d={RIGHT} width={2} /></button></div>
      <div className="wkb">{here ? <span>{partName(week)}</span> : <button className="txt" onClick={() => to(mine)}>Back to week {mine}</button>}</div>
    </section>
  );
  const reads = () => (words ? <>
    <section className="pcs"><h2>Your body in week {week}</h2><p className="wkl">{words.notice}</p><p className="cdo">{words.mind}</p></section>
    <section className="pcs"><h2>Your baby in week {week}</h2><p className="wkl">{words.growing}</p>{words.size ? <p className="cdo">{words.size}</p> : null}</section>
  </> : <section className="pcs"><h2>Your body in week {week}</h2><p className="cdo">{text === 'lost' ? <>This could not load. <button className="txt" onClick={() => read(week)}>Try again</button></> : week < 5 ? 'The weekly reading begins at 5 weeks.' : week > 40 ? 'The weekly reading ends at 40 weeks. Your care team will guide you from here.' : text === null ? 'FEMME has no reading for this week yet.' : 'Opening the reading for this week…'}</p></section>);
  const list = every ? notes : own, rest = notes.length - own.length;
  const noticed = () => (
    <section className="pcs"><h2>What you noticed{every ? '' : ` in week ${week}`}</h2>
      {list.length ? <ul className="cdl">{(every ? list : list.slice(0, 20)).map((n) => row(n, every))}</ul> : <p className="cdo">{notes.length ? 'Nothing written for this week.' : 'Tight clothes, darker skin, thicker hair, a sore back. Write it in your own words and it stays on this week.'}</p>}
      <div className="acts1"><button className="add1" onClick={() => write()}><Icon d="M12 5v14M5 12h14" size={20} width={2.2} />Add a change</button>{rest > 0 || every ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Only this week' : `See all ${notes.length}`}</button> : null}</div>
      <p className="foot">Only you can see these. They are not on your timeline.</p></section>
  );
  const call = () => <section className="panel wkw" aria-label="When to call"><h2>Call your care team now if you have</h2><ul>{warningsFor(total).map((w) => <li key={w}>{w}</li>)}</ul><p>Do not wait for your next visit. If you cannot reach them or feel very unwell, call 112.</p>{mine >= 20 ? <button className="wkk" onClick={onKicks}>Your baby’s movements</button> : null}<a href="tel:112">Call 112</a></section>;
  const dates = () => <section className="pcs"><h2>Your dates</h2><ul className="pcf"><li><span>{due < today ? 'Due date was' : 'Due date'}</span><b>{say.date(due)} {due.slice(0, 4)}</b></li><li><span>Counted from</span><b>{baseName[sum.governing.basis]}</b></li></ul><button className="ln wkd" onClick={() => open('dates')}>See or change</button></section>;
  const page = () => <><div className="wkm">{hero()}</div><div className="wkr">{noticed()}{reads()}{call()}{dates()}<p className="foot">The weekly reading is for demonstration, not yet checked by a doctor. It is written from the NHS and the WHO, and it can’t tell you how you or your baby are doing.</p></div></>;

  const dateForm = () => <>
    <p className="lab">What do you know?</p>{chips('What do you know?', 'basis', BASES)}
    {F.basis ? line(DATE_ASK[F.basis], 'date', { type: 'date', ...(F.basis === 'CLINICIAN_DUE_DATE' ? { min: shift(today, -28), max: shift(today, 280) } : { max: today, min: shift(today, -308) }) }) : null}
    {F.basis === 'ULTRASOUND' ? <><p className="lab">How far along did it say you were?</p><div className="cdd">{line('Weeks', 'weeks', { inputMode: 'numeric', maxLength: 2, placeholder: '12' })}{line('Days', 'days', { inputMode: 'numeric', maxLength: 1, placeholder: '3' })}</div></> : null}
    {F.basis === 'IVF_TRANSFER' ? <><p className="lab">How old was the embryo?</p>{chips('How old was the embryo?', 'embryo', [['3', '3 days'], ['5', '5 days'], ['6', '6 days']])}</> : null}
    {wrong}<div className="two"><button className="go" disabled={wait} onClick={saveDate}>{busy === 'date' ? 'Saving…' : 'Save'}</button></div></>;
  /** Her record says it ended, but her stage does not yet: she is never asked for a due date then. */
  const settle = (stage) => run('settle', async () => { await sp.once('/life-stage/transitions', { stage, supportingRecord: { kind: 'PREGNANCY', id: data.over } }); if (!sp.live.current) return; changed(); sp.go('home'); });
  const first = () => (data.over ? <section className="wkf"><h2 className="fph">This pregnancy has ended in your records</h2><p className="cdo">Choose what Today should show now.</p><div className="cde wkv"><button className="go" disabled={wait} onClick={() => settle('PREGNANCY_ENDED')}>A quiet Today</button><button className="ln" disabled={wait} onClick={() => settle('POSTPARTUM')}>Recovery after a birth</button><button className="txt" onClick={() => setData((d) => ({ ...d, over: '' }))}>I’m pregnant again</button></div></section>
    : <section className="wkf"><h2 className="fph">When is your baby due?</h2><p className="cdo">With one date FEMME can show your week, your baby and what to look out for. It is an estimate. The date from your doctor always comes first.</p>{sheet ? null : dateForm()}{data.mine ? <div className="wke"><button className="txt" onClick={ending}>My pregnancy has ended</button></div> : null}</section>);
  const ending = () => { setForm({ out: '', own: '', date: '' }); if (sheet) { setErr(''); setSheet('end'); } else open('end'); };

  // ---- the sheets
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'write' && form) return <><p className="lab">What has changed?</p>{chips('What has changed?', 'category', KINDS)}{careWith(form.category, mine) ? <p className="wkc" role="alert">{careWith(form.category, mine)}</p> : null}
      <label className="cdf">In your own words<textarea className="inp" maxLength={500} rows={3} value={form.note} placeholder="My rings feel tight in the evening" onChange={(e) => set({ note: e.target.value })} /></label>
      {line('When did you notice it?', 'day', { type: 'date', max: today })}{wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'note' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'note' && one) return <><p className="wkl">{one.note}</p><p className="cdo">{kindName(one.category)}. {due ? `${placeOf(one.day, due)}, ` : ''}{say.long(one.day)}.</p>{careWith(one.category, mine) ? <p className="wkc">{careWith(one.category, mine)}</p> : null}<div className="cde"><button className="txt" onClick={() => write('', one)}>Change this</button><button className="txt" onClick={() => setSheet('drop')}>Delete it</button></div></>;
    if (sheet === 'drop') return <><p className="cdo">“{one.note}” goes from your notes.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('note')}>Keep it</button></div></>;
    if (sheet === 'dates') return <><p className="cdo">{sum?.method}</p><ul className="cdl">{data.entries.map((e) => <li key={e.id}><button onClick={() => { setErr(''); setOne(e); setSheet('undate'); }}><span><b>{baseName[e.basis]}</b><span className="s">{say.date(e.basisDate)} {e.basisDate.slice(0, 4)}{e.basis === 'ULTRASOUND' ? `, ${age(e.ageDays)} that day` : ''}{e.governing ? '. Used now' : ''}</span></span>{chev}</button></li>)}</ul>
      {sum?.otherBases.some((o) => o.noted) ? <p className="cdo">Your dates are {many(Math.abs(sum.otherBases.find((o) => o.noted).differenceDays), 'day')} apart. Ask your care team which one to follow.</p> : null}
      <div className="two"><button className="go" onClick={() => { setErr(''); setForm(NEW); setSheet('date'); }}>Add another date</button></div><button className="txt wkx" onClick={ending}>My pregnancy has ended</button></>;
    if (sheet === 'date') return dateForm();
    if (sheet === 'undate') return <><p className="cdo">{baseName[one.basis]}, {say.date(one.basisDate)}. {data.entries.length === 1 ? 'It is the only date you have given, so your weeks stop showing until you add another.' : one.governing ? 'Your weeks will follow the next date you gave.' : 'Your weeks stay as they are.'}</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={undate}>{busy === 'drop' ? 'Deleting…' : 'Delete this date'}</button><button className="ln" onClick={() => setSheet('dates')}>Keep it</button></div></>;
    if (sheet === 'end' && form) return <><p className="cdo">Take your time. Tell FEMME only what you want to.</p><p className="lab">How did it end?</p>{chips('How did it end?', 'out', ENDED)}{form.out === 'OTHER' ? line('In your own words', 'own', { maxLength: 200 }) : null}
      {form.out && form.out !== 'UNDISCLOSED' ? line(form.out === 'LIVE_BIRTH' ? 'Which day was the birth?' : 'Which day, if you want to say', 'date', { type: 'date', max: today }) : null}
      {form.out ? <p className="cdo">{form.out === 'LIVE_BIRTH' ? 'Today will follow your recovery, your sleep and your baby’s feeds.' : 'Today becomes quiet. It no longer shows weeks or a baby.'} Everything you wrote is kept.</p> : null}
      {wrong}<div className="two"><button className="go" disabled={wait || !form.out} onClick={finish}>{busy === 'end' ? 'Saving…' : 'Save'}</button><button className="ln" onClick={() => shut()}>Not now</button></div></>;
    return null;
  };
  return <Space sp={sp} root="wk1" name="Week by week" night={night} opening="Opening your weeks" ready={failed ? 'failed' : !data ? 'wait' : sum ? 'open' : 'off'} failed={failed} onRetry={() => load()} off={data ? first() : null} titles={{ write: one ? 'Change this note' : 'Add a change', note: 'What you noticed', drop: 'Delete this note?', dates: 'Your dates', date: 'Add a date', undate: 'Delete this date?', end: 'Your pregnancy has ended' }} inside={inside}>{sum ? page() : null}</Space>;
}
