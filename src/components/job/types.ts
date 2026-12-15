import type { ReactNode } from 'react';
import type { useJob, JobData } from '@/hooks/useJob';
import type { ChangeOrder, Section, Settings } from '@/lib/types';
import type { Photos } from '@/hooks/useMoney';
type H = ReturnType<typeof useJob>;
export type JobView = {
  d: JobData; calc: NonNullable<H['calc']>; api: H['api']; st: Settings; editable: boolean; mode: 'estimation' | 'project';
  tx: (v: number) => number; openCO: ChangeOrder | null; libButtons: (sec: Section) => ReactNode;
  foldCmd: { n: number; fold: boolean }; onlyLeft: boolean;
  /** Costs that have an invoice or receipt linked to them. */
  receiptCostIds?: Set<string>;
  /** Photos of cheques, drafts and receipts, to keep one with a cost. */
  photos?: Photos;
};
