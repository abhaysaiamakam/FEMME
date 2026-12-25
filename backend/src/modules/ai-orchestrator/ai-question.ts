import type { AiCategory } from '../../generated/prisma/client.js';

/**
 * Which of her records a question needs, worked out without a model (M13.2 plan D10). A fixed list of words and word stems, in
 * English, mapped to categories: an engineering draft, **not clinical**, to be extended and later translated (M13.7). The question is
 * read in memory and never stored. A topic that belongs to a kind FEMME AI cannot use (sleep, food, mood, the journal) is reported as
 * withheld, so the answer can say so instead of guessing.
 */
interface Topic {
  words: RegExp;
  categories: readonly AiCategory[];
}

const TOPICS: readonly Topic[] = [
  { words: /\b(period|periods|cycle|cycles|menstru\w*|ovulat\w*|fertil\w*|spotting|bleeding|luteal|follicular|pms|contracepti\w*|menopaus\w*|perimenopaus\w*|hot flash\w*|conceiv\w*|trying to conceive)\b/i, categories: ['REPRODUCTIVE'] },
  { words: /\b(pregnan\w*|trimester|due date|gestation\w*|antenatal|prenatal|baby|miscarriage|postpartum)\b/i, categories: ['PREGNANCY', 'MEASUREMENTS'] },
  // her own counting and lists (kicks, contractions, hospital bag, birth plan, feeds)
  { words: /\b(kick\w*|baby movements?|movement count\w*|contraction\w*|hospital bag|birth plan|checklist|feed|feeds|feeding|fed|breastfe\w*|formula|expressed milk)\b/i, categories: ['PREGNANCY_TRACKING', 'PREGNANCY'] },
  // her own phone signals
  { words: /\b(screen time|phone use|phone usage|pickups?|routine|late[- ]night phone)\b/i, categories: ['BEHAVIOUR'] },
  { words: /\b(pcos|polycystic)\b/i, categories: ['CONDITIONS', 'REPRODUCTIVE', 'LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'MEDICATIONS'] },
  { words: /\b(thyroid|tsh|hypothyroid\w*|hyperthyroid\w*|t3|t4)\b/i, categories: ['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS'] },
  { words: /\b(endometrios\w*|adenomyos\w*|pelvic pain|cramp\w*)\b/i, categories: ['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS'] },
  { words: /\b(migraine\w*|headache\w*|aura)\b/i, categories: ['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS'] },
  { words: /\b(pmdd|premenstrual)\b/i, categories: ['CONDITIONS', 'REPRODUCTIVE'] },
  { words: /\b(symptom\w*|hot flash\w*|hot flush\w*|night sweats?|bloat\w*|acne|skin|hair (?:loss|growth)|pain|nausea|fatigue|tired|dizz\w*|fever|rash|condition\w*|diagnos\w*)\b/i, categories: ['CONDITIONS'] },
  { words: /\b(medicine\w*|medication\w*|tablet\w*|pill|pills|dose|doses|dosage|prescri\w*|metformin|supplement\w*|vitamin\w*|side effect\w*|i take|i am taking|i'm taking|i am on|i'm on|taking)\b/i, categories: ['MEDICATIONS', 'PROFILE'] },
  { words: /\b(lab|labs|test|tests|result|results|report|reports|blood test|hormone\w*|hba1c|ferritin|vitamin d|cholesterol|glucose test)\b/i, categories: ['LABS_AND_DOCUMENTS', 'CONDITIONS'] },
  { words: /\b(weight|bmi|blood pressure|bp|glucose|sugar|heart rate|pulse|temperature|height|measurement\w*)\b/i, categories: ['MEASUREMENTS'] },
  { words: /\b(allerg\w*|intoleran\w*|family history|goal\w*|profile)\b/i, categories: ['PROFILE'] },
  // goal progress (H5 E3): the count under a goal is of the records the goal is about, so each of those kinds is needed (and is read only if she allowed it)
  { words: /\b(goal\w*|on track|my progress)\b/i, categories: ['PROFILE', 'LIFESTYLE', 'REPRODUCTIVE', 'CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS'] },
  // a report she uploaded (M13.4 D23): the values read from it, beside her confirmed results
  { words: /\b(report|reports|scan|scans|document|documents|uploaded|upload|blood test|lab report|printout|paperwork|result sheet)\b/i, categories: ['DOCUMENT_EXTRACTS', 'LABS_AND_DOCUMENTS', 'CONDITIONS'] },
  // wellness (M14.5 D5): read when she turned the kind on; the words are the ones that used to be withheld, plus the mood and energy ones
  { words: /\b(sleep|sleeping|slept|insomnia|nap\w*|diet|food|ate|eat|eating|eaten|drink|drinks|drinking|drank|drunk|meal\w*|exercis\w*|workout\w*|steps|activity|active|fitness|consisten\w*|water|hydrat\w*|mood|stress\w*|anxi\w*|feeling|wellbeing)\b/i, categories: ['LIFESTYLE'] },
  // Hindi, Telugu and Kannada (M14.5 D18): a draft lexicon of common words in their own script, and the usual romanised spellings, so a question about
  // each part of the platform reaches the same categories as its English one. Engineering draft, not clinical; to be reviewed by a native speaker.
  { words: /नींद|నిద్ర|ನಿದ್ರೆ|\b(neend|nidra|nidre)\b|खाना|आहार|पानी|व्यायाम|तनाव|मूड|ఆహారం|నీరు|వ్యాయామం|ఒత్తిడి|ಆಹಾರ|ನೀರು|ವ್ಯಾಯಾಮ|ಒತ್ತಡ|\b(khana|paani|vyayam|tanav|aaharam|neeru|vyayamam|ottidi|ahara|vyayama|ottada)\b/i, categories: ['LIFESTYLE'] },
  { words: /पीरियड|माहवारी|मासिक धर्म|ओव्यूलेशन|నెలసరి|పీరియడ్స్|అండోత్సర్గం|ಮುಟ್ಟು|ಪೀರಿಯಡ್ಸ್|ಅಂಡೋತ್ಸರ್ಗ|\b(mahawari|mahavari|nelasari|muttu)\b/i, categories: ['REPRODUCTIVE'] },
  { words: /गर्भ|प्रेग्नेंसी|ప్రెగ్నెన్సీ|గర్భం|గర్భధారణ|ಗರ್ಭ|ಪ್ರೆಗ್ನೆನ್ಸಿ|\b(garbh\w*|pregnancy|garbham|garbha)\b/i, categories: ['PREGNANCY', 'MEASUREMENTS'] },
  { words: /थायराइड|థైరాయిడ్|ಥೈರಾಯ್ಡ್/i, categories: ['CONDITIONS', 'LABS_AND_DOCUMENTS', 'MEDICATIONS'] },
  { words: /माइग्रेन|सिरदर्द|మైగ్రేన్|తలనొప్పి|ಮೈಗ್ರೇನ್|ತಲೆನೋವು|\b(sir dard|sardard|tala noppi|tale novu)\b/i, categories: ['CONDITIONS', 'REPRODUCTIVE', 'MEDICATIONS'] },
  { words: /दर्द|नोप्पी|నొప్పి|ನೋವು|\b(dard|noppi|novu)\b/i, categories: ['CONDITIONS'] },
  { words: /दवा|दवाई|गोली|మందు|మందులు|టాబ్లెట్|ಔಷಧಿ|ಮಾತ್ರೆ|\b(dawai|dawa|goli|mandulu|mandu|aushadhi|matre)\b/i, categories: ['MEDICATIONS'] },
  { words: /रिपोर्ट|जांच|टेस्ट|రిపోర్ట్|పరీక్ష|ವರದಿ|ಪರೀಕ್ಷೆ/i, categories: ['LABS_AND_DOCUMENTS', 'CONDITIONS', 'DOCUMENT_EXTRACTS'] },
  { words: /वजन|वज़न|బరువు|ತೂಕ|\b(vajan|baruvu|tooka)\b/i, categories: ['MEASUREMENTS'] },
];

/** Topics FEMME AI cannot use today, by the kind they belong to. */
const WITHHELD_TOPICS: ReadonlyArray<{ words: RegExp; category: AiCategory }> = [
  { words: /\b(journal|diary|wrote)\b/i, category: 'JOURNAL' },
];

/** What a question with no recognised topic is given: the state of her health in outline. */
export const OVERVIEW_CATEGORIES: readonly AiCategory[] = ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'REPRODUCTIVE', 'PREGNANCY'];

export type Intent = 'EXPLAIN_RECORD' | 'SUMMARISE_HISTORY' | 'COMPARE_OVER_TIME' | 'FIND_PATTERN' | 'PREPARE_VISIT' | 'GENERAL';

/**
 * What a question is asking for, from a fixed list of phrasings (English, a draft, not clinical), in this order of precedence. It
 * shapes retrieval through {@link INTENT_PROFILES}; it never decides what she may see.
 */
const INTENT_PATTERNS: ReadonlyArray<[Intent, RegExp]> = [
  ['PREPARE_VISIT', /\b(prepare|discuss|bring|ask)\b.*\b(gyn\w*|doctor|appointment|consult\w*|visit|clinic|specialist)\b|\b(gyn\w*|doctor|appointment|consultation|visit|clinic|specialist)\b.*\b(prepare|discuss|bring|summary|summar\w*)\b|what should i (discuss|ask|tell)/i],
  ['FIND_PATTERN', /\b(why|pattern\w*|cause[sd]?|trigger\w*|link(ed)?|related|associat\w*|connect\w*|correlat\w*|around my period|before my period|during my period)\b/i],
  ['COMPARE_OVER_TIME', /\b(chang\w*|compar\w*|difference|over time|trend\w*|since|versus|progress|improv\w*|worse\w*|better)\b|\b(last|past|previous) (\d+|one|two|three|four|five|six|twelve|few|couple of)?\s*(day|week|month|year)s?\b/i],
  ['EXPLAIN_RECORD', /\b(explain|what does|what do|meaning|mean|reading|value|level)\b/i],
  ['SUMMARISE_HISTORY', /\b(summar\w*|overview|history|tell me about|everything)\b/i],
];

/** How retrieval is shaped by what is asked (plan amendment notes; data, not branches in code). Engineering values. */
export const INTENT_PROFILES: Readonly<Record<Intent, { windowDays: number; extraCategories: readonly AiCategory[] }>> = {
  EXPLAIN_RECORD: { windowDays: 365, extraCategories: ['LABS_AND_DOCUMENTS', 'DOCUMENT_EXTRACTS'] },
  SUMMARISE_HISTORY: { windowDays: 365, extraCategories: ['CONDITIONS', 'MEDICATIONS', 'PROFILE'] },
  COMPARE_OVER_TIME: { windowDays: 365, extraCategories: [] },
  FIND_PATTERN: { windowDays: 365, extraCategories: [] },
  PREPARE_VISIT: { windowDays: 365, extraCategories: ['CONDITIONS', 'MEDICATIONS', 'PROFILE', 'LABS_AND_DOCUMENTS', 'REPRODUCTIVE', 'DOCUMENT_EXTRACTS'] },
  GENERAL: { windowDays: 180, extraCategories: [] },
};

export const MAX_WINDOW_DAYS = 730;

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12, few: 3, couple: 2 };
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

