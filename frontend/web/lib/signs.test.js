import assert from 'node:assert/strict';
import test from 'node:test';

import { daysOf, degrees, factsOf, fertileDays, habitOf, headOf, planMore, plotOf, readTemp, viewsOf, wordsOf } from './signs.js';

const TODAY = '2026-12-25';
const cyc = (periodStart, next = null, more = {}) => ({ id: periodStart, periodStart, verification: 'UNVERIFIED', computed: { state: 'INCLUDED', intervalToNextDays: next }, ...more });
const LIST = [cyc('2026-12-12'), cyc('2026-11-13', 29), cyc('2026-10-14', 30)];
let n = 0;
const rec = (type, observedOn, more) => ({ id: `r${n += 1}`, type, observedOn, createdAt: `2026-12-25T00:00:${String(n).padStart(2, '0')}Z`, verification: 'UNVERIFIED', ...more });
const temp = (day, value, unit = 'CELSIUS') => rec('BASAL_BODY_TEMPERATURE', day, { numericValue: String(value), temperatureUnit: unit, measurementMethod: 'ORAL' });
const lh = (day, valueCode) => rec('OVULATION_TEST', day, { valueCode });

test('one view for each cycle, the newest running past today', () => {
  const [now, before] = viewsOf(LIST, TODAY, {});
  assert.deepEqual([now.from, now.to, now.last, now.title], ['2026-12-12', '2027-01-10', TODAY, 'This cycle']);
  assert.deepEqual([before.from, before.to, before.last, before.sub], ['2026-11-13', '2026-12-11', '2026-12-11', '29 days']);
});

test('without a running cycle the last four weeks are shown, with no cycle day', () => {
  assert.equal(viewsOf([], TODAY, {})[0].start, null);
  const after = viewsOf(LIST, TODAY, { paused: true });
  assert.deepEqual([after.length, after[0].title, after[1].now], [4, 'The last 4 weeks', false]);
  assert.equal(viewsOf(LIST, TODAY, { paused: true, pregnant: true }).length, 3);
});

test('a very long cycle shows its latest days but keeps its own start', () => {
  const [v] = viewsOf([cyc('2026-09-01')], TODAY, {});
  assert.deepEqual([v.start, v.from, v.to], ['2026-09-01', '2026-11-11', TODAY]);
});

test('set-aside, rejected and future periods are not cycles', () => {
  assert.equal(viewsOf([...LIST, cyc('2026-12-20', null, { verification: 'REJECTED' }), cyc('2026-12-21', null, { duplicateOfId: 'x' }), cyc('2027-01-02')], TODAY, {}).length, 3);
});

test('temperatures are converted only to show them, and joined only day to day', () => {
  const days = daysOf([temp('2026-12-13', 36.4), temp('2026-12-14', 97.7, 'FAHRENHEIT'), temp('2026-12-17', 36.5)]), p = plotOf(viewsOf(LIST, TODAY, {})[0], days, 'CELSIUS');
  assert.equal(degrees(97.7, 'FAHRENHEIT', 'CELSIUS').toFixed(2), '36.50');
  assert.match(p.line, /^M[\d. ]+L[\d. ]+M[\d. ]+$/);
  assert.ok(p.points.every((q) => q.y >= 0 && q.y <= 100));
  assert.equal(wordsOf(days.get('2026-12-14'), 'FAHRENHEIT').temp, '97.70 °F, mouth');
  assert.deepEqual(habitOf(days), { unit: 'CELSIUS', way: 'ORAL', value: 36.5 });
});

test('a reading must be possible, and a wrong unit is named', () => {
  assert.equal(readTemp('36,45', 'CELSIUS').value, 36.45);
  assert.match(readTemp('97.9', 'CELSIUS').error, /°F/);
  assert.match(readTemp('36.5', 'FAHRENHEIT').error, /°C/);
  assert.ok(readTemp('', 'CELSIUS').error && readTemp('12', 'CELSIUS').error && readTemp('abc', 'CELSIUS').error);
});

test('two tests on one day are both told, and a positive one is drawn', () => {
  const days = daysOf([lh('2026-12-23', 'NEGATIVE'), lh('2026-12-23', 'POSITIVE'), lh('2026-12-22', 'INVALID')]);
  assert.equal(wordsOf(days.get('2026-12-23')).test, 'Negative, then positive');
  assert.deepEqual(plotOf(viewsOf(LIST, TODAY, {})[0], days, 'CELSIUS').tests.map((t) => t.kind), ['q', 'y']);
});

