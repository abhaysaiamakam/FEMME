// M11.3 Stage D: synthetic histories for the window-against-days test, turned into numbers by the backend's OWN counting
// code (the built `prepare`). Scored by m11_3_exposure_score.py with the service's own method. Every history is seeded by
// its cell's name, so a rerun gives the same numbers. Synthetic data only; nothing here is clinical.
//
// Run from the repository root:
//   (cd backend && npm run build)
//   node docs/engineering/evidence/m11_3_exposure_generate.mjs 1000 \
//     | (cd intelligence && PYTHONPATH=. .venv/bin/python ../docs/engineering/evidence/m11_3_exposure_score.py)
import { prepare } from '../../../backend/dist/modules/cross-condition/relationship/analysis-inputs.js';

const TRIALS = Number(process.argv[2] ?? 1000);
const DAY = 86_400_000;
const ORIGIN = Date.UTC(2020, 0, 6); // a Monday
const text = (n) => new Date(ORIGIN + n * DAY).toISOString().slice(0, 10);

function random(name) {
  let a = 2166136261;
  for (const c of name) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cycles(rng, count, scenario) {
  const out = [];
  let day = Math.floor(rng() * 60);
  for (let i = 0; i <= count; i += 1) {
    let length = 26 + Math.floor(rng() * 5);
    if (scenario === 'irregular cycles (21 to 40 days)') length = 21 + Math.floor(rng() * 20);
    if (scenario === 'every cycle exactly 28 days, events on two weekdays') length = 28;
    out.push({ start: day, length, recorded: !(scenario === 'one period in five not recorded' && i > 0 && i < count && rng() < 0.2) });
    day += length;
  }
  return out;
}

/** The days with an event. `inLuteal(d)` is used only by the planted cases and the reporting-bias case. */
function events(rng, scenario, span, inLuteal, inBleeding) {
  const days = new Set();
  const [first, last] = span;
  const total = last - first;
  const season = rng() * 365;
  let level = 0; // slowly varying "bad weeks"
  for (let d = first; d < last; d += 1) {
    let p = 0.08;
    const run = /runs of (\d) days/.exec(scenario)?.[1];
    if (run) p = 0.08 / Number(run);
    if (scenario === 'yearly season in how often') p *= 1 + 0.9 * Math.sin((2 * Math.PI * (d + season)) / 365);
    if (scenario === 'becoming more frequent over time') p *= 0.25 + (1.5 * (d - first)) / total;
    if (scenario === 'she logs more and more (50% to 100%)') p *= 0.5 + (0.5 * (d - first)) / total;
    if (scenario === 'bad weeks and good weeks (persistence)') {
      if (d % 7 === 0) level = 0.8 * level + (rng() - 0.5) * 2;
      p *= Math.exp(1.2 * level) / 1.6;
    }
    if (scenario === 'every cycle exactly 28 days, events on two weekdays') p = [0, 1].includes(((d % 7) + 7) % 7) ? 0.28 : 0;
    if (scenario === 'no association, but she logs 70% on period days and 35% otherwise') p *= inBleeding(d) ? 0.7 : 0.35;
    if (scenario === 'PLANTED: 2 times as likely before a period') p = inLuteal(d) ? 0.12 : 0.06;
    if (scenario === 'PLANTED: 4 times as likely before a period') p = inLuteal(d) ? 0.2 : 0.05;
    if (rng() < p) for (let k = 0; k < Number(run ?? 1); k += 1) days.add(d + k);
  }
  return [...days];
}

const SCENARIOS = [
  'independent days', 'runs of 2 days', 'runs of 3 days', 'runs of 4 days', 'yearly season in how often', 'becoming more frequent over time',
  'she logs more and more (50% to 100%)', 'bad weeks and good weeks (persistence)', 'irregular cycles (21 to 40 days)', 'one period in five not recorded',
  'every cycle exactly 28 days, events on two weekdays', 'no association, but she logs 70% on period days and 35% otherwise',
  'PLANTED: 2 times as likely before a period', 'PLANTED: 4 times as likely before a period',
];
const WINDOWS = { 'luteal 12 days': { phase: 'LUTEAL', lutealDays: 12, periovulatoryDays: null }, '2 days either side of a period start': { daysBefore: 2, daysAfter: 2 } };
const SIZES = [6, 12, 24];

const spec = (free) => ({
  inputs: [{ name: 'cycles', domain: 'cycles', code: null }, { name: 'symptoms.headache', domain: 'symptoms', code: 'HEADACHE' }],
  features: [], analyses: [], minimumEvents: null, minimumCycles: null, episodeFreeDays: free,
});

for (const scenario of SCENARIOS) {
  for (const size of SIZES) {
    for (let trial = 0; trial < TRIALS; trial += 1) {
      const rng = random(`${scenario}|${size}|${trial}`);
      const truth = cycles(rng, size, scenario);
      const lutealOf = (d) => truth.some((c) => d >= c.start + c.length - 12 && d < c.start + c.length);
      const bleedingOf = (d) => truth.some((c) => d >= c.start && d < c.start + 5);
      const end = truth.at(-1).start;
      const days = events(rng, scenario, [truth[0].start, end], lutealOf, bleedingOf);
      const dataset = {
        observations: days.sort((a, b) => a - b).map((d) => ({ domain: 'symptoms', kind: 'symptom', code: { code: 'HEADACHE' }, time: { precision: 'DAY', day: text(d) }, source: { id: `e${d}` }, flags: [] })),
        spans: truth.filter((c) => c.recorded).map((c) => ({ domain: 'cycles', start: { precision: 'DAY', day: text(c.start) }, end: { precision: 'DAY', day: text(c.start + 4) }, source: { id: `c${c.start}` }, flags: [] })),
        quality: { domains: [{ domain: 'pregnancy', status: 'READ' }] },
      };
      const window = { from: text(truth[0].start), to: text(end + 40) };
      for (const [name, shape] of Object.entries(WINDOWS)) {
        const counting = scenario.startsWith('runs of') ? [['each run once', 1], ['every day', null]] : [['each run once', 1]];
        for (const [label, free] of counting) {
          const prepared = prepare({ type: 'exposure', of: 'symptoms.headache', window: shape, alpha: 0.05, minEvents: 5 }, spec(free), dataset, window, text(end + 40));
          process.stdout.write(`${JSON.stringify([scenario, name, label, size, prepared.test])}\n`);
        }
      }
    }
  }
}
