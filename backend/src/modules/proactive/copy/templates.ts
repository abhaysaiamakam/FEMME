import type { KindKey } from '../proactive-kinds.js';

/**
 * What FEMME says when it raises something on its own (M14.4 D32, PRO-064): fixed wording in four languages, with a spoken variant, kept in
 * code so a copy gate can read every word. The wording is filled **only** from whole numbers, dates and a closed list of topic words
 * (never her own text), says what her records show and what they cannot show, and never advises, diagnoses, hurries or counts her use.
 * Hindi, Telugu and Kannada are drafts for the demonstration, not reviewed by a translator or a clinician; English is the fallback.
 */
export const LANGUAGES = ['en', 'hi', 'te', 'kn'] as const;
export type Language = (typeof LANGUAGES)[number];
export const isLanguage = (value: string): value is Language => (LANGUAGES as readonly string[]).includes(value);

export interface Wording {
  title: string;
  lines: readonly [string, string];
  /** "Why am I seeing this" (PRO-045). */
  why: string;
  /** Short, no symbols or abbreviations: read aloud by the voice companion. */
  spoken: string;
}

export const TEMPLATE_VERSION = 1;
export const PLACEHOLDERS = ['n', 'days', 'topic', 'date'] as const;

/** The topic words a template may name, by code. Her own words are never used. */
export const TOPIC_CODES = ['CYCLE', 'PERIOD', 'FERTILE_WINDOW', 'SYMPTOMS', 'MIGRAINE', 'PAIN', 'THYROID', 'SLEEP', 'MOOD', 'MEDICINES', 'LAB_REPORT', 'RECORDS', 'HEADACHE', 'WATER', 'ACTIVITY', 'SCREEN_TIME', 'NIGHT_USE', 'PICKUPS', 'STEPS'] as const;
export type TopicCode = (typeof TOPIC_CODES)[number];

export const TOPICS: Readonly<Record<Language, Readonly<Record<TopicCode, string>>>> = {
  en: { CYCLE: 'cycle', PERIOD: 'period', FERTILE_WINDOW: 'fertile window', SYMPTOMS: 'symptom', MIGRAINE: 'migraine', PAIN: 'pain', THYROID: 'thyroid', SLEEP: 'sleep', MOOD: 'mood', MEDICINES: 'medicine', LAB_REPORT: 'lab report', RECORDS: 'health', HEADACHE: 'headache', WATER: 'water', ACTIVITY: 'activity', SCREEN_TIME: 'screen time', NIGHT_USE: 'late-night phone use', PICKUPS: 'phone pickup', STEPS: 'step count' },
  hi: { CYCLE: 'चक्र', PERIOD: 'मासिक धर्म', FERTILE_WINDOW: 'उपजाऊ अवधि', SYMPTOMS: 'लक्षण', MIGRAINE: 'माइग्रेन', PAIN: 'दर्द', THYROID: 'थायरॉइड', SLEEP: 'नींद', MOOD: 'मनोदशा', MEDICINES: 'दवा', LAB_REPORT: 'लैब रिपोर्ट', RECORDS: 'स्वास्थ्य', HEADACHE: 'सिरदर्द', WATER: 'पानी', ACTIVITY: 'गतिविधि', SCREEN_TIME: 'स्क्रीन समय', NIGHT_USE: 'देर रात फ़ोन उपयोग', PICKUPS: 'फ़ोन उठाने', STEPS: 'कदम गिनती' },
  te: { CYCLE: 'చక్రం', PERIOD: 'రుతుస్రావం', FERTILE_WINDOW: 'సారవంతమైన కాలం', SYMPTOMS: 'లక్షణం', MIGRAINE: 'మైగ్రేన్', PAIN: 'నొప్పి', THYROID: 'థైరాయిడ్', SLEEP: 'నిద్ర', MOOD: 'మానసిక స్థితి', MEDICINES: 'మందులు', LAB_REPORT: 'ల్యాబ్ రిపోర్ట్', RECORDS: 'ఆరోగ్యం', HEADACHE: 'తలనొప్పి', WATER: 'నీరు', ACTIVITY: 'కదలిక', SCREEN_TIME: 'స్క్రీన్ సమయం', NIGHT_USE: 'రాత్రి ఫోన్ వాడకం', PICKUPS: 'ఫోన్ తీయడం', STEPS: 'అడుగుల సంఖ్య' },
  kn: { CYCLE: 'ಚಕ್ರ', PERIOD: 'ಮುಟ್ಟು', FERTILE_WINDOW: 'ಫಲವತ್ತಾದ ಅವಧಿ', SYMPTOMS: 'ಲಕ್ಷಣ', MIGRAINE: 'ಮೈಗ್ರೇನ್', PAIN: 'ನೋವು', THYROID: 'ಥೈರಾಯ್ಡ್', SLEEP: 'ನಿದ್ರೆ', MOOD: 'ಮನಸ್ಥಿತಿ', MEDICINES: 'ಔಷಧಿ', LAB_REPORT: 'ಲ್ಯಾಬ್ ವರದಿ', RECORDS: 'ಆರೋಗ್ಯ', HEADACHE: 'ತಲೆನೋವು', WATER: 'ನೀರು', ACTIVITY: 'ಚಟುವಟಿಕೆ', SCREEN_TIME: 'ಸ್ಕ್ರೀನ್ ಸಮಯ', NIGHT_USE: 'ತಡರಾತ್ರಿ ಫೋನ್ ಬಳಕೆ', PICKUPS: 'ಫೋನ್ ಎತ್ತುವಿಕೆ', STEPS: 'ಹೆಜ್ಜೆ ಎಣಿಕೆ' },
};

const t = (title: string, a: string, b: string, why: string, spoken: string): Wording => ({ title, lines: [a, b], why, spoken });

