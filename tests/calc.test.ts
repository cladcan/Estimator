import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calcSection, pricing, evalExpr, jobArea, costSplit } from '../src/lib/calc';
import { DEFAULT_SETTINGS as st, type Line, type Section, type Job } from '../src/lib/types';

const S = (p: Partial<Section>): Section => ({ id: 's', job_id: 'j', pos: 0, name: 'x', lib: null, preset: null, area: null, sheet_sqft: null, mk: null, fmk: null, fmkm: 'amt', fin: false, ctext: null, wgrp: null, tier: null, proj_only: false, proj_off: false, co_id: null, act_override: null, ...p });
const L = (p: Partial<Line>): Line => ({ id: 'l', job_id: 'j', section_id: 's', kind: 'item', pos: 0, name: '', type: 'Material', role: null, est_qty: null, est_rate: null, est_amount: 0, eff_qty: null, eff_rate: null, bud_qty: null, bud_rate: null, budget: null, act_qty: null, act_rate: null, act_amount: 0, act_date: null, act_eff_qty: null, act_eff_rate: null, proj_amount: 0, mk: null, phase_id: null, of_line: null, proj_only: false, co_id: null, done: false, date: null, custom: false, cat_id: null, tier: null, unit: null, rate_note: null, ...p });

const acm = S({ id: 'acm', lib: 'acm', name: 'ACM panels', area: 400, sheet_sqft: 50 });
const inst = S({ id: 'inst', lib: 'install', name: 'Install' });
const pm = S({ id: 'pm', lib: 'pm', name: 'PM' });
const sub = S({ id: 'sub', lib: 'subtrades', name: 'Subtrades', mk: 'Y' });
const sections = [acm, inst, pm, sub];
const lines = [
  L({ id: 'sh', section_id: 'acm', role: 'sheets', est_qty: 10 }),
  L({ id: 'fab', section_id: 'acm', role: 'fab', est_qty: 300, est_rate: 20 }),
  L({ id: 'cb', section_id: 'acm', role: 'cutbend', est_qty: 100 }),
  L({ id: 'w', section_id: 'acm', role: 'wastage', est_rate: 5 }),
  L({ id: 'lab', section_id: 'inst', type: 'Labour', est_qty: 100, est_rate: 10 }),
  L({ id: 'ws', section_id: 'inst', type: 'Overhead', role: 'wsib' }),
  L({ id: 'pm1', section_id: 'pm', type: 'Labour', est_qty: 1, est_rate: 500 }),
  L({ id: 'sb', section_id: 'sub', est_qty: 1, est_rate: 2000 }),
];
const all = { sections, lines, costs: [] };

test('sheet maths', () => {
  const c = calcSection(acm, lines, all, 'est', st);
  assert.equal(c.get('sh')!.sheetArea, 500);
  assert.equal(c.get('sh')!.amount, 0);
  assert.equal(c.get('cb')!.rate, 19);
  assert.equal(c.get('cb')!.amount, 1900);
  assert.equal(c.get('w')!.qty, 100);
  assert.equal(c.get('w')!.amount, 500);
});
test('wastage clamps at 0', () => {
  const ls = lines.map(l => l.id === 'fab' ? { ...l, est_qty: 600 } : l);
  assert.equal(calcSection(acm, ls, { ...all, lines: ls }, 'est', st).get('w')!.qty, 0);
});
test('WSIB = 4% of install labour + PM', () => {
  const c = calcSection(inst, lines, all, 'est', st);
  assert.equal(c.get('ws')!.rate, 1500);
  assert.equal(c.get('ws')!.amount, 60);
});
test('pricing panel', () => {
  const est = new Map(); for (const s of sections) for (const [k, v] of calcSection(s, lines, all, 'est', st)) est.set(k, v);
  const job = { pr: { m: 23, t: 5, c: 2, cm: 'pct', d: 1000, dm: 'amt' }, tax: null } as unknown as Job;
  const p = pricing(job, sections, lines, est, st);
  // ACM 6000+1900+500 = 8400 (N), install 1000+60 (Y), pm 500 (Y), subtrades 2000 (forced N)
  assert.equal(p.A, 1560); assert.equal(p.B, 10400); assert.equal(p.P, 11960);
  assert.equal(p.U, 358.8); assert.equal(p.T, 598); assert.equal(p.C, 239.2);
  assert.equal(p.S0, 13156); assert.equal(p.D, 1000); assert.equal(p.Q, 12156);
  assert.equal(p.area, 400);
});
test('area override', () => {
  assert.equal(jobArea({ pr: { sf: '+50' } }, sections, st).area, 450);
  assert.equal(jobArea({ pr: { sf: '1000' } }, sections, st).area, 1000);
});
test('expressions', () => { assert.equal(evalExpr('10+5'), 15); assert.equal(evalExpr('2*(3+1)'), 8); assert.equal(evalExpr(''), null); assert.equal(evalExpr('abc'), null); });
test('cost tax split', () => {
  assert.deepEqual(costSplit(1, 113, true, 13), { amount: 100, tax: 13 });
  assert.deepEqual(costSplit(2, 56.5, true, 13), { amount: 100, tax: 13 });
  assert.deepEqual(costSplit(1, 113, false, 13), { amount: 113, tax: 0 });
  assert.deepEqual(costSplit(1, 113, true, 0), { amount: 113, tax: 0 });
  assert.deepEqual(costSplit(null, 50, true, 13), { amount: 0, tax: 0 });
  const s = costSplit(1, 99.99, true, 13); assert.equal(Math.round((s.amount + s.tax) * 100), 9999);
});

