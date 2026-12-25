'use client';
import { useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/you.css';
import { api } from '../lib/api';
import { ACTIONS } from '../lib/day.js';
import { BUTTONS, MOST_BUTTONS, PLACES, TALK, TOPICS, didWords, flipped, layoutFor, learning, mine, moved, orderOf, titleOf, undoable, valueWords, worth } from '../lib/personal.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const HOME = '/personalisation', SET = '/health/profile/me/preferences', UP = 'M12 19V6M6 11l6-6 6 6', DOWN = 'M12 5v13M6 13l6 6 6-6', nameOf = (k) => ACTIONS[k]?.[1] ?? k;

/** How she wants FEMME: a small Today that changes as she does, her buttons and order, how it talks, and what it may learn. Nothing here is about her health. */
export default function Personal({ stage, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [keys, setKeys] = useState([]), [near, setNear] = useState([]), turnNo = useRef(0), pregnant = stage === 'PREGNANT';
  const read = async () => { const [view, exp, settings, log, centre] = await Promise.all([api('GET', HOME), api('GET', `${HOME}/experience`), quiet(api('GET', SET)), quiet(api('GET', `${HOME}/changelog?limit=30`)), quiet(api('GET', '/consent/centre'))]); return { view, exp, settings, log: mine(log ?? []), permit: centre?.purposes?.find((p) => p.key === 'PERSONALISATION') ?? null }; };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try { const got = await read(); if (sp.live.current && me === turnNo.current) setData(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, wait, busy, err, sheet } = sp;
  const again = async () => { const got = await read(); if (sp.live.current) setData(got); };

  // ---- a choice, and taking it back
  const back = (key) => undone(async () => { await api('POST', `${HOME}/preferences/${key}/revert`); await again(); });
  const keep = (what, key, value, said, inSheet) => run(what, async () => { await api('PUT', `${HOME}/preferences/${key}`, { value }); await again(); if (!sp.live.current) return; if (inSheet) shut(true); changed(); tell(said, back(key)); }, inSheet);
  const exp = data?.exp, buttons = exp?.quickActions.items ?? [], order = orderOf(exp?.layout, pregnant), topics = exp?.contentEmphasis ?? [], auto = exp?.adaptation?.mode === 'AUTO', c = data?.view.collection;
  const fits = BUTTONS.filter((k) => k !== 'log-period' || !pregnant);
  const same = (a, b) => a.join() === b.join();
  const topic = (k) => { const next = topics.includes(k) ? topics.filter((t) => t !== k) : [...topics, k]; if (next.length > 4) return tell('Choose up to 4.'); if (next.length) return keep(`e${k}`, 'content.emphasis', next, 'Saved'); return run(`e${k}`, async () => { await api('DELETE', `${HOME}/preferences/content.emphasis`); await again(); changed(); if (sp.live.current) tell('Saved', back('content.emphasis')); }); };
  const talk = (k, v) => { const was = data.settings[k]; run(`t${k}`, async () => { const got = await api('PATCH', SET, { expectedVersion: data.settings.version, [k]: v }); if (!sp.live.current) return; setData((d) => ({ ...d, settings: { ...d.settings, ...got } })); changed(); tell('Saved', undone(async () => { const old = await api('PATCH', SET, { expectedVersion: got.version, [k]: was }); setData((d) => ({ ...d, settings: { ...d.settings, ...old } })); })); }); };

  // ---- what FEMME suggests and counts
  const answer = (s, yes) => run(`${yes}${s.key}`, async () => { await api('POST', `${HOME}/suggestions/${s.key}/${yes ? 'accept' : 'reject'}`, { expectedVersion: s.version }); await again(); changed(); if (sp.live.current) tell(yes ? 'Done. Today has changed' : 'OK. FEMME won’t ask again for a month', back(s.key)); });
  const learn = () => run('learn', async () => { const p = data.permit; if (c.consent) await api('POST', `/consent/${p.decision.currentDecisionId}/withdraw`); else await api('POST', '/consent/grant', { policyId: p.actions?.grantPolicyId ?? p.policy.id, accepted: true }); await again(); changed(); if (sp.live.current) tell(c.consent ? 'FEMME has stopped counting' : 'FEMME counts what you open, and nothing else'); });
  const pause = () => run('pause', async () => { await api('POST', `${HOME}/collection/${c.paused ? 'resume' : 'pause'}`); await again(); if (sp.live.current) tell(c.paused ? 'Counting again' : 'Paused'); });
  const forget = () => run('forget', async () => { await api('DELETE', `${HOME}/engagement`); await again(); if (!sp.live.current) return; shut(true); tell('The counts are deleted'); }, true);
  const start = (level) => run(level, async () => { await api('POST', `${HOME}/reset`, { level }); await again(); if (!sp.live.current) return; shut(true); changed(); tell('Back to the start'); }, true);

  const wrong = err ? <p className="err" role="alert">{err}</p> : null, offers = data ? worth(data.view.suggestions) : [], log = data?.log ?? [], can = undoable(log);
  const small = (list, places, live) => <div className="psp" aria-hidden="true"><svg className="psd" viewBox="0 0 100 62"><path d="M50 60C31 47 31 20 50 3c19 17 19 44 0 57z"/><path d="M50 60C26 58 13 42 14 18c20 5 33 20 36 42z"/><path d="M50 60c24-2 37-18 36-42-20 5-33 20-36 42z"/></svg><div className="psl"><span /><span /></div><div className="psb">{list.slice(0, 6).map((k) => <span key={k}><Icon d={ACTIONS[k]?.[2]} size={20} width={1.8} /><em>{nameOf(k)}</em></span>)}</div><ol>{places.slice(0, live ? 9 : 5).map((k, i) => <li key={k}><b>{i + 1}</b>{PLACES[k]}</li>)}</ol></div>;
  const page = () => <>
    <div className="yum"><section className="psw" aria-label="Your Today"><div className="psx"><h2 className="fph">Make Today yours</h2><p className="cdo">The most useful things first. Nothing is ever taken away, only moved.</p><div className="psv"><button className="go" onClick={() => { setKeys(buttons.filter((k) => fits.includes(k))); open('keys'); }}>Choose my buttons</button><button className="ln" onClick={() => { setNear(order.near); open('order'); }}>Change the order</button></div></div>{small(buttons.filter((k) => fits.includes(k)), order.near)}</section></div>
    <div className="wkr">
      {offers.length ? <section aria-label="FEMME suggests"><h2>FEMME suggests</h2><ul className="pso">{offers.map((s) => <li key={s.key}><b>{titleOf(s)}</b><p>{valueWords(s.key, s.value, nameOf)}</p><p className="s">{s.why}</p><div><button className="chip" aria-pressed="true" disabled={wait} aria-label={`Use this: ${titleOf(s)}`} onClick={() => answer(s, true)}>Use this</button><button className="chip" disabled={wait} aria-label={`No thanks: ${titleOf(s)}`} onClick={() => answer(s, false)}>No thanks</button></div></li>)}</ul></section> : null}
      {data.settings ? <section aria-label="How FEMME talks to you"><h2>How FEMME talks to you</h2>{TALK.map(([k, name, l]) => <div className="pst" key={k}><p id={`ps-${k}`}>{name}</p><div className="seg" role="group" aria-labelledby={`ps-${k}`}>{l.map(([v, n]) => <button key={v} aria-pressed={data.settings[k] === v} disabled={wait} onClick={() => data.settings[k] !== v && talk(k, v)}>{n}</button>)}</div></div>)}
        <p className="pst" id="ps-top">What should come first when FEMME AI explains something?</p><div className="psn" role="group" aria-labelledby="ps-top">{TOPICS.filter(([k]) => k !== 'pregnancy' || pregnant).map(([k, n]) => <button key={k} className="chip" aria-pressed={topics.includes(k)} disabled={wait} onClick={() => topic(k)}>{n}</button>)}</div></section> : null}
      <section aria-label="Learning from how you use FEMME"><h2>Learning from how you use FEMME</h2><p className="cdo">{learning(c)}</p>{data.permit ? <button className="sws" role="switch" aria-checked={c.consent} disabled={wait} onClick={learn}><span><b>Count what I open</b><span className="s">Which places and buttons, one number a day. Never what you write, and never a sign of anything about your health.</span></span><span className="sk" aria-hidden="true" /></button> : null}
        {c.consent ? <button className="sws" role="switch" aria-checked={auto} disabled={wait} onClick={() => keep('auto', 'adaptation.mode', auto ? 'SUGGEST' : 'AUTO', auto ? 'FEMME asks first' : 'FEMME may change Today by itself')}><span><b>Change Today without asking</b><span className="s">Off: FEMME suggests, you decide. You can always undo it.</span></span><span className="sk" aria-hidden="true" /></button> : null}
        <div className="psq">{c.consent ? <button className="txt" disabled={wait} onClick={pause}>{c.paused ? 'Start counting again' : 'Pause for now'}</button> : null}{c.daysHeld ? <button className="txt" onClick={() => open('forget')}>Delete the counts</button> : null}</div></section>
      {log.length ? <section aria-label="What changed"><h2>What changed</h2><ul className="psc">{log.slice(0, 6).map((x) => <li key={x.id}><span><b>{titleOf(x)}</b><span className="s">{didWords(x)}</span></span>{can.has(x.id) ? <button className="txt" disabled={wait} aria-label={`Undo: ${titleOf(x)}`} onClick={() => run(x.id, async () => { await api('POST', `${HOME}/preferences/${x.key}/revert`); await again(); changed(); if (sp.live.current) tell('Undone'); })}>Undo</button> : null}</li>)}</ul></section> : null}
      <section><button className="txt" onClick={() => open('reset')}>Start again from the beginning</button></section></div></>;

  const shift1 = (i, by, k) => { setErr(''); setNear(moved(near, i, by)); setTimeout(() => { const row = document.getElementById(`ps-o-${k}`), b = row?.querySelectorAll('button')[by < 0 ? 0 : 1]; (b && !b.disabled ? b : row?.querySelector('button:not(:disabled)'))?.focus(); }, 0); };
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'keys') return <><p className="cdo s">Choose up to {MOST_BUTTONS}. The first two are the big ones on Today.</p><p className="vh" role="status">{keys.length} of {MOST_BUTTONS} chosen</p><div className="psk">{fits.map((k) => { const at = keys.indexOf(k); return <button key={k} aria-pressed={at >= 0} disabled={at < 0 && keys.length >= MOST_BUTTONS} onClick={() => { setErr(''); setKeys(flipped(keys, k)); }}><Icon d={ACTIONS[k][2]} size={28} width={1.7} /><span>{nameOf(k)}</span>{at >= 0 ? <i>{at + 1}</i> : null}</button>; })}</div>{wrong}<div className="two"><button className="go" disabled={wait} onClick={() => (same(keys, buttons) ? shut() : keep('save', 'quickActions', keys, 'Your buttons are changed', true))}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
    if (sheet === 'order') { const rest = Object.keys(PLACES).filter((k) => !near.includes(k) && (k !== 'pregnancy' || pregnant)); return <><p className="cdo s">This is the order of your places at the end of Today.</p><ol className="psr">{near.map((k, i) => <li key={k} id={`ps-o-${k}`}><span>{PLACES[k]}</span><button aria-label={`Move up: ${PLACES[k]}`} disabled={!i} onClick={() => shift1(i, -1, k)}><Icon d={UP} size={22} width={2} /></button><button aria-label={`Move down: ${PLACES[k]}`} disabled={i === near.length - 1} onClick={() => shift1(i, 1, k)}><Icon d={DOWN} size={22} width={2} /></button><button className="txt" aria-label={`Put under More: ${PLACES[k]}`} disabled={near.length < 2} onClick={() => setNear(near.filter((x) => x !== k))}>Later</button></li>)}</ol>{rest.length ? <><h3 className="psh">Under “More places”</h3><div className="psn">{rest.map((k) => <button key={k} className="chip" aria-label={`Bring back: ${PLACES[k]}`} onClick={() => setNear([...near, k])}>+ {PLACES[k]}</button>)}</div></> : null}{wrong}<div className="two"><button className="go" disabled={wait} onClick={() => (same(near, order.near) ? shut() : keep('save', 'dashboard.layout', layoutFor(near, exp.layout), 'Your order is changed', true))}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>; }
    if (sheet === 'forget') return <><p className="cdo">FEMME forgets which places and buttons you used. Your choices and your health records stay.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={forget}>Delete the counts</button><button className="ln" onClick={() => shut()}>Keep them</button></div></>;
    if (sheet === 'reset') return <><p className="cdo">Your buttons, order and topics go back to how they were. Your health records stay.</p>{wrong}<div className="psz"><button className="go" disabled={wait} onClick={() => start('INFERRED')}>Only what FEMME suggested</button><button className="ln" disabled={wait} onClick={() => start('MINE')}>Everything I chose too</button><button className="ln" disabled={wait} onClick={() => start('ALL')}>Everything, and the counts</button></div></>;
    return null;
  };
  return <Space sp={sp} root="yu1 ps1" name="Make FEMME yours" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your choices" titles={{ keys: 'Your buttons', order: 'The order of your places', forget: 'Delete the counts?', reset: 'Start again?' }} inside={inside}>{data ? page() : null}</Space>;
}
