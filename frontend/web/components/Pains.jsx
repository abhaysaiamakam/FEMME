'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/birth.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { running } from '../lib/kicks.js';
import { LASTED, aloud, begin, bodyOf, clear, firstCall, forgot, hills, lately, refused, rowsOf, sent, short, stop, timing } from '../lib/pains.js';
import { warningsFor } from '../lib/pregnancy.js';
import { HelpNow, Icon } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }), FEW = 8;
const WAVE = 'M0 14C30 2 60 2 90 14S150 26 180 14 240 2 270 14 330 26 360 14 420 2 450 14 510 26 540 14 600 2 630 14 690 26 720 14V600H0Z';

/** The contraction timer. One big button; what is timed is never lost. It never tells her that she can wait. */
export default function Pains({ today, weeks, pregnancyId, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [held, setHeld] = useState(() => timing(pregnancyId)), [now, setNow] = useState(() => Date.now()), [every, setEvery] = useState(false), [ended, setEnded] = useState(0), turnNo = useRef(0), sending = useRef(false), told = useRef(null), HOME = `/health/pregnancy/${pregnancyId}/contractions`;
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const next = await api('GET', HOME); if (!sp.live.current || me !== turnNo.current) return;
      setGot(next); setFailed('');
      // said once, when the ones she has just timed reach it; after that it stays at the top of the page
      if (next.patternReachesLimit && told.current === false) sp.open('pattern', next.guidance);
      told.current = !!next.patternReachesLimit;
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'Your earlier ones can’t be read right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'one' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  const from = held.from, on = from > 0;
  const show = () => { if (sp.live.current) { setHeld(timing(pregnancyId)); setNow(Date.now()); } };

  /** Sends what waits, one after the other. Each keeps its key, so trying again never adds it twice. */
  const send = async (first) => {
    if (sending.current) return;
    sending.current = true;
    let last = null;
    try {
      for (let w; (w = timing(pregnancyId).queue.find((x) => !x.bad));) {
        try { last = await api('POST', HOME, { startedAt: w.startedAt, endedAt: w.endedAt }, w.key); sent(pregnancyId, w.key); show(); } catch (error) {
          if (error.status && error.status < 500 && ![401, 408, 429].includes(error.status)) { refused(pregnancyId, w.key, error.message); show(); continue; }
          if (sp.lost(error)) return;
          if (first) tell('Not sent yet. It is kept here, and FEMME keeps trying.');
          break;
        }
      }
    } finally { sending.current = false; }
    if (!last || !sp.live.current) return;
    changed(); await load(true);
    if (first && sp.live.current) tell(`${aloud(last.durationSeconds)}, saved`, undone(async () => { await api('DELETE', `${HOME}/${last.id}`); await load(true); }));
  };
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), on ? 250 : 1000); return () => clearInterval(t); }, [on]);
  useEffect(() => { send(); const again = () => send(), t = setInterval(again, 15_000); window.addEventListener('online', again); return () => { clearInterval(t); window.removeEventListener('online', again); }; }, []);
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock = null, over = false;
    const ask = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((l) => { if (over) l.release(); else lock = l; }, () => {}); };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { over = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}); };
  }, [on]);

  const end = (to) => { stop(pregnancyId, to, crypto.randomUUID()); show(); send(true); };
  const press = () => {
    const t = Date.now(); if (navigator.vibrate) { try { navigator.vibrate(on ? [18, 60, 18] : 18); } catch { /* not allowed here */ } }
    sp.setToast(null);
    if (!on) { begin(pregnancyId, t); show(); } else if (forgot(from, t)) { setEnded(t); open('forgot'); } else end(t);
  };
  const drop = () => run('drop', async () => {
    const was = one;
    if (was.waiting) { sent(pregnancyId, was.id); show(); shut(true); return tell('Deleted'); }
    await api('DELETE', `${HOME}/${was.id}`); if (!sp.live.current) return;
    shut(true); changed(); await load(true);
    tell('Deleted', undone(async () => { await api('POST', HOME, bodyOf(was.from, was.to), crypto.randomUUID()); await load(true); }));
  }, true);

  // ---- the page
  const rows = rowsOf(got?.data ?? [], held.queue), last = rows.at(-1), hour = lately(rows, now), first = firstCall(weeks), recent = last && now - last.from < 3_600_000, newest = [...rows].reverse(), shown = every ? newest : newest.slice(0, FEW);
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, reach = got?.patternReachesLimit ? got.guidance : null, secs = (now - from) / 1000;
  const call = <><a className="kkl" href="tel:112">Call 112</a><p className="foot">112 is the emergency number in India. Use it if you can’t reach your care team or feel very unwell.</p></>;
  const alarm = reach ? <section className="panel pnr" role="alert"><h2>{reach.title}</h2><p>{reach.body}</p><a href="tel:112">Call 112</a></section>
    : <button className="kka" onClick={() => open('first')}><span><b>{first.ask}</b>Don’t time them first. See who to call now.</span><Icon d={RIGHT} width={2} /></button>;
  const big = on ? running(now - from) : recent ? running(now - last.from) : '';
  const button = (
    <button className={`pnb${on ? ' on' : ''}`} onClick={press} aria-label={on ? 'It has stopped' : 'One is starting'}>
      <svg className="pnw" viewBox="0 0 720 600" preserveAspectRatio="none" aria-hidden="true" style={{ transform: `translateY(${on ? Math.max(4, 88 - Math.min(1, secs / 75) * 84) : 101}%)` }}><path d={WAVE} /></svg>
      <span className="pnt">{big ? <><b role="timer">{big}</b><span>{on ? 'since it started' : 'since the last one started'}</span></> : null}</span>
      <span className="pnd">{on ? 'Tap when it stops' : last ? 'Tap when the next one starts' : 'Tap when one starts'}</span>
    </button>
  );
  const list = hills(rows, from, now);
  const tide = () => <figure className="pnf"><svg viewBox="0 0 350 98" role="img" aria-label={`The last half hour: ${list.length ? many(list.length, 'contraction') : 'none timed'}`}>{list.map((h) => <path key={h.id} className={h.live ? 'live' : ''} d={h.d} />)}<path className="ln0" d="M0 97H350" /></svg><figcaption><span>Half an hour ago</span><span>Now</span></figcaption></figure>;
  const facts = () => <section className="pcs"><h2>In the last hour</h2><dl className="pn3"><div><dt>Timed</dt><dd>{hour.count}</dd></div><div><dt>Apart</dt><dd>{hour.apart === null ? '–' : short(hour.apart >= 60 ? Math.round(hour.apart / 30) * 30 : hour.apart)}</dd></div><div><dt>Each lasts</dt><dd>{hour.lasted === null ? '–' : short(hour.lasted)}</dd></div></dl><p className="foot">Apart is counted from the start of one to the start of the next. A pattern can’t tell you that you can wait.</p></section>;
  const before = () => (
    <section className="pcs"><h2>The last 24 hours</h2>
      {failed ? <p className="cdo" role="alert">{failed} <button className="txt" onClick={() => load()}>Try again</button></p> : null}
      {rows.length ? <><ul className="cdl pnl"><li className="pnh" aria-hidden="true"><span>Started</span><span>Lasted</span><span>Apart</span></li>{shown.map((r) => <li key={r.id}><button onClick={() => open('one', r)} aria-label={`Started ${clock(r.from)}, lasted ${aloud(r.lasted)}${r.apart === null ? '' : `, ${short(r.apart)} after the one before`}${r.waiting ? ', not sent yet' : ''}`}><span><b>{clock(r.from)}</b>{r.waiting ? <span className="s">{r.bad ? 'Not saved' : 'Not sent yet'}</span> : null}</span><span>{short(r.lasted)}</span><span>{r.apart === null ? '–' : short(r.apart)}</span></button></li>)}</ul>{rows.length > FEW ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `Show all ${rows.length}`}</button> : null}</>
        : failed ? null : got ? <p className="cdo">Each one you time is listed here, so you can read it out when you call.</p> : <p className="cdo" role="status">Opening your list…</p>}</section>
  );
  const about = () => <section className="pcs"><h2>When to call</h2><p className="cdo">{!reach && got?.guidance?.body ? got.guidance.body : 'If you are worried at any time, or you think labour has started, contact your maternity unit, midwife or doctor. This app cannot tell you that you can wait.'}</p><p className="foot">For demonstration, not yet checked by a doctor.</p></section>;

  // ---- the sheets
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'first') return <><p className="kkg" role="alert">{first.body}</p>{call}<h3 className="kkq">Also call for</h3><ul className="pnc">{warningsFor(Math.max(weeks || 37, 28) * 7).filter((w) => weeks < 37 || !/before 37/.test(w)).map((w) => <li key={w}>{w}</li>)}</ul></>;
    if (sheet === 'pattern') return <><p className="kkg" role="alert">{one?.body}</p>{call}</>;
    if (sheet === 'forgot') return <><p className="cdo">It has been running for {short((ended - from) / 1000)}. About how long did it last?</p><div className="chips" role="group" aria-label="About how long did it last?">{LASTED.map(([s, n]) => <button key={s} className="chip" onClick={() => { shut(true); end(from + s * 1000); }}>{n}</button>)}</div><p className="cdo">Pain that does not let go? Call your care team now.</p><div className="two"><button className="go" onClick={() => { shut(true); if (ended - from > 59 * 60_000) { tell('One can’t be longer than an hour. Choose about how long it lasted.'); return; } end(ended); }}>It lasted until now</button><button className="ln" onClick={() => shut()}>It is still on</button></div><button className="txt wkx" onClick={() => { clear(pregnancyId); show(); shut(); tell('Not saved.'); }}>Throw this one away</button></>;
    if (sheet === 'one' && one) return <><ul className="pcf"><li><span>Started</span><b>{clock(one.from)}</b></li><li><span>Stopped</span><b>{clock(one.to)}</b></li><li><span>Lasted</span><b>{short(one.lasted)}</b></li>{one.apart === null ? null : <li><span>After the one before</span><b>{short(one.apart)}</b></li>}</ul>{one.bad ? <p className="err" role="alert">FEMME could not save this one. {one.bad}</p> : one.waiting ? <p className="cdo">This is only on this phone for now. FEMME keeps trying to save it while the app is open.</p> : null}<div className="cde"><button className="txt" onClick={() => setSheet('drop')}>Delete this one</button></div></>;
    if (sheet === 'drop') return <><p className="cdo">The one at {clock(one.from)} goes from your list.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('one')}>Keep it</button></div></>;
    return null;
  };
  // the timer never waits for the list, and works without a connection
  return <Space sp={sp} root="pn1" name="Contraction timer" night={night} ready="open" titles={{ first: 'Call now', pattern: one?.title ?? 'Call now', forgot: 'Did it stop earlier?', one: one ? clock(one.from) : '', drop: 'Delete this one?' }} inside={inside}><div className="pnm">{alarm}{button}<p className="vh" role="status">{on ? 'Timing' : ''}</p>{tide()}</div><div className="wkr">{facts()}{before()}{about()}</div></Space>;
}
