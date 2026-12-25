'use client';
import { useEffect, useRef, useState } from 'react';

import { api } from '../lib/api';
import { AGAIN, markHeard } from '../lib/talk.js';
import { HelpNow, Icon } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const PETALS = 20, KEY = 'femme-aloud', STOP = 'M8 8h8v8H8z', TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
export const aloudWanted = () => { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } };
// only voices that live on this device: her words are never sent away to be read
const voiceFor = (lang) => { const mine = window.speechSynthesis?.getVoices().filter((v) => v.localService) ?? []; return mine.find((v) => v.lang.replace('_', '-') === `${lang}-IN`) ?? mine.find((v) => v.lang.startsWith(lang)); };
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.getVoices().some((v) => v.localService);
export const keepAloud = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* it lasts for this visit only */ } };
export const hush = () => { if (typeof window !== 'undefined') window.speechSynthesis?.cancel(); };
export function speak(text, done) {
  if (!('speechSynthesis' in window)) return false;
  const lang = /[\u0900-\u097f]/.test(text) ? 'hi' : /[\u0c00-\u0c7f]/.test(text) ? 'te' : /[\u0c80-\u0cff]/.test(text) ? 'kn' : 'en', voice = voiceFor(lang);
  if (!voice) return false;
  hush();
  // long texts stop by themselves in some browsers, so each sentence is said on its own
  const parts = text.match(/[^.?!।]+[.?!।]*/g) ?? [text];
  parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p.trim()); u.voice = voice; u.lang = voice.lang; if (i === parts.length - 1) u.onend = done; window.speechSynthesis.speak(u); });
  return true;
}

