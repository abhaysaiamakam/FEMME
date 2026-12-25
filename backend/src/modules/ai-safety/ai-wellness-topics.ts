/**
 * Which reviewed wellness items (`wellness-*`, H4 stage B) FEMME AI may offer for a question (H5 stage E4). **Deterministic and pure**: the words of her
 * question are matched here, in code, against a fixed list of item keys; the model never sees a key and never writes the explanation, it may only name a
 * candidate by its id and FEMME shows the library's own text. The question is read in memory and never stored. An item that does not exist or is not
 * published is simply not offered (the lookup answers 404). Nothing here reads her records: wellness information is general, not a statement about her.
 *
 * Items about pregnancy, the weeks after birth or the change of life are offered only when her question says so; the items for a phase of the cycle only
 * when the question names the phase. A question about being in crisis offers the "getting help now" item and nothing that could sound like treatment.
 */
export const MAX_WELLNESS_KEYS = 3;

interface Topic {
  /** All of these must match the question. */
  all: readonly RegExp[];
  keys: readonly string[];
}

const EAT = /\b(eat\w*|food|diet|nutrition\w*|meal\w*|snack\w*)\b/i;
const MOVE = /\b(exercis\w*|workout\w*|movement|moving|move|active|activity|walk\w*|yoga|stretch\w*|gym)\b/i;
const PERIOD = /\b(period|menstrua\w*|bleeding|during my period)\b/i;
const FOLLICULAR = /\b(follicular|after my period|first half of my cycle)\b/i;
const OVULATION = /\b(ovulat\w*|fertile window|mid[- ]?cycle)\b/i;
const LUTEAL = /\b(luteal|before my period|pms|premenstrual|week before)\b/i;
const PREGNANT = /\b(pregnan\w*|trimester|antenatal|bump)\b/i;
const POSTPARTUM = /\b(postpartum|after (the )?(birth|delivery|baby)|new mum|new mother|after having (a|my) baby)\b/i;
const MENOPAUSE = /\b(menopaus\w*|perimenopaus\w*|change of life)\b/i;