test('HST part of an amount that includes HST', async () => {
  const { hstOf } = await import('../src/lib/calc');
  assert.equal(hstOf(1130, 0.13), 130);
  assert.equal(hstOf(1000, 0), 0);
});

test('client balance: cash carries no HST, agreed cash part, holdback', async () => {
  const { clientBalance } = await import('../src/lib/calc');
  // $10,000 before HST, $4,000 of it agreed in cash, 10% holdback. A stale HST part on a cash payment is ignored.
  const b = clientBalance(10000, 4000, 0.13, 10, [
    { amount: 2000, hst: 260, method: 'cash', kind: 'deposit' },
    { amount: 3390, hst: 390, method: 'etransfer', kind: 'progress' },
  ]);
  assert.equal(b.cashTotal, 4000);
  assert.equal(b.otherTotal, 6780);
  assert.equal(b.received, 5390);
  assert.equal(b.receivedCash, 2000);
  assert.equal(b.hstCollected, 390);
  assert.equal(b.leftPre, 5000);
  assert.equal(b.cashLeft, 2000);
  assert.equal(b.otherLeft, 3390);
  assert.equal(b.owing, 5390);
  assert.equal(b.total, 10780);
  assert.equal(b.hstTotal, 780);
  assert.equal(b.holdback, 1078);
  assert.equal(b.dueNow, 4312);
  const done = clientBalance(10000, 4000, 0.13, null, [{ amount: 4000, hst: 0, method: 'cash', kind: 'deposit' }, { amount: 6780, hst: 780, method: 'cheque', kind: 'final' }]);
  assert.equal(done.owing, 0);
  assert.equal(done.total, 10780);
});

test('cash paid with no cash agreed: counts in full against the price', async () => {
  const { clientBalance } = await import('../src/lib/calc');
  // A job priced $30,579.65 before HST: deposit and its reversal, two cash payments, one cheque.
  const b = clientBalance(30579.65, null, 0.13, null, [
    { amount: 15255, hst: 1755, method: 'other', kind: 'deposit' },
    { amount: -15255, hst: -1755, method: 'other', kind: 'other' },
    { amount: 6800, hst: 782.30, method: 'cash', kind: 'progress' },
    { amount: 15255, hst: 1755, method: 'other', kind: 'progress' },
    { amount: 2300, hst: 264.60, method: 'cash', kind: 'progress' },
  ]);
  assert.equal(b.received, 24355);
  assert.equal(b.hstCollected, 1755);
  assert.equal(b.leftPre, 7979.65);
  assert.equal(b.owing, 9017);
  assert.equal(b.total, 33372);
  assert.equal(b.hstTotal, 2792.35);
});

