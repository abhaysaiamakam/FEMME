'use client';
import { Fragment, Component } from 'react';

import '../app/today.css';
import { api } from '../lib/api';
import { onDevice } from '../lib/device.js';
import { onTheme, theme } from '../lib/theme.js';
import { setUnits } from '../lib/units.js';
import { ACTIONS, buildDay, iso, shift } from '../lib/day.js';
import { waitingOf } from '../lib/followups.js';
import { ICON } from '../lib/icons.js';
import { BUTTONS, counter, orderOf } from '../lib/personal.js';
import { sendPhoneDays } from '../lib/phone.js';
import { Flower } from '../lib/lotus.js';
import { MOODS } from '../lib/moods.js';
import Calendar from './Calendar.jsx';
import Conceive from './Conceive.jsx';
import FollowUps from './FollowUps.jsx';
import Everyday from './Everyday.jsx';
import Measures from './Measures.jsx';
import Conditions from './Conditions.jsx';
import Documents from './Documents.jsx';
import History from './History.jsx';
import Labs from './Labs.jsx';
import Insights from './Insights.jsx';
import Meds from './Meds.jsx';
import Mood from './Mood.jsx';
import Notices from './Notices.jsx';
import Endo from './Endo.jsx';
import Migraine from './Migraine.jsx';
import Thyroid from './Thyroid.jsx';
import Timeline from './Timeline.jsx';
import Pmdd from './Pmdd.jsx';
import Adeno from './Adeno.jsx';
import Meno from './Meno.jsx';
import { attacksOf, clockOf } from '../lib/migraine.js';
import Patterns from './Patterns.jsx';
import Pcos from './Pcos.jsx';
import After from './After.jsx';
import Bag from './Bag.jsx';
import Book from './Book.jsx';
import Doctor from './Doctor.jsx';
import Feeds from './Feeds.jsx';
import Kicks from './Kicks.jsx';
import Pains from './Pains.jsx';
import Personal from './Personal.jsx';
import Pregnancy from './Pregnancy.jsx';
import Privacy from './Privacy.jsx';
import Profile from './Profile.jsx';
import MyData from './MyData.jsx';
import Reminders from './Reminders.jsx';
import Settings from './Settings.jsx';
import Year from './Year.jsx';
import { yearToTell } from '../lib/year.js';

const LOTUS = 'M12 20c-5 0-8.500-3-9.500-7 2.500 0 4.500.7 6 2.200M12 20c5 0 8.500-3 9.500-7-2.500 0-4.500.7-6 2.200M12 20c-3-2.500-4.500-5.500-4.500-8.500S9.500 6 12 4c2.500 2 4.500 4.500 4.500 7.500S15 17.500 12 20z';
import Learn from './Learn.jsx';
import Security from './Security.jsx';
import Visits from './Visits.jsx';
import Weeks from './Weeks.jsx';
import { counting } from '../lib/kicks.js';
import { timing } from '../lib/pains.js';
import Rhythms from './Rhythms.jsx';
import Talk from './Talk.jsx';
import Signs from './Signs.jsx';
import Symptoms from './Symptoms.jsx';
import QuickLog, { LOG_AT } from './QuickLog.jsx';
import { ThemeButton, Face, HelpNow, Icon, LIFEBUOY, Nav, helpResources, quiet } from './parts.jsx';

const STALE_AFTER = 10 * 60_000, STALE_PREGNANT = 30_000; // while pregnant, checked almost every time she comes back, so an ended pregnancy never lingers here
const SLOW = 45; // milliseconds a picture; above it the lotus is drawn smaller
const TITLES = { estimate: 'Estimate your next period?', why: 'Why Today looks like this', help: 'Get help now', you: 'You', note: 'What’s behind it?', view: 'What this view shows', diet: 'How do you eat?' };
const localDay = (value) => { const d = new Date(value); return iso(d.getTime() - d.getTimezoneOffset() * 6e4); };

/** Today: one screen from her own records, in the order that fits her stage and her choices. */
export default class Today extends Component {
  state = { day: null, failed: '', sel: null, mood: -1, picked: false, moodId: null, saving: false, sheet: '', log: null, logDay: null, cal: null, docs: null, labs: false, time: false, follow: false, notes: false, signs: null, trying: false, body: null, mind: null, every: null, measure: null, meds: false, conds: false, hist: false, space: '', ins: false, ai: false, me: false, pers: false, trust: [], docr: null, find: false, days: false, due: 0, calStamp: 0, attack: null, why: false, shut: false, toast: '', note: '', noteErr: '', sure: false, help: [], name: '', email: '', unread: 0, flat: false, hour: new Date().getHours() };

  componentDidMount() {
    this.live = true;
    this.offTheme = onTheme(() => this.live && this.forceUpdate()); this.offDevice = onDevice(() => window.dispatchEvent(new Event('resize')));
    quiet(api('GET', '/health/profile/me/preferences')).then(setUnits, () => {}); // the units she likes to write in
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.onKey = (e) => {
      if (!this.state.sheet) return;
      if (e.key === 'Escape') this.close();
      if (e.key !== 'Tab' || !this.box) return;
      const all = [...this.box.querySelectorAll('button:not(:disabled), a[href], textarea')], first = all[0], last = all.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    this.onShow = () => { if (document.hidden) this.count.flush(); if (!document.hidden && this.state.log === null && (Date.now() - this.loadedAt > (this.shown?.baby ? STALE_PREGNANT : STALE_AFTER) || (this.today && localDay(this.loadedAt) !== localDay(Date.now())))) this.load(true); };
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onShow);
    this.load();
    const loop = (now) => { this.raf = requestAnimationFrame(loop); this.paint(now); };
    this.raf = requestAnimationFrame(loop);
  }

  /** What she opens is counted by name only, and only if she said yes: the server refuses it otherwise. */
  count = counter((events) => api('POST', '/personalisation/engagement', { events }));
  componentDidUpdate(_, was) {
    const s = this.state;
    for (const [key, ...names] of [['cycle', 'cal'], ['conditions', 'conds', 'space'], ['pregnancy', 'weeks'], ['labs', 'labs'], ['documents', 'docs'], ['timeline', 'time'], ['insights', 'ins'], ['ai', 'ai'], ['wellness', 'every', 'mind', 'measure']]) if (names.some((n) => s[n] && !was[n])) this.count.add('FEATURE_OPENED', key);
    if (s.day && !was.day) this.count.add('FEATURE_OPENED', 'today');
  }

