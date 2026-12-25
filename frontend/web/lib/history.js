// Her health history: what doctors ask about, only as she tells it. Every part can be left out, answered "none" or "rather not say".
const ME = '/health/profile/me';
export const PARTS = { al: `${ME}/allergies`, op: '/health/events', fa: `${ME}/family-history`, pr: `${ME}/pregnancies`, bc: `${ME}/contraception`, fp: `${ME}/reproductive-history` };
export const ANSWERS = { al: 'allergies', op: 'medical-history', fa: 'family-history', pr: 'pregnancies', bc: 'contraception', fp: 'reproductive-history' };
export const answerPath = (k) => `${ME}/sections/${ANSWERS[k]}/assertion`;

export const TREE = { MATERNAL_GRANDMOTHER: [12.5, 0], MATERNAL_GRANDFATHER: [37.5, 0], PATERNAL_GRANDMOTHER: [62.5, 0], PATERNAL_GRANDFATHER: [87.5, 0], MOTHER: [25, 120], FATHER: [75, 120], SISTER: [17, 262], BROTHER: [83, 262], DAUGHTER: [33, 380], SON: [67, 380] };
export const OTHERS = ['AUNT', 'UNCLE', 'COUSIN', 'OTHER'];
export const WHO = [['MOTHER', 'Mother'], ['FATHER', 'Father'], ['SISTER', 'Sister'], ['BROTHER', 'Brother'], ['MATERNAL_GRANDMOTHER', 'Mother’s mother'], ['MATERNAL_GRANDFATHER', 'Mother’s father'], ['PATERNAL_GRANDMOTHER', 'Father’s mother'], ['PATERNAL_GRANDFATHER', 'Father’s father'], ['DAUGHTER', 'Daughter'], ['SON', 'Son'], ['AUNT', 'Aunt'], ['UNCLE', 'Uncle'], ['COUSIN', 'Cousin'], ['OTHER', 'Someone else']];
export const KIND = [['DRUG', 'Medicine'], ['FOOD', 'Food'], ['ENVIRONMENTAL', 'Dust, pollen or animals'], ['INSECT', 'Insect sting'], ['LATEX', 'Latex'], ['OTHER', 'Something else']];
export const BAD = [['LIFE_THREATENING', 'Could be life-threatening'], ['SEVERE', 'Severe'], ['MODERATE', 'Moderate'], ['MILD', 'Mild'], ['', 'Not sure']];
export const STAY = [['PROCEDURE', 'Operation'], ['HOSPITAL_ADMISSION', 'Hospital stay'], ['TREATMENT', 'Treatment']];
export const ENDED = [['LIVE_BIRTH', 'A baby was born'], ['MISCARRIAGE', 'Miscarriage'], ['STILLBIRTH', 'Stillbirth'], ['TERMINATION', 'Abortion'], ['ECTOPIC', 'Ectopic pregnancy'], ['MOLAR', 'Molar pregnancy'], ['OTHER', 'Something else'], ['UNDISCLOSED', 'I’d rather not say']];
export const BIRTH = [['VAGINAL', 'Vaginal birth'], ['ASSISTED_VAGINAL', 'Vaginal, with help'], ['CAESAREAN', 'Caesarean']];
export const WAYS = [['COMBINED_PILL', 'Combined pill'], ['PROGESTOGEN_ONLY_PILL', 'Mini pill'], ['HORMONAL_IUD', 'Hormonal coil'], ['COPPER_IUD', 'Copper coil'], ['IMPLANT', 'Implant'], ['INJECTION', 'Injection'], ['PATCH', 'Patch'], ['VAGINAL_RING', 'Vaginal ring'], ['CONDOM', 'Condoms'], ['DIAPHRAGM', 'Diaphragm'], ['FERTILITY_AWARENESS', 'Fertility awareness'], ['STERILISATION', 'Sterilisation'], ['EMERGENCY', 'Emergency pill'], ['OTHER', 'Something else']];
export const OFTEN = ['Diabetes', 'High blood pressure', 'Heart disease', 'Thyroid condition', 'Breast cancer', 'Ovarian cancer', 'PCOS', 'Endometriosis'];
export const SAID = { al: 'None that you know of.', op: 'None, and no conditions.', fa: 'Nothing that you know of.', pr: 'Never pregnant.', bc: 'Never used any.' };

