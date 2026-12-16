export type Role = 'owner' | 'editor' | 'viewer';
export type Area = 'jobs' | 'catalogue' | 'library';
export type Level = 'edit' | 'view' | 'none';
export type Access = Record<Area, Level>;
export const AREAS: { id: Area; label: string }[] = [{ id: 'jobs', label: 'Jobs' }, { id: 'catalogue', label: 'Catalogue' }, { id: 'library', label: 'Library' }];
export const LEVELS: { id: Level; label: string }[] = [{ id: 'edit', label: 'Can edit' }, { id: 'view', label: 'View only' }, { id: 'none', label: 'No access' }];
/** What a member can do: admins (owner) get everything; otherwise their own access, falling back to the old role. */
export function accessOf(role: Role, access?: Partial<Access> | null): Access {
  const base: Level = role === 'owner' || role === 'editor' ? 'edit' : 'view';
  const out = {} as Access;
  for (const a of AREAS) out[a.id] = role === 'owner' ? 'edit' : (access?.[a.id] ?? base);
  return out;
}
export type LineType = 'Material' | 'Labour' | 'Delivery' | 'Access' | 'Overhead' | 'Other';
export const LINE_TYPES: LineType[] = ['Material', 'Labour', 'Delivery', 'Access', 'Overhead', 'Other'];
export type LineRole = 'fab' | 'cutbend' | 'sheets' | 'wastage' | 'wsib' | null;
export const LINE_ROLES: Exclude<LineRole, null>[] = ['fab', 'cutbend', 'sheets', 'wastage', 'wsib'];

export type Settings = {
  markup_pct: number; contingency_pct: number; commission_pct: number | null; wsib_pct: number; tax_pct: number;
  cut_bend_offset: number; quote_valid_days: number;
  markup_default_kinds: string[]; no_markup_kinds: string[]; finished_face_kinds: string[]; wsib_base_kinds: string[];
  wave_exclusions: string[]; wave_terms: string; monday_board_id: string | null; monday_columns: Record<string, string>;
  username_domain: string;
};
export const DEFAULT_SETTINGS: Settings = {
  markup_pct: 23, contingency_pct: 0, commission_pct: null, wsib_pct: 4, tax_pct: 13, cut_bend_offset: 1, quote_valid_days: 30,
  markup_default_kinds: ['install', 'installation', 'pm', 'shop', 'shop_drawings'], no_markup_kinds: ['subtrades'],
  finished_face_kinds: ['acm', 'siding', 'aluminum'], wsib_base_kinds: ['pm', 'shop', 'shop_drawings'],
  wave_exclusions: [], wave_terms: '', monday_board_id: null, monday_columns: {}, username_domain: 'hub.cladcan.ca',
};

export type PR = { m?: number | null; t?: number | null; c?: number | null; cm?: 'pct' | 'amt'; d?: number | null; dm?: 'pct' | 'amt'; sf?: string | null; x?: { name: string; sf: number }[] };
export type Wave = { customer?: string; date?: string; expiry?: string; notes?: string; groups?: Record<string, string> };