test('cash agreed above the price is capped; no holdback', async () => {
  const { clientBalance } = await import('../src/lib/calc');
  const b = clientBalance(1000, 5000, 0.13, null, []);
  assert.equal(b.cashTotal, 1000);
  assert.equal(b.otherTotal, 0);
  assert.equal(b.holdback, 0);
  assert.equal(b.dueNow, 1000);
});

test('installer agreed amount: HST added unless it is included, none without an HST #, none on cash', async () => {
  const { installerAgreed, installerBalance } = await import('../src/lib/calc');
  // 700 agreed before HST, paid one cheque of 791: nothing left to pay.
  const a = installerAgreed({ agreed: 700, agreed_tax_in: false, hst_no: '12345 RT0001' }, 0.13);
  assert.deepEqual(a, { typed: 700, cash: 0, pre: 700, hst: 91, owed: 791, charges: true });
  assert.equal(installerBalance(a, [{ amount: 791, hst: 91, method: 'cheque' }], 0.13).left, 0);
  // Paid 700 in cash: no HST, also nothing left.
  assert.equal(installerBalance(a, [{ amount: 700, hst: 80.53, method: 'cash' }], 0.13).left, 0);
  // Half in cash, nothing else yet: 350 before HST left, 395.50 with HST.
  assert.deepEqual(installerBalance(a, [{ amount: 350, hst: 0, method: 'cash' }], 0.13), { agreed: 791, paid: 350, paidCash: 350, hst: 0, left: 395.5, cashLeft: 0, otherLeft: 395.5 });
  assert.deepEqual(installerAgreed({ agreed: 791, agreed_tax_in: true, hst_no: '12345' }, 0.13), { typed: 791, cash: 0, pre: 700, hst: 91, owed: 791, charges: true });
  const n = installerAgreed({ agreed: 700, agreed_tax_in: false, hst_no: null }, 0.13);
  assert.deepEqual(n, { typed: 700, cash: 0, pre: 700, hst: 0, owed: 700, charges: false });
  assert.equal(installerBalance(n, [{ amount: 500, hst: 0, method: 'cash' }], 0.13).left, 200);
  assert.equal(installerAgreed({ agreed: 700, agreed_tax_in: false, hst_no: '  ' }, 0.13).owed, 700);
});

test('installer agreement part cash, part with HST', async () => {
  const { installerAgreed, installerBalance } = await import('../src/lib/calc');
  // 1,000 agreed: 400 of it in cash, 600 + HST.
  const a = installerAgreed({ agreed: 1000, agreed_cash: 400, agreed_tax_in: false, hst_no: 'RT1' }, 0.13);
  assert.deepEqual(a, { typed: 1000, cash: 400, pre: 1000, hst: 78, owed: 1078, charges: true });
  assert.deepEqual(installerBalance(a, [], 0.13), { agreed: 1078, paid: 0, paidCash: 0, hst: 0, left: 1078, cashLeft: 400, otherLeft: 678 });
  assert.equal(installerBalance(a, [{ amount: 400, hst: 0, method: 'cash' }, { amount: 678, hst: 78, method: 'cheque' }], 0.13).left, 0);
  // Same deal typed with HST in: 400 cash + 678 incl. HST.
  const t = installerAgreed({ agreed: 1078, agreed_cash: 400, agreed_tax_in: true, hst_no: 'RT1' }, 0.13);
  assert.equal(t.pre, 1000); assert.equal(t.owed, 1078);
});

test('installer agreement with the cash part as a percentage', async () => {
  const { installerAgreed, installerBalance } = await import('../src/lib/calc');
  // 10,000 agreed, 30% of it in cash: 3,000 cash + 7,000 + 910 HST = 10,910.
  const a = installerAgreed({ agreed: 10000, agreed_cash_pct: 30, agreed_cash: 999, agreed_tax_in: false, hst_no: 'RT1' }, 0.13);
  assert.deepEqual(a, { typed: 10000, cash: 3000, pre: 10000, hst: 910, owed: 10910, charges: true });
  assert.deepEqual(installerBalance(a, [], 0.13), { agreed: 10910, paid: 0, paidCash: 0, hst: 0, left: 10910, cashLeft: 3000, otherLeft: 7910 });
  // Same deal as a dollar amount.
  assert.equal(installerAgreed({ agreed: 10000, agreed_cash: 3000, agreed_tax_in: false, hst_no: 'RT1' }, 0.13).owed, 10910);
});

