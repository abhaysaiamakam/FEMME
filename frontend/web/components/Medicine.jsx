'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../lib/api';
import { shift } from '../lib/day.js';
import { ICON as I } from '../lib/icons.js';
import { clock } from '../lib/log.js';
import { COLOUR, FEEL, FORM, HOURS, LEADS, STRONG, aboutBody, aboutForm, aboutOf, byNeed, dayWords, doneWords, goneWords, isLive, linesOf, longDay, noticeBody, noticeForm, noticedWords, packOf, planWords, reminderWords, shortDay, waiting, withOwn } from '../lib/meds.js';
import { dayWord } from '../lib/measures.js';
import { Icon, guidance } from './parts.jsx';

const LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', ALL = '/health/medication-reminders';
/** One medicine, drawn as what it is. Once marked, only its outline is left, with a tick or a dash. */
export function Pill({ form, i = 0, st = '' }) {
  const [, whole, part, line] = FORM[form] ?? FORM.TABLET;
  return <svg className={`mdp${st ? ' out' : ''}`} viewBox="0 0 48 48" aria-hidden="true">{st ? null : <><path d={whole} fill={COLOUR[i % COLOUR.length]} fillRule="evenodd" />{part ? <path d={part} fill="#fff4e4" /> : null}</>}<path className="o" d={whole} />{st ? <path className="v" d={st === 'T' ? 'M17 24.5l5 5 9.5-11' : 'M17 24h14'} /> : line ? <path className="o" d={line} /> : null}</svg>;
}
const Switch = ({ name, sub, on, busy, onFlip }) => <div className="mgw"><span><b>{name}</b><span className="s">{sub}</span></span><button type="button" className="sw" role="switch" aria-checked={on} aria-label={name} disabled={busy} onClick={onFlip}><i /></button></div>;
const Chips = ({ list, value, label, busy, onPick }) => <div className="chips" role="group" aria-label={label}>{list.map(([v, name]) => <button type="button" key={v} className="chip" aria-pressed={value === v} disabled={busy} onClick={() => onPick(v)}>{name}</button>)}</div>;

/**
 * One medicine, for the Medicines screen: its page, and what its own sheets show. The screen keeps the medicine, its doses
 * and the sheet itself, so a mark made here and a mark made in the pill box are the same mark.
 */
