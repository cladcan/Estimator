import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actualEntries, beforeMonth, budgets, byEnd, inMonth, liveLines, monthEnd, monthList, shiftMonth, sumWhere, type ActLine } from '../src/lib/monthly';

const line = (o: Partial<ActLine>): ActLine => ({ id: 'l', job_id: 'j', section_id: 's', kind: 'item', type: 'Material', act_amount: 0, act_date: null, of_line: null, proj_only: false, budget: null, co_id: null, ...o });

test('month edges', () => {
  assert.equal(monthEnd('2026-02'), '2026-02-28');
  assert.equal(monthEnd('2028-02'), '2028-02-29');
  assert.ok(inMonth('2026-11-30T23:00:00Z', '2026-11'));
  assert.ok(!inMonth('2026-12-01', '2026-11'));
  assert.ok(byEnd('2026-11-30', '2026-11') && !byEnd('2026-12-01', '2026-11'));
  assert.ok(beforeMonth('2026-10-31', '2026-11') && !beforeMonth('2026-11-01', '2026-11'));
  assert.ok(!inMonth(null, '2026-11') && !byEnd(null, '2026-11'));
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('month list runs from the first month to now, newest first', () => {
  assert.deepEqual(monthList('2026-10-15T00:00:00Z', new Date(2026, 11, 4)), ['2026-12', '2026-11', '2026-10']);
  assert.deepEqual(monthList(null, new Date(2026, 11, 4)), ['2026-12']);
});

test('live lines skip to-dos and unissued change orders, like the views', () => {
  const lines = [line({ id: 'a' }), line({ id: 'b', kind: 'todo' }), line({ id: 'c', co_id: 'open' }), line({ id: 'd', section_id: 's2' }), line({ id: 'e', co_id: 'done' })];
  const live = liveLines(lines, [{ id: 's', co_id: null }, { id: 's2', co_id: 'open' }], [{ id: 'open', issued: null }, { id: 'done', issued: '2026-11-02' }]);
  assert.deepEqual(live.map(l => l.id), ['a', 'e']);
});

test('actuals are dated by line and by cost; budgets skip copies and not-in-budget lines', () => {
  const live = [line({ id: 'a', act_amount: 100, act_date: '2026-11-03', budget: 500 }), line({ id: 'b', type: 'Labour', act_amount: 50, budget: 200 }),
    line({ id: 'c', budget: 999, proj_only: true }), line({ id: 'x', job_id: 'est', act_amount: 7, act_date: '2026-11-03' })];
  const es = actualEntries(live, [{ line_id: 'a', amount: 40, date: '2026-10-20' }, { line_id: 'b', amount: 10, date: '2026-11-09' }], new Set(['j']));
  assert.equal(sumWhere(es, e => inMonth(e.date, '2026-11')), 110);
  assert.equal(sumWhere(es, e => byEnd(e.date, '2026-10')), 40);
  assert.equal(sumWhere(es, e => !e.date), 50);
  assert.equal(sumWhere(es, () => true), 200); // same as proj_amount totals: 100+40 + 50+10
  const b = budgets(live);
  assert.equal(b.job.get('j'), 700);
  assert.equal(b.type.get('j')!.get('Labour'), 200);
});
