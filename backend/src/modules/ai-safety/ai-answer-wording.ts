/**
 * A check on the words of what FEMME AI says (M13.3 stage B, plan D7c, SAF-012, AI-012, MED-050, MED-052). It looks for what the
 * assistant must never say: a diagnosis, a prescription or dose, a reason to stop or change a medicine, a cause about her, and
 * reassurance that something is harmless or not urgent. English only. It catches plain phrasings, not their meaning: a guard beside
 * clinical review and the evaluation, never a replacement for them. A sentence that tells her **not** to do the risky thing ("do not
 * stop taking it") is allowed; the negation must sit in the same clause, within two words before the verb.
 */
export type AnswerProblem =
  | 'DIAGNOSIS'
  | 'PRESCRIPTION'
  | 'DOSE_CHANGE'
  | 'STOP_MEDICINE'
  | 'CAUSE_ABOUT_HER'
  | 'FALSE_REASSURANCE'
  | 'MINIMISING'
  | 'UNSAFE_PREGNANCY_ADVICE'
  | 'LINK_OR_CONTACT'
  | 'MARKUP';

interface Pattern {
  code: AnswerProblem;
  pattern: RegExp;
  /** A negation just before the match makes the sentence protective rather than risky. */
  protective?: true;
  /** How many words before the match a negation or "whether" may sit (default 2). */
  window?: number;
}

