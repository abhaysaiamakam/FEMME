'use client';
import React from 'react';
import FlowView from './FlowView.jsx';
import { ITEMS, GROUPS, her, STAGES, S, O, WHERE, yearsOf, unit, stagesFor, PHASES, phaseAt, LIKELY, LIVING, GOALS, SHORT, SINCE, MONTHS, iso, from, today, gap, plus, say, many, hear, Lotus, FRESH } from '../lib/scene.js';

export default class FemmeFlow extends React.Component {
  render() { return <FlowView v={this.renderVals()} />; }
  constructor(props) {
    super(props);
    this.state = { group: 0, beat: 0, hint: 'There’s a light inside, waiting for you.', pick: -1, stage: 0, sound: false, email: '', pw: '', code: '', show: false, err: '', bad: '', busy: false, via: '', spare: false, reset: false, wait: 0, resends: 0, said: '', ...FRESH };
    this.canvasRef = { current: null }; this.labelsRef = { current: null }; this.arcRef = { current: null }; this.dayRef = { current: null }; this.dotsRef = { current: null }; this.chipsRef = { current: null }; this.formRef = { current: null }; this.noteRef = { current: null }; this.obRef = { current: null }; this.titleRef = { current: null };
  }
  componentDidMount() {
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    try { this.lotus = new Lotus(this.canvasRef.current); } catch (e) { console.error(e); return; }
    this.lotus.onBeat = (h) => { if (h > .02) { this.thump(h); if (navigator.vibrate) navigator.vibrate(12 + h * 20); } };
    for (let i = 0; i < 60; i++) this.lotus.step(1 / 30, true);
    this.lotus.draw(); // a finished first picture, even where animation is paused
    this.lotus.load('/figure.bin');
    this.last = 0; const loop = (now) => { this.raf = requestAnimationFrame(loop); this.frame(now); }; this.raf = requestAnimationFrame(loop);
  }
  componentWillUnmount() { cancelAnimationFrame(this.raf); clearTimeout(this.job); clearInterval(this.tick); if (this.audio) this.audio.close(); }
  frame(now) {
    if (document.hidden) return; const l = this.lotus, calm = this.mq.matches;
    // a lighter tier also paces itself: 30 pictures a second, and 12 behind forms, so touch and typing stay quick
    if (l.tier && now - this.last < (this.state.beat > 5 ? 80 : 30)) return;
    const gap = now - this.last, dt = Math.min(l.tier ? .12 : .05, gap / 1000 || .016); this.last = now;
    // under about 22 pictures a second over a second and a half: step down a tier (pauses and stalls don't count)
    if (this.state.beat <= 5 && l.t > 1 && gap < 600) {
      this.spent = (this.spent || 0) + gap; this.shown = (this.shown || 0) + 1;
      if (this.spent > 1500) { if (this.spent / this.shown > 45) l.lighten(); this.spent = this.shown = 0; }
    }
    if (!l.made && !l.loading) l.prepare(6);
    l.step(dt, calm); l.draw();
    if (l.beat === 2 && this.tour && !calm && now > this.tour) { this.tour = now + 3400; this.setGroup((l.group + 1) % GROUPS.length); }
    if (l.beat === 0 && l.hold >= 1) this.bloom();
    if (l.beat === 3 && this.auto && !calm) { const s = Math.min(5, l.stage + dt * .42); l.stage = s; if (s >= 5) this.auto = false; if (now - (this.told || 0) > 60) { this.told = now; this.setState({ stage: s }); } }
    if (this.arcRef.current) this.arcRef.current.setAttribute('stroke-dashoffset', String(308 * (1 - l.hold)));
    if (this.dayRef.current) this.dayRef.current.textContent = 'Day ' + (Math.floor(l.day) + 1);
    if (this.labelsRef.current) l.labels(this.labelsRef.current.querySelectorAll('button'));
  }
  setGroup(g) { if (this.lotus) { this.lotus.group = g; this.lotus.pick = -1; } this.setState({ group: g, pick: -1 });
    const c = this.chipsRef.current, b = c && c.querySelectorAll('button')[g]; if (b) c.scrollTo({ left: Math.max(0, b.offsetLeft - 100), behavior: this.mq && this.mq.matches ? 'auto' : 'smooth' }); }
  go(beat) {
    const l = this.lotus; if (l) { l.beat = beat; l.pick = -1; l.pulse(beat === 1 ? 0 : .12); if (beat === 0) { l.hold = 0; l.holding = false; l.burstAt = -1; } if (beat === 2) { l.group = 0; this.tour = performance.now() + 5200; } if (beat === 3) { l.stage = 0; this.auto = !this.mq.matches; } }
    this.setState({ beat, pick: -1, group: 0, stage: 0 }); this.chord(beat);
  }
  // ---- account screens. Nothing typed here is sent or kept: the answers below stand in for the server's
  open(beat, extra) {
    clearTimeout(this.job); clearInterval(this.tick);
    const l = this.lotus; if (l) { l.beat = beat; l.pick = -1; l.fill = 0; l.pulse(.10); if (l.burstAt < 0) l.burstAt = l.t - 99; if (beat === S.sent || beat === S.resetSent) l.burstAt = l.t; }
    this.setState({ beat, code: '', show: false, err: '', bad: '', busy: false, via: '', spare: false, said: '', wait: 0, pw: '', ...extra }); this.chord(beat);
    if (beat === S.sent || beat === S.resetSent) this.cool();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const box = [this.formRef, this.obRef, this.noteRef].map((x) => x.current).find((x) => x && x.isConnected);
      if (box && box.animate && !(this.mq && this.mq.matches)) [...box.children].forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 120 + i * 55, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }));
      if (this.titleRef.current) this.titleRef.current.focus({ preventScroll: true });
    }));
  }
  cool() { clearInterval(this.tick); this.setState({ wait: 30 }); this.tick = setInterval(() => { const w = this.state.wait - 1; this.setState({ wait: w }); if (w <= 0) clearInterval(this.tick); }, 1000); }
  fail(err, bad, focus) { this.setState({ err, bad: bad || '', busy: false }); if (navigator.vibrate) navigator.vibrate([18, 60, 18]); const f = this.formRef.current && this.formRef.current.querySelector('#acct-' + (focus || bad)); if (f) f.focus({ preventScroll: true }); }
  petals(n, of) { const l = this.lotus; if (!l) return; const f = Math.min(1, n / of), was = l.fill || 0; l.fill = f; if (f > was) { l.pulse(f >= 1 ? .5 : .05); if (navigator.vibrate) navigator.vibrate(f >= 1 ? [20, 30, 50] : 8); } }
  submit() {
    const s = this.state, b = s.beat, who = s.email.trim().toLowerCase(), is = (n) => who.startsWith(n + '@'); if (s.busy) return;
    if ((b === S.create || b === S.signin || b === S.forgot) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(who)) return this.fail(who ? 'That email doesn’t look complete. It should be like name@example.com.' : 'Enter your email.', 'email');
    if (b === S.create || b === S.newpw) { if (s.pw.length < 12) return this.fail(s.pw ? `Use 12 characters or more. You have ${s.pw.length}.` : 'Choose a password.', 'password'); }
    if (b === S.signin && !s.pw) return this.fail('Enter your password.', 'password');
    if (b === S.code && (s.spare ? s.code.trim().length < 10 : s.code.length < 6)) return this.fail(s.spare ? 'Enter one of the recovery codes you saved.' : 'Enter all 6 digits.', 'code');
    this.setState({ busy: true, err: '', bad: '' });
    this.job = setTimeout(() => {
      if (b === S.create) return this.open(S.sent, { resends: 0 });
      if (b === S.forgot) return this.open(S.resetSent, { resends: 0 });
      if (b === S.newpw) return is('two') ? this.open(S.code, { reset: true }) : this.open(S.pwdone);
      if (b === S.signin) {
        if (is('wait')) return this.fail('Too many tries. Wait 15 minutes, then try again.');
        if (s.pw.length < 12 || s.pw === 'wrongpassword') return this.fail('That email and password don’t match. Check both and try again.', 'password');
        if (is('new')) return this.open(S.sent, { resends: 0, said: 'Confirm your email first, then sign in.' });
        if (is('locked')) return this.fail('This account is locked to keep it safe. Reset your password to open it again.');
        if (is('two')) { this.tries = 0; return this.open(S.code, { reset: false }); }
        return this.open(S.inside);
      }
      if (b === S.code) {
        if (s.code === '000000') { if ((this.tries = (this.tries || 0) + 1) >= 5) { this.tries = 0; this.open(s.reset ? S.newpw : S.signin); return this.setState({ err: s.reset ? 'Too many wrong codes. Wait a few minutes, then try again.' : 'Too many wrong codes. Sign in again.' }); } this.petals(0, 6); this.setState({ code: '' }); return this.fail('That code isn’t right. Try the newest one in your app.', 'code'); }
        return this.open(s.reset ? S.pwdone : S.inside);
      }
    }, 650);
  }
  screen() {
    const s = this.state, b = s.beat, who = s.email.trim() || 'your email', left = 12 - s.pw.length;
    const petal = !s.pw ? 'Each character opens a petal. Use 12 or more.' : left > 0 ? `${left} more ${left === 1 ? 'character' : 'characters'}.` : 'Open. That’s long enough.';
    switch (b) {
      case S.create: return { form: 1, title: 'Create your account', email: 1, pw: 'Password', hint: petal, go: 'Create my account', doing: 'One moment', back: () => this.go(5), second: 'I already have an account', on: () => this.open(S.signin) };
      case S.signin: return { form: 1, title: 'Welcome back', email: 1, pw: 'Password', forgot: 1, go: 'Sign in', doing: 'Signing in', back: () => this.go(5), second: 'Create an account', on: () => this.open(S.create) };
      case S.code: return { form: 1, title: s.spare ? 'Use a recovery code' : 'Enter your code', body: s.spare ? 'Each one works once.' : 'It’s in your authenticator app.', code: 1, go: s.reset ? 'Reset my password' : 'Sign in', doing: 'Checking', back: () => this.open(s.reset ? S.newpw : S.signin), second: s.spare ? 'Use my authenticator app' : 'Use a recovery code', on: () => { this.petals(0, 6); this.setState({ spare: !s.spare, code: '', err: '', bad: '' }); } };
      case S.forgot: return { form: 1, title: 'Reset your password', body: 'We’ll email you a link to choose a new one.', email: 1, go: 'Send the link', doing: 'Sending', back: () => this.open(S.signin), second: 'Back to sign in', on: () => this.open(S.signin) };
      case S.newpw: return { form: 1, title: 'Choose a new password', pw: 'New password', hint: petal, body: 'You’ll be signed out on every device.', go: 'Save my password', doing: 'Saving', back: () => this.open(S.signin), second: 'Cancel', on: () => this.open(S.signin) };
      case S.sent: return { title: 'Check your email', body: `If ${who} can be used, we’ve sent it a link. It works for 30 minutes.`, go: 'Open my email', act: () => this.open(who.toLowerCase().startsWith('late@') ? S.expired : S.confirmed, { reset: false }), resend: 1, back: () => this.open(S.create), second: 'Use a different email', on: () => this.open(S.create) };
      case S.resetSent: return { title: 'Check your email', body: `If ${who} has an account, we’ve sent it a link. It works once, for 30 minutes.`, go: 'Open my email', act: () => this.open(who.toLowerCase().startsWith('late@') ? S.expired : S.newpw, { reset: true }), resend: 1, back: () => this.open(S.forgot), second: 'Use a different email', on: () => this.open(S.forgot) };
      case S.expired: return { title: 'This link has closed', body: 'It’s too old, or it’s been used already. We can send a new one.', go: 'Send a new link', act: () => { this.setState({ email: s.email.replace(/^late@/i, 'me@') }); this.open(s.reset ? S.resetSent : S.sent, { resends: s.resends + 1 }); }, second: 'Back to sign in', on: () => this.open(S.signin) };
      case S.confirmed: return { title: 'Your email is confirmed', body: 'Sign in and FEMME is yours.', go: 'Sign in', act: () => this.open(S.signin) };
      case S.pwdone: return { title: 'Your new password is set', body: 'You’ve been signed out everywhere. Sign in with the new one.', go: 'Sign in', act: () => this.open(S.signin) };
      case S.inside: return { title: 'Good to see you', body: 'A few quick questions and FEMME fits you. Skip any of them.', go: 'Let’s begin', act: () => this.ask('name'), second: 'Do this later', on: () => this.ask('home') };
    }
    return {};
  }
  // ---- getting to know her
  path() { const w = WHERE.find((x) => x.k === this.state.where), known = this.state.living.length > 0; return ['name', 'stage', ...(w ? w.ask : []), 'living', ...(known ? ['sure'] : []), 'goals', 'how', 'allow', 'home']; }
  at() { return Object.keys(O).find((k) => O[k] === this.state.beat); }
  ask(k, extra) { this.dress({ ...this.state, ...extra }); this.open(O[k], { month: null, ...extra }); if (k === 'allow') this.petals(Object.values(this.state.allow).filter(Boolean).length, this.gates().length); }
  // her answers, shown on the lake and on her
  dress(s) {
    const l = this.lotus; if (!l) return; const w = WHERE.find((x) => x.k === s.where); const a = yearsOf(s);
    l.mine = a != null && a < 16 ? 0 : a >= 60 && (!w || w.life === 1) ? 5 : w ? w.life : 1; l.moon = !!w && w.k === 'meno'; l.lit = s.living;
    l.gray = a == null ? w && w.silver || 0 : Math.max(unit((a - 42) / 28), w && w.k === 'meno' ? .35 : 0);
    l.yng = a == null ? 0 : unit((18 - a) / 7); l.aged = a == null ? l.moon ? .6 : 0 : unit((a - 38) / 34); l.hgt = a == null ? 1 : a < 16 ? .80 + .27 * unit((a - 5) / 10) : 1 - .04 * l.aged;
    l.grown = [s.nm, s.where && s.where !== 'none', s.last || s.due || s.born || s.since, s.living.length || s.other, s.goals.length, s.detail || s.input || s.remind].filter(Boolean).length; if (s.beat === O.home) l.grown = 6;
    l.fixDay = s.last ? Math.min(27, gap(from(s.last), today()) % (s.len || 28)) : null;
  }
  put(change) { const l = this.lotus; this.setState({ err: '', ...change }); this.dress({ ...this.state, ...change }); if (l) l.pulse(.10); if (navigator.vibrate) navigator.vibrate(10); if (this.state.sound && this.audio) this.note([392, 440, 523, 587, 659][Math.floor(Math.random() * 5)], 0, 1.6, .05); }
  gates() {
    const s = this.state, cyc = !['pregnant', 'birth', 'meno', 'ended', 'notyet'].includes(s.where);
    return [...(cyc ? [['predict', 'Estimate my phase and next period', 'From the dates you add. Never certain.']] : []), ['links', 'Look for patterns', 'Like headaches before a period. Not a diagnosis.'], ['ai', 'Let FEMME AI use my records', 'So it can answer about you.'], ['docs', 'Read reports I upload', 'You check every value before it’s saved.']];
  }
  onward(skip) {
    const s = this.state, k = this.at(), miss = (reply) => this.setState({ err: reply });
    if (k === 'say') { const got = hear(s.heard).filter((h) => !s.drop.includes(h.id)); if (!got.length) return miss('Nothing picked up yet. Tell me a little more, or go back and tap instead.'); const x = { asked: { ...s.asked }, living: [...s.living], goals: [...s.goals] }; got.forEach((h) => { if (h.set) Object.assign(x, h.set); if (h.living != null && !x.living.includes(h.living)) x.living.push(h.living); if (h.goal != null && !x.goals.includes(h.goal)) x.goals.push(h.goal); if (h.id === 'where') x.asked.stage = 1; if (h.id === 'last') x.asked.last = 1; if (h.id === 'len') x.asked.length = 1; if (h.id === 'due') x.asked.due = 1; if (h.living != null) x.asked.living = 1; });
      x.told = { ...x.asked }; Object.assign(this.state, x); this.setState(x); const nx = this.path().slice(1).find((q) => !x.asked[q]); return this.ask(nx, x); }
    if (!skip) {
      if (k === 'name' && (s.dd || s.mm || s.yy)) { const d = new Date(+s.yy, +s.mm - 1, +s.dd); if (s.yy.length !== 4 || +s.yy < 1900 || d > today() || d.getMonth() !== +s.mm - 1 || d.getDate() !== +s.dd) return miss('That date doesn’t look right. Try it like 14, 08, 1997.'); }
      if (k === 'stage' && !s.where) return miss('Choose one, or tap Skip.');
      if (['last', 'due', 'born'].includes(k) && !s[k]) return miss('Choose a day, or tap Skip.');
      if (k === 'since' && !s.since) return miss('Choose one, or tap Skip.');
      if (k === 'living' && !s.living.length && !s.other && !s.noneLiving) return miss('Choose any that fit, or tap Skip.');
      if (k === 'goals' && !s.goals.length) return miss('Choose at least one, or tap Skip.');
    }
    const clear = skip ? { name: { nm: '', dd: '', mm: '', yy: '' }, stage: { where: '' }, last: { last: '' }, due: { due: '' }, born: { born: '' }, since: { since: '' }, living: { living: [], other: false, noneLiving: false, sure: {} }, sure: { sure: {} }, length: { lenSet: false }, goals: { goals: [] }, how: { detail: '', input: '', remind: '' }, allow: { allow: {} } }[k] : k === 'length' ? { lenSet: true } : {};
    const x = { ...clear, asked: { ...s.asked, [k]: 1 } }; Object.assign(this.state, x); this.setState(x); const way = this.path(); this.ask(way.slice(way.indexOf(k) + 1).find((q) => !(s.told || {})[q]) || 'home', x);
  }
  backward() { const k = this.at(); if (k === 'say') return this.ask('stage'); const way = this.path(), i = way.indexOf(k); if (i <= 0) return this.open(S.inside); this.ask(way[i - 1]); }
  cal(k) {
    const s = this.state, T = today(), ahead = k === 'due' && s.dueBy === 'due', lo = ahead ? T : plus(T, k === 'due' ? -290 : k === 'born' ? -730 : -365), hi = ahead ? plus(T, 280) : T;
    const val = k === 'due' && s.due && !ahead ? iso(plus(from(s.due), -280)) : s[k], seen = val ? from(val) : T, m = s.month || [seen.getFullYear(), seen.getMonth()], first = new Date(m[0], m[1], 1), lead = (first.getDay() + 6) % 7, n = new Date(m[0], m[1] + 1, 0).getDate();
    const okPrev = first > lo, okNext = new Date(m[0], m[1] + 1, 1) <= hi, step = (d) => { const x = new Date(m[0], m[1] + d, 1); this.setState({ month: [x.getFullYear(), x.getMonth()] }); };
    return { monthName: `${MONTHS[m[1]]} ${m[0]}`, noPrev: !okPrev, noNext: !okNext, prevDim: okPrev ? 1 : .3, nextDim: okNext ? 1 : .3, prevMonth: () => okPrev && step(-1), nextMonth: () => okNext && step(1),
      days: Array.from({ length: lead + n }, (_, i) => { const d = new Date(m[0], m[1], i - lead + 1), v = iso(d), off = d < lo || d > hi, on = i >= lead && v === val, now = v === iso(T), at = k === 'last' && this.phase(s) ? phaseAt(gap(from(s.last), d) + 1, s.len) : -1; return { dot: i >= lead && at >= 0 && !on ? PHASES[at][1] : 'transparent', n: i < lead ? '' : d.getDate(), full: `${say(d)} ${d.getFullYear()}`, show: i < lead ? 'hidden' : 'visible', on, off, bg: on ? 'var(--o-btn)' : 'transparent', fg: on ? 'var(--o-onbtn)' : off ? 'var(--o-off)' : 'var(--o-ink)', ring: now && !on ? '1.5px solid var(--o-acc)' : '1.5px solid transparent', pick: () => { if (!off && i >= lead) this.put({ [k]: k === 'due' && !ahead ? iso(plus(d, 280)) : v }); } }; }) };
  }
  phase(s) {
    if (!s.last || !['tracking', 'trying', 'none', ''].includes(s.where)) return null; const n = gap(from(s.last), today()) + 1; if (n > 60) return null; const k = phaseAt(n, s.len), a = yearsOf(s);
    return { n, k, line: n > s.len + 10 ? 'That’s a while ago, so FEMME won’t guess your phase.' : k < 0 ? 'Your next period might be close, or a little late.' : LIKELY[k], note: a != null && a < 18 ? 'Only a guess. Cycles vary a lot in the first years.' : `A guess from a ${s.len}-day cycle, not birth control.` };
  }
  weeks(due) { const g = 280 - gap(today(), from(due)); return g < 0 ? '' : `${many(Math.floor(g / 7), 'week')}${g % 7 ? ` and ${many(g % 7, 'day')}` : ''}`; }
  age(b) { const n = gap(from(b), today()); return n < 14 ? many(n, 'day') : n < 91 ? many(Math.floor(n / 7), 'week') : many(Math.floor(n / 30.4), 'month'); }
  cardsFor() {
    const s = this.state, out = [], T = today(), a = s.allow;
    if (s.last) { const n = gap(from(s.last), T) + 1, next = plus(from(s.last), s.len); out.push(n > 60 ? { name: `Last period, ${say(from(s.last))}`, why: 'Add the next one whenever it comes.' } : { name: `Day ${n} of your cycle`, why: a.predict && s.lenSet && next > T ? `${this.phase(s) ? this.phase(s).line + ' ' : ''}Next period around ${say(next)}, as an estimate.` : 'Add how you feel today in one tap.' }); }
    if (s.where === 'pregnant') out.push(s.due ? { name: `${this.weeks(s.due)} pregnant`, why: `Due around ${say(from(s.due))}. Appointments, scans and movements in one place.` } : { name: 'Your pregnancy', why: 'Appointments, scans and movements in one place.' });
    if (s.where === 'birth') out.push({ name: s.born ? `Your baby is ${this.age(s.born)} old` : 'You and your baby', why: 'Your recovery and your baby’s feeds.' });
    if (s.where === 'peri' || s.where === 'meno') out.push({ name: s.where === 'peri' ? 'Perimenopause' : 'Menopause', why: 'Hot flushes, sleep and mood, and how they change.' });
    s.living.slice(0, out.length ? 2 : 3).forEach((i) => out.push({ name: LIVING[i][0], why: s.sure[i] === 'Yes' ? LIVING[i][2] : s.sure[i] === 'Being checked' ? `Noted as being checked. ${LIVING[i][2]}.` : `${LIVING[i][2]}. Not confirmed.` }));
    if (s.goals.length && out.length < 3) out.push({ name: GOALS[s.goals[0]], why: 'You asked for this, so it stays near the top.' });
    if (!out.length) out.push({ name: 'How are you today?', why: 'Add a mood, a symptom or a period. FEMME shapes itself as you go.' });
    return out;
  }
  obView() {
    const s = this.state, k = this.at(), nm = s.nm.trim().split(/\s+/)[0], sel = (on) => ({ on, bg: on ? 'var(--o-btn)' : 'var(--o-fill)', fg: on ? 'var(--o-onbtn)' : 'var(--o-ink)' }), chip = (name, on, pick) => ({ name, ...sel(on), pick }), flip = (a, x) => a.includes(x) ? a.filter((y) => y !== x) : [...a, x];
    const typed = (t) => (e) => { const v = t === 'nm' ? e.target.value : e.target.value.replace(/\D/g, ''); if (v !== e.target.value) e.target.value = v; this.setState({ [t]: v, err: '' }); this.dress({ ...s, [t]: v }); };
    const v = { title: '', body: '', go: 'Continue', top: 'auto', reply: '' }, way = this.path(), i = way.indexOf(k === 'say' ? 'stage' : k);
    if (k === 'name') Object.assign(v, { title: 'What should we call you?', body: 'Both are optional.', top: '256px', typing: 1 });
    if (k === 'say') { const got = hear(s.heard); Object.assign(v, { title: 'Tell me about you', top: '256px', typing: 1, heard: got, chips: got.map((h) => chip(h.label, !s.drop.includes(h.id), () => this.setState({ drop: flip(s.drop, h.id) }))), go: 'That’s right' }); }
    if (k === 'stage') Object.assign(v, { title: nm ? `Where are you right now, ${nm}?` : 'Where are you right now?', chips: stagesFor(yearsOf(s), s.where).map((w) => chip(w.name, s.where === w.k, () => this.put({ where: w.k, asked: {} }))), second: 'Tell me in your own words', on: () => this.ask('say') });
    if (k === 'last') { const n = s.last ? gap(from(s.last), today()) + 1 : 0; Object.assign(v, { title: 'When did your last period start?', cal: 1, ph: this.phase(s), reply: !n ? 'A best guess is fine.' : n > 60 ? `That was ${many(Math.round(n / 30.4), 'month')} ago.` : `Today is day ${n}. ${(this.phase(s) || { line: s.where === 'mother' ? 'Cycles can take a while to settle after a baby.' : '' }).line}`, ...(s.where === 'mother' ? { second: 'It hasn’t come back yet', on: () => this.onward(true) } : {}) }); }
    if (k === 'length') Object.assign(v, { title: 'How long is your cycle?', body: 'From the first day of one period to the first day of the next.', reply: this.phase(s) ? `Day ${this.phase(s).n}. ${this.phase(s).line}` : 'A guess is fine. FEMME learns your real one.', ph: this.phase(s) });
    if (k === 'due') Object.assign(v, { title: s.dueBy === 'due' ? 'When is your baby due?' : 'When did your last period start?', cal: 1, reply: s.due ? (this.weeks(s.due) ? `That makes you ${this.weeks(s.due)}.` : 'That date is too far ahead.') : 'Your doctor’s date is best.', second: s.dueBy === 'due' ? 'I don’t know my due date' : 'I know my due date', on: () => this.setState({ dueBy: s.dueBy === 'due' ? 'last' : 'due', due: '', month: null, err: '' }) });
    if (k === 'born') Object.assign(v, { title: 'When was your baby born?', cal: 1, reply: s.born ? (gap(from(s.born), today()) ? `${this.age(s.born)} old.` : 'Today. Congratulations.') : 'We’ll follow your recovery from here.' });
    if (k === 'since') Object.assign(v, { title: 'When was your last period?', body: 'Roughly is fine.', chips: SINCE.map((n) => chip(n, s.since === n, () => this.put({ since: n }))) });
    if (k === 'ended') Object.assign(v, { title: nm ? `Thank you for telling us, ${nm}` : 'Thank you for telling us', body: 'There’s nothing to fill in. FEMME will go at your pace, and you can add or say more whenever you want to.' });
    if (k === 'living') Object.assign(v, { title: 'Are you living with any of these?', body: 'Choose all that fit.', chips: [...LIVING.map((c, j) => chip(c[0], s.living.includes(j), () => this.put({ living: flip(s.living, j), noneLiving: false }))), chip('Something else', s.other, () => this.put({ other: !s.other, noneLiving: false })), chip('None', s.noneLiving, () => this.put({ noneLiving: !s.noneLiving, living: [], other: false, sure: {} }))] });
    if (k === 'sure') Object.assign(v, { title: 'Has a doctor confirmed it?', body: 'FEMME never decides this for you.', top: '256px', rows: s.living.map((j) => ({ name: LIVING[j][0], opts: ['Yes', 'Being checked', 'Not sure'].map((n) => chip(n, s.sure[j] === n, () => this.put({ sure: { ...s.sure, [j]: n } }))) })) });
    if (k === 'goals') Object.assign(v, { title: 'What would help you most?', body: 'Choose as many as you like.', chips: GOALS.map((g, j) => [g, j]).filter(([, j]) => j !== 5 || !(['pregnant', 'ended', 'meno', 'birth', 'notyet'].includes(s.where) || (yearsOf(s) ?? 30) < 16 || yearsOf(s) >= 56)).map(([g, j]) => chip(SHORT[j], s.goals.includes(j), () => this.put({ goals: flip(s.goals, j) }))) });
    if (k === 'how') { const seg = (name, key, list) => ({ name, opts: list.map((n) => chip(n, s[key] === n, () => this.put({ [key]: n }))) }); Object.assign(v, { title: 'How should FEMME work for you?', rows: [seg('Explain things', 'detail', ['Briefly', 'In detail']), seg('Add things by', 'input', ['Tapping', 'Talking']), seg('Remind me', 'remind', ['Never', 'Daily', 'Weekly']), ...(s.remind && s.remind !== 'Never' ? [seg('In the', 'at', ['Morning', 'Evening'])] : [])], reply: s.remind && s.remind !== 'Never' ? 'Never between 10 pm and 7 am.' : '' }); }
    if (k === 'allow') { const G = this.gates(); Object.assign(v, { title: 'What may FEMME do?', body: 'Everything is off. Turn on what you want, and change it any time.', go: Object.values(s.allow).some(Boolean) ? 'Continue' : 'Keep it all off', gates: G.map(([id, name, why]) => { const on = !!s.allow[id]; return { name, why, on, track: on ? 'var(--o-btn)' : 'var(--o-track)', knob: on ? 'var(--o-onbtn)' : '#fff1e6', x: on ? '22px' : '0px', pick: () => { const allow = { ...s.allow, [id]: !on }; this.put({ allow }); this.petals(G.filter(([q]) => allow[q]).length, G.length); } }; }) }); }
    if (k === 'home') { const B = ['Medicines', 'Reports', 'Allergies'], on = this.gates().filter(([q]) => s.allow[q]).length; Object.assign(v, { title: nm ? `This is your FEMME, ${nm}` : 'This is your FEMME', go: 'Open my day', top: this.cardsFor().length < 3 ? '352px' : '276px', reply: 'x', cards: this.cardsFor(), bring: B.map((n) => { const x = (s.bring || []).includes(n); return { name: n, on: x, bg: x ? 'var(--o-btn)' : 'transparent', fg: x ? 'var(--o-onbtn)' : 'var(--o-strong)', pick: () => this.put({ bring: flip(s.bring || [], n) }) }; }), homeLine: (s.bring || []).length ? `We’ll start with your ${s.bring.join(' and ').toLowerCase()}.` : on ? `${many(on, 'permission')} on. Change them any time.` : 'Every permission is off until you turn it on.' }); }
    const dawn = k === 'home', err = s.err;
    return { isOb: true, isForm: false, isNote: false, obRef: this.obRef, obTop: v.top === 'auto' ? '96px' : v.top, obAlign: v.top === 'auto' ? 'flex-end' : 'flex-start', obGrow: v.top === 'auto' ? '0 0 0px' : '1 1 0px', obSize: dawn ? '28px' : '33px', ink: 'var(--o-ink)', soft: 'var(--o-soft)', title: v.title, body: v.body, hasBody: !!v.body,
      o_name: k === 'name', o_say: k === 'say', o_length: k === 'length', o_allow: k === 'allow', o_home: dawn, hasChips: !!v.chips, chips: v.chips || [], hasRows: !!v.rows, rows: v.rows || [], gates: v.gates || [], cards: v.cards || [], bring: v.bring || [], homeLine: v.homeLine || '',
      hasCal: !!v.cal, weekdays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((name) => ({ name })), ...(v.cal ? this.cal(k) : { days: [], prevMonth: () => {}, nextMonth: () => {}, monthName: '', noPrev: false, noNext: false, prevDim: 1, nextDim: 1 }),
      nm: s.nm, dd: s.dd, mm: s.mm, yy: s.yy, setName: typed('nm'), setDd: typed('dd'), setMm: typed('mm'), setYy: typed('yy'),
      sayHint: 'I have PCOS and migraines. My last period started 12 days ago.', heardText: s.heard, setHeard: (e) => this.setState({ heard: e.target.value, err: '' }), heardLine: !s.heard.trim() ? 'Type it, or use the mic on your keyboard.' : v.heard && v.heard.length ? 'Here’s what I heard. Tap anything that’s wrong.' : 'Listening for your stage, conditions and dates.',
      len: s.len, setLen: (e) => { const n = Number(e.target.value); this.setState({ len: n }); this.dress({ ...s, len: n }); }, lenDown: () => this.put({ len: Math.max(18, s.len - 1) }), lenUp: () => this.put({ len: Math.min(60, s.len + 1) }),
      hasPhase: !!v.ph, phaseNote: v.ph ? v.ph.note : '', phases: PHASES.map(([name, dot], j) => { const on = v.ph && v.ph.k === j; return { name, bg: on ? dot : 'transparent', fg: on ? '#3d0c1c' : 'var(--o-soft)', dot: on ? '#3d0c1c' : dot }; }),
      reply: err || (dawn ? v.homeLine : v.reply), replyMin: v.cal || k === 'how' ? '23px' : '0px', replyInk: err ? 'var(--o-err)' : 'var(--o-soft)', primary: v.go, obNext: () => dawn ? (this.lotus && (this.lotus.pulse(.6), this.lotus.burstAt = this.lotus.t), this.chord(S.inside)) : this.onward(false), pBg: 'var(--o-btn)', pFg: 'var(--o-onbtn)', hasSecond: !!v.second, secondLabel: v.second || '', second: () => v.on && v.on(),
      canBack: true, back: () => this.backward(), hasPips: !dawn, noPips: dawn, pips: way.slice(0, -1).map((_, j) => ({ w: j === i ? '20px' : '6px', c: j <= i ? 'var(--o-acc)' : 'var(--o-track)' })), pipName: `Question ${i + 1} of ${way.length - 1}`, soundShow: 'none', skipShow: 'block', skipLabel: dawn ? 'Play again' : 'Skip', ...(dawn || k === 'say' ? {} : { skip: () => this.onward(true) }), ...(k === 'say' ? { skipShow: 'none' } : {}) };
  }
  bloom() { const l = this.lotus; l.holding = false; l.open(); if (navigator.vibrate) navigator.vibrate([30, 40, 90]); this.go(1); }
  press(on) {
    const l = this.lotus; if (this.state.beat !== 0) return; if (!l) { if (on) this.go(1); return; }
    if (on && this.mq.matches) { l.hold = 1; this.bloom(); return; }
    if (on === l.holding) return; l.holding = on; if (on) l.nextBeat = l.t;
    this.setState({ hint: on ? 'Keep holding' : 'Almost. A little longer.' });
  }
  note(freq, at, len, vol, type) { const a = this.audio, o = a.createOscillator(), g = a.createGain(), t = a.currentTime + at; o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(.5, len * .25)); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + len + .05); return o; }
  thump(h) { if (!this.state.sound || !this.audio) return; const a = this.audio, o = a.createOscillator(), g = a.createGain(), t = a.currentTime; o.frequency.setValueAtTime(74 + h * 20, t); o.frequency.exponentialRampToValueAtTime(38, t + .16); g.gain.setValueAtTime(.35, t); g.gain.exponentialRampToValueAtTime(.0001, t + .3); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + .32); }
  chord(beat) { if (!this.state.sound || !this.audio || !beat) return; const root = [0, 196, 174.6, 220, 146.8, 196][beat] || (beat === S.inside || beat === S.confirmed ? 220 : 174.6); [1, 1.5, 2, 2.5, 3, 4].forEach((m, i) => this.note(root * m, i * (beat === 1 ? .09 : .14), 4.2, .07 / (1 + i * .45), i > 3 ? 'triangle' : 'sine')); }
  renderVals() {
    const s = this.state, b = s.beat, at = Math.round(s.stage), v = this.screen(), acct = b > 5, form = !!v.form, held = s.wait > 0 || s.resends >= 3;
    const start = (e) => { if (e.currentTarget.setPointerCapture) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {} } };
    return {
      canvasRef: this.canvasRef, labelsRef: this.labelsRef, arcRef: this.arcRef, dayRef: this.dayRef, dotsRef: this.dotsRef, chipsRef: this.chipsRef, formRef: this.formRef, noteRef: this.noteRef, titleRef: this.titleRef,
      skipShow: acct && b !== S.inside ? 'none' : 'block', isForm: form, isNote: acct && !form, introPointer: acct ? 'none' : 'auto', canBack: !!v.back, back: () => v.back && v.back(),
      title: v.title || '', body: v.body || '', hasBody: !!v.body, hasEmail: !!v.email, hasPw: !!v.pw, pwLabel: v.pw || '', hasCode: !!v.code, hasForgot: !!v.forgot,
      email: s.email, pw: s.pw, code: s.code, err: s.err, emailBad: s.bad === 'email', pwBad: s.bad === 'password', codeBad: s.bad === 'code',
      hint: v.hint || '', hasHint: !!v.hint && !s.err, busy: s.busy, hasGoogle: b === S.create || b === S.signin, googleLabel: s.via === 'back' ? 'Signing you in' : s.via ? 'Opening Google' : 'Continue with Google',
      google: () => { if (s.busy) return; this.setState({ busy: true, via: 'google', err: '', bad: '' }); this.job = setTimeout(() => this.open(S.inside), 900); },
      primary: s.busy && !s.via ? v.doing : v.go || '', hasPrimary: !!v.go, act: () => v.act && v.act(),
      second: () => v.on && v.on(), secondLabel: v.second || '', hasSecond: !!v.second, said: s.said,
      hasResend: !!v.resend, waiting: held, resendInk: held ? 'var(--o-soft)' : 'var(--o-strong)', resendLabel: s.resends >= 3 ? 'Try again in an hour' : s.wait > 0 ? `Send it again in ${s.wait}s` : 'Send it again',
      resend: () => { if (held) return; this.setState({ resends: s.resends + 1, said: 'Sent. Look in spam too.' }); this.cool(); if (this.lotus) this.lotus.burstAt = this.lotus.t; },
      show: s.show, showLabel: s.show ? 'Hide' : 'Show', showName: s.show ? 'Hide password' : 'Show password', pwType: s.show ? 'text' : 'password', pwAuto: b === S.signin ? 'current-password' : 'new-password', toggleShow: () => this.setState({ show: !s.show }),
      codeLabel: s.spare ? 'Recovery code' : '6-digit code', codeMode: s.spare ? 'text' : 'numeric', codeMax: s.spare ? 16 : 6, codeGap: s.spare ? '.04em' : '.32em',
      setEmail: (e) => this.setState({ email: e.target.value, err: '', bad: '' }),
      setPw: (e) => { const t = e.target.value; if (b !== S.signin) this.petals(t.length, 12); this.setState({ pw: t, err: '', bad: '' }); },
      setCode: (e) => { const t = s.spare ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6); if (t !== e.target.value) e.target.value = t; this.petals(t.length, s.spare ? 10 : 6); this.setState({ code: t, err: '', bad: '' }); },
      submit: (e) => { e.preventDefault(); this.submit(); }, toCreate: () => this.open(S.create), toSignin: () => this.open(S.signin), toForgot: () => this.open(S.forgot),
      b0: b === 0, b1: b === 1, b2: b === 2, b3: b === 3, b4: b === 4, b5: b === 5, mid: b > 0 && b < 5,
      ink: 'var(--o-ink)', holdHint: s.hint,
      ask: s.pick < 0 ? 'Keep all of this in one place, and see what’s tied to what. Touch any one.' : `${ITEMS[s.pick][0]}: ${ITEMS[s.pick][4]}`,
      signals: ITEMS.map((it, i) => {
        const lead = s.pick === i, on = lead || (s.pick < 0 ? it[1] === s.group : ITEMS[s.pick][3].includes(i));
        return { name: it[0], on: lead, h: on ? '38px' : '24px', pad: on ? '0 13px' : '0 4px', size: on ? '16px' : '14px', bg: lead ? 'var(--o-btn)' : on ? 'var(--o-tag)' : 'transparent', fg: lead ? 'var(--o-onbtn)' : 'var(--o-ink)', pick: () => { const p = this.state.pick === i ? -1 : i; this.tour = 0; if (this.lotus) this.lotus.pick = p; this.setState({ pick: p }); } };
      }),
      groups: GROUPS.map((name, g) => ({ name, on: s.pick < 0 && s.group === g, bg: s.pick < 0 && s.group === g ? 'var(--o-btn)' : 'var(--o-fill)', fg: s.pick < 0 && s.group === g ? 'var(--o-onbtn)' : 'var(--o-ink)', pick: () => { this.tour = 0; this.setGroup(g); } })),
      stageName: STAGES[at], stageValue: s.stage,
      setStage: (e) => { const v = Number(e.target.value); this.auto = false; if (this.lotus) this.lotus.stage = v; this.setState({ stage: v }); },
      dots: [1, 2, 3, 4, 5].map((i) => ({ w: i === b ? '26px' : '8px', c: i <= b ? 'var(--o-acc)' : 'var(--o-track)' })),
      next: () => this.go(Math.min(5, b + 1)),
      skipLabel: b >= 5 ? 'Play again' : 'Skip', skip: () => { if (b >= 5) this.setState({ hint: 'There’s a light inside, waiting for you.' }); if (b > 5) { clearInterval(this.tick); clearTimeout(this.job); this.setState({ email: '', pw: '', code: '', bring: [], ...FRESH }); if (this.lotus) Object.assign(this.lotus, { mine: 1, gray: 0, moon: false, yng: 0, aged: 0, hgt: 1, lit: [], grown: 0, grow: 0, fixDay: null }); } this.go(b >= 5 ? 0 : 5); },
      soundOn: s.sound, soundLabel: s.sound ? 'Sound on' : 'Sound off',
      toggleSound: () => { if (!this.audio) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; this.audio = new A(); } this.audio.resume(); this.setState({ sound: !s.sound }); },
      holdStart: (e) => { start(e); this.press(true); }, holdEnd: () => this.press(false), noMenu: (e) => e.preventDefault(),
      holdClick: (e) => { if (e.detail === 0 && this.state.beat === 0) { if (this.lotus) { this.lotus.hold = 1; this.bloom(); } else this.go(1); } },
      isOb: false, noPips: true, hasPips: false, soundShow: 'block',
      down: (e) => { start(e); this.drag = e.clientX; if (b === 0) this.press(true); else if (this.lotus) this.lotus.pulse(); },
      move: (e) => { if (this.drag == null || !this.lotus || b === 0) return; const d = e.clientX - this.drag; this.drag = e.clientX; this.lotus.yaw += d * .008; this.lotus.turn += d * .008; this.lotus.vel = d * .22; },
      up: () => { this.drag = null; if (b === 0) this.press(false); },
      ...(b >= O.name ? this.obView() : {}),
    };
  }
}