export const WORDING: Readonly<Record<KindKey, Readonly<Record<Language, Wording>>>> = {
  NOTICE_CHANGE: {
    en: t('Your {topic} records look different lately', 'Over the last {days} days, your {topic} entries differ from the period before.', 'This is what your own records show. It cannot say why.', 'Why you see this: a calculation on {n} of your own records found a change.', 'Your {topic} records look different over the last {days} days. Shall we look at them together?'),
    hi: t('आपके {topic} के रिकॉर्ड हाल में अलग दिख रहे हैं', 'पिछले {days} दिनों में आपके {topic} के रिकॉर्ड उससे पहले की अवधि से अलग हैं।', 'यह आपके अपने रिकॉर्ड दिखाते हैं। यह नहीं बता सकते कि ऐसा क्यों हुआ।', 'आप यह इसलिए देख रही हैं कि आपके {n} रिकॉर्ड पर की गई एक गणना में बदलाव मिला।', 'पिछले {days} दिनों में आपके {topic} के रिकॉर्ड अलग दिख रहे हैं। क्या हम साथ में देखें?'),
    te: t('మీ {topic} రికార్డులు ఇటీవల భిన్నంగా కనిపిస్తున్నాయి', 'గత {days} రోజులలో మీ {topic} నమోదులు అంతకు ముందు కాలంతో పోలిస్తే భిన్నంగా ఉన్నాయి.', 'ఇది మీ స్వంత రికార్డులు చూపించేది. ఎందుకు జరిగిందో ఇది చెప్పలేదు.', 'మీ {n} రికార్డులపై చేసిన ఒక లెక్కలో మార్పు కనిపించింది కాబట్టి మీకు ఇది కనిపిస్తోంది.', 'గత {days} రోజులలో మీ {topic} రికార్డులు భిన్నంగా కనిపిస్తున్నాయి. కలిసి చూద్దామా?'),
    kn: t('ನಿಮ್ಮ {topic} ದಾಖಲೆಗಳು ಇತ್ತೀಚೆಗೆ ಬೇರೆಯಾಗಿ ಕಾಣುತ್ತಿವೆ', 'ಕಳೆದ {days} ದಿನಗಳಲ್ಲಿ ನಿಮ್ಮ {topic} ನಮೂದುಗಳು ಅದಕ್ಕಿಂತ ಮೊದಲಿನ ಅವಧಿಗಿಂತ ಬೇರೆಯಾಗಿವೆ.', 'ಇದು ನಿಮ್ಮ ಸ್ವಂತ ದಾಖಲೆಗಳು ತೋರಿಸುವುದು. ಹೀಗೇಕೆ ಆಯಿತು ಎಂದು ಇದು ಹೇಳಲಾರದು.', 'ನಿಮ್ಮ {n} ದಾಖಲೆಗಳ ಮೇಲೆ ಮಾಡಿದ ಒಂದು ಲೆಕ್ಕದಲ್ಲಿ ಬದಲಾವಣೆ ಕಂಡುಬಂದಿದ್ದರಿಂದ ಇದು ನಿಮಗೆ ಕಾಣುತ್ತಿದೆ.', 'ಕಳೆದ {days} ದಿನಗಳಲ್ಲಿ ನಿಮ್ಮ {topic} ದಾಖಲೆಗಳು ಬೇರೆಯಾಗಿ ಕಾಣುತ್ತಿವೆ. ಒಟ್ಟಿಗೆ ನೋಡೋಣವೇ?'),
  },
  REVIEW_PATTERN: {
    en: t('A pattern in your {topic} records may be worth talking about', '{n} of your records show something that repeats.', 'You can look at it with FEMME, or keep a summary for a visit with a clinician.', 'Why you see this: a calculation on {n} of your own records found a repeating pattern. A pattern is not an explanation.', 'There is a repeating pattern in your {topic} records. Shall we look at it together?'),
    hi: t('आपके {topic} के रिकॉर्ड में एक दोहराव दिखता है, जिस पर बात करना उपयोगी हो सकता है', 'आपके {n} रिकॉर्ड में कुछ बार-बार दिखता है।', 'आप इसे FEMME के साथ देख सकती हैं या डॉक्टर से मिलने के लिए सारांश रख सकती हैं।', 'यह इसलिए दिख रहा है कि आपके {n} रिकॉर्ड में एक दोहराव मिला। दोहराव का मतलब कारण नहीं है।', 'आपके {topic} के रिकॉर्ड में एक दोहराव दिखता है। क्या हम साथ में देखें?'),
    te: t('మీ {topic} రికార్డులలో ఒక పునరావృతం కనిపిస్తోంది, దాని గురించి మాట్లాడటం ఉపయోగపడవచ్చు', 'మీ {n} రికార్డులలో ఏదో మళ్లీ మళ్లీ కనిపిస్తోంది.', 'మీరు దీన్ని FEMMEతో చూడవచ్చు లేదా వైద్యుడిని కలిసే ముందు సారాంశం భద్రపరచుకోవచ్చు.', 'మీ {n} రికార్డులలో ఒక పునరావృతం కనిపించింది కాబట్టి ఇది చూపిస్తున్నాం. పునరావృతం అంటే కారణం కాదు.', 'మీ {topic} రికార్డులలో ఒక పునరావృతం ఉంది. కలిసి చూద్దామా?'),
    kn: t('ನಿಮ್ಮ {topic} ದಾಖಲೆಗಳಲ್ಲಿ ಒಂದು ಪುನರಾವರ್ತನೆ ಕಾಣುತ್ತಿದೆ, ಅದರ ಬಗ್ಗೆ ಮಾತನಾಡುವುದು ಉಪಯುಕ್ತವಾಗಬಹುದು', 'ನಿಮ್ಮ {n} ದಾಖಲೆಗಳಲ್ಲಿ ಏನೋ ಮತ್ತೆ ಮತ್ತೆ ಕಾಣುತ್ತಿದೆ.', 'ಇದನ್ನು FEMME ಜೊತೆ ನೋಡಬಹುದು ಅಥವಾ ವೈದ್ಯರನ್ನು ಭೇಟಿಯಾಗುವ ಮೊದಲು ಸಾರಾಂಶ ಉಳಿಸಿಕೊಳ್ಳಬಹುದು.', 'ನಿಮ್ಮ {n} ದಾಖಲೆಗಳಲ್ಲಿ ಪುನರಾವರ್ತನೆ ಕಂಡುಬಂದಿದ್ದರಿಂದ ಇದನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ. ಪುನರಾವರ್ತನೆ ಎಂದರೆ ಕಾರಣವಲ್ಲ.', 'ನಿಮ್ಮ {topic} ದಾಖಲೆಗಳಲ್ಲಿ ಒಂದು ಪುನರಾವರ್ತನೆ ಇದೆ. ಒಟ್ಟಿಗೆ ನೋಡೋಣವೇ?'),
  },
  FOLLOW_UP_EPISODE: {
    en: t('Has your {topic} changed?', 'You noted a {topic} entry {days} days ago and it is still open.', 'You can update it, close it, or leave it as it is.', 'Why you see this: the entry still has no end after {days} days.', 'Your {topic} entry has been open for {days} days. Has anything changed?'),
    hi: t('क्या आपके {topic} में कोई बदलाव हुआ है?', 'आपने {days} दिन पहले {topic} की प्रविष्टि की थी और वह अभी खुली है।', 'आप उसे अपडेट कर सकती हैं, बंद कर सकती हैं या वैसे ही छोड़ सकती हैं।', 'यह इसलिए दिख रहा है कि {days} दिन बाद भी उस प्रविष्टि की कोई समाप्ति नहीं है।', 'आपकी {topic} की प्रविष्टि {days} दिन से खुली है। क्या कुछ बदला है?'),
    te: t('మీ {topic}లో మార్పు వచ్చిందా?', 'మీరు {days} రోజుల క్రితం {topic} నమోదు చేశారు, అది ఇంకా తెరిచి ఉంది.', 'మీరు దాన్ని నవీకరించవచ్చు, ముగించవచ్చు లేదా అలాగే వదిలేయవచ్చు.', '{days} రోజుల తర్వాత కూడా ఆ నమోదుకు ముగింపు లేదు కాబట్టి ఇది కనిపిస్తోంది.', 'మీ {topic} నమోదు {days} రోజులుగా తెరిచి ఉంది. ఏదైనా మారిందా?'),
    kn: t('ನಿಮ್ಮ {topic}ನಲ್ಲಿ ಬದಲಾವಣೆ ಆಗಿದೆಯೇ?', 'ನೀವು {days} ದಿನಗಳ ಹಿಂದೆ {topic} ನಮೂದಿಸಿದ್ದೀರಿ, ಅದು ಇನ್ನೂ ತೆರೆದಿದೆ.', 'ನೀವು ಅದನ್ನು ಹೊಸದಾಗಿಸಬಹುದು, ಮುಗಿಸಬಹುದು ಅಥವಾ ಹಾಗೆಯೇ ಬಿಡಬಹುದು.', '{days} ದಿನಗಳ ನಂತರವೂ ಆ ನಮೂದಿಗೆ ಅಂತ್ಯವಿಲ್ಲದ ಕಾರಣ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ {topic} ನಮೂದು {days} ದಿನಗಳಿಂದ ತೆರೆದಿದೆ. ಏನಾದರೂ ಬದಲಾಗಿದೆಯೇ?'),
  },
  INCOMPLETE_RECORD: {
    en: t('One of your records has no end date', 'Your {topic} record started on {date} and has no end.', 'A complete record makes the calculations you can see more reliable.', 'Why you see this: it affects a calculation you can see.', 'Your {topic} record has no end date. Would you like to add one?'),
    hi: t('आपके एक रिकॉर्ड में समाप्ति की तारीख नहीं है', 'आपका {topic} का रिकॉर्ड {date} को शुरू हुआ और उसकी कोई समाप्ति नहीं है।', 'पूरा रिकॉर्ड होने से आपकी गणनाएँ अधिक भरोसेमंद होती हैं।', 'यह इसलिए दिख रहा है कि यह एक ऐसी गणना को प्रभावित करता है जिसे आप देख सकती हैं।', 'आपके {topic} के रिकॉर्ड की समाप्ति की तारीख नहीं है। क्या आप उसे जोड़ना चाहेंगी?'),
    te: t('మీ ఒక రికార్డుకు ముగింపు తేదీ లేదు', 'మీ {topic} రికార్డు {date}న మొదలైంది, దానికి ముగింపు లేదు.', 'రికార్డు పూర్తిగా ఉంటే మీ లెక్కలు మరింత నమ్మదగినవిగా ఉంటాయి.', 'మీరు చూడగల ఒక లెక్కపై ఇది ప్రభావం చూపుతుంది కాబట్టి ఇది కనిపిస్తోంది.', 'మీ {topic} రికార్డుకు ముగింపు తేదీ లేదు. జోడిస్తారా?'),
    kn: t('ನಿಮ್ಮ ಒಂದು ದಾಖಲೆಗೆ ಅಂತ್ಯ ದಿನಾಂಕವಿಲ್ಲ', 'ನಿಮ್ಮ {topic} ದಾಖಲೆ {date}ರಂದು ಆರಂಭವಾಯಿತು, ಅದಕ್ಕೆ ಅಂತ್ಯವಿಲ್ಲ.', 'ದಾಖಲೆ ಪೂರ್ಣವಾಗಿದ್ದರೆ ನಿಮ್ಮ ಲೆಕ್ಕಗಳು ಹೆಚ್ಚು ನಂಬಲರ್ಹವಾಗಿರುತ್ತವೆ.', 'ನೀವು ನೋಡಬಹುದಾದ ಒಂದು ಲೆಕ್ಕದ ಮೇಲೆ ಇದು ಪರಿಣಾಮ ಬೀರುವುದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ {topic} ದಾಖಲೆಗೆ ಅಂತ್ಯ ದಿನಾಂಕವಿಲ್ಲ. ಸೇರಿಸುತ್ತೀರಾ?'),
  },
  MILESTONE_EDUCATION: {
    en: t('Reading for this stage of your journey', 'You marked a change in your journey on {date}.', 'FEMME has articles for this stage. They are general information.', 'Why you see this: you confirmed this stage yourself.', 'There are articles for the new stage of your journey. Would you like to see them?'),
    hi: t('आपकी यात्रा के इस चरण के लिए पढ़ने की सामग्री', 'आपने {date} को अपनी यात्रा में एक बदलाव दर्ज किया।', 'FEMME के पास इस चरण के लिए लेख हैं। ये सामान्य जानकारी हैं।', 'यह इसलिए दिख रहा है कि आपने यह चरण स्वयं पुष्ट किया।', 'आपकी यात्रा के नए चरण के लिए कुछ लेख हैं। क्या आप देखना चाहेंगी?'),
    te: t('మీ ప్రయాణంలోని ఈ దశకు చదవడానికి', 'మీరు {date}న మీ ప్రయాణంలో ఒక మార్పును నమోదు చేశారు.', 'ఈ దశకు FEMMEలో వ్యాసాలు ఉన్నాయి. ఇవి సాధారణ సమాచారం.', 'ఈ దశను మీరే నిర్ధారించారు కాబట్టి ఇది కనిపిస్తోంది.', 'మీ ప్రయాణంలోని కొత్త దశకు కొన్ని వ్యాసాలు ఉన్నాయి. చూస్తారా?'),
    kn: t('ನಿಮ್ಮ ಪ್ರಯಾಣದ ಈ ಹಂತಕ್ಕೆ ಓದಲು', 'ನೀವು {date}ರಂದು ನಿಮ್ಮ ಪ್ರಯಾಣದಲ್ಲಿ ಒಂದು ಬದಲಾವಣೆ ದಾಖಲಿಸಿದ್ದೀರಿ.', 'ಈ ಹಂತಕ್ಕೆ FEMMEನಲ್ಲಿ ಲೇಖನಗಳಿವೆ. ಇವು ಸಾಮಾನ್ಯ ಮಾಹಿತಿ.', 'ಈ ಹಂತವನ್ನು ನೀವೇ ದೃಢೀಕರಿಸಿದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ ಪ್ರಯಾಣದ ಹೊಸ ಹಂತಕ್ಕೆ ಕೆಲವು ಲೇಖನಗಳಿವೆ. ನೋಡುತ್ತೀರಾ?'),
  },
  PERIODIC_SUMMARY: {
    en: t('Your {days}-day summary is ready', 'It lists what you recorded and what changed.', 'You asked FEMME for this summary.', 'Why you see this: you chose a regular summary.', 'Your {days}-day summary is ready.'),
    hi: t('आपका {days} दिनों का सारांश तैयार है', 'इसमें बताया गया है कि आपने क्या दर्ज किया और क्या बदला।', 'यह सारांश आपने मांगा था।', 'यह इसलिए दिख रहा है कि आपने नियमित सारांश चुना है।', 'आपका {days} दिनों का सारांश तैयार है।'),
    te: t('మీ {days} రోజుల సారాంశం సిద్ధంగా ఉంది', 'మీరు ఏమి నమోదు చేశారో, ఏమి మారిందో అందులో ఉంది.', 'ఈ సారాంశాన్ని మీరే అడిగారు.', 'మీరు క్రమం తప్పకుండా సారాంశం ఎంచుకున్నారు కాబట్టి ఇది కనిపిస్తోంది.', 'మీ {days} రోజుల సారాంశం సిద్ధంగా ఉంది.'),
    kn: t('ನಿಮ್ಮ {days} ದಿನಗಳ ಸಾರಾಂಶ ಸಿದ್ಧವಾಗಿದೆ', 'ನೀವು ಏನು ದಾಖಲಿಸಿದ್ದೀರಿ ಮತ್ತು ಏನು ಬದಲಾಗಿದೆ ಎಂದು ಅದರಲ್ಲಿದೆ.', 'ಈ ಸಾರಾಂಶವನ್ನು ನೀವೇ ಕೇಳಿದ್ದಿರಿ.', 'ನೀವು ನಿಯಮಿತ ಸಾರಾಂಶವನ್ನು ಆರಿಸಿಕೊಂಡಿದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ {days} ದಿನಗಳ ಸಾರಾಂಶ ಸಿದ್ಧವಾಗಿದೆ.'),
  },
  UPCOMING_EXPECTED: {
    en: t('An estimate for your next {topic}', 'Based on your last {n} cycles, FEMME estimates around {date}.', 'It is an estimate, not a promise. Cycles vary.', 'Why you see this: you turned on estimates. It is based on the cycles you recorded.', 'Your next {topic} is estimated around {date}. It is only an estimate.'),
    hi: t('आपके अगले {topic} का एक अनुमान', 'पिछले {n} चक्रों के आधार पर FEMME का अनुमान {date} के आसपास है।', 'यह अनुमान है, वादा नहीं। चक्र बदलते रहते हैं।', 'यह इसलिए दिख रहा है कि आपने अनुमान चालू किए हैं। यह आपके दर्ज चक्रों पर आधारित है।', 'आपके अगले {topic} का अनुमान {date} के आसपास है। यह केवल अनुमान है।'),
    te: t('మీ తదుపరి {topic} గురించి ఒక అంచనా', 'గత {n} చక్రాల ఆధారంగా FEMME అంచనా {date} దగ్గర.', 'ఇది అంచనా మాత్రమే, హామీ కాదు. చక్రాలు మారుతూ ఉంటాయి.', 'మీరు అంచనాలను ఆన్ చేశారు కాబట్టి ఇది కనిపిస్తోంది. ఇది మీరు నమోదు చేసిన చక్రాల ఆధారంగా.', 'మీ తదుపరి {topic} అంచనా {date} దగ్గర. ఇది అంచనా మాత్రమే.'),
    kn: t('ನಿಮ್ಮ ಮುಂದಿನ {topic} ಬಗ್ಗೆ ಒಂದು ಅಂದಾಜು', 'ಕಳೆದ {n} ಚಕ್ರಗಳ ಆಧಾರದ ಮೇಲೆ FEMME ಅಂದಾಜು {date} ಸುಮಾರಿಗೆ.', 'ಇದು ಅಂದಾಜು ಮಾತ್ರ, ಭರವಸೆಯಲ್ಲ. ಚಕ್ರಗಳು ಬದಲಾಗುತ್ತಿರುತ್ತವೆ.', 'ನೀವು ಅಂದಾಜುಗಳನ್ನು ಆನ್ ಮಾಡಿದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ. ಇದು ನೀವು ದಾಖಲಿಸಿದ ಚಕ್ರಗಳ ಆಧಾರದ ಮೇಲೆ.', 'ನಿಮ್ಮ ಮುಂದಿನ {topic} ಅಂದಾಜು {date} ಸುಮಾರಿಗೆ. ಇದು ಅಂದಾಜು ಮಾತ್ರ.'),
  },
  DOCUMENT_REVIEW_PENDING: {
    en: t('A document is waiting for your review', 'You uploaded it {days} days ago.', 'Nothing from it is saved to your records until you confirm it.', 'Why you see this: the document has waited {days} days for review.', 'A document has been waiting {days} days for your review.'),
    hi: t('एक दस्तावेज़ आपकी समीक्षा का इंतज़ार कर रहा है', 'आपने उसे {days} दिन पहले अपलोड किया था।', 'आपके पुष्टि करने तक उसमें से कुछ भी आपके रिकॉर्ड में सहेजा नहीं जाता।', 'यह इसलिए दिख रहा है कि दस्तावेज़ {days} दिनों से समीक्षा के लिए रुका है।', 'आपका एक दस्तावेज़ {days} दिन से समीक्षा के लिए रुका है।'),
    te: t('ఒక పత్రం మీ సమీక్ష కోసం వేచి ఉంది', 'మీరు దాన్ని {days} రోజుల క్రితం అప్‌లోడ్ చేశారు.', 'మీరు నిర్ధారించే వరకు దానిలోని ఏదీ మీ రికార్డులలో భద్రపరచబడదు.', 'పత్రం {days} రోజులుగా సమీక్ష కోసం వేచి ఉంది కాబట్టి ఇది కనిపిస్తోంది.', 'మీ ఒక పత్రం {days} రోజులుగా సమీక్ష కోసం వేచి ఉంది.'),
    kn: t('ಒಂದು ದಾಖಲೆ ನಿಮ್ಮ ಪರಿಶೀಲನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'ನೀವು ಅದನ್ನು {days} ದಿನಗಳ ಹಿಂದೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ್ದೀರಿ.', 'ನೀವು ದೃಢೀಕರಿಸುವವರೆಗೆ ಅದರಲ್ಲಿರುವ ಯಾವುದೂ ನಿಮ್ಮ ದಾಖಲೆಗಳಲ್ಲಿ ಉಳಿಸಲಾಗುವುದಿಲ್ಲ.', 'ದಾಖಲೆ {days} ದಿನಗಳಿಂದ ಪರಿಶೀಲನೆಗಾಗಿ ಕಾಯುತ್ತಿರುವುದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ ಒಂದು ದಾಖಲೆ {days} ದಿನಗಳಿಂದ ಪರಿಶೀಲನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ.'),
  },
  MEDICATION_LIST_CHECK: {
    en: t('Is your medicine list up to date?', 'You last confirmed it {days} days ago.', 'You can confirm it, change it, or leave it as it is.', 'Why you see this: it has been {days} days since you confirmed the list.', 'Your medicine list has not been confirmed for {days} days. Would you like to look?'),
    hi: t('क्या आपकी दवाओं की सूची अद्यतन है?', 'आपने इसे आखिरी बार {days} दिन पहले पुष्ट किया था।', 'आप इसे पुष्ट कर सकती हैं, बदल सकती हैं या वैसे ही छोड़ सकती हैं।', 'यह इसलिए दिख रहा है कि सूची को पुष्ट किए {days} दिन हो गए हैं।', 'आपकी दवाओं की सूची {days} दिन से पुष्ट नहीं हुई। क्या देखना चाहेंगी?'),
    te: t('మీ మందుల జాబితా తాజాగా ఉందా?', 'మీరు దీన్ని చివరిగా {days} రోజుల క్రితం నిర్ధారించారు.', 'మీరు నిర్ధారించవచ్చు, మార్చవచ్చు లేదా అలాగే వదిలేయవచ్చు.', 'జాబితాను నిర్ధారించి {days} రోజులైంది కాబట్టి ఇది కనిపిస్తోంది.', 'మీ మందుల జాబితా {days} రోజులుగా నిర్ధారించబడలేదు. చూస్తారా?'),
    kn: t('ನಿಮ್ಮ ಔಷಧಿಗಳ ಪಟ್ಟಿ ನವೀಕೃತವಾಗಿದೆಯೇ?', 'ನೀವು ಇದನ್ನು ಕೊನೆಯದಾಗಿ {days} ದಿನಗಳ ಹಿಂದೆ ದೃಢೀಕರಿಸಿದ್ದೀರಿ.', 'ನೀವು ದೃಢೀಕರಿಸಬಹುದು, ಬದಲಾಯಿಸಬಹುದು ಅಥವಾ ಹಾಗೆಯೇ ಬಿಡಬಹುದು.', 'ಪಟ್ಟಿಯನ್ನು ದೃಢೀಕರಿಸಿ {days} ದಿನಗಳಾದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ ಔಷಧಿಗಳ ಪಟ್ಟಿ {days} ದಿನಗಳಿಂದ ದೃಢೀಕರಿಸಲ್ಪಟ್ಟಿಲ್ಲ. ನೋಡುತ್ತೀರಾ?'),
  },
  GOAL_PROGRESS: {
    en: t('An update on a goal you set', 'You set this goal on {date}.', '{n} records relate to it. Look at them together if you like.', 'Why you see this: you set this goal yourself.', '{n} records relate to one of your goals. Shall we look at them together?'),
    hi: t('आपके तय किए एक लक्ष्य की जानकारी', 'आपने यह लक्ष्य {date} को तय किया था।', '{n} रिकॉर्ड इससे जुड़े हैं। चाहें तो उन्हें साथ में देखें।', 'यह इसलिए दिख रहा है कि यह लक्ष्य आपने खुद तय किया है।', 'आपके एक लक्ष्य से जुड़े {n} रिकॉर्ड हैं। क्या साथ में देखें?'),
    te: t('మీరు పెట్టుకున్న ఒక లక్ష్యం గురించి', 'మీరు ఈ లక్ష్యాన్ని {date}న పెట్టుకున్నారు.', 'దీనికి సంబంధించిన {n} రికార్డులు ఉన్నాయి. కావాలంటే కలిసి చూడండి.', 'ఈ లక్ష్యాన్ని మీరే పెట్టుకున్నారు కాబట్టి ఇది కనిపిస్తోంది.', 'మీ ఒక లక్ష్యానికి సంబంధించిన {n} రికార్డులు ఉన్నాయి. కలిసి చూద్దామా?'),
    kn: t('ನೀವು ಇಟ್ಟುಕೊಂಡ ಒಂದು ಗುರಿಯ ಬಗ್ಗೆ', 'ನೀವು ಈ ಗುರಿಯನ್ನು {date}ರಂದು ಇಟ್ಟುಕೊಂಡಿರಿ.', 'ಇದಕ್ಕೆ ಸಂಬಂಧಿಸಿದ {n} ದಾಖಲೆಗಳಿವೆ. ಬೇಕಾದರೆ ಒಟ್ಟಿಗೆ ನೋಡಿ.', 'ಈ ಗುರಿಯನ್ನು ನೀವೇ ಇಟ್ಟುಕೊಂಡಿದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ ಒಂದು ಗುರಿಗೆ ಸಂಬಂಧಿಸಿದ {n} ದಾಖಲೆಗಳಿವೆ. ಒಟ್ಟಿಗೆ ನೋಡೋಣವೇ?'),
  },
  APPOINTMENT_PREP: {
    en: t('An appointment is coming up', 'Your appointment is on {date}.', 'FEMME can help prepare a summary and your questions.', 'Why you see this: you added this appointment.', 'Your appointment is on {date}. Would you like help preparing?'),
    hi: t('एक अपॉइंटमेंट आने वाला है', 'आपका अपॉइंटमेंट {date} को है।', 'FEMME सारांश और आपके सवाल तैयार करने में मदद कर सकता है।', 'यह इसलिए दिख रहा है कि आपने यह अपॉइंटमेंट जोड़ा है।', 'आपका अपॉइंटमेंट {date} को है। क्या तैयारी में मदद चाहिए?'),
    te: t('ఒక అపాయింట్‌మెంట్ దగ్గరలో ఉంది', 'మీ అపాయింట్‌మెంట్ {date}న ఉంది.', 'సారాంశం మరియు మీ ప్రశ్నలను సిద్ధం చేయడానికి FEMME సహాయం చేయగలదు.', 'ఈ అపాయింట్‌మెంట్‌ను మీరే జోడించారు కాబట్టి ఇది కనిపిస్తోంది.', 'మీ అపాయింట్‌మెంట్ {date}న ఉంది. సిద్ధం కావడానికి సహాయం కావాలా?'),
    kn: t('ಒಂದು ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಹತ್ತಿರದಲ್ಲಿದೆ', 'ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ {date}ರಂದು ಇದೆ.', 'ಸಾರಾಂಶ ಮತ್ತು ನಿಮ್ಮ ಪ್ರಶ್ನೆಗಳನ್ನು ಸಿದ್ಧಪಡಿಸಲು FEMME ಸಹಾಯ ಮಾಡಬಹುದು.', 'ಈ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಅನ್ನು ನೀವೇ ಸೇರಿಸಿದ್ದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', 'ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ {date}ರಂದು ಇದೆ. ಸಿದ್ಧತೆಗೆ ಸಹಾಯ ಬೇಕೇ?'),
  },
  ANALYSIS_READY: {
    en: t('There is enough to look at {topic} together', 'You have recorded enough for FEMME to compare these.', 'This looks only at your own records. It cannot say why something happens.', 'Why you see this: your records are now enough for an approved comparison.', 'Your records are now enough to compare {topic}. Shall we look?'),
    hi: t('{topic} को साथ में देखने के लिए अब पर्याप्त रिकॉर्ड हैं', 'आपने इतना दर्ज किया है कि FEMME इनकी तुलना कर सकता है।', 'यह केवल आपके अपने रिकॉर्ड देखता है। यह नहीं बता सकता कि कुछ क्यों होता है।', 'यह इसलिए दिख रहा है कि अब एक स्वीकृत तुलना के लिए आपके रिकॉर्ड पर्याप्त हैं।', '{topic} की तुलना के लिए आपके रिकॉर्ड अब पर्याप्त हैं। क्या देखें?'),
    te: t('{topic}ని కలిసి చూడటానికి ఇప్పుడు తగినన్ని రికార్డులు ఉన్నాయి', 'వీటిని పోల్చడానికి FEMMEకి సరిపడా మీరు నమోదు చేశారు.', 'ఇది మీ స్వంత రికార్డులను మాత్రమే చూస్తుంది. ఏదైనా ఎందుకు జరుగుతుందో ఇది చెప్పలేదు.', 'ఆమోదించిన ఒక పోలికకు మీ రికార్డులు ఇప్పుడు సరిపోతాయి కాబట్టి ఇది కనిపిస్తోంది.', '{topic} పోలికకు మీ రికార్డులు ఇప్పుడు సరిపోతాయి. చూద్దామా?'),
    kn: t('{topic} ಅನ್ನು ಒಟ್ಟಿಗೆ ನೋಡಲು ಈಗ ಸಾಕಷ್ಟು ದಾಖಲೆಗಳಿವೆ', 'ಇವುಗಳನ್ನು ಹೋಲಿಸಲು FEMMEಗೆ ಸಾಕಾಗುವಷ್ಟು ನೀವು ದಾಖಲಿಸಿದ್ದೀರಿ.', 'ಇದು ನಿಮ್ಮ ಸ್ವಂತ ದಾಖಲೆಗಳನ್ನು ಮಾತ್ರ ನೋಡುತ್ತದೆ. ಏನಾದರೂ ಏಕೆ ಆಗುತ್ತದೆ ಎಂದು ಇದು ಹೇಳಲಾರದು.', 'ಅನುಮೋದಿತ ಹೋಲಿಕೆಗೆ ನಿಮ್ಮ ದಾಖಲೆಗಳು ಈಗ ಸಾಕಾಗುವುದರಿಂದ ಇದು ಕಾಣುತ್ತಿದೆ.', '{topic} ಹೋಲಿಕೆಗೆ ನಿಮ್ಮ ದಾಖಲೆಗಳು ಈಗ ಸಾಕು. ನೋಡೋಣವೇ?'),
  },
  MORE_NEEDED: {
    en: t('A little more and FEMME can check a pattern', 'Some {topic} records would let FEMME compare these.', 'Only if you like. Record just what happened.', 'Why you see this: a comparison is waiting for records you can add.', 'Some {topic} records would let FEMME check a pattern.'),
    hi: t('थोड़ी और जानकारी से FEMME एक पैटर्न देख सकता है', '{topic} के कुछ रिकॉर्ड से FEMME इनकी तुलना कर पाएगा।', 'केवल यदि आप चाहें। जो हुआ वही दर्ज करें।', 'यह क्यों दिख रहा है: एक तुलना आपके जोड़े जा सकने वाले रिकॉर्ड का इंतज़ार कर रही है।', '{topic} के कुछ रिकॉर्ड से FEMME एक पैटर्न देख सकता है।'),
    te: t('కొంచెం ఎక్కువ సమాచారం ఉంటే FEMME ఒక నమూనాను చూడగలదు', 'కొన్ని {topic} రికార్డులు ఉంటే FEMME వీటిని పోల్చగలదు.', 'మీకు ఇష్టమైతేనే. జరిగినది మాత్రమే నమోదు చేయండి.', 'ఇది ఎందుకు కనిపిస్తోంది: మీరు చేర్చగల రికార్డుల కోసం ఒక పోలిక వేచి ఉంది.', 'కొన్ని {topic} రికార్డులు ఉంటే FEMME ఒక నమూనాను చూడగలదు.'),
    kn: t('ಇನ್ನು ಸ್ವಲ್ಪ ಮಾಹಿತಿ ಇದ್ದರೆ FEMME ಒಂದು ಮಾದರಿಯನ್ನು ನೋಡಬಹುದು', 'ಕೆಲವು {topic} ದಾಖಲೆಗಳಿದ್ದರೆ FEMME ಇವುಗಳನ್ನು ಹೋಲಿಸಬಹುದು.', 'ನಿಮಗೆ ಇಷ್ಟವಿದ್ದರೆ ಮಾತ್ರ. ನಡೆದದ್ದನ್ನು ಮಾತ್ರ ನಮೂದಿಸಿ.', 'ಇದು ಏಕೆ ಕಾಣುತ್ತಿದೆ: ನೀವು ಸೇರಿಸಬಹುದಾದ ದಾಖಲೆಗಳಿಗಾಗಿ ಒಂದು ಹೋಲಿಕೆ ಕಾಯುತ್ತಿದೆ.', 'ಕೆಲವು {topic} ದಾಖಲೆಗಳಿದ್ದರೆ FEMME ಒಂದು ಮಾದರಿಯನ್ನು ನೋಡಬಹುದು.'),
  },
  PATTERN_HEADS_UP: {
    en: t('Your {topic} entries have often come before a period', 'Your next period is estimated around {date}.', 'It may not happen this time. It is not a cause.', 'Why you see this: your own records showed this in {n} of your cycles.', 'Your {topic} entries have often come before a period, which is estimated around {date}.'),
    hi: t('आपकी {topic} की प्रविष्टियाँ अक्सर मासिक धर्म से पहले आई हैं', 'आपका अगला मासिक धर्म {date} के आसपास अनुमानित है।', 'हो सकता है इस बार ऐसा न हो। यह कारण नहीं बताता।', 'यह क्यों दिख रहा है: आपके {n} चक्रों के रिकॉर्ड में ऐसा दिखा।', 'आपकी {topic} की प्रविष्टियाँ अक्सर मासिक धर्म से पहले आई हैं, जो {date} के आसपास अनुमानित है।'),
    te: t('మీ {topic} నమోదులు తరచుగా రుతుస్రావానికి ముందు వచ్చాయి', 'మీ తదుపరి రుతుస్రావం {date} దగ్గర అంచనా.', 'ఈసారి అలా జరగకపోవచ్చు. ఇది కారణాన్ని చెప్పదు.', 'ఇది ఎందుకు కనిపిస్తోంది: మీ {n} చక్రాల రికార్డులలో ఇది కనిపించింది.', 'మీ {topic} నమోదులు తరచుగా రుతుస్రావానికి ముందు వచ్చాయి, అది {date} దగ్గర అంచనా.'),
    kn: t('ನಿಮ್ಮ {topic} ನಮೂದುಗಳು ಹೆಚ್ಚಾಗಿ ಮುಟ್ಟಿನ ಮೊದಲು ಬಂದಿವೆ', 'ನಿಮ್ಮ ಮುಂದಿನ ಮುಟ್ಟು {date} ಸುಮಾರಿಗೆ ಅಂದಾಜು.', 'ಈ ಬಾರಿ ಹಾಗೆ ಆಗದಿರಬಹುದು. ಇದು ಕಾರಣವನ್ನು ಹೇಳುವುದಿಲ್ಲ.', 'ಇದು ಏಕೆ ಕಾಣುತ್ತಿದೆ: ನಿಮ್ಮ {n} ಚಕ್ರಗಳ ದಾಖಲೆಗಳಲ್ಲಿ ಇದು ಕಂಡಿದೆ.', 'ನಿಮ್ಮ {topic} ನಮೂದುಗಳು ಹೆಚ್ಚಾಗಿ ಮುಟ್ಟಿನ ಮೊದಲು ಬಂದಿವೆ, ಅದು {date} ಸುಮಾರಿಗೆ ಅಂದಾಜು.'),
  },
  ROUTINE_CHANGE: {
    en: t('Your {topic} has been different lately', 'Over the last week it differs from your own usual.', 'Has your routine or sleep changed? This is not a health measure.', 'Why you see this: you switched this signal on, and the last {days} days differ from your usual.', 'Your {topic} has been different lately. Has your routine changed?'),
    hi: t('आपका {topic} हाल में अलग रहा है', 'पिछले सप्ताह यह आपके सामान्य से अलग रहा।', 'क्या आपकी दिनचर्या या नींद बदली है? यह स्वास्थ्य का माप नहीं है।', 'यह क्यों दिख रहा है: आपने यह संकेत चालू किया है और पिछले {days} दिन आपके सामान्य से अलग हैं।', 'आपका {topic} हाल में अलग रहा है। क्या आपकी दिनचर्या बदली है?'),
    te: t('మీ {topic} ఇటీవల భిన్నంగా ఉంది', 'గత వారంలో ఇది మీ సాధారణం కంటే భిన్నంగా ఉంది.', 'మీ దినచర్య లేదా నిద్ర మారిందా? ఇది ఆరోగ్య కొలత కాదు.', 'ఇది ఎందుకు కనిపిస్తోంది: మీరు ఈ సంకేతాన్ని ఆన్ చేశారు, గత {days} రోజులు మీ సాధారణం కంటే భిన్నంగా ఉన్నాయి.', 'మీ {topic} ఇటీవల భిన్నంగా ఉంది. మీ దినచర్య మారిందా?'),
    kn: t('ನಿಮ್ಮ {topic} ಇತ್ತೀಚೆಗೆ ಬೇರೆಯಾಗಿದೆ', 'ಕಳೆದ ವಾರ ಇದು ನಿಮ್ಮ ಸಾಮಾನ್ಯಕ್ಕಿಂತ ಬೇರೆಯಾಗಿತ್ತು.', 'ನಿಮ್ಮ ದಿನಚರಿ ಅಥವಾ ನಿದ್ರೆ ಬದಲಾಗಿದೆಯೇ? ಇದು ಆರೋಗ್ಯದ ಅಳತೆಯಲ್ಲ.', 'ಇದು ಏಕೆ ಕಾಣುತ್ತಿದೆ: ನೀವು ಈ ಸಂಕೇತವನ್ನು ಆನ್ ಮಾಡಿದ್ದೀರಿ, ಕಳೆದ {days} ದಿನಗಳು ನಿಮ್ಮ ಸಾಮಾನ್ಯಕ್ಕಿಂತ ಬೇರೆಯಾಗಿವೆ.', 'ನಿಮ್ಮ {topic} ಇತ್ತೀಚೆಗೆ ಬೇರೆಯಾಗಿದೆ. ನಿಮ್ಮ ದಿನಚರಿ ಬದಲಾಗಿದೆಯೇ?'),
  },
};

/**
 * What the notification pointer says: the same generic words in every case, because the subject shows on a locked screen (D7, NOT-017).
 * Nothing in these names a condition, a symptom, a cycle or a value.
 */
export const POINTER: Readonly<Record<Language, { subject: string; digestSubject: string; body: string }>> = {
  en: { subject: 'You have a new observation in FEMME.', digestSubject: 'You have new observations in FEMME.', body: 'Open FEMME to see it.' },
  hi: { subject: 'FEMME में आपके लिए एक नया अवलोकन है।', digestSubject: 'FEMME में आपके लिए नए अवलोकन हैं।', body: 'देखने के लिए FEMME खोलें।' },
  te: { subject: 'FEMMEలో మీకు ఒక కొత్త పరిశీలన ఉంది.', digestSubject: 'FEMMEలో మీకు కొత్త పరిశీలనలు ఉన్నాయి.', body: 'చూడటానికి FEMME తెరవండి.' },
  kn: { subject: 'FEMMEನಲ್ಲಿ ನಿಮಗೆ ಹೊಸ ಅವಲೋಕನವಿದೆ.', digestSubject: 'FEMMEನಲ್ಲಿ ನಿಮಗೆ ಹೊಸ ಅವಲೋಕನಗಳಿವೆ.', body: 'ನೋಡಲು FEMME ತೆರೆಯಿರಿ.' },
};