test('WSIB certificate status by expiry date', async () => {
  const { wsibStatus } = await import('../src/lib/calc');
  assert.deepEqual(wsibStatus(null, '2026-12-16'), { state: 'none', days: null });
  assert.deepEqual(wsibStatus('2026-12-15', '2026-12-16'), { state: 'expired', days: -1 });
  assert.deepEqual(wsibStatus('2026-12-16', '2026-12-16'), { state: 'soon', days: 0 });
  assert.deepEqual(wsibStatus('2027-01-15', '2026-12-16'), { state: 'soon', days: 30 });
  assert.deepEqual(wsibStatus('2027-01-16', '2026-12-16'), { state: 'ok', days: 31 });
});

test('all-cash agreements: no HST anywhere', async () => {
  const { installerAgreed, installerBalance, clientBalance, cashPartOf } = await import('../src/lib/calc');
  const a = installerAgreed({ agreed: 700, cash_all: true, agreed_tax_in: false, hst_no: 'RT1' }, 0.13);
  assert.equal(a.owed, 700);
  assert.equal(installerBalance(a, [], 0.13).left, 700);
  const job = { cash_all: true, cash_agreed: null };
  const b = clientBalance(5000, cashPartOf(job, 5000), 0.13, null, [{ amount: 2000, hst: 0, method: 'cash' }]);
  assert.equal(b.owing, 3000);
  assert.equal(b.hstTotal, 0);
  assert.equal(cashPartOf({ cash_all: false, cash_agreed: 1200 }, 5000), 1200);
});

test('actual cost counts cash payments to installers in full', async () => {
  const { paidOutside } = await import('../src/lib/calc');
  assert.equal(paidOutside([{ amount: 791, hst: 91, method: 'cheque' }, { amount: 500, hst: 57.52, method: 'cash' }], []).installers, 1200);
  // Install labour already entered on the lines: the payments are tracked, not added to the cost.
  const o = paidOutside([{ amount: 3164, hst: 0, method: 'etransfer' }], [], 10100);
  assert.equal(o.installers, 0); assert.equal(o.installersPaid, 3164); assert.equal(o.total, 0);
});

test('CSV cells are quoted when needed', async () => {
  const { toCsv } = await import('../src/lib/calc');
  assert.equal(toCsv([['a', 'b,c', 'say "hi"', null, 5]]), 'a,"b,c","say ""hi""",,5');
});

test('change order cost and suggested price', async () => {
  const { coSummary } = await import('../src/lib/calc');
  const coSec = S({ id: 'cos', lib: 'install', name: 'Extra wall install', co_id: 'co1' });
  const ls = [
    L({ id: 'c1', section_id: 'cos', type: 'Labour', budget: 1000 }),
    L({ id: 'c2', section_id: 'acm', co_id: 'co1', budget: 500 }),
    L({ id: 'c3', section_id: 'acm', co_id: 'co1', budget: -200 }),
    L({ id: 'c4', section_id: 'acm', co_id: 'co2', budget: 999 }),
    L({ id: 'c5', section_id: 'acm', budget: 999 }),
  ];
  const s = coSummary('co1', [...sections, coSec], ls, new Map(), { pr: { m: 30, t: 0, c: 1 } }, st);
  assert.equal(s.cost, 1300);
  assert.equal(s.markupBase, 1000);
  // 1300 + 30% of 1000 + 1% of 1300
  assert.equal(s.suggested, 1613);
  assert.equal(s.lines, 3);
});

test('cash part agreed with no HST: only the rest carries HST', async () => {
  const { clientBalance } = await import('../src/lib/calc');
  const b = clientBalance(101000, 20000, 0.13, null, [{ amount: 20000, hst: 0, method: 'cash', kind: 'deposit' }]);
  assert.equal(b.cashTotal, 20000);
  assert.equal(b.otherTotal, 91530);
  assert.equal(b.total, 111530);
  assert.equal(b.hstTotal, 10530);
  assert.equal(b.cashLeft, 0);
  assert.equal(b.owing, 91530);
});
