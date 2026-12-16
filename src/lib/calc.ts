// The estimating maths. Pure functions, no database access.
import type { Cost, Job, Line, Section, Settings, ChangeOrder } from './types';

export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const z = (v: unknown) => num(v) ?? 0;

/** Evaluate a typed number that may be a simple sum like "10+5" or "12*3.5". Returns null for blank. */
export function evalExpr(s: string): number | null {
  const t = s.replace(/[\s,$]/g, '');
  if (!t) return null;
  if (!/^[-+*/().\d]+$/.test(t)) return null;
  let i = 0;
  const peek = () => t[i];
  const factor = (): number => {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    if (peek() === '(') { i++; const v = expr(); if (peek() === ')') i++; return v; }
    const m = /^\d*\.?\d+|^\d+\./.exec(t.slice(i)); if (!m) throw new Error('bad');
    i += m[0].length; return parseFloat(m[0]);
  };
  const term = (): number => { let v = factor(); while (peek() === '*' || peek() === '/') { const op = t[i++]; const w = factor(); v = op === '*' ? v * w : v / w; } return v; };
  const expr = (): number => { let v = term(); while (peek() === '+' || peek() === '-') { const op = t[i++]; const w = term(); v = op === '+' ? v + w : v - w; } return v; };
  try { const v = expr(); return i === t.length && Number.isFinite(v) ? v : null; } catch { return null; }
}

export const kindOf = (s: Pick<Section, 'lib'>) => (s.lib || '').toLowerCase();
export const isSubtrade = (s: Section, st: Settings) => st.no_markup_kinds.includes(kindOf(s));
export const isFinishedFace = (s: Section, st: Settings) => s.fin || st.finished_face_kinds.includes(kindOf(s)) || /^acm/i.test(s.name);

/** A line's markup flag after defaults: line → section → kind default. */
export function lineMk(l: Line, s: Section, st: Settings): 'Y' | 'N' {
  if (isSubtrade(s, st)) return 'N';
  if (l.mk) return l.mk;
  if (s.mk) return s.mk;
  return st.markup_default_kinds.includes(kindOf(s)) ? 'Y' : 'N';
}

export type Side = 'est' | 'act';
export type LineCalc = { qty: number | null; rate: number | null; amount: number; qtyAuto: boolean; rateAuto: boolean; sheetArea?: number };

/** Is a line part of the live estimate (not project-only, not a phase copy, not a change-order line)? */
export const inEstimate = (l: Line, s: Section) => l.kind === 'item' && !l.proj_only && !l.of_line && !l.co_id && !s.proj_only && !s.co_id;

/**
 * Calculate every item line of one section, on the estimate side or the actual side.
 * Role-linked lines (sheets, fab, cut & bend, wastage, WSIB) fill blanks from the other lines.
 */
export function calcSection(sec: Section, lines: Line[], all: { sections: Section[]; lines: Line[]; costs: Cost[] }, side: Side, st: Settings): Map<string, LineCalc> {
  const out = new Map<string, LineCalc>();
  const items = lines.filter(l => l.kind === 'item' && l.section_id === sec.id && !l.phase_id);
  const typedQ = (l: Line) => num(side === 'est' ? l.est_qty : l.act_qty);
  const typedR = (l: Line) => num(side === 'est' ? l.est_rate : l.act_rate);
  const costsFor = (l: Line) => all.costs.filter(c => c.line_id === l.id);
  const costQty = (l: Line) => side === 'act' ? costsFor(l).reduce((a, c) => a + z(c.qty), 0) : 0;
  const costAmt = (l: Line) => side === 'act' ? costsFor(l).reduce((a, c) => a + z(c.amount), 0) : 0;

  const byRole = (r: string) => items.find(l => l.role === r);
  const sheets = byRole('sheets'), fab = byRole('fab'), cb = byRole('cutbend');
  const sheetArea = sheets ? z(typedQ(sheets)) * z(sec.sheet_sqft) : 0;
  const fabRate = fab ? typedR(fab) : null;
  const effQty = (l?: Line) => (l ? z(typedQ(l)) + costQty(l) : 0);

  for (const l of items) {
    let q = typedQ(l), rt = typedR(l), qAuto = false, rAuto = false, amount: number;
    if (l.role === 'sheets') { out.set(l.id, { qty: q, rate: rt, amount: 0, qtyAuto: false, rateAuto: false, sheetArea }); continue; }
    if (l.role === 'cutbend' && rt === null && fabRate !== null) { rt = Math.max(0, fabRate - st.cut_bend_offset); rAuto = true; }
    if (l.role === 'wastage' && q === null && sheets) { q = Math.max(0, sheetArea - effQty(fab) - effQty(cb)); qAuto = true; }
    if (l.role === 'wsib') {
      if (q === null) { q = st.wsib_pct; qAuto = true; }
      if (rt === null) { rt = wsibBase(sec, all, side, st); rAuto = true; }
      amount = r2(z(q) / 100 * z(rt));
    } else amount = r2(z(q) * z(rt));
    if (side === 'act') amount = r2(amount + costAmt(l));
    out.set(l.id, { qty: q, rate: rt, amount, qtyAuto: qAuto, rateAuto: rAuto });
  }
  return out;
}

