'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/you.css';
import '../app/trust.css';
import { api, takeFile } from '../lib/api';
import { COPIES, DAYS, PHRASE, copyName, copyWords, leavingOf, making, phraseFits, shownCopies } from '../lib/mydata.js';
import { HelpNow } from './parts.jsx';
import { handOver, useProof } from './Proof.jsx';
import { Space, native, useSpace } from './space.jsx';

const EXPORTS = '/data-rights/exports', LEAVE = '/data-rights/deletion';

/** Her copy of everything, and leaving: seven days in which nothing is deleted and one tap keeps it all. */
export default function MyData({ today, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [scope, setScope] = useState('ALL'), [typed, setTyped] = useState(''), turnNo = useRef(0), key = useRef(''), kept = useRef(null), sure = useProof(!!data?.mfa);
  const read = async () => { const [mfa, copies, leaving] = await Promise.all([api('GET', '/auth/mfa'), api('GET', EXPORTS), api('GET', LEAVE)]); return { mfa: mfa.enabled, copies: copies.data, leaving: leaving.data }; };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try { const got = await read(); if (sp.live.current && me === turnNo.current) setData(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged, onLog, onClose, onSignedOut }), { run, tell, changed, shut, setErr, wait, busy, err, one, sheet } = sp;
  const again = async () => { const got = await read(); if (sp.live.current) setData(got); }, open = (k, what) => { sure.clear(); setTyped(''); sp.open(k, what); };
  const copies = shownCopies(data?.copies ?? []), busyCopy = copies.some(making), leave = leavingOf(data?.leaving);
  // it is looked at again until it is ready; a connection lost for a moment does not matter
  useEffect(() => { if (!busyCopy) return undefined; const t = setInterval(() => { api('GET', EXPORTS).then((got) => { if (!sp.live.current) return; setData((d) => ({ ...d, copies: got.data })); if (!got.data.some(making) && got.data[0]?.status === 'READY') tell('Your copy is ready'); }).catch(() => {}); }, 2000); return () => clearInterval(t); }, [busyCopy]);
  /** The same key until it is answered, so a lost connection never asks twice. Her password is no part of it. */
  const once = async (path, body) => { key.current ||= crypto.randomUUID(); try { const got = await api('POST', path, body, key.current); key.current = ''; return got; } catch (error) { if (error.status && error.status !== 502) key.current = ''; throw error; } };

  // ---- a copy. What proved it was her is held while this page is open, so that saving it does not ask again
  const ask = () => run('ask', async () => { await sure.run(async (proof) => { await once(EXPORTS, { scope, ...proof }); kept.current = proof; }); await again(); if (!sp.live.current) return; shut(true); sure.clear(); }, true);
  const fetchIt = async (x, proof) => { const blob = await takeFile(`${EXPORTS}/${x.id}/download`, proof); if (sp.live.current) handOver(blob, `femme-${x.scope.toLowerCase()}-${today}.zip`); };
  const save = (x) => { if (!kept.current) return open('save', x); return run(x.id, async () => { try { await fetchIt(x, kept.current); tell('Saved to your downloads'); } catch (error) { if (error.code !== 'PASSWORD_INVALID' && error.code !== 'MFA_STEP_UP_REQUIRED') throw error; kept.current = null; open('save', x); } }); };
  const saveNow = () => run('save', async () => { await sure.run(async (proof) => { await fetchIt(one, proof); kept.current = proof; }); if (!sp.live.current) return; shut(true); sure.clear(); tell('Saved to your downloads'); }, true);
  const remove = (x) => run(`x${x.id}`, async () => { await api('DELETE', `${EXPORTS}/${x.id}`); await again(); if (sp.live.current) tell(making(x) ? 'Stopped' : 'This copy is deleted. Your records stay'); });

  // ---- leaving
  const goAway = () => run('leave', async () => { await sure.run((proof) => once(LEAVE, { kind: 'DELETION', confirm: PHRASE, ...proof })); await again(); if (!sp.live.current) return; shut(true); sure.clear(); setTyped(''); changed(); tell('Nothing is deleted yet. You have 7 days'); }, true);
  const stay = () => run('stay', async () => { await api('POST', `${LEAVE}/cancel`); await again(); changed(); if (sp.live.current) tell('Good. Everything stays'); });

  const wrong = err ? <p className="err" role="alert">{err}</p> : null;
  const page = () => <>
    <div className="yum">{leave ? <section className="mdl" aria-label="Your account is being deleted"><h2>{leave.words}</h2><ol aria-hidden="true">{Array.from({ length: DAYS }, (_, i) => <li key={i} className={i < leave.gone ? 'past' : undefined} />)}</ol><p>Your account and everything in it is deleted on {leave.day}, at {leave.time}. Until then nothing is gone and you can go on using FEMME.</p>{leave.stop ? <button className="go" disabled={wait} onClick={stay}>{busy === 'stay' ? 'One moment…' : 'Keep my account'}</button> : null}</section> : null}
      <section className="mdf" aria-label="A copy of everything"><div><h2 className="fph">It’s yours. Take it with you.</h2><p>One file with everything you recorded, to keep or to use somewhere else.</p>{busyCopy ? <p className="mdb" role="status"><span aria-hidden="true" />Putting your copy together…</p> : <button className="go trg" onClick={() => { setScope('ALL'); open('ask'); }}>Make my copy</button>}</div></section></div>
    <div className="wkr">{copies.length ? <section aria-label="Your copies"><h2>Your copies</h2><ul className="scd">{copies.map((x) => <li key={x.id}><span><b>{copyName(x.scope)}</b><span className="s">{copyWords(x)}</span></span>{x.status === 'READY' && !native() ? <button className="go mds" disabled={wait} aria-label={`Save: ${copyName(x.scope)}`} onClick={() => save(x)}>{busy === x.id ? 'Saving…' : 'Save'}</button> : null}{x.status === 'FAILED' ? null : <button className="txt" disabled={wait} aria-label={`${making(x) ? 'Stop' : 'Delete'}: ${copyName(x.scope)}`} onClick={() => remove(x)}>{making(x) ? 'Stop' : 'Delete'}</button>}</li>)}</ul>{native() ? <p className="foot">Open FEMME’s website on a computer to save the file.</p> : <p className="foot">The file has no lock on it. Keep it where only you can reach it.</p>}</section> : null}
      <section aria-label="What is in it"><h2>What is in it</h2><ul className="mdi"><li><b>Your records</b><span className="s">As tables for a spreadsheet, and in a form other apps can read</span></li><li><b>Your reports and pictures</b><span className="s">The same files you added</span></li><li><b>Your chats, choices and permissions</b><span className="s">And every change you made to a record</span></li></ul><p className="foot">Not in it: your password, and anything about other people.</p></section>
      {leave ? null : <section aria-label="Delete my account"><h2>Delete my account</h2><p className="cdo">Everything goes: your records, files, chats and permissions. You have 7 days to change your mind.</p><button className="ln trg" onClick={() => open('leave')}>Delete my account</button></section>}</div></>;

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'ask') return <form onSubmit={(e) => { e.preventDefault(); if (sure.full()) ask(); }}><div className="pfo" role="radiogroup" aria-label="What should be in it?">{COPIES.map(([k, n, about]) => <button type="button" key={k} role="radio" aria-checked={scope === k} onClick={() => { setErr(''); setScope(k); }}><span><b>{n}</b><span className="s">{about}</span></span><i aria-hidden="true" /></button>)}</div>{sure.fields()}<p className="foot">It is ready in a moment and stays here for a day.</p>{wrong}<div className="two"><button className="go" disabled={wait || !sure.full()}>{wait ? 'One moment…' : 'Make my copy'}</button></div></form>;
    if (sheet === 'save') return <form onSubmit={(e) => { e.preventDefault(); if (sure.full()) saveNow(); }}><p className="cdo">Everything about you is in this file, so FEMME makes sure it is you.</p>{sure.fields()}{wrong}<div className="two"><button className="go" disabled={wait || !sure.full()}>{wait ? 'Saving…' : 'Save the file'}</button></div></form>;
    if (sheet === 'leave') return <form onSubmit={(e) => { e.preventDefault(); if (phraseFits(typed) && sure.full()) goAway(); }}><p className="cdo">After 7 days this can’t be undone, by you or by FEMME. Copies in our backups go when the backups expire.</p>{copies.some((x) => x.scope === 'ALL' && x.status === 'READY') ? null : <p className="foot">You have not taken a copy yet. You still can during the 7 days.</p>}<label className="cdf">Type {PHRASE}<input className="inp" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={typed} onChange={(e) => { setErr(''); setTyped(e.target.value); }} /></label>{sure.fields()}{wrong}<div className="two"><button className="go" disabled={wait || !phraseFits(typed) || !sure.full()}>{wait ? 'One moment…' : 'Delete my account'}</button><button type="button" className="ln" onClick={() => shut()}>Keep it</button></div></form>;
    return null;
  };
  return <Space sp={sp} root="yu1 dr1 pf1 tr1 xp1" name="Your data" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your data" titles={{ ask: 'What should be in it?', save: 'Is it you?', leave: 'Delete your account?' }} inside={inside}>{data ? page() : null}</Space>;
}
