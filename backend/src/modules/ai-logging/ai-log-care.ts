import type { DraftFields } from './ai-log-kinds.js';
import { findPartial, findTimes, type TimeMention } from './ai-log-time.js';

/**
 * Care and history in her words (M13.10 wave 3): events she went to, a goal, a diagnosis, an allergy, a family history, a medicine she
 * started, a reaction to one, what she uses to prevent pregnancy, and the stage of life she is in. Written by FEMME, English, engineering
 * drafts. **The diagnosis, the allergy, the family history, the medicine, the reaction, the contraception and the stage of life are clinical
 * statements**: FEMME's rules alone read them (never a model), they are shown with what they will change, and they need two confirms. A
 * statement that is a question, a doubt ("I think I might have"), a negation, or someone else's is not read.
 */
export interface Read {
  fields: DraftFields;
  quotes: Record<string, string>;
  notices?: string[];
}

interface Ctx {
  now: Date;
  zone: string;
  medications: ReadonlyArray<{ id: string; name: string }>;
}

const make = (): Read => ({ fields: {}, quotes: {} });
const put = (read: Read, name: string, value: string | number | boolean, words: string) => {
  read.fields[name] = value;
  read.quotes[name] = words.trim().slice(0, 200);
};
const UNSURE = /\b(?:think|thought|maybe|perhaps|possibly|probably|suspect(?:ed)?|might|may have|not sure|wonder|worried (?:that|i)|could be|if i|am i|whether)\b/i;

/** Her words from where a phrase ends to the end of the clause, cut at the first word that starts something else. */
function after(text: string, index: number, stop: RegExp, max: number): string {
  const rest = text.slice(index);
  const cut = rest.search(stop);
  const piece = (cut >= 0 ? rest.slice(0, cut) : rest).replace(/^[\s:,-]+|[\s,;:.!-]+$/g, '').replace(/^(?:a|an|the|some)\s+/i, '');
  return piece.length <= max ? piece : '';
}

const day = (times: TimeMention[], read: Read, field: string) => {
  const mention = times.find((item) => item.kind === 'DAY');
  if (mention?.date) put(read, field, mention.date, mention.text);
};

// ---- health events: something she went to or had done, that has happened
const EVENT_PAST = /\b(?:had|have had|went to|attended|saw|visited|underwent|got back from|was in|was admitted|stayed|started|began|finished|completed)\b/i;
const EVENT_FUTURE = /\b(?:tomorrow|next\s+\w+|will|going to|booked|scheduled|upcoming|later|soon|want to|need to|should|have to|on the way)\b/i;
const EVENT_KINDS: Array<[string, RegExp]> = [
  ['HOSPITAL_ADMISSION', /\b(?:admitted to (?:the )?hospital|was in hospital|stayed in hospital|hospital stay|in hospital for)\b/i],
  ['PROCEDURE', /\b(?:surgery|operation|biopsy|hysteroscopy|laparoscopy|colposcopy|smear test|pap smear|d\s*&\s*c|iud fitting|endoscopy|c-section|caesarean|cesarean|hysterectomy|procedure|ablation|polypectomy|egg collection|embryo transfer|mri|ct scan|x-ray)\b/i],
  ['TREATMENT', /\b(?:physio(?:therapy)?|therapy|counselling|counseling|chemo(?:therapy)?|radiotherapy|iron infusion|acupuncture|treatment course|rehab)\b/i],
  ['APPOINTMENT', /\b(?:appointment|check-?up|consultation|follow-?up|visit(?:ed)? (?:the |my )?(?:doctor|gp|clinic)|saw my (?:doctor|gp|gynaecologist|gynecologist|obstetrician|midwife|endocrinologist|neurologist|specialist|dentist|dietitian|nurse)|went to (?:the |my )?(?:doctor|gp|clinic))\b/i],
];

