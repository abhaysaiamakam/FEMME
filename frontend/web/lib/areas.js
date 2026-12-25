// The body in areas. Places are measured on the model itself; [x, y, z, reach]. Her left is the side with x above 0.
export const at3 = (x, y, z) => [x / 9.4, ((y < 5 ? 1.06 * y - .3 : y) + .67) / 9.4, (z - .3) / 9.4];
const flip = (a) => a.map(([x, ...r]) => [-x, ...r]);
/** Two rows, one for each side, from one written for her left. */
const pair = (k, n, a) => [[k + 'L', n.replace('%', 'left').replace(/^l/, 'L'), a], [k + 'R', n.replace('%', 'right').replace(/^r/, 'R'), flip(a)]];
const one = (k, n, a) => [[k, n, a]];
export const PARTS = {
  head: { n: 'Head and neck', at: [0, 6.45, .5], zoom: 4.9, rot: .32, tilt: .06, z: [
    ...one('hTop', 'Top of the head', [[0, 7.55, .35, 1.05], [0, 7.45, .85, .8]]), ...one('hFore', 'Middle of the forehead', [[0, 7.0, 1.3, .8]]), ...pair('hFore', '% side of the forehead', [[.38, 6.98, 1.18, .8]]), ...pair('hTem', '% temple', [[.76, 6.78, .78, .85]]),
    ...pair('hEye', 'Around the % eye', [[.30, 6.52, 1.22, .72]]), ...one('hBrow', 'Between the eyes', [[0, 6.62, 1.36, .5]]), ...one('hNose', 'Nose', [[0, 6.32, 1.5, .62]]), ...pair('hCheek', '% cheek', [[.46, 6.14, 1.12, .85]]), ...one('hLip', 'Upper lip', [[0, 6.10, 1.46, .42], [.14, 6.08, 1.40, .36], [-.14, 6.08, 1.40, .36]]), ...one('hMouth', 'Mouth and teeth', [[0, 5.92, 1.42, .52], [.16, 5.94, 1.33, .42], [-.16, 5.94, 1.33, .42]]),
    ...one('hChin', 'Chin', [[0, 5.62, 1.28, .72]]), ...pair('hJaw', '% jaw', [[.62, 5.86, .62, .75], [.42, 5.68, .98, .62]]), ...pair('hEar', '% ear', [[.84, 6.42, .42, .62]]), ...pair('hSide', '% side of the head', [[.76, 7.08, .3, 1], [.8, 6.85, -.05, .85]]),
    ...one('hBack', 'Back of the head', [[0, 6.95, -.55, 1.05], [.42, 6.75, -.45, .9], [-.42, 6.75, -.45, .9]]), ...one('hBase', 'Base of the skull', [[0, 6.0, -.32, .75], [.42, 5.95, -.15, .7], [-.42, 5.95, -.15, .7]]),
    ...one('nFront', 'Front of the neck', [[0, 5.25, .72, .85], [.2, 5.35, .66, .6], [-.2, 5.35, .66, .6]]), ...pair('nSide', '% side of the neck', [[.52, 5.25, .22, .75]]), ...one('nBack', 'Back of the neck', [[0, 5.3, -.3, .85]]), ['', '', [[0, 4.35, .8, 1.15], [1.1, 4.75, .2, 1], [-1.1, 4.75, .2, 1], [0, 4.4, -.5, 1.1]]] ] },
  chest: { n: 'Chest and breasts', at: [0, 3.5, .6], zoom: 2.9, rot: 0, tilt: 0, z: [
    ...one('cMid', 'Middle of the chest', [[0, 4.1, .85, .85], [0, 3.7, .95, .74], [0, 3.3, 1.05, .74], [0, 2.9, 1.15, .72]]), ...pair('cCol', '% collarbone', [[.65, 4.6, .65, .8], [1.15, 4.6, .4, .7]]), ...pair('bCen', 'Centre of the % breast', [[1.0, 3.3, 1.38, .66]]), ...pair('bUO', '% breast, upper outside', [[1.28, 3.72, 1.05, .85]]), ...pair('bUI', '% breast, upper inside', [[.62, 3.72, 1.2, .85]]), ...pair('bLO', '% breast, lower outside', [[1.28, 2.94, 1.05, .8]]), ...pair('bLI', '% breast, lower inside', [[.62, 2.92, 1.25, .8]]), ...pair('cPit', '% armpit', [[1.42, 3.55, .15, .7]]), ...pair('cRib', '% ribs', [[.75, 2.3, 1.15, .85], [1.15, 2.4, .5, .85]]),
    ['', '', [[0, 1.6, 1.4, 1], [.7, 1.5, 1.2, .9], [-.7, 1.5, 1.2, .9], [0, 5.3, .6, .8], [1.95, 3.6, .25, .9], [-1.95, 3.6, .25, .9], [2.2, 2.4, .25, .9], [-2.2, 2.4, .25, .9], [0, 3.4, -.5, 1.2], [.9, 3.4, -.5, 1], [-.9, 3.4, -.5, 1]]] ] },
  tummy: { n: 'Tummy and pelvis', at: [0, .85, .5], zoom: 2.75, rot: 0, tilt: 0, z: [
    ...one('tUp', 'Upper tummy, middle', [[0, 2.35, 1.35, .75]]), ...pair('tUp', 'Upper tummy, % side', [[.72, 2.2, 1.15, .8]]), ...one('tNav', 'Around the belly button', [[0, 1.3, 1.42, .72]]), ...pair('tMid', '% of the belly button', [[.75, 1.25, 1.15, .72]]), ...pair('tFlank', '% side of the waist', [[1.2, 1.5, .35, .8], [1.2, 2.2, .35, .8]]), ...one('pLow', 'Lower tummy, middle', [[0, .35, 1.3, .75]]), ...pair('pLow', 'Lower tummy, % side', [[.75, .3, 1.1, .78]]), ...one('pPub', 'Just above the pubic bone', [[0, -.42, 1.12, .62]]), ...pair('pGro', '% groin', [[.72, -.72, .98, .72]]), ...pair('pHip', '% hip', [[1.5, -.1, .4, .85], [1.6, -.7, .3, .8]]),
    ['', '', [[.9, 3.3, 1.4, .95], [-.9, 3.3, 1.4, .95], [0, 3.4, 1, 1], [1, -1.75, .9, .95], [-1, -1.75, .9, .95], [2.45, 1.2, .9, .9], [-2.45, 1.2, .9, .9], [2.8, .2, 1.8, 1], [-2.8, .2, 1.8, 1], [0, 1.5, -.5, 1.2], [.9, 0, -.9, 1.2], [-.9, 0, -.9, 1.2]]] ] },
  back: { n: 'Back', at: [0, 2.0, 0], zoom: 1.95, rot: Math.PI, tilt: 0, z: [
    ...pair('kTop', 'Top of the % shoulder', [[.95, 4.78, -.05, .8]]), ...pair('kBla', '% shoulder blade', [[.92, 3.9, -.55, .95]]), ...one('kUp', 'Between the shoulder blades', [[0, 4.3, -.45, .6], [0, 3.6, -.45, .55]]), ...one('kMid', 'Middle of the back', [[0, 2.65, -.2, .7]]), ...pair('kMid', 'Middle back, % side', [[.8, 2.6, -.15, .85]]), ...one('kLow', 'Lower back, middle', [[0, 1.5, -.2, .62], [0, 1.0, -.35, .55]]), ...pair('kLow', 'Lower back, % side', [[.8, 1.3, -.25, .85]]), ...one('kTail', 'Tailbone', [[0, .25, -.65, .55]]), ...pair('kSeat', '% buttock', [[.85, .1, -.9, .9], [.95, -.8, -.7, .85]]),
    ['', '', [[0, 5.5, -.2, .8], [1.95, 3.6, .2, .95], [-1.95, 3.6, .2, .95], [2.25, 2.1, .2, .95], [-2.25, 2.1, .2, .95], [2.7, .7, 1.4, 1], [-2.7, .7, 1.4, 1], [1.05, -2.2, -.4, 1], [-1.05, -2.2, -.4, 1], [0, 3.4, 1, 1.4], [0, 1, 1.2, 1.4], [1.35, .8, .8, .9], [-1.35, .8, .8, .9]]] ] },
};
const ARM = [['aSho', '% shoulder', [[1.62, 4.35, .2, .85]]], ['aUp', '% upper arm', [[1.95, 3.1, .22, 1]]], ['aElb', '% elbow', [[2.24, 2.08, .2, .72]]], ['aFor', '% forearm', [[2.42, 1.5, .7, .75], [2.6, 1.05, 1.1, .7]]], ['aWri', '% wrist', [[2.74, .6, 1.5, .55]]], ['aPal', '% palm', [[2.62, .12, 1.85, .5]]], ['aHan', 'Back of the % hand', [[2.98, .25, 1.85, .55]]], ['aThu', '% thumb', [[2.38, .16, 2.12, .42], [2.3, .02, 2.35, .4]]], ['aFin', '% fingers', [[2.86, -.32, 2.3, .6], [2.86, -.62, 2.6, .6]]]];
const LEG = [['lThi', 'Front of the % thigh', [[1.05, -1.9, .95, .95], [1.15, -2.8, .95, .9]]], ['lInn', 'Inside of the % thigh', [[.42, -1.9, .3, .72], [.7, -2.8, .35, .68]]], ['lHam', 'Back of the % thigh', [[1.1, -1.9, -.55, .95], [1.2, -2.8, -.4, .9]]], ['lKne', '% knee', [[1.32, -3.78, .85, .75]]], ['lKnB', 'Back of the % knee', [[1.32, -3.78, -.1, .7]]], ['lShi', '% shin', [[1.42, -5.0, .65, .85], [1.5, -6.1, .55, .8]]], ['lCal', '% calf', [[1.42, -5.0, -.4, .9], [1.52, -6.2, -.25, .75]]], ['lAnk', '% ankle', [[1.62, -7.25, .2, .72]]], ['lHee', '% heel', [[1.5, -7.95, -.05, .62]]], ['lFoo', 'Top of the % foot', [[1.68, -7.65, 1.05, .62]]], ['lSol', 'Sole of the % foot', [[1.65, -8.3, .75, .5]]], ['lToe', '% toes', [[1.75, -7.98, 1.8, .6]]]];
const side = (rows, L) => rows.flatMap(([k, n, a]) => [pair(k, n, a)[L ? 0 : 1]]), OUTA = [[1.0, 3.4, .5, 1.05], [1.0, 2.2, .5, 1], [1.2, .8, .5, 1], [1.5, -.6, .4, 1.1], [.6, 4.6, .3, .8]], OUTL = [[.8, -.4, .6, 1], [.8, -.4, -.6, 1.1], [2.8, 0, 1.8, 1]];
for (const [s, L] of [['L', 1], ['R', 0]]) { const m = L ? 1 : -1, w = L ? 'Left' : 'Right', f = (a) => (L ? a : flip(a));
  PARTS['arm' + s] = { n: w + ' arm and hand', at: [2.25 * m, 1.9, .9], zoom: 2.05, rot: -.55 * m, tilt: 0, z: [...side(ARM, L), ['', '', f(OUTA)]] };
  PARTS['leg' + s] = { n: w + ' leg and foot', at: [1.3 * m, -4.9, .3], zoom: 1.72, rot: -.35 * m, tilt: 0, z: [...side(LEG, L), ['', '', [...f(OUTL), ...LEG.flatMap(([, , a]) => (L ? flip(a) : a))]]] }; }
