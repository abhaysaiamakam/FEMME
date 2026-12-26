// What FEMME says out loud, and how. The kindness is written here, in fixed words; what is said about her health is only ever what the
// checked answer already said. Nothing here advises, reassures her about a symptom, or explains a cause.
import { daysSaid, draftRows, nothingOf, readAnswer } from './talk.js';

const pick = (list, n) => list[n % list.length];
export const HELLO = ['Hello, I’m glad you’re here. How are you feeling today?', 'Hi, it’s lovely to hear from you. How has your day been?', 'Hello. I’m listening, and there’s no rush. What’s on your mind?'];
export const STILL = ['I’m still here. Take your time.', 'No hurry at all. I’m listening.'];
export const SORRY = ['Sorry, I missed that. Could you say it once more?', 'I didn’t quite catch that. Would you say it again for me?', 'I’m sorry, that wasn’t clear to me. One more time?'];
export const BYE = ['It was good to talk with you. Take care of yourself. I’m here whenever you want me.', 'Thank you for talking with me. Be gentle with yourself. Goodbye for now.'];
const NEXT = ['What else would you like to tell me?', 'Is there anything else on your mind?', 'I’m listening. What else?', 'Would you like to talk about anything else?'];
const plain = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const YES = /^(yes|yeah|yep|yup|yes please|sure|okay|ok|correct|right|thats right|that is right|yes thats right|yes it is|exactly|please do|go ahead|save it|yes save it|save|haan|ha|ji|haan ji|avunu|howdu)( please| thank you| thanks| femme| save it| thats right)*$/, NO = /^(no|nope|nah|no thanks|no thank you|not now|not right|thats wrong|wrong|no thats wrong|no its wrong|dont save it|do not save it|cancel|discard|leave it|nahi|kaadu|illa)( thanks| thank you| please| femme)*$/;
/** Whether she said yes or no to what FEMME has just asked; anything longer is something new she is telling it. */
export const yesNo = (said) => (YES.test(plain(said)) ? 'yes' : NO.test(plain(said)) ? 'no' : '');
/** Her own words about ending the talk. */
export const isBye = (said) => /^(ok |okay |thats all |thank you |thanks )*(bye|bye bye|goodbye|good bye|good night|stop|stop listening|end|thats all|that is all|im done|i am done|nothing else|no thats all)( bye| femme| for now| thank you| thanks| for today)*$/.test(plain(said));
/** Words that mean she should have people to talk to in front of her now. FEMME opens its Help list and says nothing about why. */
export const needsPeople = (said) => /\b(kill(ing)? myself|end(ing)? my life|suicid\w*|want to die|wanna die|dont want to (live|be alive)|hurt(ing)? myself|harm(ing)? myself|self harm|cut(ting)? myself)\b/.test(plain(said));
export const PEOPLE = 'I’m really glad you told me. You don’t have to carry this alone. There are people on the screen now who you can call, any time.';

