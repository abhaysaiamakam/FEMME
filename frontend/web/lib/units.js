// The units she likes to write in. They only choose what a new entry starts with; what she saved stays as she wrote it.
export const UNITS = [
  ['weightUnit', 'Weight', [['KG', 'kg', 'kg'], ['LB', 'lb', '[lb_av]']]],
  ['temperatureUnit', 'Temperature', [['CELSIUS', '°C', 'Cel'], ['FAHRENHEIT', '°F', '[degF]']]],
  ['glucoseUnit', 'Blood glucose', [['MG_DL', 'mg/dL', 'mg/dL'], ['MMOL_L', 'mmol/L', 'mmol/L']]],
];
const OF = { kg: 'weightUnit', temp: 'temperatureUnit', sugar: 'glucoseUnit' };
let hers = {};
export const setUnits = (prefs) => { hers = Object.fromEntries(UNITS.map(([k]) => [k, prefs?.[k] ?? null])); };
/** Her own choice for a kind of measurement, as the code that is sent, or null when she has not chosen. */
export const unitFor = (kind) => { const key = OF[kind], mine = key && hers[key]; return mine ? UNITS.find(([k]) => k === key)[2].find(([k]) => k === mine)?.[2] ?? null : null; };
export const degreesFor = () => hers.temperatureUnit ?? null;