/** "the last three months", "past 2 weeks", "last year", "since 2024": a number of days or a year, inside a hard cap. Null when the question names no period. */
export function timeScopeOf(question: string): { days: number } | { sinceYear: number } | null {
  const since = /\bsince (?:the (?:start|beginning) of )?((?:19|20)\d{2})\b/i.exec(question);
  if (since) return { sinceYear: Number(since[1]) };
  const last = /\b(?:last|past|previous)\s+(\d+|one|two|three|four|five|six|twelve|few|couple of)?\s*(day|week|month|year)s?\b/i.exec(question);
  if (!last) return /\bthis year\b/i.test(question) ? { days: 365 } : null;
  const raw = (last[1] ?? '').trim().toLowerCase();
  const amount = raw === '' ? 1 : /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw.split(' ')[0]] ?? 1;
  return { days: Math.min(Math.max(amount, 1) * UNIT_DAYS[last[2].toLowerCase()], MAX_WINDOW_DAYS) };
}

/** What she is called by in her own records: the conditions and medicines she keeps. */
export interface HerNames {
  conditions: readonly string[];
  medications: readonly string[];
}

export interface Subject {
  kind: 'condition' | 'medication';
  label: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Which of her own condition and medicine names the question mentions (plan D10), as whole words in any case. */
export function subjectsOf(question: string, names: HerNames): Subject[] {
  const found: Subject[] = [];
  const seen = new Set<string>();
  const look = (kind: Subject['kind'], list: readonly string[]) => {
    for (const label of list) {
      const key = `${kind}:${label.toLowerCase()}`;
      if (label.length < 3 || seen.has(key)) continue;
      if (new RegExp(`(^|[^a-z0-9])${escape(label.toLowerCase())}($|[^a-z0-9])`, 'i').test(question)) {
        seen.add(key);
        found.push({ kind, label });
      }
    }
  };
  look('condition', names.conditions);
  look('medication', names.medications);
  return found;
}

export interface IdentifiedNeeds {
  /** The kinds of records the question needs, once each. */
  categories: AiCategory[];
  /** True when no topic was recognised and the outline was used. */
  overview: boolean;
  /** Kinds the question touches that FEMME AI cannot use. */
  withheld: AiCategory[];
  intent: Intent;
  /** Her own conditions and medicines the question mentions. */
  subjects: Subject[];
  /** The period the question names, or null. */
  timeScope: { days: number } | { sinceYear: number } | null;
  /** True when the question named no topic and the topic of her previous question was used (M13.4 D10). */
  carried?: boolean;
}

export function identifyNeeds(question: string, names: HerNames = { conditions: [], medications: [] }): IdentifiedNeeds {
  const wanted = new Set<AiCategory>();
  for (const topic of TOPICS) if (topic.words.test(question)) for (const category of topic.categories) wanted.add(category);
  const subjects = subjectsOf(question, names);
  // naming one of her own conditions or medicines brings what belongs with it
  for (const subject of subjects) {
    const own: readonly AiCategory[] = subject.kind === 'condition' ? ['CONDITIONS', 'MEDICATIONS', 'LABS_AND_DOCUMENTS'] : ['MEDICATIONS', 'PROFILE', 'CONDITIONS'];
    for (const category of own) wanted.add(category);
  }
  const withheld = [...new Set(WITHHELD_TOPICS.filter((topic) => topic.words.test(question)).map((topic) => topic.category))];
  const overview = wanted.size === 0;
  const intent = INTENT_PATTERNS.find(([, pattern]) => pattern.test(question))?.[0] ?? 'GENERAL';
  for (const category of INTENT_PROFILES[intent].extraCategories) wanted.add(category);
  // no recognised topic: the outline, beside whatever the intent adds
  if (overview) for (const category of OVERVIEW_CATEGORIES) wanted.add(category);
  return { categories: [...wanted], overview, withheld, intent, subjects, timeScope: timeScopeOf(question) };
}

/** How many words a question may have and still be taken as a follow-up that leans on the one before it. */
export const FOLLOW_UP_WORDS = 12;
/** How far back through her own earlier questions a follow-up may look for a topic. */
export const CARRY_BACK = 3;

/**
 * A short question that names no topic ("and last month?", "what about the medicines before that?") leans on what she asked before
 * (M13.4 D10, AI-040). Deterministic: the topics, subjects and intent of her **own** most recent earlier question that did name a topic
 * (looking back at most {@link CARRY_BACK} questions) are used, the period she names now replaces the earlier one, and the result says
 * that it was carried so the answer can say so. A question that names a topic of its own is never changed, and nothing of what FEMME AI
 * answered is used.
 */
export function carryOver(current: IdentifiedNeeds, question: string, earlierQuestions: readonly string[], names: HerNames): IdentifiedNeeds {
  const words = question.trim().split(/\s+/).filter(Boolean).length;
  if (!current.overview || words > FOLLOW_UP_WORDS) return current;
  for (const earlier of [...earlierQuestions].reverse().slice(0, CARRY_BACK)) {
    const before = identifyNeeds(earlier, names);
    if (before.overview) continue;
    const intent = current.intent !== 'GENERAL' ? current.intent : before.intent;
    const categories = new Set<AiCategory>([...before.categories, ...INTENT_PROFILES[intent].extraCategories]);
    return { categories: [...categories], overview: false, withheld: current.withheld, intent, subjects: before.subjects, timeScope: current.timeScope ?? before.timeScope, carried: true };
  }
  return current;
}

/** Words a question is made of that say nothing about which record is meant. */
const PLAIN_WORDS = new Set(['what', 'when', 'where', 'which', 'does', 'mean', 'means', 'come', 'comes', 'have', 'about', 'around', 'before', 'after', 'during', 'last', 'latest', 'tell', 'show', 'explain', 'summarise', 'summarize', 'history', 'record', 'records', 'recorded', 'this', 'that', 'these', 'those', 'with', 'from', 'your', 'mine', 'experience', 'month', 'months', 'week', 'weeks', 'year', 'should', 'could', 'would', 'health', 'help', 'understand', 'going', 'today', 'page', 'often', 'take', 'taking', 'much', 'many']);
/** The same thing under two names in her records. Naming only, never a clinical link. */
const SAME_NAME: ReadonlyArray<readonly string[]> = [['migraine', 'headache'], ['period', 'menstrual', 'cycle'], ['medicine', 'medication', 'tablet'], ['sugar', 'glucose'], ['thyroid', 'tsh'], ['sleeping', 'slept', 'sleep'], ['eat', 'eaten', 'ate', 'eating', 'food', 'meal'], ['drink', 'drunk', 'drank', 'drinking', 'water'], ['active', 'activity', 'exercise'], ['move', 'movement', 'kick'], ['flashe', 'flushe', 'flush', 'flash']];

/** The words of a question that can name a record, each with its other names. */
export function wordsOf(question: string): string[] {
  const found = (question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 2 && !PLAIN_WORDS.has(word)).map((word) => (word.length > 4 ? word.replace(/ies$/, 'y').replace(/s$/, '') : word));
  return [...new Set(found.flatMap((word) => SAME_NAME.find((names) => names.includes(word)) ?? [word]))].filter((word) => word.length > 3 || /\d/.test(word) || word === 'tsh');
}
