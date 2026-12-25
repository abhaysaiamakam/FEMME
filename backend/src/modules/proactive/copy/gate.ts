import { KIND_KEYS } from '../proactive-kinds.js';
import { render } from './render.js';
import { LANGUAGES, PLACEHOLDERS, POINTER, TOPICS, TOPIC_CODES, WORDING, type Language } from './templates.js';

/**
 * The copy gate (M14.4 D32, PRO-064). It fails the build for any proactive wording that diagnoses, advises a treatment, claims a cause,
 * hurries, makes her feel behind, counts her use, or puts a health term where a locked screen can read it. It reads every template in
 * every language, and every rendered line. The lists are in each language because a banned idea must be banned in Telugu as much as in English.
 */
export type Rule = 'DIAGNOSIS' | 'TREATMENT' | 'CAUSAL' | 'URGENCY' | 'GUILT' | 'ENGAGEMENT' | 'SPOKEN' | 'HEALTH_TERM' | 'PLACEHOLDER' | 'EMPTY';

type Patterns = Partial<Record<Rule, RegExp>>;

const EN: Patterns = {
  DIAGNOSIS: /diagnos|you (likely|probably|may|might) have|signs? of |symptoms? of /i,
  TREATMENT: /\b(you should|you must|you need to|try taking|stop taking|start taking|increase your|reduce your|skip your)\b|\btake (a |your )?(dose|tablet|pill|medicine|medication)\b/i,
  CAUSAL: /\b(caused by|causes your|causing|due to|as a result of|leads? to|results? in|because of|is why)\b/i,
  URGENCY: /\b(urgent|urgently|immediately|right now|asap|emergency|danger|dangerous|serious|critical|warning|alert|act now|don'?t ignore|don'?t miss|hurry)\b/i,
  GUILT: /\b(streak|you missed|we missed you|haven'?t (logged|recorded|opened)|falling behind|keep it up|don'?t break|your score|you'?re behind|lazy|failed to)\b/i,
  ENGAGEMENT: /\b\d+ (days?|times?) (in a row|of use)\b|\byou (opened|used|visited) (the app|femme)\b/i,
};
const HI: Patterns = {
  DIAGNOSIS: /निदान|बीमारी है|रोग है/,
  TREATMENT: /दवा (लें|बंद|बढ़ाएँ|छोड़ें)|खुराक (बढ़ा|घटा)/,
  CAUSAL: /के कारण|की वजह से|इसके चलते/,
  URGENCY: /तुरंत|फौरन|फ़ौरन|आपातकाल|खतरा|ख़तरा|गंभीर|ज़रूरी|जरूरी|अभी ही|चेतावनी/,
  GUILT: /स्ट्रीक|पीछे रह|छूट गया|छूट गई|आलसी/,
};
const TE: Patterns = {
  DIAGNOSIS: /రోగ నిర్ధారణ|వ్యాధి ఉంది/,
  TREATMENT: /మందులు తీసుకోండి|మందు ఆపండి|మోతాదు (పెంచండి|తగ్గించండి)/,
  CAUSAL: /కారణంగా|వల్ల జరిగింది|దాని వల్ల/,
  URGENCY: /వెంటనే|అత్యవసర|ప్రమాదం|తీవ్రమైన|హెచ్చరిక|తక్షణం/,
  GUILT: /స్ట్రీక్|వెనుకబడ్డారు|సోమరి/,
};
const KN: Patterns = {
  DIAGNOSIS: /ರೋಗನಿರ್ಣಯ|ರೋಗವಿದೆ/,
  TREATMENT: /ಔಷಧಿ (ತೆಗೆದುಕೊಳ್ಳಿ|ನಿಲ್ಲಿಸಿ)|ಡೋಸ್ (ಹೆಚ್ಚಿಸಿ|ಕಡಿಮೆ ಮಾಡಿ)/,
  CAUSAL: /ಕಾರಣದಿಂದ|ಇದರಿಂದಾಗಿ/,
  // ಅಪಾಯ (danger) begins the Kannada word for "appointment" (ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್), which is not a warning
  URGENCY: /ತಕ್ಷಣ|ತುರ್ತು|ಅಪಾಯ(?!ಿಂಟ್)|ಗಂಭೀರ|ಎಚ್ಚರಿಕೆ/,
  GUILT: /ಸ್ಟ್ರೀಕ್|ಹಿಂದುಳಿದಿದ್ದೀರಿ|ಸೋಮಾರಿ/,
};
const PATTERNS: Record<Language, Patterns> = { en: EN, hi: HI, te: TE, kn: KN };

/** Words that must never appear in a notification subject or body: it can be read on a locked screen (NOT-017). */
const HEALTH_STEMS: Record<Language, RegExp> = {
  en: /period|cycle|pregnan|fertil|ovulat|migraine|pcos|thyroid|symptom|pain|mood|medic|lab |cramp|bleed|menopaus|contracept|sex|hormone|health|condition|diagnos|scan|trimester|baby|labour|labor/i,
  hi: /मासिक|चक्र|गर्भ|उपजाऊ|माइग्रेन|थायरॉइड|लक्षण|दर्द|मनोदशा|दवा|रक्तस्राव|रजोनिवृत्ति|स्वास्थ्य|बीमारी|शिशु|प्रसव/,
  te: /రుతుస్రావం|చక్రం|గర్భ|సారవంతమైన|మైగ్రేన్|థైరాయిడ్|లక్షణం|నొప్పి|మానసిక|మందులు|రక్తస్రావం|ఆరోగ్యం|వ్యాధి|శిశువు|ప్రసవ/,
  kn: /ಮುಟ್ಟು|ಚಕ್ರ|ಗರ್ಭ|ಫಲವತ್ತಾದ|ಮೈಗ್ರೇನ್|ಥೈರಾಯ್ಡ್|ಲಕ್ಷಣ|ನೋವು|ಮನಸ್ಥಿತಿ|ಔಷಧಿ|ರಕ್ತಸ್ರಾವ|ಆರೋಗ್ಯ|ರೋಗ|ಶಿಶು|ಹೆರಿಗೆ/,
};

export interface Violation {
  rule: Rule;
  language: Language;
  where: string;
  text: string;
}

const SPOKEN_BAD = /[()&@#%/\\]|e\.g\.|i\.e\.|etc\.|\bvs\b/i;
const SPOKEN_MAX = 150;

/** The rules that apply to one piece of wording shown in the app. */
export function lintText(text: string, language: Language, where: string): Violation[] {
  const out: Violation[] = [];
  if (text.trim().length === 0) out.push({ rule: 'EMPTY', language, where, text });
  const patterns = PATTERNS[language];
  for (const rule of ['DIAGNOSIS', 'TREATMENT', 'CAUSAL', 'URGENCY', 'GUILT', 'ENGAGEMENT'] as const) {
    const re = patterns[rule] ?? (rule === 'ENGAGEMENT' ? EN.ENGAGEMENT : undefined);
    if (re && re.test(text)) out.push({ rule, language, where, text });
  }
  return out;
}

export function lintSpoken(text: string, language: Language, where: string): Violation[] {
  const out = lintText(text, language, where);
  if (SPOKEN_BAD.test(text) || text.length > SPOKEN_MAX) out.push({ rule: 'SPOKEN', language, where, text });
  return out;
}

/** A pointer notification must hold no health word at all. */
export function lintPointer(text: string, language: Language, where: string): Violation[] {
  const out = lintText(text, language, where);
  if (HEALTH_STEMS[language].test(text)) out.push({ rule: 'HEALTH_TERM', language, where, text });
  for (const label of Object.values(TOPICS[language])) if (text.includes(label)) out.push({ rule: 'HEALTH_TERM', language, where, text });
  return out;
}

/** Every template, in every language, as written (with its placeholders). */
export function lintAllTemplates(): Violation[] {
  const out: Violation[] = [];
  for (const kind of KIND_KEYS) {
    for (const language of LANGUAGES) {
      const wording = WORDING[kind][language];
      const where = `${kind}/${language}`;
      out.push(...lintText(wording.title, language, `${where}/title`));
      out.push(...lintText(wording.lines[0], language, `${where}/line1`));
      out.push(...lintText(wording.lines[1], language, `${where}/line2`));
      out.push(...lintText(wording.why, language, `${where}/why`));
      out.push(...lintSpoken(wording.spoken, language, `${where}/spoken`));
      for (const text of [wording.title, ...wording.lines, wording.why, wording.spoken]) {
        for (const match of text.matchAll(/\{([a-z]+)\}/g)) if (!(PLACEHOLDERS as readonly string[]).includes(match[1] as string)) out.push({ rule: 'PLACEHOLDER', language, where, text });
      }
    }
  }
  for (const language of LANGUAGES) {
    const words = POINTER[language];
    out.push(...lintPointer(words.subject, language, `pointer/${language}/subject`), ...lintPointer(words.digestSubject, language, `pointer/${language}/digest`), ...lintPointer(words.body, language, `pointer/${language}/body`));
  }
  return out;
}

/** Every template rendered with every topic and sample numbers: what she actually reads. */
export function lintAllRendered(): Violation[] {
  const out: Violation[] = [];
  const params = (topic: string) => ({ n: 7, days: 14, topic, date: '2027-03-01' });
  for (const kind of KIND_KEYS) {
    for (const language of LANGUAGES) {
      for (const topic of TOPIC_CODES) {
        const view = render(kind, language, params(topic));
        const where = `${kind}/${language}/${topic}`;
        for (const text of [view.title, ...view.lines, view.why]) out.push(...lintText(text, language, where));
        out.push(...lintSpoken(view.spoken, language, where));
        if (/\{|\}/.test(`${view.title}${view.lines.join('')}${view.why}${view.spoken}`)) out.push({ rule: 'PLACEHOLDER', language, where, text: view.title });
      }
    }
  }
  return out;
}
