'use client';
import { useEffect, useState } from 'react';

import { STYLES, canSpeak, choices, gentlest, hush, keepVoice, onVoices, speak, voiceNow, voicesNow } from '../lib/voice.js';

const SAMPLE = 'Hello, I’m FEMME. I’m glad you’re here. How are you feeling today?';
/** How FEMME sounds: a ready-made way of speaking or her own, and which of this device's voices says it. Every change is heard at once. */
export default function VoiceMaker() {
  const [now, setNow] = useState(voiceNow), [, look] = useState(0), [on, setOn] = useState(false);
  useEffect(() => { const stop = onVoices(() => look((n) => n + 1)); return () => { stop(); hush(); }; }, []);
  const hear = () => setOn(speak(SAMPLE, () => setOn(false))), set = (change, aloud = true) => { setNow(keepVoice(change)); if (aloud) hear(); };
  const list = choices(voicesNow()), chosen = list.find((v) => v.id === now.id)?.id ?? gentlest(voicesNow())?.id;
  if (!canSpeak()) return <p className="cdo">This device has no voice installed. On Android, add one in the phone’s Settings under Text-to-speech.</p>;
  const slide = (key, name, low, high, ends) => <label className="vmr"><b>{name}</b><input type="range" min={low} max={high} step=".02" value={now[key]} onChange={(ev) => set({ [key]: Number(ev.target.value) }, false)} onPointerUp={hear} onKeyUp={(ev) => { if (/Arrow|Home|End|Page/.test(ev.key)) hear(); }} /><span className="s">{ends[0]}<i />{ends[1]}</span></label>;
  return (
    <div className="vm">
      <div className="chips" role="group" aria-label="How FEMME sounds">{STYLES.map(([key, name]) => <button key={key} className="chip" aria-pressed={now.style === key} onClick={() => set(key === 'own' && now.style !== 'own' ? { style: key, rate: now.rate, pitch: now.pitch } : { style: key })}>{name}</button>)}</div>
      {now.style === 'own' ? <div className="vmo">{slide('rate', 'Speed', .6, 1.3, ['Slower', 'Faster'])}{slide('pitch', 'Tone', .7, 1.4, ['Deeper', 'Higher'])}</div> : null}
      {list.length > 1 ? <details><summary className="txt">Choose another voice</summary><div className="chips" role="group" aria-label="Voice">{list.map((v) => <button key={v.id} className="chip" aria-pressed={chosen === v.id} onClick={() => set({ id: v.id })}>{v.label}</button>)}</div></details> : null}
      <button className="ln trg" onClick={() => (on ? (hush(), setOn(false)) : hear())}>{on ? 'Stop' : 'Hear it'}</button>
      <p className="foot">A computer voice, made on this device. Your words are not sent anywhere to be read.</p>
    </div>
  );
}
