'use client';
import { Capacitor } from '@capacitor/core';
import { ErrorCode, GoogleSignIn } from '@capawesome/capacitor-google-sign-in';
import FemmeFlow from './FemmeFlow.jsx';
import { api, isDemonstration, setAccessToken, whoIsIn } from '../lib/api';
import { fromGoogle, isFromGoogle, toGoogle } from '../lib/google.js';
import { LIKELY, LIVING, S, WHERE, from, iso, plus, say } from '../lib/scene.js';

// The design's screens, with the simulated answers replaced by FEMME's backend.
/** A copy that sends no email (docker-compose.yml): a new account goes straight in, and there is no link to wait for. */
const NO_EMAIL = process.env.NEXT_PUBLIC_NO_EMAIL === 'on';
const STAGE = { tracking: 'TRACKING', trying: 'CONCEIVING', pregnant: 'PREGNANT', birth: 'POSTPARTUM', mother: 'MOTHERHOOD', ended: 'PREGNANCY_ENDED', peri: 'PERIMENOPAUSE', meno: 'MENOPAUSE' };
const GOAL_KEYS = ['UNDERSTAND_MY_CYCLE', 'TRACK_SYMPTOMS', 'ORGANISE_RECORDS', 'PREPARE_FOR_APPOINTMENTS', 'MEDICATION_ROUTINE', 'PLAN_PREGNANCY', 'NOTICE_SLEEP', 'STAY_ACTIVE'];
const PURPOSES = { predict: ['CYCLE_PREDICTION'], links: ['CYCLE_INSIGHTS', 'CROSS_CONDITION_INTELLIGENCE'], ai: ['AI_HEALTH_ASSISTANCE'], docs: ['DOCUMENT_REVIEW'] };
const PHASE_LINE = { MENSTRUAL: LIKELY[0], FOLLICULAR: LIKELY[1], OVULATORY: LIKELY[2], LUTEAL: LIKELY[3] };
const rows = (x) => (Array.isArray(x) ? x : x?.items ?? x?.data ?? []);
const orNull = (promise) => promise.catch((error) => { if (error.status === 404) return null; throw error; });
// the same answer saved twice (going back and forward) stays one record
const keyFor = async (...parts) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('|'))))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 64);