export function useMedicine({ med, i, today, now, stamp, busy, err, setErr, run, tell, show, shut, lost, words, once, mark, took, open, stop, again, setMed }) {
  const [info, setInfo] = useState(null), [failed, setFailed] = useState(''), [back, setBack] = useState(0), [day, setDay] = useState(today), [form, setForm] = useState(null), [note, setNote] = useState(null);
  const id = med?.id, path = `/health/medications/${id}`, current = useRef(id);
  current.current = id;
  const load = async () => {
    if (!id) return;
    setFailed('');
    try {
      const [set, prefs, past, notes] = await Promise.all([api('GET', `${path}/reminders`), api('GET', `${ALL}/preferences`), api('GET', `${path}/reminders/history?limit=20`), api('GET', `${path}/reactions`)]);
      if (current.current === id) setInfo({ set, prefs, past: past.data, notes });
    } catch (error) { if (!lost(error) && current.current === id) setFailed(words(error, 'This part didn’t open.')); }
  };
  const again1 = async () => { const past = await api('GET', `${path}/reminders/history?limit=20`); if (current.current === id) setInfo((x) => x && { ...x, past: past.data }); };
  useEffect(() => {
    setInfo(null); setBack(0); setDay(today);
    if (!id) return undefined;
    load();
    // a reminder can come while she is looking
    const tick = setInterval(() => again1().catch(() => {}), 60000);
    return () => clearInterval(tick);
  }, [id]);
  const seen = useRef(stamp);
  useEffect(() => { if (seen.current === stamp) return; seen.current = stamp; load(); }, [stamp]);
  const pack = useMemo(() => (med ? packOf(med, back, today, now) : null), [med, back, today, now]);
  if (!med) return { page: () => null, sheet: () => null, title: {} };

  const live = isLive(med), need = byNeed(med, now), rows = linesOf([med], day, now), due = info ? waiting(info.past, med, now) : null, off = !!busy;
  const change = (more) => { setErr(''); setForm((f) => ({ ...f, ...more })); };
  // ---- reminders
  const remind = (more) => run('remind', async () => { const { enabled, leadMinutes, paused, recordMissed, missedAfterHours } = { ...info.set, ...more }; const set = await api('PUT', `${path}/reminders`, { enabled, leadMinutes, paused, recordMissed, missedAfterHours }); setInfo((x) => ({ ...x, set })); if ('enabled' in more) tell(enabled ? 'Reminders are on' : 'Reminders are off'); });
  const prefer = (more) => run('prefer', async () => { const prefs = await api('PUT', `${ALL}/preferences`, { ...info.prefs, ...more }); setInfo((x) => ({ ...x, prefs })); });
  const later = (minutes) => run('later', async () => { const got = await api('POST', `${ALL}/${due.id}/snooze`, { minutes }); setInfo((x) => ({ ...x, past: x.past.map((r) => (r.id === got.id ? { ...r, status: 'PLANNED' } : r)) })); tell(`FEMME will remind you again at ${clock(got.snoozedUntil)}`); });
  // ---- what she noticed, and the details
  const inSheet = (what, work) => run(what, async () => {
    setErr('');
    try { await work(); } catch (error) { if (lost(error)) return; if (error.status === 409 || error.status === 404) { load(); setErr('This changed somewhere else. Close it and open it again to see the newest.'); } else setErr(words(error, 'That didn’t save.')); }
  });
  const setNotes = (fn) => setInfo((x) => x && { ...x, notes: fn(x.notes) });
  const openNote = (r = null) => { setNote(r); setForm(noticeForm(r, today)); show('note'); };
  const saveNote = () => {
    const { error, body } = noticeBody(form, today);
    if (error) return setErr(error);
    return inSheet('note', async () => {
      const got = note ? await api('PATCH', `${path}/reactions/${note.id}`, { ...body, expectedRevision: note.revision }) : await once(`note ${id} ${JSON.stringify(body)}`, 'POST', `${path}/reactions`, body);
      setNotes((l) => (note ? l.map((x) => (x.id === got.id ? got : x)) : [got, ...l]));
      shut(true);
      const found = await guidance(got);
      if (found?.body) return tell(found.body);
      return note ? tell('Changed') : tell('Saved, so you can tell your doctor or pharmacist', () => run('undo', async () => { await api('DELETE', `${path}/reactions/${got.id}`); setNotes((l) => l.filter((x) => x.id !== got.id)); tell('Undone'); }));
    });
  };
  const dropNote = () => inSheet('drop', async () => {
    await api('DELETE', `${path}/reactions/${note.id}`);
    setNotes((l) => l.filter((x) => x.id !== note.id)); shut(true); tell('Removed');
  });
  const saveAbout = () => {
    const body = aboutBody(med, form);
    if (body.startedOn?.value > today) return setErr('That day has not come yet.');
    if (!Object.keys(body).length) return shut();
    return inSheet('about', async () => { setMed(await api('PATCH', path, { ...body, expectedRevision: med.revision })); shut(true); tell('Saved'); });
  };

  const about = aboutOf(med, today), notes = [...(info?.notes ?? [])].sort((a, b) => (b.startedOn?.value ?? '').localeCompare(a.startedOn?.value ?? '') || b.reportedAt.localeCompare(a.reportedAt));
  const turn = (n) => { setBack(n); setDay(n ? shift(today, -28 * n) : today); };
  const page = (onAll) => (
    <>
      <section className="c1" aria-label="Your last weeks">
        <button className="txt mgb" onClick={onAll}>All medicines</button>
        {due ? (
          <div className="mgn" role="group" aria-label="Your reminder"><h2>Time for {med.name}, {clock(due.line.at)}</h2>
            <div className="two"><button className="a1" disabled={off} onClick={() => mark([due.line], 'T', `${med.name} taken`)}>I took it</button><button className="a2" disabled={off} onClick={() => mark([due.line], 'S', `${med.name} skipped`)}>Skip this one</button></div>
            <p>Remind me again in</p><div className="z">{[[10, '10 min'], [30, '30 min'], [60, '1 hour']].map(([n, name]) => <button key={n} disabled={off} onClick={() => later(n)}>{name}</button>)}</div>
          </div>
        ) : null}
        <div className="mgh"><Pill form={med.formCode} i={i} /><p>{med.strength ? <b>{med.strength}</b> : null}{live ? planWords(med, now) : goneWords(med, today)}</p></div>
        {live && need ? <div className="two" style={{ maxWidth: 340 }}><button className="go" disabled={off} onClick={() => { turn(0); took(med); }}>I took it now</button></div> : null}
        <div className="pick" style={{ marginTop: 18 }}><button className="icon" aria-label="Four weeks earlier" disabled={pack.first} onClick={() => turn(back + 1)}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{shortDay(pack.from, today)} to {shortDay(pack.to, today)}<span className="s">{pack.sum}</span></p><button className="icon" aria-label="Four weeks later" disabled={!back} onClick={() => turn(back - 1)}><Icon d={RIGHT} width={2} /></button></div>
        <div className="mgp"><div className="wd" aria-hidden="true">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <span key={w}>{w}</span>)}</div>
          <div className="pk" role="group" aria-label="Four weeks, one bubble for each day">{pack.days.map((d) => <button key={d.day} aria-pressed={d.day === day} aria-label={dayWords(d)} disabled={d.ahead} onClick={() => setDay(d.day)}><span className={`bb${d.lines.length ? d.lines.length > 1 ? ' b2' : '' : ' no'}`}>{d.lines.slice(0, d.lines.length > 2 ? 1 : 2).map((l) => <Pill key={l.key} form={med.formCode} i={i} st={l.st} />)}{d.lines.length > 2 ? <small>+{d.lines.length - 1}</small> : null}</span><span className={d.ahead ? 'off' : ''}>{Number(d.day.slice(8))}</span></button>)}</div>
        </div>
        <p className="foot">{pack.timed ? 'A tick is taken and a dash is skipped. A pill still in its bubble is not marked. Tap a day to change it.' : need ? 'A tick is a day you took it.' : 'No doses in these weeks.'}</p>
        <div className="mdh"><h2>{day === today || day === shift(today, -1) ? dayWord(day, today) : longDay(day)}</h2>{rows.length ? null : <p>{need ? 'Not taken' : 'No dose on this day'}</p>}</div>
        {rows.length ? <ul className="mdd u">{rows.map((l) => (
          <li key={l.key}><Pill form={med.formCode} i={i} /><span><b>{clock(l.at)}</b>{l.st ? doneWords(l).includes(' at ') ? <span className="s">{doneWords(l)}</span> : null : l.dose ? <span className="s">Not confirmed. Did you take it?</span> : l.later ? <span className="s">Later today</span> : null}</span>
            {l.wait ? null : <span className="bt"><button className="mdk" aria-pressed={l.st === 'T'} aria-label={`${clock(l.at)}, taken`} disabled={off} onClick={() => mark([l], l.st === 'T' ? '' : 'T', l.st === 'T' ? 'Unmarked' : 'Marked as taken')}>{l.st === 'T' ? 'Taken' : 'I took it'}</button>
              {l.later || !l.scheduleId || (l.dose && !l.dose.scheduledFor) ? null : <button className="mdk q" aria-pressed={l.st === 'S'} aria-label={`${clock(l.at)}, skipped`} disabled={off} onClick={() => mark([l], l.st === 'S' ? '' : 'S', l.st === 'S' ? 'Unmarked' : 'Marked as skipped')}>{l.st === 'S' ? 'Skipped' : 'Skip'}</button>}</span>}
          </li>))}</ul> : null}
      </section>
      <section className="c2" aria-label="About this medicine">
        {failed ? <div className="mgs" role="alert"><p>{failed}</p><button className="txt" onClick={load}>Try again</button></div> : !info ? <p className="mgs foot" role="status">Opening reminders and notes</p> : (
          <>
            {live && !need ? <div className="mgs"><h3>Reminders</h3><Switch name="Remind me" sub={reminderWords(info.set, info.prefs, med, now)} on={info.set.enabled} busy={off} onFlip={() => remind({ enabled: !info.set.enabled })} />
              {info.set.enabled ? <><Chips label="When should it come?" list={withOwn(LEADS, info.set.leadMinutes, (v) => `${v} min before`)} value={info.set.leadMinutes} busy={off} onPick={(leadMinutes) => remind({ leadMinutes })} /><p className="foot">A reminder can come late, or not at all. Set an alarm you trust as well.</p><button className="txt" onClick={() => show('rem')}>More about reminders</button></> : null}</div> : null}
            <div className="mgs"><h3>What you noticed</h3>{notes.length ? <ul className="mgl">{notes.map((r) => <li key={r.id} className="go1"><button onClick={() => openNote(r)}><span><b>{r.name}</b><span className="s">{noticedWords(r, today)}</span></span><Icon d={RIGHT} width={2} /></button></li>)}</ul> : <p className="foot">Anything new since you started it? Keep it here, so you can tell your doctor or pharmacist.</p>}
              <div className="acts1"><button className="add1" onClick={() => openNote()}><Icon d={I.plus} size={22} width={2.2} />Add what you noticed</button></div></div>
          </>
        )}
        <div className="mgs"><h3>About it</h3>{about.length ? <ul className="mgl">{about.map(([n, v]) => <li key={n}><span className="s">{n}</span><b>{v}</b></li>)}</ul> : <p className="foot">What it is for, how to take it, who gave it to you. Add what you like.</p>}<button className="txt" style={{ marginTop: 6 }} onClick={() => { setForm(aboutForm(med)); show('about'); }}>{about.length ? 'Change these' : 'Add details'}</button></div>
        <div className="mge">{live ? <><button className="txt" disabled={off} onClick={() => open(med)}>Change name or times</button><button className="txt" disabled={off} onClick={() => stop(med)}>{busy === 'stop' ? 'Saving…' : 'I no longer take this'}</button></> : <button className="go" disabled={off} onClick={() => again(med)}>{busy === 'again' ? 'Saving…' : 'I take it again'}</button>}</div>
        <p className="foot" style={{ marginTop: 14 }}>FEMME never tells you to start, stop or change a medicine. Your doctor or pharmacist can.</p>
      </section>
    </>
  );

  const sheet = (kind) => {
    if (kind === 'rem') return info ? (
      <>
        <div style={{ marginTop: 12 }}><Switch name="Pause for now" sub="No reminders for this medicine until you turn it back on" on={info.set.paused} busy={off} onFlip={() => remind({ paused: !info.set.paused })} />
          <Switch name="Note it if I don’t answer" sub={info.set.recordMissed ? 'It is kept as “not confirmed”. You can always change it.' : 'FEMME leaves the day open'} on={info.set.recordMissed} busy={off} onFlip={() => remind({ recordMissed: !info.set.recordMissed })} />
          {info.set.recordMissed ? <Chips label="After how long?" list={withOwn(HOURS, info.set.missedAfterHours, (v) => `${v} hour${v === 1 ? '' : 's'}`)} value={info.set.missedAfterHours} busy={off} onPick={(missedAfterHours) => remind({ missedAfterHours })} /> : null}</div>
        <p className="lab" style={{ marginTop: 24 }}>For all your medicines</p>
        <div style={{ marginTop: 8 }}><Switch name="Pause every reminder" sub="Your medicines and times stay as they are" on={info.prefs.pausedAll} busy={off} onFlip={() => prefer({ pausedAll: !info.prefs.pausedAll })} />
          <Switch name="Name the medicine in emails" sub="Off, an email only says you have a reminder" on={info.prefs.detailedEmail} busy={off} onFlip={() => prefer({ detailedEmail: !info.prefs.detailedEmail })} />
          <Switch name="Email during quiet hours" sub="For a dose late at night" on={info.prefs.emailInQuietHours} busy={off} onFlip={() => prefer({ emailInQuietHours: !info.prefs.emailInQuietHours })} /></div>
      </>
    ) : null;
    const wrong = err ? <p className="err" role="alert">{err}</p> : null;
    if (kind === 'note' && form && 'feel' in form) return (
      <form onSubmit={(ev) => { ev.preventDefault(); saveNote(); }} noValidate>
        <Chips label="What did you notice?" list={FEEL.map((x) => [x, x])} value={form.feel} onPick={(feel) => change({ feel })} />
        {form.feel === FEEL.at(-1) ? <label className="mdf">What was it?<input className="inp" maxLength={160} placeholder="In your own words" value={form.other} onChange={(ev) => change({ other: ev.target.value })} /></label> : null}
        <p className="lab">How strong was it? <span>Only if you like</span></p><Chips label="How strong was it?" list={form.strong === 'VERY_SEVERE' ? [...STRONG, ['VERY_SEVERE', 'Very severe']] : STRONG} value={form.strong} onPick={(v) => change({ strong: form.strong === v ? '' : v })} />
        <p className="lab">When did it start?</p><Chips label="When did it start?" list={[...(note && form.when === 'keep' ? [['keep', 'As it was']] : []), ['today', 'Today'], ['yesterday', 'Yesterday'], ['other', 'Another day']]} value={form.when} onPick={(when) => change({ when })} />
        {form.when === 'other' ? <input className="inp" type="date" aria-label="The day it started" max={today} value={form.date} onChange={(ev) => change({ date: ev.target.value })} /> : null}
        <label className="mdf">Anything else? <span>Only if you like</span><textarea className="inp" rows={2} maxLength={4000} placeholder="An hour after taking it" value={form.text} onChange={(ev) => change({ text: ev.target.value })} /></label>
        <p className="mgu"><b>Trouble breathing, or a swollen face, lips or throat?</b> <a href="tel:112">Call 112 now</a></p>
        {wrong}<div className="two"><button type="submit" className="go" disabled={off}>{busy === 'note' ? 'Saving…' : 'Save'}</button>{note ? <button type="button" className="ln" disabled={off} onClick={dropNote}>Remove</button> : null}</div>
      </form>
    );
    if (kind === 'about' && form && 'since' in form) return (
      <form onSubmit={(ev) => { ev.preventDefault(); saveAbout(); }} noValidate>
        {[['reasonText', 'What is it for?', 'Low iron', 500], ['instructions', 'How do you take it?', 'After food', 4000], ['prescribedBy', 'Who gave it to you?', 'A doctor, or you bought it', 180]].map(([k, name, hint, most]) => <label className="mdf" key={k}>{name}<input className="inp" maxLength={most} placeholder={hint} value={form[k]} onChange={(ev) => change({ [k]: ev.target.value })} /></label>)}
        <label className="mdf">Taking it since<input className="inp" type="date" max={today} value={form.since} onChange={(ev) => change({ since: ev.target.value })} /></label>
        {wrong}<div className="two"><button type="submit" className="go" disabled={off}>{busy === 'about' ? 'Saving…' : 'Save'}</button></div>
      </form>
    );
    return null;
  };
  return { page, sheet, title: { rem: 'More about reminders', note: note ? 'What you noticed' : 'What did you notice?', about: 'About this medicine' } };
}