export type Job = {
  id: string; ref: string | null; name: string; client: string | null; estimate_no: string | null; scope: string;
  monday_id: string | null; monday_url: string | null; monday_contact_id: string | null; drive: string | null;
  contract: number; mode: 'estimation' | 'project'; pr: PR; wave: Wave; quoted: number; tax: number | null;
  started: string | null; started_by: string | null; approved_at: string | null; created_at: string; updated_at: string; updated_by: string | null;
  /** Part of the price (before HST) the client agreed to pay in cash. null/0 = none. */
  cash_agreed?: number | null;
  /** true = the whole price is agreed in cash, with no HST. */
  cash_all?: boolean | null;
  /** No longer used: cash never carries HST now (see clientBalance). Kept so old rows load. */
  cash_no_hst?: boolean | null;
  /** Holdback % the client keeps until it is released. null = no holdback. */
  holdback_pct?: number | null;
  /** Key dates kept for reporting: contract signed, real start on site, and end (work finished). */
  contract_signed?: string | null; start_date?: string | null; closed_date?: string | null;
  /** The project record: site and client contact. */
  site_address?: string | null; site_supervisor?: string | null; invoice_no?: string | null;
  /** Who designed the project; designer_external = true when the design was outsourced (in-house is the usual case). */
  designer?: string | null; designer_external?: boolean | null;
  /** What the designer (in-house or outsourced) is paid, before HST. Counted in the actual cost of a started job, not the budget. */
  design_fee?: number | null;
  client_phone?: string | null; client_email?: string | null; record_notes?: string | null;
};
export type ChangeOrder = { id: string; job_id: string; opened_at: string; issued: string | null; type: 'client' | 'internal' | null; price: number; note: string | null };
export type Section = {
  id: string; job_id: string; pos: number; name: string; lib: string | null; preset: string | null; area: number | null; sheet_sqft: number | null;
  mk: 'Y' | 'N' | null; fmk: number | null; fmkm: 'amt' | 'pct'; fin: boolean; ctext: string | null; wgrp: string | null; tier: string | null;
  proj_only: boolean; proj_off: boolean; co_id: string | null; act_override: number | null;
};
export type Phase = { id: string; section_id: string; job_id: string; name: string; pos: number };
export type Line = {
  id: string; job_id: string; section_id: string; kind: 'item' | 'todo'; pos: number; name: string; type: LineType; role: LineRole;
  est_qty: number | null; est_rate: number | null; est_amount: number; eff_qty: number | null; eff_rate: number | null;
  bud_qty: number | null; bud_rate: number | null; budget: number | null;
  act_qty: number | null; act_rate: number | null; act_amount: number; act_date: string | null; act_eff_qty: number | null; act_eff_rate: number | null;
  proj_amount: number; mk: 'Y' | 'N' | null; phase_id: string | null; of_line: string | null; proj_only: boolean; co_id: string | null;
  done: boolean; date: string | null; custom: boolean; cat_id: string | null; tier: string | null; unit: string | null; rate_note: string | null;
};
export type Cost = { id: string; job_id: string; line_id: string; section_id: string | null; type: string | null; pos: number; name: string; qty: number | null; rate: number | null; amount: number; date: string | null;
  /** true = qty × rate was typed as printed on the receipt, tax included; amount is then the pre-tax part. */
  tax_in: boolean;
  /** Tax paid on this cost, kept apart so actuals compare pre-tax against the pre-tax budget. */
  tax: number;
  /** How it was paid (cash, cheque, etransfer, card, account, other). null = not recorded. */
  method?: string | null };

export type LibItem = { name: string; type: LineType; role?: LineRole; rate?: number | null; qty?: number | null; unit?: string | null };
export type LibPreset = { id: string; name: string; items: LibItem[]; sheetSqft?: number | null; ctext?: string | null };
export type LibraryEntry = { id: string; name: string; pos: number; mk: 'Y' | 'N' | null; items: LibItem[]; sheet_sqft: number | null; ctext: string | null; wave_group: string | null; presets: LibPreset[] };

export type CatalogTier = { tier: string; price: number; source?: string };
export type Accessory = { catId?: string; name?: string; role?: string; qtyPer?: number; rate?: number; type?: LineType; unit?: string };
export type CatalogItem = {
  id: string; name: string; brand: string | null; supplier: string | null; category: string | null; sell_unit: string | null; use_unit: 'SF' | 'LF' | 'pc' | null;
  pack: { qty?: number; lenFt?: number; sf?: number }; tiers: CatalogTier[]; increase_pct: number | null; increase_from: string | null; accessories: Accessory[]; notes: string | null;
};
export type Lead = { id: string; name: string | null; client: string | null; phase: string | null; priority: string | null; owner: string | null; url: string | null; contact_id: string | null; drive: string | null; updated_at: string | null };

export const SCOPES: { id: string; label: string }[] = [
  { id: 'supply_install', label: 'Supply and install' },
  { id: 'supply', label: 'Supply only (products)' },
  { id: 'design_supply', label: 'Design and supply' },
  { id: 'install', label: 'Install only (client material)' },
  { id: 'design', label: 'Design only' },
];
export const INSTALL_KINDS = ['install', 'installation', 'access', 'subtrades'];

export type Attachment = {
  id: string; job_id: string; cost_id: string | null; path: string; name: string; mime: string | null; size: number | null;
  supplier: string | null; invoice_no: string | null; date: string | null; amount: number | null; note: string | null; source: string | null;
  created_at: string; created_by: string | null;
  /** Set when this file is the receipt for a client payment or an installer payment. */
  payment_id?: string | null; installer_payment_id?: string | null;
  /** A photo of the design cost payment (jobs.design_fee). */
  for_design?: boolean;
  /** Set when this file is a photo or PDF of an invoice in the invoice register. */
  invoice_id?: string | null;
};