  componentWillUnmount() {
    this.offTheme?.(); this.offDevice?.();
    this.live = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onShow);
  }

  set(next) { if (this.live) this.setState(next); }

  // ---- her records
  async load(again) {
    const turn = this.turn = (this.turn ?? 0) + 1;
    if (!again) this.set({ failed: '' });
    try {
      const today = await api('GET', '/health/today');
      const afterBirth = today.stage === 'POSTPARTUM';
      const [calendar, phase, overview, sleep, experience, checkIns, profile, unread, asked, plans] = await Promise.all([
        quiet(api('GET', `/health/calendar?from=${shift(today.date, -90)}&to=${shift(today.date, 60)}`)),
        today.cards.some((c) => c.key === 'cycle') ? quiet(api('GET', '/health/cycle-predictions/phase-estimate')) : null,
        afterBirth ? quiet(api('GET', '/health/postpartum/overview')) : null,
        afterBirth ? quiet(api('GET', '/health/sleep?limit=60')) : null,
        quiet(api('GET', '/personalisation/experience')),
        quiet(api('GET', '/health/check-ins?limit=50')),
        quiet(api('GET', '/health/profile/me')),
        quiet(api('GET', '/notifications/unread-count')),
        quiet(api('GET', '/check-in-occurrences?limit=20')),
        quiet(api('GET', '/check-in-schedules')),
      ]);
      // a migraine that has started and not stopped is one tap away; it is only asked for when a headache was logged in the last days
      const ached = calendar?.days?.some((x) => x.date >= shift(today.date, -3) && x.date <= today.date && x.recorded?.some((r) => /headache|migraine/i.test(r.termDisplay ?? '')));
      const newest = ached ? await quiet(api('GET', '/health/modules/migraine/episodes?limit=1')) : null;
      if (!this.live || turn !== this.turn) return;
      this.today = today; this.loadedAt = Date.now(); sendPhoneDays(today.date).catch(() => {}); // the phone app adds yesterday's numbers, if she allowed it
      const attack = attacksOf(newest?.data ?? [], Date.now()).find((a) => a.going)?.start ?? null;
      const day = buildDay({ today, calendar, phase, overview, sleep: sleep?.data, experience });
      day.missing ||= !calendar || !experience;
      const mine = (checkIns?.data ?? []).filter((c) => c.kind === 'MOOD' && c.rating && (c.occurredAt ? localDay(c.occurredAt) : c.occurredOn?.value) === today.date).sort((a, b) => String(b.occurredAt ?? b.createdAt).localeCompare(String(a.occurredAt ?? a.createdAt)))[0];
      const kept = this.shown?.unit === day.unit && this.shown.petals.length === day.petals.length;
      this.shown = day;
      if (!kept) { this.rot = this.aim = day.at; this.born = performance.now(); }
      if (!day.baby && ['part', 'view', 'diet'].includes(this.state.sheet)) this.close();
      this.setState((s) => ({ day, attack, failed: '', hour: new Date().getHours(), sel: kept ? s.sel : null, name: profile?.displayName ?? '', unread: unread?.count ?? 0, due: waitingOf((asked?.data ?? []).filter((o) => plans?.schedules.some((p) => p.enabled && p.id === o.scheduleId)), Date.now()).ready.length, ...(s.saving || !checkIns ? {} : { mood: mine ? mine.rating - 1 : -1, moodId: mine?.id ?? null, moodRev: mine?.revision, note: mine?.note ?? '', picked: mine ? s.picked && s.moodId === mine.id : false }), ...(s.shut && s.shut === s.day?.note?.id ? { day: { ...day, note: day.note ?? s.day.note } } : {}) }));
    } catch (error) {
      if (!this.live || turn !== this.turn) return;
      if (error.status === 401) return this.props.onSignedOut();
      if (again && this.state.day) return this.say('Today could not be refreshed. What you see may be a little old.');
      this.set({ failed: error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.' });
    }
  }

  /** Runs one change; a session that has ended goes back to sign-in, anything else is told in words. */
  async change(work, undo) {
    try { return await work(); } catch (error) {
      if (error.status === 401) { this.props.onSignedOut(); return undefined; }
      if (undo) this.set(undo);
      this.say(error.status && error.status !== 502 ? error.message : 'That didn’t save. FEMME can’t be reached right now.');
      return undefined;
    }
  }

  async pickMood(i) {
    const s = this.state;
    if (s.saving || s.mood === i) return;
    if (navigator.vibrate && !this.mq.matches) { try { navigator.vibrate(12); } catch { /* not allowed here */ } }
    const before = { mood: s.mood, moodId: s.moodId, moodRev: s.moodRev, picked: s.picked, saving: false };
    this.set({ mood: i, picked: true, saving: true });
    // changing her mind today changes the same record
    const saved = await this.change(() => (s.moodId ? api('PATCH', `/health/check-ins/${s.moodId}`, { rating: i + 1, expectedRevision: s.moodRev }) : api('POST', '/health/check-ins/quick', { kind: 'MOOD', rating: i + 1, occurredAt: new Date().toISOString() }, crypto.randomUUID())), before);
    if (!saved) return;
    this.set({ moodId: saved.id, moodRev: saved.revision, saving: false });
    if (!this.urgent(saved)) this.load(true);
  }

  async undoMood() {
    const s = this.state;
    if (s.saving || !s.moodId) return;
    this.set({ saving: true });
    const gone = await this.change(async () => { await api('DELETE', `/health/check-ins/${s.moodId}`); return true; }, { saving: false });
    if (!gone) return;
    this.set({ mood: -1, moodId: null, picked: false, note: '', saving: false });
    this.load(true);
  }

  async saveNote() {
    const s = this.state;
    if (s.saving) return;
    this.set({ saving: true, noteErr: '' });
    try {
      const saved = await api('PATCH', `/health/check-ins/${s.moodId}`, { note: s.note.trim() || null, expectedRevision: s.moodRev });
      this.set({ saving: false, moodRev: saved.revision });
      if (!this.urgent(saved)) this.say('Saved with your mood.');
    } catch (error) {
      if (error.status === 401) return this.props.onSignedOut();
      this.set({ saving: false, noteErr: error.status === 409 ? 'This changed somewhere else. Close this and try again.' : error.message || 'That didn’t save. Try again.' });
      if (error.status === 409) this.load(true);
    }
  }

  /** An approved safety rule matched what she just saved: help comes before anything else. */
  urgent(saved) {
    if (!saved.safety?.matches?.length) return false;
    this.open('help');
    return true;
  }

  async putAway() {
    const item = this.state.day.note, back = this.state.shut === item.id;
    const done = await this.change(async () => (await api('POST', `/proactive/items/${item.id}/${back ? 'open' : 'snooze'}`, {})).item);
    if (done) this.setState((s) => ({ shut: back ? false : item.id, why: false, day: { ...s.day, note: done } }));
  }

  async addSteps(day) {
    if (await this.change(() => api('POST', '/health/behaviour/steps/add', { day }))) { this.say('Added to your activity.'); this.load(true); }
  }

  async reset() {
    if (!this.state.sure) return this.set({ sure: true });
    if (await this.change(() => api('POST', '/personalisation/reset', { level: 'MINE' }))) { this.say('Back to the starting layout.'); this.load(true); }
  }

  async signOut() {
    await api('POST', '/auth/logout').catch(() => {});
    this.props.onSignedOut();
  }

  // ---- small things
  say(text) { clearTimeout(this.timer); if (this.state.sheet) this.close(); this.set({ toast: text }); this.timer = setTimeout(() => this.set({ toast: '' }), 4000); }
  /** Opens Quick log at one of its parts; Today is read again when she comes back with something saved. */
  log(part = '', day = null) { if (!this.state.sheet) this.from = document.activeElement; this.set({ log: part, logDay: day, sheet: '', toast: '' }); }
  /** Calendar lies over Today, so coming back is instant. */
  calendar(edit = false, day = null) { this.calFrom = document.activeElement; this.set({ cal: { edit, day }, sheet: '', toast: '' }); }
  /** What closed the Calendar may lead on: Today is home, unless something under it has to close as well. */
  dated = (next) => { if (this.live) this.setState((s) => ({ cal: null, calStamp: s.calStamp + (s.space || s.ins || s.ai || s.time || s.find || s.days ? 1 : 0) }), () => { this.calFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** Insights is a tab of its own; the Calendar, Log and the body map open on top of it. */
  insights = () => { this.insFrom = document.activeElement; this.set({ ins: true, sheet: '', toast: '' }); };
  insighted = (next) => { if (this.live) this.setState({ ins: false }, () => { this.insFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** FEMME AI is a tab of its own too. The chat she had open is there again when she comes back to it. */
  talk = () => { this.talkFrom = document.activeElement; this.set({ ai: true, sheet: '', toast: '' }); };
  talked = (next) => { if (this.live) this.setState({ ai: false }, () => { this.talkFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** The rest of an answer, or the record it came from, opens on top of the chat. */
  openFor = (at) => ({ calendar: () => this.calendar(), labs: this.labs, meds: this.meds, conditions: this.conditions, history: this.past, timeline: this.history, measures: () => this.measure(), everyday: () => this.every(), body: () => this.body(), signs: () => this.signs(), PCOS: () => this.space('pcos') })[at]?.();
  /** The search for patterns and her daily rhythms both lie over Insights; other screens open on top of them. */
  find = () => { this.findFrom = document.activeElement; this.set({ find: true, sheet: '', toast: '' }); };
  finded = (next) => { if (this.live) this.setState((s) => ({ find: false, calStamp: s.calStamp + 1 }), () => { this.findFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  rhythms = () => { this.daysFrom = document.activeElement; this.set({ days: true, sheet: '', toast: '' }); };
  rhythmed = (next) => { if (this.live) this.setState({ days: false }, () => { this.daysFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** Follow-ups lies over Today as well; what she chose there can lead on to the Calendar. */
  follow() { this.folFrom = document.activeElement; this.set({ follow: true, sheet: '', toast: '' }); }
  followed = (next) => { if (this.live) this.setState({ follow: false }, () => { this.folFrom?.focus?.({ preventScroll: true }); if (this.pass()) return; if (['insights', 'ai', 'learn'].includes(next)) this.lead(next); else if (next) this.calendar(next === 'periods'); }); };
  /** Notifications lies over Today; a notification can lead on to Follow-ups. */
  notes() { this.noteFrom = document.activeElement; this.set({ notes: true, sheet: '', toast: '' }); }
  noted = (next) => { if (this.live) this.setState({ notes: false }, () => { this.noteFrom?.focus?.({ preventScroll: true }); if (this.pass()) return; if (next === 'follow') this.follow(); else if (next === 'docs') this.papers(); else if (['insights', 'ai', 'reminders'].includes(next)) this.lead(next); else if (next) this.calendar(); }); };
  /** Her fertility signs, on a day: from the Calendar, or from Log once Log has closed. */
  signs = (day = null) => { this.sgnFrom = document.activeElement; this.set({ signs: { day }, toast: '' }); };
  signed = (next) => { if (this.live) this.setState({ signs: null }, () => { this.sgnFrom?.focus?.({ preventScroll: true }); if (this.state.trying && next) { this.onward = next; setTimeout(() => window.history.back(), 0); } else this.lead(next); }); };
  /** Where a tab pressed on a screen that lay over others leads, once that screen has closed. */
  lead(next) { const s = this.state, on = next === 'insights' || next === 'ai'; if (next && (s.me || s.trust.length || s.pers || s.docr || s.weeks || s.find || s.days || s.space || s.conds || s.hist || s.docs || s.labs || s.time || (s.ins && next !== 'insights') || (s.ai && next !== 'ai') || (on && (s.cal || s.follow || s.notes || s.trying)))) { this.onward = next; setTimeout(() => window.history.back(), 0); return; } if (['learn', 'reminders', 'settings'].includes(next)) { this.trust(next); return; } if (next === 'ai') { if (!s.ai) this.talk(); return; } if (on) { if (!s.ins) this.insights(); return; } if ((next === 'home' || next === 'pregnant') && this.state.cal) setTimeout(() => window.history.back(), 0); else if (next === 'calendar' && !this.state.cal) this.calendar(); if (next === 'pregnant') this.say('Your pregnancy is set up. Today now follows your weeks.'); }
  /** The body map: from a pain button, or from Log once Log has closed. */
  body = (day = null, map, kind, marked = false) => { this.bodyFrom = document.activeElement; this.set({ body: { day, map, kind, marked }, sheet: '', toast: '' }); };
  bodied = (next) => { if (this.live) this.setState({ body: null }, () => { this.bodyFrom?.focus?.({ preventScroll: true }); this.lead(next); }); };
  /** Mood and journal, on a day or looking back on its month: from Today, the Calendar or Log. What changed there is read again once it closes. */
  mind = (day = null, start = 'day') => { this.mindFrom = document.activeElement; this.set({ mind: { day, start }, sheet: '', toast: '' }); };
  minded = (next, changed) => { if (!this.live) return; this.setState((s) => ({ mind: null, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.mindFrom?.focus?.({ preventScroll: true }); this.lead(next); }); if (changed) this.load(true); };
  /** Sleep, water, food and activity, on a day or looking back on seven: from Today, the Calendar, a day or Log. */
  every = (day = null, start = 'day') => { this.everyFrom = document.activeElement; this.set({ every: { day, start }, sheet: '', toast: '' }); };
  everied = (next, changed) => { if (!this.live) return; this.setState((s) => ({ every: null, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.everyFrom?.focus?.({ preventScroll: true }); this.lead(next); }); if (changed) this.load(true); };
  /** Blood pressure, weight and other readings: from Today, or from Log with a new one ready to fill in. */
  measure = (start = '', only = '') => { this.meaFrom = document.activeElement; this.set({ measure: { start, only }, sheet: '', toast: '' }); };
  measured = (next, changed) => { if (!this.live) return; this.setState((s) => ({ measure: null, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.meaFrom?.focus?.({ preventScroll: true }); if (next === 'signs') { if (!this.state.signs) this.signs(); } else this.lead(next); }); if (changed) this.load(true); };
  /** Medicines opened from Notifications or Follow-ups: Today or Calendar in its bar closes both on the way. */
  pass() { const to = this.onward; this.onward = ''; if (to) this.lead(to); return !!to; }
  /** Her medicines: from Today, Log, a notification or a follow-up. */
  meds = () => { this.medFrom = document.activeElement; this.set({ meds: true, sheet: '', toast: '' }); };
  conditions = () => { this.condFrom = document.activeElement; this.set({ conds: true, sheet: '', toast: '' }); };
  conditioned = (next, changed) => { if (!this.live) return; this.setState((s) => ({ conds: false, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.condFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); if (changed) this.load(true); };
  /** Her PCOS space, over Conditions; other screens open on top of it. */
  space = (key) => { this.spaceFrom = document.activeElement; this.set({ space: key, sheet: '', toast: '' }); };
  spaced = (next) => { if (!this.live) return; this.setState({ space: '' }, () => { this.spaceFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** Her health history; Conditions and Medicines open from it once it has closed. */
  past = () => { this.histFrom = document.activeElement; this.set({ hist: true, sheet: '', toast: '' }); };
  pasted = (next, changed) => { if (!this.live) return; this.setState((s) => ({ hist: false, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.histFrom?.focus?.({ preventScroll: true }); if (next === 'conditions') this.conditions(); else if (next === 'medicines') this.meds(); else if (!this.pass()) this.lead(next); }); if (changed) this.load(true); };
  /** Her documents, from Today or from a space that shows results; Conditions opens from it once it has closed. */
  papers = (start = '') => { this.docFrom = document.activeElement; this.set({ docs: { start }, sheet: '', toast: '' }); };
  papered = (next) => { if (!this.live) return; this.setState((s) => ({ docs: null, calStamp: s.calStamp + 1 }), () => { this.docFrom?.focus?.({ preventScroll: true }); if (next === 'conditions') { if (this.state.space) window.history.back(); else this.conditions(); } else if (!this.pass()) this.lead(next); }); };
  /** Her results over time, from Today, Documents, the timeline or a space. "Add a report" goes to her documents once it has closed. */
  labs = () => { this.labFrom = document.activeElement; this.set({ labs: true, sheet: '', toast: '' }); };
  labbed = (next) => { if (!this.live) return; this.setState((s) => ({ labs: false, calStamp: s.calStamp + 1 }), () => { this.labFrom?.focus?.({ preventScroll: true }); if (next === 'docs') { if (!this.state.docs) this.papers('add'); } else if (!this.pass()) this.lead(next); }); };
  /** Her whole history on one line. Whatever she opens from it lies on top, and it is read again when that closes. */
  history = () => { this.timeFrom = document.activeElement; this.set({ time: true, sheet: '', toast: '' }); };
  timed = (next) => { if (!this.live) return; this.setState({ time: false }, () => { this.timeFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  dosed = (next, changed) => { if (!this.live) return; this.setState((s) => ({ meds: false, calStamp: s.calStamp + (changed ? 1 : 0) }), () => { this.medFrom?.focus?.({ preventScroll: true }); if (next && (this.state.notes || this.state.follow)) { this.onward = next; setTimeout(() => window.history.back(), 0); } else this.lead(next); }); if (changed) this.load(true); };
  /** Trying to conceive: from Today or from the Calendar. */
  trying = () => { this.tryFrom = document.activeElement; this.onward = ''; this.set({ trying: true, sheet: '', toast: '' }); };
  tried = (next) => { if (this.live) this.setState({ trying: false }, () => { this.tryFrom?.focus?.({ preventScroll: true }); const to = next || this.onward; this.onward = ''; this.lead(to); }); };
  /** Week by week, over Pregnancy home, or over Today while no due date is known. */
  weeks = () => { this.weekFrom = document.activeElement; this.set({ weeks: true, sheet: '', toast: '' }); };
  weeked = (next) => { if (this.live) this.setState({ weeks: false }, () => { this.weekFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** The tools of a pregnancy, over whatever is open: the kick counter, the contraction timer, the bag and plan, and her book. A running count goes on when she leaves it. */
  tool = (what) => { const id = this.pregnancy()?.pregnancyId; if (!id) return; this.kickFrom = document.activeElement; this.set({ kicks: { what, id }, sheet: '', toast: '' }); };
  /** Her visits, the feeding log and her recovery, over whatever is open; one opened from her recovery goes back there. */
  place = (what, start = null) => { const s = this.state; if (!s.kicks) this.kickFrom = document.activeElement; this.set({ kicks: { what, id: this.pregnancy()?.pregnancyId ?? null, start, from: s.kicks?.what === 'after' ? 'after' : '' }, sheet: '', toast: '' }); };
  visits = (start) => this.place('visits', start);
  /** Her profile, how she wants FEMME, and the summary for a doctor. The summary may lie over anything; its words can come from a visit. */
  profile = () => { this.meFrom = document.activeElement; this.set({ me: true, sheet: '', toast: '' }); };
  profiled = (next) => { if (this.live) this.setState({ me: false }, () => { this.meFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  personal = () => { this.persFrom = document.activeElement; this.set({ pers: true, sheet: '', toast: '' }); };
  personaled = (next) => { if (this.live) this.setState({ pers: false }, () => { this.persFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  /** Privacy, security and her data. One can lie over another, so each remembers what led to it. */
  trust = (what) => { (this.trustFrom ??= []).push(document.activeElement); this.set((s) => ({ trust: [...s.trust, what], sheet: '', toast: '' })); };
  /** From one of those: another of them on top, a screen that lies over it, or one of the tabs once it has closed. */
  door = (to) => { const on = { medicines: this.meds, follow: () => this.follow(), personal: this.personal, doctor: () => this.doctor(), docs: () => this.papers(), calendar: () => this.calendar() }[to]; if (on) on(); else if (to === 'ai' || to === 'insights') { this.onward = to; setTimeout(() => window.history.back(), 0); } else this.trust(to); };
  trusted = (next) => { if (this.live) this.setState((s) => ({ trust: s.trust.slice(0, -1) }), () => { this.trustFrom.pop()?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  doctor = (start = null) => { this.docrFrom = document.activeElement; this.set({ docr: { start }, sheet: '', toast: '' }); };
  doctored = (next) => { if (this.live) this.setState({ docr: null }, () => { this.docrFrom?.focus?.({ preventScroll: true }); if (next && this.state.kicks) { this.onward = next; setTimeout(() => window.history.back(), 0); } else if (!this.pass()) this.lead(next); }); };
  kicks = () => this.tool('kicks');
  kicked = (next) => { const from = this.state.kicks?.from;
    if (this.live && from) return this.setState({ kicks: { what: from, id: null } }, () => { if (next) { this.onward = next; setTimeout(() => window.history.back(), 0); } });
    if (this.live && next === 'mind') return this.setState({ kicks: '' }, () => this.mind());
    if (this.live) this.setState({ kicks: '' }, () => { this.kickFrom?.focus?.({ preventScroll: true }); if (!this.pass()) this.lead(next); }); };
  logged = (saved, next) => { if (this.live) this.setState({ log: null }, () => { this.from?.focus?.({ preventScroll: true }); if (next?.tab) this.lead(next.tab); else if (next?.docs) { if (!this.state.docs) this.papers('add'); } else if (next?.kicks) { if (!this.state.kicks) this.kicks(); } else if (next?.meds) { if (!this.state.meds) this.meds(); } else if (next?.measure) { if (!this.state.measure) this.measure(next.measure); } else if (next?.every) { if (!this.state.every) this.every(next.day, 'move'); } else if (next?.mind) { if (!this.state.mind) this.mind(next.day); } else if (next?.body) { if (!this.state.body) this.body(next.day); } else if (next && !this.state.signs) this.signs(next.day); }); if (saved) { this.load(true); this.setState((s) => ({ calStamp: s.calStamp + 1 })); } };
  soon(what) { this.say(`${what} is not built yet. It is coming soon.`); }
  act(key) {
    if (BUTTONS.includes(key)) this.count.add('QUICK_ACTION_USED', key);
    if (key === 'ask-ai' || key === 'speak-to-ai') return this.talk();
    if (key === 'upload-document' || key === 'add-lab') return this.papers('add');
    if (key === 'log-pain') return this.body();
    if (key === 'journal') return this.pregnancy() ? this.tool('book') : this.mind();
    if (key === 'contractions') return this.tool('pains');
    if (key === 'birth-bag') return this.tool('bag');
    if (key === 'movements') return this.kicks();
    if (key === 'visits') return this.visits();
    if (key === 'feed') return this.place('feeds');
    if (key === 'log-measurement') return this.measure();
    if (LOG_AT[key] && key !== 'log-mood') return this.log(LOG_AT[key]);
    if (key !== 'log-mood') return this.soon(ACTIONS[key][0]);
    this.from = this.moodBox?.querySelector('button');
    this.moodBox?.scrollIntoView({ behavior: this.mq.matches ? 'auto' : 'smooth', block: 'center' });
    this.close();
  }
  /** She is pregnant, but nothing says from when her weeks are counted. */
  undated() { return this.today?.stage === 'PREGNANT' || !!this.pregnancy(); }
  /** She has a period written down, but has not allowed an estimate: asked here, as nothing else in the app does yet. */
  mayEstimate() { return this.today?.cards.find((c) => c.key === 'cycle')?.data?.firstEstimate?.status === 'CONSENT_NEEDED'; }
  allowEstimate = async () => {
    if (this.asking) return;
    this.asking = true; this.set({ noteErr: '' });
    try {
      const permit = (await api('GET', '/consent/centre')).purposes.find((p) => p.key === 'CYCLE_PREDICTION'), policyId = permit?.actions?.grantPolicyId ?? permit?.policy?.id;
      if (!permit?.decision?.authorised) await api('POST', '/consent/grant', { policyId, accepted: true });
      if (!this.live) return;
      this.close(); await this.load(true); this.say('Thank you. It is an estimate, never certain.');
    } catch (error) {
      if (error.status === 401) return this.props.onSignedOut?.();
      this.set({ noteErr: error.status && error.status !== 502 ? error.message : 'That didn’t save. FEMME can’t be reached right now.' });
    } finally { this.asking = false; }
  };
  open(sheet) {
    if (!this.state.sheet) this.from = document.activeElement;
    this.set({ sheet, toast: '', sure: false, noteErr: '' });
    if (sheet === 'help') helpResources().then((help) => this.set({ help }));
  }
  // focus can only go back once the page behind the sheet is reachable again
  close() { if (this.live) this.setState({ sheet: '' }, () => this.from?.focus?.({ preventScroll: true })); }

  // ---- the lotus
  canvas = (el) => {
    this.el = el;
    if (!el) return;
    const make = () => { try { this.flower = new Flower(el); } catch { this.flower = null; this.set({ flat: true }); } };
    el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.flower = null; });
    el.addEventListener('webglcontextrestored', make);
    make();
  };

  paint(now) {
    const d = this.shown;
    if (!this.flower || !d || this.state.log !== null || this.state.me || this.state.trust.length || this.state.pers || this.state.docr || this.state.weeks || this.state.kicks || this.state.cal || this.state.follow || this.state.notes || this.state.trying || this.state.signs || this.state.body || this.state.mind || this.state.every || this.state.measure || this.state.meds || this.state.conds || this.state.hist || this.state.space || this.state.ins || document.hidden || !this.el?.clientWidth) return;
    const calm = this.mq.matches, age = now - this.born, moving = this.held || Math.abs(this.aim - this.rot) > 0.002 || age < 1800;
    // at rest it only sways, so half the pictures are enough and the battery lasts longer
    if (now - (this.last ?? 0) < (moving ? 12 : 30)) return;
    const took = now - (this.last ?? now), dt = Math.min(0.05, took / 1000);
    this.last = now;
    if (moving && took < 400) { this.sum = (this.sum ?? 0) + took; if ((this.seen = (this.seen ?? 0) + 1) === 40) { if (this.sum / 40 > SLOW && this.flower.q > 0.5) this.flower.q -= 0.25; this.seen = this.sum = 0; } }
    if (!this.held) this.rot = calm ? this.aim : this.rot + (this.aim - this.rot) * (1 - Math.exp(-dt * 9));
    const a = calm ? 1 : Math.min(1, age / 1700);
    this.flower.draw(d.petals, this.rot, 0, this.night(), calm ? 0 : now / 1000, 0.25 + 0.75 * (1 - (1 - a) ** 3));
  }

  night() { return theme() === 'dark'; }
  mod(i) { const n = this.shown.petals.length; return ((Math.round(i) % n) + n) % n; }
  to(i) { const n = this.shown.petals.length, d = (((i - this.aim + n / 2) % n) + n) % n - n / 2; this.aim += d; this.set({ sel: this.mod(i) }); }
  step(d) { this.aim = Math.round(this.aim) + d; this.set({ sel: this.mod(this.aim) }); }
  down = (e) => { this.held = { x: e.clientX, r: this.rot, moved: false }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } };
  move = (e) => {
    const h = this.held;
    if (!h) return;
    const dx = e.clientX - h.x;
    if (Math.abs(dx) > 5) h.moved = true;
    if (!h.moved) return;
    this.rot = this.aim = h.r - dx / ((e.currentTarget.clientWidth * 1.6) / this.shown.petals.length);
    const s = this.mod(this.rot);
    if (s !== this.state.sel) this.set({ sel: s });
  };
  up = (e) => {
    const h = this.held;
    this.held = null;
    if (!h) return;
    if (h.moved) { this.aim = Math.round(this.rot); this.set({ sel: this.mod(this.aim) }); return; }
    if (e.type !== 'pointerup') return;
    const b = e.currentTarget.getBoundingClientRect(), a = Math.atan2(e.clientX - b.left - b.width / 2, (e.clientY - b.top - b.height * 0.5) / 0.6);
    this.to(this.mod(this.rot + (a / (Math.PI * 2)) * this.shown.petals.length));
  };

  // ---- what she sees
  render() {
    const s = this.state, d = s.day, top = s.log !== null || !!s.docr, over = top || !!(s.kicks || s.cal || s.follow || s.notes || s.trying || s.signs || s.body || s.mind || s.every || s.measure || s.meds || s.conds || s.hist || s.docs || s.labs || s.time || s.space || s.ins || s.ai || s.weeks), hidden = s.docr || s.me || s.trust.length || s.pers || s.sheet || s.kicks || s.log !== null || s.cal || s.follow || s.notes || s.trying || s.signs || s.body || s.mind || s.every || s.measure || s.meds || s.conds || s.hist || s.docs || s.labs || s.time || s.space || s.ins || s.ai || s.weeks ? { inert: true } : {};
    return (
      <>
      <div className={`fm${d?.baby ? ' preg' : ''}${this.night() ? ' night' : ''}`}>
        {!d ? this.waiting() : d.baby ? this.pregnant(d, hidden) : (
          <main className="scroll" {...hidden}>
            <header className="top">{this.top(d)}</header>
            {this.hero(d)}
            <div className="side">
              {this.missing(d)}
              {d.order.map((key) => <Fragment key={key}>{key === 'mood' ? this.mood(d) : key === 'noticed' ? this.noticed(d) : this.coming(d)}</Fragment>)}
              {this.places(d)}
              {this.whyLink()}
            </div>
          </main>
        )}
        {d ? (
          <Nav hidden={hidden} onTab={(i, label) => (i === 0 ? (d.baby ? this.baby?.home() : this.to(d.at)) : i === 1 ? this.calendar() : i === 2 ? this.log() : i === 3 ? this.insights() : this.talk())} />
        ) : null}
        {s.sheet ? this.sheet(d) : null}
        {s.toast ? <div className="toast" role="status">{s.toast}</div> : null}
      </div>
      {s.me ? <Profile today={this.today.date} night={this.night()} covered={over || s.pers || !!s.trust.length} stamp={s.calStamp} onOpen={(to) => ({ history: this.past, conditions: this.conditions, medicines: this.meds, weeks: this.weeks, personal: this.personal, doctor: () => this.doctor(), privacy: () => this.trust('privacy'), security: () => this.trust('security'), data: () => this.trust('data'), year: () => this.trust('year') })[to]()} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={this.profiled} onSignedOut={this.props.onSignedOut} /> : null}
      {s.trust.map((k, i) => { const All = { privacy: Privacy, security: Security, data: MyData, reminders: Reminders, settings: Settings, learn: Learn, year: Year }[k]; return <All key={k} today={this.today.date} night={this.night()} covered={over || s.pers || i < s.trust.length - 1} stamp={s.calStamp} stage={this.today.stage} weeks={this.pregnancy()?.weeks ?? 0} cycleDay={this.today.cards.find((c) => c.key === 'cycle')?.data?.cycleDay ?? 0} onOpen={this.door} onLog={() => this.log()} onChanged={() => { this.count.again(); this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.trusted} onSignedOut={this.props.onSignedOut} />; })}
      {s.pers ? <Personal stage={this.today.stage} night={this.night()} covered={over} stamp={s.calStamp} onLog={() => this.log()} onChanged={() => { this.count.again(); this.load(true); }} onClose={this.personaled} onSignedOut={this.props.onSignedOut} /> : null}
      {s.ins ? <Insights onDoctor={(start) => this.doctor(start)} onFind={this.find} onRhythms={this.rhythms} today={this.today.date} stage={this.today.stage} due={this.today.cards.find((c) => c.key === 'pregnancy')?.data?.estimatedDueDate ?? null} night={this.night()} covered={s.find || s.days || !!s.cal || !!s.hist || !!s.conds || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} leaving={() => !!this.onward} onLog={() => this.log()} onDay={(day) => this.calendar(false, day)} onPeriods={() => this.calendar(true)} onBody={(map) => this.body(null, map)} onClose={this.insighted} onSignedOut={this.props.onSignedOut} /> : null}
      {s.ai ? <Talk period={this.shown?.unit === 'day' && /Your (period|next one) may start/.test(`${this.shown.title} ${this.shown.sub}`) ? `${this.shown.title}. ${this.shown.sub}` : ''} today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.labs || !!s.docs || !!s.time || !!s.hist || !!s.conds || !!s.space || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} chat={this.chat ?? null} onChat={(id) => { this.chat = id; }} onOpen={this.openFor} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={this.talked} onSignedOut={this.props.onSignedOut} /> : null}
      {s.find ? <Patterns today={this.today.date} night={this.night()} covered={!!s.cal || !!s.hist || !!s.body || !!s.conds || !!s.meds || !!s.mind || !!s.every || !!s.measure || !!s.signs || s.kicks || top} stamp={s.calStamp} onDay={(day) => this.calendar(false, day)} onPeriods={() => this.calendar(true)} onHistory={this.past} onBody={(map) => this.body(null, map)} onLog={() => this.log()} onChanged={() => {}} onClose={this.finded} onSignedOut={this.props.onSignedOut} /> : null}
      {s.days ? <Rhythms today={this.today.date} night={this.night()} covered={!!s.every || !!s.cal || !!s.body || !!s.mind || !!s.measure || !!s.meds || !!s.signs || s.kicks || top} stamp={s.calStamp} onEveryday={() => this.every()} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={this.rhythmed} onSignedOut={this.props.onSignedOut} /> : null}
      {s.time ? <Timeline today={this.today.date} night={this.night()} covered={!!s.docs || !!s.labs || !!s.cal || !!s.hist || !!s.conds || !!s.space || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onOpen={(to) => ({ docs: () => this.papers(), labs: this.labs, meds: this.meds, conditions: this.conditions, history: this.past })[to]()} onDay={(day) => this.calendar(false, day)} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={this.timed} onSignedOut={this.props.onSignedOut} /> : null}
      {s.docs ? <Documents start={s.docs.start} today={this.today.date} night={this.night()} covered={!!s.labs || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={0} onLabs={this.labs} onConditions={() => { this.onward = ''; this.docNext = true; window.history.back(); }} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={(next) => { const to = this.docNext ? 'conditions' : next; this.docNext = false; this.papered(to); }} onSignedOut={this.props.onSignedOut} /> : null}
      {s.labs ? <Labs today={this.today.date} night={this.night()} covered={!!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={0} onDocs={() => { this.onward = ''; this.labNext = true; window.history.back(); }} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={(next) => { const to = this.labNext ? 'docs' : next; this.labNext = false; this.labbed(to); }} onSignedOut={this.props.onSignedOut} /> : null}
      {s.hist ? <History today={this.today.date} night={this.night()} covered={!!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} onLog={() => this.log()} onClose={this.pasted} onSignedOut={this.props.onSignedOut} /> : null}
      {s.conds ? <Conditions today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.space || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} onSpace={this.space} onLog={() => this.log()} onClose={this.conditioned} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'pcos' ? <Pcos today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.docs || !!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onBody={(kind) => this.body(null, 'pcos', kind)} onPeriods={() => this.calendar(true)} onMeds={this.meds} onDocs={() => this.papers('add')} onMeasure={() => this.measure('', 'kg')} onEvery={() => this.every()} onMind={() => this.mind()} onConditions={() => window.history.back()} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'thyroid' ? <Thyroid today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.docs || !!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onMeds={this.meds} onDocs={() => this.papers('add')} onMeasure={() => this.measure('', 'kg')} onEvery={() => this.every()} onMind={() => this.mind()} onConditions={() => window.history.back()} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'pmdd' ? <Pmdd today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onPeriods={() => this.calendar(true)} onMeds={this.meds} onEvery={() => this.every()} onMind={() => this.mind()} onConditions={() => window.history.back()} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'adenomyosis' ? <Adeno today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onBody={(day) => this.body(day, 'adeno')} onPeriods={() => this.calendar(true)} onMeds={this.meds} onMind={() => this.mind()} onConditions={() => window.history.back()} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'menopause' ? <Meno today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onBody={() => this.body(null, 'meno')} onPeriods={() => this.calendar(true)} onMeds={this.meds} onMeasure={() => this.measure('', 'kg')} onEvery={() => this.every()} onMind={() => this.mind()} onConditions={() => window.history.back()} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'endometriosis' ? <Endo today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onBody={(which) => (which === 'all' ? this.body() : this.body(null, 'endo'))} onPeriods={() => this.calendar(true)} onMeds={this.meds} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.space === 'migraine' ? <Migraine today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.cal || !!s.signs || !!s.body || !!s.mind || !!s.every || !!s.measure || !!s.meds || s.trying || s.kicks || top} stamp={s.calStamp} onBody={() => this.body(null, 'head', 0, true)} onPeriods={() => this.calendar(true)} onMeds={this.meds} onLog={() => this.log()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.spaced} onSignedOut={this.props.onSignedOut} /> : null}
      {s.cal ? <Calendar onVisit={this.visits} onDoctor={() => this.doctor()} today={this.today.date} stage={this.today.stage} cycle={this.today.cards.find((c) => c.key === 'cycle')?.data ?? null} due={this.today.cards.find((c) => c.key === 'pregnancy')?.data?.estimatedDueDate ?? null} pregnancyId={this.today.cards.find((c) => c.key === 'pregnancy')?.data?.pregnancyId ?? null} night={this.night()} startEdit={s.cal.edit} startDay={s.cal.day} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top || !!s.signs || s.trying || !!s.body} onSigns={this.signs} onTrying={this.trying} onMind={this.mind} onEvery={this.every} stamp={s.calStamp} onLog={(day, part = '') => this.log(part, day)} onChanged={() => this.load(true)} onClose={this.dated} onSignedOut={this.props.onSignedOut} /> : null}
      {s.follow ? <FollowUps onVisit={this.visits} onDoctor={() => this.doctor()} onDocs={() => this.papers()} onMeds={this.meds} today={this.today.date} stage={this.today.stage} night={this.night()} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top || !!s.signs || s.trying || !!s.body} stamp={s.calStamp} onLog={(part) => this.log(part)} onChanged={() => this.load(true)} onClose={this.followed} onSignedOut={this.props.onSignedOut} /> : null}
      {s.notes ? <Notices onMeds={this.meds} today={this.today.date} night={this.night()} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top || !!s.signs || s.trying || !!s.body} stamp={s.calStamp} onLog={(part) => this.log(part)} onCount={(unread) => this.set({ unread })} onClose={this.noted} onSignedOut={this.props.onSignedOut} /> : null}
      {s.trying ? <Conceive today={this.today.date} stage={this.today.stage} night={this.night()} at={s.cal ? 1 : 0} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top || !!s.signs || !!s.body} stamp={s.calStamp} onLog={() => this.log()} onSigns={() => this.signs()} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.tried} onSignedOut={this.props.onSignedOut} /> : null}
      {s.signs ? <Signs today={this.today.date} stage={this.today.stage} cycle={this.today.cards.find((c) => c.key === 'cycle')?.data ?? null} due={this.today.cards.find((c) => c.key === 'pregnancy')?.data?.estimatedDueDate ?? null} at={s.signs.day} night={this.night()} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top || !!s.body} stamp={s.calStamp} onLog={(day) => this.log('', day)} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.signed} onSignedOut={this.props.onSignedOut} /> : null}
      {s.body ? <Symptoms today={this.today.date} stage={this.today.stage} weeks={this.pregnancy()?.weeks} at={s.body.day} map={s.body.map} kind={s.body.kind} marked={s.body.marked} night={this.night()} covered={!!s.mind || !!s.every || !!s.measure || !!s.meds || s.kicks || top} stamp={s.calStamp} onLog={(day) => this.log('', day)} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.bodied} onSignedOut={this.props.onSignedOut} /> : null}
      {s.mind ? <Mood today={this.today.date} stage={this.today.stage} day={s.mind.day} start={s.mind.start} at={s.cal ? 1 : 0} night={this.night()} covered={!!s.every || !!s.measure || !!s.meds || s.kicks || top} stamp={s.calStamp} onLog={(day) => this.log('', day)} onClose={this.minded} onSignedOut={this.props.onSignedOut} /> : null}
      {s.every ? <Everyday today={this.today.date} day={s.every.day} start={s.every.start} at={s.cal ? 1 : 0} night={this.night()} covered={!!s.measure || !!s.meds || s.kicks || top} stamp={s.calStamp} onLog={(day) => this.log('', day)} onClose={this.everied} onSignedOut={this.props.onSignedOut} /> : null}
      {s.measure ? <Measures today={this.today.date} start={s.measure.start} only={s.measure.only} at={s.cal ? 1 : 0} night={this.night()} covered={s.meds || s.kicks || top} stamp={s.calStamp} onLog={() => this.log()} onClose={this.measured} onSignedOut={this.props.onSignedOut} /> : null}
      {s.meds ? <Meds today={this.today.date} at={s.cal ? 1 : 0} night={this.night()} covered={s.kicks || top} stamp={s.calStamp} onLog={() => this.log()} onClose={this.dosed} onSignedOut={this.props.onSignedOut} /> : null}
      {s.weeks ? <Weeks today={this.today.date} night={this.night()} covered={s.kicks || top} stamp={s.calStamp} onLog={() => this.log()} onKicks={this.kicks} onChanged={() => { this.load(true); this.setState((x) => ({ calStamp: x.calStamp + 1 })); }} onClose={this.weeked} onSignedOut={this.props.onSignedOut} /> : null}
      {s.kicks && 'after' === (s.kicks.from || s.kicks.what) ? <After today={this.today.date} night={this.night()} covered={top || !!s.kicks.from} stamp={s.calStamp} onFeeds={() => this.place('feeds')} onVisits={this.visits} onLog={(part) => this.log(typeof part === 'string' ? part : '')} onChanged={() => this.load(true)} onClose={this.kicked} onSignedOut={this.props.onSignedOut} /> : null}
      {s.kicks && s.kicks.what !== 'after' ? (() => { const Tool = { kicks: Kicks, pains: Pains, bag: Bag, book: Book, visits: Visits, feeds: Feeds }[s.kicks.what]; return <Tool stage={this.today.stage} start={s.kicks.start} birthId={d?.birthId} onDoctor={(start) => this.doctor(start)} today={this.today.date} weeks={this.pregnancy()?.weeks ?? 0} pregnancyId={s.kicks.id} night={this.night()} covered={top} stamp={s.calStamp} onLog={() => this.log()} onChanged={() => this.load(true)} onClose={this.kicked} onSignedOut={this.props.onSignedOut} />; })() : null}
      {s.docr ? <Doctor today={this.today.date} stage={this.today.stage} start={s.docr.start} night={this.night()} covered={s.log !== null} stamp={0} onLog={() => this.log()} onClose={this.doctored} onSignedOut={this.props.onSignedOut} /> : null}
      {s.log !== null ? <QuickLog list={!s.meds} top={!s.mind && !s.every && !s.measure && !s.meds} every={!s.measure && !s.meds} mind={!s.mind && !s.every && !s.measure && !s.meds && !s.signs && !s.trying && !s.body} body={!s.signs && !s.trying && !s.mind && !s.every && !s.measure && !s.meds} stage={this.today.stage} pregnancy={this.pregnancy()} start={s.log} at={s.logDay} night={this.night()} onClose={this.logged} onSignedOut={this.props.onSignedOut} /> : null}
      </>
    );
  }

  pregnancy() { const card = this.today.cards.find((c) => c.key === 'pregnancy')?.data; return card ? { pregnancyId: card.pregnancyId, weeks: Math.floor((card.gestationalAge?.totalDays ?? 0) / 7) } : null; }

  top(d) {
    const s = this.state;
    const greeting = `${s.hour < 12 ? 'Good morning' : s.hour < 17 ? 'Good afternoon' : 'Good evening'}${s.name ? `, ${s.name.trim().split(/\s+/)[0]}` : ''}`;
    return (
      <>
      <button className="icon" aria-label="You" onClick={() => this.open('you')} style={{ background: 'var(--wine)', color: 'var(--onwine)', fontWeight: 600, fontSize: 19 }}>{s.name ? [...s.name][0].toUpperCase() : <Icon d={ICON.face} />}</button>
      <div style={{ flex: 1, minWidth: 0, lineHeight: 1.2, paddingLeft: 4 }}><div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{greeting}</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>{d.date}</div></div>
      <button className="icon" aria-label={s.unread ? `Notifications, ${s.unread} new` : 'Notifications'} onClick={() => this.notes()}><Icon d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20.500h4" />{s.unread ? <span className="dot" /> : null}</button>
      <button className="help" onClick={() => this.open('help')}><Icon d={LIFEBUOY} size={20} width={2} />Help</button><ThemeButton />
      </>
    );
  }

  /** While she is pregnant the baby stands where the lotus does, and her week is part of Today. */
  pregnant(d, hidden) {
    const card = this.today.cards.find((c) => c.key === 'pregnancy').data;
    return (
      <Pregnancy ref={(el) => { this.baby = el; }} hidden={hidden} date={this.today.date} card={card} own={d.own} stamp={this.loadedAt} sheet={this.state.sheet} visit={d.rows.some((r) => r.go === 'Prepare')} top={this.top(d)} mood={<>{this.attack()}{this.mood(d)}</>} noticed={this.noticed(d)} coming={this.coming(d)}
        missing={this.missing(d)} why={<>{this.places(d)}{this.whyLink()}</>} onOpen={(k) => this.open(k)} onAct={(key) => this.act(key)} onWeeks={this.weeks} counting={!!counting(card.pregnancyId)} timing={!!timing(card.pregnancyId).from} onSoon={(what) => this.soon(what)} onVisit={(start) => this.visits(start)} onSay={(text) => this.say(text)} onSheetChange={() => this.live && this.forceUpdate()} onSignedOut={this.props.onSignedOut} />
    );
  }

  missing(d) { return d.missing ? <p role="status" style={{ fontSize: 16 }}>Some parts of Today could not load. <button className="txt" onClick={() => this.load(true)}>Try again</button></p> : null; }
  whyLink() { return <div style={{ textAlign: 'center' }}><button className="txt" onClick={() => this.open('why')}>Why Today looks like this</button></div>; }
  /** The way into Follow-ups, first in the list when a check-in is waiting. */
  /** Around the turn of the year only. */
  yearRow() { return <li className="row" key="year"><Icon d={LOTUS} size={26} width={1.7} /><div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>Your {yearToTell(this.today.date)} with FEMME</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>See the garden you grew</div></div><button className="small" aria-label="Open: Your year with FEMME" onClick={() => this.trust('year')}>Open</button></li>; }
  askRow() { const { due } = this.state; return <li className="row" key="follow"><Icon d={ICON.face} size={26} width={1.7} /><div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>{due ? due > 1 ? `${due} check-ins are ready` : 'Your check-in is ready' : 'Follow-ups and check-ins'}</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>{due ? 'One small question' : 'What FEMME asks and points out'}</div></div><button className="small" aria-label={due ? 'Answer your check-in' : 'Open follow-ups and check-ins'} onClick={() => this.follow()}>{due ? 'Answer' : 'Open'}</button></li>; }

  tryRow() { return <li className="row" key="try"><Icon d={ICON.today} size={26} width={1.7} /><div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>Trying to conceive</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>Your fertile days and tests</div></div><button className="small" aria-label="Open: Trying to conceive" onClick={this.trying}>Open</button></li>; }

  waiting() {
    const { failed } = this.state;
    return failed
      ? <main className="wait" role="alert"><h1>Today didn’t open</h1><p>{failed}</p><button className="go" onClick={() => this.load()}>Try again</button><button className="txt" onClick={() => this.signOut()}>Sign out</button></main>
      : <main className="wait" role="status"><span className="bud" aria-hidden="true" /><p>Opening your day</p></main>;
  }

  hero(d) {
    const s = this.state, sel = s.sel === null ? d.at : Math.min(s.sel, d.petals.length - 1), petal = d.petals[sel], home = sel === d.at;
    return (
      <section className="hero" aria-label="Your day">
        {s.flat ? null : <div className="dial" onPointerDown={this.down} onPointerMove={this.move} onPointerUp={this.up} onPointerCancel={this.up}><canvas ref={this.canvas} role="img" aria-label={d.alt} /></div>}
        <div className="turn">
          <button className="icon" aria-label={`Previous ${d.unit}`} onClick={() => this.step(-1)}><Icon d="M15 5l-7 7 7 7" width={2} /></button>
          <div className="read" aria-live="polite"><div style={{ fontWeight: 600, fontSize: 18 }}>{petal.top}</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>{petal.sub}</div></div>
          <button className="icon" aria-label={`Next ${d.unit}`} onClick={() => this.step(1)}><Icon d="M9 5l7 7-7 7" width={2} /></button>
        </div>
        <div className="say"><h1>{d.title}</h1>{home && this.mayEstimate() ? <button className="txt" onClick={() => this.open('estimate')}>Estimate my next period</button> : this.undated() ? <><p className="sub">{this.pregnancy() ? 'Add your due date to see your weeks here.' : 'There are no dates for a pregnancy here.'}</p><button className="txt" onClick={this.weeks}>{this.pregnancy() ? 'Add my due date' : 'Open my pregnancy'}</button></> : <p className="sub">{d.sub}</p>}</div>
        {this.attack()}
        <div className="acts">
          {d.go ? <button className="go" onClick={() => this.act(d.go)}>{ACTIONS[d.go][0]}</button> : null}
          {home ? d.go2 ? <button className="go2" onClick={() => this.act(d.go2)}>{ACTIONS[d.go2][0]}</button> : null : <button className="go2" onClick={() => this.to(d.at)}>Back to {d.unit === 'night' ? 'last night' : d.unit === 'week' ? 'this week' : 'today'}</button>}
        </div>
      </section>
    );
  }

  attack = () => (this.state.attack ? <div className="acts"><button className="go2" onClick={() => this.space('migraine')}>Migraine since {clockOf(this.state.attack)}</button></div> : null);

  mood(d) {
    const s = this.state, set = s.mood >= 0;
    return (
      <section aria-label="Mood" ref={(el) => { this.moodBox = el; }}>
        <h2>{d.moodTitle || 'How are you feeling?'}</h2>
        <div className="moods">
          {MOODS.map((m, i) => {
            const on = s.mood === i;
            return (
              <button key={m.label} className={`mood${on ? ' on' : set ? ' off' : ''}`} style={{ '--react': s.picked ? m.react : 'none' }} aria-pressed={on} onClick={() => this.pickMood(i)}>
                <Face mood={m} />
                {on && s.picked ? <span className="burst" aria-hidden="true">{Array.from({ length: 10 }, (_, k) => <i key={k} style={{ '--a': `${k * 36}deg`, background: m.bits[k % 2] }} />)}</span> : null}
                {m.label}
              </button>
            );
          })}
        </div>
        <div role="status">
          {set ? (
            <div className="reply">
              <span style={{ flex: '1 1 100%' }}>{s.saving && !s.moodId ? 'Saving…' : s.picked ? MOODS[s.mood].reply : `You logged ${MOODS[s.mood].label.toLowerCase()} today.`}</span>
              <button className="small" disabled={!s.moodId} onClick={() => this.open('note')}>{s.note ? 'Change your note' : 'Add what’s behind it'}</button>
              <button className="txt" disabled={s.saving} onClick={() => this.undoMood()}>Undo</button>
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  /** Everything else in FEMME, in the order she chose; what she put later is one tap further. */
  places(d) {
    const { near, more } = orderOf(d.layout, this.today.stage === 'PREGNANT'), birth = this.today.stage === 'POSTPARTUM';
    const to = { cycle: [['Calendar', () => this.calendar()]], conditions: [['Conditions', this.conditions], ['Health history', this.past]], pregnancy: [['Week by week', this.weeks]], labs: [['Lab results', this.labs]], documents: [['Documents', () => this.papers()]], timeline: [['Timeline', this.history]], insights: [['Insights', () => this.insights()]], ai: [['FEMME AI', () => this.talk()]], wellness: [['Sleep, water, food and activity', () => this.every()], ['Energy, stress and journal', () => this.mind()], ['Blood pressure and weight', () => this.measure()]] };
    const draw = (list) => <div className="places">{list.map(([name, go]) => <button key={name} className="small" onClick={go}>{name}</button>)}</div>;
    return (
      <section aria-label="Your places">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2>Your places</h2><button className="txt" onClick={this.personal}>Change</button></div>
        {draw([...near.flatMap((k) => to[k]), ['Medicines', this.meds], ['Appointments', () => this.visits()], ['Doctor summary', () => this.doctor()], ['Your year', () => this.trust('year')], ...(birth ? [['Recovery after birth', () => this.place('after')]] : []), ...(birth && d.feeding ? [['Feeding log', () => this.place('feeds')]] : [])])}
        {more.length ? <details><summary className="txt">More places</summary>{draw(more.flatMap((k) => to[k]))}</details> : null}
      </section>
    );
  }

  noticed(d) {
    const s = this.state, n = d.note;
    if (!n) return null;
    return (
      <section className="panel" aria-label="FEMME noticed">
        {s.shut === n.id ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: -8 }}><span>Put away for 7 days.</span><button className="txt" onClick={() => this.putAway()}>Undo</button></div>
        ) : (
          <>
            <h2>{n.title}</h2>
            {n.lines.map((text) => <p key={text}>{text}</p>)}
            {s.why ? <p style={{ color: 'var(--panelink)' }}>{n.why}</p> : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 18px', marginTop: 14 }}>
              <button className="pgo" onClick={() => this.talk()}>Look at it together</button>
              <button className="txt" onClick={() => this.putAway()}>Not now</button>
              <button className="txt" aria-expanded={s.why} onClick={() => this.set({ why: !s.why })}>Why this?</button>
            </div>
          </>
        )}
      </section>
    );
  }

  afterRow() { return <li className="row" key="after"><Icon d="M12 20.500C6 16 3.500 13 3.500 9.500a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z" size={26} width={1.7} /><div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>Your recovery</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>Bleeding, mood and who to call</div></div><button className="small" aria-label="Open: Your recovery" onClick={() => this.place('after')}>Open</button></li>; }
  coming(d) {
    const title = d.rows.length ? d.listTitle : 'For you', due = this.state.due > 0;
    return (
      <section aria-label={title}>
        <h2 style={{ marginBottom: 10 }}>{title}</h2>
        <ul>
          {this.today.stage === 'CONCEIVING' ? this.tryRow() : null}
          {this.today.stage === 'POSTPARTUM' ? this.afterRow() : null}
          {due ? this.askRow() : null}
          {yearToTell(this.today.date) ? this.yearRow() : null}
          {d.rows.map((r) => (
            <li className="row" key={r.a + r.b}><Icon d={r.d} size={26} width={1.7} /><div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>{r.a}</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>{r.b}</div></div><button className="small" aria-label={`${r.go}: ${r.a}`} onClick={() => (r.steps ? this.addSteps(r.steps) : r.periods ? this.calendar(true) : r.visit ? this.visits({ id: r.visit }) : r.docs ? this.papers() : this.soon(r.soon))}>{r.go}</button></li>
          ))}
          {due ? null : this.askRow()}
        </ul>
      </section>
    );
  }

  sheet(d) {
    const s = this.state, k = s.sheet, title = k === 'part' ? this.baby?.part() : TITLES[k];
    return (
      <>
        <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => this.close()} />
        <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={(el) => { this.box = el; }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={() => this.close()}><Icon d="M6 6l12 12M18 6L6 18" width={2} /></button></div>
          {k === 'why' ? (
            <>
              <ul style={{ marginTop: 8 }}>{d.reasons.map(([a, b]) => <li key={a} className="row" style={{ display: 'block' }}><div style={{ fontWeight: 600 }}>{a}</div><div style={{ color: 'var(--soft)', fontSize: 16 }}>{b}</div></li>)}</ul>
              {s.sure ? <p role="status" style={{ marginTop: 16 }}>This clears the layout and quick actions you chose. Your health records stay.</p> : null}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18 }}><button className="go" onClick={() => this.personal()}>Change the order</button><button className="go2" onClick={() => this.reset()}>{s.sure ? 'Yes, reset' : 'Reset'}</button></div>
            </>
          ) : null}
          {['part', 'view', 'diet'].includes(k) ? this.baby?.sheet(k) : null}
          {k === 'estimate' ? (
            <>
              <p style={{ marginTop: 8, lineHeight: 1.45 }}>From the period dates you add, FEMME can estimate your phase and when the next one may start. It is never certain, and not for birth control.</p>
              <p style={{ marginTop: 8, color: 'var(--soft)', fontSize: 16 }}>Nobody else sees your dates because of this.</p>
              {s.noteErr ? <p role="alert" style={{ marginTop: 12 }}>{s.noteErr}</p> : null}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18 }}><button className="go" onClick={this.allowEstimate}>Yes, estimate</button><button className="go2" onClick={() => this.close()}>Not now</button></div>
            </>
          ) : null}
          {k === 'help' ? (
            <HelpNow resources={s.help} />
          ) : null}
          {k === 'you' ? (
            <>
              {s.name ? <p style={{ marginTop: 6, color: 'var(--soft)' }}>Signed in as {s.name}</p> : null}
              <ul className="youl">{[['Your profile', this.profile], ['Doctor summary', () => this.doctor()], ['Make FEMME yours', this.personal], ['Reminders', () => this.trust('reminders')], ['Settings', () => this.trust('settings')], ['Privacy and security', () => this.trust('privacy')], ['Help and learn', () => this.trust('learn')]].map(([name, to]) => <li key={name}><button onClick={to}>{name}<Icon d="M9 5l7 7-7 7" size={20} width={2} /></button></li>)}</ul>
              <button className="go2" style={{ width: '100%', marginTop: 18 }} onClick={() => this.signOut()}>Sign out</button>
            </>
          ) : null}
          {k === 'note' ? (
            <form onSubmit={(e) => { e.preventDefault(); this.saveNote(); }}>
              <label htmlFor="mood-note" style={{ display: 'block', marginTop: 8, color: 'var(--soft)' }}>Only you see this. A few words are enough.</label>
              <textarea id="mood-note" className="note" maxLength={2000} value={s.note} onChange={(e) => this.set({ note: e.target.value })} aria-describedby={s.noteErr ? 'note-err' : undefined} />
              {s.noteErr ? <p id="note-err" role="alert" style={{ marginTop: 8, fontWeight: 600 }}>{s.noteErr}</p> : null}
              <button className="go" style={{ width: '100%', marginTop: 12 }} disabled={s.saving}>{s.saving ? 'Saving…' : 'Save'}</button>
              <p style={{ marginTop: 12, fontSize: 16 }}>FEMME does not watch these notes. If you are in danger, <button type="button" className="txt" onClick={() => this.open('help')}>get help now</button>.</p>
            </form>
          ) : null}
        </div>
      </>
    );
  }
}
