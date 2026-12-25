/**
 * The made-up lives of the demonstration women (H2). Pure: the same seed and the same end day give the same life, with no clock, no database
 * and nothing random beyond the seed. Nothing here writes a record; `demo-women.ts` does that through the application's own services.
 *
 * A life is a list of days she logged something. The patterns are planted as probabilities (a headache is likelier in the days around her
 * period and after a poor night), never as results: the engine has to find them in the data, or say it cannot.
 *
 * Synthetic data only. No person is described, and nothing here is clinical evidence.
 */
export type Rng = () => number;

/** mulberry32: small, fast and deterministic. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
export const ymd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const dayMs = (day: string): number => Date.parse(`${day}T00:00:00.000Z`);
export const addDays = (day: string, n: number): string => ymd(dayMs(day) + n * DAY);

export interface CycleEvent { periodStart: string; periodEnd: string; bleedingIntensity: 'LIGHT' | 'MEDIUM' | 'HEAVY' }
export interface SymptomEvent { day: string; termCode: string; name: string; severity: 'MILD' | 'MODERATE' | 'SEVERE'; painScore?: number }
export interface SleepEvent { day: string; durationMinutes: number; quality: 'POOR' | 'FAIR' | 'GOOD'; note?: string }
export interface ActivityEvent { day: string; name: string; durationMinutes: number; effort: 'LIGHT' | 'MODERATE' | 'VIGOROUS' }
export interface CheckInEvent { day: string; kind: 'MOOD' | 'ENERGY' | 'FATIGUE' | 'STRESS'; rating?: number; stressLevel?: 'LOW' | 'MODERATE' | 'HIGH'; note?: string }
export interface ObservationEvent {
  day: string; type: 'BASAL_BODY_TEMPERATURE' | 'OVULATION_TEST' | 'CERVICAL_MUCUS'; numericValue?: number; valueCode?: string; indicatorCode?: string;
}
export interface MeasurementEvent { day: string; type: 'WEIGHT' | 'BLOOD_PRESSURE_SYSTOLIC' | 'BLOOD_PRESSURE_DIASTOLIC'; value: number; unit: string }

export interface Life {
  key: 'asha' | 'meera' | 'priya' | 'lakshmi';
  cycles: CycleEvent[];
  symptoms: SymptomEvent[];
  sleeps: SleepEvent[];
  activities: ActivityEvent[];
  checkIns: CheckInEvent[];
  observations: ObservationEvent[];
  measurements: MeasurementEvent[];
  /** Glasses she recorded (Asha only). */
  drinks: Array<{ day: string; millilitres: number }>;
}

interface Habits {
  /** The share of nights she records her sleep, and of days she records a check-in or an activity. */
  sleepLogged: number; checkInLogged: number; activityLogged: number; symptomLogged: number;
}

interface Plan {
  key: Life['key'];
  seed: number;
  /** How many days of history, counted back from the last day. */
  days: number;
  habits: Habits;
  cycleMean: number; cycleSpread: number;
  /** Probabilities per day. */
  headacheBase: number; headacheInWindow: number; headacheAfterPoorSleep: number; headacheAfterHighStress: number;
  poorSleepBase: number; poorSleepLateLuteal: number;
  highStressBase: number;
  fatigueBase: number;
  lowMoodLateLuteal: number; lowMoodBase: number;
  hotFlush: number; nightSweatPoorSleep: number;
  pelvicPainPeriod: number; heavyBleedingPeriod: number;
}