export type PayMethod = 'cash' | 'cheque' | 'etransfer' | 'card' | 'other';
export const PAY_METHODS: { id: PayMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' }, { id: 'cheque', label: 'Cheque' }, { id: 'etransfer', label: 'E-transfer' }, { id: 'card', label: 'Card' }, { id: 'other', label: 'Other' },
];
/** Costs can also go on a supplier account. */
export const COST_METHODS: { id: string; label: string }[] = [...PAY_METHODS.slice(0, 4), { id: 'account', label: 'On account' }, PAY_METHODS[4]];
export type PayKind = 'deposit' | 'progress' | 'final' | 'change_order' | 'holdback' | 'other';
export const PAY_KINDS: { id: PayKind; label: string }[] = [
  { id: 'deposit', label: 'Deposit' }, { id: 'progress', label: 'Progress' }, { id: 'final', label: 'Final' },
  { id: 'change_order', label: 'Change order' }, { id: 'holdback', label: 'Holdback release' }, { id: 'other', label: 'Other' },
];
/** Money received from the client. amount includes HST; hst is the HST part of it. */
export type Payment = { id: string; job_id: string; date: string; amount: number; hst: number; method: PayMethod; kind: PayKind; ref: string | null; note: string | null; created_at?: string; created_by?: string | null;
  /** The invoice sent to the client that this payment pays. */
  invoice_id?: string | null };
export type Installer = {
  id: string; job_id: string; pos: number; name: string; company: string | null; phone: string | null; email: string | null;
  hst_no: string | null; wsib: string | null; agreed: number | null; agreed_cash?: number | null; cash_all?: boolean | null; agreed_tax_in: boolean; basis: string | null;
  /** The cash part as a percentage of the agreed amount, when it was agreed that way (agreed_cash then follows it). */
  agreed_cash_pct?: number | null;
  /** The installer in the directory this job's installer was picked from. */
  profile_id?: string | null;
  start_date: string | null; end_date: string | null; note: string | null;
};
/** An installer in the directory: who they are and their WSIB clearance, kept once and picked on each job. */
export type InstallerProfile = {
  id: string; name: string; company: string | null; phone: string | null; email: string | null; address: string | null;
  /** What they do, e.g. ACM panels, siding, flashing. */
  expertise: string | null;
  hst_no: string | null; wsib_no: string | null; wsib_expiry: string | null;
  /** The current WSIB certificate (photo or PDF) in the private "invoices" bucket, under installers/<id>/. */
  wsib_path: string | null; wsib_name: string | null; wsib_mime: string | null;
  note: string | null; active: boolean; created_at?: string; created_by?: string | null;
};
/** Money paid to an installer. amount includes HST if they charged it; hst is that part. */
export type InstallerPayment = { id: string; job_id: string; installer_id: string; date: string; amount: number; hst: number; method: PayMethod; ref: string | null; note: string | null };

/** An invoice sent to the client or received from anyone the job pays. amount is before HST; total = amount + hst. */
export type InvoiceDir = 'sent' | 'received';
export type InvoiceKind = 'client' | 'supplier' | 'installer' | 'designer' | 'subtrade' | 'shipping' | 'other';
export const INVOICE_KINDS: { id: InvoiceKind; label: string }[] = [
  { id: 'supplier', label: 'Supplier' }, { id: 'installer', label: 'Installer' }, { id: 'designer', label: 'Designer' },
  { id: 'subtrade', label: 'Subtrade' }, { id: 'shipping', label: 'Shipping / delivery' }, { id: 'other', label: 'Other' },
];
/** The cost category a paid invoice counts under when it is not matched to a cost entry. */
export const INVOICE_CATEGORY: Record<InvoiceKind, LineType> = { client: 'Other', supplier: 'Material', installer: 'Labour', designer: 'Other', subtrade: 'Labour', shipping: 'Delivery', other: 'Other' };
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'cancelled';
export const INVOICE_STATUSES: { id: InvoiceStatus; label: string }[] = [
  { id: 'unpaid', label: 'Unpaid' }, { id: 'partial', label: 'Partly paid' }, { id: 'paid', label: 'Paid' }, { id: 'cancelled', label: 'Cancelled' },
];
export type Invoice = {
  id: string; job_id: string; direction: InvoiceDir; kind: InvoiceKind; party: string | null; installer_id: string | null;
  number: string | null; date: string | null; due_date: string | null; amount: number; hst: number;
  /** Received invoices: the part of amount paid in cash (no HST on it), or all of it when cash_all. */
  cash_part?: number | null; cash_all?: boolean | null;
  status: InvoiceStatus; paid_date: string | null;
  /** Where a received invoice is already counted in the actual cost: a cost entry, or the design cost. */
  cost_id: string | null; for_design: boolean; note: string | null; created_at?: string; created_by?: string | null;
};
