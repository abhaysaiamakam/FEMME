'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import { api } from '../lib/api';
import { monthOf, say, turn } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ASKS, FACTS, KINDS, LONGEST, STRESS, WALL, before, byDay, earlier, enough, monthHead, monthView, pagesOf, valueOf, wordOf } from '../lib/mood.js';
import { MOODS } from '../lib/moods.js';
import { HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
const LOCK = 'M6.500 11h11a1.500 1.500 0 0 1 1.500 1.500v7a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 19.500v-7A1.500 1.500 0 0 1 6.500 11zM8 11V7.500a4 4 0 0 1 8 0V11';
const CHECK = '/health/check-ins', PAGE = '/health/journal', KIND = { MOOD: 'mood', ENERGY: 'energy', STRESS: 'stress' };
// where each of the five stands: before a choice, stepped aside, and chosen
const PLACE = [10, 30, 50, 70, 90], ASIDE = [9, 27, 50, 73, 91], FRONT = [27, 34, 50, 66, 73], SIZE = [0.98, 1.08, 1.16, 1.08, 0.98];

const Art = ({ mood, box = '23 21 54 54', disc = true }) => <svg viewBox={box} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={disc ? { background: mood.bg } : undefined}>{mood.art.map((p, i) => <path key={i} d={p.d} fill={p.f} stroke={p.s} strokeWidth={p.w} opacity={p.o} />)}</svg>;
const Way = ({ name, sub, onClick }) => <li><button className="hr" onClick={onClick}><span><b>{name}</b><span className="s">{sub}</span></span><Icon d={RIGHT} size={22} width={2} /></button></li>;

/** Six slow breaths: four seconds in, six seconds out. */
function Breath({ onDone }) {
  const [now, setNow] = useState({ up: false, done: false });
  useEffect(() => {
    let rounds = 0, timer = 0;
    const go = (up) => { if (up && (rounds += 1) > 6) return setNow({ up: false, done: true }); setNow({ up, done: false }); timer = setTimeout(() => go(!up), up ? 4000 : 6000); return undefined; };
    timer = setTimeout(() => go(true), 60);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <div className="br1"><span className={now.up ? 'up' : ''} /><b role="status">{now.done ? 'That’s a minute' : now.up ? 'Breathe in' : 'Breathe out'}</b></div>
      <p className="foot" style={{ textAlign: 'center' }}>In through your nose, out slowly. If you feel dizzy, stop and breathe as you normally do.</p>
      <button className="go" style={{ width: '100%', marginTop: 16 }} onClick={onDone}>{now.done ? 'Done' : 'Stop'}</button>
    </>
  );
}

/** Mood, energy, stress and her journal: one day at a time, or a month to look back on. It lies over whatever opened it. */
export default function Mood({ today, stage, night, covered, stamp, day: from, start = 'day', at = 0, onLog, onClose, onSignedOut }) {
  const first = from && from <= today ? from : today;
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [view, setView] = useState(start), [day, setDay] = useState(first), [month, setMonth] = useState(monthOf(first)), [sel, setSel] = useState(null), [kind, setKind] = useState('MOOD');
  const [busy, setBusy] = useState({}), [guess, setGuess] = useState({}), [fresh, setFresh] = useState(false), [picked, setPicked] = useState(false), [sheet, setSheet] = useState(''), [pen, setPen] = useState(null), [open, setOpen] = useState(null), [note, setNote] = useState(''), [sure, setSure] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]), [warn, setWarn] = useState(null), [more, setMore] = useState('');
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), penFrom = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), reading = useRef(false), area = useRef(null);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her records
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [checks, pages, history] = await Promise.all([api('GET', `${CHECK}?limit=100`), api('GET', `${PAGE}?limit=100`), quiet(api('GET', '/health/cycles/history'))]);
      if (live.current && me === turnNo.current) setGot({ checks: checks.data, checksNext: checks.nextCursor, pages: pages.data, pagesNext: pages.nextCursor, cycles: history?.cycles ?? [] });
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; load(true); }, [stamp]);
  // older months are read only when she goes to them
  const wanted = view === 'back' ? month : monthOf(day), short = got && (!enough(got.checks, got.checksNext, wanted) || !enough(got.pages, got.pagesNext, wanted));
  const older = async () => {
    if (reading.current) return;
    reading.current = true; setMore('reading');
    const me = turnNo.current;
    let { checks, checksNext, pages, pagesNext } = got;
    try {
      while (!enough(checks, checksNext, wanted)) { const r = await api('GET', `${CHECK}?limit=100&cursor=${checksNext}`); checks = [...checks, ...r.data]; checksNext = r.nextCursor; }
      while (!enough(pages, pagesNext, wanted)) { const r = await api('GET', `${PAGE}?limit=100&cursor=${pagesNext}`); pages = [...pages, ...r.data]; pagesNext = r.nextCursor; }
      reading.current = false;
      if (!live.current) return;
      setMore('');
      if (me === turnNo.current) setGot((g) => { const own = (now, all) => [...now, ...all.filter((r) => !now.some((x) => x.id === r.id) && !gone.current.has(r.id))]; return { ...g, checks: own(g.checks, checks), checksNext, pages: own(g.pages, pages), pagesNext }; });
    } catch (error) { reading.current = false; if (!lost(error)) setMore('failed'); }
  };
  const gone = useRef(new Set());
  useEffect(() => { if (short && more !== 'failed') older(); }, [short, wanted, got]);

  const book = got ? byDay(got.checks, got.pages) : new Map(), entry = book.get(day), isToday = day === today;
  const value = (k) => guess[k] ?? valueOf(entry, k), mood = fresh && guess.MOOD === undefined ? 0 : value('MOOD'), latest = entry?.moods[0] ?? null, energy = value('ENERGY'), stress = value('STRESS'), chosen = mood ? MOODS[mood - 1] : null, was = earlier(entry, MOODS, fresh || (guess.MOOD !== undefined && !latest));
  const low = mood === 1 && isToday, pages = entry?.pages ?? [], ready = got && !short;

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ mood: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet || pen) { window.history.pushState({ mood: true }, ''); if (sheet) shut(); else putPen(); return; }
    closed.current = true;
    onClose(then.current, changed.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (e) => {
      if ((!sheet && !pen) || covered) return;
      if (e.key === 'Escape') return sheet ? shut() : putPen();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], textarea')], one = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === one) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); one.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, pen, covered]);

  // ---- small things
  const goBack = useRef(null), back = (ref) => { goBack.current = ref; };
  // once the sheet has gone from the page: back to what opened it, or to the title when that button is gone too
  useEffect(() => { const ref = goBack.current; if (sheet || !ref) return; goBack.current = null; (ref.current?.isConnected ? ref.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet, pen]);
  const tell = (what) => { if (!live.current) return; clearTimeout(timer.current); setToast(what); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const show = (k) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(''); setSure(false); if (['help', 'talk', 'warn'].includes(k)) helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const shut = () => { setSheet(''); setErr(''); back(last); };
  const soon = (what) => tell(`${what} is not built yet. It is coming soon.`);
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(view === 'day' ? day : null); else if (i === 3) go('insights'); else soon(name); };
  const move = (to) => { setDay(to); setFresh(false); setPicked(false); setToast(''); setMore(''); };
  const turnTo = (to) => { setMonth(to); setSel(null); setMore(''); };
  const put = (list, row) => { changed.current = true; setGot((g) => ({ ...g, [list]: [row, ...g[list].filter((r) => r.id !== row.id)] })); };
  const drop = (list, id) => { changed.current = true; gone.current.add(id); setGot((g) => ({ ...g, [list]: g[list].filter((r) => r.id !== id) })); };
  const when = () => (isToday ? { occurredAt: new Date().toISOString() } : { occurredOn: { value: day, precision: 'DAY' } });

  // ---- mood, energy and stress: shown at once, kept only when the server has it
  const keep = async (k, v) => {
    const rec = k === 'MOOD' ? (fresh ? null : latest) : k === 'ENERGY' ? entry?.energy : entry?.stress, field = k === 'STRESS' ? { stressLevel: STRESS[v - 1]?.[0] } : { rating: v };
    if (busy[k] || !ready || (k === 'MOOD' && v && rec?.rating === v)) return;
    setBusy((b) => ({ ...b, [k]: true })); setGuess((g) => ({ ...g, [k]: v })); setToast('');
    if (k === 'MOOD') { setPicked(v > 0); if (v && navigator.vibrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) { try { navigator.vibrate(12); } catch { /* not allowed here */ } } }
    try {
      if (!v) { await api('DELETE', `${CHECK}/${rec.id}`); if (live.current) { drop('checks', rec.id); if (k === 'MOOD') tell('Removed'); } } else {
        const saved = rec ? await api('PATCH', `${CHECK}/${rec.id}`, { ...field, expectedRevision: rec.revision }) : await api('POST', `${CHECK}/quick`, { kind: k, ...field, ...when() }, crypto.randomUUID());
        if (!live.current) return;
        put('checks', saved);
        if (k === 'MOOD') setFresh(false);
        await careful(saved);
      }
    } catch (error) {
      if (lost(error)) return;
      if (k === 'MOOD') setPicked(false);
      if (error.status === 409 || error.status === 404) load(true);
      tell(error.status === 409 ? 'This changed somewhere else, so it was read again. Please tap once more.' : words(error, `Your ${KIND[k]} didn’t save.`));
    } finally { if (live.current) { setBusy((b) => ({ ...b, [k]: false })); setGuess(({ [k]: _, ...rest }) => rest); } }
  };
  /** An approved safety rule matched what she just saved: help comes before anything else. */
  const careful = async (saved) => { const found = await guidance(saved); if (found && live.current) { setWarn(found); show('warn'); } return !!found; };
  const saveNote = async (e) => {
    e.preventDefault();
    if (busy.note || !latest) return;
    setBusy((b) => ({ ...b, note: true })); setErr('');
    try {
      const saved = await api('PATCH', `${CHECK}/${latest.id}`, { note: note.trim() || null, expectedRevision: latest.revision });
      if (!live.current) return;
      put('checks', saved);
      if (!await careful(saved) && live.current) { shut(); tell(note.trim() ? 'Saved with your mood' : 'Your words are removed'); }
    } catch (error) { if (lost(error)) return; if (error.status === 409) load(true); setErr(error.status === 409 ? 'This changed somewhere else. Please save again.' : words(error, 'That didn’t save.')); } finally { if (live.current) setBusy((b) => ({ ...b, note: false })); }
  };

  // ---- her journal
  const write = (page) => {
    if (!sheet) penFrom.current = document.activeElement; else penFrom.current = last.current;
    setSheet(''); setErr(''); setToast('');
    setPen(page ? { id: page.id, revision: page.revision, day: open.day, text: page.content, first: page.content } : { id: null, day, text: '', first: '', key: crypto.randomUUID(), when: when() });
  };
  const closePen = () => { setPen(null); setSheet(''); setErr(''); back(penFrom); };
  const putPen = () => { if (busy.page) return; if (pen.text.trim() !== pen.first.trim()) show('leave'); else closePen(); };
  const ask = (q) => { setPen((p) => { const kept = p.text.trimEnd(), text = `${kept ? `${kept}\n\n` : ''}${q}\n`; return text.length > LONGEST ? p : { ...p, text }; }); setTimeout(() => { const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; } }, 0); };
  const savePage = async () => {
    if (busy.page) return;
    setSheet('');
    const content = pen.text.trim();
    if (!content) return setErr(pen.id ? 'The page is empty. To take it away, close this and choose Delete.' : 'Write a few words first.');
    if (pen.id && content === pen.first.trim()) return closePen();
    setBusy((b) => ({ ...b, page: true })); setErr('');
    try {
      const saved = pen.id ? await api('PATCH', `${PAGE}/${pen.id}`, { content, expectedRevision: pen.revision }) : await api('POST', PAGE, { content, ...pen.when }, pen.key);
      if (!live.current) return;
      put('pages', saved); closePen(); tell('Your page is saved');
    } catch (error) {
      if (lost(error)) return;
      setErr(error.status === 409 ? 'This page was changed somewhere else. Copy your words, close this and open the page again.' : words(error, 'Your page didn’t save. Your words are still here.'));
      if (error.status === 409) load(true);
    } finally { if (live.current) setBusy((b) => ({ ...b, page: false })); }
  };
  const read = (id, on) => { setOpen({ id, day: on }); show('page'); };
  const page = open && got ? got.pages.find((p) => p.id === open.id) : null;
  const tear = async () => {
    if (!sure) return setSure(true);
    if (busy.page) return;
    setBusy((b) => ({ ...b, page: true })); setErr('');
    try { await api('DELETE', `${PAGE}/${open.id}`); if (!live.current) return; drop('pages', open.id); shut(); tell('Page deleted'); } catch (error) { if (!lost(error)) setErr(words(error, 'That didn’t delete.')); } finally { if (live.current) setBusy((b) => ({ ...b, page: false })); }
  };

  // ---- what she sees
  const inert = sheet || pen || covered ? { inert: true } : {}, dayName = (d) => (d === today ? 'Today' : d === shift(today, -1) ? 'Yesterday' : say.long(d).split(' ')[0]), problem = err ? <p className="err" role="alert">{err}</p> : null;
  const waiting = more === 'failed' ? <p className="foot" role="alert">This part could not load. <button className="txt" onClick={() => setMore('')}>Try again</button></p> : <p className="foot" role="status">Opening…</p>;
  const title = sheet === 'page' ? `${open.day === today ? 'Today' : say.long(open.day)}` : { help: 'Get help now', talk: 'Talk to someone', priv: 'Who can see this', leave: 'Leave without saving?', note: 'What’s behind it?', breathe: 'One slow minute', warn: warn?.title ?? 'Please get advice about this' }[sheet];

  const oneDay = () => (
    <>
      <section className="l" aria-label="Mood">
        <div className="pick"><button className="icon" aria-label="The day before" disabled={!!busy.MOOD} onClick={() => move(shift(day, -1))}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{dayName(day)}<span className="s">{isToday || day === shift(today, -1) ? say.long(day) : say.date(day)}</span></p><button className="icon" aria-label="The day after" disabled={isToday || !!busy.MOOD} onClick={() => move(shift(day, 1))}><Icon d={RIGHT} width={2} /></button></div>
        <h2 className="lead1" style={{ marginTop: 14 }}>{chosen ? `${isToday ? 'You’re feeling' : 'You felt'} ${chosen.label.toLowerCase()}` : isToday ? 'How are you feeling?' : 'How did you feel?'}</h2>
        {!ready ? waiting : (
          <>
            <div className="crowd">
              <div className="wall" style={{ background: chosen ? WALL[mood - 1][night ? 1 : 0] : night ? 'rgba(255,220,190,.07)' : 'rgba(255,246,236,.5)' }} />
              {MOODS.map((m, i) => { const me = i === mood - 1; return <div key={m.label} className={`bust${me ? ' on' : ''}`} style={{ left: `${(me ? FRONT : chosen ? ASIDE : PLACE)[i]}%`, transform: `scale(${me ? 1.72 : chosen ? 0.72 : SIZE[i]})`, zIndex: me ? 6 : 5 - Math.abs(2 - i), '--re': picked ? m.react : 'none' }}><Art mood={m} box="0 0 100 101" disc={false} /></div>; })}
              <div className="pks" role="group" aria-label={isToday ? 'How are you feeling?' : 'How did you feel?'}>{MOODS.map((m, i) => <button key={m.label} aria-pressed={i === mood - 1} onClick={() => keep('MOOD', i + 1)}><span>{m.label}</span></button>)}</div>
            </div>
            {chosen ? (
              <div className="after">
                <p role="status">{busy.MOOD ? 'Saving…' : picked && isToday ? chosen.reply : picked ? 'Saved.' : latest?.note || (isToday ? 'Tap another face if this isn’t right.' : 'You can change this if it isn’t right.')}</p>
                <button className="txt" disabled={!!busy.MOOD} onClick={() => { setNote(latest?.note ?? ''); show('note'); }}>{latest?.note ? 'Change your words' : 'Add a few words'}</button>
                {isToday ? <button className="txt" disabled={!!busy.MOOD} onClick={() => { setFresh(true); setPicked(false); }}>My mood has changed</button> : null}
                <button className="txt" disabled={!!busy.MOOD} onClick={() => keep('MOOD', 0)}>Remove</button>
              </div>
            ) : fresh ? <div className="after"><p>Tap how you feel now. Your earlier mood is kept.</p><button className="txt" onClick={() => setFresh(false)}>Never mind</button></div> : null}
            {was ? <p className="foot">{was}</p> : null}
          </>
        )}
      </section>
      {ready && low ? (
        <section className="l" aria-label="Something that may help">
          <h3>Would something help right now?</h3>
          <ul className="hlp"><Way name="Breathe slowly for a minute" sub="You can stop at any time" onClick={() => show('breathe')} /><Way name="Write it down" sub="Only you can read it" onClick={() => write()} /><Way name="Talk to someone" sub="A free helpline, or a person you trust" onClick={() => show('talk')} /></ul>
          {stage === 'POSTPARTUM' ? <p style={{ marginTop: 14 }}>Feeling low is common in the first two weeks after birth. If it lasts longer, or it is hard to care for yourself or your baby, tell your doctor or midwife. This can be treated.</p> : null}
          <p className="foot">If you might hurt yourself, or you do not feel safe, please get help now.</p><button className="txt" onClick={() => show('talk')}>Get help now</button>
        </section>
      ) : null}
      {ready ? (
        <section className="r" aria-label="Energy, stress and journal">
          <h3 id="md-en">Energy</h3>
          <div className="lv" role="group" aria-labelledby="md-en">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= energy ? 'f' : ''} aria-label={`${n} of 5${n === 1 ? ', no energy' : n === 5 ? ', full of energy' : ''}`} aria-pressed={energy === n} onClick={() => keep('ENERGY', energy === n ? 0 : n)}>{n}</button>)}</div>
          <p className="ends" aria-hidden="true"><span>No energy</span><span>Full of energy</span></p>
          <h3 id="md-st" style={{ marginTop: 26 }}>Stress</h3>
          <div className="th" role="group" aria-labelledby="md-st">{STRESS.map(([k, name], i) => <button key={k} aria-pressed={stress === i + 1} onClick={() => keep('STRESS', stress === i + 1 ? 0 : i + 1)}>{name}</button>)}</div>
          {energy || stress ? <p className="foot">Tap your choice again to clear it.</p> : null}
          <div className="hd2" style={{ marginTop: 32 }}><h3>Journal</h3><button className="how" onClick={() => show('priv')}><Icon d={LOCK} size={20} />Only you</button></div>
          {pages.map((p) => <button key={p.id} className="pg" aria-label={`Open your page: ${p.content.slice(0, 80)}`} onClick={() => read(p.id, day)}><span className="txt1">{p.content}</span></button>)}
          {pages.length ? <button className="txt" style={{ marginTop: 8 }} onClick={() => write()}>Write another page</button> : <button className="pg" onClick={() => write()}><span className="ph">{isToday ? 'What’s on your mind? A line is enough.' : 'Anything you want to remember from this day?'}</span></button>}
        </section>
      ) : null}
    </>
  );

  const lookBack = () => {
    const now = month === monthOf(today), v = monthView({ book, month, today, kind, cycles: got.cycles, moods: MOODS }), shown = sel ?? v.dots.at(-1)?.day ?? v.days.at(-1), on = valueOf(book.get(shown), kind), list = pagesOf(book, month), nothing = !book.size;
    const [lead, sub] = nothing && now ? ['Your month will show here', 'Log how you feel on any day, and you can look back on it here.'] : monthHead({ view: v, kind, month, today, moods: MOODS }), said = wordOf(kind, on, MOODS), wrote = book.get(shown)?.pages.length;
    const slide = (e) => setSel(v.days[Math.min(v.days.length, Number(e.target.value)) - 1]), size = Number(shift(turn(month, 1), -1).slice(8));
    return (
      <>
        <section className="l" aria-label="Your month">
          <div className="pick"><button className="icon" aria-label="The month before" onClick={() => turnTo(before(month))}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{say.monthYear(month)}</p><button className="icon" aria-label="The month after" disabled={now} onClick={() => turnTo(turn(month, 1))}><Icon d={RIGHT} width={2} /></button></div>
          {!ready ? waiting : (
            <>
              <h2 className="lead1" style={{ marginTop: 16 }}>{lead}</h2><p className="foot">{sub}</p>
              {nothing && now ? <button className="go" style={{ marginTop: 18 }} onClick={() => { move(today); setView('day'); }}>Log today</button> : (
                <>
                  <div className="chips" role="group" aria-label="What to show" style={{ marginTop: 16 }}>{KINDS.map(([k, name]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => { setKind(k); setSel(null); }}>{name}</button>)}</div>
                  {v.dots.length ? (
                    <>
                      <div className="plot">
                        {Array.from({ length: v.rows }, (_, i) => v.rows - i).map((n) => <div className="rw" key={n} aria-hidden="true"><span>{kind === 'MOOD' ? <><Art mood={MOODS[n - 1]} />{MOODS[n - 1].label}</> : kind === 'ENERGY' ? (n === 5 ? '5, full' : n === 1 ? '1, none' : n) : STRESS[n - 1][1]}</span><i /></div>)}
                        <div className="pa">
                          {v.spans.map((p) => <span key={p.left} className={`perb${p.left > 75 ? ' end' : ''}`} style={{ left: `${p.left}%`, width: `${p.width}%` }}><b>Period</b></span>)}
                          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={v.path} /></svg>
                          {v.dots.map((d) => <u key={d.day} className={d.day === shown ? 'on' : ''} style={{ left: `${d.x}%`, top: `${d.y}%`, background: d.tone }} />)}
                          <input type="range" min="1" max={size} value={Number(shown.slice(8))} aria-label={`Day in ${say.month(month)}`} aria-valuetext={`${say.long(shown)}, ${said}`} onChange={slide} />
                        </div>
                        <div className="axd" aria-hidden="true">{v.ticks.map((t) => <span key={t.d} style={{ left: `${t.x}%` }}>{t.d}</span>)}</div>
                      </div>
                      <div className="one">{kind === 'MOOD' && on ? <Art mood={MOODS[on - 1]} /> : null}<div><b>{say.long(shown)}</b>{said[0].toUpperCase() + said.slice(1)}{wrote ? ', and a journal page' : ''}</div><button className="txt" aria-label={`Open ${say.long(shown)}`} onClick={() => { move(shown); setView('day'); }}>Open</button></div>
                      <p className="foot">Tap or slide along the days. A gap means nothing was logged.</p>
                    </>
                  ) : null}
                </>
              )}
            </>
          )}
        </section>
        {ready && !(nothing && now) ? (
          <section className="r" aria-label="Days and pages">
            {v.counts.some(Boolean) ? <><h3 style={{ marginBottom: 14 }}>Days in each mood</h3><ul className="cnt">{MOODS.map((m, i) => <li key={m.label}><Art mood={m} /><b>{v.counts[i]}</b><span>{m.label}</span></li>)}</ul></> : null}
            <div className="hd2" style={{ marginTop: v.counts.some(Boolean) ? 32 : 0 }}><h3>Your journal</h3><button className="how" onClick={() => show('priv')}><Icon d={LOCK} size={20} />Only you</button></div>
            {list.length ? <div className="dys">{list.map((p) => <button key={p.id} className={`dy${p.mood < 0 ? ' no' : ''}`} onClick={() => read(p.id, p.day)}>{p.mood < 0 ? null : <Art mood={MOODS[p.mood]} />}<span><b>{say.long(p.day)}</b><span className="two2">{p.text}</span></span></button>)}</div> : <p className="foot">No pages in {say.month(month)}.</p>}
          </section>
        ) : null}
      </>
    );
  };

  return (
    <div className={`fm fu sg mj${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Mood and journal</h1><button className="help" onClick={() => show('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !got ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your days</p></section> : (
              <>
                <div className="seg" role="group" aria-label="What to show"><button aria-pressed={view === 'day'} onClick={() => { setView('day'); setMore(''); setToast(''); }}>One day</button><button aria-pressed={view === 'back'} onClick={() => { turnTo(monthOf(day)); setView('back'); setToast(''); }}>Look back</button></div>
                {view === 'day' ? oneDay() : lookBack()}
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {pen ? (
        <div className="wr" role="dialog" aria-modal="true" aria-label="Journal page" ref={sheet ? undefined : box} {...(sheet || covered ? { inert: true } : {})}>
          <header><button className="icon" aria-label="Close" onClick={putPen}><Icon d={X} width={2} /></button><p>{pen.day === today ? `Today, ${say.date(pen.day)}` : say.long(pen.day)}</p><button className="go" disabled={!!busy.page} onClick={savePage}>{busy.page ? 'Saving…' : 'Save'}</button></header>
          {problem}
          <textarea ref={area} aria-label="Your page" autoFocus maxLength={LONGEST} placeholder="What’s on your mind?" value={pen.text} onChange={(e) => { const text = e.target.value; setPen((p) => ({ ...p, text })); if (err) setErr(''); }} />
          <div className="ask" role="group" aria-label="Ideas to start with">{ASKS.map((q) => <button key={q} className="chip" onClick={() => ask(q)}>{q}</button>)}</div>
          <footer><Icon d={LOCK} size={20} /><p>{pen.text.length > LONGEST - 500 ? `${LONGEST - pen.text.length} letters left on this page.` : 'Only you can read this. FEMME AI never does.'}</p></footer>
        </div>
      ) : null}
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={help} /></> : null}
            {sheet === 'talk' ? (
              <>
                <h3 style={{ marginTop: 16 }}>Tele-MANAS</h3><p style={{ marginTop: 4 }}>Free mental health support from the Government of India, day and night, in many Indian languages.</p>
                <a className="go call" href="tel:14416">Call 14416</a>
                {help.map((r) => <p key={r.key} style={{ marginTop: 14 }}><b>{r.service}</b>: {r.contact}{r.hours ? `, ${r.hours}` : ''}</p>)}
                <h3 style={{ marginTop: 24 }}>Someone you trust</h3><p style={{ marginTop: 4 }}>You could start with, “Today is hard. Can you stay with me for a bit?”</p>
                <p className="foot" style={{ marginTop: 18 }}>In danger right now, or thinking about hurting yourself? Don’t wait.</p>
                <a className="ln call" href="tel:112">Call 112</a>
              </>
            ) : null}
            {sheet === 'priv' ? <div style={{ marginTop: 12 }}>{FACTS.map(([a, b]) => <p className="fx" key={a}><b>{a}</b><span className="s">{b}</span></p>)}</div> : null}
            {sheet === 'page' && page ? <><p className="full">{page.content}</p>{problem}{sure ? <p className="foot" role="status">This can’t be undone.</p> : null}<div className="two"><button className="go" disabled={!!busy.page} onClick={() => write(page)}>Edit</button><button className="ln" disabled={!!busy.page} onClick={tear}>{sure ? 'Yes, delete' : 'Delete'}</button></div></> : null}
            {sheet === 'leave' ? <><p style={{ marginTop: 12 }}>You have words here that are not saved.</p><div className="two"><button className="go" onClick={savePage}>Save</button><button className="ln" onClick={closePen}>Don’t save</button></div></> : null}
            {sheet === 'note' ? (
              <form onSubmit={saveNote}>
                <label htmlFor="md-note" className="foot" style={{ display: 'block' }}>A few words about your mood. If you ever share your mood with a doctor, this goes with it. For private thoughts, use your journal.</label>
                <textarea id="md-note" className="note" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />{problem}
                <button className="go" style={{ width: '100%', marginTop: 14 }} disabled={!!busy.note}>{busy.note ? 'Saving…' : 'Save'}</button>
              </form>
            ) : null}
            {sheet === 'breathe' ? <Breath onDone={shut} /> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
