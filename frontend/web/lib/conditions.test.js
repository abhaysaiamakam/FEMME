import assert from 'node:assert/strict';
import test from 'node:test';
import { KINDS, already, backBody, changeBody, formOf, freshForm, holdWords, inOrder, kindsFor, lower, newBody, partsOf, ribbon, scaleOf, spaceOf, tellOf } from './conditions.js';

const T = '2026-12-25', on = (value, precision) => ({ value, precision }), cond = (o) => ({ id: 'a', name: 'PCOS', termCode: 'PCOS', status: 'ACTIVE', createdAt: '2026-01-01', diagnosedOn: null, resolvedOn: null, description: null, ...o });

test('a date is as exact as she gave it', () => {
  assert.deepEqual(partsOf(on('2021', 'YEAR')), { y: 2021, m: 0 });
  assert.deepEqual(partsOf(on('2021-08', 'MONTH')), { y: 2021, m: 8 });
  assert.deepEqual(partsOf(on('2021-08-14', 'DAY')), { y: 2021, m: 8 });
  assert.equal(partsOf(on(null, 'UNKNOWN')), null);
  assert.equal(partsOf(null), null);
});
test('the years reach back to her first one, five at least, and none sits under "Now"', () => {
  assert.equal(scaleOf([], T).ticks[0].y, 2022);
  const far = scaleOf([cond({ diagnosedOn: on('1998', 'YEAR') })], T);
  assert.equal(far.ticks[0].y, 1998);
  assert.ok(far.ticks.length <= 4 && far.ticks.at(-1).x < 80);
});
test('ribbons: solid with a date, fading without, dashed while being checked, ending when over', () => {
  const s = scaleOf([cond({ diagnosedOn: on('2021-08', 'MONTH') })], T);
  assert.deepEqual([ribbon(cond({ diagnosedOn: on('2021-08', 'MONTH') }), s).look, ribbon(cond({}), s).look, ribbon(cond({ status: 'UNDER_INVESTIGATION' }), s).look], ['', 'fade', 'chk']);
  assert.equal(ribbon(cond({ diagnosedOn: on('2021-08', 'MONTH') }), s).full, 'PCOS. Have it now, since August 2021');
  const over = ribbon(cond({ status: 'RESOLVED', diagnosedOn: on('2022', 'YEAR'), resolvedOn: on('2023-05', 'MONTH') }), s);
  assert.equal(over.said, '2022 to 2023');
  assert.ok(over.width > 3 && over.left + over.width < 100);
  assert.ok(ribbon(cond({ diagnosedOn: on('2026-12', 'MONTH') }), s).left <= 96);
});
test('adding sends her words, the term only when she chose it, and no date while it is being checked', () => {
  assert.deepEqual(newBody({ ...freshForm(KINDS[1]), sure: 'ACTIVE', w: 'P', y: '2022', m: 5 }, T).body, { name: 'Endometriosis', termCode: 'ENDOMETRIOSIS', status: 'ACTIVE', diagnosedOn: on('2022-05', 'MONTH') });
  assert.deepEqual(newBody({ ...freshForm(KINDS[1]), own: ' Crohn’s ', sure: 'UNDER_INVESTIGATION', w: 'P', y: 'x' }, T).body, { name: 'Crohn’s', status: 'UNDER_INVESTIGATION' });
  assert.deepEqual(newBody({ ...freshForm(KINDS[0]), sure: 'ACTIVE' }, T).body, { name: 'PCOS', termCode: 'PCOS', status: 'ACTIVE' });
});
test('a wrong or later date is refused in words', () => {
  const f = { ...freshForm(KINDS[0]), sure: 'ACTIVE', w: 'P' };
  assert.match(newBody({ ...f, y: '21' }, T).error, /four numbers/);
  assert.match(newBody({ ...f, y: '2027' }, T).error, /still to come/);
  assert.ok(newBody({ ...f, y: '2026', m: 12 }, T).body);
  assert.match(newBody({ ...f, y: '2026', m: 12 }, '2026-11-30').error, /still to come/);
});
test('the same one twice is noticed, by term or by words', () => {
  const list = [cond({ name: 'my pcos' }), cond({ id: 'b', name: 'Asthma', termCode: null })];
  assert.equal(already(freshForm(KINDS[0]), list).id, 'a');
  assert.equal(already({ ...freshForm(), own: 'asthma ' }, list).id, 'b');
  assert.equal(already(freshForm(KINDS[2]), list), null);
});
test('changing sends only what changed, and Undo sends it back', () => {
  const c = cond({ diagnosedOn: on('2021-08-14', 'DAY'), description: 'x' }), f = formOf(c);
  assert.deepEqual(changeBody(c, f, T).body, {});
  const over = changeBody(c, { ...f, status: 'RESOLVED' }, T).body;
  assert.deepEqual(over, { status: 'RESOLVED', resolvedOn: on('2026-12', 'MONTH') });
  assert.deepEqual(backBody(c, over), { status: 'ACTIVE', resolvedOn: null });
  const moved = changeBody(c, { ...f, m: 9, note: '' }, T).body;
  assert.deepEqual(moved, { diagnosedOn: on('2021-09', 'MONTH'), description: null });
  assert.deepEqual(backBody(c, moved), { diagnosedOn: on('2021-08-14', 'DAY'), description: 'x' });
  assert.deepEqual(changeBody(cond({ status: 'RESOLVED', resolvedOn: on('2024', 'YEAR') }), { ...formOf(cond({})), status: 'ACTIVE' }, T).body, { status: 'ACTIVE', resolvedOn: null });
});
test('order, words and spaces', () => {
  assert.deepEqual(inOrder([cond({ id: '1', status: 'UNDER_INVESTIGATION' }), cond({ id: '2', status: 'RESOLVED' }), cond({ id: '3' })]).map((c) => c.id), ['3', '1']);
  assert.equal(kindsFor('MENOPAUSE')[0].code, 'PERIMENOPAUSE_MENOPAUSE');
  assert.equal(kindsFor('PREGNANT').length, 7);
  assert.deepEqual([lower('Thyroid condition'), lower('PCOS'), lower('Crohn’s disease')], ['thyroid condition', 'PCOS', 'Crohn’s disease']);
  assert.equal(tellOf(cond({ status: 'UNDER_INVESTIGATION' })), 'Being checked.');
  assert.equal(holdWords({ sections: [{ section: 'symptoms', total: 37, undated: 1 }, { section: 'laboratory', total: 0, undated: 0 }, { section: 'medications', total: 1, undated: 0 }] }), '38 symptoms and your medicines');
  assert.equal(holdWords({ sections: [{ section: 'symptoms', total: 8, undated: 0 }, { section: 'periods', total: 10, undated: 0 }] }), '8 symptoms and your periods');
  assert.equal(spaceOf(cond({}), [{ key: 'pcos', availability: 'PLANNED' }]), null);
  assert.equal(spaceOf(cond({ termCode: null }), [{ key: 'pcos', availability: 'AVAILABLE' }]), null);
});
