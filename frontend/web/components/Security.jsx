'use client';
import { useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/you.css';
import '../app/trust.css';
import { api, emailIsIn } from '../lib/api';
import { many, say } from '../lib/calendar.js';
import { dayYear } from '../lib/doctor.js';
import { qr, qrPath } from '../lib/qr.js';
import { deviceName, digits, eventOf, grouped, isPhone, provedUntil, spareFile } from '../lib/security.js';
import { whenSaid } from '../lib/talk.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { NO_EMAIL, handOver, useProof } from './Proof.jsx';
import { RIGHT, Space, native, useSpace } from './space.jsx';

const LOCK = 'M6.500 11h11a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18.500v-6A1.500 1.500 0 0 1 6.500 11zM8 11V8a4 4 0 0 1 8 0v3', OPEN = 'M6.500 11h11a1.500 1.500 0 0 1 1.500 1.500v6a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 18.500v-6A1.500 1.500 0 0 1 6.500 11zM8 11V7a4 4 0 0 1 7.700-1.500', PHONE = 'M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2', SCREEN = 'M5 5h14a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 17H5a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 5 5zM9 20.500h6';
const FEW = 5;

/** The two locks on her account, the devices that are signed in, and what happened. `onOpen` opens another screen on top. */
export default function Security({ today, night, covered, stamp, onLog, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [every, setEvery] = useState(false), [make, setMake] = useState(null), [code, setCode] = useState(''), [codes, setCodes] = useState(null), turnNo = useRef(0), sure = useProof(!!data?.mfa.enabled);
  const read = async () => { const [mfa, sessions, log] = await Promise.all([api('GET', '/auth/mfa'), api('GET', '/auth/sessions'), quiet(api('GET', `/auth/security-events?limit=${FEW}`))]); return { mfa, devices: [...sessions.data].sort((a, b) => b.current - a.current), log: log?.data.map(eventOf) ?? null, more: log?.nextCursor ?? null }; };
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try { const got = await read(); if (sp.live.current && me === turnNo.current) setData(got); } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const drop = () => { setMake(null); setCode(''); setCodes(null); sure.clear(); };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged: () => {}, onLog, onClose, onSignedOut }), { run, tell, shut, setErr, wait, busy, err, one, sheet } = sp;
  const again = async () => { const got = await read(); if (sp.live.current) setData(got); }, open = (k, what) => { drop(); sp.open(k, what); }, on = data?.mfa.enabled;

  // ---- the second lock
  const start = () => run('start', async () => { const got = await api('POST', '/auth/mfa/totp/setup', { password: sure.pw }); if (!sp.live.current) return; sure.clear(); setMake(got); sp.setSheet('scan'); }, true);
  const confirm = () => run('confirm', async () => { try { const got = await api('POST', '/auth/mfa/totp/confirm', { code }); if (!sp.live.current) return; provedUntil(new Date(Date.now() + 6e5).toISOString()); setMake(null); setCodes(got.recoveryCodes); sp.setSheet('codes'); await again(); } catch (error) { setCode(''); throw error.code === 'MFA_CODE_INVALID' ? Object.assign(error, { message: 'That code is not right. Wait for the next one and try again.' }) : error; } }, true);
  const fresh = () => run('fresh', async () => { const got = await sure.run(() => api('POST', '/auth/mfa/recovery-codes')); if (!sp.live.current) return; setCodes(got.recoveryCodes); sp.setSheet('codes'); await again(); }, true);
  const off = () => run('off', async () => { await sure.run(() => api('POST', '/auth/mfa/disable', { password: sure.pw })); provedUntil(null); await again(); if (!sp.live.current) return; shut(true); drop(); tell('The second step is off'); }, true);
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); tell('Copied'); } catch { setErr('This could not be copied. Please write it down.'); } };

  // ---- her devices
  const end = (d) => run('end', async () => { await api('DELETE', `/auth/sessions/${d.id}`); await again(); if (!sp.live.current) return; shut(true); tell('Signed out there'); }, true);
  const others = () => run('others', async () => { const r = await api('DELETE', '/auth/sessions?keepCurrent=true'); await again(); if (!sp.live.current) return; shut(true); tell(r ? 'Only this device is signed in now' : 'Done'); }, true);
  const older = () => run('older', async () => { const got = await api('GET', `/auth/security-events?limit=20&cursor=${encodeURIComponent(data.more)}`); if (sp.live.current) setData((d) => ({ ...d, log: [...d.log, ...got.data.map(eventOf)], more: got.nextCursor })); });
  const link = () => run('link', async () => { await api('POST', '/auth/password-reset/request', { email: emailIsIn() }); if (!sp.live.current) return; shut(true); tell('Sent. Look in your email, and in spam too'); }, true);
  /** The server signs out every device, this one too, and emails a link. */
  const lock = () => run('lock', async () => { await api('POST', '/auth/lockdown'); onSignedOut(); }, true);

  const picture = useMemo(() => { const m = make ? qr(make.otpauthUri) : null; return m ? { size: m.length, d: qrPath(m) } : null; }, [make]);
  const chev = <Icon d={RIGHT} size={20} width={2} />, wrong = err ? <p className="err" role="alert">{err}</p> : null, list = data?.devices ?? [], shown = every ? list : list.slice(0, FEW), phone = typeof navigator !== 'undefined' && isPhone(navigator.userAgent);
  const go = (name, about, k) => <li><button onClick={() => open(k)}><span><b>{name}</b><span className="s">{about}</span></span>{chev}</button></li>;
  const page = () => <>
    <div className="yum"><section aria-label="Your two locks"><div className="scl"><div className="on"><Icon d={LOCK} size={54} width={1.5} /><b>Your password</b><span>On</span></div><i aria-hidden="true" /><div className={on ? 'on' : undefined}><Icon d={on ? LOCK : OPEN} size={54} width={1.5} /><b>A code from your phone</b><span>{on ? 'On' : 'Off'}</span></div></div>
      <h2 className="fph trh">{on ? 'Two locks on your records' : 'Add a second lock'}</h2><p className="cdo">{on ? 'Someone who learns your password still can’t get in.' : 'With a code from your phone, someone who learns your password still can’t get in.'}</p>
      {on ? <p className="foot">On since {dayYear(data.mfa.enabledAt)}. {many(data.mfa.recoveryCodesRemaining, 'spare code')} left.</p> : <button className="go trg" onClick={() => open('two')}>Set it up</button>}</section>
      <ul className="yul">{on ? <>{go('New spare codes', 'The old ones stop working', 'fresh')}{go('Switch the second step off', 'Only your password would be left', 'off')}</> : null}{NO_EMAIL ? null : <>{go('Change my password', 'We email you a link', 'link')}{go('Someone got into my account', 'Lock it now', 'lock')}</>}</ul>{NO_EMAIL ? <p className="foot">This copy of FEMME sends no email, so a password can’t be changed here.</p> : null}</div>
    <div className="wkr"><section aria-label="Signed in now"><h2>Signed in now</h2><ul className="scd">{shown.map((d) => <li key={d.id}><Icon d={isPhone(d.userAgent) ? PHONE : SCREEN} size={30} width={1.6} /><span><b>{deviceName(d.userAgent)}</b><span className="s">{d.current ? 'This device' : `Last used: ${whenSaid(d.lastUsedAt ?? d.createdAt)}`}</span></span>{d.current ? null : <button className="ln" aria-label={`Sign out: ${deviceName(d.userAgent)}`} onClick={() => open('end', d)}>Sign out</button>}</li>)}</ul>
      <div className="psq">{list.length > FEW ? <button className="txt" onClick={() => setEvery(!every)}>{every ? 'Show fewer' : `Show all ${list.length}`}</button> : null}{list.length > 1 ? <button className="txt" onClick={() => open('others')}>Sign out everywhere else</button> : null}</div></section>
      {data.log ? <section aria-label="What happened"><h2>What happened</h2>{data.log.length ? <ul className="sce">{data.log.map((e) => <li key={e.id} className={e.mark ? 'mark' : undefined}><b>{e.name}</b><span className="s">{[whenSaid(e.at), e.where].filter(Boolean).join('. ')}</span></li>)}</ul> : <p className="cdo">Nothing yet.</p>}{data.more ? <button className="txt" disabled={wait} onClick={older}>{busy === 'older' ? 'Opening…' : 'Show older'}</button> : null}<p className="foot">{NO_EMAIL ? 'Something you don’t know? Sign out everywhere else and add the second lock.' : 'Something you don’t know? Lock your account.'}</p></section> : null}</div></>;

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'two') return <form onSubmit={(e) => { e.preventDefault(); if (sure.pw) start(); }}><p className="cdo">You need an authenticator app on your phone. Any of them works. It shows a new code every 30 seconds, also without internet.</p>{sure.fields()}{NO_EMAIL ? null : <p className="foot">Signed up with Google? Choose a password first, under “Change my password”.</p>}{wrong}<div className="two"><button className="go" disabled={wait || !sure.pw}>{wait ? 'One moment…' : 'Continue'}</button></div></form>;
    if (sheet === 'scan' && make) return <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) confirm(); }}><p className="cdo">{phone ? 'Open your authenticator app from here, or type the key into it.' : 'Scan this with the authenticator app on your phone.'}</p>
      {phone ? <a className="go trg" href={make.otpauthUri}>Open my app</a> : picture ? <svg className="scq" viewBox={`-3 -3 ${picture.size + 6} ${picture.size + 6}`} role="img" aria-label="The code to scan" shapeRendering="crispEdges"><path d={picture.d} /></svg> : null}
      <details className="pfd trp" open={phone}><summary>Type the key instead</summary><p className="sck">{grouped(make.secret)}</p><button type="button" className="txt" onClick={() => copy(make.secret)}>Copy the key</button></details>
      <label className="cdf">The 6 digits it shows now<input className="inp trc" inputMode="numeric" autoComplete="one-time-code" maxLength={11} value={code} onChange={(e) => { setErr(''); setCode(digits(e.target.value)); }} /></label>{wrong}<div className="two"><button className="go" disabled={wait || code.length !== 6}>{wait ? 'Checking…' : 'Switch it on'}</button></div></form>;
    if (sheet === 'codes' && codes) return <><p className="cdo">If you lose your phone, one of these lets you in. Each works once. <b>They are shown only now.</b></p><ol className="scc">{codes.map((c) => <li key={c}>{c}</li>)}</ol>{wrong}<div className="psz">{native() ? null : <button className="go" onClick={() => handOver(new Blob([spareFile(codes, `${say.date(today)} ${today.slice(0, 4)}`)], { type: 'text/plain' }), 'femme-spare-codes.txt')}>Save as a file</button>}<button className="ln" onClick={() => copy(codes.join('\n'))}>Copy them</button><button className="ln" onClick={() => { shut(); drop(); tell('Your second step is on'); }}>I have kept them safe</button></div></>;
    if (sheet === 'fresh') return <form onSubmit={(e) => { e.preventDefault(); if (sure.full()) fresh(); }}><p className="cdo">You get ten new codes. The ones you kept before stop working.</p>{sure.fields()}{wrong}<div className="two"><button className="go" disabled={wait || !sure.full()}>{wait ? 'One moment…' : 'Make new codes'}</button></div></form>;
    if (sheet === 'off') return <form onSubmit={(e) => { e.preventDefault(); if (sure.full(true)) off(); }}><p className="cdo">Then your password alone opens your records. Your spare codes stop working too.</p>{sure.fields(true)}{wrong}<div className="two"><button className="go" disabled={wait || !sure.full(true)}>{wait ? 'One moment…' : 'Switch it off'}</button><button type="button" className="ln" onClick={() => shut()}>Leave it on</button></div></form>;
    if (sheet === 'end') return <><p className="cdo">{deviceName(one.userAgent)}, signed in {whenSaid(one.createdAt).toLowerCase().startsWith('today') ? 'today' : `on ${dayYear(one.createdAt)}`}. It has to sign in again to see your records.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={() => end(one)}>{wait ? 'One moment…' : 'Sign it out'}</button><button className="ln" onClick={() => shut()}>Leave it</button></div></>;
    if (sheet === 'others') return <><p className="cdo">{many(list.length - 1, 'other device')} will be signed out. You stay signed in here.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={others}>{wait ? 'One moment…' : 'Sign them out'}</button><button className="ln" onClick={() => shut()}>Leave them</button></div></>;
    if (sheet === 'link') return <><p className="cdo">We send a link to <b>{emailIsIn()}</b>. Choosing a new password signs out every device.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={link}>{wait ? 'Sending…' : 'Send the link'}</button></div></>;
    if (sheet === 'lock') return <><p className="cdo">FEMME locks your account and signs out every phone and computer, this one too. We email you a link to choose a new password. Your records are safe.</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={lock}>{wait ? 'Locking…' : 'Lock my account'}</button><button className="ln" onClick={() => shut()}>Not now</button></div></>;
    return null;
  };
  return <Space sp={sp} root="yu1 dr1 pf1 ps1 tr1 sc1" name="Security" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your account" titles={{ two: 'A second lock', scan: 'Add FEMME to your app', codes: 'Your spare codes', fresh: 'Make new spare codes?', off: 'Switch the second step off?', end: 'Sign this device out?', others: 'Sign out everywhere else?', link: 'Change your password', lock: 'Lock your account?' }} inside={inside}>{data ? page() : null}</Space>;
}
