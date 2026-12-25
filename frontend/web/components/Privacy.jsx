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
import '../app/trust.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { AFTER, KEEPS, pastOf, readCentre, saidWords } from '../lib/privacy.js';
import { HelpNow, Icon } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';

const PETAL = 'M0 0C-17-26-15-72 0-104 15-72 17-26 0 0z';

/** What she allows. A flower of her permissions, one petal each; every one can be read, given and taken back. `onOpen` opens another screen on top. */
export default function Privacy({ night, covered, stamp, onOpen, onLog, onChanged, onClose, onSignedOut }) {
  const [centre, setCentre] = useState(null), [failed, setFailed] = useState(''), [wiped, setWiped] = useState([]), turnNo = useRef(0);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setCentre(null); }
    try { const got = await api('GET', '/consent/centre'); if (sp.live.current && me === turnNo.current) setCentre(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { wipe: 'one' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, changed, open, shut, wait, busy, err, one, sheet } = sp;
  const got = readCentre(centre), past = pastOf(centre), now = one ? [...got.all, ...got.extra].find((x) => x.key === one) : null;
  const again = async () => { const c = await api('GET', '/consent/centre'); if (sp.live.current) setCentre(c); return c; };

  // ---- a yes, and taking it back. What FEMME AI remembers also has a switch of its own there, so the two never disagree
  const memory = (key, on) => (key === 'AI_MEMORY_RETENTION' ? api('PATCH', '/ai/settings', { memoryEnabled: on }) : null);
  const say = async (key, yes) => {
    const p = readCentre(await api('GET', '/consent/centre')), x = [...p.all, ...p.extra].find((i) => i.key === key)?.p;
    if (x && x.decision.authorised !== yes) await (yes ? api('POST', '/consent/grant', { policyId: x.actions.grantPolicyId, accepted: true }) : api('POST', `/consent/${x.actions.withdrawDecisionId ?? x.decision.currentDecisionId}/withdraw`));
    await memory(key, yes); await again();
  };
  const back = (key, yes) => sp.undone(() => say(key, yes));
  const allow = (x) => run('yes', async () => { await say(x.key, true); if (!sp.live.current) return; setWiped((w) => w.filter((k) => k !== x.key)); shut(true); changed(); tell('Switched on', back(x.key, false)); }, true);
  const stop = (x, inSheet) => run(x.key, async () => { await say(x.key, false); if (!sp.live.current) return; if (inSheet && !KEEPS.includes(x.key)) shut(true); changed(); tell('Switched off', back(x.key, true)); }, inSheet);
  const wipe = (x) => run('wipe', async () => { const r = await api('DELETE', `/data-rights/derived/${x.key}`); if (!sp.live.current) return; setWiped((w) => [...w, x.key]); shut(true); changed(); const n = r.findingsRemoved + r.olderEstimatesRemoved; tell(n ? `Deleted. ${many(n, 'result')} ${n === 1 ? 'is' : 'are'} gone` : 'There was nothing to delete'); }, true);

  const chev = <Icon d={RIGHT} size={20} width={2} />, wrong = err ? <p className="err" role="alert">{err}</p> : null, all = got.all, step = 164 / Math.max(1, all.length - 1);
  const row = (x) => <li key={x.key} className={x.on ? undefined : 'no'}><div><button className="drn" onClick={() => open('one', x.key)}><span><b>{x.title}</b><span className="s">{x.waits ? `Has no effect until “${x.waits}” is on` : x.again ? 'The text has changed. Please read it again.' : x.about}</span></span></button><button className="drs" role="switch" aria-checked={x.on} aria-label={x.title} disabled={wait} onClick={() => (x.on ? stop(x) : open('one', x.key))}><span className="sk" aria-hidden="true" /></button></div></li>;
  const page = () => <>
    <div className="yum"><section aria-label="In short"><svg className="trf" viewBox="0 0 260 132" role="img" aria-label={`${got.on} of ${all.length} permissions are on`}><g transform="translate(130 124)">{all.map((x, i) => <path key={x.key} d={PETAL} className={x.on ? 'on' : undefined} transform={`rotate(${-82 + step * i})`} />)}</g></svg>
      <h2 className="fph trh">{got.on ? <>You said yes to {got.on} of {all.length}</> : 'Everything here is off'}</h2><p className="cdo">Each petal is one permission. FEMME works without any of them, and you can change your mind at any time.</p></section>
      <ul className="trk"><li><b>Nobody else gets in from here.</b> Nothing on this page lets another person open your records.</li><li><b>Your records stay yours.</b> You can see, change and delete them whatever you choose here.</li></ul>
      <ul className="yul"><li><button onClick={() => onOpen('security')}><span><b>Security</b><span className="s">Your devices, your password, a second step</span></span>{chev}</button></li><li><button onClick={() => onOpen('data')}><span><b>Your data</b><span className="s">Take a copy, or delete your account</span></span>{chev}</button></li></ul></div>
    <div className="wkr">{got.groups.map((g) => <section key={g.name} aria-label={g.name}><h2>{g.name}</h2><ul className="drl">{g.items.map(row)}</ul>{g.name === 'FEMME AI' && g.items[0].on ? <button className="txt" onClick={() => sp.go('ai')}>Choose the records it reads, in FEMME AI</button> : null}</section>)}
      {got.extra.length ? <section aria-label="Not used today"><h2>Not used today</h2><ul className="drl">{got.extra.map(row)}</ul></section> : null}
      {past.length ? <section aria-label="Your answers so far"><details className="pfd trp"><summary>Your answers so far: {past.length}</summary><ul>{past.slice(0, 40).map((x) => <li key={x.id}><span>{x.name}<span className="s">{saidWords(x)}</span></span></li>)}</ul></details></section> : null}</div></>;

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (!now) return null;
    if (sheet === 'wipe') return <><p className="cdo">Everything FEMME worked out under this permission is deleted. This can’t be undone. What you recorded yourself stays.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={() => wipe(now)}>{wait ? 'Deleting…' : 'Delete it'}</button><button className="ln" onClick={() => sp.setSheet('one')}>Keep it</button></div></>;
    const policy = now.p.policy;
    return <><p className="cdo">{now.about}</p>{AFTER[now.key] ? <p className="foot"><b>{now.on ? 'If you switch it off:' : 'If you switch it off later:'}</b> {AFTER[now.key]}</p> : null}
      {policy ? <details className="pfd trp" key={now.key}><summary>Read the full permission</summary><p className="cdo">{policy.policyText}</p><p className="foot">Version {policy.version}.{policy.legallyReviewed ? '' : ' This is a demonstration text. A lawyer has not checked it yet.'}</p></details> : null}{wrong}
      <div className="two">{now.on ? <button className="go" disabled={wait} onClick={() => stop(now, true)}>{busy ? 'One moment…' : 'Switch it off'}</button> : <button className="go" disabled={wait || !now.p.actions.canGrant} onClick={() => allow(now)}>{busy === 'yes' ? 'One moment…' : 'Yes, allow this'}</button>}<button className="ln" onClick={() => shut()}>{now.on ? 'Leave it on' : 'Not now'}</button></div>
      {!now.on && now.p.decision.state === 'WITHDRAWN' && KEEPS.includes(now.key) && !wiped.includes(now.key) ? <button className="txt" onClick={() => { sp.setErr(''); sp.setSheet('wipe'); }}>Delete what FEMME worked out</button> : null}</>;
  };
  return <Space sp={sp} root="yu1 dr1 pf1 tr1 pv1" name="Privacy" night={night} ready={failed ? 'failed' : centre ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your permissions" titles={{ one: now?.title, wipe: 'Delete what FEMME worked out?' }} inside={inside}>{centre ? page() : null}</Space>;
}
