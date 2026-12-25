'use client';
import { Component } from 'react';

import { PARTS, PART_OF, ZONES, at3 } from '../lib/areas.js';
import { ANAT, Body, closest, loadBody } from '../lib/body.js';
import { Icon } from './parts.jsx';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const limb = (part) => /^(arm|leg)/.test(part);

/**
 * The 3D body, for every place in FEMME that asks "where?". It turns under a finger, a tap on the whole body opens a part and a
 * tap on a part gives the area. It holds no answers itself: `glow` says how strongly each area is lit, and every tap goes to
 * `onPart` or `onArea`. The same choices must also be offered as a list, for anyone who cannot use the picture.
 */
export default class BodyView extends Component {
  state = { flat: false, ready: !!Body.data };
  fingers = new Map();
  v = 0;

  componentDidMount() { this.alive = true; this.begin(); }
  begin() { this.setState({ flat: false }); loadBody().then(() => { if (this.alive) this.setState({ ready: true }, () => this.start()); }, () => this.alive && this.setState({ flat: true })); }
  start() {
    if (!this.el || this.body) return;
    try { this.body = new Body(this.el, this.props.bump ?? 0); } catch { this.setState({ flat: true }); return; }
    this.cam ??= this.goal();
    this.eye = new ResizeObserver(() => this.paint());
    this.eye.observe(this.el);
    this.paint();
  }
  stop() { clearTimeout(this.land); cancelAnimationFrame(this.frame); this.eye?.disconnect(); this.body?.close(); this.body = null; }
  componentWillUnmount() { this.alive = false; this.stop(); }
  componentDidUpdate(was) {
    if ((was.bump ?? 0) !== (this.props.bump ?? 0)) { try { this.body?.grow(this.props.bump ?? 0); } catch { this.stop(); this.start(); } }
    if (was.part !== this.props.part || was.near !== this.props.near || was.cam !== this.props.cam) this.fly(this.goal()); else this.paint();
  }

  /** The view a part opens in, turned to what she has already chosen there. */
  goal() {
    const { part, near, cam, own, bump } = this.props, turn = this.facing();
    if (near && limb(part)) return this.closeUp(part);
    const P = PARTS[part], c = part === own && cam;
    if (!P) return c ? { ...c, at: at3(...c.at), bun: 1, lines: 0 } : { rot: bump ? 0.55 : 0.12, tilt: 0, zoom: 1.02, at: [0, 0, 0], bun: 1, lines: 0 };
    return { rot: turn ?? (c || P).rot, tilt: (c || P).tilt, zoom: (c || P).zoom, at: c ? at3(...c.at) : P.at, bun: part === 'head' ? 0 : 1, lines: 1 };
  }
  /** Hands and feet are small, so they have a view of their own. */
  closeUp(part) { const m = part.endsWith('L') ? 1 : -1; return part.startsWith('arm') ? { rot: -m, tilt: 0.1, zoom: 5.2, at: at3(2.74 * m, 0.12, 1.95), bun: 1, lines: 1 } : { rot: -0.6 * m, tilt: 0.45, zoom: 4.6, at: at3(1.65 * m, -7.65, 0.8), bun: 1, lines: 1 }; }
  facing() {
    const { part, glow, cam } = this.props, c = PARTS[part];
    if (!c || cam || limb(part)) return undefined;
    let x = 0, z = 0;
    for (const [k, X, , Z] of ZONES[part]) if (glow[k]) { x += X - c.at[0]; z += Z - c.at[2]; }
    return Math.hypot(x, z) < 0.02 ? undefined : -Math.atan2(x, z) * 0.72;
  }
  look() { this.fly(this.goal()); }
  fly(to) {
    cancelAnimationFrame(this.frame); clearTimeout(this.land);
    if (!this.cam || !this.body) { this.cam = this.cam ? to : null; return; }
    const f = this.cam, t0 = performance.now(), mid = (a, b, e) => a + (b - a) * e;
    to.rot = closest(to.rot, f.rot);
    if (reduced()) { this.cam = to; this.paint(); return; }
    const go = (t) => {
      const p = clamp((t - t0) / 650, 0, 1), e = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
      this.cam = { ...Object.fromEntries(['rot', 'tilt', 'zoom', 'bun', 'lines'].map((k) => [k, mid(f[k], to[k], e)])), at: f.at.map((v, i) => mid(v, to.at[i], e)) };
      this.paint();
      if (p < 1) this.frame = requestAnimationFrame(go); else clearTimeout(this.land);
    };
    this.frame = requestAnimationFrame(go);
    this.land = setTimeout(() => { cancelAnimationFrame(this.frame); this.cam = to; this.paint(); }, 900); // pictures can be paused; the view still arrives
  }
  paint() {
    if (!this.body || !this.cam) return;
    const { part, glow, heat, night } = this.props, lit = Object.keys(glow);
    const zones = part ? ZONES[part] : lit.flatMap((k) => ZONES[PART_OF[k]].filter((r) => r[0] === k)).slice(0, ANAT).map((r) => (heat ? [...r.slice(0, 4), r[4] * 1.45] : r));
    try { this.body.draw({ ...this.cam, zones, blob: !part, glow, night }); } catch { this.stop(); this.setState({ flat: true }); }
  }

