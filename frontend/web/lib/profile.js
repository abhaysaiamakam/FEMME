// Her profile in words: who she is, where she is in life, and what FEMME knows. Everything is optional and hers to change.
import { gap } from './calendar.js';

const up = (s) => s[0].toUpperCase() + s.slice(1);
export function ageOn(birth, today) { if (!birth) return null; const n = +today.slice(0, 4) - +birth.slice(0, 4) - (today.slice(5) < birth.slice(5) ? 1 : 0); return n >= 0 && n < 130 ? n : null; }
const CODES = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
export const countryName = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code); } catch { return code; } };
export const countries = () => CODES.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));

export const STAGES = [['TRACKING', 'Tracking my cycle', 'Periods, symptoms and how I feel'], ['CONCEIVING', 'Planning a pregnancy', 'Now or some time soon'], ['PREGNANT', 'Pregnant', 'Weeks, baby and care'], ['POSTPARTUM', 'After a birth', 'Recovery and the first months'], ['MOTHERHOOD', 'Motherhood', 'Life with a child'], ['PERIMENOPAUSE', 'Perimenopause', 'Periods are changing'], ['MENOPAUSE', 'Menopause', 'Periods have stopped'], ['PREGNANCY_ENDED', 'A pregnancy ended', 'Without a baby at home']];
export const stageName = (k) => STAGES.find(([key]) => key === k)?.[1] ?? 'Not chosen yet';
/** How a pregnancy ends is told gently on its own page, so those two are asked there. */
export const viaWeeks = (from, to) => from === 'PREGNANT' && ['POSTPARTUM', 'PREGNANCY_ENDED'].includes(to);

export const GOALS = [['UNDERSTAND_MY_CYCLE', 'Understand my cycle'], ['TRACK_SYMPTOMS', 'Keep track of symptoms'], ['ORGANISE_RECORDS', 'Keep my records in one place'], ['PREPARE_FOR_APPOINTMENTS', 'Be ready for appointments'], ['MEDICATION_ROUTINE', 'Keep to my medicines'], ['PLAN_PREGNANCY', 'Plan a pregnancy'], ['NOTICE_SLEEP', 'Notice my sleep'], ['STAY_ACTIVE', 'Stay active']];
export const goalName = (g) => (g.goalKey === 'OTHER' ? g.customText : GOALS.find(([k]) => k === g.goalKey)?.[1] ?? g.label);
export const goalsLeft = (list) => GOALS.filter(([k]) => !list.some((g) => g.goalKey === k && g.status === 'ACTIVE'));

/** Everyday life: each line, its choices and the words for them. */
export const LIFE = [
  ['activityLevel', 'Moving', [['SEDENTARY', 'Mostly sitting'], ['LIGHT', 'A little'], ['MODERATE', 'Quite often'], ['ACTIVE', 'Most days'], ['VERY_ACTIVE', 'A lot, every day']]],
  ['dietPattern', 'Food', [['OMNIVORE', 'Eats everything'], ['VEGETARIAN', 'Vegetarian'], ['VEGAN', 'Vegan'], ['PESCATARIAN', 'Fish, no meat'], ['OTHER', 'Something else']]],
  ['sleepQuality', 'Sleep', [['GOOD', 'Good'], ['FAIR', 'Fair'], ['POOR', 'Poor']]],
  ['occupationStress', 'Stress at work or home', [['LOW', 'Low'], ['MODERATE', 'Some'], ['HIGH', 'High']]],
  ['smokingStatus', 'Smoking', [['NEVER', 'Never'], ['FORMER', 'Used to'], ['CURRENT', 'Yes']]],
  ['alcoholUse', 'Alcohol', [['NONE', 'None'], ['OCCASIONAL', 'Now and then'], ['WEEKLY', 'Every week'], ['DAILY', 'Every day']]],
];
export const lifeWords = (item) => LIFE.flatMap(([k, name, list]) => { const got = list.find(([v]) => v === item?.[k]); return got ? [[name, got[1]]] : []; });
export const lifeForm = (item) => Object.fromEntries(LIFE.map(([k]) => [k, item?.[k] ?? '']));
export const lifeDiff = (form, item) => Object.fromEntries(LIFE.filter(([k]) => form[k] !== (item?.[k] ?? '')).map(([k]) => [k, form[k] || null]));

/** What doctors ask about, and whether she has said. None of it is a score. */
const KNOWS = { ALLERGIES: ['Allergies', 'history'], MEDICAL_HISTORY: ['Conditions and operations', 'conditions'], REPRODUCTIVE_HISTORY: ['First period', 'history'], PREGNANCIES: ['Pregnancies', 'history'], CONTRACEPTION: ['Birth control', 'history'], FAMILY_HISTORY: ['Your family', 'history'], LIFESTYLE: ['Everyday life', 'life'] };
export const known = (sections) => sections.filter((s) => KNOWS[s.section]).map((s) => ({ key: s.section, name: KNOWS[s.section][0], to: KNOWS[s.section][1], done: s.state !== 'NOT_PROVIDED', said: s.state === 'ENTRIES' ? 'Added' : s.assertionKind === 'NONE_KNOWN' ? 'None, you said' : s.assertionKind === 'PREFER_NOT_TO_SAY' ? 'You’d rather not say' : 'Not told yet' }));

export const formOf = (p) => ({ displayName: p?.displayName ?? '', dateOfBirth: p?.dateOfBirth ?? '', countryCode: p?.countryCode ?? '' });
export const wrongWith = (f, was, today) => (!f.displayName.trim() ? 'Write the name you want FEMME to use.' : f.dateOfBirth && gap(f.dateOfBirth, today) < 0 ? 'Your birthday can’t be in the future.' : f.dateOfBirth && ageOn(f.dateOfBirth, today) === null ? 'Please check the year.' : was?.dateOfBirth && !f.dateOfBirth ? 'Your birthday can be changed, but not taken out.' : was?.countryCode && !f.countryCode ? 'Your country can be changed, but not taken out.' : '');
export const changesOf = (f, was) => Object.fromEntries(Object.keys(f).filter((k) => f[k].trim() !== (was?.[k] ?? '')).map((k) => [k, f[k].trim()]));
export const initial = (name) => ([...(name ?? '').trim()][0] ? up([...name.trim()][0]) : '');