export function readHealthEvent(text: string, times: TimeMention[]): Read | null {
  if (!EVENT_PAST.test(text) || EVENT_FUTURE.test(text)) return null;
  const hit = EVENT_KINDS.find(([, pattern]) => pattern.test(text));
  if (!hit) return null;
  const match = hit[1].exec(text)!;
  const before = Math.max(text.lastIndexOf('.', match.index), text.lastIndexOf(';', match.index), text.lastIndexOf('!', match.index));
  const ends = [text.indexOf('.', match.index), text.indexOf(';', match.index), text.indexOf('!', match.index)].filter((position) => position >= 0);
  const clause = text.slice(before + 1, ends.length > 0 ? Math.min(...ends) : text.length).trim();
  if (clause.length < 4 || clause.length > 180) return null;
  const read = make();
  put(read, 'eventType', hit[0], match[0]);
  put(read, 'title', clause, clause);
  day(times, read, 'day');
  return read;
}

// ---- a goal
export function readGoal(text: string): Read | null {
  const match = /\bmy (?:new |main |health )?goal(?: for (?:this|the) (?:week|month|year))?\s+(?:is|will be)\s+(?:to\s+)?/i.exec(text) ?? /\bi(?:'ve| have) (?:set|made) (?:a |my )?(?:new )?goal(?: of| to|:)?\s+(?:to\s+)?/i.exec(text);
  if (!match || /\?/.test(text)) return null;
  const goal = after(text, match.index + match[0].length, /[.;!]/, 200);
  if (goal.length < 3) return null;
  const read = make();
  put(read, 'customText', goal, goal);
  return read;
}

// ---- a diagnosis
const NOT_A_CONDITION = /^(?:something|nothing|anything|it|that|this|what|why|if|whether|a problem|problems?|issues?)$/i;

export function readCondition(text: string, ctx: Ctx): Read | null {
  if (UNSURE.test(text) || /\?/.test(text) || /\b(?:not|never|wasn't|weren't|haven't been|hasn't been)\s+(?:been\s+)?diagnosed\b/i.test(text)) return null;
  const match = /\bi(?:'ve| have)?\s+(?:was|been|am|got|were)?\s*(?:been\s+)?diagnosed\s+with\b|\bi\s+was\s+diagnosed\s+with\b|\bmy\s+(?:doctor|gp|gynaecologist|gynecologist|consultant|specialist|endocrinologist)\s+(?:diagnosed me with|told me (?:that )?i (?:have|had)|said (?:that )?i (?:have|had))\b|\bdiagnosed me with\b/i.exec(text);
  if (!match) return null;
  const end = match.index + match[0].length;
  const name = after(text, end, /\s+(?:in|on|since|last|about|around|during|when|by|at|and|but|because|which|after|before|a few|several|\d+\s+years?)\b|[,.;!]/i, 160);
  if (name.length < 2 || NOT_A_CONDITION.test(name)) return null;
  const read = make();
  put(read, 'name', name, name);
  const date = findPartial(text.slice(end + name.length), ctx.now, ctx.zone);
  if (date) put(read, 'diagnosedOn', date.value, date.words);
  return read;
}

// ---- an allergy
const DRUGS = /\b(?:penicillin|amoxicillin|ampicillin|cephalosporin|sulfa|sulpha|sulfonamide|aspirin|ibuprofen|diclofenac|naproxen|paracetamol|codeine|morphine|tramadol|antibiotics?|nsaids?|erythromycin|tetracycline|metformin|insulin|contrast dye|anaesthetic|anesthetic|lidocaine|vaccine)\b/i;
const FOODS = /\b(?:peanuts?|nuts?|tree nuts?|almonds?|cashews?|walnuts?|eggs?|milk|dairy|lactose|wheat|gluten|soy|soya|fish|shellfish|prawns?|shrimp|crab|lobster|sesame|mustard|celery|strawberr(?:y|ies)|kiwi|banana|fruit|tomato(?:es)?)\b/i;
const ENVIRONMENT = /\b(?:pollen|hay fever|dust|dust mites?|mould|mold|pets?|cats?|dogs?|animal hair|grass|trees?|perfume|fragrance|smoke|nickel|sun|sunlight|cold)\b/i;
const INSECTS = /\b(?:bees?|wasps?|hornets?|insect stings?|bee stings?|mosquito(?:es)?|ants?)\b/i;
const LATEX = /\blatex\b/i;
const ALLERGY_CATEGORY: Array<[string, RegExp]> = [['LATEX', LATEX], ['INSECT', INSECTS], ['DRUG', DRUGS], ['FOOD', FOODS], ['ENVIRONMENTAL', ENVIRONMENT]];

export function readAllergy(text: string): Read | null {
  if (/\?/.test(text) || /\b(?:not|no longer|used to be|grew out of|never)\s+(?:been\s+)?allergic\b|\bno allerg/i.test(text)) return null;
  const match = /\bi(?:'m|'ve|\b)[^.;!?,]{0,40}?\ballergic\s+to\b|\ballergy to\b|\bi have an? (?:\w+\s+)?allergy to\b/i.exec(text);
  if (!match) return null;
  const end = match.index + match[0].length;
  const substance = after(text, end, /\s+(?:it|that|which|and it|and i|but|when|because|since|i get|i got|causes?|gives?|makes?|so)\b|[,.;!-]/i, 200);
  if (substance.length < 2) return null;
  const read = make();
  put(read, 'substance', substance, substance);
  const category = ALLERGY_CATEGORY.find(([, pattern]) => pattern.test(substance));
  if (category) put(read, 'category', category[0], category[1].exec(substance)![0]);
  const reaction = /\b(?:it\s+(?:gives|makes|causes|made|gave|caused)\s+me|i\s+(?:get|got|break out in|come out in|develop|developed|had|have had|swell up|go into)|makes me|gives me|causes)\s+(?:a\s+|an\s+)?(.+?)(?:[.;!]|$)/i.exec(text.slice(end));
  if (reaction) {
    const words = reaction[1].trim().replace(/[\s,]+$/g, '');
    if (words.length >= 2 && words.length <= 500) put(read, 'reaction', words, words);
  }
  const severity = /\b(?:anaphyla(?:xis|ctic)|life[- ]threatening)\b/i.test(text) ? ['LIFE_THREATENING', /\b(?:anaphyla(?:xis|ctic)|life[- ]threatening)\b/i] : /\bsevere(?:ly)?\b/i.test(text) ? ['SEVERE', /\bsevere(?:ly)?\b/i] : /\bmoderate\b/i.test(text) ? ['MODERATE', /\bmoderate\b/i] : /\bmild(?:ly)?\b/i.test(text) ? ['MILD', /\bmild(?:ly)?\b/i] : null;
  if (severity) put(read, 'severity', severity[0] as string, (severity[1] as RegExp).exec(text)![0]);
  // reported by her as a reaction she had, or only suspected; a plain "allergic to" is asked
  if (UNSURE.test(text)) put(read, 'assertion', 'SUSPECTED', UNSURE.exec(text)![0]);
  else if (read.fields.reaction !== undefined || /\b(?:had a reaction|reacted|reaction to)\b/i.test(text)) put(read, 'assertion', 'REACTION_REPORTED', (read.quotes.reaction ?? 'reaction'));
  return read;
}

// ---- family history
const FAMILY_CONDITIONS = /\b(?:type\s*[12]\s+diabetes|diabetes|high blood pressure|hypertension|heart disease|heart attack|stroke|breast cancer|ovarian cancer|cervical cancer|womb cancer|uterine cancer|bowel cancer|colon cancer|cancer|endometriosis|pcos|polycystic ovar(?:y|ian) syndrome|thyroid (?:disease|problems?|condition)|hypothyroidism|hyperthyroidism|osteoporosis|depression|asthma|early menopause|fibroids?|blood clots?|thrombosis|high cholesterol|dementia|alzheimer'?s|epilepsy|sickle cell|thalassaemia|thalassemia|lupus|multiple sclerosis)\b/i;
const RELATIVE_WORDS: Array<[string, RegExp]> = [
  ['MATERNAL_GRANDMOTHER', /\bmaternal\s+grand(?:mother|ma)\b|\bmy mum'?s (?:mum|mother)\b|\bmother'?s mother\b/i],
  ['MATERNAL_GRANDFATHER', /\bmaternal\s+grand(?:father|pa)\b|\bmother'?s father\b/i],
  ['PATERNAL_GRANDMOTHER', /\bpaternal\s+grand(?:mother|ma)\b|\bfather'?s mother\b/i],
  ['PATERNAL_GRANDFATHER', /\bpaternal\s+grand(?:father|pa)\b|\bfather'?s father\b/i],
  ['MOTHER', /\bmy\s+(?:mother|mum|mom|mama)\b/i],
  ['FATHER', /\bmy\s+(?:father|dad|papa)\b/i],
  ['SISTER', /\bmy\s+sister\b/i],
  ['BROTHER', /\bmy\s+brother\b/i],
  ['DAUGHTER', /\bmy\s+daughter\b/i],
  ['SON', /\bmy\s+son\b/i],
  ['AUNT', /\bmy\s+(?:aunt|auntie|aunty)\b/i],
  ['UNCLE', /\bmy\s+uncle\b/i],
  ['COUSIN', /\bmy\s+cousin\b/i],
];

export function readFamilyHistory(text: string): Read | null {
  if (/\?/.test(text) || UNSURE.test(text)) return null;
  const condition = FAMILY_CONDITIONS.exec(text);
  if (!condition) return null;
  const ties = /\b(?:has|had|have|got|was diagnosed with|were diagnosed with|died of|died from|suffers? from|suffered from|developed|runs? in (?:my|the) family|in my family)\b/i.test(text) || /\bfamily history\b/i.test(text);
  if (!ties) return null;
  const read = make();
  put(read, 'conditionText', condition[0].toLowerCase(), condition[0]);
  const relative = RELATIVE_WORDS.find(([, pattern]) => pattern.test(text));
  if (relative) put(read, 'relative', relative[0], relative[1].exec(text)![0]);
  else if (/\bin my family\b|\bruns in the family\b|\bfamily history\b|\bmy family\b/i.test(text)) put(read, 'relative', 'OTHER', /\bin my family\b|\bruns in the family\b|\bfamily history\b|\bmy family\b/i.exec(text)![0]);
  else if (/\bgrand(?:mother|ma|father|pa)\b/i.test(text)) return { ...read, notices: ['I need to know which side of the family the grandparent is on.'] };
  else return null;
  const age = /\b(?:at|aged|at age|at the age of|since)\s+(\d{1,3})\b/i.exec(text);
  if (age && Number(age[1]) <= 120) put(read, 'onsetAgeYears', Number(age[1]), age[0]);
  return read;
}

// ---- a medicine she started: its name only
const NOT_A_MEDICINE = /^(?:medication|medicine|meds?|pills?|tablets?|capsules?|treatment|therapy|exercise|yoga|running|walking|swimming|cycling|trying|taking|using|the stairs|stairs|vitamins?|supplements?|a|an|the|my|some|new|it|them|this|that|something|nothing|antibiotics?|painkillers?|contraception)$/i;

export function readMedicine(text: string, ctx: Ctx, times: TimeMention[]): Read | null {
  if (/\?/.test(text) || UNSURE.test(text)) return null;
  const match = /\bi(?:'ve| have)?\s+(?:just\s+)?(?:started|begun|began|commenced)\s+(?:taking|on|using)\s+|\bi(?:'m| am)\s+(?:now\s+)?(?:on|taking)\s+|\bmy\s+(?:doctor|gp|gynaecologist|gynecologist|consultant|specialist|endocrinologist|midwife)\s+(?:has\s+)?(?:prescribed|put me on|started me on|gave me)\s+(?:me\s+)?|\bwas\s+(?:prescribed|put on)\s+|\bthey\s+(?:prescribed|put me on)\s+(?:me\s+)?/i.exec(text);
  if (!match) return null;
  const end = match.index + match[0].length;
  const name = after(text, end, /\s+(?:(?:for|to|because|since|and|but|every|daily|twice|once|yesterday|today|last|this|on|in|at|from|by|after)\b|\d)|[,.;!]/i, 180).replace(/\s+(?:tablets?|pills?|capsules?|medicine|medication)$/i, '');
  const words = name.split(/\s+/);
  if (name.length < 3 || words.length > 3 || words.some((word) => NOT_A_MEDICINE.test(word)) || !/^[A-Za-z][A-Za-z0-9' -]*$/.test(name)) return null;
  // a medicine, not a habit: her doctor prescribed it, or she names a dose, or she calls it a medicine
  const prescribed = /\b(?:prescribed|put me on|started me on|gave me)\b/i.test(text) || /\b\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu)\b/i.test(text) || /\b(?:medicine|medication|tablets?|pills?|capsules?|injections?|prescription)\b/i.test(text);
  if (!prescribed) return null;
  if (ctx.medications.some((medication) => medication.name.toLowerCase().startsWith(name.toLowerCase().split(' ')[0]))) return null;
  const read = make();
  put(read, 'name', name, name);
  day(times, read, 'startedOn');
  if (/\b\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu)\b/i.test(text) || /\b(?:every|daily|twice|once|per day)\b/i.test(text)) {
    read.notices = ['I record only the name. Add the dose and how often yourself, so that nothing is guessed.'];
  }
  return read;
}

// ---- a reaction to a medicine in her list
const REACTION_TERMS = /\b(?:nausea|vomiting|sick|rash|hives|itching|itchy|swelling|swollen|dizziness|dizzy|headaches?|diarrh?oea|constipation|cough|drowsiness|drowsy|insomnia|fatigue|tiredness|palpitations?|stomach (?:pain|upset|ache)|cramps?|hair loss|weight gain|mood swings?|anxiety|blurred vision|shaking|tremors?|dry mouth|bleeding|spotting)\b/i;

export function readMedicationReaction(text: string, ctx: Ctx, times: TimeMention[]): Read | null {
  if (/\?/.test(text) || UNSURE.test(text) || ctx.medications.length === 0) return null;
  const cue = /\b(?:gave me|gives me|caused|causes|made me (?:feel )?|makes me (?:feel )?|reaction to|side effects? (?:from|of|with)|had (?:a |an )?[a-z ]{0,20}(?:after|from|on) (?:taking|starting|the)|after taking|since (?:taking|starting))\b/i.test(text);
  if (!cue) return null;
  const hits = ctx.medications.filter((medication) => {
    const first = medication.name.toLowerCase().split(/[\s,(]+/)[0];
    return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
  });
  if (hits.length !== 1) return null;
  const term = REACTION_TERMS.exec(text);
  if (!term) return null;
  const read = make();
  put(read, 'medicationId', hits[0].id, hits[0].name.split(/[\s,(]+/)[0]);
  put(read, 'medicationName', hits[0].name, hits[0].name.split(/[\s,(]+/)[0]);
  put(read, 'name', term[0].toLowerCase(), term[0]);
  const severity: Array<[string, RegExp]> = [['VERY_SEVERE', /\bvery severe\b|\bunbearable\b/i], ['SEVERE', /\bsevere(?:ly)?\b|\bterrible\b|\bawful\b/i], ['MODERATE', /\bmoderate\b/i], ['MILD', /\bmild(?:ly)?\b|\bslight(?:ly)?\b/i]];
  const level = severity.find(([, pattern]) => pattern.test(text));
  if (level) put(read, 'severity', level[0], level[1].exec(text)![0]);
  day(times, read, 'startedDay');
  return read;
}

// ---- contraception she uses
const METHODS: Array<[string, RegExp]> = [
  ['PROGESTOGEN_ONLY_PILL', /\b(?:mini[- ]?pill|progest(?:ogen|in)[- ]only pill|pop pill)\b/i],
  ['COMBINED_PILL', /\bcombined (?:contraceptive )?pill\b/i],
  ['HORMONAL_IUD', /\b(?:mirena|kyleena|hormonal (?:iud|coil|ius)|ius\b)\b/i],
  ['COPPER_IUD', /\b(?:copper (?:iud|coil)|paragard)\b/i],
  ['IMPLANT', /\b(?:implant|nexplanon)\b/i],
  ['INJECTION', /\b(?:depo(?:-provera)?|contraceptive injection|birth control shot|the injection)\b/i],
  ['PATCH', /\b(?:contraceptive patch|birth control patch)\b/i],
  ['VAGINAL_RING', /\b(?:vaginal ring|nuvaring|contraceptive ring)\b/i],
  ['CONDOM', /\bcondoms?\b/i],
  ['DIAPHRAGM', /\bdiaphragm\b/i],
  ['FERTILITY_AWARENESS', /\b(?:fertility awareness|natural family planning|rhythm method)\b/i],
  ['STERILISATION', /\b(?:sterili[sz]ation|tubes tied|tubal ligation|had my tubes)\b/i],
  ['EMERGENCY', /\b(?:morning[- ]after pill|emergency contraception|plan b)\b/i],
];
/** The pill, or a coil: said, but not which kind. Asked, never guessed. */
const AMBIGUOUS_METHOD = /\b(?:the pill|birth control pills?|contraceptive pill|the coil|a coil|coil|an iud|iud|the patch)\b/i;

export function readContraception(text: string, ctx: Ctx): Read | null {
  if (/\?/.test(text) || UNSURE.test(text) || /\b(?:stopped|stop|came off|coming off|removed|quit|ended|don't use|do not use|not using|no longer)\b/i.test(text)) return null;
  const cue = /\bi(?:'m| am| have been|'ve been)?\s+(?:now\s+)?(?:using|on|taking|started(?: using| taking| on)?|got|had|have|switched to)\b|\bwe(?:'re| are)?\s+using\b|\bstarted (?:the )?(?:pill|contraception)\b/i.exec(text);
  const method = METHODS.find(([, pattern]) => pattern.test(text));
  const ambiguous = AMBIGUOUS_METHOD.exec(text);
  if (!cue || (!method && !ambiguous)) return null;
  const read = make();
  if (method) put(read, 'method', method[0], method[1].exec(text)![0]);
  put(read, 'isCurrent', true, cue[0]);
  const date = findPartial(text, ctx.now, ctx.zone);
  if (date) put(read, 'startedOn', date.value, date.words);
  return read;
}

// ---- the stage of life she says she is in
const STAGES: Array<[string, RegExp]> = [
  ['PERIMENOPAUSE', /\bperi-?menopaus(?:e|al)\b/i],
  ['MENOPAUSE', /\b(?:in|entered|reached|gone through|through|hit|reached)\s+(?:the\s+)?menopause\b|\bi(?:'m| am)\s+menopausal\b|\bpost-?menopaus(?:e|al)\b/i],
  ['POSTPARTUM', /\bpost-?partum\b|\bafter (?:the )?birth\b|\bjust (?:had|given birth)\b|\bgave birth\b/i],
  ['PREGNANT', /\bi(?:'m| am)\s+(?:now\s+)?pregnant\b|\bi(?:'ve| have)\s+(?:just\s+)?(?:found out|discovered) i(?:'m| am) pregnant\b/i],
  ['CONCEIVING', /\bwe(?:'re| are)\s+(?:now\s+)?(?:trying|planning)\s+(?:for a baby|to conceive|to get pregnant|a pregnancy)\b|\bi(?:'m| am)\s+(?:now\s+)?(?:trying|planning)\s+(?:for a baby|to conceive|to get pregnant)\b/i],
];

export function readLifeStage(text: string, ctx: Ctx, times: TimeMention[]): Read | null {
  if (/\?/.test(text) || UNSURE.test(text) || /\b(?:not|no longer|isn't|wasn't|never)\b[^.]{0,20}\b(?:pregnant|menopaus|postpartum)/i.test(text)) return null;
  const first = /\bi\b|\bwe(?:'re| are)\b/i.test(text);
  const hit = STAGES.find(([, pattern]) => pattern.test(text));
  if (!first || !hit) return null;
  const read = make();
  put(read, 'stage', hit[0], hit[1].exec(text)![0]);
  const since = times.find((item) => item.kind === 'DAY');
  if (since?.date) put(read, 'day', since.date, since.text);
  void findTimes;
  void ctx;
  return read;
}
