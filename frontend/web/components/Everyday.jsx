'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import { api } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { shift } from '../lib/day.js';
import { ACTS, DRINKS, FEEL, LENSES, MEALS, PICK, GROUPS, REST, SIZES, actName, amountOf, byDay, colorOf, comma, dayLead, dayLines, dayOf, drinkLine, drinkName, enough, entryOf, fromMinute, hhmm, hm, instant, mealAt, minuteOf, mlOf, moveWords, nightOf, overlaps, skyOf, skyWords, sleepAt, sleepWords, slept, timeOf, totals, vesselOf, weekHead, weekOf, weekView, weeksAgo } from '../lib/everyday.js';
import { ICON as I } from '../lib/icons.js';
import { clock, usualFoods, usualSleep } from '../lib/log.js';
import { HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18', LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
const WALK = 'M13 4.500a1.500 1.500 0 1 0 .1 0M9 20.500l2.500-5.500-1-4 3-2.500 2 3 3 1M10.500 11L8 13M13.500 14.500l2.500 6';
const DRAWN = { moon: I.moon, cup: I.cup, bowl: I.bowl, walk: WALK, drink: I.cup, food: I.bowl, move: WALK }, HIGH = { drink: 84, food: 117, move: 150 };
const STARS = [[4, 14], [9, 30], [13, 9], [18, 24], [23, 12], [27, 32], [90, 12], [94, 28], [98, 9]], HOURS = [[11.11, '12 am'], [33.33, '6 am'], [55.56, '12 pm'], [77.78, '6 pm']];
const PATH = { sleep: '/health/sleep', drink: '/health/hydration', food: '/health/food', move: '/health/activities' }, KINDS = Object.keys(PATH);
const VESSEL = {
  cup: ['M9 24h24l-2.500 17a4 4 0 0 1-4 3.500h-11a4 4 0 0 1-4-3.500z', 'M8 18h26l-3.500 23a4 4 0 0 1-4 3.500h-11a4 4 0 0 1-4-3.500zM33 23h4a4 4 0 0 1 0 9h-5.500'],
  glass: ['M11 17h22l-2.200 24a4 4 0 0 1-4 3.500h-9.600a4 4 0 0 1-4-3.500z', 'M10 8h24l-3.200 33a4 4 0 0 1-4 3.500h-9.600a4 4 0 0 1-4-3.500z'],
  bottle: ['M13 20h18v21a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4z', 'M18 3h8v5c0 4 5 5 5 10v23a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V18c0-5 5-6 5-10zM18 7h8'],
};
const Vessel = ({ kind, fill }) => <svg width="44" height="50" viewBox="0 0 44 50" aria-hidden="true"><path d={VESSEL[kind][0]} fill={fill} /><path className="ot" d={VESSEL[kind][1]} /></svg>;
const Plus = () => <Icon d={I.plus} size={22} width={2.2} />;
const TITLE = { help: 'Get help now', sleep: ['When did you sleep?', 'Change this sleep'], drink: ['Add a drink', 'Change this drink'], food: ['What did you eat?', 'Change this meal'], move: ['What did you do?', 'Change this activity'] };
const REMOVED = { sleep: 'Sleep removed', drink: 'Drink removed', food: 'Meal removed', move: 'Activity removed' };

/** Sleep, drinks, food and activity: one day at a time, or seven days to look back on. It lies over whatever opened it. */
export default function Everyday({ today, night, covered, stamp, day: from, start = 'day', at = 0, onLog, onClose, onSignedOut }) {
  const first = from && from <= today ? from : today;
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [view, setView] = useState(start === 'back' ? 'back' : 'day'), [day, setDay] = useState(first), [ago, setAgo] = useState(weeksAgo(today, first)), [sel, setSel] = useState(first), [lens, setLens] = useState('sleep');
  const [sheet, setSheet] = useState(''), [form, setForm] = useState(null), [sure, setSure] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [pouring, setPouring] = useState(0), [toast, setToast] = useState(''), [help, setHelp] = useState([]), [more, setMore] = useState(''), [phone, setPhone] = useState(null), [, tick] = useState(0);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turnNo = useRef(0), changed = useRef(false), reading = useRef(false), gone = useRef(new Set()), chain = useRef(Promise.resolve()), latest = useRef(null);
  latest.current = got;
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

  // ---- her records
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) setFailed('');
    try {
      const [lists, steps] = await Promise.all([Promise.all(KINDS.map((k) => api('GET', `${PATH[k]}?limit=100`))), quiet(api('GET', '/health/behaviour/steps'))]);
      if (!live.current || me !== turnNo.current) return;
      setGot(Object.fromEntries(KINDS.map((k, i) => [k, { rows: lists[i].data, next: lists[i].nextCursor }])));
      setPhone(steps?.suggestion ?? null); setMore('');
    } catch (error) {
      if (lost(error) || me !== turnNo.current) return;
      if (quietly) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; load(true); }, [stamp]);
  // earlier weeks are read only when she goes to them
  const days = weekOf(today, ago), wanted = view === 'back' ? days[0] : day, isShort = (g) => KINDS.filter((k) => !enough(k, g[k].rows, g[k].next, wanted)), short = got ? isShort(got).length > 0 : false;
  const older = async () => {
    if (reading.current) return;
    reading.current = true; setMore('reading');
    const me = turnNo.current, read = {};
    try {
      await Promise.all(isShort(got).map(async (k) => {
        let { rows, next } = got[k];
        while (!enough(k, rows, next, wanted)) { const r = await api('GET', `${PATH[k]}?limit=100&cursor=${next}`); rows = [...rows, ...r.data]; next = r.nextCursor; }
        read[k] = { rows, next };
      }));
      reading.current = false;
      if (!live.current) return;
      setMore('');
      if (me === turnNo.current) setGot((g) => ({ ...g, ...Object.fromEntries(Object.entries(read).map(([k, r]) => [k, { rows: [...g[k].rows, ...r.rows.filter((x) => !g[k].rows.some((y) => y.id === x.id) && !gone.current.has(x.id))], next: r.next }])) }));
      else tick((n) => n + 1);
    } catch (error) { reading.current = false; if (!lost(error)) setMore('failed'); }
  };
  useEffect(() => { if (short && more !== 'failed') older(); }, [short, wanted, got, more]);
  // the sun and the time move on while this stays open
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);

  const book = useMemo(() => (got ? byDay(Object.fromEntries(KINDS.map((k) => [k, got[k].rows]))) : new Map()), [got]);
  const e = entryOf(book, day), isToday = day === today, ready = got && !short, sum = totals(e), nowMinute = minuteOf(today, Date.now());

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ everyday: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = async () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ everyday: true }, ''); shut(); return; }
    closed.current = true;
    await chain.current; // a glass she just tapped is saved before the screen under this one reads again
    onClose(then.current, changed.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], one = all[0], end = all.at(-1);
      if (ev.shiftKey && document.activeElement === one) { ev.preventDefault(); end.focus(); } else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); one.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);
  const opened = useRef(false);
  useEffect(() => { if (ready && start === 'move' && !opened.current) { opened.current = true; openMove(); } }, [ready]);

  // ---- small things
  const goBack = useRef(false), back = () => { goBack.current = true; };
  // once the sheet has gone from the page: back to what opened it, or to the title when that button is gone too
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);
  const tell = (what) => { if (!live.current) return; clearTimeout(timer.current); setToast(what); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const show = (k, f = null) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(''); setSure(false); setForm(f && { key: crypto.randomUUID(), ...f }); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); setSheet(k); };
  const shut = () => { if (busy) return; setSheet(''); setErr(''); back(); };
  const soon = (what) => tell(`${what} is not built yet. It is coming soon.`);
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(view === 'day' ? day : null); else if (i === 3) go('insights'); else soon(name); };
  const move = (to) => { setDay(to); setToast(''); setMore(''); };
  const turnTo = (n, to) => { setAgo(n); setSel(to ?? weekOf(today, n).at(-1)); setMore(''); setToast(''); };
  const put = (k, row) => { changed.current = true; setGot((g) => ({ ...g, [k]: { ...g[k], rows: [row, ...g[k].rows.filter((r) => r.id !== row.id)] } })); };
  const drop = (k, id) => { changed.current = true; gone.current.add(id); setGot((g) => ({ ...g, [k]: { ...g[k], rows: g[k].rows.filter((r) => r.id !== id) } })); };
  const set = (part) => { setErr(''); setSure(false); setForm((f) => ({ ...f, ...part })); };
  /** The time she gave, or only the day when she gave none. */
  const stamped = (word, t) => (t ? { [`${word}At`]: instant(day, t).toISOString() } : { [`${word}On`]: { value: day, precision: 'DAY' } });
  const ahead = (t) => isToday && t && instant(day, t) > new Date();

  // ---- saving
  /** One tap for a glass of water. Each tap is kept in turn, so quick taps are all saved. */
  const pour = () => {
    const body = { amount: 250, unit: 'mL', drink: 'Water', termCode: 'WATER', ...stamped('occurred', isToday ? hhmm(Date.now()) : '') };
    setPouring((n) => n + 1); setToast('');
    if (navigator.vibrate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) { try { navigator.vibrate(10); } catch { /* not allowed here */ } }
    chain.current = chain.current.then(async () => {
      try { const row = await api('POST', `${PATH.drink}/quick`, body, crypto.randomUUID()); changed.current = true; if (live.current) { put('drink', row); tell('Glass of water added'); } } catch (error) { if (!lost(error)) tell(words(error, 'That glass didn’t save.')); } finally { if (live.current) setPouring((n) => n - 1); }
    });
  };
  const send = async (k, body, said) => {
    if (busy) return;
    setBusy('save'); setErr('');
    const rec = form.id && latest.current[k].rows.find((r) => r.id === form.id);
    try {
      const row = form.id ? await api('PATCH', `${PATH[k]}/${form.id}`, { ...body, expectedRevision: rec?.revision ?? form.revision }) : await api('POST', PATH[k], body, form.key);
      if (!live.current) return;
      put(k, row); setSheet(''); back(); tell(said);
    } catch (error) {
      if (lost(error)) return;
      if (error.status && error.status !== 502) setForm((f) => f && { ...f, key: crypto.randomUUID() }); // refused, so the next try is a new one
      if (error.status === 409 || error.status === 404) load(true);
      setErr(error.status === 409 ? 'This changed somewhere else, so it was read again. Please save once more.' : words(error, 'That didn’t save.'));
    } finally { if (live.current) setBusy(''); }
  };
  const cut = async () => {
    if (busy) return;
    if (sheet !== 'drink' && !sure) return setSure(true);
    setBusy('cut'); setErr('');
    try { await api('DELETE', `${PATH[sheet]}/${form.id}`); if (!live.current) return; drop(sheet, form.id); setSheet(''); back(); tell(REMOVED[sheet]); } catch (error) { if (!lost(error)) { if (error.status === 404) load(true); setErr(words(error, 'That wasn’t removed.')); } } finally { if (live.current) setBusy(''); }
  };
  const rate = async (r, q) => {
    if (busy) return;
    setBusy(`rest${q}`); setToast('');
    try { const row = await api('PATCH', `${PATH.sleep}/${r.id}`, { quality: r.quality === q ? null : q, expectedRevision: r.revision }); if (live.current) put('sleep', row); } catch (error) { if (!lost(error)) { if (error.status === 409 || error.status === 404) load(true); tell(error.status === 409 ? 'This changed somewhere else, so it was read again. Please tap once more.' : error.status === 400 && r.quality === q ? 'This sleep has no times, so how you slept is kept. You can change it, or remove the sleep.' : words(error, 'That didn’t save.')); } } finally { if (live.current) setBusy(''); }
  };
  const addSteps = async () => {
    if (busy) return;
    setBusy('steps');
    try { const row = await api('POST', '/health/behaviour/steps/add', { day: phone.day }); if (!live.current) return; if (row) put('move', row); setPhone(null); tell(`${comma(phone.steps)} steps added to your activity`); } catch (error) { if (!lost(error)) { if (error.status === 409) load(true); tell(words(error, 'Your steps were not added.')); } } finally { if (live.current) setBusy(''); }
  };

  // ---- the sheets: what each starts from
  const openSleep = (r, nap) => {
    if (r) return show('sleep', { id: r.id, revision: r.revision, wide: !r.startedAt || !r.endedAt || minuteOf(day, r.startedAt) < -240 || minuteOf(day, r.endedAt) > 840, a: r.startedAt ? hhmm(r.startedAt) : '23:00', b: r.endedAt ? hhmm(r.endedAt) : '07:00', q: r.quality });
    const top = isToday ? Math.floor(nowMinute / 15) * 15 : 1425;
    if (nap) { const end = Math.max(0, ...e.sleep.filter((s) => s.endedAt).map((s) => minuteOf(day, s.endedAt))), b = Math.min(top, end + 120); return show('sleep', { wide: true, a: fromMinute(b - 60), b: fromMinute(b), q: null }); }
    const usual = usualSleep(got.sleep.rows), a = usual ? usual[0] * 15 - 240 : -60, b = Math.min(top, usual ? usual[1] * 15 - 240 : 420);
    return show('sleep', { wide: false, a: fromMinute(Math.min(a, b - 60)), b: fromMinute(Math.max(b, 0)), q: null });
  };
  const openDrink = (r) => show('drink', r ? { id: r.id, revision: r.revision, kind: DRINKS.some(([k]) => k === r.termCode) ? r.termCode : r.drink ? 'OTHER' : '', name: r.drink ?? '', from: [r.termCode, r.drink ?? ''], size: SIZES.find(([, , ml]) => ml === mlOf(r))?.[0] ?? '', as: amountOf(r), time: r.occurredAt ? hhmm(r.occurredAt) : '', was: r.occurredAt ? hhmm(r.occurredAt) : '' } : { kind: 'TEA', name: '', size: 'cup', time: isToday ? hhmm(Date.now()) : '' });
  const openFood = (r, m) => { const now = mealAt(new Date().getHours()), meal = r?.mealType ?? m ?? now; show('food', r ? { id: r.id, revision: r.revision, meal, text: r.description, groups: r.categories ?? [], time: r.occurredAt ? hhmm(r.occurredAt) : '', was: r.occurredAt ? hhmm(r.occurredAt) : '' } : { meal, text: '', groups: [], time: isToday && meal === now ? hhmm(Date.now()) : '' }); };
  const openMove = (r) => show('move', r ? { id: r.id, revision: r.revision, kind: ACTS.some(([k]) => k === r.termCode) ? r.termCode : 'OTHER', name: r.name, from: [r.termCode, r.name], mins: r.durationMinutes ?? 0, effort: r.effort, steps: r.steps, time: r.startedAt ? hhmm(r.startedAt) : '', was: r.startedAt ? hhmm(r.startedAt) : '' } : { kind: 'WALKING', name: '', mins: 30, effort: null, time: '' });
  /** Her own word for it, like chai or evening walk, stays unless she changes what it was. */
  const named = (field, name) => (!name || (form.from && form.kind === (form.from[0] ?? 'OTHER') && (form.kind !== 'OTHER' || name === form.from[1])) ? {} : { [field]: name, termCode: form.kind });
  /** Only a changed time is sent, so one that was exact to the second stays so. */
  const whenOf = (word) => (form.id && form.time === form.was ? {} : stamped(word, form.time));

  const saveSleep = () => {
    if (!form.a || !form.b) return setErr('Give both times.');
    const s = sleepAt(day, form.a, form.b);
    if (s.end > new Date()) return setErr(`It is not ${clock(s.end)} yet. Log this after you wake up.`);
    if (s.minutes > 1200) return setErr('That is more than 20 hours. Please check the two times.');
    const near = [day, shift(day, -1), shift(day, 1)].flatMap((d) => entryOf(book, d).sleep);
    if (overlaps(near, s.start, s.end, form.id)) return setErr('Part of this time is already in another sleep you logged.');
    return send('sleep', { startedAt: s.start.toISOString(), endedAt: s.end.toISOString(), durationMinutes: s.minutes, quality: form.q ?? null }, `${hm(s.minutes)} of sleep saved`);
  };
  const saveDrink = () => {
    const other = form.kind === 'OTHER', name = other ? form.name.trim() : DRINKS.find(([k]) => k === form.kind)?.[1], size = SIZES.find(([k]) => k === form.size);
    if (other && !name) return setErr('Write what you drank.');
    if (ahead(form.time)) return setErr('That time has not come yet.');
    return send('drink', { ...(size ? { amount: size[2], unit: 'mL' } : {}), ...named('drink', name), ...whenOf('occurred') }, `${name ?? 'Drink'} saved`);
  };
  const saveFood = () => {
    const text = form.text.trim();
    if (!text) return setErr('Write what you ate. A word is enough.');
    if (ahead(form.time)) return setErr('That time has not come yet.');
    return send('food', { mealType: form.meal, description: text, categories: form.groups.length ? form.groups : form.id ? null : undefined, ...whenOf('occurred') }, `${form.meal === 'OTHER' ? 'Meal' : MEALS.find(([k]) => k === form.meal)[1]} saved`);
  };
  const saveMove = () => {
    const other = form.kind === 'OTHER', name = other ? form.name.trim() : ACTS.find(([k]) => k === form.kind)[1];
    if (other && !name) return setErr('Write what you did.');
    if (ahead(form.time)) return setErr('That time has not come yet.');
    return send('move', { ...named('name', name), ...(form.mins || form.id ? { durationMinutes: form.mins || null } : {}), effort: form.effort ?? null, ...whenOf('started') }, `${name} saved`);
  };
  const again = useMemo(() => (got?.move.rows ?? []).filter((r) => r.durationMinutes && dayOf('move', r)).sort((a, b) => dayOf('move', b).localeCompare(dayOf('move', a)))[0], [got]);
  const repeat = async () => {
    if (busy) return;
    setBusy('again'); setToast('');
    try { const row = await api('POST', `${PATH.move}/quick`, { name: again.name, ...(again.termCode ? { termCode: again.termCode } : {}), durationMinutes: again.durationMinutes, ...(again.effort ? { effort: again.effort } : {}), ...stamped('started', '') }, crypto.randomUUID()); if (live.current) { put('move', row); tell(`${actName(again)} added, ${hm(again.durationMinutes)}`); } } catch (error) { if (!lost(error)) tell(words(error, 'That didn’t save.')); } finally { if (live.current) setBusy(''); }
  };

  // ---- what she sees
  const inert = sheet || covered ? { inert: true } : {}, dayName = (d) => (d === today ? 'Today' : d === shift(today, -1) ? 'Yesterday' : say.long(d).split(' ')[0]), problem = err ? <p className="err" role="alert">{err}</p> : null;
  const waiting = more === 'failed' ? <p className="foot" role="alert">This part could not load. <button className="txt" onClick={() => setMore('')}>Try again</button></p> : <p className="foot" role="status">Opening…</p>;

  const sleepPart = () => {
    const one = e.sleep.length === 1 ? e.sleep[0] : null, night0 = nightOf(e.sleep), longest = Math.max(0, ...e.sleep.map(slept)), word = isToday ? 'Last night' : 'The night before';
    return (
      <section className="c1" aria-label="Sleep">
        <h3>{!e.sleep.length || (one && night0) ? word : one ? 'Sleep' : 'Sleep, all of it'}</h3>
        {one ? (
          <>
            <p className="tms">{sleepWords(one)}</p><p className="foot" id="ev-rest">How did you sleep?</p>
            <div className="th" role="group" aria-labelledby="ev-rest" style={{ marginTop: 10 }}>{REST.map(([k, name]) => <button key={k} aria-pressed={busy.startsWith('rest') ? busy === `rest${k}` && one.quality !== k : one.quality === k} onClick={() => rate(one, k)}>{name}</button>)}</div>
          </>
        ) : e.sleep.length ? (
          <>
            <p className="tms">{sum.slept ? `${hm(sum.slept)} in ${many(e.sleep.length, 'stretch', 'stretches')}` : many(e.sleep.length, 'sleep')}</p>{longest ? <p className="foot">The longest was {hm(longest)}.</p> : null}
            <div className="ml">{e.sleep.map((s) => <button key={s.id} className="mr w" onClick={() => openSleep(s)}><Icon d={I.moon} size={22} /><span style={{ color: 'inherit' }}><b>{sleepWords(s)}</b><span className="s">{[s.startedAt && s.endedAt && hm(slept(s)), REST.find(([k]) => k === s.quality)?.[1].toLowerCase()].filter(Boolean).join(', ')}</span></span><em>Change</em></button>)}</div>
          </>
        ) : <p className="foot">{isToday ? 'When did you fall asleep, and when did you wake?' : 'If you remember, you can still add it.'}</p>}
        <div className="acts1">{night0 ? null : <button className="add1" onClick={() => openSleep(null)}><Plus />{isToday ? 'Add last night' : 'Add this night'}</button>}{one ? <button className="txt" onClick={() => openSleep(one)}>Change the times</button> : null}{e.sleep.length ? <button className="txt" onClick={() => openSleep(null, true)}>Add another sleep</button> : null}</div>
      </section>
    );
  };
  const oneDay = () => {
    const sky = ready ? skyOf(day, e, isToday ? nowMinute : null) : null, groups = sum.groups, empty = MEALS.slice(0, 4).filter(([k]) => !e.food.some((f) => f.mealType === k));
    const ring = Array.from({ length: Math.max(6, groups.length) }, (_, i, all = Math.max(6, groups.length)) => { const a = ((i * 360) / all - 90) * (Math.PI / 180); return { g: groups[i], x: 84 + 46 * Math.cos(a), y: 84 + 46 * Math.sin(a), r: all > 8 ? 13 : all > 6 ? 16 : 19 }; });
    return (
      <>
        <section className="wd1" aria-label="The day at a glance">
          <div className="pick"><button className="icon" aria-label="The day before" disabled={!!busy} onClick={() => move(shift(day, -1))}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{dayName(day)}<span className="s">{isToday || day === shift(today, -1) ? say.long(day) : say.date(day)}</span></p><button className="icon" aria-label="The day after" disabled={isToday || !!busy} onClick={() => move(shift(day, 1))}><Icon d={RIGHT} width={2} /></button></div>
          {!ready ? waiting : (
            <>
              <h2 className="lead" style={{ marginTop: 14 }}>{dayLead(e, isToday)}</h2>
              <div className="sky" role="img" aria-label={skyWords(e)}>
                {STARS.map(([x, y]) => <u key={x} style={{ left: `${x}%`, top: `${y}%` }} />)}
                <svg className="arc" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M33.300 40Q58.300 -8 83.300 40" /></svg>
                {sky.sun ? <span className="sun" style={{ left: `${sky.sun.x}%`, top: `${sky.sun.y}%` }} /> : null}
                {sky.naps.map((n) => <span key={n.id} className="zz" style={{ left: `${n.x}%`, width: `${n.w}%` }}>{n.icon ? <Icon d={I.moon} size={20} width={2} /> : null}{n.text}</span>)}
                {sky.marks.map((m) => <span key={m.id} className="mk1" style={{ left: `${m.x}%`, top: HIGH[m.kind] }}><Icon d={DRAWN[m.kind]} size={19} />{m.n > 1 ? <b>{m.n}</b> : null}</span>)}
                {sky.now !== null ? <span className="veil" style={{ left: `${sky.now}%` }} /> : null}
              </div>
              <div className="hrs" aria-hidden="true">{HOURS.map(([x, name]) => <span key={x} style={{ left: `${x}%` }}>{name}</span>)}</div>
            </>
          )}
        </section>
        {!ready ? null : (
          <>
            {sleepPart()}
            <section className="c2" aria-label="Drinks">
              <h3>Drinks</h3>
              {e.drink.length || pouring ? <><div className="vs">{e.drink.map((d) => <button key={d.id} className="v1" aria-label={`${drinkName(d)}, ${amountOf(d)}${d.occurredAt ? ` at ${clock(d.occurredAt)}` : ''}. Change or remove`} onClick={() => openDrink(d)}><Vessel kind={vesselOf(mlOf(d))} fill={colorOf(d)} />{d.occurredAt ? clock(d.occurredAt).replace(/ [ap]m/, '') : drinkName(d).split(' ')[0].slice(0, 7)}</button>)}{Array.from({ length: pouring }, (_, i) => <span key={i} className="v1 w" aria-hidden="true"><Vessel kind="glass" fill={DRINKS[0][2]} />Saving</span>)}</div>{e.drink.length ? <p className="foot">{drinkLine(e)}</p> : null}</> : <p className="foot">Water, tea, buttermilk. Anything you drink counts.</p>}
              <div className="acts1"><button className="add1" onClick={pour}><Plus />Glass of water</button><button className="txt" onClick={() => openDrink(null)}>Another drink</button></div>
            </section>
            <section className="c1" aria-label="Food">
              <h3>Food</h3>
              <div className="th1">
                <svg viewBox="0 0 168 168" aria-hidden="true"><circle cx="84" cy="84" r="81" fill="#efd9c6" stroke="#a8765a" strokeWidth="2" /><circle cx="84" cy="84" r="71" fill="#f9ebdd" stroke="#c79a7c" strokeWidth="1.2" />{ring.map((b, i) => <circle key={i} cx={b.x.toFixed(1)} cy={b.y.toFixed(1)} r={b.r} fill={b.g?.[2] ?? 'transparent'} stroke={b.g ? '#7a4a38' : '#c79a7c'} strokeWidth="1.6" strokeDasharray={b.g ? undefined : '3 4'} />)}</svg>
                <div>{groups.length ? <><p style={{ fontWeight: 600 }}>{isToday ? 'On your plate today' : 'On your plate'}</p><ul className="gs">{groups.map(([k, name, c]) => <li key={k}><i style={{ background: c }} />{name}</li>)}</ul></> : <p>{e.food.length ? 'Choose what was in a meal and your plate fills up.' : 'Your plate fills as you add what you ate.'}</p>}</div>
              </div>
              <div className="ml">{MEALS.flatMap(([k, name]) => { const mine = e.food.filter((f) => f.mealType === k); return mine.length ? mine.map((f, i) => <button key={f.id} className="mr" onClick={() => openFood(f)}><span>{i ? '' : name}</span><b>{f.description}</b><em>Change</em></button>) : k === 'OTHER' ? [] : [<button key={k} className="mr" aria-label={`Add ${name.toLowerCase()}`} onClick={() => openFood(null, k)}><span>{name}</span><b /><em>Add</em></button>]; })}</div>
              {empty.length < 4 ? <button className="txt" style={{ marginTop: 8 }} onClick={() => openFood(null)}>Add more food</button> : null}
            </section>
            <section className="c2" aria-label="Activity">
              <h3>Activity</h3>
              {e.move.length ? <div className="ml">{e.move.map((m) => { const [a, b] = moveWords(m); return <button key={m.id} className="mr w" onClick={() => openMove(m)}><Icon d={WALK} size={22} width={1.9} /><span style={{ color: 'inherit' }}><b>{a}</b>{b ? <span className="s">{b}</span> : null}</span><em>Change</em></button>; })}</div> : <p className="foot">A walk, yoga, housework. Whatever you did.</p>}
              {phone && phone.day === day ? <div className="fromp"><div><b>{comma(phone.steps)} steps</b><span className="s">From your phone. Not added yet.</span></div><button className="txt" aria-label={`Add ${comma(phone.steps)} steps to your activity`} disabled={!!busy} onClick={addSteps}>Add</button></div> : null}
              <div className="acts1"><button className="add1" onClick={() => openMove(null)}><Plus />Add activity</button>{again ? <button className="txt" disabled={!!busy} onClick={repeat}>{actName(again)} again, {hm(again.durationMinutes)}</button> : null}</div>
            </section>
          </>
        )}
      </>
    );
  };
  const lookBack = () => {
    const v = ready ? weekView({ book, days, lens }) : null, nothing = !book.size, [lead, sub] = weekHead({ book, days, lens }), title = `${say.date(days[0]).split(' ')[1] === say.date(days[6]).split(' ')[1] ? days[0].slice(8).replace(/^0/, '') : say.date(days[0])} to ${say.date(days[6])}`;
    const shown = days.includes(sel) ? sel : days[6];
    return (
      <>
        <section className="c1" aria-label="Your week">
          <div className="pick"><button className="icon" aria-label="The week before" onClick={() => turnTo(ago + 1)}><Icon d={LEFT} width={2} /></button><p aria-live="polite">{ago ? title : 'Last 7 days'}<span className="s">{ago ? say.monthYear(days[6]).split(' ')[1] : title}</span></p><button className="icon" aria-label="The week after" disabled={!ago} onClick={() => turnTo(ago - 1)}><Icon d={RIGHT} width={2} /></button></div>
          {!ready ? waiting : nothing ? <><h2 className="lead" style={{ marginTop: 16 }}>Your week will show here</h2><p className="foot">Log any of these on any day. You never have to log them all.</p><button className="go" style={{ marginTop: 18 }} onClick={() => { move(today); setView('day'); }}>Log today</button></> : (
            <>
              <div className="chips" role="group" aria-label="What to show" style={{ marginTop: 16 }}>{LENSES.map(([k, name]) => <button key={k} className="chip" aria-pressed={lens === k} onClick={() => setLens(k)}>{name}</button>)}</div>
              <h2 className="lead" style={{ marginTop: 20 }}>{lead}</h2><p className="foot">{sub}</p>
              {!v.cols.some((c) => c.has) ? null : v.grid ? (
                <div className="grd" role="group" aria-label="Food groups by day">
                  <div className="gw gh"><span />{v.cols.map((c) => <button key={c.day} aria-pressed={c.day === shown} aria-label={say.long(c.day)} onClick={() => setSel(c.day)}>{c.name}<b>{c.date}</b></button>)}</div>
                  {v.grid.map((g) => <div key={g.key} className="gw" role="img" aria-label={`${g.name}: ${g.on.some(Boolean) ? many(g.on.filter(Boolean).length, 'day') : 'no days'}`}><span>{g.name}</span>{g.on.map((on, i) => <span key={days[i]}><i className={on ? '' : 'q'} style={on ? { background: g.color } : undefined} /></span>)}</div>)}
                  {v.grid.length ? null : <div className="gw" role="img" aria-label={`Food logged on ${many(v.plain.filter(Boolean).length, 'day')}`}><span>Food logged</span>{v.plain.map((on, i) => <span key={days[i]}><i className={on ? '' : 'q'} style={on ? { background: '#f0c777' } : undefined} /></span>)}</div>}
                </div>
              ) : (
                <div className="ch">
                  <div className="gl1" aria-hidden="true">{v.axis.map((a) => <i key={a.y} style={{ top: `${a.y}%` }} />)}</div>
                  <div className="ax" aria-hidden="true">{v.axis.map((a) => <span key={a.y} style={{ top: `${a.y}%` }}>{a.name}</span>)}</div>
                  {v.cols.map((c) => <button key={c.day} className="cb" aria-pressed={c.day === shown} aria-label={c.said} onClick={() => setSel(c.day)}><span className="cl">{c.bars.map((b) => <i key={b.y} style={{ top: `${b.y}%`, height: `${b.h}%`, background: { sleep: '#c9b3e0', drink: '#8fc6d6', move: '#f3a35f' }[lens] }} />)}{c.label ? <span className={`n ${c.at.up ? 'up' : 'dn'}`} style={{ top: `${c.at.y}%` }}>{c.label}</span> : c.has ? null : <span className="no1" />}</span>{c.name}<b>{c.date}</b></button>)}
                </div>
              )}
              <p className="foot">This shows only what you logged. An empty day is not a missed day.</p>
            </>
          )}
        </section>
        {ready && !nothing ? <section className="c2" aria-label="The day you picked"><h3>{say.long(shown)}</h3><ul className="dl">{dayLines(entryOf(book, shown)).map(([d, t]) => <li key={d}><Icon d={DRAWN[d]} size={26} /><span>{t}</span></li>)}</ul><button className="txt" style={{ marginTop: 8 }} onClick={() => { move(shown); setView('day'); }}>Open this day</button></section> : null}
      </>
    );
  };

  const timeField = (label) => <div className="lr"><label htmlFor="ev-time">{label} <span className="s">Leave empty if you don’t remember</span></label><input id="ev-time" className="tm" type="time" value={form.time} onChange={(ev) => set({ time: ev.target.value })} /></div>;
  const buttons = (save, word = 'Save') => <>{problem}{sure ? <p className="foot" role="status">Remove this? It can’t be undone.</p> : null}<div className="two"><button className="go" disabled={!!busy} onClick={save}>{busy === 'save' ? 'Saving…' : word}</button>{form.id ? <button className="ln" disabled={!!busy} onClick={cut}>{busy === 'cut' ? 'Removing…' : sure ? 'Yes, remove' : 'Remove'}</button> : null}</div></>;
  const chips = (list, value, pick) => <div className="chips">{list.map(([k, name]) => <button key={k} className="chip" aria-pressed={value === k} onClick={() => pick(k)}>{name}</button>)}</div>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={help} />;
    if (sheet === 'sleep') {
      const s = form.a && form.b ? sleepAt(day, form.a, form.b) : null, lo = -240, hi = form.wide ? 1425 : 840, snap = (v) => Math.round(v / 15) * 15;
      return (
        <>
          <p className="big1" aria-live="polite">{s && s.minutes <= 1200 ? <>{Math.floor(s.minutes / 60)}<small>h</small>{s.minutes % 60}<small>min</small></> : '–'}</p>
          <div className="lr"><label htmlFor="ev-a">Fell asleep</label><input id="ev-a" className="tm" type="time" value={form.a} onChange={(ev) => set({ a: ev.target.value })} /></div>
          {s ? <input className="rg1" type="range" min={lo} max={hi} step="15" value={snap(s.a)} aria-label="Fell asleep" aria-valuetext={clock(s.start)} onChange={(ev) => set({ a: fromMinute(Math.min(Number(ev.target.value), s.b - 15)) })} /> : null}
          <div className="lr" style={{ marginTop: 6 }}><label htmlFor="ev-b">Woke up</label><input id="ev-b" className="tm" type="time" value={form.b} onChange={(ev) => set({ b: ev.target.value })} /></div>
          {s ? <input className="rg1" type="range" min={lo} max={hi} step="15" value={snap(s.b)} aria-label="Woke up" aria-valuetext={clock(s.end)} onChange={(ev) => set({ b: fromMinute(Math.max(Number(ev.target.value), s.a + 15, 0)) })} /> : null}
          <p className="lab" id="ev-q" style={{ marginTop: 10 }}>How did you sleep? <span>Only if you like</span></p>
          <div className="th" role="group" aria-labelledby="ev-q">{REST.map(([k, name]) => <button key={k} aria-pressed={form.q === k} onClick={() => set({ q: form.q === k ? null : k })}>{name}</button>)}</div>
          {buttons(saveSleep)}
        </>
      );
    }
    if (sheet === 'drink') {
      return (
        <>
          <p className="lab">What was it?</p>{chips(DRINKS, form.kind, (kind) => set({ kind, name: kind === 'OTHER' && form.kind !== 'OTHER' ? '' : form.name }))}
          {form.kind === 'OTHER' ? <input className="inp" aria-label="What you drank" placeholder="Nimbu pani, buttermilk" maxLength={160} value={form.name} onChange={(ev) => set({ name: ev.target.value })} /> : null}
          <p className="lab">How much?{form.id && !form.size ? <span> You logged {form.as}</span> : null}</p>
          <div className="sz">{SIZES.map(([k, name, ml]) => <button key={k} aria-pressed={form.size === k} onClick={() => set({ size: k })}><Vessel kind={k} fill={DRINKS.find(([d]) => d === form.kind)?.[2] ?? '#d9b3c4'} />{name}<span>{ml} ml</span></button>)}</div>
          {timeField('When?')}{buttons(saveDrink, form.id ? 'Save' : 'Add')}
        </>
      );
    }
    if (sheet === 'food') {
      const usual = form.text ? [] : usualFoods(got.food.rows, form.meal), list = form.groups.includes('OTHER') ? GROUPS : PICK;
      return (
        <>
          {chips(form.meal === 'OTHER' ? MEALS : MEALS.slice(0, 4), form.meal, (meal) => set({ meal, ...(form.id ? {} : { time: isToday && meal === mealAt(new Date().getHours()) ? hhmm(Date.now()) : '' }) }))}
          <input className="inp" aria-label="What you ate" placeholder="Poha, dal and rice, an apple" maxLength={500} value={form.text} onChange={(ev) => set({ text: ev.target.value })} />
          {usual.length ? <><p className="foot">You often have</p><div className="chips" style={{ marginTop: 6 }}>{usual.map((d) => <button key={d} className="chip" onClick={() => set({ text: d })}>{d}</button>)}</div></> : null}
          <p className="lab">What was in it? <span>Only if you like</span></p>
          <div className="chips">{list.map(([k, name, c]) => { const on = form.groups.includes(k); return <button key={k} className="chip" aria-pressed={on} onClick={() => set({ groups: on ? form.groups.filter((g) => g !== k) : [...form.groups, k] })}><span className="dt1" style={{ background: c }} />{name}</button>; })}</div>
          {timeField('When?')}{buttons(saveFood)}
        </>
      );
    }
    return (
      <>
        {chips(ACTS, form.kind, (kind) => set({ kind, name: kind === 'OTHER' && form.kind !== 'OTHER' ? '' : form.name }))}
        {form.kind === 'OTHER' ? <input className="inp" aria-label="What you did" placeholder="Garba, gardening" maxLength={160} value={form.name} onChange={(ev) => set({ name: ev.target.value })} /> : null}
        <p className="lab">How long?</p>
        <div className="num"><button aria-label="5 minutes less" disabled={!form.mins} onClick={() => set({ mins: Math.max(0, form.mins - 5) })}>−</button><p aria-live="polite">{form.mins ? <>{form.mins}<small>min</small></> : <span className="un">Not set</span>}</p><button aria-label="5 minutes more" onClick={() => set({ mins: Math.min(Math.max(1440, form.mins), form.mins + 5) })}>+</button></div>
        <p className="lab" id="ev-f">How did it feel? <span>Only if you like</span></p>
        <div className="th" role="group" aria-labelledby="ev-f">{FEEL.map(([k, name]) => <button key={k} aria-pressed={form.effort === k} onClick={() => set({ effort: form.effort === k ? null : k })}>{name}</button>)}</div>
        {timeField('Started at')}{form.steps ? <p className="foot">{comma(form.steps)} steps stay with this activity.</p> : null}{buttons(saveMove)}
      </>
    );
  };
  const title = sheet && (sheet === 'help' ? TITLE.help : TITLE[sheet][form?.id ? 1 : 0]);

  return (
    <div className={`fm fu sg mj ev1${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Everyday</h1><button className="help" onClick={() => show('help')}>Help</button></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !got ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your days</p></section> : (
              <>
                <div className="seg" role="group" aria-label="What to show"><button aria-pressed={view === 'day'} onClick={() => { setView('day'); setMore(''); setToast(''); }}>One day</button><button aria-pressed={view === 'back'} onClick={() => { turnTo(weeksAgo(today, day), day); setView('back'); }}>Look back</button></div>
                {view === 'day' ? oneDay() : lookBack()}
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} at={at} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><div><h2 style={{ fontSize: 24 }}>{title}</h2>{sheet !== 'help' && !isToday ? <p className="s">{say.long(day)}</p> : null}</div><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {inside()}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