const PLANS: Record<Life['key'], Plan> = {
  // PCOS and migraines: long, irregular cycles; headaches around her period and after a poor night
  asha: { key: 'asha', seed: 11, days: 450, habits: { sleepLogged: 0.8, checkInLogged: 0.5, activityLogged: 0.3, symptomLogged: 0.75 }, cycleMean: 34, cycleSpread: 5, headacheBase: 0.02, headacheInWindow: 0.42, headacheAfterPoorSleep: 0.3, headacheAfterHighStress: 0.2, poorSleepBase: 0.16, poorSleepLateLuteal: 0.4, highStressBase: 0.18, fatigueBase: 0.1, lowMoodLateLuteal: 0.2, lowMoodBase: 0.04, hotFlush: 0, nightSweatPoorSleep: 0, pelvicPainPeriod: 0.1, heavyBleedingPeriod: 0.15 },
  // trying to conceive: regular cycles, ovulation tests and temperature
  meera: { key: 'meera', seed: 23, days: 420, habits: { sleepLogged: 0.55, checkInLogged: 0.35, activityLogged: 0.35, symptomLogged: 0.5 }, cycleMean: 28, cycleSpread: 1.5, headacheBase: 0.02, headacheInWindow: 0.05, headacheAfterPoorSleep: 0.1, headacheAfterHighStress: 0.08, poorSleepBase: 0.12, poorSleepLateLuteal: 0.2, highStressBase: 0.12, fatigueBase: 0.06, lowMoodLateLuteal: 0.08, lowMoodBase: 0.03, hotFlush: 0, nightSweatPoorSleep: 0, pelvicPainPeriod: 0.05, heavyBleedingPeriod: 0.04 },
  // pregnant, about week 24: regular cycles before, then none
  priya: { key: 'priya', seed: 37, days: 420, habits: { sleepLogged: 0.6, checkInLogged: 0.4, activityLogged: 0.3, symptomLogged: 0.55 }, cycleMean: 29, cycleSpread: 2, headacheBase: 0.03, headacheInWindow: 0.07, headacheAfterPoorSleep: 0.12, headacheAfterHighStress: 0.1, poorSleepBase: 0.15, poorSleepLateLuteal: 0.2, highStressBase: 0.14, fatigueBase: 0.12, lowMoodLateLuteal: 0.06, lowMoodBase: 0.04, hotFlush: 0, nightSweatPoorSleep: 0, pelvicPainPeriod: 0.05, heavyBleedingPeriod: 0.05 },
  // perimenopause: widening, irregular cycles; hot flushes and night sweats with poor nights
  lakshmi: { key: 'lakshmi', seed: 41, days: 480, habits: { sleepLogged: 0.75, checkInLogged: 0.45, activityLogged: 0.25, symptomLogged: 0.7 }, cycleMean: 44, cycleSpread: 12, headacheBase: 0.03, headacheInWindow: 0.06, headacheAfterPoorSleep: 0.1, headacheAfterHighStress: 0.1, poorSleepBase: 0.3, poorSleepLateLuteal: 0.3, highStressBase: 0.16, fatigueBase: 0.18, lowMoodLateLuteal: 0.08, lowMoodBase: 0.08, hotFlush: 0.12, nightSweatPoorSleep: 0.45, pelvicPainPeriod: 0.03, heavyBleedingPeriod: 0.1 },
};

const NOTES_SLEEP = ['woke up twice', 'slept through', 'late night work', 'restless', 'felt rested', 'noisy neighbours', 'woke up early'];
const NOTES_CHECKIN = ['busy day', 'felt calm', 'deadline week', 'bit overwhelmed', 'good day', 'tired but okay'];
const ACTIVITIES: ReadonlyArray<readonly [string, 'LIGHT' | 'MODERATE' | 'VIGOROUS', number]> = [['Walk', 'LIGHT', 35], ['Yoga', 'LIGHT', 45], ['Brisk walk', 'MODERATE', 40], ['Cycling', 'MODERATE', 50], ['Run', 'VIGOROUS', 30], ['Gym session', 'VIGOROUS', 55]];
const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)];
const whole = (rng: Rng, low: number, high: number): number => low + Math.floor(rng() * (high - low + 1));
const normal = (rng: Rng): number => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/**
 * One woman's life, ending on `lastDay` (she logs nothing after it). Cycles are laid down first; then each day is lived: a night's sleep, a
 * check-in, an activity and her symptoms, each with a chance that depends on where she is in her cycle and on the night before.
 */
