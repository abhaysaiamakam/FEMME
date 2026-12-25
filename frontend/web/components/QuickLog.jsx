'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/today.css';
import '../app/log.css';
import { api, isDemonstration } from '../lib/api';
import { ICON as I } from '../lib/icons.js';
import { back, clock, cycleDay, dayOf, doseLines, firstSymptoms, localDay, localTime, nightOf, nightTime, periodQuestion, quarter, readWords, stamp, usualFoods, usualSleep } from '../lib/log.js';
import { MOODS } from '../lib/moods.js';
import { Face, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

const X = 'M6 6l12 12M18 6L6 18', PLUS = 'M12 5v14M5 12h14', SEND = 'M5 12h14M13 6l6 6-6 6', DROP = 'M12 3.500c4 5 6 7.500 6 10.500a6 6 0 0 1-12 0c0-3 2-5.500 6-10.500z';
const MOON = 'M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z', SUN = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1 1M17.400 17.400l1 1M5.600 18.400l1-1M17.400 6.600l1-1';
const HEART = 'M12 20.500C6 16 3.500 13 3.500 9.500a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z';
const STRONG = [['MILD', 'Mild'], ['MODERATE', 'Moderate'], ['SEVERE', 'Severe'], ['VERY_SEVERE', 'Very severe']];
const FLOWS = [['SPOTTING', 'Spotting'], ['LIGHT', 'Light'], ['MEDIUM', 'Medium'], ['HEAVY', 'Heavy']], RED = ['#d9727c', '#c74a5c', '#a82a45', '#7d1230'], REDNIGHT = ['#f2a6a4', '#ee8389', '#e8606a', '#d9405a'];
const MEALS = [['BREAKFAST', 'Breakfast'], ['LUNCH', 'Lunch'], ['DINNER', 'Dinner'], ['SNACK', 'Snack']], REST = [['POOR', 'Poor'], ['FAIR', 'Fair'], ['GOOD', 'Good']];
const FEEDS = [['Left', { kind: 'BREAST', side: 'LEFT' }], ['Right', { kind: 'BREAST', side: 'RIGHT' }], ['Both sides', { kind: 'BREAST', side: 'BOTH' }], ['Expressed milk', { kind: 'EXPRESSED_MILK' }], ['Formula', { kind: 'FORMULA' }]];
const NAMES = { mood: ['Mood', I.face], sym: ['Symptoms', I.pulse], period: ['Period', I.drop], kick: ['Baby', I.kick], feed: ['Feed', I.bottle], flush: ['Flushes', I.flame], water: ['Water', I.cup], sleep: ['Sleep', I.moon], med: ['Medicine', I.pillc], food: ['Food', I.bowl] };
const FIRST = { PREGNANT: ['kick', 'mood', 'sym'], POSTPARTUM: ['feed', 'mood', 'sym', 'period'], PERIMENOPAUSE: ['flush', 'mood', 'sym', 'period'], MENOPAUSE: ['flush', 'mood', 'sym', 'period'] };
/** Where a button elsewhere in the app opens this screen. */
export const LOG_AT = { 'log-symptom': 'sym', 'log-pain': 'sym', 'log-period': 'period', 'log-mood': 'mood', 'log-medication': 'med', 'log-sleep': 'sleep', 'log-food': 'food', 'log-water': 'water', feed: 'feed', flush: 'flush', movements: 'kick' };
const PATH = { sym: '/health/symptoms', water: '/health/hydration', food: '/health/food', sleep: '/health/sleep', mood: '/health/check-ins', bleed: '/health/bleeding-days', cycle: '/health/cycles', feed: '/health/feeding' };
const TITLES = { when: 'When was it?', all: 'All symptoms', kept: 'Saved', help: 'Get help now', med: 'Add a medicine' };
const rows = (reply) => (Array.isArray(reply) ? reply : reply?.data ?? null);
const lower = (text) => text[0].toLowerCase() + text.slice(1), upper = (text) => text[0].toUpperCase() + text.slice(1);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const hm = (minutes) => `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const place = (q) => `calc(23px + (100% - 46px) * ${q / 64})`;

/** Quick log: she taps what is true, it is saved at once in her own records, and it can be undone. */
export default function QuickLog({ body: canMap = true, mind: canMind = false, every: canMove = true, top = true, list: canList = true, stage, pregnancy, start, at: startDay, night, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [missing, setMissing] = useState([]);
  const [day, setDay] = useState(() => startDay ?? localDay(Date.now())), [exact, setExact] = useState(() => !startDay || startDay === localDay(Date.now()));
  const [busy, setBusy] = useState({}), [last, setLast] = useState(null), [sheet, setSheet] = useState(''), [toast, setToast] = useState(''), [alert, setAlert] = useState(null), [help, setHelp] = useState([]);
  const [text, setText] = useState(''), [heard, setHeard] = useState(null), [find, setFind] = useState(''), [food, setFood] = useState(''), [meal, setMeal] = useState(() => { const h = new Date().getHours(); return h < 11 ? 'BREAKFAST' : h < 16 ? 'LUNCH' : h < 19 ? 'SNACK' : 'DINNER'; });
  const [drag, setDrag] = useState(null), [asked, setAsked] = useState({}), [kick, setKick] = useState(null);
  const put = useRef({}), box = useRef(null), from = useRef(null), chain = useRef(Promise.resolve()), live = useRef(true), timer = useRef(0), visit = useRef(new Set()), latest = useRef(null), saved = useRef(0), nightTimer = useRef(0), nightSaving = useRef(null);
  latest.current = data;
  const today = localDay(Date.now()), isToday = day === today, dayWord = isToday ? 'today' : day === back(today, 1) ? 'yesterday' : new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  const flushes = stage === 'PERIMENOPAUSE' || stage === 'MENOPAUSE', pregnant = stage === 'PREGNANT', cycling = !pregnant && !['POSTPARTUM', 'MENOPAUSE'].includes(stage);

  // ---- her records
  const load = async () => {
    setFailed('');
    try {
      const terms = (await api('GET', '/health/vocabularies/symptom')).terms;
      const [sym, water, meals, sleep, moods, bleed, cycles, list, overview] = await Promise.all([PATH.sym, `${PATH.water}?limit=100`, `${PATH.food}?limit=100`, `${PATH.sleep}?limit=30`, `${PATH.mood}?limit=100`, `${PATH.bleed}?limit=60`, PATH.cycle, '/health/medications', stage === 'POSTPARTUM' ? '/health/postpartum/overview' : null].map((p) => (p ? quiet(api('GET', p)) : null)));
      const meds = rows(list) && await Promise.all(rows(list).filter((m) => !m.status || m.status === 'ACTIVE').map((m) => withDoses(m)));
      const alive = overview?.birth?.outcome === 'LIVE_BIRTH', feeds = alive ? await quiet(api('GET', PATH.feed)) : null;
      if (!live.current) return;
      const got = { sym: rows(sym), water: rows(water), food: rows(meals), sleep: rows(sleep), mood: rows(moods), bleed: rows(bleed), cycle: rows(cycles), med: meds, feed: alive ? rows(feeds) : null };
      setMissing(Object.keys(got).filter((k) => !got[k] && (k !== 'feed' || alive)));
      setData({ ...got, terms });
    } catch (error) {
      if (!live.current) return;
      if (error.status === 401) return onSignedOut();
      setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  const withDoses = async (m) => { const [schedules, doses] = await Promise.all([quiet(api('GET', `/health/medications/${m.id}/schedules`)), quiet(api('GET', `/health/medications/${m.id}/doses`))]); return { ...m, schedules: rows(schedules) ?? [], doses: rows(doses) ?? [], unsure: !schedules || !doses }; };

  useEffect(() => {
    live.current = true;
    load();
    // the phone's back button closes this screen, or the sheet on it, instead of leaving FEMME
    window.history.pushState({ log: true }, '');
    const gone = () => leave.current();
    window.addEventListener('popstate', gone);
    return () => { live.current = false; clearTimeout(timer.current); clearTimeout(nightTimer.current); window.removeEventListener('popstate', gone); };
  }, []);
  const leave = useRef(null);
  const onto = useRef(null); // where she goes when this closes
  leave.current = () => { if (sheet || kick) { if (!sheet) say('Finish counting first, or stop without saving.'); window.history.pushState({ log: true }, ''); if (sheet) shut(); } else finish(true); };
  const leadTo = (tab) => { onto.current = { tab }; finish(); };
  const toBody = () => { onto.current = { day, body: true }; finish(); };
  const finish = async (popped) => {
    if (kick?.n && !popped) return say('Finish counting first, or stop without saving.');
    flushNight();
    if (!popped) window.history.back(); else { await chain.current; onClose(saved.current, onto.current); }
  };
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { if (sheet) shut(); return; }
      if (e.key !== 'Tab' || !sheet || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], first = all[0], end = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet]);
  useEffect(() => { if (data && start) setTimeout(() => go(start, true), 60); }, [!data]);

  // ---- saving: one at a time, in the order she tapped
  const change = (list, fn) => setData((d) => (d ? { ...d, [list]: fn(d[list] ?? []) } : d));
  const run = (key, work) => {
    setBusy((b) => ({ ...b, [key]: (b[key] ?? 0) + 1 }));
    const done = chain.current.then(work).then((r) => { saved.current += 1; return r; }).catch((error) => {
      if (!live.current) return undefined;
      if (error.status === 401) onSignedOut(); else say(error.status === 409 ? 'This changed somewhere else, so FEMME loaded it again. Please check it.' : error.status && error.status !== 502 ? error.message : 'That didn’t save. FEMME can’t be reached right now.');
      if (error.status === 409 || error.status === 404) load();
      return undefined;
    }).finally(() => { if (live.current) setBusy((b) => ({ ...b, [key]: b[key] - 1 })); });
    chain.current = done;
    return done;
  };
  const tell = (said, undo) => { setLast({ said, undo }); setToast(''); if (navigator.vibrate && !calm()) { try { navigator.vibrate(10); } catch { /* not allowed here */ } } };
  const add = (list, path, body, said, key = list) => run(key, async () => {
    const rec = await api('POST', path, body, crypto.randomUUID());
    visit.current.add(rec.id);
    change(list, (l) => [rec, ...l]);
    tell(said, () => remove(list, rec, 'Undone', key));
    check(rec, list);
    return rec;
  });
  const edit = (list, rec, part, said, old, key = list) => run(key, async () => {
    const now = (latest.current[list] ?? []).find((r) => r.id === rec.id) ?? rec;
    const next = await api('PATCH', `${PATH[list]}/${rec.id}`, { ...part, expectedRevision: now.revision });
    change(list, (l) => l.map((r) => (r.id === rec.id ? { ...r, ...next } : r)));
    tell(said, old ? () => edit(list, next, old, 'Changed back', null, key) : null);
    check(next, list);
    return next;
  });
  const remove = (list, rec, said = 'Removed', key = list) => run(key, async () => {
    await api('DELETE', `${PATH[list]}/${rec.id}`);
    change(list, (l) => l.filter((r) => r.id !== rec.id));
    setAlert((a) => (a?.id === rec.id ? null : a));
    tell(said, null);
    return true;
  });
  /** FEMME's approved safety rules looked at what she saved. Their own words are shown, never words of this screen. */
  const check = async (rec, list) => {
    const found = rec.safety?.matches ?? [];
    if (!found.length) { setAlert((a) => (a?.id === rec.id ? null : a)); return; }
    const order = ['EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN'], worst = [...found].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))[0];
    const next = { id: rec.id, list, level: worst.level };
    setSheet('');
    setAlert(next);
    const words = await quiet(api('GET', `/content/${worst.guidanceContentKey}?language=en`)).catch(() => null);
    if (live.current) setAlert((a) => (a?.id === rec.id ? { ...next, title: words?.title, body: words?.body } : a));
  };

  // ---- small things
  const say = (words) => { clearTimeout(timer.current); setToast(words); timer.current = setTimeout(() => live.current && setToast(''), 4500); };
  const soon = (what) => { shut(); say(`${what} is not built yet. It is coming soon.`); };
  const go = (k, quick) => { const el = put.current[k]; el?.scrollIntoView({ block: 'start', behavior: quick || calm() ? 'auto' : 'smooth' }); };
  const open = (k) => { if (!sheet) from.current = document.activeElement; setFind(''); setSheet(k); if (k === 'help') helpResources().then((r) => live.current && setHelp(r)); };
  const shut = () => { setSheet(''); setTimeout(() => from.current?.focus?.({ preventScroll: true }), 0); };
  const when = (word) => stamp(word, day, exact && isToday, new Date());
  const pick = (d, now) => { flushNight(); setDay(d); setExact(now); setDrag(null); setHeard(null); setLast(null); setAlert(null); setAsked({}); shut(); };

  const v = useMemo(() => {
    if (!data) return null;
    const on = (list) => (data[list] ?? []).filter((r) => dayOf(r) === day);
    const sym = on('sym'), mood = on('mood').filter((c) => c.kind === 'MOOD' && c.rating).sort((a, b) => String(b.occurredAt ?? b.createdAt).localeCompare(String(a.occurredAt ?? a.createdAt)))[0];
    const water = on('water'), glasses = water.filter((w) => w.termCode === 'WATER' && Number(w.amount) === 250 && w.unitCode === 'mL');
    return { sym, mood, water, glasses, food: on('food'), feed: on('feed'), bleed: on('bleed')[0], night: nightOf(data.sleep ?? [], day), usual: usualSleep(data.sleep ?? []), flush: sym.filter((s) => s.termCode === 'HOT_FLUSHES'), doses: (data.med ?? []).flatMap((m) => doseLines(m, day, new Date())), first: firstSymptoms((data.sym ?? []).filter((s) => !flushes || s.termCode !== 'HOT_FLUSHES'), stage, data.terms, back(today, 90)) };
  }, [data, day, stage]);

  // ---- each kind of entry
  const symptom = async (term, more = {}) => {
    const code = term.code, key = `sym-${code ?? term.display}`, mine = v.sym.find((s) => (code ? s.termCode === code : s.name.toLowerCase() === term.display.toLowerCase()));
    if (busy[key]) return;
    // something she logged earlier is never deleted by a stray tap
    if (mine) return visit.current.has(mine.id) ? remove('sym', mine, `${mine.name} removed`, key) : say(`${mine.name} is already logged ${dayWord}. You can remove it under “See all”.`);
    return add('sym', `${PATH.sym}/quick`, { name: term.display, ...(code ? { termCode: code } : {}), ...when('started'), ...more }, `${term.display} saved`, key);
  };
  const strength = (rec, i) => { const old = rec.severity ?? null, next = old === STRONG[i][0] ? null : STRONG[i][0]; edit('sym', rec, { severity: next }, next ? `${rec.name}, ${STRONG[i][1].toLowerCase()}` : `${rec.name} saved`, { severity: old }, `sym-${rec.termCode ?? rec.name}`); };
  const mood = (i) => {
    if (busy.mood || v.mood?.rating === i + 1) return;
    const said = `Feeling ${MOODS[i].label.toLowerCase()} saved`;
    if (v.mood) edit('mood', v.mood, { rating: i + 1 }, said, { rating: v.mood.rating }); else add('mood', `${PATH.mood}/quick`, { kind: 'MOOD', rating: i + 1, ...when('occurred') }, said);
  };
  const flow = (i) => {
    const [code, label] = FLOWS[i], said = i && cycling ? `${label} period saved` : `${label}${i ? ' bleeding' : ''} saved`;
    if (busy.bleed) return;
    if (v.bleed?.intensity === code) { if (visit.current.has(v.bleed.id)) remove('bleed', v.bleed, 'Bleeding removed'); return; }
    if (v.bleed) edit('bleed', v.bleed, { intensity: code }, said, { intensity: v.bleed.intensity }); else add('bleed', PATH.bleed, { day, intensity: code }, said);
  };
  const question = cycling && data?.cycle && v && !asked[day] ? periodQuestion(data.cycle, day, v.bleed?.intensity) : null;
  const answer = async (yes) => {
    if (busy.cycle) return;
    if (yes) {
      // when nothing was bled today, the last day she logged is the end; with none logged, the day before
      const bled = (data.bleed ?? []).map((b) => b.day).filter((d) => question.cycle && d >= question.cycle.periodStart && d < day).sort().at(-1), end = question.ask === 'over' ? bled ?? back(day, 1) : day;
      const done = question.ask === 'start' ? await add('cycle', PATH.cycle, { periodStart: day, bleedingIntensity: v.bleed.intensity }, `Period started ${dayWord}`) : await edit('cycle', question.cycle, { periodEnd: end }, `Period ended ${end === today ? 'today' : `on ${new Date(`${end}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`}`, { periodEnd: question.cycle.periodEnd });
      if (!done) return;
    }
    setAsked((a) => ({ ...a, [day]: true }));
  };
  const drink = () => add('water', `${PATH.water}/quick`, { amount: 250, unit: 'mL', drink: 'Water', termCode: 'WATER', ...when('occurred') }, 'Glass of water saved');
  const eat = (description) => add('food', `${PATH.food}/quick`, { mealType: meal, description, ...when('occurred') }, `${upper(description)} saved`);
  const feedNow = ([label, body]) => add('feed', PATH.feed, { ...body, day, ...(exact && isToday ? { startTime: `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}` } : {}) }, `Feed saved: ${label.toLowerCase()}`);
  const saveNight = (a, b) => {
    const startedAt = nightTime(day, a), endedAt = nightTime(day, b);
    if (endedAt > new Date()) { setDrag(null); return say(`You have not reached ${clock(endedAt)} yet. Log your sleep after you wake up.`); }
    const body = { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), durationMinutes: (b - a) * 15 }, night0 = nightOf(latest.current.sleep ?? [], day), said = `${hm((b - a) * 15)} of sleep saved`;
    const done = night0 ? edit('sleep', night0, body, said, { startedAt: night0.startedAt, endedAt: night0.endedAt, durationMinutes: night0.durationMinutes ?? null }) : add('sleep', `${PATH.sleep}/quick`, body, said);
    done.then(() => live.current && setDrag(null));
    return done;
  };
  const slide = (a, b) => { setDrag([a, b]); nightSaving.current = [a, b]; clearTimeout(nightTimer.current); nightTimer.current = setTimeout(flushNight, 900); };
  const flushNight = () => { clearTimeout(nightTimer.current); const n = nightSaving.current; nightSaving.current = null; if (n) saveNight(...n); };
  const dose = (line, status) => {
    const { med } = line, key = `med-${med.id}-${line.at ? +line.at : 'any'}`, setDoses = (fn) => change('med', (l) => l.map((m) => (m.id === med.id ? { ...m, doses: fn(m.doses) } : m))), path = `/health/medications/${med.id}/doses`, word = status === 'TAKEN' ? 'taken' : 'skipped';
    if (busy[key]) return;
    const drop = (rec, said) => run(key, async () => { await api('DELETE', `${path}/${rec.id}`); setDoses((d) => d.filter((x) => x.id !== rec.id)); tell(said, null); });
    if (line.dose?.status === status) { if (visit.current.has(line.dose.id)) drop(line.dose, `${med.name} removed`); return; }
    const now = new Date(), takenAt = exact && isToday ? now : line.at && !line.later ? line.at : isToday ? now : localTime(day, '12:00');
    const about = status === 'TAKEN' && !isToday && !line.at ? ', kept as 12 noon' : '';
    run(key, async () => {
      let rec;
      if (line.dose) {
        rec = await api('PATCH', `${path}/${line.dose.id}`, { status, takenAt: status === 'TAKEN' ? takenAt.toISOString() : null, expectedRevision: line.dose.revision });
        setDoses((d) => d.map((x) => (x.id === rec.id ? rec : x)));
      } else {
        // a dose taken before its time is kept as taken now: FEMME does not record a time that has not come
        const slot = line.at && !line.later ? { scheduleId: line.scheduleId, scheduledFor: line.at.toISOString() } : {};
        rec = await api('POST', path, { status, ...slot, ...(status === 'TAKEN' ? { takenAt: takenAt.toISOString() } : {}) }, crypto.randomUUID());
        visit.current.add(rec.id);
        setDoses((d) => [rec, ...d]);
      }
      const was = line.dose;
      tell(`${med.name} ${word}${about}`, was ? () => run(key, async () => { const r = await api('PATCH', `${path}/${rec.id}`, { status: was.status, takenAt: was.takenAt, expectedRevision: rec.revision }); setDoses((d) => d.map((x) => (x.id === r.id ? r : x))); tell('Changed back', null); }) : () => drop(rec, 'Undone'));
    });
  };
  const newMedicine = async ({ name, strength: amount, how, times, days }) => {
    const med = await api('POST', '/health/medications', { name, ...(amount ? { strength: amount } : {}) }, crypto.randomUUID());
    let unsaved = false;
    if (how !== 'ANY') {
      try { await api('POST', `/health/medications/${med.id}/schedules`, { frequencyType: how, timesOfDay: times, ...(how === 'SELECTED_DAYS' ? { daysOfWeek: days } : {}), startsAt: localTime(today, '00:00').toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }, crypto.randomUUID()); } catch (error) { if (error.status === 401) throw error; unsaved = true; }
    }
    const full = await withDoses(med);
    saved.current += 1;
    change('med', (l) => [...l, full]);
    shut();
    tell(`${name} added`, () => run('med', async () => { await api('DELETE', `/health/medications/${med.id}`); change('med', (l) => l.filter((m) => m.id !== med.id)); tell('Undone', null); }));
    if (unsaved) say(`${name} is in your list, but its times did not save. You can still mark it as taken.`);
  };

  const send = (e) => { e.preventDefault(); if (text.trim()) setHeard(readWords(text, { terms: data.terms, meds: data.med ?? [], today })); };
  const keep = async () => {
    const h = heard, d = h.when?.day ?? day, at = (word) => (h.when ? { [`${word}On`]: { value: d, precision: 'DAY' } } : when(word)), said = [];
    setHeard(null);
    for (const t of h.found) if (await add('sym', `${PATH.sym}/quick`, { name: t.display, termCode: t.code, ...(h.strength ? { severity: h.strength } : {}), ...at('started') }, `${t.display} saved`, `sym-${t.code}`)) said.push(t.display);
    for (let i = 0; i < h.water; i += 1) if (!(await add('water', `${PATH.water}/quick`, { amount: 250, unit: 'mL', drink: 'Water', termCode: 'WATER', ...at('occurred') }, 'Glass of water saved'))) break;
    for (const m of h.took) { const line = doseLines(m, d, new Date()).find((l) => !l.dose && !l.off); if (line && d === day) dose(line, 'TAKEN'); else say(`Please mark ${m.name} under Medicine.`); }
    setText('');
    if (h.when && h.when.day !== day) { setDay(h.when.day); setExact(false); }
    if (said.length) go('sym');
  };

  // ---- everything saved for this day, each with its own way out
  const kept = [];
  if (v) {
    if (v.mood) kept.push([`Feeling ${MOODS[v.mood.rating - 1].label.toLowerCase()}`, () => remove('mood', v.mood)]);
    v.sym.forEach((s) => kept.push([`${s.name}${s.severity ? `, ${STRONG.find(([c]) => c === s.severity)[1].toLowerCase()}` : ''}`, () => remove('sym', s, `${s.name} removed`, `sym-${s.termCode ?? s.name}`)]));
    if (v.bleed) kept.push([`${upper(v.bleed.intensity.toLowerCase().replace('_', ' '))}${v.bleed.intensity === 'SPOTTING' ? '' : ' bleeding'}`, () => remove('bleed', v.bleed)]);
    (data.cycle ?? []).filter((c) => c.periodStart === day).forEach((c) => kept.push(['Period started', () => remove('cycle', c)]));
    v.feed.forEach((f) => kept.push([`Feed: ${lower(FEEDS.find(([, b]) => b.kind === f.kind && (b.side ?? null) === (f.side ?? null))?.[0] ?? f.kind.toLowerCase().replace('_', ' '))}${f.startTime ? `, ${clock(localTime(day, f.startTime))}` : ''}`, () => remove('feed', f)]));
    v.water.forEach((w) => kept.push([`${w.drink ?? 'Drink'}, ${Number(w.amount)} ${w.unit === 'mL' ? 'ml' : w.unit}`, () => remove('water', w)]));
    if (v.night) kept.push([`${hm(Math.round((new Date(v.night.endedAt) - new Date(v.night.startedAt)) / 6e4))} of sleep`, () => remove('sleep', v.night)]);
    v.doses.filter((l) => l.dose).forEach((l) => kept.push([`${l.med.name} ${l.dose.status === 'TAKEN' ? 'taken' : l.dose.status.toLowerCase()}`, () => run('med', async () => { await api('DELETE', `/health/medications/${l.med.id}/doses/${l.dose.id}`); change('med', (all) => all.map((m) => (m.id === l.med.id ? { ...m, doses: m.doses.filter((x) => x.id !== l.dose.id) } : m))); tell('Removed', null); })]));
    v.food.forEach((f) => kept.push([`${MEALS.find(([c]) => c === f.mealType)?.[1] ?? 'Food'}: ${f.description}`, () => remove('food', f)]));
  }
  const keptList = kept.length ? <ul className="kept" style={{ marginTop: 10 }}>{kept.map(([t, undo], i) => <li key={i + t}><span>{t}</span><button className="txt" aria-label={`Remove ${t}`} onClick={undo}>Remove</button></li>)}</ul> : <p className="hint">Nothing yet. Each tap is saved straight away, and you can remove it here.</p>;
  const has = v ? { mood: v.mood, sym: v.sym.some((s) => !flushes || s.termCode !== 'HOT_FLUSHES'), period: v.bleed, feed: v.feed.length, flush: v.flush.length, water: v.water.length, sleep: v.night, med: v.doses.some((l) => l.dose), food: v.food.length } : {};
  const kicks = pregnant && pregnancy?.weeks >= 20;
  const order = [...(FIRST[stage] ?? ['mood', 'sym', 'period']).filter((k) => (k === 'feed' ? data?.feed : k !== 'kick' || kicks)), 'water', 'sleep', 'med', 'food'];
  const at = (k) => ({ ref: (el) => { put.current[k] = el; } });
  const lost = (k) => (missing.includes(k) ? <p className="hint" role="status">This part could not load. <button className="txt" onClick={load}>Try again</button></p> : null);
  const warning = (list) => alert?.list === list && (
    <div className="urgent" role="alert" ref={(el) => { if (el && el.dataset.seen !== alert.id) { el.dataset.seen = alert.id; setTimeout(() => el.scrollIntoView({ block: 'center' }), 60); } }}>
      <strong style={{ fontWeight: 600, fontSize: 19 }}>{alert.title ?? 'Please get advice about this'}</strong>
      <p>{alert.body ?? 'FEMME cannot judge an emergency. If something feels wrong, or you are in danger, call now.'}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
        {alert.level === 'EMERGENCY_NOW' ? <a href="tel:112" className="pgo" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}>Call 112</a> : null}
        <button className={alert.level === 'EMERGENCY_NOW' ? 'ghost' : 'pgo'} onClick={() => open('help')}>Get help now</button>
      </div>
    </div>
  );

  const part = {
    mood: () => (
      <section key="mood" {...at('mood')} aria-label="Mood"><h2>{isToday ? 'How are you feeling?' : 'How did you feel?'}</h2>{lost('mood')}
        <div className="moods">{MOODS.map((m, i) => { const on = v.mood?.rating === i + 1; return <button key={m.label} className={`mood${on ? ' on' : v.mood ? ' off' : ''}`} style={{ '--react': on && visit.current.size ? m.react : 'none' }} aria-pressed={on} onClick={() => mood(i)}><Face mood={m} />{m.label}</button>; })}</div>{warning('mood')}
      </section>
    ),
    sym: () => {
      const mine = v.sym.filter((s) => !flushes || s.termCode !== 'HOT_FLUSHES'), chips = [...v.first, ...mine.filter((s) => !v.first.some((t) => t.code === s.termCode)).map((s) => ({ code: s.termCode, display: s.name }))].filter((t, i, all) => all.findIndex((o) => (t.code ? o.code === t.code : o.display === t.display)) === i);
      return (
        <section key="sym" {...at('sym')} aria-label="Symptoms"><h2>{isToday ? 'Anything bothering you?' : 'Was anything bothering you?'}</h2>{lost('sym')}
          <div className="chips">{chips.map((t) => <Chip key={t.code ?? t.display} on={mine.some((s) => (t.code ? s.termCode === t.code : s.name === t.display))} wait={busy[`sym-${t.code ?? t.display}`]} onClick={() => symptom(t)}>{t.display}</Chip>)}<button className="chip more" onClick={() => open('all')}>All symptoms</button>{canMap ? <button className="chip more" onClick={toBody}>Show where on the body</button> : null}</div>
          {mine.length ? <ul className="how">{mine.map((s) => { const n = STRONG.findIndex(([c]) => c === s.severity); return (
            <li key={s.id}><div className="nm"><strong style={{ fontWeight: 600 }}>{s.name}</strong><span>{n < 0 ? 'How strong is it?' : STRONG[n][1]}</span></div>{STRONG.map(([c, w], i) => <button key={c} className={`pet${n >= i ? ' lit' : ''}`} aria-label={`${s.name}, ${w.toLowerCase()}`} aria-pressed={n === i} onClick={() => strength(s, i)}><i style={{ width: 14 + i * 4, height: 14 + i * 4 }} /></button>)}</li>); })}</ul> : null}
          {warning('sym') || (mine.length ? <p className="hint">FEMME cannot judge an emergency. If something feels wrong, <button className="txt" onClick={() => open('help')}>get help now</button>.</p> : null)}
        </section>
      );
    },
    period: () => {
      const n = data.cycle ? cycleDay(data.cycle, day) : null;
      return (
        <section key="period" {...at('period')} aria-label={cycling ? 'Period' : 'Bleeding'}><div className="pair"><h2>{cycling ? 'Period' : 'Any bleeding'} {dayWord === 'today' || dayWord === 'yesterday' ? dayWord : `on ${dayWord}`}{cycling ? '' : '?'}</h2>{cycling && n && n <= 60 ? <span className="val">Day {n} of your cycle</span> : null}</div>{lost('bleed')}
          <div className="flow">{FLOWS.map(([c, label], i) => <button key={c} className="drop" aria-pressed={v.bleed?.intensity === c || (c === 'HEAVY' && v.bleed?.intensity === 'VERY_HEAVY')} style={{ '--dc': (night ? REDNIGHT : RED)[i] }} onClick={() => flow(i)}><svg width={30 + i * 9} height={30 + i * 9} viewBox="0 0 24 24" aria-hidden="true"><path d={DROP} /></svg>{label}</button>)}</div>
          {question?.ask === 'over' ? <button className="chip more" style={{ marginTop: 14 }} disabled={!!busy.cycle} onClick={() => answer(true)}>My period has ended</button> : question ? <div className="ask" role="status"><b>{question.ask === 'start' ? `Did your period start ${dayWord === 'today' || dayWord === 'yesterday' ? dayWord : `on ${dayWord}`}?` : question.ask === 'longer' ? 'Is this still the same period?' : `Was this the last day of your period?`}</b><button className="chip more" disabled={!!busy.cycle} onClick={() => answer(true)}>Yes</button><button className="chip" onClick={() => answer(false)}>{question.ask === 'end' ? 'Not yet' : 'No'}</button></div> : null}
          {warning('bleed')}{warning('cycle')}
        </section>
      );
    },
    flush: () => (
      <section key="flush" {...at('flush')} aria-label="Hot flushes"><h2>Hot flushes</h2><div className="big"><button className="tapme" aria-label="Add a hot flush" onClick={() => add('sym', `${PATH.sym}/quick`, { name: 'Hot flushes', termCode: 'HOT_FLUSHES', ...when('started') }, 'Hot flush saved', 'flush')}>{v.flush.length + (busy.flush ?? 0) || '+'}</button><div><strong style={{ fontWeight: 600 }}>Tap each time you have one</strong><div style={{ color: 'var(--soft)', fontSize: 16 }}>{v.flush.length ? `${v.flush.length} ${dayWord}` : `None logged ${dayWord}`}</div></div></div></section>
    ),
    feed: () => (
      <section key="feed" {...at('feed')} aria-label="Feed"><div className="pair"><h2>Baby’s feed</h2><span className="val">{v.feed.length ? `${v.feed.length} ${dayWord}` : `None logged ${dayWord}`}</span></div><div className="chips">{FEEDS.map((f) => <button key={f[0]} className="chip" onClick={() => feedNow(f)}>{f[0]}</button>)}</div></section>
    ),
    kick: () => (
      <section key="kick" {...at('kick')} aria-label="Movements"><h2>Your baby’s movements</h2><div className="big"><button className="tapme" aria-label={kick ? 'Add a movement' : 'Start counting movements'} onClick={() => setKick((k) => (k ? { ...k, n: k.n + 1 } : { from: new Date(), n: 1 }))}>{kick ? kick.n : <Icon d={HEART} size={38} />}</button><div><strong style={{ fontWeight: 600 }}>{kick ? 'Tap for each movement' : 'Tap at the first movement'}</strong><div style={{ color: 'var(--soft)', fontSize: 16 }}>{kick ? `Counting since ${clock(kick.from)}` : 'If your baby is moving less than usual, call your care team now. Do not wait to count.'}</div></div></div>
        {kick ? <div className="ask"><button className="chip more" disabled={!!busy.kick} onClick={async () => { const k = kick, path = `/health/pregnancy/${pregnancy.pregnancyId}/movement-sessions`; const rec = await run('kick', () => api('POST', path, { startedAt: k.from.toISOString(), endedAt: new Date().toISOString(), movements: k.n }, crypto.randomUUID())); if (rec) { setKick(null); tell(`${many(k.n, 'movement')} saved`, () => run('kick', async () => { await api('DELETE', `${path}/${rec.id}`); tell('Undone', null); })); } }}>Finish and save</button><button className="chip" onClick={() => setKick(null)}>Stop without saving</button><p className="hint" style={{ marginTop: 0 }}>A count is never a reason to wait. If your baby is moving less than usual, call your care team now.</p></div> : null}
      </section>
    ),
    water: () => {
      const total = v.water.reduce((n, w) => n + (w.unitCode === 'mL' || w.unit === 'mL' ? Number(w.amount) : 0), 0), shown = v.glasses.length + (busy.water ?? 0);
      return (
        <section key="water" {...at('water')} aria-label="Water"><div className="pair"><h2>Water</h2><span className="val" aria-live="polite">{total ? `${total} ml ${dayWord}` : 'One glass is 250 ml'}</span></div>{lost('water')}
          <div className="glasses">{v.glasses.map((g, i) => <Glass key={g.id} full label={`Glass ${i + 1} of ${v.glasses.length}. Tap to take one away`} onClick={() => !busy.water && remove('water', visitFirst(v.glasses, visit.current), 'One glass removed')} />)}<Glass label="Add a glass of water" onClick={drink} />{shown ? null : <span style={{ color: 'var(--soft)', fontSize: 16, alignSelf: 'center', paddingLeft: 8 }}>Tap the glass each time you drink one</span>}</div>
        </section>
      );
    },
    sleep: () => {
      const n = v.night, real = n && [quarter(n.startedAt), quarter(n.endedAt)], odd = real && !(real[0] < real[1] && real[1] <= 64), [a, b] = drag ?? (real && !odd ? real : v.usual ?? [12, 44]);
      return (
        <section key="sleep" {...at('sleep')} aria-label="Sleep"><div className="pair"><h2>{isToday ? 'Last night’s sleep' : 'Sleep that night'}</h2><span className="val" aria-live="polite">{n || drag ? hm(odd && !drag ? Math.round((new Date(n.endedAt) - new Date(n.startedAt)) / 6e4) : (b - a) * 15) : v.usual ? `Your usual is ${hm((b - a) * 15)}` : 'Not logged yet'}</span></div>{lost('sleep')}
          {odd ? <p className="hint">You logged {clock(n.startedAt)} to {clock(n.endedAt)}.</p> : (
            <>
              <div className="night2" aria-hidden="true">{[[12, 30], [19, 62], [27, 22], [34, 70], [41, 38], [48, 18], [54, 64], [61, 34]].map(([x, y]) => <u key={x} style={{ left: `${x}%`, top: `${y}%` }} />)}<div className="in" style={{ left: place(a), width: `calc((100% - 46px) * ${(b - a) / 64})` }} /></div>
              <div className="two">
                <input type="range" min="0" max="64" step="1" value={a} aria-label="Fell asleep" aria-valuetext={clock(nightTime(day, a))} onChange={(e) => slide(Math.min(Number(e.target.value), b - 2), b)} />
                <input type="range" min="0" max="64" step="1" value={b} aria-label="Woke up" aria-valuetext={clock(nightTime(day, b))} onChange={(e) => slide(a, Math.max(Number(e.target.value), a + 2))} />
                <span className="ic" style={{ left: place(a) }}><Icon d={MOON} size={22} width={2} /></span><span className="ic" style={{ left: place(b) }}><Icon d={SUN} size={22} width={2} /></span>
              </div>
              <div className="ends"><span>Asleep <strong>{clock(nightTime(day, a))}</strong></span><span>Awake <strong>{clock(nightTime(day, b))}</strong></span></div>
            </>
          )}
          {n ? <div className="seg" role="group" aria-label="How did you sleep?">{REST.map(([c, label]) => <button key={c} aria-pressed={n.quality === c} onClick={() => !busy.sleep && edit('sleep', n, { quality: n.quality === c ? null : c }, `Sleep saved: ${label.toLowerCase()}`, { quality: n.quality ?? null })}>{label}</button>)}</div> : drag ? null : <button className="chip more" style={{ marginTop: 12 }} disabled={!!busy.sleep} onClick={() => saveNight(a, b)}>{v.usual ? 'Same as usual' : 'Save these times'}</button>}
        </section>
      );
    },
    med: () => (
      <section key="med" {...at('med')} aria-label="Medicine"><h2 style={{ marginBottom: 10 }}>Medicine</h2>{lost('med')}
        {v.doses.map((l) => { const sub = [l.med.strength, l.off ? `not due ${dayWord}` : l.at ? `${clock(l.at)}${l.later ? ', later today' : ''}` : l.dose?.takenAt ? `taken ${isToday ? `at ${clock(l.dose.takenAt)}` : dayWord}` : l.again ? 'took it again?' : 'when you take it'].filter(Boolean).join(', '); return (
          <div className="med" key={l.med.id + (l.at ? +l.at : l.dose?.id ?? 'open')}><div className="nm"><strong style={{ fontWeight: 600 }}>{l.med.name}</strong><span>{upper(sub)}</span></div>
            {l.off ? null : <button aria-pressed={l.dose?.status === 'TAKEN'} aria-label={`${l.med.name}, taken`} onClick={() => dose(l, 'TAKEN')}>Taken</button>}
            {l.at && !l.later ? <button aria-pressed={l.dose?.status === 'SKIPPED'} aria-label={`${l.med.name}, skipped`} onClick={() => (l.dose && !l.dose.scheduledFor ? say('This one was logged without a time. Remove it first under “See all”.') : dose(l, 'SKIPPED'))}>Skipped</button> : null}
          </div>); })}
        {v.doses.length ? null : <p className="hint" style={{ marginTop: 0 }}>Add what you take once. After that it is one tap a day.</p>}
        <button className="chip more" style={{ marginTop: 14, display: 'inline-flex', alignItems: 'center', gap: 8 }} onClick={() => open('med')}><Icon d={PLUS} size={20} width={2.2} />Add a medicine</button>
        {canList && v.doses.length ? <button className="txt" style={{ marginLeft: 14 }} onClick={() => { onto.current = { day, meds: true }; finish(); }}>All my medicines</button> : null}
      </section>
    ),
    food: () => {
      const usual = usualFoods(data.food ?? [], meal), mine = v.food.filter((f) => f.mealType === meal), all = [...usual, ...mine.map((f) => f.description).filter((d) => !usual.some((u) => u.toLowerCase() === d.toLowerCase()))];
      return (
        <section key="food" {...at('food')} aria-label="Food"><h2>What did you eat?</h2>{lost('food')}
          <div className="seg">{MEALS.map(([c, label]) => <button key={c} aria-pressed={meal === c} onClick={() => setMeal(c)}>{label}</button>)}</div>
          {all.length ? <div className="chips">{all.map((d, i) => { const rec = mine.find((f) => f.description.toLowerCase() === d.toLowerCase()); return <Chip key={d + i} on={!!rec} wait={busy.food} onClick={() => (rec ? (visit.current.has(rec.id) ? remove('food', rec, `${d} removed`) : say(`${d} is already logged. You can remove it under “See all”.`)) : eat(d))}>{d}</Chip>; })}</div> : null}
          <form className="line" onSubmit={async (e) => { e.preventDefault(); const t = food.trim(); if (t && !busy.food && await eat(t)) setFood(''); }}><input aria-label={`What you ate for ${MEALS.find(([c]) => c === meal)[1].toLowerCase()}`} placeholder={all.length ? 'Something else' : 'Poha, dal and rice, an apple'} maxLength={200} value={food} onChange={(e) => setFood(e.target.value)} enterKeyHint="done" /><button className="icon" aria-label="Add this food"><Icon d={PLUS} width={2} /></button></form>
        </section>
      );
    },
  };

  const look = find.trim().toLowerCase(), matches = data ? data.terms.filter((t) => !look || [t.display, ...(t.synonyms ?? [])].some((w) => w.toLowerCase().includes(look))) : [];
  const h = heard, ok = h && (h.found.length || h.water || h.took.length), hidden = sheet ? { inert: true } : {};
  const whenLabel = isToday ? (exact ? 'Now' : 'Earlier today') : upper(dayWord);
  return (
    <div className={`fm lg${night ? ' night' : ''}`} role="dialog" aria-modal="true" aria-label="Quick log">
      <main className="scroll" {...hidden}>
        <header className="lhead">
          <div className="bar1"><button className="icon x" aria-label="Close" autoFocus onClick={() => finish()}><Icon d={X} width={2} /></button><h1 className="t">Log</h1><button className="when" aria-label={`When: ${whenLabel}. Change`} onClick={() => open('when')}>{whenLabel}<Icon d="M5 9l7 7 7-7" size={18} width={2.2} /></button></div>
          <div className="jump" role="group" aria-label="Go to">{order.map((k) => { const label = k === 'period' && !cycling ? 'Bleeding' : NAMES[k][0]; return <button key={k} className={has[k] ? 'has' : ''} aria-label={`${label}${has[k] ? ', logged' : ''}`} onClick={() => go(k)}><Icon d={NAMES[k][1]} size={25} />{label}{has[k] ? <i><Icon d="M5 13l5 5L19 7" size={10} width={4} /></i> : null}</button>; })}</div>
        </header>
        {!data ? (failed ? <div className="wait" role="alert"><h2>Log didn’t open</h2><p>{failed}</p><button className="go" onClick={load}>Try again</button></div> : <div className="wait" role="status"><span className="bud" aria-hidden="true" /><p>Opening your log</p></div>) : (
          <div className="body">
            <section className="wide" aria-label="Type what happened"><form className="tell" onSubmit={send}><input aria-label="Type what happened" placeholder="Type what happened" value={text} maxLength={300} enterKeyHint="send" onChange={(e) => { setText(e.target.value); setHeard(null); }} /><button className="mic" aria-label="Read what I typed"><Icon d={SEND} width={2} /></button></form>
              {h ? <div className="heard" role="status"><strong>{ok ? [...h.found.map((t) => t.display + (h.strength ? `, ${STRONG.find(([c]) => c === h.strength)[1].toLowerCase()}` : '')), ...(h.water ? [many(h.water, 'glass of water', 'glasses of water')] : []), ...h.took.map((m) => `${m.name} taken`)].join('; ') : 'I did not find anything to log'}</strong><span>{ok ? `${h.when ? `${h.when.label}. ` : isToday ? '' : `${upper(dayWord)}. `}Is this right? Nothing is saved until you say so.` : 'Try naming a symptom, how many glasses of water you had, or a medicine you took. You can also tap below.'}</span><div className="btns">{ok ? <button className="pgo" onClick={keep}>Yes, save it</button> : null}<button className="ghost" onClick={() => setHeard(null)}>{ok ? 'No, change it' : 'Close'}</button></div></div> : null}
            </section>
            {order.map((k) => part[k]())}
            <section className="wide" aria-label="More to log"><h2>More to log</h2><div className="others">{[...(canMap ? [['Pain on a body map', I.pulse]] : []), ...(canMind ? [['Energy, stress and journal', I.face]] : []), ...(canMove ? [['Blood pressure', I.kick], ['Weight', I.chart], ['Activity', I.steps]] : []), ...(pregnant || !top ? [] : [['Fertility signs', I.today]]), ['Medical report', I.paper]].map(([label, d]) => <button key={label} className="oth" onClick={() => { if (label === 'Pain on a body map') return toBody(); if (label === 'Energy, stress and journal') { onto.current = { day, mind: true }; return finish(); } if (label === 'Blood pressure' || label === 'Weight') { onto.current = { day, measure: label === 'Weight' ? 'kg' : 'bp' }; return finish(); } if (label === 'Activity') { onto.current = { day, every: true }; return finish(); } if (label !== 'Fertility signs') return soon(label); onto.current = { day }; finish(); }}><Icon d={d} size={26} width={1.7} />{label}</button>)}</div>{isDemonstration() ? <p className="hint" style={{ fontSize: 14 }}>Demonstration. Not clinically reviewed.</p> : null}</section>
          </div>
        )}
      </main>
      {data ? <aside className="aside" aria-label="Saved" {...hidden}><h2>Saved for {dayWord}</h2>{last ? <p className="hint" role="status">{last.said}{last.undo ? <> <button className="txt" onClick={() => { const u = last.undo; setLast(null); u(); }}>Undo</button></> : null}</p> : null}{keptList}<button className="go" style={{ marginTop: 22, width: '100%' }} onClick={() => finish()}>Done</button></aside> : null}
      {data ? <div className="tray" {...hidden}><div className="st"><b role="status">{last?.said ?? (kept.length ? `${kept.length} saved ${dayWord}` : 'Tap what is true for you')}</b><button className="txt" onClick={() => { if (last?.undo) { const u = last.undo; setLast(null); u(); } else open('kept'); }}>{last?.undo ? 'Undo' : kept.length ? `See all ${kept.length}` : 'What gets saved?'}</button></div>{last?.undo && kept.length ? <button className="txt" onClick={() => open('kept')}>See all</button> : null}<button className="go" onClick={() => finish()}>Done</button></div> : null}
      <Nav rail at={2} hidden={hidden} onTab={(i, label) => (i === 2 ? go(order[0]) : i === 0 ? finish() : i === 1 || i === 3 ? leadTo(i === 1 ? 'calendar' : 'insights') : soon(label))} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={TITLES[sheet]} ref={box}>
            <div className="pair"><h2 style={{ fontSize: 24 }}>{sheet === 'kept' ? `Saved for ${dayWord}` : TITLES[sheet]}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {sheet === 'when' ? <><div className="chips">{[['Now', today, true], ['Earlier today', today, false], ['Yesterday', back(today, 1), false]].map(([label, d, now]) => <Chip key={label} on={day === d && (!isToday || exact === now)} onClick={() => pick(d, now)}>{label}</Chip>)}</div><label className="fld">Another day<input type="date" max={today} min={back(today, 365)} value={day} onChange={(e) => { const d = e.target.value; if (d && d <= today && d >= back(today, 365)) pick(d, d === today); }} /></label><p className="hint">Everything you tap next is saved for this time.</p></> : null}
            {sheet === 'all' ? <><div className="line"><input aria-label="Find a symptom" placeholder="Find a symptom" maxLength={100} value={find} onChange={(e) => setFind(e.target.value)} /></div><div className="chips">{matches.map((t) => <Chip key={t.code} on={v.sym.some((s) => s.termCode === t.code)} wait={busy[`sym-${t.code}`]} onClick={() => symptom(t)}>{t.display}</Chip>)}</div>{look && !matches.length ? <><p className="hint">Not in the list. You can add it in your own words.</p><button className="chip more" style={{ marginTop: 10 }} onClick={() => { symptom({ display: upper(find.trim()) }); shut(); }}>Add “{find.trim()}”</button></> : null}</> : null}
            {sheet === 'kept' ? keptList : null}
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'med' ? <AddMedicine names={(data.med ?? []).map((m) => m.name.toLowerCase())} onSave={newMedicine} onSignedOut={onSignedOut} /> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}