test('the band is only the server’s estimate', () => {
  const view = viewsOf(LIST, TODAY, {})[0], calendar = { days: [{ date: '2026-12-21', estimated: [{ type: 'FERTILE_WINDOW' }] }, { date: '2026-12-22', estimated: [{ type: 'OVULATION' }, { type: 'FERTILE_WINDOW' }] }, { date: '2026-12-23', estimated: [] }] };
  assert.deepEqual([plotOf(view, new Map(), 'CELSIUS').band, plotOf(view, new Map(), 'CELSIUS', fertileDays(calendar)).band.to], [null, '2026-12-22']);
});

test('the sentence says a hormone rise, never ovulation', () => {
  const view = viewsOf(LIST, TODAY, {})[0], head = (list, more) => headOf({ view, days: daysOf(list), today: TODAY, any: list.length > 0, ...more });
  assert.match(head([lh('2026-12-24', 'POSITIVE')]).lead, /positive yesterday/);
  assert.match(head([lh('2026-12-24', 'POSITIVE')]).sub, /can’t confirm/);
  assert.match(head([lh('2026-12-20', 'POSITIVE'), lh('2026-12-22', 'NEGATIVE')]).lead, /on 20 December/);
  assert.match(head([lh('2026-12-24', 'NEGATIVE')]).sub, /No positive/);
  assert.match(head([]).lead, /Start with one/);
  assert.match(head([lh('2026-08-01', 'POSITIVE')], { pregnant: true }).lead, /before this pregnancy/);
  assert.match(head([], { pregnant: true }).lead, /No fertility signs/);
  assert.match(head([], { stopped: true }).sub, /after periods stop/);
});

test('other signs change only what differs', () => {
  const day = daysOf([rec('CERVICAL_OBSERVATION', TODAY, { id: 'c', details: { position: 'HIGH' } }), rec('FERTILITY_INDICATOR', TODAY, { id: 'p', indicatorCode: 'OVULATION_PAIN', valueCode: 'PRESENT' })]).get(TODAY);
  assert.equal(wordsOf(day).more, 'Cervix high, Ovulation pain');
  assert.deepEqual(planMore(day, { cervix: { position: 'HIGH' }, noticed: ['OVULATION_PAIN'] }), []);
  assert.deepEqual(planMore(day, { cervix: { position: '' }, noticed: ['LIBIDO_CHANGE'] }).map((x) => x.do), ['DELETE', 'DELETE', 'POST']);
  assert.deepEqual(planMore(day, { cervix: { position: 'HIGH', firmness: 'SOFT' }, noticed: ['OVULATION_PAIN'] }), [{ do: 'PATCH', id: 'c', body: { details: { position: 'HIGH', firmness: 'SOFT' } } }]);
});

test('the chart explains itself from her own days only', () => {
  const view = viewsOf([cyc('2026-12-12', null, { periodEnd: '2026-12-16' })], TODAY, {})[0], days = daysOf([temp('2026-12-13', 36.4), temp('2026-12-14', 36.2), lh('2026-12-22', 'POSITIVE'), lh('2026-12-23', 'POSITIVE'), rec('CERVICAL_MUCUS', '2026-12-22', { valueCode: 'EGG_WHITE' }), temp('2026-08-01', 38)]);
  assert.deepEqual(factsOf(view, days, 'CELSIUS', { from: '2026-12-20', to: '2026-12-26' }), ['Your temperature was between 36.20 and 36.40 °C.', 'Your ovulation test was positive on 22 December and 23 December.', 'Your mucus was watery or like egg white on 1 day.', 'FEMME estimates your fertile days as 20 December to 26 December.']);
  assert.deepEqual(factsOf(view, new Map(), 'CELSIUS', null), ['No temperature logged yet.', 'No ovulation test logged yet.', 'No cervical mucus logged yet.']);
  const p = plotOf(view, days, 'CELSIUS');
  assert.deepEqual([p.points[0].name, p.mucus[0].name, Math.round(p.period.width * p.size / 100), p.empty('test').length], ['36.40', 'Egg white', 5, 12]);
});