// The whole body: each part is one area, made of coarser points.
const WHOLE = [['head', [[0, 6.9, .4, 1.25], [0, 6.2, .8, .95], [0, 5.35, .2, .75]]], ['chest', [[.9, 3.5, 1.2, 1], [-.9, 3.5, 1.2, 1], [0, 4.2, .8, .9], [.9, 4.6, .6, .7], [-.9, 4.6, .6, .7]]], ['tummy', [[0, 1.9, 1.3, 1.05], [.8, 1.9, 1.0, .9], [-.8, 1.9, 1.0, .9], [0, .6, 1.2, 1.1], [.9, .3, .9, 1], [-.9, .3, .9, 1], [0, -.6, 1, .8]]], ['back', [[0, 4.2, -.5, 1], [.9, 4.1, -.5, .95], [-.9, 4.1, -.5, .95], [0, 2.4, -.3, 1.1], [.9, 2.4, -.2, .9], [-.9, 2.4, -.2, .9], [.8, .2, -.9, 1.1], [-.8, .2, -.9, 1.1], [.95, -.8, -.7, .8], [-.95, -.8, -.7, .8]]],
  ...['L', 'R'].flatMap((s) => { const f = (a) => (s === 'L' ? a : flip(a)); return [['arm' + s, f([[1.72, 4.25, .2, .8], [1.95, 3.1, .22, .9], [2.24, 2.08, .24, .9], [2.6, 1.1, 1.1, .9], [2.85, 0, 1.9, 1.1]])], ['leg' + s, f([[1.05, -2.0, .4, 1.15], [1.3, -3.7, .4, 1.1], [1.42, -5.4, .2, 1.1], [1.65, -7.6, .6, 1.2]])]]; })];
