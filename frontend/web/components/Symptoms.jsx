'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/symptoms.css';
import { api, isDemonstration } from '../lib/api';
import { NAME, PARTS, PART_OF, brief, placeName } from '../lib/areas.js';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { clock, dayOf } from '../lib/log.js';
import { viewsOf } from '../lib/signs.js';
import { AMOUNT, MAPS, MOST, ORDER, QUICK, SHORT, entryLine, lately, mapsFor, nearPeriod, oneOver, otherFor, overLead, placesOver, planSave, rootOf, toComplete } from '../lib/symptoms.js';
import BodyView, { limb } from './BodyView.jsx';
import { HelpNow, Icon, Nav, guidance, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', LEFT = 'M15 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', URL = '/health/symptoms';
const RANGES = [['all', 'All days'], ['near', 'Near my period'], ['other', 'Other days']], LEVELS = [['MILD', 'Mild'], ['MODERATE', 'Moderate'], ['SEVERE', 'Severe'], ['VERY_SEVERE', 'Very severe']];
const NOTES = { all: 'Counted from the days you logged. A day you did not log is not counted as pain free.', near: 'Near your period means the 3 days before it and the days of it. This is a count, not a cause.', other: 'Every day that is not in a period you logged, or the 3 days before one.' };
const EMPTY = { picked: [], inside: [], feels: [], also: [], score: null, amount: null, migraine: false };
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
const flip = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

const Chips = ({ name, items, row }) => <div className={`chips${row ? ' scr' : ''}`} role="group" aria-label={name}>{items.map(([key, label, on, tap, wait]) => <button key={key} className="chip" aria-pressed={!!on} disabled={wait} onClick={tap}>{label}</button>)}</div>;
/** 1 to 10, with nothing chosen until she moves it. */
const Strength = ({ value, onSet, label }) => <><p className="str"><b>{value ?? '–'}</b><span>{value === null ? 'Slide to say how strong it is' : 'out of 10'}</span></p><input className={`rg${value === null ? ' no' : ''}`} type="range" min="1" max="10" step="1" value={value ?? 5} aria-label={label} aria-valuetext={value === null ? 'Not chosen' : `${value} out of 10`} onChange={(e) => onSet(Number(e.target.value))} onPointerUp={(e) => value === null && onSet(Number(e.currentTarget.value))} /><p className="ends"><span>Hardly there</span><span>Worst I can imagine</span></p></>;

/** Symptoms and pain on one 3D body: what hurts now, and where it hurt over the last three months. It lies over whatever opened it. */
export default function Symptoms({ today, stage, weeks, at: startDay, map: startMap, kind: startKind = 0, marked = false, night, covered, stamp, onChanged, onLog, onClose, onSignedOut }) {
  const root = rootOf(stage), [entries, setEntries] = useState(null), [failed, setFailed] = useState(''), [cycles, setCycles] = useState([]), [modules, setModules] = useState([]);
  const [map, setMap] = useState(startMap ?? root), [part, setPart] = useState(MAPS[startMap ?? root].part && startMap ? MAPS[startMap].part : ''), [near, setNear] = useState(false), [over, setOver] = useState(false), [range, setRange] = useState('all'), [one, setOne] = useState('');
  const [kindAt, setKindAt] = useState(startKind), [now, setNow] = useState({ ...EMPTY, migraine: marked }), [when, setWhen] = useState(startDay && startDay !== today ? 'other' : marked ? 'earlier' : 'now'), [other, setOther] = useState(startDay && startDay !== today ? startDay : '');
  const [sheet, setSheet] = useState(''), [edit, setEdit] = useState(null), [busy, setBusy] = useState(false), [toast, setToast] = useState(null), [err, setErr] = useState(''), [help, setHelp] = useState([]), [warn, setWarn] = useState(null), [turned, setTurned] = useState(false), [every, setEvery] = useState(false);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), title = useRef(null), body = useRef(null), closed = useRef(false), then = useRef(null), leave = useRef(null), visit = useRef(new Set()), key = useRef('');
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };

  // ---- her records
  const load = async (quietly) => {
    if (!quietly) setFailed('');
    try {
      const [list, history, mine] = await Promise.all([api('GET', URL), quiet(api('GET', '/health/cycles/history')), quiet(api('GET', '/health/profile/me/modules'))]);
      if (!live.current) return;
      setEntries(list); setCycles(history?.cycles ?? []); if (mine) setModules(mine.filter((m) => m.enabled).map((m) => m.key));
    } catch (error) {
      if (lost(error)) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp), mine = useRef(false);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) mine.current = false; else load(true); }, [stamp]);
  const changed = () => { mine.current = true; onChanged(); };

  // ---- what is on show
  const m = MAPS[map], kind = m.kinds[kindAt], pains = modules.includes('endometriosis') || modules.includes('adenomyosis'), isRoot = map === root;
  const day = { now: today, earlier: today, yesterday: shift(today, -1), other: other || today }[when], nearDays = useMemo(() => nearPeriod(cycles, today), [cycles, today]);
  const spots = useMemo(() => placesOver(entries ?? [], today, nearDays, range), [entries, today, nearDays, range]), recent = useMemo(() => lately(entries ?? [], today), [entries, today]);
  const group = recent.find((g) => g.key === one), picking = !over && !one && now.picked.length + now.inside.length > 0, hot = m.heat && kindAt === 0;
  const single = useMemo(() => (group ? oneOver(group, viewsOf(cycles, today, { paused: stage !== 'TRACKING' && stage !== 'PERIMENOPAUSE', pregnant: stage === 'PREGNANT' }), nearDays) : null), [group, cycles, today, stage, nearDays]);
  const glow = useMemo(() => {
    if (over) return Object.fromEntries(Object.entries(spots.heat).map(([k, n]) => [k, 0.24 + (0.76 * n) / Math.max(spots.most, 1)]));
    const v = kind.hurts ? (now.score === null ? 0.62 : 0.24 + 0.076 * now.score) : now.amount === null ? 0.62 : [0.4, 0.65, 0.95][now.amount];
    return Object.fromEntries(now.picked.map((k) => [k, v]));
  }, [over, spots, kind, now.score, now.amount, now.picked]);
  const names = [...now.picked.map((k) => NAME[k]), ...now.inside.map(placeName)], chest = !over && kind.hurts && now.picked.includes('cMid'), bump = map === 'preg' ? Math.min(1, Math.max(0, ((weeks ?? 20) - 8) / 30)) : m.bump ?? 0;
  const quick = over || one ? [] : part ? (kind.hurts || part !== 'head' ? QUICK[part] ?? [] : []) : hot ? QUICK.heat : [];
  const named = quick.find(([, ks]) => ks.length === now.picked.length && !now.inside.length && ks.every((k) => now.picked.includes(k)))?.[0], [lead, sub] = over ? (part ? [PARTS[part].n, ''] : overLead(spots, range)) : [chest ? 'Get help first' : picking ? named ?? brief(names) : m.ask, ''];

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ symptoms: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  /** One step back inside this screen; false when there is none left. */
  const step = () => { if (sheet) shut(); else if (one) setOne(''); else if (part && !(m.part === part && !isRoot)) toPart(''); else if (!isRoot && map !== startMap) toMap(root); else return false; return true; };
  leave.current = () => {
    if (covered || closed.current) return;
    if (then.current === null && step()) { window.history.pushState({ symptoms: true }, ''); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next) => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (e) => {
      if (!sheet || covered) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered]);

  // ---- small things
  const tell = (text, undo) => { if (!live.current) return; clearTimeout(timer.current); setToast({ text, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 9000 : 5000); };
  const open = (k) => { from.current = document.activeElement; setErr(''); setToast(null); if (k === 'help' || k === 'warn') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const shut = () => { setSheet(''); setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0); };
  const toPart = (p) => { setPart(p); setNear(false); setToast(null); if (document.activeElement?.tagName !== 'CANVAS') setTimeout(() => title.current?.focus({ preventScroll: true }), 0); };
  const toMap = (k) => { setMap(k); setPart(k === root ? '' : MAPS[k].part ?? ''); setNear(false); setKindAt(0); setNow(EMPTY); setErr(''); setOver(false); setToast(null); setTimeout(() => title.current?.focus(), 0); };
  const set = (more) => { setErr(''); setNow((n) => ({ ...n, ...more })); };
  const full = () => tell(`You can add up to ${MOST} places at once. Save these first.`);
  const pick = (k) => { if (!now.picked.includes(k) && now.picked.length + now.inside.length >= MOST) return full(); setToast(null); set({ picked: flip(now.picked, k) }); };
  const pickIn = (c) => { if (!now.inside.includes(c) && now.picked.length + now.inside.length >= MOST) return full(); set({ inside: flip(now.inside, c) }); };
  const pickAll = (ks) => { const all = ks.every((k) => now.picked.includes(k)), next = all ? now.picked.filter((k) => !ks.includes(k)) : [...new Set([...now.picked, ...ks])]; if (next.length + now.inside.length > MOST) return full(); set({ picked: next }); if (!all && part) setTimeout(() => body.current?.look(), 0); };
  const area = (k) => { if (!over) return pick(k); const n = spots.heat[k]; tell(n ? `${NAME[k]}: ${many(n, 'day')}` : `${NAME[k]}: nothing logged on these days`); };
  const listed = () => { shut(); const k = now.picked.at(-1); if (!k) return; if (part !== PART_OF[k]) toPart(PART_OF[k]); else body.current?.look(); };

  // ---- saving: one entry for each kind of place, all of them or none
  const put = (...recs) => setEntries((l) => [...recs, ...(l ?? []).filter((e) => !recs.some((r) => r.id === e.id))]);
  const drop = (ids) => setEntries((l) => (l ?? []).filter((e) => !ids.includes(e.id)));
  const started = () => (when === 'now' ? { startedAt: new Date().toISOString() } : { startedOn: { value: day, precision: 'DAY' } });
  const check = async (recs) => { for (const r of recs) { const found = await guidance(r); if (found && live.current) { setWarn(found); open('warn'); return true; } } return false; };
  const gone = async (path) => { try { await api('DELETE', path); } catch (error) { if (error.status !== 404) throw error; } };
  /** Writes one entry, or completes the plain one she made that day, and says how to take it back. */
  const write = async (one1, i, undo) => {
    const had = toComplete(entries ?? [], one1.body, day);
    let rec;
    if (had) {
      const { name, termCode, ...more } = one1.body;
      rec = await api('PATCH', `${URL}/${had.id}`, { ...more, expectedRevision: had.revision });
      undo.push(async () => { const is = await api('GET', `${URL}/${had.id}`); put(await api('PATCH', `${URL}/${had.id}`, { painLocations: null, painScore: null, bodyLocation: null, severity: null, description: null, expectedRevision: is.revision })); });
    } else { rec = await api('POST', URL, { ...one1.body, ...started() }, `${key.current}-${i}`); undo.push(async () => { await gone(`${URL}/${rec.id}`); drop([rec.id]); }); }
    if (one1.extra) {
      const path = `/health/modules/${one1.extra.path}`.replace(':id', rec.id), kept = { migraine: 'migraine/episodes', pcos: 'pcos/areas', pain: 'pain/details' }[one1.extra.path.split('/')[0]];
      try { const extra = await api('POST', path, one1.extra.body, `${key.current}-${i}x`); if (had) undo.push(() => gone(`/health/modules/${kept}/${extra.id}`)); } catch (error) { if (error.status !== 409) throw error; } // it already has its details
    }
    return rec;
  };
  const takeBack = async (undo) => { for (const back of [...undo].reverse()) await back(); };
  const undoing = (undo, said = 'Undone') => async () => { setToast(null); try { await takeBack(undo); tell(said); } catch (error) { if (!lost(error)) { tell(reach(error, 'That could not be undone.')); load(true); } } finally { if (live.current) changed(); } };
  const save = async () => {
    if (busy) return;
    if (when === 'other' && !other) return setErr('Choose the day first.');
    setBusy(true); setErr(''); key.current = crypto.randomUUID();
    const undo = [], recs = [];
    try {
      for (const [i, step1] of planSave({ map, kindAt, ...now, modules }).entries()) recs.push(await write(step1, i, undo));
      if (!live.current) return;
      put(...recs); recs.forEach((r) => visit.current.add(r.id)); setNow(EMPTY); setWhen(startDay && startDay !== today ? 'other' : 'now'); setPart(isRoot ? '' : m.part ?? ''); setNear(false); changed();
      if (!(await check(recs))) tell(`${recs.length > 2 ? `${recs.length} entries` : recs.map((r) => r.name).join(' and ')} saved${when === 'now' || when === 'earlier' ? '' : ` for ${say.date(day)}`}`, undoing(undo));
    } catch (error) {
      if (lost(error)) return;
      let clean = true;
      try { await takeBack(undo); } catch { clean = false; load(true); }
      setErr(reach(error, clean ? 'That didn’t save. Your choices are still here.' : 'Only part of that saved. Look under Lately before you try again.'));
    } finally { if (live.current) setBusy(false); }
  };
  const onDay = (t) => (entries ?? []).find((e) => dayOf(e) === day && (t.code ? e.termCode === t.code : e.name.toLowerCase() === t.display.toLowerCase()));
  const tap = async (t) => {
    if (busy) return;
    const had = onDay(t), word = day === today ? 'today' : `on ${say.date(day)}`;
    if (had && !visit.current.has(had.id)) return tell(`${t.display} is already logged ${word}. You can change it under Lately.`);
    setBusy(true);
    try {
      if (had) { await gone(`${URL}/${had.id}`); drop([had.id]); changed(); tell(`${t.display} removed`); return; }
      const rec = await api('POST', `${URL}/quick`, { name: t.display, ...(t.code ? { termCode: t.code } : {}), ...started() }, crypto.randomUUID());
      put(rec); visit.current.add(rec.id); changed();
      if (!(await check([rec]))) tell(`${t.display} saved`, undoing([async () => { await gone(`${URL}/${rec.id}`); drop([rec.id]); }]));
    } catch (error) { if (!lost(error)) tell(reach(error, 'That didn’t save.')); } finally { if (live.current) setBusy(false); }
  };

  // ---- changing one entry
  const change = (e) => { setEdit({ rec: e, score: e.painScore, level: e.severity, over: false, sure: false }); open('edit'); };
  const work = async (job) => { if (busy) return; setBusy(true); setErr(''); try { await job(); } catch (error) { if (lost(error)) return; if (error.status === 409 || error.status === 404) load(true); setErr(error.status === 409 ? 'This changed somewhere else, so FEMME loaded it again. Close this and open it once more.' : reach(error, 'That didn’t save.')); } finally { if (live.current) setBusy(false); } };
  const saveEdit = () => work(async () => {
    const { rec, score, level, over: ended } = edit, part1 = { ...(score !== rec.painScore ? { painScore: score } : {}), ...(level !== rec.severity ? { severity: level } : {}), ...(ended ? { endedAt: new Date().toISOString() } : {}) };
    if (!Object.keys(part1).length) return shut();
    const next = await api('PATCH', `${URL}/${rec.id}`, { ...part1, expectedRevision: rec.revision });
    if (!live.current) return;
    put(next); changed(); shut(); if (!(await check([next]))) tell('Saved');
  });
  const remove = () => { if (!edit.sure) return setEdit({ ...edit, sure: true }); work(async () => { await gone(`${URL}/${edit.rec.id}`); if (!live.current) return; drop([edit.rec.id]); changed(); if (group?.entries.length === 1) setOne(''); shut(); tell('Removed'); }); };

  // ---- the screen
  const inert = covered || sheet ? { inert: true } : {}, maps = mapsFor(stage, modules), showing = every ? [...maps.mine, ...maps.rest] : [...maps.mine, ...maps.rest].slice(0, Math.max(3, maps.mine.length));
  const jump = m.jump ?? ORDER, tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(day); else if (i === 3) go('insights'); else tell(`${name} is not built yet. It is coming soon.`); };
  const others = otherFor(stage).map((t) => [t.display, t.display, onDay(t), () => tap(t), busy]), sheetName = { help: 'Get help now', list: 'Choose from a list', edit: edit?.rec.termDisplay ?? edit?.rec.name, warn: warn?.title ?? 'Please get advice about this' }[sheet];
  const picture = `${part ? `${PARTS[part].n}, close up` : 'A whole body'}${over ? `. ${spots.rows.slice(0, 5).map((r) => `${r.name}, ${many(r.n, 'day')}`).join('. ') || 'Nothing logged yet'}` : picking ? `. Chosen: ${names.join(', ')}` : ''}`;
  const whens = [['now', 'Just now'], ['earlier', 'Earlier today'], ['yesterday', 'Yesterday'], ['other', 'Another day']].map(([k, label]) => [k, label, when === k, () => { setWhen(k); setErr(''); }]);
  const time = (e) => (e.startedAt ? `${say.long(dayOf(e))}, ${clock(e.startedAt)}` : say.long(dayOf(e)));

  return (
    <div className={`fm fu sg sy${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon bk" aria-label="Back" onClick={() => { if (!step()) go(''); }}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>{one && group ? group.name : m.t}</h1><button className="help" onClick={() => open('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>Your symptoms didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section> : one && single ? (
            <>
              <section className="l" aria-label="In short">
                <h2 className="lead1" tabIndex={-1} ref={title}>{single.lead}</h2>{single.sub ? <p className="foot">{single.sub}</p> : null}
                {single.lines.length ? <><ol className="cyc">{single.lines.map((l) => <li key={l.title}><p><b>{l.title}</b><span>{l.sub}</span></p><div className="ln1" style={{ width: `${l.width}%` }} role="img" aria-label={`${l.title}: ${l.dots.length ? `logged on day ${l.dots.map((d) => d.n).join(', ')}` : 'not logged'}`}>{l.bleed ? <span className="pe" style={{ width: `${l.bleed}%` }} /> : null}{l.dots.map((d) => <i key={d.day} style={{ left: `${d.x}%`, width: d.r, height: d.r }} />)}</div></li>)}</ol>
                  <p className="k2"><span><i />Period</span><span><i className="d" />{group.name}, bigger is stronger</span></p></> : null}
                <p className="foot">This shows what you logged. It does not show the cause.</p>
              </section>
              <section className="r" aria-label="Each time"><h3>Each time</h3><div className="bars">{[...group.entries].sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || String(b.startedAt).localeCompare(String(a.startedAt))).slice(0, every ? 200 : 8).map((e) => <button className="ln2" key={e.id} onClick={() => change(e)}><span><b>{time(e)}</b><span className="s">{entryLine(e)}</span></span><span className="ad has">Change</span></button>)}</div>{group.entries.length > 8 && !every ? <button className="txt" onClick={() => setEvery(true)}>Show all {group.entries.length}</button> : null}</section>
            </>
          ) : (
            <>
              <section className="l" aria-label="Your body">
                {isRoot && !part ? <div className="seg two2" role="group" aria-label="What to show"><button aria-pressed={!over} onClick={() => setOver(false)}>Now</button><button aria-pressed={over} onClick={() => { setOver(true); setToast(null); }}>Over time</button></div> : null}
                {part ? <button className="wb" onClick={() => toPart('')}><Icon d={LEFT} size={20} width={2} />Whole body</button> : null}
                <h2 className="lead1" tabIndex={-1} ref={title} aria-live="polite">{lead}</h2>
                {chest ? <div className="urg" role="alert"><h3>Chest pain needs help straight away</h3><p>FEMME can’t tell what is causing it. Don’t wait to see if it passes.</p><div className="two"><a href="tel:112">Call 112</a><button onClick={() => open('help')}>Get help now</button></div></div> : null}
                {sub ? <p className="foot">{sub}</p> : null}
                {!over && m.kinds.length > 1 ? <Chips row name="What is it" items={m.kinds.map((k, i) => [k.name, k.name, kindAt === i, () => { setKindAt(i); set({ feels: [], score: null, amount: null }); }])} /> : null}
                {part && !chest ? <p className="foot">{over ? 'Tap a spot to see its days. Slide to turn.' : picking ? 'Tap another spot, or tap one again to remove it.' : 'Tap the exact spot. Slide your finger to turn.'}</p> : null}
                <BodyView ref={body} part={part} near={near} own={m.part ?? ''} cam={m.cam} bump={bump} heat={!over && hot} glow={glow} night={night} label={picture} hint={turned || picking || part ? '' : over ? 'Tap a part to look closer.' : 'Tap a part. Slide your finger to turn.'} onPart={toPart} onArea={area} onTurned={() => setTurned(true)} onList={() => open('list')} />
                {limb(part) ? <Chips row name="How close" items={[['a', `Whole ${part.startsWith('arm') ? 'arm' : 'leg'}`, !near, () => setNear(false)], ['b', `${part.startsWith('arm') ? 'Hand' : 'Foot'} up close`, near, () => setNear(true)]]} /> : null}
                {quick.length ? <Chips row name="Quick choices" items={quick.map(([n, ks]) => [n, n, ks.every((k) => now.picked.includes(k)), () => pickAll(ks)])} /> : null}
                {!over && part === 'tummy' && m.inside && kind.hurts ? <><p className="lab">Inside the body</p><Chips name="Inside the body" items={m.inside.map((c) => [c, c === 'PELVIS' ? 'Deep in the pelvis' : placeName(c), now.inside.includes(c), () => pickIn(c)])} /></> : null}
                {!part ? <Chips row name="Go to a part" items={jump.map((k) => [k, SHORT[k], false, () => toPart(k)])} /> : null}
              </section>
              {picking ? (
                <section className="r" aria-label="About it">
                  {chest ? <p className="foot first">You can still save it here afterwards.</p> : null}
                  <div className="pl">{now.picked.map((k) => <button key={k} aria-label={`Remove ${NAME[k]}`} onClick={() => pick(k)}>{NAME[k]}<Icon d="M7 7l10 10M17 7L7 17" size={20} width={2} /></button>)}{now.inside.map((c) => <button key={c} aria-label={`Remove ${placeName(c)}`} onClick={() => pickIn(c)}>{placeName(c)}<Icon d="M7 7l10 10M17 7L7 17" size={20} width={2} /></button>)}</div>
                  {kind.hurts ? <Strength value={now.score} label="How strong is it, 1 to 10" onSet={(score) => set({ score })} /> : <><p className="lab">{hot ? 'How hot?' : 'How much?'}</p><Chips name="How much" items={AMOUNT.map(([c, a, b], i) => [c, hot ? b : a, now.amount === i, () => set({ amount: now.amount === i ? null : i })])} /></>}
                  {kind.feels ? <><p className="lab">What is it like?</p><Chips name="What is it like" items={kind.feels.map((f) => [f, f, now.feels.includes(f), () => set({ feels: flip(now.feels, f) })])} /></> : null}
                  {m.also && (map === 'head' || (map === 'endo' && pains) || hot) ? <><p className="lab">{m.also[0]}</p><Chips name={m.also[0]} items={m.also[1].map((a) => [a, a, now.also.includes(a), () => set({ also: map === 'meno' ? (now.also.includes(a) ? [] : [a]) : flip(now.also, a) })])} /></> : null}
                  {map === 'head' && modules.includes('migraine') ? <><p className="lab">Was this a migraine?</p><Chips name="Was this a migraine" items={[['y', 'Yes, add it to my migraines', now.migraine, () => set({ migraine: !now.migraine })]]} /></> : null}
                  <p className="lab">When did it start?</p><Chips name="When did it start" items={whens} />{when === 'other' ? <label className="dt">Which day?<input type="date" className="tm" max={today} min={shift(today, -365)} value={other} onChange={(e) => { setOther(e.target.value && e.target.value <= today ? e.target.value : ''); setErr(''); }} /></label> : null}
                  {err ? <p className="err" role="alert">{err}</p> : null}
                  <button className="go wide" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
                  <p className="foot">Somewhere else too? Tap it on the body, or <button className="txt" onClick={() => open('list')}>choose from a list</button>.</p><p className="foot">FEMME can’t judge an emergency. If something feels wrong, <button className="txt" onClick={() => open('help')}>get help now</button>.</p>
                </section>
              ) : over ? (
                <section className="r" aria-label="Where it hurt">
                  {nearDays.size ? <><h3>Which days?</h3><Chips name="Which days" items={RANGES.map(([k, n]) => [k, n, range === k, () => setRange(k)])} /></> : null}
                  {spots.rows.length ? <div className="bars">{spots.rows.slice(0, 6).map((r) => { const p = PART_OF[r.keys[0]]; return <button className="bar" key={r.code} disabled={!p} aria-label={`${r.name}, ${many(r.n, 'day')}${p ? '. Look closer' : ''}`} onClick={() => toPart(p)}><b>{r.name}</b><span>{many(r.n, 'day')}</span><i><u style={{ width: `${(r.n / spots.most) * 100}%` }} /></i></button>; })}</div> : <p className="foot">{entries ? 'Tap “Now” and touch the place that hurts to begin.' : 'Reading what you logged…'}</p>}
                  {spots.bare ? <p className="foot">{many(spots.bare, 'entry has', 'entries have')} no place, so {spots.bare === 1 ? 'it is' : 'they are'} not on the body.</p> : null}
                  <p className="foot">{NOTES[range]}</p>
                </section>
              ) : (
                <section className="r" aria-label="More symptoms">
                  <button className="txt" onClick={() => open('list')}>Choose from a list instead</button>
                  {isRoot && !part ? <><h3>Maps for one thing</h3><div className="bars">{showing.map((k) => <button className="ln2" key={k} onClick={() => toMap(k)}><span><b>{MAPS[k].t}</b><span className="s">{MAPS[k].about}</span></span><span className="ad has">Open</span></button>)}</div>{showing.length < maps.mine.length + maps.rest.length ? <button className="txt" onClick={() => setEvery(true)}>Show every map</button> : null}</> : null}
                  <h3>Not in one place?</h3>{day === today ? null : <p className="foot">Saved for {say.date(day)}.</p>}<Chips name="Other symptoms" items={others} />
                  {!entries ? <p className="foot" role="status">Reading what you logged…</p> : recent.length ? <><h3>Lately</h3><div className="bars">{recent.slice(0, every ? 40 : 4).map((g) => <button className="ln2" key={g.key} onClick={() => { setOne(g.key); setToast(null); setTimeout(() => title.current?.focus(), 0); }}><span><b>{g.name}</b><span className="s">{g.line}</span></span><span className="ad has">Open</span></button>)}</div>{recent.length > 4 && !every ? <button className="txt" onClick={() => setEvery(true)}>Show all {recent.length}</button> : null}</> : <p className="foot">What you add shows up here, and on the body over time.</p>}
                </section>
              )}
              {isDemonstration() ? <p className="foot whole">Demonstration. The body map is not clinically reviewed.</p> : null}
            </>
          )}
        </div>
      </main>
      <Nav hidden={inert} at={0} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={sheetName} ref={box} {...(covered ? { inert: true } : {})}>
            <div className="sh"><div><h2>{sheetName}</h2>{sheet === 'edit' ? <p className="s">{time(edit.rec)}{edit.rec.painLocations?.length || edit.rec.bodyLocation ? `. ${edit.rec.painLocations?.length ? brief(edit.rec.painLocations.map(placeName).filter(Boolean)) : edit.rec.bodyLocation}` : ''}</p> : null}</div><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={help} /></> : null}
            {sheet === 'list' ? <><p className="s">Tap every place that fits, up to {MOST}.</p>{(part ? [part] : ORDER).map((p) => <div className="grp" key={p}><b>{PARTS[p].n}</b><Chips name={PARTS[p].n} items={PARTS[p].z.filter(([k]) => k).map(([k, n]) => [k, n, now.picked.includes(k), () => pick(k)])} /></div>)}{m.inside && kind.hurts ? <div className="grp"><b>Inside the body</b><Chips name="Inside the body" items={m.inside.map((c) => [c, placeName(c), now.inside.includes(c), () => pickIn(c)])} /></div> : null}<button className="go wide" onClick={listed}>Done</button></> : null}
            {sheet === 'edit' ? (
              <>
                {edit.rec.painScore != null || edit.rec.painLocations?.length ? <Strength value={edit.score} label="How strong was the pain, 1 to 10" onSet={(score) => setEdit({ ...edit, score })} /> : <><p className="lab">How strong was it?</p><Chips name="How strong was it" items={LEVELS.map(([c, n]) => [c, n, edit.level === c, () => setEdit({ ...edit, level: edit.level === c ? null : c })])} /></>}
                {!edit.rec.endedAt && !edit.rec.endedOn && dayOf(edit.rec) >= shift(today, -2) ? <><p className="lab">Is it over?</p><Chips name="Is it over" items={[['y', 'Yes, it stopped now', edit.over, () => setEdit({ ...edit, over: !edit.over })]]} /></> : null}
                {edit.rec.description ? <p className="foot">{edit.rec.description}</p> : null}
                {err ? <p className="err" role="alert">{err}</p> : null}
                <button className="go wide" disabled={busy} onClick={saveEdit}>{busy ? 'Saving…' : 'Save'}</button>
                <button className="txt" disabled={busy} onClick={remove}>{edit.sure ? 'Tap again to remove it for good' : 'Remove this entry'}</button>
              </>
            ) : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast.text}{toast.undo ? <button onClick={toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
