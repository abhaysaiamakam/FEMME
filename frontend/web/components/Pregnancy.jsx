'use client';
import { Component } from 'react';

import '../app/pregnancy.css';
import { api } from '../lib/api';
import { keys } from '../lib/baby.js';
import { ICON } from '../lib/icons.js';
import { ART } from '../lib/plates.js';
import { DIETS, FIRST, GROW, LAST, age, careFor, dueLine, foodFor, reading, readingWeek, stageOf, toolsFor, warningsFor, weekOf } from '../lib/pregnancy.js';
import { Womb } from '../lib/womb.js';
import { Icon, quiet } from './parts.jsx';

const SLOW = 45; // milliseconds a picture; above it the scene is drawn smaller
const ROUGH = 92, FINE = 184; // how closely the baby is shaped while it is changing, and once it rests
const PICTURE_OFF = 'femme.scene'; // only whether she wants moving pictures; says nothing about her health
const BACK = 'M15 5l-7 7 7 7', AHEAD = 'M9 5l7 7-7 7';
const remembered = () => { try { return localStorage.getItem(PICTURE_OFF) !== 'off'; } catch { return true; } };

const Switch = ({ on, label, more, flip }) => <button className="choice" role="switch" aria-checked={on} onClick={flip}><span style={{ flex: 1 }}><b style={{ fontWeight: 600, display: 'block' }}>{label}</b>{more ? <span style={{ color: 'var(--soft)', fontSize: 15 }}>{more}</span> : null}</span><span className="sw"><i /></span></button>;

/** The middle of Today while she is pregnant: the baby at her own stage, and what matters this week. Today owns the menu, sheets and messages. */
export default class Pregnancy extends Component {
  // life and allergies: undefined while on their way, null when they could not be read
  state = { life: undefined, allergies: undefined, day: null, texts: {}, on: remembered(), able: true, mark: true, turn: 0, saving: false };
  rot = -0.62; aim = -0.62; put = {};
  keep = Object.fromEntries(['mark', 'lead', 'part', 'scroll', 'warn'].map((k) => [k, (el) => { this.put[k] = el; }]));

  componentDidMount() {
    this.live = true;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.load();
    const loop = (now) => { this.raf = requestAnimationFrame(loop); this.paint(now); };
    this.raf = requestAnimationFrame(loop);
  }

  componentDidUpdate(before, was) {
    if (before.stamp !== this.props.stamp) this.load();
    if (this.props.sheet && was !== this.state) this.props.onSheetChange(); // the open sheet is drawn by Today
  }