/** WSIB base: Labour lines in this section + every line in PM and shop-drawing sections. */
export function wsibBase(sec: Section, all: { sections: Section[]; lines: Line[]; costs: Cost[] }, side: Side, st: Settings): number {
  const amt = (l: Line) => {
    const q = z(side === 'est' ? l.est_qty : l.act_qty), r = z(side === 'est' ? l.est_rate : l.act_rate);
    return q * r + (side === 'act' ? all.costs.filter(c => c.line_id === l.id).reduce((a, c) => a + z(c.amount), 0) : 0);
  };
  const ok = (l: Line, s: Section) => l.kind === 'item' && !l.proj_only && !l.co_id && !l.phase_id && !s.proj_only && !s.co_id && !s.proj_off && l.role !== 'wsib';
  let base = 0;
  for (const l of all.lines) {
    const s = all.sections.find(x => x.id === l.section_id); if (!s || !ok(l, s)) continue;
    if (s.id === sec.id && l.type === 'Labour') base += amt(l);
    else if (s.id !== sec.id && st.wsib_base_kinds.includes(kindOf(s))) base += amt(l);
  }
  return r2(base);
}

/** Job area for $/SF: finished-face sections + extra areas, adjusted by the override. */
export function jobArea(job: Pick<Job, 'pr'>, sections: Section[], st: Settings): { auto: number; area: number } {
  const auto = sections.filter(s => !s.proj_off && !s.proj_only && !s.co_id && isFinishedFace(s, st)).reduce((a, s) => a + z(s.area), 0)
    + (job.pr.x || []).reduce((a, x) => a + z(x.sf), 0);
  const o = (job.pr.sf ?? '').toString().trim();
  if (!o) return { auto, area: auto };
  if (/^[+-]/.test(o)) return { auto, area: auto + z(evalExpr(o)) };
  return { auto, area: z(evalExpr(o)) };
}

export const taxRate = (job: Pick<Job, 'tax'>, st: Settings) => (job.tax !== null && job.tax !== undefined && job.tax >= 0 && job.tax < 1 ? job.tax : st.tax_pct / 100);

/**
 * Split a typed cost into the pre-tax amount (what counts as actual cost) and the tax.
 * When taxIn is true, qty × rate is the tax-included total from the receipt.
 */
export function costSplit(qty: unknown, rate: unknown, taxIn: boolean, taxPct: number): { amount: number; tax: number } {
  const gross = r2(z(qty) * z(rate));
  if (!taxIn || !(taxPct > 0)) return { amount: gross, tax: 0 };
  const amount = r2(gross / (1 + taxPct / 100));
  return { amount, tax: r2(gross - amount) };
}

export type Pricing = { A: number; B: number; P: number; FM: number; U: number; T: number; C: number; S0: number; D: number; Q: number; area: number; autoArea: number; m: number; t: number; c: number; d: number };

