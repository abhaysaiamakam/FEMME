'use client';
import { useEffect, useRef, useState } from 'react';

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
import { URGENT, backOf, bodyOf, counting, daysOfCounts, endOf, keep, leftLong, ringOf, running, saidOf, spanOf, start, takeBack, tap, tooLong } from '../lib/kicks.js';
import { HelpNow, Icon } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }), FEW = 5, KICK = 'M12 20.500C6 16 3.500 13 3.500 9.500a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z';

/** The kick counter. She taps, it keeps the time. It holds no number to reach and never tells her a count is fine; worry always leads to a call. */
export default function Kicks({ today, weeks, pregnancyId, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [list, setList] = useState(null), [failed, setFailed] = useState(''), [count, setCount] = useState(() => counting(pregnancyId)), [now, setNow] = useState(() => Date.now()), [every, setEvery] = useState(false), [form, setForm] = useState({ worried: false, note: '', atLast: false, end: 0 }), turnNo = useRef(0), HOME = `/health/pregnancy/${pregnancyId}/movement-sessions`;
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try { const got = (await api('GET', HOME)).data; if (sp.live.current && me === turnNo.current) setList(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'Your earlier counts can’t be read right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'one' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  const hold = (next) => { keep(next); setCount(next); setNow(Date.now()); };
  useEffect(() => { if (!count) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!count]);
  // the screen stays on while she counts, where the phone allows it
  useEffect(() => {
    if (!count || !navigator.wakeLock) return;
    let lock = null, over = false;
    const ask = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((l) => { if (over) l.release(); else lock = l; }, () => {}); };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { over = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
  }, [!!count]);

  // ---- counting
  const press = () => { const t = Date.now(); if (navigator.vibrate) { try { navigator.vibrate(18); } catch { /* not allowed here */ } } if (count && tooLong(count, t)) return finish(); sp.setToast(null); hold(count ? tap(count, t) : start(pregnancyId, t)); };
  const back = () => { const next = takeBack(count); hold(next); if (!next) tell('The count was cleared.'); };
  const finish = () => { const t = Date.now(); setForm({ worried: false, note: '', atLast: leftLong(count, t), end: t }); open('done'); };
  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const store = async (what, body) => { const got = await sp.once(HOME, body); if (!sp.live.current) return null; setList((l) => [got, ...(l ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt))); changed(); return got; };
  const undo = (got) => undone(async () => { await api('DELETE', `${HOME}/${got.id}`); setList((l) => l.filter((s) => s.id !== got.id)); });
  const save = () => run('save', async () => {
    const got = await store('save', bodyOf(count, endOf(count, form.end, form.atLast), form)); if (!got) return;
    hold(null);
    if (got.guidance) return sp.urgent(got.guidance);
    shut(true); tell(`${many(got.movements, 'movement')} saved`, undo(got));
  }, true);
  /** Her worry is written down with whatever she had counted. The call to make is on screen before, during and after. */
  const worry = () => run('worry', async () => {
    const t = new Date().toISOString(), got = await store('worry', count ? bodyOf(count, endOf(count, Date.now(), leftLong(count, Date.now())), { worried: true }) : { startedAt: t, endedAt: t, movements: 0, worried: true }); if (!got) return;
    if (count) hold(null);
    shut(true); tell('Written down. Please make the call.', undo(got));
  }, true);
  const drop = () => run('drop', async () => { const was = one; await api('DELETE', `${HOME}/${was.id}`); if (!sp.live.current) return; setList((l) => l.filter((s) => s.id !== was.id)); shut(true); changed(); tell('Deleted', undone(async () => { const got = await api('POST', HOME, backOf(was), crypto.randomUUID()); setList((l) => [got, ...l].sort((a, b) => b.startedAt.localeCompare(a.startedAt))); })); }, true);

  // ---- the page
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, ring = count ? ringOf(count, Math.max(now, count.at.at(-1))) : null, C = 2 * Math.PI * 148, n = count?.at.length ?? 0;
  const dayName = (d) => (d === today ? 'Today' : d === shift(today, -1) ? 'Yesterday' : say.long(d));
  const alarm = <button className="kka" onClick={() => open('worry')}><span><b>Moving less than usual, or not at all?</b>Don’t count first. See who to call now.</span><Icon d={RIGHT} width={2} /></button>;
  const counter = () => (
    <section className="kkc" aria-label="Count movements">
      <div className={`kkr${count ? ' on' : ''}`}>
        <svg viewBox="0 0 320 320" aria-hidden="true">
          <circle className="tr" cx="160" cy="160" r="148" />{[0, 1, 2, 3].map((i) => <path key={i} className="tk" d="M160 3v9" transform={`rotate(${i * 90} 160 160)`} />)}
          {ring ? <><circle className="ar" cx="160" cy="160" r="148" transform="rotate(-90 160 160)" strokeDasharray={`${(ring.hours ? 1 : ring.part) * C} ${C}`} />{ring.dots.map((d, i) => <circle key={i} className={i === n - 1 ? 'dt new' : 'dt'} cx={d.x} cy={d.y} r="7" />)}</> : null}
        </svg>
        <button className="kkt" onClick={press} aria-label={count ? 'Add a movement' : 'Start counting with the first movement'}>{count ? <><b key={n}>{n}</b><span>Tap for each</span></> : <><Icon d={KICK} size={54} width={1.5} /><span>Tap at the first movement</span></>}</button>
      </div>
      <p className="vh" role="status">{count ? many(n, 'movement') : ''}</p>
      {count ? <><p className="kkw"><b role="timer">{running(now - count.from)}</b><span>since {clock(count.from)}</span></p><div className="kkb"><button className="ln" onClick={back}>Take one back</button><button className="go" onClick={finish}>Finish</button></div></>
        : <p className="kkh">Kicks, rolls, swishes and nudges all count. The ring is one hour, with a dot for each movement.</p>}
    </section>
  );
  const days = daysOfCounts(list ?? []), shown = every ? days : days.slice(0, FEW);
  const before = () => (
    <section className="pcs"><h2>Your earlier counts</h2>
      {failed ? <p className="cdo" role="alert">{failed} <button className="txt" onClick={() => load()}>Try again</button></p> : !list ? <p className="cdo" role="status">Opening your counts…</p> : days.length ? <><ul className="cdl">{shown.flatMap((d) => d.list.map((s) => <li key={s.id}><button onClick={() => open('one', s)}><span><b>{saidOf(s)}</b><span className="s">{dayName(d.day)}, {clock(s.startedAt)}{s.worried && s.movements ? '. You were worried' : ''}</span></span>{Date.parse(s.endedAt) > Date.parse(s.startedAt) ? <span className="kkd">{spanOf(s)}</span> : null}</button></li>))}</ul>{days.length > FEW ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : 'Show all'}</button> : null}</> : <p className="cdo">Each count you save is kept here, so you can show it to your midwife or doctor.</p>}</section>
  );
  const about = () => <section className="pcs"><h2>Get to know the usual pattern</h2><p className="cdo">Every baby has their own. FEMME sets no number to reach, and a count can’t tell you that all is well. What matters is a change from what is usual for yours.</p>{weeks < 25 ? <p className="cdo">Many women first feel movements between about 16 and 25 weeks. Tell your midwife or doctor when you first do.</p> : null}<p className="foot">For demonstration, not yet checked by a doctor. Written from the NHS.</p></section>;
  const calls = (g) => <><p className="kkg" role="alert">{g.body}</p><a className="kkl" href="tel:112">Call 112</a><p className="foot">112 is the emergency number in India. Use it if you can’t reach your care team or feel very unwell.</p></>;

  // ---- the sheets
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'worry') return <>{calls(URGENT)}{wrong}<div className="cde"><button className="txt" disabled={wait} onClick={worry}>{busy === 'worry' ? 'Saving…' : 'Write down that I was worried'}</button></div></>;
    if (sheet === 'done' && count) return <><p className="kkn"><b>{n}</b> {n === 1 ? 'movement' : 'movements'} in {spanOf({ startedAt: new Date(count.from).toISOString(), endedAt: new Date(endOf(count, form.end, form.atLast)).toISOString() })}</p>
      {leftLong(count, form.end) && !tooLong(count, form.end) ? <><p className="lab">When did you stop?</p><div className="chips" role="group" aria-label="When did you stop?"><button className="chip" aria-pressed={form.atLast} onClick={() => set({ atLast: true })}>At the last one, {clock(count.at.at(-1))}</button><button className="chip" aria-pressed={!form.atLast} onClick={() => set({ atLast: false })}>Just now</button></div></> : null}
      <button className="sws" role="switch" aria-checked={form.worried} onClick={() => set({ worried: !form.worried })}><span><b>I’m worried about it</b><span className="s">Fewer, weaker or different from usual</span></span><span className="sk" aria-hidden="true" /></button>
      {form.worried ? calls(URGENT) : null}
      <label className="cdf">A note <span>Only if you like</span><input className="inp" autoComplete="off" maxLength={300} value={form.note} placeholder="After dinner, lying on my left side" onChange={(e) => set({ note: e.target.value })} /></label>
      {wrong}<div className="two"><button className="go" disabled={wait} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button><button className="ln" disabled={wait} onClick={() => shut()}>Not yet</button></div><button className="txt wkx" disabled={wait} onClick={() => { hold(null); shut(); tell('Not saved.'); }}>Throw this count away</button></>;
    if (sheet === 'one' && one) return <><ul className="pcf"><li><span>Day</span><b>{say.long(one.startedAt.slice(0, 10) === today ? today : days.find((d) => d.list.some((s) => s.id === one.id))?.day ?? today)}</b></li><li><span>From</span><b>{clock(one.startedAt)}{Date.parse(one.endedAt) > Date.parse(one.startedAt) ? ` to ${clock(one.endedAt)}` : ''}</b></li><li><span>Movements</span><b>{one.movements}</b></li></ul>{one.note ? <p className="cdo">“{one.note}”</p> : null}{one.guidance ? <><h3 className="kkq">You said you were worried</h3>{calls(one.guidance)}</> : null}<div className="cde"><button className="txt" onClick={() => setSheet('drop')}>Delete this count</button></div></>;
    if (sheet === 'drop') return <><p className="cdo">{saidOf(one)}, {clock(one.startedAt)}. It goes from your earlier counts.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('one')}>Keep it</button></div></>;
    return null;
  };
  // the counter never waits for the earlier counts, and works even when they cannot be read
  return <Space sp={sp} root="kk1" name="Kick counter" night={night} ready="open" titles={{ worry: 'Call now', done: 'Finish this count', one: one ? saidOf(one) : '', drop: 'Delete this count?' }} inside={inside}><div className="kkm">{alarm}{counter()}</div><div className="wkr">{before()}{about()}</div></Space>;
}
