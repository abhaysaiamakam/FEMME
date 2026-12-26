// FEMME's speaking voice. It is made on her own device, by the phone's voices or the browser's; her words are never sent away to be read.
import { Capacitor, registerPlugin } from '@capacitor/core';

const Speaker = registerPlugin('Speaker'), app = () => Capacitor.isNativePlatform(), ALOUD = 'femme-aloud', VOICE = 'femme-voice';
/** How it can sound. Slower and a little lower is softer; nothing here imitates a real person. */
export const STYLES = [['soft', 'Soft', .88, .98], ['calm', 'Calm', .78, .9], ['bright', 'Bright', 1, 1.14], ['own', 'My own', .9, 1]];
const kept = (key) => { try { return localStorage.getItem(key); } catch { return null; } }, keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* it lasts for this visit only */ } };
/** When she speaks, FEMME speaks back, unless she turned that off. */
export const aloudWanted = () => kept(ALOUD) !== 'off';
export const keepAloud = (on) => keep(ALOUD, on ? 'on' : 'off');
const within = (n, low, high, or) => (Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : or);
export function voiceNow() {
  let v = {}; try { v = JSON.parse(kept(VOICE) ?? '{}') ?? {}; } catch { /* as if never chosen */ }
  const style = STYLES.find((s) => s[0] === v.style) ?? STYLES[0], own = style[0] === 'own';
  return { style: style[0], id: typeof v.id === 'string' ? v.id : '', rate: own ? within(v.rate, .6, 1.3, style[2]) : style[2], pitch: own ? within(v.pitch, .7, 1.4, style[3]) : style[3] };
}
export const keepVoice = (change) => { const next = { ...voiceNow(), ...change }; keep(VOICE, JSON.stringify(next)); return voiceNow(); };

// the joke voices some computers come with
const JOKES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|deranged|hysterical|pipe organ|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
// the warmest voices devices come with, by the names they give them; a better-made one of any name comes before these
const GENTLE = ['ava', 'zoe', 'serena', 'isha', 'neerja', 'tara', 'aria', 'jenny', 'sonia', 'libby', 'samantha', 'allison', 'susan', 'karen', 'moira', 'tessa', 'veena', 'en-in-x-ena', 'en-in-x-enc', 'en-in-x-ahp', 'en-in-x-cxx', 'en-gb-x-gba', 'en-gb-x-gbc', 'en-gb-x-gbg', 'en-gb-x-fis', 'en-us-x-sfg', 'en-us-x-tpc', 'en-us-x-tpf', 'en-us-x-iob', 'en-us-x-iog'], FINE = /premium|enhanced|natural|neural/i;
const warmth = (v) => { const i = GENTLE.findIndex((g) => v.name.toLowerCase().startsWith(g)); return (FINE.test(`${v.name} ${v.id}`) ? 0 : 100) + (i < 0 ? 50 : i); };
const NEAR = ['IN', 'GB', 'AU', 'US'], land = (lang) => lang.replace('_', '-').split('-')[1]?.toUpperCase() ?? '', near = (v) => { const i = NEAR.indexOf(land(v.lang)); return i < 0 ? 9 : i; };
const countryOf = (code) => { try { return new Intl.DisplayNames('en', { type: 'region' }).of(code); } catch { return code; } };
/** The voice FEMME uses until she picks one: the gentlest this device has. */
export const gentlest = (voices) => voices.filter((v) => /^en\b/i.test(v.lang) && !JOKES.test(v.name)).sort((a, b) => warmth(a) - warmth(b) || near(a) - near(b))[0] ?? null;
/** The voices she can choose from for English: a few from each country, India first. Phones only number theirs, so they are named by country. */
export function choices(voices, most = 3) {
  const count = {};
  return voices.filter((v) => /^en\b/i.test(v.lang) && !JOKES.test(v.name)).sort((a, b) => near(a) - near(b) || warmth(a) - warmth(b) || a.name.localeCompare(b.name)).flatMap((v) => {
    const at = land(v.lang), n = count[at] = (count[at] ?? 0) + 1;
    return n > most ? [] : [{ id: v.id, lang: v.lang, label: /^[a-z]{2}-[a-z]{2}-/i.test(v.name) || /-language$/.test(v.name) ? `${countryOf(at)} ${n}` : `${v.name.replace(/\s*\(.*\)$/, '').replace(/^(Microsoft|Google)\s+/, '').replace(/\s+-.*$/, '')}, ${countryOf(at)}` }];
  }).slice(0, 10);
}
export const langOf = (text) => (/[\u0900-\u097f]/.test(text) ? 'hi' : /[\u0c00-\u0c7f]/.test(text) ? 'te' : /[\u0c80-\u0cff]/.test(text) ? 'kn' : 'en');
export const voiceFor = (voices, lang, id) => { const mine = voices.filter((v) => v.lang.toLowerCase().startsWith(lang)); return mine.find((v) => v.id === id) ?? (lang === 'en' ? mine.find((v) => v.id === gentlest(voices)?.id) : null) ?? mine.find((v) => land(v.lang) === 'IN') ?? mine[0] ?? null; };
/** Long texts stop by themselves on some devices, so each sentence is said on its own. A full stop inside a number does not end one. */
export const sentences = (text) => (text.replace(/\s+/g, ' ').match(/(?:[^.?!।]|[.](?=\d))+[.?!।]*/g) ?? []).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));

let phone = [], asked = null, turn = 0;
const webVoices = () => (typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis.getVoices().filter((v) => v.localService).map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })) : []);
export const voicesNow = () => (app() ? phone : webVoices());
export const canSpeak = () => voicesNow().length > 0;
/** Tells when the voices are there; phones and some browsers find theirs a moment later. */
export function onVoices(tell) {
  if (app()) { let on = true; (asked ??= Speaker.voices().then((r) => { phone = r.voices; }, () => { asked = null; })).then(() => on && tell()); return () => { on = false; }; }
  const s = window.speechSynthesis; s?.addEventListener?.('voiceschanged', tell); tell();
  return () => s?.removeEventListener?.('voiceschanged', tell);
}
export const hush = () => { turn += 1; if (typeof window === 'undefined') return; if (app()) Speaker.stop().catch(() => {}); else window.speechSynthesis?.cancel(); };
/** Reads aloud. False when this device has no voice for it; `done` comes only when it was read to the end or could not be. */
export function speak(text, done, saying) {
  const now = voiceNow(), voice = voiceFor(voicesNow(), langOf(text), now.id), parts = sentences(text);
  if (!voice || !parts.length) return false;
  hush();
  const me = turn, end = () => { if (me === turn) done?.(); };
  if (app()) { Speaker.speak({ parts, voice: voice.id, rate: now.rate, pitch: now.pitch }).then(end, end); return true; }
  const real = window.speechSynthesis.getVoices().find((v) => v.voiceURI === voice.id);
  parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p); u.voice = real; u.lang = real.lang; u.rate = now.rate; u.pitch = Math.min(1.5, now.pitch + (/\?$/.test(p) ? .05 : 0)); if (i === parts.length - 1) u.onend = end; u.onerror = end; u.onstart = () => me === turn && saying?.(p); window.speechSynthesis.speak(u); });
  return true;
}
