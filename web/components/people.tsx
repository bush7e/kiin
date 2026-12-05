'use client';

import { cx } from './ui';

export type Standing = 'NONE' | 'VALID' | 'EXPIRING' | 'EXPIRED';
export type RecordState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY';

const STANDING_STYLE: Record<Standing, { text: string; cls: string }> = {
  VALID: { text: 'ผ่าน', cls: 'bg-green-50 text-green-700 ring-green-200' },
  EXPIRING: { text: 'ใกล้หมดอายุ', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  EXPIRED: { text: 'หมดอายุ', cls: 'bg-red-50 text-red-700 ring-red-200' },
  NONE: { text: 'ยังไม่มีข้อมูล', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
};

const RECORD_STYLE: Record<RecordState, { text: string; cls: string }> = {
  VALID: STANDING_STYLE.VALID,
  NO_EXPIRY: { text: 'ไม่มีวันหมดอายุ', cls: 'bg-green-50 text-green-700 ring-green-200' },
  EXPIRING: STANDING_STYLE.EXPIRING,
  EXPIRED: STANDING_STYLE.EXPIRED,
};

const pill = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset';

/** "อบรม: ผ่าน" style chip for the overall standing of one kind of record. */
export function StandingBadge({ label, value }: { label?: string; value: Standing }) {
  const s = STANDING_STYLE[value];
  return <span className={cx(pill, s.cls)}>{label ? `${label}: ${s.text}` : s.text}</span>;
}

export function RecordStateBadge({ state }: { state: RecordState }) {
  const s = RECORD_STYLE[state];
  return <span className={cx(pill, s.cls)}>{s.text}</span>;
}

export const KIND_LABEL = { TRAINING: 'อบรม', CERTIFICATE: 'ใบรับรอง/ใบเซอร์' } as const;
