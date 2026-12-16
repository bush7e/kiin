import { HardHat } from 'lucide-react';
import type { RequestSummary } from '@/lib/types';
import { cx } from './ui';

/** HR approval gives the QR (ป้อม 1); จป. decides about ป้อม 2 afterwards (user, 16 ธ.ค. 2569). */
export const isAssessable = (r: Pick<RequestSummary, 'status' | 'safetyState'>) =>
  ['APPROVED', 'IN_PROGRESS'].includes(r.status) && (r.safetyState === 'WAIT' || r.safetyState === 'REJECT');

const LOOK = {
  WAIT: ['ป้อม 2: รอ จป.', 'bg-amber-50 text-amber-800 ring-amber-200'],
  PASS: ['ป้อม 2: จป. อนุญาต', 'bg-green-50 text-green-800 ring-green-200'],
  REJECT: ['ป้อม 2: จป. ไม่อนุญาต', 'bg-red-50 text-red-700 ring-red-200'],
} as const;

/** Beside the status of an approved request: where จป. stands on the factory zone. Nothing for office-only requests. */
export function SafetyChip({ r }: { r: Pick<RequestSummary, 'status' | 'safetyState'> }) {
  if (!r.safetyState || !['APPROVED', 'IN_PROGRESS'].includes(r.status)) return null;
  const [text, style] = LOOK[r.safetyState];
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', style)}><HardHat className="h-3 w-3" />{text}</span>;
}