  // ---- fingers and keys
  lean(d) { const top = this.props.part ? 1.25 : 0.5; this.cam.tilt = clamp(this.cam.tilt + d, -top, top); }
  spin(by) { if (this.cam) this.fly({ ...this.cam, at: [...this.cam.at], rot: this.cam.rot + by, tilt: this.props.part ? this.cam.tilt * 0.4 : 0 }); }
  key = (e) => { const s = { ArrowLeft: [-0.35, 0], ArrowRight: [0.35, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key]; if (!s || !this.cam) return; e.preventDefault(); cancelAnimationFrame(this.frame); clearTimeout(this.land); this.cam.rot += s[0]; this.lean(s[1]); this.paint(); };
  down = (e) => {
    if (!this.cam) return;
    cancelAnimationFrame(this.frame); clearTimeout(this.land);
    this.cam = { ...this.cam, at: [...this.cam.at] };
    this.fingers.set(e.pointerId, [e.clientX, e.clientY]); this.v = 0;
    this.drag = { x: e.clientX, y: e.clientY, far: 0, many: this.fingers.size > 1 };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a tap still works */ }
  };
  move = (e) => {
    const o = this.fingers.get(e.pointerId), d = this.drag, x = e.clientX, y = e.clientY;
    if (!o || !d) return;
    if (this.fingers.size === 2) {
      const other = [...this.fingers].find(([i]) => i !== e.pointerId)[1], a = Math.hypot(o[0] - other[0], o[1] - other[1]), b = Math.hypot(x - other[0], y - other[1]), z = this.goal().zoom;
      this.cam.zoom = clamp(this.cam.zoom * b / Math.max(a, 1), z * 0.8, z * 2.4); d.many = true;
    } else {
      d.far = Math.max(d.far, Math.hypot(x - d.x, y - d.y));
      if (d.far > 7) { const r = (x - o[0]) * 0.0105; this.cam.rot += r; this.v = this.v * 0.6 + r * 0.4; if (this.props.part) this.lean((y - o[1]) * 0.008); }
    }
    this.fingers.set(e.pointerId, [x, y]); this.paint();
  };
  up = (e) => {
    const d = this.drag, { part } = this.props;
    this.fingers.delete(e.pointerId);
    if (!d || !this.body || this.fingers.size) return;
    this.drag = null;
    if (d.many) return;
    if (d.far > 7) {
      this.props.onTurned?.();
      if (reduced() || Math.abs(this.v) < 0.004) return;
      const go = () => { this.v *= 0.94; this.cam.rot += this.v; this.paint(); if (Math.abs(this.v) > 0.0012) this.frame = requestAnimationFrame(go); };
      this.frame = requestAnimationFrame(go);
      return;
    }
    if (e.type === 'pointercancel') return;
    const r = this.el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const area = part && this.body.pick(x, y, ZONES[part]), next = area ? null : this.body.pick(x, y, ZONES.body);
    if (area) this.props.onArea(area); else if (next && next !== part) this.props.onPart(next);
  };

  render() {
    const { part, label, hint, onList } = this.props, { flat, ready } = this.state;
    if (flat) return <div className="noBody" role="status"><p>The 3D body can’t be shown right now. The list has every place on it.</p><div className="chips"><button className="chip" onClick={onList}>Open the list</button><button className="chip" onClick={() => this.begin()}>Try again</button></div></div>;
    return (
      <div className={`stage${part ? ' on' : ''}`}>
        <canvas ref={(el) => { this.el = el; }} tabIndex={0} role="img" aria-label={`${label}. Arrow keys turn it. The list does the same thing`} onKeyDown={this.key} onPointerDown={this.down} onPointerMove={this.move} onPointerUp={this.up} onPointerCancel={this.up} />
        {hint || (!ready && !flat) ? <p className="hint1">{ready ? hint : 'Opening the body…'}</p> : null}
        <button className="trn a" aria-label="Turn a quarter to one side" onClick={() => this.spin(-Math.PI / 2)}><Icon d="M4 5v5h5M4.600 10a8 8 0 1 1-.600 4" size={22} width={2} /></button>
        <button className="trn b" aria-label="Turn a quarter to the other side" onClick={() => this.spin(Math.PI / 2)}><Icon d="M20 5v5h-5M19.400 10a8 8 0 1 0 .600 4" size={22} width={2} /></button>
      </div>
    );
  }
}