const TALK = [
  [/^(hi|hello|hey|namaste|good (morning|afternoon|evening))( femme| there)?( how are you)?$/, ['Hello! I’m so glad to hear your voice. How are you feeling today?', 'Hi there. I’m here with you. How has today been?']],
  [/^(im |i am |i feel |feeling |im feeling )?(good|great|fine|okay|ok|well|happy|better|much better|not bad|really good|very good|all good)( today| now| thank you| thanks)*$/, ['That’s lovely to hear. Is there anything you’d like me to write down, or look up for you?', 'I’m happy to hear that. What was the best part of your day?']],
  [/^(thank you|thanks|thank you so much|thanks a lot)( femme)?$/, ['You’re so welcome. What else can I do for you?', 'Always. I’m glad I could help. Is there anything else?']],
  [/how are you|how are you doing/, ['I’m well, thank you for asking. More importantly, how are you?']],
  [/(say|tell me) something (nice|kind|good|sweet)|cheer me up|make me (smile|happy)/, ['You made time today to look after yourself, and that matters. You deserve as much kindness as you give to everyone else. What would make today a little softer?', 'You don’t have to have it all together to be doing well. I’m glad you’re here. What’s one small thing you enjoyed today?']],
  [/^(who are you|what are you|are you (a )?(real|human|robot|person).*|whats your name)$/, ['I’m FEMME AI. I’m a computer, not a person and not a doctor, but I listen well, and I remember what you write down. What would you like to talk about?']],
  [/what can (you|i) (do|ask|say)|help me with|how do you work/, ['You can tell me how you feel, like, I have a headache since morning, and I’ll write it down for you. Or ask me about your sleep, your periods, your medicines or your results. Where shall we start?']],
  [/^(i want to|can we|lets|can i) (just )?talk( to you| to someone)?$|^talk to me$/, ['Of course. I’d like that. Tell me about your day, the good and the hard parts.']],
  [/\b(lonely|alone)\b/, ['I’m sorry. Feeling alone can be so heavy. I’m here to listen. Is there someone you trust who you could message today? And would you like to tell me more?']],
  [/\b(crying|cried|overwhelmed|too much|cant cope|hard day|bad day|rough day|terrible day)\b/, ['That sounds really hard, and I’m sorry. You don’t have to explain it neatly. What’s been weighing on you the most?']],
];
/** Small talk FEMME answers by itself; '' means it is a question or something to write down. */
export function smallTalk(said, n = 0) { const p = plain(said); if (p.split(' ').length > 14) return ''; const hit = TALK.find(([re]) => re.test(p)); return hit ? pick(hit[1], n) : ''; }
/** The calming pages FEMME can read to her when she asks for one, by the words she asks with. */
const GUIDES = [[/\b(box|square) breath/, 'wellness-breathing-box'], [/\bbelly breath/, 'wellness-breathing-belly'], [/\b(breath|breathing|breathe) (exercise|with me|slowly)|\b(help|guide|teach|let|lets|show)\b.*\bbreath|^breathing$/, 'wellness-breathing-slow'], [/\b(body scan)\b/, 'wellness-meditation-body-scan'], [/\bmeditat/, 'wellness-meditation-mindful-minute'], [/\b(help me|i want to|i need to|can you help me)\b.*\b(relax|calm|unwind)/, 'wellness-relaxation-grounding'], [/\bkind thoughts?\b/, 'wellness-meditation-kind-thoughts']];
export const guideOf = (said) => { const p = plain(said); return p.split(' ').length > 14 || /\b(cant|cannot|trouble|hard to|difficult|difficulty|short of|shortness)\b/.test(p) ? '' : GUIDES.find(([re]) => re.test(p))?.[1] ?? ''; };
/** "I am feeling really low" in the form FEMME's reader knows. Her words for the feeling stay as she said them. */
export function asReader(said) {
  const s = said.replace(/\bI(?:[’']m| am) feeling\b/gi, 'I feel').replace(/\bI(?:[’']m| am) not feeling (?:good|well|great)\b/gi, 'I feel low');
  // FEMME has just asked about today, so a bare "I feel tired" is about today; she hears the day read back before it is saved
  return /^(?:\W*\w+,?\s)?I(?:[’']m| am| feel)\s+(?:very |really |so |a bit |quite )?(?:tired|exhausted|stressed|anxious|sad|low|down|happy|energetic)\W*$/i.test(s.trim()) ? `${s.trim().replace(/\W+$/, '')} today` : s;
}

const soft = (label, name) => (/^symptom/i.test(label) ? (/pain|ache|cramp|migraine|headache/i.test(name) ? `I’m sorry about the ${name}.` : 'I’m sorry you’re dealing with that.') : /mood|check|energy|stress|tired/i.test(label) ? (/happy|energetic/i.test(name) ? 'That’s lovely to hear.' : 'Thank you for telling me. I’m sorry it feels that way.') : /period|bleed/i.test(label) ? 'Thank you for letting me know.' : /sleep/i.test(label) ? 'Got it, thank you.' : 'Okay, I’ve got that.');
const DAYS = /^(Today|Yesterday),.*$/, spokenRow = (r) => { const v = r.value.replace(DAYS, '$1').replace(/^(\d+) h\b/, (m, h) => `${h} hour${h === '1' ? '' : 's'}`).replace(/\b(\d+) min\b/, '$1 minutes'); return r.name === 'startedDay' ? `from ${low(v)}` : r.name === 'rating' ? `${v.replace(/ .*/, '')} out of 5` : low(v); };
const low = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
export const readBack = (d, today) => { const rows = draftRows(d, today).filter((r) => r.name !== 'note'), days = rows.filter((r) => /[dD]ay$/.test(r.name)), said = [...rows.filter((r) => !days.includes(r)), ...days].map(spokenRow); return `${/^(symptom|check-in)$/i.test(d.label) ? '' : `${low(d.label)}, `}${said.join(', ')}`; };
/** A check-in with no number yet: FEMME asks for one, and never works it out from her words. */
export const wantsRating = (d) => d.status === 'PENDING' && /^check-in$/i.test(d.label) && !d.fields.some((f) => /^(rating|stressLevel)$/.test(f.name));
const kindOf = (d) => String(d.fields.find((f) => f.name === 'kind')?.value ?? 'MOOD');
export const askRating = (d) => ({ MOOD: 'From one to five, how is your mood? One is very low, and five is great.', ENERGY: 'From one to five, how is your energy? One is very low, and five is full of energy.', FATIGUE: 'From one to five, how tired are you? One is a little, and five is completely worn out.', STRESS: 'Would you say your stress is low, moderate or high?' })[kindOf(d)] ?? 'From one to five, how is it?';
/** The number or word she answered with, as the entry's own field; null when it was something else. */
export function ratingOf(d, said) {
  const p = plain(said);
  if (kindOf(d) === 'STRESS') { const m = /^(?:its |it is |i think |about |very |quite |pretty )*(low|moderate|medium|high)(?: today| i think| stress)*$/.exec(p); return m ? { stressLevel: (m[1] === 'medium' ? 'moderate' : m[1]).toUpperCase() } : null; }
  const m = /^(?:its |it is |i think |i would say |id say |about |maybe |around |a |at )*([1-5]|one|two|to|too|three|four|for|five)(?: out of (?:5|five)| today| i think| maybe)*$/.exec(p); return m ? { rating: { one: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5 }[m[1]] ?? Number(m[1]) } : null;
}
export const skips = (said) => /^(skip|skip it|skip that|i dont know|not sure|im not sure|no idea)( please)?$/.test(plain(said));
/** Only a plain entry with nothing left to ask can be saved by saying yes. Anything clinical, or a setting, needs her eyes and her finger. */
export const byVoice = (d) => d.status === 'PENDING' && d.canConfirm && !d.clinical && !d.action && !d.question;
export const SAVED = ['Saved. Thank you for telling me.', 'Done, it’s in your records.', 'I’ve written that down for you.'];
export const LEFT = ['No problem, I won’t save it.', 'That’s fine, I’ve left it out.'];

const ASK = [[/headache|migraine/i, 'Is your head hurting today?'], [/sleep|slept/i, 'How did you sleep last night?'], [/period|cycle/i, 'And how are you feeling in yourself today?'], [/medicine|medication|tablet|pill/i, 'Would you like me to write down that you’ve taken one today?'], [/water|drink|drank/i, 'How much have you had to drink today?'], [/mood|stress|anxi/i, 'And how is your mood right now?'], [/result|report|lab|thyroid/i, 'Is there another result you’d like to hear?']];
const next = (question, n) => (n % 2 === 0 && ASK.find(([re]) => re.test(question))?.[1]) || pick(NEXT, n);
const EXPLAIN = /^(what (is|are|does)|whats|how (can|do|to|should)|why|explain|tell me about (?!my))/;
const stop = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
/** One spoken line for each thing her records say, at most two; the same thing on several days is said once. */
export function recordLines(answer, question, today) {
  const all = answer.groups.flatMap((g) => g.lines), habits = /habit|lifestyle|routine/i.test(question), by = new Map();
  for (const l of all) { if (l.rank > 1 || (/^Your usual habits$/.test(l.title) && !habits)) continue; const had = by.get(l.title); if (had) { had.days.push(...l.days); had.more = ''; } else by.set(l.title, { title: l.title, more: l.more, days: [...l.days] }); }
  return [...by.values()].slice(0, 2).map((l) => (l.days.length > 1 ? `${stop(l.title)} You wrote it down on ${daysSaid(l.days, today)}.` : `${l.more ? (/^(In|Since|At|For) /.test(l.more) ? `${l.title}, ${stop(low(l.more))}` : `${stop(l.title)} ${stop(l.more)}`) : stop(l.title)}${l.days.length && !l.more ? ` That was ${daysSaid(l.days, today)}.` : ''}`));
}
const HEARD = ['Thank you for sharing that with me. Tell me a little more.', 'I hear you. How has that been for you today?', 'I’m glad you told me. How are you feeling about it?', 'Thank you for trusting me with that. What else has been going on?'];
/** She wants to know or see something, rather than telling. */
export const ASKING = /\?\s*$|^(?:(?:ok|okay|so|and|please|hey|femme|well)[\s,]+)*(?:what|whats|when|how|why|where|who|which|did|do|does|is|are|was|were|can|could|should|will|would|show|tell|read|list|find|explain|summari[sz]e|give|look|compare|any)\b/i;
/** What FEMME says back to one thing she said. `ask` is the draft it is waiting for a yes on, if there is one. */
export function spokenReply({ reply, question, today, n = 0, period = '', language = 'en', answered = false }) {
  const a = readAnswer(reply.answer, today, reply.screen?.guidanceShown), drafts = (reply.drafts ?? []).filter((d) => d.status === 'PENDING');
  if (a.urgent.length) return { text: a.urgent.join(' '), ask: null, urgent: true };
  if (language !== 'en') return { text: [...a.text.map((t) => t.text), ...recordLines(a, question, today)].join(' ') || reply.answer, ask: drafts.find(byVoice) ?? null };
  if (drafts.length) {
    const asking = drafts.find((d) => d.question), ready = drafts.find(byVoice), d = asking ?? ready ?? drafts[0], name = String(d.fields.find((f) => /^(name|note|label)$/.test(f.name))?.value ?? '').toLowerCase(), kind = answered ? 'Thank you.' : soft(d.label, name);
    if (asking) return { asked: true, text: `${kind} ${asking.question.replace(/\s*Or say skip\.?/i, ' If you’re not sure, just say skip.')}`, ask: null };
    if (ready && wantsRating(ready)) return { text: `${kind} ${askRating(ready)}`, ask: ready, rate: true };
    if (ready) return { text: `${kind} I’ve got ${stop(readBack(ready, today))} Shall I save it?`, ask: ready };
    return { text: `${kind} I’ve prepared it for you. This one is important, so please read it in our chat and save it there yourself. ${pick(NEXT, n)}`, ask: null };
  }
  // she is sharing, not asking: FEMME listens, and does not answer with a list of records
  if (!ASKING.test(question.trim())) { const yn = yesNo(question); return { text: yn === 'no' ? 'That’s alright. I’m here if anything comes to mind, or say goodbye when you’re done.' : yn ? 'Lovely. Go on, I’m listening.' : pick(HEARD, n), ask: null }; }
  if (/\b(next|when|due|late)\b.*\bperiods?\b|\bperiods?\b.*\b(next|due|come|start|late)\b/i.test(question) && period) return { text: `${period} ${pick(NEXT, n)}`, ask: null };
  const about = a.text.map((t) => t.text.replace(/\n+/g, '. ')).join(' '), lines = recordLines(a, question, today), gap = nothingOf(question, a.groups.flatMap((g) => g.lines));
  if (gap) return { text: `I looked for you. ${gap} ${pick(NEXT, n)}`, ask: null };
  if (EXPLAIN.test(plain(question)) && !/\bmy\b/i.test(question)) {
    const short = about.match(/[^.?!]+[.?!]+/g)?.slice(0, 4).join('').trim();
    if (short) return { text: `That’s a good question. ${short} You can read all of it in our chat. ${next(question, n)}`, ask: null };
    return { text: `That’s a good question. I don’t have a checked explanation of that to read to you yet, and I don’t want to guess.${lines.length ? ` What I can tell you is what’s in your own records. ${lines[0]}` : ''} ${next(question, n)}`, ask: null };
  }
  if (lines.length) return { text: `${pick(['Let me look. Here’s what you’ve told me.', 'Of course. This is what I have for you.', 'I’ve got it here.'], n)} ${lines.join(' ')} ${next(question, n)}`, ask: null };
  return { text: `Thank you for telling me. I looked, and there’s nothing about that in your records yet. ${next(question, n)}`, ask: null };
}