export function generateLife(key: Life['key'], lastDay: string, options: { days?: number } = {}): Life {
  const plan = PLANS[key];
  const rng = seeded(plan.seed);
  const days = options.days ?? plan.days;
  const firstDay = addDays(lastDay, -(days - 1));

  // cycles: start-to-start lengths around her mean; the one still running at the end is left open
  const cycles: CycleEvent[] = [];
  const starts: string[] = [];
  let start = addDays(firstDay, whole(rng, 0, 10));
  while (dayMs(start) <= dayMs(lastDay)) {
    starts.push(start);
    const bleed = whole(rng, 3, 6);
    const end = addDays(start, bleed - 1);
    cycles.push({ periodStart: start, periodEnd: dayMs(end) <= dayMs(lastDay) ? end : start, bleedingIntensity: pick(rng, ['LIGHT', 'MEDIUM', 'MEDIUM', 'HEAVY'] as const) });
    start = addDays(start, Math.max(21, Math.round(plan.cycleMean + normal(rng) * plan.cycleSpread)));
  }
  // Priya is pregnant: her last recorded period was about twenty-four weeks ago, and nothing follows it
  const lastPeriodKept = key === 'priya' ? addDays(lastDay, -(24 * 7 + 14)) : null;
  const kept = lastPeriodKept ? cycles.filter((cycle) => dayMs(cycle.periodStart) <= dayMs(lastPeriodKept)) : cycles;
  const keptStarts = new Set(kept.map((cycle) => cycle.periodStart));

  const lifeStarts = starts.filter((s) => keptStarts.has(s));
  const daysToNextStart = (day: string): number | null => {
    const later = lifeStarts.find((s) => dayMs(s) > dayMs(day));
    return later ? Math.round((dayMs(later) - dayMs(day)) / DAY) : null;
  };
  const daysSinceStart = (day: string): number | null => {
    const earlier = [...lifeStarts].reverse().find((s) => dayMs(s) <= dayMs(day));
    return earlier ? Math.round((dayMs(day) - dayMs(earlier)) / DAY) : null;
  };

  const life: Life = { key, cycles: kept, symptoms: [], sleeps: [], activities: [], checkIns: [], observations: [], measurements: [], drinks: [] };
  let previousPoorNight = false;
  let previousHighStress = false;
  for (let index = 0; index < days; index += 1) {
    const day = addDays(firstDay, index);
    const toNext = daysToNextStart(day);
    const since = daysSinceStart(day);
    const lateLuteal = toNext !== null && toNext >= 1 && toNext <= 5;
    const aroundPeriod = (since !== null && since <= 2) || (toNext !== null && toNext <= 2);
    const onPeriod = since !== null && since <= 4;
    const pregnant = key === 'priya' && lastPeriodKept !== null && dayMs(day) > dayMs(lastPeriodKept) + 14 * DAY;

    // the night before this day
    let poorNight = false;
    if (rng() < plan.habits.sleepLogged) {
      poorNight = rng() < (lateLuteal ? plan.poorSleepLateLuteal : plan.poorSleepBase);
      const duration = poorNight ? whole(rng, 240, 345) : whole(rng, 390, 520);
      const quality = poorNight ? 'POOR' : rng() < 0.55 ? 'GOOD' : 'FAIR';
      life.sleeps.push({ day, durationMinutes: duration, quality, ...(rng() < 0.2 ? { note: pick(rng, NOTES_SLEEP) } : {}) });
    }

    // her check-in for the day
    let highStress = false;
    if (rng() < plan.habits.checkInLogged) {
      const kind = pick(rng, ['STRESS', 'STRESS', 'MOOD', 'MOOD', 'ENERGY'] as const);
      if (kind === 'STRESS') {
        highStress = rng() < plan.highStressBase;
        life.checkIns.push({ day, kind, stressLevel: highStress ? 'HIGH' : rng() < 0.5 ? 'LOW' : 'MODERATE', ...(rng() < 0.2 ? { note: pick(rng, NOTES_CHECKIN) } : {}) });
      } else {
        const lowMood = kind === 'MOOD' && rng() < (lateLuteal ? plan.lowMoodLateLuteal * 2.5 : plan.lowMoodBase);
        const lowEnergy = kind === 'ENERGY' && rng() < (lateLuteal || onPeriod ? 0.35 : 0.12);
        life.checkIns.push({ day, kind, rating: lowMood || lowEnergy ? whole(rng, 1, 2) : whole(rng, 3, 5), ...(rng() < 0.15 ? { note: pick(rng, NOTES_CHECKIN) } : {}) });
        if (lowMood) life.symptoms.push({ day, termCode: 'LOW_MOOD', name: 'Low mood', severity: 'MILD' });
      }
    }

    if (rng() < plan.habits.activityLogged) {
      const [name, effort, minutes] = pick(rng, ACTIVITIES);
      life.activities.push({ day, name, effort, durationMinutes: Math.max(10, minutes + whole(rng, -10, 15)) });
    }

    // symptoms (only on days she keeps her diary)
    if (rng() < plan.habits.symptomLogged) {
      let headache = plan.headacheBase;
      if (aroundPeriod) headache = plan.headacheInWindow;
      if (previousPoorNight) headache = Math.max(headache, plan.headacheAfterPoorSleep);
      if (previousHighStress) headache = Math.max(headache, plan.headacheAfterHighStress);
      if (pregnant) headache *= 0.6;
      if (rng() < headache) life.symptoms.push({ day, termCode: 'HEADACHE', name: 'Headache', severity: aroundPeriod ? 'SEVERE' : 'MODERATE', painScore: whole(rng, 4, 8) });
      if (rng() < plan.fatigueBase * (pregnant ? 2 : 1)) life.symptoms.push({ day, termCode: 'FATIGUE', name: 'Fatigue', severity: 'MILD' });
      if (onPeriod && rng() < plan.pelvicPainPeriod * 4) life.symptoms.push({ day, termCode: 'PELVIC_PAIN', name: 'Pelvic pain', severity: 'MODERATE', painScore: whole(rng, 3, 7) });
      if (onPeriod && rng() < plan.heavyBleedingPeriod * 3) life.symptoms.push({ day, termCode: 'HEAVY_BLEEDING', name: 'Heavy bleeding', severity: 'MODERATE' });
      // the ordinary small things a diary also holds
      if (rng() < 0.2) life.symptoms.push({ day, termCode: 'BLOATING', name: 'Bloating', severity: 'MILD' });
      if (rng() < 0.12) life.symptoms.push({ day, termCode: 'BREAST_TENDERNESS', name: 'Breast tenderness', severity: 'MILD' });
      if (plan.hotFlush > 0 && rng() < plan.hotFlush) life.symptoms.push({ day, termCode: 'HOT_FLUSHES', name: 'Hot flushes', severity: 'MODERATE' });
      if (plan.nightSweatPoorSleep > 0 && poorNight && rng() < plan.nightSweatPoorSleep) life.symptoms.push({ day, termCode: 'NIGHT_SWEATS', name: 'Night sweats', severity: 'MODERATE' });
      // Asha's skin settles from July of the last year: a planted improvement for the yearly wrap, not a claim about any treatment.
      // Only the chance differs, so every other day of her history stays as it was.
      if (key === 'asha' && rng() < (day < `${lastDay.slice(0, 4)}-07-01` ? 0.22 : 0.03)) life.symptoms.push({ day, termCode: 'ACNE', name: 'Acne', severity: 'MILD' });
      if (pregnant && index < days / 2 && rng() < 0.08) life.symptoms.push({ day, termCode: 'NAUSEA', name: 'Nausea', severity: 'MILD' });
    }
    previousPoorNight = poorNight;
    previousHighStress = highStress;

    // fertility observations: Meera tests for ovulation and takes her temperature around the middle of each cycle
    if (key === 'meera' && since !== null) {
      const cycleDay = since + 1;
      if (cycleDay >= 10 && cycleDay <= 18 && rng() < 0.9) life.observations.push({ day, type: 'OVULATION_TEST', valueCode: cycleDay >= 13 && cycleDay <= 15 ? 'POSITIVE' : 'NEGATIVE' });
      if (rng() < 0.75) life.observations.push({ day, type: 'BASAL_BODY_TEMPERATURE', numericValue: Math.round((cycleDay > 15 ? 36.75 : 36.35) * 100 + whole(rng, -8, 8)) / 100 });
    }
    // Priya's weight and blood pressure, now and then, once she is pregnant
    if (pregnant && index % 14 === 0) {
      life.measurements.push({ day, type: 'WEIGHT', value: Math.round((58 + (dayMs(day) - (dayMs(lastPeriodKept!) + 14 * DAY)) / DAY / 7 * 0.35 + normal(rng) * 0.3) * 10) / 10, unit: 'kg' });
      life.measurements.push({ day, type: 'BLOOD_PRESSURE_SYSTOLIC', value: whole(rng, 104, 118), unit: 'mmHg' });
      life.measurements.push({ day, type: 'BLOOD_PRESSURE_DIASTOLIC', value: whole(rng, 64, 76), unit: 'mmHg' });
    }
  }
  if (key === 'asha') {
    life.drinks = drinksFor(life, seeded(plan.seed + 1000));
    life.observations = fertilitySignsFor(life.cycles, lastDay, seeded(plan.seed + 2000));
  }
  return life;
}