/** The pricing panel. Uses estimate amounts (est side) of estimate lines. */
export function pricing(job: Job, sections: Section[], lines: Line[], estCalc: Map<string, LineCalc>, st: Settings): Pricing {
  let A = 0, B = 0, FM = 0;
  for (const s of sections) {
    if (s.proj_only || s.co_id) continue;
    let secSum = 0;
    for (const l of lines) {
      if (l.section_id !== s.id || !inEstimate(l, s)) continue;
      const a = estCalc.get(l.id)?.amount ?? z(l.est_amount);
      secSum += a;
      if (lineMk(l, s, st) === 'Y') A += a; else B += a;
    }
    if (s.fmk) FM += s.fmkm === 'pct' ? secSum * z(s.fmk) / 100 : z(s.fmk);
  }
  const pr = job.pr || {};
  const m = num(pr.m) ?? st.markup_pct, t = num(pr.t) ?? st.contingency_pct, c = num(pr.c) ?? z(st.commission_pct), d = z(pr.d);
  const P = A + B;
  const U = A * m / 100 + FM;
  const T = P * t / 100;
  const C = pr.cm === 'amt' ? c : P * c / 100;
  const S0 = P + U + T + C;
  const D = Math.min(Math.max(pr.dm === 'amt' ? d : S0 * d / 100, 0), S0);
  const Q = S0 - D;
  const { auto, area } = jobArea(job, sections, st);
  return { A: r2(A), B: r2(B), P: r2(P), FM: r2(FM), U: r2(U), T: r2(T), C: r2(C), S0: r2(S0), D: r2(D), Q: r2(Q), area, autoArea: auto, m, t, c, d };
}

/** Issued change orders only. */
export const issuedCOs = (cos: ChangeOrder[]) => cos.filter(c => c.issued);
export const coLabel = (cos: ChangeOrder[], id: string | null) => { const i = [...cos].sort((a, b) => a.opened_at.localeCompare(b.opened_at)).findIndex(c => c.id === id); return i >= 0 ? `CO ${i + 1}` : ''; };

/**
 * One change order's numbers: its cost (the budget of its lines, negative lines are removed scope),
 * the actual spent on it, and a suggested client price priced like the estimate:
 * the job's markup % on markup lines, then contingency and a % commission on the cost.
 */
export function coSummary(coId: string, sections: Section[], lines: Line[], act: Map<string, LineCalc>, job: Pick<Job, 'pr'>, st: Settings) {
  let cost = 0, A = 0, actual = 0, count = 0;
  for (const l of lines) {
    const s = sections.find(x => x.id === l.section_id);
    if (!s || l.kind !== 'item' || (l.co_id || s.co_id) !== coId) continue;
    actual += act.get(l.id)?.amount ?? 0;
    if (l.of_line) continue;
    const b = z(l.budget); count++;
    cost += b; if (lineMk(l, s, st) === 'Y') A += b;
  }
  const pr = job.pr || {};
  const m = num(pr.m) ?? st.markup_pct, t = num(pr.t) ?? st.contingency_pct, c = pr.cm === 'amt' ? 0 : num(pr.c) ?? z(st.commission_pct);
  const suggested = cost + A * m / 100 + cost * t / 100 + cost * c / 100;
  return { cost: r2(cost), actual: r2(actual), markupBase: r2(A), suggested: r2(suggested), lines: count };
}

/** Does a line count in project totals (not on an unissued change order)? */
export function countsInProject(l: Line, s: Section, cos: ChangeOrder[]) {
  const coId = l.co_id || s.co_id;
  return !coId || !!cos.find(c => c.id === coId)?.issued;
}