const visitFirst = (list, mine) => list.find((g) => mine.has(g.id)) ?? list[0];
const Chip = ({ on, wait, onClick, children }) => <button className={`chip${wait ? ' busy' : ''}`} aria-pressed={!!on} onClick={onClick}>{children}</button>;
const Glass = ({ full, label, onClick }) => <button className="glass" aria-label={label} onClick={onClick}><svg width="50" height="64" viewBox="0 0 36 46" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{full ? <path className="w" d="M6.500 14H29.500L27 42H9Z" fill="currentColor" stroke="none" /> : <path d="M18 17v12M12 23h12" />}<path d="M4 4H32L28.500 43H7.500Z" /></svg></button>;

const HOW = [['DAILY', 'Every day'], ['SELECTED_DAYS', 'Some days'], ['ANY', 'Only when needed']], TIMES = [['Morning', '08:00'], ['Afternoon', '14:00'], ['Night', '21:00']];
/** Her own list of medicines. FEMME keeps it and never advises on it. */
function AddMedicine({ names, onSave, onSignedOut }) {
  const [name, setName] = useState(''), [strength, setStrength] = useState(''), [how, setHow] = useState('DAILY'), [times, setTimes] = useState([true, false, false]), [clocks, setClocks] = useState(TIMES.map((t) => t[1])), [days, setDays] = useState([]), [error, setError] = useState(''), [saving, setSaving] = useState(false), [sure, setSure] = useState(false);
  const flip = (list, i) => list.map((x, k) => (k === i ? !x : x));
  const save = async (e) => {
    e.preventDefault();
    const chosen = [...new Set(clocks.filter((c, i) => times[i] && c))].sort();
    if (!name.trim()) return setError('Write the name of the medicine.');
    if (how !== 'ANY' && !chosen.length) return setError('Choose at least one time.');
    if (how === 'SELECTED_DAYS' && !days.length) return setError('Choose at least one day.');
    if (names.includes(name.trim().toLowerCase()) && !sure) { setSure(true); return setError(`${name.trim()} is already in your list. Save again to add it a second time.`); }
    setSaving(true); setError('');
    try { await onSave({ name: name.trim(), strength: strength.trim(), how, times: chosen, days: [...days].sort() }); } catch (problem) {
      if (problem.status === 401) return onSignedOut();
      setSaving(false); setError(problem.status && problem.status !== 502 ? problem.message : 'That didn’t save. FEMME can’t be reached right now.');
    }
  };
  return (
    <form onSubmit={save}>
      <label className="fld">Name<input value={name} maxLength={180} autoComplete="off" placeholder="As written on the pack" onChange={(e) => { setName(e.target.value); setSure(false); setError(''); }} /></label>
      <label className="fld">Strength, if you know it<input value={strength} maxLength={100} autoComplete="off" placeholder="500 mg" onChange={(e) => setStrength(e.target.value)} /></label>
      <p className="legend" id="how-often">How often do you take it?</p>
      <div className="chips" role="group" aria-labelledby="how-often" style={{ marginTop: 10 }}>{HOW.map(([c, label]) => <button type="button" key={c} className="chip" aria-pressed={how === c} onClick={() => setHow(c)}>{label}</button>)}</div>
      {how === 'SELECTED_DAYS' ? <div className="days" role="group" aria-label="Which days">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <button type="button" key={d} aria-pressed={days.includes(i + 1)} onClick={() => setDays((l) => (l.includes(i + 1) ? l.filter((x) => x !== i + 1) : [...l, i + 1]))}>{d}</button>)}</div> : null}
      {how !== 'ANY' ? <><p className="legend" id="what-time">At what time?</p><div className="chips" role="group" aria-labelledby="what-time" style={{ marginTop: 10 }}>{TIMES.map(([label], i) => <button type="button" key={label} className="chip" aria-pressed={times[i]} onClick={() => setTimes((t) => flip(t, i))}>{label}</button>)}</div><div className="times">{TIMES.map(([label], i) => (times[i] ? <label key={label}>{label}<input type="time" value={clocks[i]} onChange={(e) => setClocks((c) => c.map((x, k) => (k === i ? e.target.value : x)))} /></label> : null))}</div></> : null}
      {error ? <p className="err" role="alert">{error}</p> : null}
      <button className="go" style={{ width: '100%', marginTop: 20 }} disabled={saving}>{saving ? 'Saving…' : 'Add to my medicines'}</button>
      <p className="hint">FEMME only keeps your list. It never tells you to start, stop or change a medicine. This does not set a reminder.</p>
    </form>
  );
}
