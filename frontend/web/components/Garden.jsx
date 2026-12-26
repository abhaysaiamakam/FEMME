'use client';
import { useEffect, useRef } from 'react';

import { FOOT, LAND, LIGHT, MOON, STARS, fliesOf, plantsOf } from '../lib/garden.js';

const NS = 'http://www.w3.org/2000/svg', FRAME = 33, GROW = 1300, LIFT = 74;
const calm = () => window.matchMedia('(prefers-reduced-motion:reduce)').matches || document.documentElement.hasAttribute('data-calm');
const make = (tag, set, to) => { const e = document.createElementNS(NS, tag); for (const k in set) e.setAttribute(k, set[k]); to?.append(e); return e; };
/** Out past its size and back, as something that has just opened. */
const spring = (t) => (t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2);

/** Every group becomes a picture of its own once; after that a frame only moves pictures, which any phone can do. */
async function paint(groups, scale) {
  const board = make('svg', { viewBox: '0 0 1000 620', width: 1000, height: 620, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', style: 'position:fixed;left:-9999px;top:0;visibility:hidden' }, document.body), defs = make('defs', {}, board);
  for (const [id, stops] of LIGHT) { const g = make('radialGradient', { id }, defs); for (const [offset, colour, o] of stops) make('stop', { offset, 'stop-color': colour, 'stop-opacity': o }, g); }
  const light = new XMLSerializer().serializeToString(defs);
  try {
    return await Promise.all(groups.map(async (g) => {
      const e = make('g', {}, board); for (const p of g.list) make('path', { d: p.d, fill: p.f, stroke: p.s, 'stroke-width': p.w, opacity: p.o }, e);
      const b = e.getBBox(), x = b.x - 12, y = b.y - 12, w = b.width + 24, h = b.height + 24, img = new Image(), inside = new XMLSerializer().serializeToString(e);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="${NS}" viewBox="${x} ${y} ${w} ${h}" width="${Math.ceil(w * scale)}" height="${Math.ceil(h * scale)}" stroke-linecap="round" stroke-linejoin="round">${light}${inside}</svg>`)}`;
      await img.decode();
      const c = document.createElement('canvas'); c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { ...g, c: g.c, img: c, x, y, w, h };
    }));
  } finally { board.remove(); }
}
/** How each kind of thing moves: where it is, how it is turned, how wide and how bright, at a moment. */
const MOVE = {
  sway: (t) => [0, 0, Math.sin(t * .9) * .022, 1, 1], swing: (t) => [0, 0, Math.sin(t * 1.1) * .08, 1, 1], bob: (t) => [Math.sin(t * .5) * 2, Math.sin(t * .9) * 1.6, 0, 1, 1], wave: (t) => [Math.sin(t * .6) * 7, 0, 0, 1, .7 + Math.sin(t) * .3],
  wink: (t) => [0, 0, 0, 1, .55 + Math.sin(t * 1.6) * .45], fly: (t) => [Math.sin(t * .5) * 22 + Math.sin(t * .23) * 14, Math.cos(t * .4) * 18, 0, 1, Math.max(0, .5 + Math.sin(t * 1.3) * .5)],
  flit: (t) => [Math.sin(t * .45) * 20 + Math.sin(t * 1.1) * 6, Math.cos(t * .6) * 12, Math.sin(t * .7) * .16, .42 + Math.abs(Math.cos(t * 4.2)) * .58, 1], fall: (t) => { const k = (t % 9) / 9; return [Math.sin(t * 1.4) * 16, k * 170, 0, 1, k < .1 ? k * 10 : 1 - k]; },
};

/** Her garden, alive: plants open when their page comes, and the fireflies are the weeks she showed up. */
export default function Garden({ garden, days, shown, picked, still }) {
  const ref = useRef(null), now = useRef({ shown, picked, still, since: {} });
  const n = now.current, at = typeof performance === 'undefined' ? 0 : performance.now();
  for (const key of Object.keys(FOOT)) { const on = shown.includes(key); if (on && !n.since[key]) n.since[key] = at; if (!on) delete n.since[key]; }
  Object.assign(n, { shown, picked, still }); n.draw?.();
  useEffect(() => {
    const canvas = ref.current, c = canvas.getContext('2d'); let live = true, layers = null, frame = 0, was = 0, wide = 0, tall = 0, scale = 1, dots = 1, soon = 0, dim = {};
    const draw = (time = performance.now()) => {
      if (!layers) return;
      const quiet = calm(), t = quiet ? 2 : time / 1000;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
      const ground = Math.round(canvas.height - LIFT * dots); c.globalAlpha = 1; c.fillStyle = '#164a45'; c.fillRect(0, ground - 2, canvas.width, canvas.height);
      for (const l of layers) {
        const since = l.key && n.since[l.key]; if (l.key && !since) continue;
        const grown = l.key && !quiet ? Math.max(0, spring((time - since) / GROW)) : 1; if (!grown) continue;
        if (l.key) { const to = n.picked && n.picked !== l.key ? .28 : 1, from = dim[l.key] ?? 1; dim[l.key] = quiet ? to : from + (to - from) * .06; }
        const [dx, dy, turn, sx, o] = (MOVE[l.c] ?? (() => [0, 0, 0, 1, 1]))(t + l.wait), [ax, ay] = l.at;
        c.setTransform(scale, 0, 0, scale, canvas.width / 2 - 500 * scale, ground - 620 * scale);
        if (l.key) { const [fx, fy] = FOOT[l.key]; c.translate(fx, fy); c.scale(grown, grown); c.translate(-fx, -fy); }
        if (turn || sx !== 1) { c.translate(ax + dx, ay + dy); c.rotate(turn); c.scale(sx, 1); c.translate(-ax, -ay); } else c.translate(dx, dy);
        c.globalAlpha = Math.min(1, Math.max(0, o)) * (l.key ? dim[l.key] : 1);
        c.drawImage(l.img, l.x, l.y, l.w, l.h);
      }
      c.globalAlpha = 1;
    };
    const loop = (time) => { frame = requestAnimationFrame(loop); if (time - was < FRAME || n.still || document.hidden || calm()) return; was = time; draw(time); };
    const fit = async () => {
      const box = canvas.getBoundingClientRect(); if (!box.width || (box.width === wide && box.height === tall)) return;
      dots = Math.min(2, window.devicePixelRatio || 1); wide = box.width; tall = box.height; canvas.width = Math.round(wide * dots); canvas.height = Math.round(tall * dots);
      scale = Math.max((tall * .72 - LIFT) / 620, wide / 1000) * dots;
      const mine = scale, stars = STARS.filter((s) => s.c), sky = STARS.filter((s) => !s.c).flatMap((s) => s.list);
      const made = await paint([{ c: '', at: [0, 0], wait: 0, list: sky }, ...stars, { c: '', at: [0, 0], wait: 0, list: [...MOON, ...LAND] }, ...plantsOf(garden).flatMap((g) => g.art.filter((x) => x.list.length).map((x) => ({ ...x, key: g.key }))), ...fliesOf(days)], mine).catch(() => null);
      if (!live || !made || mine !== scale) return;
      // what is already open opens again only once it can be seen
      if (!layers) for (const key of Object.keys(n.since)) n.since[key] = performance.now();
      layers = made; draw();
    };
    n.draw = () => { if (calm()) requestAnimationFrame(() => draw()); };
    fit(); frame = requestAnimationFrame(loop);
    const seen = new ResizeObserver(() => { clearTimeout(soon); soon = setTimeout(fit, 150); }); seen.observe(canvas);
    return () => { live = false; n.draw = null; cancelAnimationFrame(frame); clearTimeout(soon); seen.disconnect(); };
  }, [garden, days]);
  return <canvas className="grd" ref={ref} aria-hidden="true" />;
}