export const money = (v: number, dec = 2) => (Number.isFinite(v) ? v : 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: dec, maximumFractionDigits: dec });
export const fmtN = (v: number | null | undefined, dec = 2) => (v === null || v === undefined ? '' : Number(v.toFixed(dec)).toLocaleString('en-CA', { maximumFractionDigits: dec }));
export const newId = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// ───── Installer WSIB clearance ─────
/** Where an installer's WSIB certificate stands on a given day (YYYY-MM-DD): none on file, expired, expiring within `soon` days, or valid. */
export type WsibState = 'none' | 'expired' | 'soon' | 'ok';
export function wsibStatus(expiry: string | null | undefined, today = new Date().toISOString().slice(0, 10), soon = 30): { state: WsibState; days: number | null } {
  if (!expiry) return { state: 'none', days: null };
  const days = Math.round((Date.parse(expiry + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  if (!Number.isFinite(days)) return { state: 'none', days: null };
  return { state: days < 0 ? 'expired' : days <= soon ? 'soon' : 'ok', days };
}

// ───── Money in and out: client payments, the agreed cash split, holdback, installers ─────

/** The HST part of an amount that includes HST, at rate (a fraction like 0.13). */
export const hstOf = (gross: unknown, rate: number) => (rate > 0 ? r2(z(gross) * rate / (1 + rate)) : 0);

type PayLike = { amount: number | null; hst?: number | null; method: string; kind?: string };

/** The part of a job's price (before HST) agreed in cash: the whole price when it is all cash. */
export const cashPartOf = (job: { cash_all?: boolean | null; cash_agreed?: number | null }, contract: number) => (job.cash_all ? contract : z(job.cash_agreed));

/** Cash carries no HST: the HST part of a payment, zero when it was paid in cash. */
export const payHst = (p: { hst?: number | null; method?: string | null }) => (p.method === 'cash' ? 0 : z(p.hst));
/** The HST part to store for a payment of gross, by method: none in cash, else worked out at rate. */
export const hstForMethod = (gross: unknown, method: string | null | undefined, rate: number) => (method === 'cash' ? 0 : hstOf(gross, rate));

/**
 * Where a project stands with the client.
 * contract is the price before HST (contract + issued client change orders). Cash carries no HST:
 * a cash payment counts in full against the price, any other payment counts less its HST part.
 * cashAgreed is the part of the price, before HST, the client agreed to pay in cash (no HST on it).
 * What is still owing is the price not yet covered, with HST added to the part not expected in cash.
 * Holdback is held on what the job comes to and comes back as payments of kind 'holdback'.
 */
export function clientBalance(contract: number, cashAgreed: number | null | undefined, rate: number, holdbackPct: number | null | undefined, payments: PayLike[]) {
  const pre = Math.max(0, z(contract));
  const cashPre = Math.min(pre, Math.max(0, z(cashAgreed)));
  const sum = (ps: PayLike[], f: (p: PayLike) => number) => r2(ps.reduce((a, p) => a + f(p), 0));
  const cash = payments.filter(p => p.method === 'cash'), other = payments.filter(p => p.method !== 'cash');
  const received = sum(payments, p => z(p.amount)), receivedCash = sum(cash, p => z(p.amount)), receivedOther = sum(other, p => z(p.amount));
  const hstCollected = sum(payments, payHst);
  const leftPre = r2(pre - (received - hstCollected));
  const cashLeft = r2(cashPre - receivedCash);
  const cashDue = leftPre > 0 ? Math.min(Math.max(0, cashLeft), leftPre) : 0;
  const otherLeft = leftPre > 0 ? r2((leftPre - cashDue) * (1 + rate)) : 0;
  const owing = leftPre > 0 ? r2(cashDue + otherLeft) : leftPre;
  const total = r2(received + owing);
  const hstTotal = r2(hstCollected + (leftPre > 0 ? (leftPre - cashDue) * rate : 0));
  const holdback = r2(total * Math.max(0, z(holdbackPct)) / 100);
  const holdbackReleased = sum(payments.filter(p => p.kind === 'holdback'), p => z(p.amount));
  const holdbackHeld = r2(Math.max(0, holdback - holdbackReleased));
  return {
    /** What the job comes to: received so far plus what is still owing. */
    total, hstTotal,
    /** The price split as agreed: the cash part (no HST) and the rest with HST. */
    cashTotal: r2(cashPre), otherTotal: r2((pre - cashPre) * (1 + rate)),
    received, receivedCash, receivedOther, hstCollected,
    /** Price before HST not yet covered by payments. */
    leftPre,
    cashLeft, otherLeft,
    owing, holdback, holdbackReleased, holdbackHeld,
    /** What the client owes now, leaving out holdback they are still allowed to keep. */
    dueNow: r2(Math.max(0, owing - holdbackHeld)),
  };
}

/** The cash part of an agreed amount: a percentage of it when agreed_cash_pct is set, else the dollar amount typed. */
export const cashOfAgreed = (agreed: unknown, cash: number | null | undefined, pct: number | null | undefined) =>
  pct != null && Number.isFinite(Number(pct)) ? r2(z(agreed) * Number(pct) / 100) : z(cash);

/**
 * What an installer's agreed amount comes to with HST.
 * agreed is the whole amount agreed; agreed_cash is the part of it to be paid in cash (all of it when cash_all),
 * or agreed_cash_pct percent of it when the cash part was agreed as a percentage,
 * which never carries HST.
 * HST applies to the rest only when the installer charges it (has an HST #). The rest is taken as before HST
 * and HST is added at rate, unless agreed_tax_in says the agreed amount already includes HST on the rest.
 */
export function installerAgreed(ins: { agreed: number | null | undefined; agreed_cash?: number | null; agreed_cash_pct?: number | null; cash_all?: boolean | null; agreed_tax_in?: boolean | null; hst_no?: string | null }, rate: number) {
  const typed = z(ins.agreed), charges = !!(ins.hst_no && ins.hst_no.trim()) && rate > 0;
  const cash = r2(Math.min(Math.max(0, ins.cash_all ? typed : cashOfAgreed(typed, ins.agreed_cash, ins.agreed_cash_pct)), Math.max(0, typed)));
  const rest = r2(typed - cash);
  if (!charges) return { typed, cash, pre: typed, hst: 0, owed: typed, charges };
  if (ins.agreed_tax_in) { const hst = hstOf(rest, rate); return { typed, cash, pre: r2(typed - hst), hst, owed: typed, charges }; }
  const hst = r2(rest * rate);
  return { typed, cash, pre: typed, hst, owed: r2(typed + hst), charges };
}

/**
 * Where a job stands with one installer. Payments count against the agreed amount before HST
 * (cash in full, others less their HST part). Of what is left, the cash part still due has no HST;
 * the rest gets HST added if the installer charges it.
 */
export function installerBalance(ag: { pre: number; owed: number; charges: boolean; cash?: number }, payments: PayLike[], rate: number) {
  const paid = r2(payments.reduce((a, p) => a + z(p.amount), 0));
  const paidCash = r2(payments.filter(p => p.method === 'cash').reduce((a, p) => a + z(p.amount), 0));
  const hst = r2(payments.reduce((a, p) => a + payHst(p), 0));
  const leftPre = r2(ag.pre - (paid - hst));
  const cashLeft = r2(z(ag.cash) - paidCash);
  const cashDue = leftPre > 0 ? Math.min(Math.max(0, cashLeft), leftPre) : 0;
  const otherLeft = leftPre > 0 ? r2((leftPre - cashDue) * (ag.charges ? 1 + rate : 1)) : 0;
  const left = leftPre > 0 ? r2(cashDue + otherLeft) : leftPre;
  return { agreed: ag.owed, paid, paidCash, hst, left, cashLeft: r2(cashDue), otherLeft };
}

/** Quote a value for a CSV cell. */
export const csvCell = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\r\n');

/**
 * Money paid out for a job that is not already in its cost entries, before HST:
 *  - every payment to an installer (amount less its HST part);
 *  - every received invoice marked paid that is not matched to a cost entry, the design cost or an installer.
 * Payments to installers are only tracked, not counted, when the job already has install labour entered on its
 * lines (installLabour > 0): that labour is the installation cost. installersPaid is what was paid either way.
 * Together with the cost entries (and line actuals) and the design cost, this is the job's actual cost.
 * Matched invoices are left out: what they match is counted already.
 */
type InvLike = { direction: string; status: string; amount: number | null; cost_id: string | null; for_design: boolean | null; installer_id: string | null };
export const countsFromInvoice = (i: InvLike) => i.direction === 'received' && i.status === 'paid' && !i.cost_id && !i.for_design && !i.installer_id;
export function paidOutside(instPays: { amount: number | null; hst?: number | null; method?: string | null }[], invoices: InvLike[], installLabour = 0) {
  const installersPaid = r2(instPays.reduce((a, p) => a + z(p.amount) - payHst(p), 0));
  const installers = installLabour > 0.005 ? 0 : installersPaid;
  const invs = r2(invoices.filter(countsFromInvoice).reduce((a, i) => a + z(i.amount), 0));
  return { installers, installersPaid, invoices: invs, total: r2(installers + invs) };
}