/** Speaking to FEMME AI: she talks, reads what was heard, and sends it only when it is right. The recording is never kept. */
export default function TalkVoice({ night, covered, onSaid, onClose, onLog, onSignedOut }) {
  const [state, setState] = useState('wait'), [failed, setFailed] = useState(''), [permit, setPermit] = useState(null), [seconds, setSeconds] = useState(0), [heard, setHeard] = useState(null), [words, setWords] = useState(''), [typing, setTyping] = useState(false), [note, setNote] = useState(''), [aloud, setAloud] = useState(aloudWanted);
  const bloom = useRef(null), rec = useRef(null), stream = useRef(null), sound = useRef(null), frame = useRef(0), clock = useRef(0), most = useRef(60), gone = useRef(false), picked = useRef('');
  const load = async () => {
    setFailed('');
    try {
      const [status, centre] = await Promise.all([api('GET', '/ai/voice/status'), api('GET', '/consent/centre')]), p = centre.purposes.find((x) => x.key === 'AI_VOICE_INPUT');
      if (!sp.live.current) return;
      most.current = status.maxSeconds; setPermit(p);
      if (!status.available) setState('none'); else if (!p?.decision?.authorised) setState('ask'); else listen();
    } catch (error) { if (!sp.lost(error)) { setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.'); setState('failed'); } }
  };
  const sp = useSpace({ covered, stamp: 0, load, up: {}, onChanged: () => {}, onLog, onClose: (next) => (picked.current ? onSaid(picked.current) : onClose(next)), onSignedOut }), { run, wait, sheet } = sp;
  const free = () => { cancelAnimationFrame(frame.current); clearInterval(clock.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; sound.current?.close?.().catch(() => {}); sound.current = null; };
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (rec.current?.state === 'recording') { rec.current.onstop = null; rec.current.stop(); } free(); }; }, []);

  const listen = async () => {
    hush(); setHeard(null); setNote(''); setTyping(false); setSeconds(0); setState('start');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setNote('This browser can’t record here. You can type instead.'); return setState('stuck'); }
    let mic;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (error) {
      if (gone.current) return;
      setNote(error.name === 'NotFoundError' ? 'No microphone was found. You can type instead.' : 'FEMME may not use your microphone. Allow it in your browser or phone settings, or type instead.'); return setState('stuck');
    }
    if (gone.current) return mic.getTracks().forEach((t) => t.stop());
    stream.current = mic;
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)), parts = [], r = new MediaRecorder(mic, type ? { mimeType: type } : undefined);
    r.ondataavailable = (ev) => { if (ev.data.size) parts.push(ev.data); };
    r.onstop = () => { free(); if (!gone.current) read(new Blob(parts, { type: (r.mimeType || 'audio/webm').split(';')[0] })); };
    rec.current = r; r.start(500); setState('hearing');
    const from = Date.now(); clock.current = setInterval(() => { const n = Math.floor((Date.now() - from) / 1000); setSeconds(n); if (n >= most.current - 1) stop(); }, 250);
    if (window.matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    try {
      const ctx = new AudioContext(), look = ctx.createAnalyser(), bins = (look.fftSize = 128, new Uint8Array(look.frequencyBinCount)); look.smoothingTimeConstant = .75; ctx.createMediaStreamSource(mic).connect(look); sound.current = ctx;
      const draw = () => { look.getByteFrequencyData(bins); const all = bloom.current?.children; if (all) for (let i = 0; i < PETALS; i += 1) { const k = i < PETALS / 2 ? i : PETALS - i; all[i].style.setProperty('--h', (1 + (bins[2 + k * 2] / 255) * 1.5).toFixed(3)); } frame.current = requestAnimationFrame(draw); };
      draw();
    } catch { /* the petals stay still; her voice is still heard */ }
  };
  const stop = () => { clearInterval(clock.current); if (rec.current?.state === 'recording') rec.current.stop(); };
  const read = async (blob) => {
    setState('reading');
    const form = new FormData(); form.append('file', blob, `voice.${blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'}`);
    try {
      const got = await api('POST', '/ai/voice/transcriptions', form);
      if (gone.current) return;
      if (got.repeat && !got.urgent.matched) { setNote(AGAIN[got.repeat] ?? AGAIN.LOW_CONFIDENCE); return setState('again'); }
      setHeard(got); setWords(got.transcript); setState('heard'); if (got.urgent.matched) sp.helped();
    } catch (error) { if (sp.lost(error)) return; if (error.status === 503) return setState('none'); setNote(error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'); setState('again'); }
  };
  const allow = () => run('allow', async () => { await api('POST', '/consent/grant', { policyId: permit.actions?.grantPolicyId ?? permit.policy.id, accepted: true }); if (sp.live.current) listen(); });
  const flip = () => { const next = !aloud; setAloud(next); keepAloud(next); };
  const type = () => sp.go('ai'), marks = heard ? markHeard(heard.transcript, heard.review) : [], look = marks.some((m) => m.look);

  const flower = <div className={`tvb ${state}`} ref={bloom} aria-hidden="true">{Array.from({ length: PETALS }, (_, i) => <i key={i} style={{ '--a': `${(i * 360) / PETALS}deg` }} />)}</div>;
  const body = state === 'ask' ? <section className="whole tk0"><h2 className="tkh">Talk to FEMME AI</h2><p>Speak in English, Hindi, Telugu or Kannada. You read what was heard before anything is asked.</p><ul className="tkn"><li>Your recording is turned into words on FEMME’s own server, then deleted.</li><li>Nothing is saved to your records until you save it.</li></ul><button className="go wide" disabled={wait} onClick={allow}>Allow my voice</button><button className="txt" onClick={type}>Type instead</button><details className="foot ixd"><summary>Read the full permission</summary><p>{permit?.policy?.policyText}</p></details></section>
    : state === 'none' ? <section className="whole tk0"><h2 className="tkh">Voice isn’t connected here</h2><p>FEMME turns speech into words on its own server, and this copy has no speech model installed. Everything you could say, you can also type.</p><button className="go wide" onClick={type}>Type instead</button></section>
      : state === 'heard' ? <section className="whole tk0"><h2 className="tkh">Is this what you said?</h2>
        {heard.urgent.matched ? <div className="tku" role="alert">{heard.urgent.guidance.map((g, i) => <p key={i}>{typeof g === 'string' ? g : [g.title, g.body].filter(Boolean).join('. ')}</p>)}<a href="tel:112">Call 112</a></div> : null}
        {typing ? <label className="cdf"><span className="vh">Change the words</span><textarea className="inp tvw" maxLength={2000} value={words} autoFocus onChange={(ev) => setWords(ev.target.value)} /></label> : <p className="tvh">{marks.map((m, i) => (m.look ? <mark key={i}>{m.text}</mark> : <span key={i}>{m.text}</span>))}</p>}
        {look && !typing ? <p className="s">Please check the marked words. Numbers and dates are easy to mishear.</p> : null}
        <div className="tkb"><button className="go" disabled={!words.trim()} onClick={() => { picked.current = words; sp.go('ai'); }}>Send this</button>{typing ? null : <button className="go2" onClick={() => setTyping(true)}>Change words</button>}<button className="txt" onClick={listen}>Say it again</button></div>
        <button className="sws" role="switch" aria-checked={aloud} onClick={flip}><span><b>Read the answer to me</b><span className="s">With the voice built into this device</span></span><span className="sk" aria-hidden="true" /></button></section>
        : <section className="whole tv0">{flower}<p className="tvs" role="status">{{ start: 'One moment', hearing: 'Listening', reading: 'Writing down what you said' }[state] ?? note}</p>
          {state === 'hearing' ? <><p className="s tvc">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} of 1:00</p><button className="tvx" aria-label="I am done speaking" onClick={stop}><Icon d={STOP} size={34} width={2.4} /></button><p className="s">Tap when you are done</p></> : null}
          {state === 'again' || state === 'stuck' ? <div className="tkb"><button className="go" onClick={listen}>Try again</button><button className="go2" onClick={type}>Type instead</button></div> : null}</section>;
  return <Space sp={{ ...sp, tab: (i, name) => (i === 4 ? sp.go('ai') : sp.tab(i, name)) }} root="tk1 tv1" name="Speak" night={night} ready={state === 'wait' || state === 'failed' ? state : 'open'} failed={failed} onRetry={load} opening="Opening the microphone" titles={{}} inside={() => (sheet === 'help' ? <HelpNow resources={sp.help} /> : null)} at={4}>{body}</Space>;
}