/**
 * Asha's water, drawn after her life with its own seed so that nothing else about her changes: on most headache days she recorded little,
 * on most other days more. A planted pattern for the demonstration, not a medical claim.
 */
function drinksFor(life: Life, rng: Rng): Life['drinks'] {
  const headacheDays = new Set(life.symptoms.filter((item) => item.termCode === 'HEADACHE').map((item) => item.day));
  const logged = [...new Set([...life.sleeps.map((item) => item.day), ...headacheDays])].sort().slice(-200);
  return logged.flatMap((day) => {
    const headache = headacheDays.has(day);
    if (!headache && rng() > 0.6) return [];
    const glasses = rng() < (headache ? 0.7 : 0.15) ? 2 + Math.floor(rng() * 2) : 6 + Math.floor(rng() * 4);
    return Array.from({ length: glasses }, () => ({ day, millilitres: 250 }));
  });
}

/**
 * Asha's fertility signs for her last three finished cycles and the one still running, drawn from her recorded periods with a seed of their own
 * so that nothing else about her changes. She misses some days. A planted, textbook-shaped pattern for the demonstration, not a medical claim:
 * what FEMME makes of it is the engine's own.
 */
export function fertilitySignsFor(cycles: readonly CycleEvent[], lastDay: string, rng: Rng): ObservationEvent[] {
  const sorted = [...cycles].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  const gap = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY);
  const lengths = sorted.slice(1).map((cycle, i) => gap(sorted[i].periodStart, cycle.periodStart)).sort((a, b) => a - b);
  if (!lengths.length) return [];
  const usual = lengths[Math.floor(lengths.length / 2)];
  const out: ObservationEvent[] = [];
  sorted.forEach((cycle, i) => {
    if (i < sorted.length - 4) return;
    const next = sorted[i + 1]?.periodStart;
    const length = next ? gap(cycle.periodStart, next) : usual;
    const bleed = gap(cycle.periodStart, cycle.periodEnd);
    for (let index = 0; index < length; index += 1) {
      const day = addDays(cycle.periodStart, index);
      if (dayMs(day) > dayMs(lastDay)) break;
      const fromMiddle = index - (length - 14);
      if (rng() < 0.85) out.push({ day, type: 'BASAL_BODY_TEMPERATURE', numericValue: Math.round((fromMiddle > 0 ? 36.68 : 36.35) * 100 + whole(rng, -6, 6)) / 100 });
      if (index > bleed && rng() < 0.8) {
        const valueCode = fromMiddle < -7 ? 'DRY' : fromMiddle < -5 ? 'STICKY' : fromMiddle < -3 ? 'CREAMY' : fromMiddle < -1 ? 'WATERY' : fromMiddle <= 0 ? 'EGG_WHITE' : fromMiddle <= 2 ? 'STICKY' : 'DRY';
        out.push({ day, type: 'CERVICAL_MUCUS', valueCode });
      }
      if (fromMiddle >= -5 && fromMiddle <= 1) out.push({ day, type: 'OVULATION_TEST', valueCode: fromMiddle === -2 || fromMiddle === -1 ? 'POSITIVE' : 'NEGATIVE' });
    }
  });
  return out;
}

export const LIFE_KEYS: ReadonlyArray<Life['key']> = ['asha', 'meera', 'priya', 'lakshmi'];