const flat = (rows) => rows.flatMap(([k, , a]) => a.map(([x, y, z, r]) => [k, ...at3(x, y, z), r / 9.4]));
export const ZONES = { body: flat(WHOLE.map(([k, a]) => [k, '', a])) }, NAME = {}, PART_OF = {};
for (const [p, d] of Object.entries(PARTS)) { ZONES[p] = flat(d.z); d.at = at3(...d.at); for (const [k, n] of d.z) if (k) { NAME[k] = n; PART_OF[k] = p; } }

/** What each area is called in the health record: version 3 of the server's `pain-location` list. */
const STEM = { hTop: 'HEAD_TOP', hFore: 'FOREHEAD', hTem: 'TEMPLE', hEye: 'EYE', hBrow: 'BETWEEN_EYES', hNose: 'NOSE', hCheek: 'CHEEK', hLip: 'UPPER_LIP', hMouth: 'MOUTH', hChin: 'CHIN', hJaw: 'JAW', hEar: 'EAR', hSide: 'HEAD_SIDE', hBack: 'HEAD_BACK', hBase: 'SKULL_BASE', nFront: 'NECK_FRONT', nSide: 'NECK_SIDE', nBack: 'NECK_BACK',
  cMid: 'CHEST_MIDDLE', cCol: 'COLLARBONE', bCen: 'BREAST_CENTRE', bUO: 'BREAST_UPPER_OUTER', bUI: 'BREAST_UPPER_INNER', bLO: 'BREAST_LOWER_OUTER', bLI: 'BREAST_LOWER_INNER', cPit: 'ARMPIT', cRib: 'RIBS', tUp: 'UPPER_TUMMY', tNav: 'BELLY_BUTTON', tMid: 'BELLY_BUTTON', tFlank: 'WAIST', pLow: 'LOWER_TUMMY', pPub: 'ABOVE_PUBIC_BONE', pGro: 'GROIN', pHip: 'HIP',
  kTop: 'SHOULDER_TOP', kBla: 'SHOULDER_BLADE', kUp: 'BETWEEN_SHOULDER_BLADES', kMid: 'MIDDLE_BACK', kLow: 'LOWER_BACK', kTail: 'TAILBONE', kSeat: 'BUTTOCK', aSho: 'SHOULDER', aUp: 'UPPER_ARM', aElb: 'ELBOW', aFor: 'FOREARM', aWri: 'WRIST', aPal: 'PALM', aHan: 'HAND_BACK', aThu: 'THUMB', aFin: 'FINGERS',
  lThi: 'THIGH_FRONT', lInn: 'THIGH_INNER', lHam: 'THIGH_BACK', lKne: 'KNEE', lKnB: 'KNEE_BACK', lShi: 'SHIN', lCal: 'CALF', lAnk: 'ANKLE', lHee: 'HEEL', lFoo: 'FOOT_TOP', lSol: 'FOOT_SOLE', lToe: 'TOES' };
