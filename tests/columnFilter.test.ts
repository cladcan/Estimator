import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeCols, parseAmount, passes, type ColValues } from '../src/lib/columnFilter';

const proj: ColValues = { signed: '2026-03-04', start: '2026-04-01', closed: null, price: 50000, budget: 40000, actual: 30000, spent: 75, left: 10000 };
const est: ColValues = { signed: null, start: null, closed: null, price: 20000, budget: 15000, actual: null, spent: null, left: null };

test('amounts as typed', () => {
  assert.equal(parseAmount('12,500'), 12500);
  assert.equal(parseAmount('$12,500'), 12500);
  assert.equal(parseAmount('12.5k'), 12500);
  assert.equal(parseAmount('-2000'), -2000);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
});

test('no filters pass everything', () => {
  assert.ok(passes(proj, {}));
  assert.ok(passes(est, { price: { from: '', to: '' } }));
  assert.deepEqual(activeCols({ price: { from: '', to: '' }, left: { from: '0', to: '' } }), ['left']);
});

test('date ranges are inclusive and drop jobs with no date', () => {
  assert.ok(passes(proj, { signed: { from: '2026-03-04', to: '2026-03-04' } }));
  assert.ok(!passes(proj, { signed: { from: '2026-03-05', to: '' } }));
  assert.ok(!passes(proj, { start: { from: '', to: '2026-03-31' } }));
  assert.ok(!passes(proj, { closed: { from: '2026-01-01', to: '' } }));
  assert.ok(!passes(est, { signed: { from: '2026-01-01', to: '' } }));
});

test('amount ranges', () => {
  assert.ok(passes(proj, { price: { from: '50k', to: '' } }));
  assert.ok(!passes(proj, { price: { from: '', to: '49,999' } }));
  assert.ok(passes(est, { price: { from: '10000', to: '25000' }, budget: { from: '', to: '15000' } }));
  assert.ok(!passes(est, { actual: { from: '0', to: '' } }));
  assert.ok(passes(proj, { spent: { from: '70', to: '80%' } }));
  assert.ok(!passes(proj, { left: { from: '', to: '0' } }), 'over budget only');
  assert.ok(passes({ ...proj, left: -500 }, { left: { from: '', to: '0' } }));
});
