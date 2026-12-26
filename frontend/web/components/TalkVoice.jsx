'use client';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';

import { api } from '../lib/api';
import { ASKING, BYE, HELLO, LEFT, PEOPLE, SAVED, SORRY, STILL, asReader, askRating, byVoice, guideOf, isBye, needsPeople, ratingOf, readBack, skips, smallTalk, spokenReply, wantsRating, yesNo } from '../lib/kind.js';
import { markHeard } from '../lib/talk.js';
import { canSpeak, hush, onVoices, speak } from '../lib/voice.js';
import { HelpNow } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const PETALS = 20, TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
// when she has finished: a pause this long after she spoke; and how long FEMME waits when she says nothing
const PAUSE = 1300, QUIET = 11000, LEAST = 250, TICK = 50, LONGEST = 55000, CLEAR = .7;
const SAYS = { start: 'One moment', hearing: 'I’m listening', reading: 'Thinking', speaking: 'FEMME is speaking', rest: 'I’m here when you want me' };
const pick = (list, n) => list[n % list.length];

/** Talking with FEMME AI, hands free: it listens, answers in its own voice, and listens again, until she says goodbye. Recordings are never kept. */
export default function TalkVoice({ today, period, night, covered, onAsk, onChange, onKeep, onDrop, onClose, onLog, onSignedOut }) {
  const [state, setState] = useState('wait'), [failed, setFailed] = useState(''), [permit, setPermit] = useState(null), [note, setNote] = useState(''), [hers, setHers] = useState(null), [mine, setMine] = useState(''), [draft, setDraft] = useState(null), [urgent, setUrgent] = useState(false);
  const bloom = useRef(null), rec = useRef(null), stream = useRef(null), sound = useRef(null), clock = useRef(0), gone = useRef(false), turn = useRef(0), n = useRef(0), missed = useRef(0), quiet = useRef(0), waiting = useRef(null), asked = useRef(false), now = useRef('wait');
  const at = (next) => { now.current = next; setState(next); };
  const load = async () => {
    setFailed('');
    try {
      const [status, centre] = await Promise.all([api('GET', '/ai/voice/status'), api('GET', '/consent/centre')]), p = centre.purposes.find((x) => x.key === 'AI_VOICE_INPUT');
      if (!sp.live.current) return;
      setPermit(p);
      if (!status.available) at('none'); else if (!p?.decision?.authorised) at('ask'); else begin();
    } catch (error) { if (!sp.lost(error)) { setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.'); at('failed'); } }
  };
  const sp = useSpace({ covered, stamp: 0, load, up: {}, onChanged: () => {}, onLog, onClose, onSignedOut }), { run, wait, sheet } = sp;

  // ---- her microphone
  const petals = (list) => { const all = bloom.current?.children; if (all) for (let i = 0; i < PETALS; i += 1) all[i].style.setProperty('--h', list(i).toFixed(3)); };
  const free = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; sound.current?.ctx.close().catch(() => {}); sound.current = null; };
  const quit = () => { turn.current += 1; clearInterval(clock.current); const r = rec.current; rec.current = null; if (r && r.state !== 'inactive') { r.onstop = null; r.stop(); } petals(() => 1); };
  /** In the phone app the microphone is let go while FEMME speaks, or the phone would play its voice as a quiet call. */
  const deaf = () => { if (Capacitor.isNativePlatform()) free(); else stream.current?.getTracks().forEach((t) => { t.enabled = false; }); };
  useEffect(() => {
    gone.current = false; const stop = onVoices(() => {}), away = () => { if (document.hidden && !['ask', 'none', 'wait', 'failed', 'stuck'].includes(now.current)) rest(); };
    document.addEventListener('visibilitychange', away);
    return () => { gone.current = true; stop(); document.removeEventListener('visibilitychange', away); quit(); hush(); free(); };
  }, []);
  const stuck = (why) => { quit(); hush(); free(); setNote(why); at('stuck'); };
  const rest = () => { quit(); hush(); free(); at('rest'); };

  // ---- FEMME speaks, then listens again
  const tell = (text, then = listen) => {
    quit(); deaf(); setMine(text); at('speaking');
    const me = turn.current, on = () => { if (me !== turn.current || gone.current) return; setTimeout(() => { if (me === turn.current && !gone.current) then(); }, 250); };
    if (!speak(text, on)) setTimeout(on, Math.min(9000, 1200 + text.length * 45)); // no voice on this device: time to read it
  };
  const begin = () => { n.current = Math.floor(Math.random() * 3); missed.current = 0; quiet.current = 0; tell(pick(HELLO, n.current)); };

  const listen = async () => {
    quit(); hush(); at('start'); const me = turn.current;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return stuck('This browser can’t record here. You can type instead.');
    if (!stream.current?.active) {
      free();
      try { const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); if (gone.current || me !== turn.current) return mic.getTracks().forEach((t) => t.stop()); stream.current = mic; } catch (error) {
        if (gone.current || me !== turn.current) return;
        return stuck(error.name === 'NotFoundError' ? 'No microphone was found. You can type instead.' : 'FEMME may not use your microphone. Allow it in your browser or phone settings, or type instead.');
      }
    }
    stream.current.getTracks().forEach((t) => { t.enabled = true; });
    if (!sound.current) try { const ctx = new AudioContext(), look = ctx.createAnalyser(); look.fftSize = 1024; look.smoothingTimeConstant = .6; ctx.createMediaStreamSource(stream.current).connect(look); sound.current = { ctx, look }; } catch { /* then she taps when she is done */ }
    await sound.current?.ctx.resume().catch(() => {});
    if (gone.current || me !== turn.current) return;
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t)), parts = [], r = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    r.ondataavailable = (ev) => { if (ev.data.size) parts.push(ev.data); };
    r.onstop = () => { if (me === turn.current && !gone.current) read(new Blob(parts, { type: (r.mimeType || 'audio/webm').split(';')[0] })); };
    rec.current = r; r.start(500); at('hearing');
    const look = sound.current?.look, wave = new Float32Array(1024), bins = new Uint8Array(look?.frequencyBinCount ?? 0), from = Date.now(), still = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    let floor = .006, spoke = 0, last = 0;
    clock.current = setInterval(() => {
      const t = Date.now();
      if (t - from > LONGEST) return finish();
      if (!look) return;
      look.getFloatTimeDomainData(wave); let sum = 0; for (const v of wave) sum += v * v; const loud = Math.sqrt(sum / wave.length);
      // the room's own noise is learnt as it goes, so a fan is not taken for her voice
      if (loud > Math.max(.012, floor * 2.6)) { spoke += TICK; last = t; } else { floor += (Math.min(loud, .05) - floor) * .06; if (spoke < LEAST && t - last > 400) spoke = 0; }
      if (!still) { look.getByteFrequencyData(bins); petals((i) => 1 + (bins[2 + (i < PETALS / 2 ? i : PETALS - i) * 5] / 255) * 1.1); }
      if (spoke >= LEAST && t - last > PAUSE) return finish();
      if (spoke < LEAST && t - from > QUIET) { quit(); quiet.current += 1; if (quiet.current > 2) rest(); else tell(pick(STILL, quiet.current - 1)); }
    }, TICK);
  };
  const finish = () => { clearInterval(clock.current); quiet.current = 0; if (rec.current?.state === 'recording') { at('reading'); rec.current.stop(); deaf(); petals(() => 1); } };

  // ---- what she said
  const read = async (blob) => {
    const me = turn.current, live = () => me === turn.current && !gone.current, form = new FormData(); form.append('file', blob, `voice.${blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'}`);
    try {
      const got = await api('POST', '/ai/voice/transcriptions', form); if (!live()) return;
      const was = waiting.current, calm = !got.urgent.matched, rated = calm && was?.rate ? ratingOf(was.draft, got.transcript) ?? (skips(got.transcript) ? {} : null) : null, answer = calm && was && !was.rate ? yesNo(got.transcript) : '';
      if (got.repeat && calm && !answer && !rated) { missed.current += 1; if (missed.current > 2) { missed.current = 0; return tell('I’m having trouble hearing you just now. Tap the flower when you’d like to try again, or you can type to me instead.', rest); } return tell(pick(SORRY, missed.current - 1)); }
      missed.current = 0; setHers(got); n.current += 1;
      if (got.urgent.matched) { sp.helped(); setUrgent(true); waiting.current = null; setDraft(null); return tell(got.urgent.guidance.map((g) => (typeof g === 'string' ? g : [g.title, g.body].filter(Boolean).join('. '))).join(' '), rest); }
      if (needsPeople(got.transcript)) { waiting.current = null; setDraft(null); sp.open('help'); return tell(PEOPLE, rest); }
      if (rated) return await rate(was, rated, live);
      if (answer) return await decided(was, answer === 'yes', live);
      const mid = asked.current; asked.current = false; waiting.current = null; setDraft(null);
      if (isBye(got.transcript)) return tell(pick(BYE, n.current), () => sp.go('ai'));
      const small = mid ? '' : smallTalk(got.transcript, n.current); if (small) return tell(small);
      const guide = mid ? '' : guideOf(got.transcript);
      if (guide) { const page = await api('GET', `/content/${guide}?language=en`).catch(() => null); if (!live()) return; if (page?.body) return tell(`Of course. Let’s do this together, at your own pace. ${page.title}. ${page.body} How do you feel now?`); }
      // doubtful words, or a number in a question, are said back first; a number in something to write down is read back with the entry itself
      if (!mid && (got.confidence === null || got.confidence < CLEAR || (got.review.length && ASKING.test(got.transcript)))) { waiting.current = { said: got }; return tell(`I heard: ${got.transcript.replace(/[.?!]*$/, '')}. Is that right?`); }
      await ask(got, live, mid);
    } catch (error) { if (!live() || sp.lost(error)) return; if (error.status === 503) return at('none'); if (error.status === 429) return tell('Let’s pause for a moment, so I can keep up with you. Tap the flower when you’re ready.', rest); stuck(error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'); }
  };
  const ask = async (got, live, answered = false) => {
    const words = asReader(got.transcript), reply = await onAsk(words); if (!live()) return;
    if (!reply) return tell('I’m sorry, I couldn’t reach your records just now. Shall we try again in a moment?', rest);
    const out = spokenReply({ reply, question: words, today, n: n.current, period, language: got.language, answered });
    if (out.urgent) setUrgent(true);
    asked.current = !!out.asked;
    waiting.current = out.ask ? { draft: out.ask, rate: out.rate, more: (reply.drafts ?? []).filter((d) => byVoice(d) && d.id !== out.ask.id) } : null; setDraft(out.rate ? null : out.ask);
    tell(out.text, out.urgent ? rest : listen);
  };
  /** Her number for how she feels goes into the entry, and is read back before it is saved. */
  const rate = async (was, fields, live) => {
    const d = Object.keys(fields).length ? await onChange(was.draft, fields) : was.draft; if (!live()) return;
    waiting.current = { draft: d, more: was.more }; setDraft(d);
    tell(`Thank you for telling me. I’ve got ${readBack(d, today)}. Shall I save it?`);
  };
  /** Her yes or no, said or tapped. */
  const decided = async (was, yes, live) => {
    waiting.current = null; setDraft(null);
    if (was.said) return yes ? ask(was.said, live) : tell('Thank you for checking. Please tell me again.');
    if (yes) {
      const got = await onKeep(was.draft); if (!live()) return;
      if (got === 'again') return tell('This one needs a second look. It’s waiting for you in our chat.');
      if (got !== 'saved') { sp.urgent(got); return tell('I’ve saved that. Please read what’s on your screen now.', rest); }
    } else await onDrop(was.draft);
    if (!live()) return;
    const [d, ...more] = was.more, first = pick(yes ? SAVED : LEFT, n.current);
    if (d) { const next = wantsRating(d); waiting.current = { draft: d, more, rate: next }; setDraft(next ? null : d); if (next) return tell(`${first} ${askRating(d)}`); return tell(`${first} And I also have ${readBack(d, today)}. Shall I save that too?`); }
    tell(`${first} ${pick(['Is there anything else you’d like to tell me?', 'What else is on your mind?', 'How are you feeling otherwise?'], n.current)}`);
  };
  const tap = (yes) => { const was = waiting.current; if (!was) return; quit(); hush(); deaf(); at('reading'); const me = turn.current; n.current += 1; decided(was, yes, () => me === turn.current && !gone.current).catch((error) => { if (!sp.lost(error)) stuck(error.message); }); };
  /** The flower is the one thing to touch: it lets her cut in, finish early, or start again. */
  const touch = () => { if (state === 'hearing') finish(); else if (state === 'speaking' || state === 'rest' || state === 'stuck') { setNote(''); setUrgent(false); listen(); } };
  const allow = () => run('allow', async () => { await api('POST', '/consent/grant', { policyId: permit.actions?.grantPolicyId ?? permit.policy.id, accepted: true }); if (sp.live.current) begin(); });
  const type = () => sp.go('ai'), word = { hearing: 'Tap if you’re done', speaking: 'Tap to cut in', rest: 'Tap to talk', stuck: 'Tap to try again' }[state] ?? '';

  const body = state === 'ask' ? <section className="whole tk0"><h2 className="tkh">Talk with FEMME AI</h2><p>Just speak. FEMME listens, answers in a kind voice, and listens again. English, Hindi, Telugu and Kannada work.</p><ul className="tkn"><li>Your recording is turned into words on FEMME’s own server, then deleted.</li><li>FEMME says numbers and dates back to you, in case it misheard.</li><li>Nothing is saved to your records until you say yes.</li></ul><button className="go wide" disabled={wait} onClick={allow}>Allow my voice</button><button className="txt" onClick={type}>Type instead</button><details className="foot ixd"><summary>Read the full permission</summary><p>{permit?.policy?.policyText}</p></details></section>
    : state === 'none' ? <section className="whole tk0"><h2 className="tkh">Voice isn’t connected here</h2><p>FEMME turns speech into words on its own server, and this copy has no speech model installed. Everything you could say, you can also type.</p><button className="go wide" onClick={type}>Type instead</button></section>
      : <section className="whole tv0"><button className={`tvb ${state}`} aria-label={`${SAYS[state] ?? 'Voice'}. ${word}`} disabled={!word} onClick={touch}><span ref={bloom} aria-hidden="true">{Array.from({ length: PETALS }, (_, i) => <i key={i} style={{ '--a': `${(i * 360) / PETALS}deg`, '--n': i }} />)}</span><em aria-hidden="true" /></button>
        <p className="tvs" role="status">{state === 'stuck' ? note : SAYS[state] ?? ''}</p><p className="s tvc">{word}</p>
        {hers ? <p className="tvh">{markHeard(hers.transcript, hers.review).map((m, i) => (m.look ? <mark key={i}>{m.text}</mark> : <span key={i}>{m.text}</span>))}</p> : null}
        {mine ? <p className="tvm" aria-live={canSpeak() ? 'off' : 'polite'}>{mine}</p> : null}
        {urgent ? <a className="go tvq" href="tel:112">Call 112</a> : null}
        {draft && !['reading', 'start'].includes(state) ? <div className="tkb"><button className="go" onClick={() => tap(true)}>Save it</button><button className="go2" onClick={() => tap(false)}>Don’t save</button></div> : null}
        <div className="tve"><button className="txt" onClick={type}>Type instead</button><button className="go2" onClick={type}>End</button></div></section>;
  return <Space sp={{ ...sp, tab: (i, name) => (i === 4 ? sp.go('ai') : sp.tab(i, name)) }} root="tk1 tv1" name="Speak" night={night} ready={state === 'wait' || state === 'failed' ? state : 'open'} failed={failed} onRetry={load} opening="Opening the microphone" titles={{}} inside={() => (sheet === 'help' ? <HelpNow resources={sp.help} /> : null)} at={4}>{body}</Space>;
}