const CENTRE = { hFore: 'FOREHEAD_MIDDLE', tUp: 'UPPER_TUMMY_MIDDLE', pLow: 'LOWER_TUMMY_MIDDLE', kLow: 'LOWER_BACK_MIDDLE' };
export const stem = (key) => (STEM[key] ? key : key.slice(0, -1));
export const CODE = Object.fromEntries(Object.keys(NAME).map((k) => [k, CENTRE[k] ?? (STEM[k] || `${STEM[stem(k)]}_${k.endsWith('L') ? 'LEFT' : 'RIGHT'}`)]));
const KEY = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [c, k]));
/** The broader places of the list, and the areas each one covers on the body. */
const near = (...stems) => Object.keys(NAME).filter((k) => stems.includes(stem(k)));
const BROAD = {
  HEAD: ['Head', near('hTop', 'hFore', 'hTem', 'hSide', 'hBack')], BREASTS: ['Breasts', near('bCen', 'bUO', 'bUI', 'bLO', 'bLI')], UPPER_ABDOMEN: ['Upper tummy', near('tUp')], LOWER_ABDOMEN: ['Lower tummy', near('pLow')], PELVIS: ['Pelvis', near('pPub', 'pGro')], LOWER_BACK: ['Lower back', near('kLow')], LEGS: ['Legs', near('lThi', 'lInn', 'lHam', 'lKne', 'lKnB', 'lShi', 'lCal')],
  LEFT_PELVIS: ['Left side of the pelvis', ['pGroL', 'pLowL']], RIGHT_PELVIS: ['Right side of the pelvis', ['pGroR', 'pLowR']], GROIN: ['Groin', near('pGro')], BUTTOCKS: ['Buttocks', near('kSeat')], RECTUM: ['Back passage', []], JOINTS: ['Joints', []], WHOLE_BODY: ['All over', []], OTHER: ['Somewhere else', []],
  VAGINA: ['Vagina', []], BLADDER: ['Bladder', []], STITCHES: ['Stitches', []], CAESAREAN_SCAR: ['Caesarean scar', []],
};
export const keysOf = (code) => (KEY[code] ? [KEY[code]] : BROAD[code]?.[1] ?? []);
export const placeName = (code) => NAME[KEY[code]] ?? BROAD[code]?.[0] ?? '';
const lower = (text) => text[0].toLowerCase() + text.slice(1), upper = (text) => text[0].toUpperCase() + text.slice(1);
/** A name with a comma in it is turned round inside a list: "Lower tummy, left side" is said "left side of the lower tummy". */
const turned = (name) => { const [a, b] = name.split(', '); return b ? upper(`${b} of the ${lower(a)}`) : name; };
/** Names in one sentence: "Left temple, chin and nose". */
export const listed = (names) => { const l = names.length < 2 ? names : names.map(turned).map((n, i) => (i ? lower(n) : n)); return l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`; };
/** The same, kept short: at most two names, then how many more. */
export const brief = (names) => (names.length > 3 ? `${turned(names[0])}, ${lower(turned(names[1]))} and ${names.length - 2} more` : listed(names));
export const placesOf = (codes) => brief((codes ?? []).map(placeName).filter(Boolean));
