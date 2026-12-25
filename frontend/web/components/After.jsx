'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/care.css';
import { CALL, FLOW, HARM, WAYS, birthLine, flowOf, flowWords, moodsOf, noticed, sinceOf } from '../lib/after.js';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ago, aloud, lastOf, startOf } from '../lib/feeds.js';
import { MOODS } from '../lib/moods.js';
import { lineOf, sorted, until } from '../lib/visits.js';
import { Face, HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const PLUS = 'M12 5v14M5 12h14', rows = (got) => (Array.isArray(got) ? got : got?.data ?? []);

/** Her recovery after a birth: how long it has been, her bleeding day by day, how she is, and the way to help. FEMME shows; it never says "normal". */
export default function After({ today, night, covered, stamp, onLog, onFeeds, onVisits, onChanged, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [form, setForm] = useState({ day: '', way: '', alive: null }), turnNo = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setGot(null); }
    try {
      const [after, bleed, moods] = await Promise.all([api('GET', '/health/postpartum/overview').catch((e) => { if (e.status === 404) return null; throw e; }), quiet(api('GET', '/health/bleeding-days?limit=100')), quiet(api('GET', '/health/check-ins?limit=100'))]);
      const feeds = after?.birth.outcome === 'LIVE_BIRTH' ? await quiet(api('GET', `/health/feeding?from=${shift(today, -6)}&to=${today}`)) : null;
      if (sp.live.current && me === turnNo.current) setGot({ after, bleed: rows(bleed), moods: rows(moods), feeds: rows(feeds), part: !bleed || !moods });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, open, changed, setErr, wait, busy, err, sheet } = sp;
  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const born = () => {
    const bad = !form.day ? 'Choose the day.' : form.day > today ? 'That day is still to come. Check the date.' : form.alive === null ? 'Choose one, so FEMME says the right things.' : ''; if (bad) return setErr(bad);
    run('save', async () => { await sp.once('/health/profile/me/pregnancies', { status: 'ENDED', outcome: form.alive ? 'LIVE_BIRTH' : 'STILLBIRTH', endedOn: { value: form.day, precision: 'DAY' }, ...(form.way ? { deliveryMode: form.way } : {}) }); if (!sp.live.current) return; changed(); await load(true); tell('Saved'); }, true);
  };

  const b = got?.after?.birth, alive = b?.outcome === 'LIVE_BIRTH', wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const call = <button className="kka" onClick={() => open('call')}><span><b>Heavy bleeding, fever or strong pain?</b>Or very low? See who to call.</span><Icon d={RIGHT} width={2} /></button>;
  const first = () => <section className="af0"><h2 className="fph">When was the birth?</h2><p className="cdo">FEMME counts your weeks from that day.</p><label className="cdf">Day<input className="inp" type="date" max={today} value={form.day} onChange={(e) => set({ day: e.target.value })} /></label>
    <p className="lab">How was it? <span className="s">Only if you like</span></p><div className="chips" role="group" aria-label="How was it?">{WAYS.map(([k, n]) => <button key={k} className="chip" aria-pressed={form.way === k} onClick={() => set({ way: form.way === k ? '' : k })}>{n}</button>)}</div>
    <p className="lab">And your baby?</p><div className="chips" role="group" aria-label="And your baby?"><button className="chip" aria-pressed={form.alive === true} onClick={() => set({ alive: true })}>My baby was born alive</button><button className="chip" aria-pressed={form.alive === false} onClick={() => set({ alive: false })}>My baby was stillborn</button></div>{form.alive === false ? <p className="cdo">We are so sorry. This page will be about you, and will not speak of a baby’s care.</p> : null}
    {wrong}<div className="two"><button className="go" disabled={wait} onClick={born}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></section>;

  const page = () => {
    const flow = flowOf(got.bleed, b.endedOn, today), W = 350, step = W / flow.bars.length, mood = moodsOf(got.moods, today), told = noticed(got.after.recovery.symptoms), visits = sorted(got.after.appointments.map((v) => ({ ...v, startTime: v.time })), today), last = lastOf(got.feeds, Date.now());
    return <>
      <div className="afm">{call}
        <section className="afh" aria-label="Since the birth"><h2>{sinceOf(b.daysSince)}</h2><p className="cdo">{birthLine(b)}</p></section>
        <section className="aff" aria-label="Bleeding"><div className="fdh"><h2>Your bleeding</h2><button className="add1" onClick={() => onLog('period')}><Icon d={PLUS} size={20} width={2.2} />Log</button></div>
          <svg viewBox={`0 0 ${W} 122`} role="img" aria-label={flowWords(flow)}>{flow.bars.map((x) => { const h = x.tall * 92, w = Math.max(2.2, Math.min(11, step - 1.6)); return x.level ? <rect key={x.i} x={x.i * step + (step - w) / 2} y={50 - h / 2} width={w} height={h} rx={w / 2} /> : <circle key={x.i} className={x.ahead ? 'ah' : ''} cx={x.i * step + step / 2} cy="50" r="1.3" />; })}{flow.weeks.filter((_, i, all) => all.length < 7 || i % 2 === 0).map((d) => <text key={d} x={Math.min(W, d * step)} y="117" textAnchor={d * step > W - 50 ? 'end' : 'start'}>{d ? `Week ${d / 7}` : 'Birth'}</text>)}</svg>
          <p className="cdo">{flow.last ? `Last written down: ${FLOW[flow.last.level].toLowerCase()}, ${say.date(flow.last.day)}. Taller is heavier; a dot is a day with nothing written.` : 'Log it each day, and you can see and show how it changes.'}</p></section></div>
      <div className="wkr">
        <section aria-label="How you are"><div className="fdh"><h2>How you are</h2><button className="add1" onClick={() => onLog('mood')}><Icon d={PLUS} size={20} width={2.2} />Log</button></div>
          <ul className="afw">{mood.map((m) => <li key={m.day}>{m.mood === null ? <span className="no" aria-label={`${say.long(m.day)}: nothing written`} role="img" /> : <span role="img" aria-label={`${say.long(m.day)}: ${MOODS[m.mood].label}`}><Face mood={MOODS[m.mood]} /></span>}<span className="s" aria-hidden="true">{m.day === today ? 'Today' : say.long(m.day).slice(0, 3)}</span></li>)}</ul>
          <p className="cdo">Feeling low is common in the first two weeks. If it lasts longer, or it is hard to look after yourself{alive ? ' or your baby' : ''}, tell your doctor or midwife.</p><button className="txt" onClick={() => sp.go('mind')}>Mood and journal</button></section>
        <section aria-label="What you noticed"><h2>What you noticed</h2>{told.length ? <ul className="aft">{told.slice(0, 6).map((t) => <li key={t.name}><b>{t.name}</b><span className="s">{t.n > 1 ? `${many(t.n, 'time')}, last on` : 'On'} {say.date(t.last)}</span></li>)}</ul> : <p className="cdo">Nothing written since the birth.</p>}<button className="txt" onClick={() => onLog('sym')}>Log a symptom</button><button className="txt" style={{ marginLeft: 20 }} onClick={() => onLog('sleep')}>Log sleep</button></section>
        {alive ? <section aria-label="Feeding"><h2>Feeding</h2><button className="afg" onClick={onFeeds}><span><b>{last ? `Last feed ${ago(Date.now() - startOf(last))}` : 'Feeding log'}</b><span className="s">{last ? aloud(last) : 'Which side, how long, and when'}</span></span><Icon d={RIGHT} width={2} /></button></section> : null}
        <section aria-label="Your next check"><h2>Your next check</h2><button className="afg" onClick={() => onVisits(visits.next ? { id: visits.next.id } : { add: true })}><span><b>{visits.next ? visits.next.title : 'No check planned'}</b><span className="s">{visits.next ? [until(visits.next.day, today), lineOf(visits.next)].filter(Boolean).join('. ') : 'Add it, and keep your questions for it'}</span></span><Icon d={RIGHT} width={2} /></button></section>
        {got.part ? <p className="cdo" role="status">Some of your records did not load. <button className="txt" onClick={() => load(true)}>Try again</button></p> : null}
        <p className="foot">Your own records, shown together. Nothing here says that something is normal. For demonstration, not yet checked by a doctor.</p></div></>;
  };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'call') return <><p className="kkg">Contact your midwife, doctor or maternity unit now for any of these. Do not wait for your next check, and do not rely on this app.</p><ul className="pnc">{CALL.map((c) => <li key={c}>{c}</li>)}</ul><a className="kkl" href="tel:112">Call 112</a><p className="foot">Heavy bleeding, chest pain and trouble breathing are emergencies: call 112, the emergency number in India, or go to the nearest hospital now. Ask someone to take you.</p><p className="kkg">{HARM}</p></>;
    return null;
  };
  return <Space sp={sp} root="af1" name="Your recovery" night={night} ready={failed ? 'failed' : got ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your recovery" titles={{ call: 'Call now' }} inside={inside}>{got ? (b ? page() : <div className="afm">{call}{first()}</div>) : null}</Space>;
}