  componentWillUnmount() {
    this.live = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.reader);
    this.worker?.terminate();
  }

  set(next) { if (this.live) this.setState(next); }
  total() { return this.props.card.gestationalAge.totalDays; }

  // ---- her records
  async load() {
    this.read(this.day());
    const [life, allergies] = await Promise.all([quiet(api('GET', '/health/profile/me/lifestyle')), quiet(api('GET', '/health/profile/me/allergies'))]);
    this.set({ life, allergies: allergies?.items ?? null });
  }

  /** Reviewed reading for one point in pregnancy: null means there is none, undefined means it is still on its way. */
  read(total) {
    const need = (key) => {
      if (this.state.texts[key] !== undefined || this.asked?.has(key)) return;
      (this.asked ??= new Set()).add(key);
      api('GET', `/content/${key}?language=en`).then(
        (item) => this.live && this.setState((s) => ({ texts: { ...s.texts, [key]: item } })),
        (error) => { this.asked.delete(key); if (!this.live) return; if (error.status === 401) return this.props.onSignedOut(); this.setState((s) => ({ texts: { ...s.texts, [key]: error.status === 404 ? null : undefined }, unread: error.status !== 404 })); },
      );
    };
    const week = readingWeek(total);
    if (week >= 5) need(this.weekKey(week));
    need(`pregnancy-home-food-${stageOf(week)}`);
    need('pregnancy-home-food-care');
  }
  weekKey(week) { return `pregnancy-home-week-${String(week).padStart(2, '0')}`; }

  async eats(diet) {
    const s = this.state, item = s.life?.item;
    if (s.saving) return;
    this.set({ saving: true });
    try {
      const saved = await api('PUT', '/health/profile/me/lifestyle', { dietPattern: diet, ...(item ? { expectedRevision: item.revision } : {}) });
      this.set({ saving: false, turn: 0, life: { item: saved.item ?? saved } });
      this.props.onSay('Saved to your health profile.');
    } catch (error) {
      if (error.status === 401) return this.props.onSignedOut();
      this.set({ saving: false });
      this.props.onSay(error.status === 409 ? 'This changed somewhere else. Please try again.' : error.message || 'That didn’t save. Try again.');
      if (error.status === 409) this.load();
    }
  }

  // ---- moving through the weeks
  day() { return this.state.day ?? this.total(); }
  to(day) {
    const mine = this.total(), next = Math.min(Math.max(LAST, mine), Math.max(Math.min(FIRST, mine), day));
    this.set({ day: next === mine ? null : next });
    clearTimeout(this.reader);
    this.reader = setTimeout(() => this.read(next), 120);
  }

  home() { this.to(this.total()); this.put.scroll?.scrollTo({ top: 0, behavior: this.mq.matches ? 'auto' : 'smooth' }); }

  // ---- small things
  toWarnings() { const h = this.put.warn; h?.scrollIntoView({ block: 'center', behavior: this.mq.matches ? 'auto' : 'smooth' }); h?.focus({ preventScroll: true }); }
  picture(on) { try { if (on) localStorage.removeItem(PICTURE_OFF); else localStorage.setItem(PICTURE_OFF, 'off'); } catch { /* it lasts until she leaves */ } this.set({ on }); }

  // ---- the baby
  canvas = (el) => {
    this.el = el;
    if (!el) { this.womb = null; return; }
    const make = () => { try { this.womb = new Womb(el); if (this.made) this.womb.grow(this.made.week, this.made.body, this.made.cord); this.born = performance.now(); } catch { this.womb = null; this.set({ able: false }); } };
    el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.womb = null; });
    el.addEventListener('webglcontextrestored', make);
    make();
    if (!this.worker) {
      this.worker = new Worker(new URL('../lib/baby.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { this.busy = false; if (!this.made) this.born = performance.now(); this.made = data; this.womb?.grow(data.week, data.body, data.cord); };
      this.worker.onerror = () => this.set({ able: false });
    }
  };

  /** Asks for the next shape: rough steps while it is changing, one fine one when it rests. */
  shape(now) {
    if (this.busy) return;
    const want = Math.min(LAST, Math.max(FIRST, this.day())), at = this.asking;
    if (at === want && this.fine) return;
    if (at === want && now - this.moved < 160) return;
    const jump = at === undefined || this.mq.matches || Math.abs(want - at) < 1.5;
    const next = jump ? want : at + (want - at) * 0.4;
    this.fine = next === at || at === undefined;
    if (next !== at) this.moved = now;
    this.asking = next; this.busy = true;
    this.worker.postMessage({ week: next / 7, detail: this.fine ? FINE : ROUGH });
  }

  paint(now) {
    const s = this.state, el = this.el, P = this.put;
    if (!this.womb || !this.worker || document.hidden || (this.props.hidden?.inert && !this.props.sheet) || !el?.clientWidth || (P.scroll?.scrollTop ?? 0) > el.clientHeight) return;
    this.shape(now);
    if (!this.womb.J || now - (this.last ?? 0) < (this.held ? 12 : 30)) return;
    const took = now - (this.last ?? now), dt = Math.min(0.05, took / 1000), calm = this.mq.matches, W = el.clientWidth, H = el.clientHeight, wide = W > 620, t = calm ? 0 : now / 1000;
    this.last = now;
    if (took < 400 && (this.held || took > SLOW)) { this.sum = (this.sum ?? 0) + took; if ((this.seen = (this.seen ?? 0) + 1) === 40) { if (this.sum / 40 > SLOW && this.womb.q > 0.5) this.womb.q -= 0.25; this.seen = this.sum = 0; } }
    if (!this.held) this.rot = calm ? this.aim : this.rot + (this.aim - this.rot) * (1 - Math.exp(-dt * 7));
    const a = calm ? 1 : Math.min(1, (now - this.born) / 1400), open = 1 - (1 - a) ** 3, [part] = GROW[Math.max(5, readingWeek(this.day()))];
    const o = {
      rot: this.rot + Math.sin(t * 0.32) * 0.1 - (1 - open) * 0.8, tip: 0.07 + Math.sin(t * 0.45) * 0.03, zoom: Math.min(3.3, 3.75 * (W / H)), size: keys(this.womb.w, [[5, 0.74], [12, 0.88], [24, 0.98], [40, 1.04]]) * (0.8 + 0.2 * open),
      x: wide ? 0.02 : 0.1, y: (wide ? 0.1 : -0.06) + Math.sin(t * 0.7) * 0.022, time: t, part, glow: s.mark ? 0.72 + 0.2 * Math.sin(t * 2) : 0,
    };
    this.womb.draw(o);
    if (!P.mark || !P.part || !P.lead) return;
    const [from, end] = this.womb.J.parts[part], one = ['hands', 'arms', 'eyes', 'legs'].includes(part), at = this.womb.place(one ? (['arms', 'legs'].includes(part) ? end : from) : from.map((v, i) => (v + end[i]) / 2), o), x = at[0] * W, y = at[1] * H;
    const right = P.part.offsetLeft > W / 2, px = right ? P.part.offsetLeft + 10 : P.part.offsetLeft + P.part.offsetWidth - 10, py = P.part.offsetTop + P.part.offsetHeight / 2, dx = x - px, dy = y - py;
    P.mark.style.transform = `translate(${x}px,${y}px)`;
    P.lead.style.width = `${Math.max(0, Math.hypot(dx, dy) - 5)}px`;
    P.lead.style.transform = `translate(${px}px,${py}px) rotate(${Math.atan2(dy, dx)}rad)`;
  }

  down = (e) => { if (e.target.closest('button')) return; this.held = { x: e.clientX, r: this.rot }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } };
  move = (e) => { if (this.held) this.rot = this.aim = this.held.r + (e.clientX - this.held.x) * 0.0105; };
  up = () => { this.held = null; };

  // ---- what she sees
  render() { return <main className="scroll" ref={this.keep.scroll} {...this.props.hidden}>{this.stage()}{this.rest()}</main>; }

  stage() {
    const s = this.state, mine = this.total(), { date, card } = this.props, due = dueLine(card.estimatedDueDate, date), day = this.day(), week = readingWeek(day), early = day < FIRST, shows = s.on && s.able && !early, marks = shows && s.mark ? undefined : 'none', name = GROW[week]?.[1], face = ['eyes', 'mouth', 'hands'].includes(GROW[week]?.[0]);
    const text = reading(s.texts[this.weekKey(week)]), min = Math.min(FIRST, mine), max = Math.max(LAST, mine);
    return (
      <section className={`womb${s.on && s.able ? (early ? ' soon' : '') : ' plain'}`} aria-label="Your baby’s stage">
        <header className="phead">{this.props.top}</header>
        <div className="view" onPointerDown={this.down} onPointerMove={this.move} onPointerUp={this.up} onPointerCancel={this.up}>
          {s.on && s.able ? <canvas ref={this.canvas} role="img" aria-label={`A 3D picture of a typical baby at ${age(day)}. Drag to turn it.`} style={{ visibility: early ? 'hidden' : 'visible' }} /> : null}
          <div aria-hidden="true" style={{ display: marks }}><div className="lead" ref={this.keep.lead} /><div className="mark" ref={this.keep.mark}><b /><i /></div></div>
          {name ? <button className={`part${face ? ' r' : ''}`} ref={this.keep.part} style={{ display: marks }} aria-label={`${name}: read more`} onClick={() => this.props.onOpen('part')}>{name}</button> : null}
          <button className="icon see" aria-label="Choose what this view shows" onClick={() => this.props.onOpen('view')}><Icon d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M8 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5" /></button>
        </div>
        <div className="told"><h1 aria-live="polite">{age(day)}</h1><p>{text?.size || due}</p></div>
        <div className="time">
          <button className="icon" aria-label="One week back" disabled={day <= min} onClick={() => this.to(day - 7)}><Icon d={BACK} width={2} /></button>
          <label><input type="range" min={min} max={max} step="1" value={day} aria-label="Move through pregnancy, day by day" aria-valuetext={age(day)} onChange={(e) => this.to(Number(e.target.value))} style={{ '--at': `${((day - min) / (max - min)) * 100}%` }} /></label>
          <button className="icon" aria-label="One week ahead" disabled={day >= max} onClick={() => this.to(day + 7)}><Icon d={AHEAD} width={2} /></button>
        </div>
        <div className="under">
          {s.day !== null ? <button className="txt" onClick={() => this.to(mine)}>Back to today, {age(mine)}</button> : <span>{shows ? `${due}. This is a typical baby, not a picture of yours.` : early && s.on ? 'The picture begins at 5 weeks.' : due}</span>}
        </div>
      </section>
    );
  }

  rest() {
    const s = this.state, P = this.props, mine = this.total(), day = this.day(), week = readingWeek(day), here = weekOf(mine), same = week === here, item = s.texts[this.weekKey(week)], text = reading(item);
    const alarm = { early: 'Heavy bleeding or severe pain?', middle: 'Bleeding, severe pain or a severe headache?', late: 'Less movement, bleeding or severe pain?' }[stageOf(here)];
    const none = week < 5 ? 'The weekly reading begins at 5 weeks.' : item === undefined ? (s.unread ? 'This could not load.' : 'Opening the reading for this week…') : 'FEMME has no reviewed reading for this week yet.';
    return (
      <div className="rest">
        <div className="tools">{toolsFor(here, P.own).map((t) => <button key={t.name} className="tool" onClick={() => (t.key ? P.onAct(t.key) : P.onSoon(t.soon))}><span className="ball"><Icon d={t.icon} size={26} /></span>{t.key === 'movements' && P.counting ? 'Counting' : t.key === 'contractions' && P.timing ? 'Timing' : t.name}</button>)}</div>
        <button className="alarm" onClick={() => this.toWarnings()}><span style={{ flex: 1, minWidth: 0 }}>{alarm} <b style={{ fontWeight: 600 }}>See when to call now</b></span><Icon d="M5 9l7 7 7-7" size={22} width={2} /></button>
        <div className="side">
          {P.missing}
          <section aria-label="Growing">
            <h2>{same ? 'Growing this week' : `Growing in week ${week}`}</h2>
            <div className={`hush${!text && item === undefined ? ' old' : ''}`} aria-live="polite">{text ? <><p className="lede">{text.growing}</p><p className="quiet">{text.notice}</p></> : <p className="quiet">{none}{s.unread && item === undefined ? <> <button className="txt" onClick={() => this.read(day)}>Try again</button></> : null}</p>}</div>
            <button className="wbw" onClick={P.onWeeks}><Icon d={ICON.kick} size={26} width={1.7} /><span><b>Week by week</b>Your body, your notes and your due date</span><Icon d={AHEAD} size={22} width={2} /></button>
          </section>
          {P.mood}
          {P.noticed}
          {this.food(week)}
          <section aria-label="Keep in mind">
            <h2>{same ? 'Keep in mind this week' : `Keep in mind in week ${week}`}</h2>
            {text ? <p className="lede">{text.mind}</p> : null}
            {P.visit ? null : <div className="row" style={{ borderBottom: '1px solid var(--line)', marginTop: 16 }}><Icon d={ICON.visit} size={26} width={1.7} />
              <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><div style={{ fontWeight: 600 }}>No visit added yet</div><div style={{ color: 'var(--soft)', fontSize: 15 }}>Add your next check so you can prepare</div></div>
              <button className="small" onClick={() => P.onSoon('Adding a visit')}>Add</button></div>}
          </section>
          {P.coming}
          <section className="panel warn" aria-label="When to call">
            <h2 ref={this.keep.warn} tabIndex={-1} style={{ outline: 'none' }}>Call your care team now if you have</h2>
            <ul>{warningsFor(mine).map((w) => <li key={w}><i /><span>{w}</span></li>)}</ul>
            <p style={{ color: 'var(--panelink)' }}>Do not wait for your next visit, and do not rely on this app. If you cannot reach them or feel very unwell, call 112.</p>
            <a href="tel:112" className="pgo" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none', margin: '14px 0 8px' }}>Call 112</a>
          </section>
          <p className="quiet" style={{ fontSize: 15, textAlign: 'center' }}>For demonstration, not yet checked by a doctor. Written from the NHS, the WHO and India’s National Institute of Nutrition.</p>
          {P.why}
        </div>
      </div>
    );
  }

  food(week) {
    const s = this.state, key = `pregnancy-home-food-${stageOf(week)}`, item = s.texts[key], diet = s.life?.item?.dietPattern ?? null;
    const food = item === undefined || s.allergies === undefined ? null : foodFor(item, diet, s.allergies), care = careFor(s.texts['pregnancy-home-food-care'], diet);
    const n = food?.dishes.length ?? 0, shown = n > 3 ? [0, 1, 2].map((i) => food.dishes[(i + s.turn * 3) % n]) : food?.dishes ?? [];
    return (
      <>
        <section aria-label="Good to eat">
          <div className="pair"><h2>Good to eat now</h2>{n > 3 ? <button className="txt" onClick={() => this.set({ turn: s.turn + 1 })}>Other ideas</button> : null}</div>
          <ul className="plates" aria-live="polite">{shown.map((f) => <li key={f.name}><svg viewBox="0 0 100 100" aria-hidden="true">{ART[f.art]().map((c, i) => <ellipse key={i} cx={c.x} cy={c.y} rx={c.r} ry={c.q} fill={c.f} transform={c.t || undefined} />)}</svg><strong style={{ fontWeight: 600 }}>{f.name}</strong><em>{f.why}</em></li>)}</ul>
          {food?.note ? <p className="lede" style={{ fontSize: 17 }}>{food.note}</p> : null}
          {food?.tip ? <p className="lede" style={{ fontSize: 17, marginTop: 16 }}>{food.tip}</p> : null}
          {food?.line ? <div className="pair" style={{ marginTop: 4 }}><span style={{ color: 'var(--soft)', fontSize: 16, minWidth: 0, overflowWrap: 'anywhere' }}>{food.line}</span><button className="txt" style={{ flex: 'none' }} onClick={() => this.props.onOpen('diet')}>{diet ? 'Change' : 'Choose'}</button></div> : null}
          {n ? <p className="quiet">If you have diabetes or another condition, the plan from your doctor or dietitian comes first.</p> : null}
        </section>
        {care.length ? <section aria-label="Take care with"><h2 style={{ marginBottom: 10 }}>Take care with</h2><ul>{care.map(([a, b]) => <li className="take" key={a}><strong>{a}</strong><span style={{ color: 'var(--soft)' }}>{b}</span></li>)}</ul></section> : null}
      </>
    );
  }

  // ---- the parts of Today's sheet that belong to the baby
  part() { return GROW[readingWeek(this.day())]?.[1]; }
  sheet(k) {
    const s = this.state, week = readingWeek(this.day());
    if (k === 'part') return <><p style={{ marginTop: 10, fontSize: 18 }}>{reading(s.texts[this.weekKey(week)])?.growing ?? 'FEMME has no reviewed reading for this week yet.'}</p><p className="quiet">This is general information about week {week}. It cannot tell you how your own baby is growing. Your scans and care team can.</p></>;
    if (k === 'view') return <div style={{ marginTop: 10 }}>{s.able ? <Switch on={s.on} label="Show the 3D baby" more="Turn it off if you would rather not see it" flip={() => this.picture(!s.on)} /> : <p>This device cannot show the 3D baby.</p>}{s.able && s.on ? <Switch on={s.mark} label="Point to what is growing" flip={() => this.set({ mark: !s.mark })} /> : null}</div>;
    return <><p style={{ marginTop: 10 }}>This is saved in your health profile, and FEMME uses it to pick food ideas. Your allergies come from there too.</p><div className="seg">{DIETS.map(([code, name]) => <button key={code} disabled={s.saving} aria-pressed={s.life?.item?.dietPattern === code} onClick={() => this.eats(code)}>{name}</button>)}</div></>;
  }
}
