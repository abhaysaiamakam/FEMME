'use client';
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { api } from '../lib/api';
import { say } from '../lib/calendar.js';
import { SPANS, rangeOf } from '../lib/pcos.js';
import { ThemeButton, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';

/** What every condition space shares: it lies over another screen, opens small sheets, saves one thing at a time, offers Undo and makes a summary. */
const BACK = 'M20 12H4M11 5l-7 7 7 7', X = 'M6 6l12 12M18 6L6 18';
export const RIGHT = 'M9 5l7 7-7 7', TICK = 'M6 12.5l4 4 8-9', native = () => Capacitor.isNativePlatform();

/** `up` says which sheet a sheet was opened from: Back returns there, the cross closes them all. `back` may take Back for itself, by returning true. */
const UP = { paper: 'doc' };
export function useSpace({ covered, stamp, load, up = UP, back, onChanged, onLog, onClose, onSignedOut }) {
  const [sheet, setSheet] = useState(''), [one, setOne] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [toast, setToast] = useState(null), [help, setHelp] = useState([]), [warn, setWarn] = useState(null);
  const live = useRef(true), timer = useRef(0), box = useRef(null), head = useRef(null), last = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), working = useRef(false), mine = useRef(false), keys = useRef(new Map()), goBack = useRef(false), seen = useRef(stamp);
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const words = (error, what) => `${what} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;
  const tell = (what, undo = null) => { if (!live.current) return; clearTimeout(timer.current); setToast({ what, undo }); timer.current = setTimeout(() => live.current && setToast(null), undo ? 8000 : 5000); };
  const changed = () => { mine.current = true; onChanged(); };
  const helped = () => helpResources().then((r) => live.current && setHelp(r), lost);

  useEffect(() => { load(); }, []);
  useEffect(() => { if (stamp === seen.current) return; seen.current = stamp; if (mine.current) mine.current = false; else load(true); }, [stamp]);
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ space: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  const open = (k, what = null) => { if (!sheet) last.current = document.activeElement; setErr(''); setToast(null); setOne(what); if (k === 'help') helped(); setSheet(k); };
  const shut = (saved) => { if (working.current && saved !== true) return; setSheet(''); setErr(''); goBack.current = true; };
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet && !then.current) { window.history.pushState({ space: true }, ''); if (working.current) return; if (up[sheet]) { setErr(''); setSheet(up[sheet]); } else shut(); return; }
    if (!then.current && back?.()) { window.history.pushState({ space: true }, ''); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next = '') => { then.current = next; setTimeout(() => window.history.back(), 0); };
  useEffect(() => {
    const press = (ev) => {
      if (!sheet || covered) return;
      if (ev.key === 'Escape') return shut();
      if (ev.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll('button:not(:disabled), a[href], input, textarea')], a = all[0], z = all.at(-1);
      if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); } else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, busy]);
  useEffect(() => { if (sheet || !goBack.current) return; goBack.current = false; (last.current?.isConnected ? last.current : head.current)?.focus?.({ preventScroll: true }); }, [sheet]);

  /** One thing at a time, so that two quick taps never save twice. In a sheet, what went wrong is said there. */
  const run = async (what, work, inSheet, again) => {
    if (working.current) return;
    working.current = true; setBusy(what); setErr('');
    try { await work(); } catch (error) {
      if (lost(error)) return;
      if (error.status === 404 || error.status === 409) { working.current = false; if (sheet) shut(); load(true); tell('This changed somewhere else, so it was read again. Please check it.'); } else if (inSheet) setErr(/^(PASSWORD|MFA_CODE)_INVALID$/.test(error.code) ? error.message : words(error, what === 'read' ? 'That didn’t open.' : 'That didn’t save.')); else tell(words(error, 'That didn’t save.'), error.status === 500 ? again : undefined);
    } finally { working.current = false; if (live.current) setBusy(''); }
  };
  /** The same key until it is answered, so trying again after a lost connection never adds it twice. */
  const once = async (path, body, late) => {
    const name = path + JSON.stringify(body), kept = keys.current.get(name) ?? { key: crypto.randomUUID(), more: late?.() ?? {} };
    keys.current.set(name, kept);
    try { const got = await api('POST', path, { ...body, ...kept.more }, kept.key); keys.current.delete(name); return got; } catch (error) { if (error.status && error.status !== 502) keys.current.delete(name); throw error; }
  };
  /** Undo stays on offer when our side answered that nothing was saved. */
  const undone = (work) => { const undo = () => run('undo', async () => { await work(); changed(); tell('Undone'); }, false, undo); return undo; };
  const urgent = (found) => { setWarn(found); helped(); setSheet('warn'); };
  const tab = (i, name) => { if (i === 0) go('home'); else if (i === 1) go('calendar'); else if (i === 2) onLog(); else if (i === 3) go('insights'); else go('ai'); };
  /** Another screen opens on top; coming back lands on the button that led there. */
  const lead = (work) => { shut(); setTimeout(work, 0); };
  return { sheet, setSheet, one, setOne, err, setErr, busy, wait: !!busy, toast, setToast, help, warn, live, box, head, covered, lost, words, tell, changed, open, shut, go, run, once, undone, urgent, tab, lead };
}

/** Her medicines each with its doses; one that cannot be read has none. */
export const wholeMeds = async () => { const list = await quiet(api('GET', '/health/medications')); return list && Promise.all(list.map(async (m) => { const [schedules, doses] = await Promise.all(['schedules', 'doses'].map((k) => quiet(api('GET', `/health/medications/${m.id}/${k}`)))); return { ...m, schedules: schedules ?? [], doses: doses ?? [] }; })); };

/** The summary for her doctor: choose how far back, read it, print it on the website. */
export function useDoctor(sp, { home, name, today, paperFrom, own }) {
  const [span, setSpan] = useState('6'), [mine, setMine] = useState(false), title = `My ${name} summary`, about = `Written on ${say.date(today)} ${today.slice(0, 4)}. ${span === 'all' ? 'Everything recorded' : `The last ${span} months`} in FEMME. These are her own entries. They were not checked by a doctor.`;
  const report = (to) => sp.run('read', async () => { const raw = await api('GET', `${home}/report${rangeOf(to, today)}`); if (sp.live.current) sp.setOne({ raw, span: to }); }, true);
  const start = () => { sp.open('doc'); setSpan('6'); setMine(false); report('6'); }, spans = (to) => { if (sp.wait) return; setSpan(to); report(to); };
  const paper = sp.one?.raw ? [...paperFrom(sp.one.raw), ...(own && mine ? [own.part(sp.one.raw)] : [])] : [];
  /** The browser's own print window, where she can also save it. */
  const print = () => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.setAttribute('aria-hidden', 'true'); document.body.append(f);
    const d = f.contentDocument, add = (to, tag, text) => { const e = d.createElement(tag); if (text) e.textContent = text; to.append(e); return e; };
    d.title = title; add(d.head, 'style', 'body{font:12pt/1.4 system-ui,sans-serif;color:#000;margin:0}h1{font-size:20pt;margin:0 0 4pt}h2{font-size:14pt;margin:16pt 0 4pt;break-after:avoid}p{margin:0 0 3pt;break-inside:avoid}b{display:inline-block;min-width:105pt;font-weight:600}');
    add(d.body, 'h1', title); add(d.body, 'p', `${about}${own && mine ? ` ${own.said}` : ''}`);
    for (const p of paper) { add(d.body, 'h2', `${p.name}: ${p.count.toLowerCase()}`); for (const [day, text] of p.lines) { const l = add(d.body, 'p'); add(l, 'b', day); l.append(` ${text}`); } if (p.cut > 0) add(d.body, 'p', `${p.cut} more are not shown here.`); }
    f.contentWindow.onafterprint = () => f.remove(); f.contentWindow.focus(); f.contentWindow.print();
  };
  const inside = () => {
    if (sp.sheet === 'doc') return <><div className="chips" role="group" aria-label="How far back?">{SPANS.map(([k, n]) => <button key={k} className="chip" aria-pressed={span === k} onClick={() => spans(k)}>{n}</button>)}</div>{sp.err ? <><p className="err" role="alert">{sp.err}</p><div className="two"><button className="go" onClick={() => report(span)}>Try again</button></div></> : sp.one?.span !== span ? <p className="cdo" role="status">Opening…</p> : <><ul className="pcf">{paper.map((p) => <li key={p.key}><span>{p.name}</span><b>{p.count}</b></li>)}</ul>{own ? <button className="sws" role="switch" aria-checked={mine} onClick={() => setMine(!mine)}><span><b>{own.title}</b><span className="s">{own.about}</span></span><span className="sk" aria-hidden="true" /></button> : null}<p className="cdo s">Notes you wrote with a record can be in it too. Nothing is sent. You choose who sees it.</p><div className="two"><button className="go" onClick={() => { sp.setErr(''); sp.setSheet('paper'); }}>Open my summary</button></div></>}</>;
    const none = paper.filter((p) => !p.n);
    return <><p className="cdo s">{about}{own && mine ? ` ${own.said}` : ''}</p>{paper.filter((p) => p.n).map((p) => <div className="pcq" key={p.key}><h3>{p.name}: {p.count}</h3><ul>{p.lines.map(([d, t], i) => <li key={i}><span className="s">{d}</span>{t}</li>)}</ul>{p.cut > 0 ? <p className="s">{p.cut} more are not shown here.</p> : null}</div>)}{none.length ? <p className="cdo s">Nothing recorded{span === 'all' ? '' : ' in this time'}: {none.map((p) => p.name[0].toLowerCase() + p.name.slice(1)).join('; ')}.</p> : null}{native() ? null : <div className="two"><button className="go" onClick={print}>Print or save</button></div>}</>;
  };
  return { start, inside, titles: { doc: `Your ${name} summary`, paper: title } };
}

/** The page around it: header, what is on it, the tabs, one sheet and one message. `ready` is off, failed, wait or open. */
export function Space({ sp, root, name, night, ready, failed, onRetry, off, opening, children, titles, inside, at = 0 }) {
  const { sheet, covered, warn } = sp, title = { help: 'When to get help', warn: warn?.title ?? 'Please get advice about this', ...titles }[sheet], hidden = sheet || covered ? { inert: true } : {};
  return (
    <div className={`fm fu sg mj ev1 cd1 pc1 en1 ${root}${night ? ' night' : ''}`}>
      <main className="scroll" {...hidden}>
        <header className="dh"><button className="icon" aria-label="Back" onClick={() => sp.go()}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={sp.head}>{name}</h1><button className="help" onClick={() => sp.open('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {ready === 'failed' ? <section className="whole" role="alert"><h2>This didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={onRetry}>Try again</button></section>
            : ready === 'wait' ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>{opening ?? `Opening your ${/^[A-Z]{2}/.test(name) ? name : name.toLowerCase()} space`}</p></section> : ready === 'off' ? off : children}
        </div>
      </main>
      <Nav hidden={hidden} at={at} onTab={sp.tab} />
      {sheet && title ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => sp.shut()} />
          <div className={`sheet${sheet === 'paper' || sheet === 'see' ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={sp.box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{title}</h2><button className="icon" key={sheet} aria-label="Close" autoFocus onClick={() => sp.shut()}><Icon d={X} width={2} /></button></div>
            {sheet === 'warn' ? <><p role="alert" style={{ marginTop: 10, fontSize: 18 }}>{warn.body}</p><p className="foot">Your entry is saved.</p><HelpNow resources={sp.help} /></> : inside()}
          </div>
        </>
      ) : null}
      {sp.toast ? <div className="toast" role="status"><span>{sp.toast.what}</span>{sp.toast.undo ? <button disabled={sp.wait} onClick={sp.toast.undo}>Undo</button> : null}</div> : null}
    </div>
  );
}