export const label = (list, key) => list.find(([k]) => k === key)?.[1] ?? '';
const KNOWN = new Set([...OFTEN, ...WAYS, ...ENDED].map((x) => (Array.isArray(x) ? x[1] : x)));
/** Inside a sentence: only names FEMME wrote are made small, never her own words. */
export const low = (name) => (KNOWN.has(name) && !/^([A-Z]{2}|I’)/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
export const yearOf = (on) => /^(\d{4})/.exec(on?.value ?? '')?.[1] ?? '';
const dots = (list) => list.filter(Boolean).join('. ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function whenOf(on) { const y = yearOf(on), m = on?.precision === 'YEAR' ? '' : (on?.value ?? '').slice(5, 7); return y ? (m ? `${MONTHS[+m - 1]} ${y}` : y) : ''; }

// ---- in words
export const over = (x) => ['RESOLVED', 'INACTIVE'].includes(x.clinicalStatus);
export const grave = (x) => x.severity === 'LIFE_THREATENING' && !over(x);
const RANK = ['LIFE_THREATENING', 'SEVERE', 'MODERATE', 'MILD'], rank = (x) => (over(x) ? 9 : RANK.includes(x.severity) ? RANK.indexOf(x.severity) : 4);
export const byGravity = (list) => [...list].sort((a, b) => rank(a) - rank(b));
export const allergyWords = (x) => (over(x) ? 'Not any more' : dots([x.reaction, grave(x) ? '' : x.severity ? label(BAD, x.severity) : '', x.assertion === 'SUSPECTED' ? 'You suspect it' : '']) || label(KIND, x.category));
const babies = (n) => (n === 2 ? 'Twins were born' : n === 3 ? 'Triplets were born' : n > 3 ? `${n} babies were born` : 'A baby was born');
export const pregnancyName = (x) => (x.status === 'ONGOING' ? 'Pregnant now' : x.outcome === 'LIVE_BIRTH' ? babies(x.plurality) : x.outcome === 'OTHER' ? x.outcomeDetail : x.outcome === 'MIXED' ? 'More than one baby' : !x.outcome || x.outcome === 'UNDISCLOSED' ? 'A pregnancy' : label(ENDED, x.outcome));
export const pregnancyWords = (x) => (x.status === 'ONGOING' ? 'It is on your Today page' : dots([x.gestationWeeksAtEnd ? `At ${x.gestationWeeksAtEnd} ${x.gestationWeeksAtEnd === 1 ? 'week' : 'weeks'}` : '', label(BIRTH, x.deliveryMode)]));
export const methodName = (x) => (x.method === 'OTHER' && x.methodDetail) || label(WAYS, x.method);
export const methodWords = (x) => (x.isCurrent ? 'You use this now' : yearOf(x.endedOn) ? `Until ${yearOf(x.endedOn)}` : 'Not any more');
export const nameOf = (k, x) => ({ al: x.substance, op: x.title, fa: x.conditionText, pr: pregnancyName(x), bc: methodName(x) })[k];
export const whoIs = (x) => (x.relative === 'OTHER' ? x.relativeDetail ?? 'Someone else' : label(WHO, x.relative));
export const small = (who) => (WHO.some(([, n]) => n === who) ? who[0].toLowerCase() + who.slice(1) : who);
const YEAR = { op: 'occurredOn', pr: 'endedOn', bc: 'startedOn' };
export const newest = (k, list) => [...list].sort((a, b) => Number(b.status === 'ONGOING' || !!b.isCurrent) - Number(a.status === 'ONGOING' || !!a.isCurrent) || yearOf(b[YEAR[k]]).localeCompare(yearOf(a[YEAR[k]])));
/** What opens when one is tapped: one or two short lines. */
export function tellOf(k, x) {
  const end = (s) => (s ? `${s}.` : '');
  if (k === 'al') return [end(dots([label(KIND, x.category), x.severity ? label(BAD, x.severity) : 'You did not say how bad'])), [x.reaction ? end(x.reaction.replace(/\.$/, '')) : '', over(x) ? 'You no longer react to it.' : x.assertion === 'SUSPECTED' ? 'You suspect it.' : `It has happened${yearOf(x.onsetOn) ? `, since ${yearOf(x.onsetOn)}` : ''}.`].filter(Boolean).join(' ')];
  if (k === 'op') return [end(dots([label(STAY, x.type), whenOf(x.occurredOn) || 'No date added'])), x.facilityName ? `At ${x.facilityName}.` : '', x.description ?? ''].filter(Boolean);
  if (k === 'fa') return [`Your ${small(whoIs(x))}${x.relative !== 'OTHER' && x.relativeDetail ? ` (${x.relativeDetail})` : ''}${x.onsetAgeYears != null ? `, from the age of ${x.onsetAgeYears}` : ''}.`, x.notes ?? ''].filter(Boolean);
  if (k === 'pr') return x.status === 'ONGOING' ? ['Your weeks, your baby and your care are on your Today page.'] : [end(dots([whenOf(x.endedOn) || 'No date added', pregnancyWords(x)]))];
  return [end(dots([yearOf(x.startedOn) ? `From ${yearOf(x.startedOn)}` : 'No start date', methodWords(x)]))];
}

// ---- her family
const key = (x) => x.conditionText.trim().toLowerCase();
/** The same illness in more than one relative, together: most shared first. */
export const shared = (list) => [...new Set(list.map(key))].map((k) => { const who = list.filter((x) => key(x) === k); return { key: k, name: (who.find((x) => OFTEN.includes(x.conditionText)) ?? who[0]).conditionText.trim(), who, words: who.map((x) => whoIs(x) + (x.onsetAgeYears != null ? `, from ${x.onsetAgeYears}` : '')).join('. ') }; }).sort((a, b) => b.who.length - a.who.length);
export const has = (x, group) => key(x) === group;

// ---- adding and changing
export const FRESH = { al: { n: '', cat: '', re: '', sev: '', sus: '', y: '', st: 'ACTIVE' }, op: { t: 'PROCEDURE', n: '', y: '', w: '' }, fa: { r: '', d: '', n: '', own: '', age: '' }, pr: { out: '', own: '', y: '', wk: '', mode: '', many: '' }, bc: { n: '', own: '', now: 'Y', y: '', ey: '' }, fp: { age: '' } };
const text = (v) => (v == null ? '' : String(v));
export function formOf(k, x) {
  if (k === 'al') return { n: x.substance, cat: x.category, re: text(x.reaction), sev: text(x.severity), sus: x.assertion === 'SUSPECTED' ? 'Y' : '', y: yearOf(x.onsetOn), st: over(x) ? 'RESOLVED' : 'ACTIVE' };
  if (k === 'op') return { t: x.type, n: x.title, y: yearOf(x.occurredOn), w: text(x.facilityName) };
  if (k === 'fa') return { r: x.relative, d: text(x.relativeDetail), n: OFTEN.includes(x.conditionText) ? x.conditionText : '', own: OFTEN.includes(x.conditionText) ? '' : x.conditionText, age: text(x.onsetAgeYears) };
  if (k === 'pr') return { out: text(x.outcome), own: text(x.outcomeDetail), y: yearOf(x.endedOn), wk: text(x.gestationWeeksAtEnd), mode: text(x.deliveryMode), many: text(x.plurality) };
  if (k === 'bc') return { n: x.method, own: text(x.methodDetail), now: x.isCurrent ? 'Y' : 'N', y: yearOf(x.startedOn), ey: yearOf(x.endedOn) };
  return { age: text(x?.menarcheAgeYears) };
}
const born = (f) => ['LIVE_BIRTH', 'STILLBIRTH', 'MIXED'].includes(f.out);
const day = (y) => (y ? { value: y, precision: 'YEAR' } : null), unknown = { value: null, precision: 'UNKNOWN' }, num = (v) => (v === '' ? null : Number(v)), words = (v) => v.trim() || null;
/** Everything the form says, as the backend stores it. */
function whole(k, f) {
  if (k === 'al') return { substance: f.n.trim(), category: f.cat, reaction: words(f.re), severity: f.sev || null, assertion: f.sus ? 'SUSPECTED' : 'REACTION_REPORTED', clinicalStatus: f.st, onsetOn: day(f.y) };
  if (k === 'op') return { type: f.t, title: f.n.trim(), occurredOn: day(f.y) ?? unknown, facilityName: f.t === 'TREATMENT' ? null : words(f.w) };
  if (k === 'fa') return { relative: f.r, relativeDetail: words(f.d), conditionText: f.own.trim() || f.n, onsetAgeYears: num(f.age) };
  if (k === 'pr') return { status: 'ENDED', outcome: f.out, outcomeDetail: f.out === 'OTHER' ? words(f.own) : null, endedOn: day(f.y), gestationWeeksAtEnd: f.out === 'UNDISCLOSED' ? null : num(f.wk), plurality: born(f) ? num(f.many) : null, deliveryMode: ['LIVE_BIRTH', 'STILLBIRTH'].includes(f.out) ? f.mode || null : null };
  if (k === 'bc') return { method: f.n, methodDetail: f.n === 'OTHER' ? words(f.own) : null, startedOn: day(f.y) ?? unknown, isCurrent: f.now === 'Y', endedOn: f.now === 'Y' ? null : day(f.ey) ?? unknown };
  return { menarcheAgeYears: num(f.age) };
}
export const newBody = (k, f) => Object.fromEntries(Object.entries(whole(k, f)).filter(([, v]) => v !== null));
/** Only what she changed, so a date known more exactly elsewhere is never made vaguer. What cannot change is never sent. */
export function changeBody(k, x, f) {
  const now = whole(k, f), was = whole(k, formOf(k, x ?? {})), body = Object.fromEntries(Object.keys(now).filter((n) => !['assertion', 'method'].includes(n) && JSON.stringify(now[n]) !== JSON.stringify(was[n])).map((n) => [n, now[n]]));
  if (k === 'op' && body.type) { if (body.type === 'PROCEDURE' && x.endedOn) body.endedOn = null; if (body.type === 'TREATMENT' && x.clinicianName) body.clinicianName = null; }
  if (k === 'fp' && 'menarcheAgeYears' in body && x?.menarcheOn) body.menarcheOn = null;
  return body;
}
const NEEDED = ['occurredOn', 'startedOn'];
/** The same fields as they were, for Undo. */
export const backBody = (x, body) => Object.fromEntries(Object.keys(body).map((n) => { const v = x?.[n]; return [n, !/On$/.test(n) ? v ?? null : v ? { value: v.value, precision: v.precision, ...(v.timeZone ? { timeZone: v.timeZone } : {}) } : NEEDED.includes(n) ? unknown : null]; }));
/** Saying again how a pregnancy ended, or that a method is still used, is a correction, and is kept as one. */
export const withReason = (k, x, body) => ({ ...body, ...(x?.revision ? { expectedRevision: x.revision } : {}), ...((k === 'pr' && 'outcome' in body) || (k === 'bc' && 'isCurrent' in body) ? { revisionReason: 'USER_CORRECTION' } : {}) });

const badYear = (y, today) => (!y ? '' : !/^\d{4}$/.test(y) || +y < 1900 ? 'Write the year in four numbers.' : y > today.slice(0, 4) ? 'That is still to come. Choose an earlier year.' : '');
/** What still needs fixing, in words, or ''. `list` is what is already there; `x` the one being changed. */
export function wrong(k, f, list, x, today) {
  const twin = (test) => list.some((y) => y.id !== x?.id && test(y)), said = (f.own ?? '').trim();
  if (k === 'al') { const n = (f.n ?? '').trim(); return !n ? 'Write what you react to.' : !f.cat ? 'Choose what kind it is.' : twin((y) => y.substance.toLowerCase() === n.toLowerCase()) ? `${n} is already here.` : badYear(f.y, today); }
  if (k === 'op') return !f.n.trim() ? 'Write what it was for.' : badYear(f.y, today);
  if (k === 'fa') { const n = (said || f.n).toLowerCase(); return !f.r ? 'Choose who it is.' : f.r === 'OTHER' && !f.d.trim() ? 'Write who they are to you.' : !n ? 'Choose one, or write it.' : f.age !== '' && +f.age > 120 ? 'Check the age.' : twin((y) => y.relative === f.r && key(y) === n && (y.relativeDetail ?? '').toLowerCase() === f.d.trim().toLowerCase()) ? 'That is already here.' : ''; }
  if (k === 'pr') return !f.out ? 'Choose one. You can say you’d rather not.' : f.out === 'OTHER' && !said ? 'Write it in your own words, or choose “I’d rather not say”.' : f.out !== 'UNDISCLOSED' && f.wk !== '' && (+f.wk < 1 || +f.wk > 45) ? 'Check the number of weeks.' : badYear(f.y, today);
  if (k === 'bc') return !f.n ? 'Choose a method.' : f.n === 'OTHER' && !said ? 'Write what it is.' : badYear(f.y, today) || (f.now === 'N' ? badYear(f.ey, today) || (f.y && f.ey && f.ey < f.y ? 'It ends before it starts. Check the years.' : '') : '');
  return f.age === '' && x?.menarcheAgeYears ? '' : +f.age >= 8 && +f.age <= 25 ? '' : 'Write an age between 8 and 25.';
}