export default class LiveFlow extends FemmeFlow {
  componentDidMount() {
    super.componentDidMount();
    // the browser's Back from Google's page brings this one back as it was left, still waiting
    this.cameBack = (e) => { if (e.persisted && this.state.via === 'google') this.setState({ busy: false, via: '' }); };
    window.addEventListener('pageshow', this.cameBack);
    if (isFromGoogle(window.location.hash)) return void this.backFromGoogle();
    // the backend puts the token after '#', so it never reaches a server log
    const screen = new URLSearchParams(window.location.search).get('screen'), token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!screen) { if (this.props.setup) { this.userId = whoIsIn(); this.open(S.inside); } return; } // signed in, but she closed FEMME before her setup was done
    window.history.replaceState(null, '', '/'); // the one-time token does not stay in the address bar
    if (screen === 'reset' && token) { this.resetToken = token; this.open(S.newpw); }
    if (screen === 'verify' && token) api('POST', '/auth/verify-email', { token }).then(() => this.open(S.confirmed), () => this.open(S.expired, { reset: false }));
  }

  componentWillUnmount() { window.removeEventListener('pageshow', this.cameBack); super.componentWillUnmount?.(); }

  // ---- account
  async signedIn(result) {
    setAccessToken(result.accessToken);
    this.userId = result.user.id;
    this.saved = null; this.server = null;
    const onboarding = await api('GET', '/onboarding/me');
    if (onboarding.status === 'COMPLETED' || onboarding.status === 'SKIPPED') return this.props.onDay();
    return this.open(S.inside);
  }

  submit() {
    const s = this.state, b = s.beat, email = s.email.trim();
    if (s.busy) return;
    if ((b === S.create || b === S.signin || b === S.forgot) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.fail(email ? 'That email doesn’t look complete. It should be like name@example.com.' : 'Enter your email.', 'email');
    if ((b === S.create || b === S.newpw) && s.pw.length < 12) return this.fail(s.pw ? `Use 12 characters or more. You have ${s.pw.length}.` : 'Choose a password.', 'password');
    if (b === S.signin && !s.pw) return this.fail('Enter your password.', 'password');
    if (b === S.signin && s.pw.length < 12) return this.fail('That email and password don’t match. Check both and try again.', 'password');
    if (b === S.code && (s.spare ? s.code.trim().length < 10 : s.code.length < 6)) return this.fail(s.spare ? 'Enter one of the recovery codes you saved.' : 'Enter all 6 digits.', 'code');
    this.setState({ busy: true, err: '', bad: '' });
    const factor = s.spare ? { recoveryCode: s.code.trim() } : { code: s.code };
    const run = async () => {
      if (b === S.create) {
        await api('POST', '/auth/register', { email, password: s.pw });
        if (!NO_EMAIL) return this.open(S.sent, { resends: 0 });
        try { return await this.signedIn(await api('POST', '/auth/login', { email, password: s.pw })); } catch (error) { if (error.status !== 401) throw error; return this.fail('That email can’t be used with this password. If the account is yours, sign in instead.', 'email'); }
      }
      if (b === S.forgot) { await api('POST', '/auth/password-reset/request', { email }); return this.open(S.resetSent, { resends: 0 }); }
      if (b === S.signin) {
        const result = await api('POST', '/auth/login', { email, password: s.pw });
        if (result.mfaRequired) { this.mfaToken = result.mfaToken; return this.open(S.code, { reset: false }); }
        return this.signedIn(result);
      }
      if (b === S.newpw) {
        try { await api('POST', '/auth/password-reset/confirm', { token: this.resetToken, newPassword: s.pw }); }
        catch (error) { if (error.status === 401) { this.newPassword = s.pw; return this.open(S.code, { reset: true }); } throw error; }
        return this.open(S.pwdone);
      }
      if (b === S.code) {
        if (s.reset) { await api('POST', '/auth/password-reset/confirm', { token: this.resetToken, newPassword: this.newPassword, ...factor }); this.newPassword = null; return this.open(S.pwdone); }
        return this.signedIn(await api('POST', '/auth/login/mfa', { mfaToken: this.mfaToken, ...factor }));
      }
    };
    run().catch((error) => {
      if (b === S.code) { this.petals(0, 6); this.setState({ code: '' }); }
      if (b === S.newpw && error.status === 400) return this.open(S.expired, { reset: true });
      this.fail(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.', b === S.code ? 'code' : b === S.signin ? 'password' : '', b === S.code ? 'code' : undefined);
    });
  }

  screen() {
    const v = super.screen(), s = this.state, b = s.beat;
    if (b === S.sent || b === S.resetSent) Object.assign(v, { go: 'Back to sign in', act: () => this.open(S.signin) });
    if (b === S.expired) Object.assign(v, { act: () => { if (!s.email.trim()) return this.open(s.reset ? S.forgot : S.signin); this.resend(s.reset); this.open(s.reset ? S.resetSent : S.sent, { resends: s.resends + 1 }); } });
    if (b === S.inside) Object.assign(v, { second: 'Do this later', on: () => this.ask('home') });
    return v;
  }

  resend(reset) {
    const email = this.state.email.trim();
    api('POST', reset ? '/auth/password-reset/request' : '/auth/resend-verification', { email }).catch((error) => this.setState({ said: error.message }));
  }

  renderVals() {
    const v = super.renderVals(), s = this.state, b = s.beat;
    return {
      ...v,
      ...(NO_EMAIL ? { hasForgot: false } : {}),
      google: () => this.google(),
      resend: () => { if (s.wait > 0 || s.resends >= 3) return; this.resend(b === S.resetSent); this.setState({ resends: s.resends + 1, said: 'Sent. Look in spam too.' }); this.cool(); if (this.lotus) this.lotus.burstAt = this.lotus.t; },
      // "Skip" passes over one question; only "Play again" goes back to the start and signs her out (before the token is dropped, or the server would refuse it)
      skip: () => { if (b > 5 && v.skipLabel === 'Play again') { this.saved = null; this.server = null; api('POST', '/auth/logout').catch(() => {}); setAccessToken(null); } v.skip(); },
    };
  }

  // the phone's own account picker, or Google's page on the website; Google's token goes to the backend, which checks it
  async google() {
    if (this.state.busy) return;
    const say = (err) => this.setState({ busy: false, via: '', err, bad: '' });
    this.setState({ busy: true, via: 'google', err: '', bad: '' });
    try {
      const { clientId } = await api('GET', '/auth/google/client');
      if (!clientId) return say('Google sign-in isn’t set up yet. Use your email.');
      if (!Capacitor.isNativePlatform()) return window.top.location.assign(toGoogle(clientId, window.location.origin, window.sessionStorage));
      await GoogleSignIn.initialize({ clientId });
      await this.withGoogle((await GoogleSignIn.signIn()).idToken);
    } catch (error) {
      if (error.code === ErrorCode.SignInCanceled) return say('');
      say(error.status ? error.message : error.code === ErrorCode.NoCredentialAvailable ? 'No Google account is on this phone.' : 'Google sign-in didn’t work. Try again, or use your email.');
    }
  }

  async withGoogle(idToken) {
    const result = await api('POST', '/auth/google', { idToken });
    if (result.mfaRequired) { this.mfaToken = result.mfaToken; return this.open(S.code, { reset: false }); }
    await this.signedIn(result);
  }

  async backFromGoogle() {
    const back = fromGoogle(window.location.hash, window.sessionStorage);
    window.history.replaceState(null, '', '/'); // the token does not stay in the address bar
    this.open(S.signin, back.idToken ? { busy: true, via: 'back' } : { err: back.cancelled ? '' : 'Google sign-in didn’t work. Try again, or use your email.' });
    if (!back.idToken) return;
    try { await this.withGoogle(back.idToken); } catch (error) { this.setState({ busy: false, via: '', bad: '', err: error.status ? error.message : 'Google sign-in didn’t work. Try again, or use your email.' }); }
  }

  // ---- onboarding
  ask(k, extra) {
    super.ask(k, extra);
    if (k === 'home') this.work = this.save({ ...this.state, ...extra });
  }

  async save(s) {
    if (!this.userId) return;
    const failed = [], tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const step = async (name, work) => { try { await work(); } catch (error) { if (error.status !== 409) failed.push(name); } };
    const create = async (path, body) => api('POST', path, body, await keyFor(this.userId, path, JSON.stringify(body)));
    this.setState({ saving: 'Saving…' });
    const where = s.where, w = WHERE.find((x) => x.k === where);
    const born = s.yy.length === 4 && s.mm && s.dd ? `${s.yy}-${s.mm.padStart(2, '0')}-${s.dd.padStart(2, '0')}` : null;
    if (s.nm.trim() || born) await step('your name', async () => {
      const current = await orNull(api('GET', '/health/profile/me'));
      await api('PUT', '/health/profile/me', { ...(s.nm.trim() ? { displayName: s.nm.trim() } : {}), ...(born ? { dateOfBirth: born } : {}), ...(current ? { expectedRevision: current.revision } : {}) });
    });
    await step('your preferences', async () => {
      const current = await api('GET', '/health/profile/me/preferences');
      await api('PATCH', '/health/profile/me/preferences', { expectedVersion: current.version, timeZone: tz, ...(s.detail ? { explanationDetail: s.detail === 'Briefly' ? 'BRIEF' : 'DETAILED' } : {}), ...(s.input ? { interactionMode: s.input === 'Talking' ? 'VOICE' : 'TEXT' } : {}) });
    });
    const chosen = Object.entries(PURPOSES).filter(([id]) => s.allow[id]).flatMap(([, keys]) => keys);
    if (chosen.length) await step('your permissions', async () => {
      const policies = rows(await api('GET', '/consent/policies'));
      const mine = rows(await api('GET', '/consent/me'));
      for (const key of chosen) {
        const policy = policies.find((p) => p.purposeKey === key);
        if (!policy) throw new Error('no policy');
        if (!mine.some((c) => c.policyId === policy.id && !c.withdrawnAt)) await api('POST', '/consent/grant', { policyId: policy.id, accepted: true });
      }
    });
    if (s.last && ['tracking', 'trying', 'mother', 'none', ''].includes(where)) await step('your period date', () => create('/health/cycles', { periodStart: s.last }));
    if (s.lenSet) await step('your cycle length', async () => {
      const current = await orNull(api('GET', '/health/profile/me/reproductive-history'));
      await api('PUT', '/health/profile/me/reproductive-history', { usualCycleLengthDays: s.len, ...(current?.revision ? { expectedRevision: current.revision } : {}) });
    });
    let pregnancy = null;
    if (where === 'pregnant') await step('your pregnancy', async () => {
      pregnancy = await create('/health/profile/me/pregnancies', { status: 'ONGOING' });
      if (s.due) {
        const lastPeriod = s.dueBy === 'last';
        await create(`/health/pregnancy/${pregnancy.id}/dating`, { basis: lastPeriod ? 'LAST_PERIOD' : 'CLINICIAN_DUE_DATE', basisDate: lastPeriod ? iso(plus(from(s.due), -280)) : s.due });
      }
    });
    if (where === 'birth' && s.born) await step('your baby’s birth', async () => {
      pregnancy = await create('/health/profile/me/pregnancies', { status: 'ENDED', outcome: 'LIVE_BIRTH', endedOn: { value: s.born, precision: 'DAY' } });
    });
    if (w && STAGE[where]) await step('your life stage', () => create('/life-stage/transitions', { stage: STAGE[where], ...(pregnancy ? { supportingRecord: { kind: 'PREGNANCY', id: pregnancy.id } } : {}) }));
    for (const i of s.living) {
      const status = s.sure[i] === 'Yes' ? 'ACTIVE' : s.sure[i] === 'Being checked' ? 'UNDER_INVESTIGATION' : null;
      // without her word that it is confirmed or being looked into, no condition is recorded
      if (status) await step(LIVING[i][0], () => create('/health/conditions', { name: LIVING[i][0], status }));
    }
    for (const i of s.goals) await step('a goal', () => create('/health/profile/me/goals', { goalKey: GOAL_KEYS[i] }));
    if (s.remind && s.remind !== 'Never') await step('your reminder', () => create('/check-in-schedules', { kind: 'WELLBEING', frequency: s.remind.toUpperCase(), timeOfDay: s.at === 'Morning' ? '09:00' : '19:00', timezone: tz, ...(s.remind === 'Weekly' ? { daysOfWeek: [new Date().getDay() || 7] } : {}) }));
    const answered = Object.keys(s.asked || {}).length > 0;
    await step('your setup', async () => {
      const state = await api('GET', '/onboarding/me');
      const journeys = [
        ...(['tracking', 'trying'].includes(where) || s.last ? [{ key: 'cycle-tracking', state: 'ENABLED' }] : []),
        ...(where === 'pregnant' ? [{ key: 'pregnancy', state: 'ENABLED' }] : []),
        ...(where === 'trying' ? [{ key: 'fertility', state: 'INTERESTED' }] : []),
        ...(['peri', 'meno'].includes(where) ? [{ key: 'menopause', state: 'INTERESTED' }] : []),
        ...(s.living.includes(0) ? [{ key: 'pcos', state: 'INTERESTED' }] : []),
        ...(s.living.includes(2) ? [{ key: 'migraine', state: 'INTERESTED' }] : []),
        ...(s.goals.includes(2) || s.living.length ? [{ key: 'records-only', state: 'ENABLED' }] : []),
      ];
      if (journeys.length) await api('PUT', '/onboarding/me/journeys', { journeys, expectedVersion: state.version });
      await api('POST', answered ? '/onboarding/me/complete' : '/onboarding/me/skip');
    });
    await this.estimates();
    this.saved = failed.length ? `Couldn’t save ${failed.join(', ')}. The rest is saved.` : 'Saved to your account.';
    this.setState({ saving: this.saved });
  }

  async estimates() {
    const read = (path) => api('GET', path).catch(() => null);
    const [first, phase] = await Promise.all([read('/health/cycle-predictions/first-estimate'), read('/health/cycle-predictions/phase-estimate')]);
    this.server = { first, phase };
    this.forceUpdate();
  }

  // the server's estimate replaces the on-screen guess once her answers are saved
  cardsFor() {
    const cards = super.cardsFor(), s = this.state, server = this.server;
    const i = cards.findIndex((c) => c.name.endsWith('of your cycle'));
    if (i < 0) return cards;
    const first = server?.first, phase = server?.phase;
    let why = 'Add how you feel today in one tap.';
    if (s.allow.predict && first?.window) why = `${PHASE_LINE[phase?.today] ? PHASE_LINE[phase.today] + ' ' : ''}Next period around ${say(from(first.window.from))} to ${say(from(first.window.to))}, as an estimate.`;
    else if (s.allow.predict && first && first.status !== 'ESTIMATE') why = first.message;
    cards[i] = { name: cards[i].name, why };
    return cards;
  }

  obView() {
    const v = super.obView();
    if (this.at() !== 'home') return v;
    return { ...v, reply: this.state.saving || this.saved || v.reply, obNext: () => { v.obNext(); this.toDay(); } };
  }

  // her answers are saved first; if some could not be, she reads that before moving on
  async toDay() {
    if (this.leaving) return;
    this.leaving = true;
    const early = !this.saved;
    await Promise.all([this.work, new Promise((done) => setTimeout(done, 700))]);
    this.leaving = false;
    if (!(early && this.saved?.startsWith('Couldn’t'))) this.props.onDay();
  }
}
