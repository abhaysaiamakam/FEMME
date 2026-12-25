/**
 * The detailed places of the body map (W14, approved by the owner 2026-12-25): the areas she can touch on the body, for
 * version 3 of the `pain-location` list. Plain everyday names, not taken from a clinical source and not clinically
 * reviewed (DD-047). `within` is the broader place of the list that an area is plainly part of, or null when the list has
 * none; it is a fact about where the area is, never about what a pain there means.
 */
import type { VocabularyTerm } from '../vocabularies/vocabulary.types.js';

type Row = readonly [code: string, display: string, within: string | null];

/** One row for each side, from one pair of names. */
const both = (code: string, name: (side: 'left' | 'right') => string, within: string | null): Row[] =>
  (['left', 'right'] as const).map((side) => {
    const text = name(side);
    return [`${code}_${side.toUpperCase()}`, text[0].toUpperCase() + text.slice(1), within] as const;
  });

export const BODY_AREA_ROWS: readonly Row[] = [
  // head and neck
  ['HEAD_TOP', 'Top of the head', 'HEAD'],
  ['FOREHEAD_MIDDLE', 'Middle of the forehead', 'HEAD'],
  ...both('FOREHEAD', (s) => `${s} side of the forehead`, 'HEAD'),
  ...both('TEMPLE', (s) => `${s} temple`, 'HEAD'),
  ...both('EYE', (s) => `around the ${s} eye`, 'HEAD'),
  ['BETWEEN_EYES', 'Between the eyes', 'HEAD'],
  ['NOSE', 'Nose', 'HEAD'],
  ...both('CHEEK', (s) => `${s} cheek`, 'HEAD'),
  ['UPPER_LIP', 'Upper lip', 'HEAD'],
  ['MOUTH', 'Mouth and teeth', 'HEAD'],
  ['CHIN', 'Chin', 'HEAD'],
  ...both('JAW', (s) => `${s} jaw`, 'HEAD'),
  ...both('EAR', (s) => `${s} ear`, 'HEAD'),
  ...both('HEAD_SIDE', (s) => `${s} side of the head`, 'HEAD'),
  ['HEAD_BACK', 'Back of the head', 'HEAD'],
  ['SKULL_BASE', 'Base of the skull', 'HEAD'],
  ['NECK_FRONT', 'Front of the neck', null],
  ...both('NECK_SIDE', (s) => `${s} side of the neck`, null),
  ['NECK_BACK', 'Back of the neck', null],
  // chest and breasts
  ['CHEST_MIDDLE', 'Middle of the chest', null],
  ...both('COLLARBONE', (s) => `${s} collarbone`, null),
  ...both('BREAST_CENTRE', (s) => `centre of the ${s} breast`, 'BREASTS'),
  ...both('BREAST_UPPER_OUTER', (s) => `${s} breast, upper outside`, 'BREASTS'),
  ...both('BREAST_UPPER_INNER', (s) => `${s} breast, upper inside`, 'BREASTS'),
  ...both('BREAST_LOWER_OUTER', (s) => `${s} breast, lower outside`, 'BREASTS'),
  ...both('BREAST_LOWER_INNER', (s) => `${s} breast, lower inside`, 'BREASTS'),
  ...both('ARMPIT', (s) => `${s} armpit`, null),
  ...both('RIBS', (s) => `${s} ribs`, null),
  // tummy and pelvis
  ['UPPER_TUMMY_MIDDLE', 'Upper tummy, middle', 'UPPER_ABDOMEN'],
  ...both('UPPER_TUMMY', (s) => `upper tummy, ${s} side`, 'UPPER_ABDOMEN'),
  ['BELLY_BUTTON', 'Around the belly button', null],
  ...both('BELLY_BUTTON', (s) => `${s} of the belly button`, null),
  ...both('WAIST', (s) => `${s} side of the waist`, null),
  ['LOWER_TUMMY_MIDDLE', 'Lower tummy, middle', 'LOWER_ABDOMEN'],
  ...both('LOWER_TUMMY', (s) => `lower tummy, ${s} side`, 'LOWER_ABDOMEN'),
  ['ABOVE_PUBIC_BONE', 'Just above the pubic bone', 'PELVIS'],
  ...both('GROIN', (s) => `${s} groin`, 'GROIN'),
  ...both('HIP', (s) => `${s} hip`, null),
  // inside, chosen from words and never drawn
  ['VAGINA', 'Vagina', 'PELVIS'],
  ['BLADDER', 'Bladder', 'PELVIS'],
  ['STITCHES', 'Stitches', null],
  ['CAESAREAN_SCAR', 'Caesarean scar', 'LOWER_ABDOMEN'],
  // back
  ...both('SHOULDER_TOP', (s) => `top of the ${s} shoulder`, null),
  ...both('SHOULDER_BLADE', (s) => `${s} shoulder blade`, null),
  ['BETWEEN_SHOULDER_BLADES', 'Between the shoulder blades', null],
  ['MIDDLE_BACK', 'Middle of the back', null],
  ...both('MIDDLE_BACK', (s) => `middle back, ${s} side`, null),
  ['LOWER_BACK_MIDDLE', 'Lower back, middle', 'LOWER_BACK'],
  ...both('LOWER_BACK', (s) => `lower back, ${s} side`, 'LOWER_BACK'),
  ['TAILBONE', 'Tailbone', null],
  ...both('BUTTOCK', (s) => `${s} buttock`, 'BUTTOCKS'),
  // arms and hands
  ...both('SHOULDER', (s) => `${s} shoulder`, null),
  ...both('UPPER_ARM', (s) => `${s} upper arm`, null),
  ...both('ELBOW', (s) => `${s} elbow`, null),
  ...both('FOREARM', (s) => `${s} forearm`, null),
  ...both('WRIST', (s) => `${s} wrist`, null),
  ...both('PALM', (s) => `${s} palm`, null),
  ...both('HAND_BACK', (s) => `back of the ${s} hand`, null),
  ...both('THUMB', (s) => `${s} thumb`, null),
  ...both('FINGERS', (s) => `${s} fingers`, null),
  // legs and feet
  ...both('THIGH_FRONT', (s) => `front of the ${s} thigh`, 'LEGS'),
  ...both('THIGH_INNER', (s) => `inside of the ${s} thigh`, 'LEGS'),
  ...both('THIGH_BACK', (s) => `back of the ${s} thigh`, 'LEGS'),
  ...both('KNEE', (s) => `${s} knee`, 'LEGS'),
  ...both('KNEE_BACK', (s) => `back of the ${s} knee`, 'LEGS'),
  ...both('SHIN', (s) => `${s} shin`, 'LEGS'),
  ...both('CALF', (s) => `${s} calf`, 'LEGS'),
  ...both('ANKLE', (s) => `${s} ankle`, 'LEGS'),
  ...both('HEEL', (s) => `${s} heel`, 'LEGS'),
  ...both('FOOT_TOP', (s) => `top of the ${s} foot`, 'LEGS'),
  ...both('FOOT_SOLE', (s) => `sole of the ${s} foot`, 'LEGS'),
  ...both('TOES', (s) => `${s} toes`, 'LEGS'),
];

export const BODY_AREA_TERMS: readonly VocabularyTerm[] = BODY_AREA_ROWS.map(([code, display]) => ({ code, display, status: 'ACTIVE', since: 3 }));

const WITHIN = new Map(BODY_AREA_ROWS.map(([code, , within]) => [code, within]));

/** The places she chose and, after them, the broader place each new detailed area is part of. The stored record keeps only what she chose. */
export function withBroaderPlaces(codes: readonly string[]): string[] {
  return [...new Set([...codes, ...codes.flatMap((code) => WITHIN.get(code) ?? [])])];
}