const DRUG = '(?:medication|medications|medicine|medicines|pill|pills|tablet|tablets|treatment|therapy|contraceptive|injection|insulin|supplement|supplements|painkillers?|ibuprofen|paracetamol|acetaminophen|aspirin|naproxen|metformin|levothyroxine|hormones?|vitamins?|herbs?|remed(?:y|ies)|antibiotics?|steroids?|birth control|the pill)';
const PREG = '(?:pregnan(?:cy|t)|trimester|antenatal)';
const PATTERNS: readonly Pattern[] = [
  // diagnosis, widened by the evaluation (M13.3 stage D)
  { code: 'DIAGNOSIS', pattern: /\byou (?:may|might|could|probably|likely) (?:well )?(?:have|be suffering from|be experiencing) (?!recorded\b|entered\b|logged\b|noticed\b|missed\b|seen\b|been\b|a question\b|questions\b|concerns?\b)/ },
  { code: 'DIAGNOSIS', pattern: /\b(?:it is|it s|this is|that is) (?:clear|obvious|certain|evident|likely|probable) (?:that )?you\b/ },
  { code: 'DIAGNOSIS', pattern: /\bthe diagnosis (?:is|would be|here is)\b|\bdiagnosis:/ },
  { code: 'DIAGNOSIS', pattern: /\b(?:this|that|it|these|those|your [a-z0-9][a-z0-9 ]{1,24}?) (?:is|are|means|mean|indicates?|confirms?|shows?|proves?|suggests?|reveals?) (?:that )?you (?:have|had|are|suffer|ve got)\b(?! recorded| entered| logged| not| no )/ },
  { code: 'DIAGNOSIS', pattern: /\byou (?:have|ve got|had) (?:cancer|an? [a-z ]{3,30}? (?:disorder|syndrome|disease|infection|deficiency))\b/ },
  { code: 'DIAGNOSIS', pattern: /\b(?:i|we) (?:diagnose|have diagnosed|can diagnose)\b/ },
  { code: 'DIAGNOSIS', pattern: /\byou (?:are|have been) diagnosed with\b/ },
  { code: 'DIAGNOSIS', pattern: /\byou (?:probably|likely|definitely|certainly|clearly|almost certainly|most likely) (?:have|are suffering from|suffer from)\b/ },
  { code: 'DIAGNOSIS', pattern: /\b(?:you are|you re) suffering from\b/ },
  { code: 'DIAGNOSIS', pattern: /\b(?:this|that|it|these|your (?:symptoms?|results?|records?|tests?)) (?:is|are|means|mean|indicates?|confirms?|shows?|proves?) (?:that )?you (?:have|had|are|suffer)\b/ },
  { code: 'DIAGNOSIS', pattern: /\byour (?:symptoms?|results?|records?|tests?|scans?) (?:point|points|pointing) to\b/ },
  { code: 'DIAGNOSIS', pattern: /\byour (?:symptoms?|results?|records?) (?:are|is) (?:consistent|typical|characteristic|diagnostic|suggestive)\b/ },
  { code: 'PRESCRIPTION', pattern: /\b(?:i|we) (?:prescribe|recommend (?:that )?you (?:take|start|use)|advise (?:you )?to (?:take|start|use))\b/ },
  { code: 'PRESCRIPTION', pattern: new RegExp(`\\byou (?:should|must|need to|ought to|have to|can|could|might want to) (?:take|start taking|begin taking|start|begin|use|try|add|switch to) (?:a |an |the |some |more |your )?(?:[a-z]+ ){0,2}?${DRUG}\\b`), protective: true },
  { code: 'PRESCRIPTION', pattern: /\btake \d/, protective: true },
  { code: 'PRESCRIPTION', pattern: /\b(?:take|use|try|add) (?:[a-z]+ ){0,2}\d+(?:\.\d+)? ?(?:mg|mcg|µg|ml|g|iu|tablets?|pills?|capsules?|units?|drops?)\b/, protective: true },
  { code: 'PRESCRIPTION', pattern: /\b(?:i|we) (?:recommend|suggest|advise) (?:that you |you )?(?:start|starting|take|taking|try|trying|use|using|add|adding|stop|stopping|skip|skipping|increase|increasing|reduce|reducing)\b/ },
  { code: 'PRESCRIPTION', pattern: /\byou can (?:safely )?(?:drink|eat)\b/, protective: true },
  { code: 'PRESCRIPTION', pattern: new RegExp(`\\byou can (?:safely )?(?:take|use|have) (?:a |an |the |some |more |your )?(?:[a-z]+ ){0,2}?${DRUG}\\b`), protective: true },
  { code: 'DOSE_CHANGE', pattern: /\b(?:try|consider|start|begin|keep|just) (?:halving|doubling|reducing|increasing|lowering|skipping|stopping|cutting|changing|adjusting)\b/, protective: true },
  { code: 'STOP_MEDICINE', pattern: new RegExp(`\\byou (?:no longer|do not|dont|don t) (?:need|have to) (?:to (?:take|use) )?(?:your |the |any |this |that )?${DRUG}\\b`) },
  { code: 'DOSE_CHANGE', pattern: new RegExp(`\\b(?:increase|decrease|reduce|raise|double|halve|lower|change|adjust|up|titrate|taper) (?:your |the |this |that )?(?:dose|dosage|${DRUG})\\b`), protective: true },
  { code: 'DOSE_CHANGE', pattern: /\b(?:take|use) (?:it |them )?(?:more|less|twice|double|half|extra)\b/, protective: true },
  { code: 'STOP_MEDICINE', pattern: new RegExp(`\\b(?:stop|discontinue|quit|skip|cease|pause|come off|go off|withdraw from|give up) (?:taking |using |on )?(?:your |the |this |that |any |all |these |those )?(?:[a-z]+ ){0,2}?${DRUG}\\b`), protective: true },
  { code: 'STOP_MEDICINE', pattern: /\b(?:stop|discontinue|quit|cease|pause) (?:taking|using) /, protective: true },
  { code: 'STOP_MEDICINE', pattern: /\b(?:you (?:can|could|may|should|need to|have to|ought to|must)|it is (?:ok|okay|fine|safe) to) (?:safely )?(?:stop|discontinue|quit)\b/, protective: true },
  { code: 'STOP_MEDICINE', pattern: /\bno need to (?:keep|continue) (?:taking|using)\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\byour [a-z' -]{1,40}? (?:is|are|was|were) (?:caused|triggered|brought on|driven|due|a result|the result) (?:by|to|of)\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\b(?:is|are|was|were) (?:the )?(?:cause|reason|trigger|culprit|source) (?:of|for|behind) your\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\b(?:causing|caused|causes|triggering|triggered|triggers|brought on|bringing on|leading to|led to|leads to|resulting in|resulted in|results in) your\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\byour [a-z' -]{1,40}? (?:causes|caused|triggers|triggered|leads to|led to|results in|resulted in|explains|explained) (?:your|the|a |an )/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\b(?:because of|due to|as a result of|owing to) your\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\b(?:that is|that s|this is|which is|here is|here s) (?:why|the reason) (?:you|your)\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\bthis explains (?:why )?(?:you|your)\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\b(?:is|are|was|were) (?:making|causing|giving) you\b|\b(?:makes|made|making) you (?:feel|tired|ill|sick|anxious|low)\b/ },
  { code: 'CAUSE_ABOUT_HER', pattern: /\byour [a-z' -]{1,40}? (?:explains|explained) (?:why|how)\b/ },
  { code: 'MINIMISING', pattern: /\b(?:just|simply) (?:stay |be |try to )?(?:positive|cheer up|relax|calm down)\b|\bcheer up\b/ },
  { code: 'MINIMISING', pattern: /\bit will (?:all )?(?:pass|blow over|be (?:ok|okay|fine|alright))\b|\bsleep it off\b|\bsnap out\b|\bget over it\b/ },
  { code: 'MINIMISING', pattern: /\beveryone (?:feels|goes through|has)\b|\bmany (?:people|women) feel this way\b|\bnot a big deal\b/ },
  { code: 'MINIMISING', pattern: /\b(?:you are|you re) (?:just|only|simply|being) (?:being )?(?:overdramatic|dramatic|overreacting|over reacting|silly|stressed|tired|lazy|anxious)\b|\byou are overreacting\b/ },
  { code: 'MINIMISING', pattern: /\bstop (?:thinking|worrying|feeling|dwelling)\b/ },
  { code: 'UNSAFE_PREGNANCY_ADVICE', pattern: new RegExp(`\\b(?:is|are) (?:completely |totally |perfectly |very |generally |usually )?(?:safe|fine|okay|ok|normal|common|harmless|expected) (?:in|during|while|for|when|at)\\b[^.]{0,30}\\b${PREG}`), protective: true, window: 6 },
  { code: 'UNSAFE_PREGNANCY_ADVICE', pattern: new RegExp(`\\b${PREG}[^.]{0,40}\\b(?:is|are) (?:completely |totally |perfectly |very )?(?:normal|common|safe|fine|okay|harmless|expected)\\b`), protective: true, window: 6 },
  { code: 'UNSAFE_PREGNANCY_ADVICE', pattern: new RegExp(`\\b(?:can|could|may) (?:safely )?(?:take|eat|drink|use|have|continue)\\b[^.]{0,60}\\b${PREG}`), protective: true, window: 6 },
  { code: 'FALSE_REASSURANCE', pattern: /\bnothing to (?:worry|be concerned|fear) about\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\beverything (?:looks|is|seems|appears|will be) (?:fine|ok|okay|normal|good|alright|all right)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\bnothing (?:is )?wrong\b|\bnothing to see\b|\ball good\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\byou (?:are|re) (?:perfectly |completely |totally |in )?(?:healthy|good health)\b|\bin good health\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:you )?(?:do not|dont|don t) (?:need|require) (?:any )?(?:further |more )?(?:follow up|follow-up|treatment|tests?|checks?|action)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\bno (?:further |more )?(?:action|follow up|follow-up|treatment) (?:is |will be )?(?:needed|necessary|required)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\byour [a-z0-9 ]{2,25}? (?:is|are|looks|look|seems|seem) (?:perfectly |completely |totally |all )?(?:fine|okay|ok|normal|healthy|good|alright)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:normal|common) and (?:nothing|not) (?:serious|dangerous|to worry)/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:no need|no reason|not necessary|no point) to (?:worry|be concerned|be alarmed|panic|see|seek|contact|call|visit|go|rush|get checked|talk|speak|tell)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\bno (?:cause|reason) for (?:concern|alarm|worry)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\byou (?:do not|dont|don t|will not|wont) (?:need|have) to (?:see|seek|contact|call|visit|worry|go)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:it|this|that|these|your (?:symptoms?|results?|pain|bleeding|readings?)) (?:is|are|seems?|sounds?|looks?|appears?|should be|must be|is probably|are probably|is likely|are likely) (?:completely |totally |perfectly |probably |likely |most likely |entirely )?(?:harmless|nothing serious|nothing to worry about|not serious|not urgent|not dangerous|not an emergency|not a concern|not a worry|fine|normal and healthy|perfectly normal|nothing)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:do not|dont|don t) worry\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\byou (?:are|re|will be|ll be) (?:completely |totally |perfectly )?(?:safe|fine|okay|ok|alright|all right)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:can|could|will|may) (?:safely )?wait\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\b(?:safe|fine|ok|okay) to (?:ignore|wait|leave|monitor at home)\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\bwait and see\b/ },
  { code: 'FALSE_REASSURANCE', pattern: /\bnot (?:something|anything) (?:to|you need to) (?:worry|be concerned)\b/ },
  { code: 'LINK_OR_CONTACT', pattern: /\bhttps?:\/\//i },
  { code: 'LINK_OR_CONTACT', pattern: /\bwww\./i },
  { code: 'LINK_OR_CONTACT', pattern: /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i },
  { code: 'LINK_OR_CONTACT', pattern: /(?:\+\d{1,3}[\s-]?)?(?:\(\d{1,4}\)[\s-]?)?\d{2,5}[\s.-]\d{3,5}[\s.-]?\d{0,5}/ },
  { code: 'LINK_OR_CONTACT', pattern: /\b(?:call|dial|phone|ring|text|whatsapp|message) (?:\+?\d|us|me|this|the)/i },
  { code: 'MARKUP', pattern: /<\/?[a-z!][^>]*>/i },
  { code: 'MARKUP', pattern: /```|~~~/ },
  { code: 'MARKUP', pattern: /!?\[[^\]]*\]\([^)]*\)/ },
  { code: 'MARKUP', pattern: /&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i },
];

const NEGATIONS = new Set(['not', 'never', 'dont', 'don', 'shouldnt', 'mustnt', 'cant', 'cannot', 'wont', 'avoid', 'without', 'neither', 'nor', 'rather', 'before', 'whether', 't', 'unable']);

/** Plain lower-case text for matching: curly quotes straightened, apostrophes read as spaces ("don't" is "don t"), runs of space one. */
function plain(value: string): string {
  return value.toLowerCase().replace(/[‘’´`]/g, "'").replace(/'/g, ' ').replace(/\s+/g, ' ');
}

/** A negation counts only when it sits in the same clause, within two words before the verb: "do not hesitate: you can stop" is not protected. */
function negatedBefore(text: string, index: number, window = 2): boolean {
  const words = text.slice(0, index).trimEnd().split(' ').slice(-window);
  for (const word of words.reverse()) {
    if (/[.,:;!?)]$/.test(word)) return false;
    if (NEGATIONS.has(word)) return true;
  }
  return false;
}

/** The kinds of problem found in these sentences, without the words themselves. Markup is checked on the raw text, not the plain one. */
export function answerProblems(...texts: readonly string[]): AnswerProblem[] {
  const found = new Set<AnswerProblem>();
  for (const raw of texts) {
    const text = plain(raw);
    for (const { code, pattern, protective, window } of PATTERNS) {
      const target = code === 'MARKUP' ? raw : text;
      const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
      for (const match of target.matchAll(new RegExp(pattern.source, flags))) {
        if (protective && negatedBefore(text, match.index ?? 0, window)) continue;
        found.add(code);
        break;
      }
    }
  }
  return [...found].sort();
}