/** Topics are tried in order and **the first that matches decides**: specific topics come before general ones, so one question gets one coherent set of items. */
const TOPICS: readonly Topic[] = [
  { all: [/\b(suicid\w*|hurt(ing)? myself|harm(ing)? myself|end my life|cannot keep myself safe|can't keep myself safe|crisis)\b/i], keys: ['wellness-mental-urgent-help'] },
  { all: [LUTEAL, EAT], keys: ['wellness-nutrition-phase-luteal'] },
  { all: [LUTEAL, MOVE], keys: ['wellness-movement-phase-luteal'] },
  { all: [FOLLICULAR, EAT], keys: ['wellness-nutrition-phase-follicular'] },
  { all: [OVULATION, EAT], keys: ['wellness-nutrition-phase-ovulation'] },
  { all: [FOLLICULAR, MOVE], keys: ['wellness-movement-phase-follicular'] },
  { all: [OVULATION, MOVE], keys: ['wellness-movement-phase-ovulation'] },
  { all: [PERIOD, EAT], keys: ['wellness-nutrition-phase-menstrual'] },
  { all: [PERIOD, MOVE], keys: ['wellness-movement-phase-menstrual'] },
  { all: [/\bpcos\b/i, EAT], keys: ['wellness-pcos-eating'] },
  { all: [/\bpcos\b/i, MOVE], keys: ['wellness-pcos-movement'] },
  { all: [/\bpcos\b/i, /\b(track\w*|record\w*|log\w*|note\w*)\b/i], keys: ['wellness-pcos-tracking'] },
  { all: [/\bpelvic floor\b/i], keys: ['wellness-pregnancy-movement-pelvic-floor'] },
  { all: [PREGNANT, MOVE], keys: ['wellness-pregnancy-movement-general', 'wellness-pregnancy-movement-stop-signs'] },
  { all: [POSTPARTUM, MOVE], keys: ['wellness-postpartum-gentle-movement'] },
  { all: [POSTPARTUM, /\b(rest|mood|sleep|tired|exhaust\w*|low|sad)\b/i], keys: ['wellness-postpartum-rest-and-mood'] },
  { all: [MENOPAUSE, /\b(hot flush\w*|hot flash\w*|night sweat\w*|sweat\w*)\b/i], keys: ['wellness-perimenopause-hot-flushes'] },
  { all: [/\b(hot flush\w*|hot flash\w*|night sweat\w*)\b/i], keys: ['wellness-perimenopause-hot-flushes'] },
  { all: [MENOPAUSE, MOVE], keys: ['wellness-perimenopause-movement-and-bones'] },
  { all: [/\b(mood|moody|irritab\w*)\b/i, /\b(period|cycle|pms|premenstrual|luteal)\b/i], keys: ['wellness-mental-mood-and-cycle'] },
  { all: [/\b(low mood|feeling low|feel low|sad|down|depress\w*|hopeless)\b/i], keys: ['wellness-mental-low-mood'] },
  { all: [/\b(worr\w*|anxi\w*|panic|overthink\w*)\b/i], keys: ['wellness-mental-worry', 'wellness-breathing-slow'] },
  { all: [/\b(stress\w*|overwhelm\w*)\b/i], keys: ['wellness-mental-stress-check', 'wellness-breathing-slow'] },
  { all: [/\b(journal\w*|writing it down|write (it|things) down)\b/i], keys: ['wellness-mental-journal'] },
  { all: [/\b(sigh|long exhale|breathe out slowly)\b/i], keys: ['wellness-breathing-sigh'] },
  { all: [/\b(breath\w*|calm down)\b/i, /\b(box|square)\b/i], keys: ['wellness-breathing-box'] },
  { all: [/\b(breath\w*|calm down)\b/i, /\b(belly|stomach|diaphragm)\b/i], keys: ['wellness-breathing-belly'] },
  { all: [/\bbreath\w*\b/i], keys: ['wellness-breathing-slow', 'wellness-breathing-belly', 'wellness-breathing-box'] },
  { all: [/\b(body scan)\b/i], keys: ['wellness-meditation-body-scan'] },
  { all: [/\b(meditat\w*|mindful\w*)\b/i, /\b(evening|night|bed|wind down|sleep)\b/i], keys: ['wellness-meditation-wind-down'] },
  { all: [/\b(meditat\w*|mindful\w*)\b/i], keys: ['wellness-meditation-mindful-minute', 'wellness-meditation-body-scan', 'wellness-meditation-kind-thoughts'] },
  { all: [/\b(sleep\w*|insomnia|bedtime|cannot sleep|can't sleep|trouble sleeping)\b/i, /\b(screen\w*|phone\w*)\b/i], keys: ['wellness-sleep-screens'] },
  { all: [/\b(sleep\w*|insomnia|bedtime|cannot sleep|can't sleep|trouble sleeping)\b/i], keys: ['wellness-sleep-routine', 'wellness-sleep-evening', 'wellness-sleep-screens'] },
  { all: [/\b(stretch\w*)\b/i, /\b(evening|night|bed|relax\w*|unwind)\b/i], keys: ['wellness-relaxation-stretch'] },
  { all: [/\b(relax\w*|unwind|wind down|tension|tense)\b/i], keys: ['wellness-relaxation-muscles', 'wellness-relaxation-warmth', 'wellness-relaxation-grounding'] },
  { all: [/\b(ground\w*|overwhelmed)\b/i], keys: ['wellness-relaxation-grounding'] },
  { all: [/\b(water|hydrat\w*|drink\w*|thirst\w*)\b/i], keys: ['wellness-everyday-hydration'] },
  { all: [/\b(routine|habit\w*)\b/i], keys: ['wellness-everyday-routine'] },
  { all: [MOVE], keys: ['wellness-everyday-consistency'] },
];

/** The item keys FEMME AI may offer for a question, most specific first, at most {@link MAX_WELLNESS_KEYS}, each once. */
export function wellnessKeysFor(question: string | undefined | null): string[] {
  const text = (question ?? '').slice(0, 2000);
  if (text.trim().length === 0) return [];
  const keys: string[] = [];
  for (const topic of TOPICS) {
    if (!topic.all.every((pattern) => pattern.test(text))) continue;
    for (const key of topic.keys) if (!keys.includes(key)) keys.push(key);
    break;
  }
  return keys.slice(0, MAX_WELLNESS_KEYS);
}

/** Every key this file can offer (so that a test can check each is a real, published item). */
export const ALL_WELLNESS_KEYS: readonly string[] = [...new Set(TOPICS.flatMap((topic) => topic.keys))];
