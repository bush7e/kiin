import { Prisma } from '@prisma/client';
import { dateOnly } from '../common/dates';

/**
 * Overstay ("อยู่เกินเวลา"): a visitor still inside after the allowed end time.
 * The deadline of a stay is `timeTo` on the day they came in through ป้อม 1 — or on the last permitted day, if that is earlier.
 * (A multi-day visit has a daily window: someone who came in yesterday and never left is overdue since yesterday's end time.)
 */
export const OVERDUE_HOST_MIN = 15; // tell the host employee
export const OVERDUE_HR_MIN = 60; // tell HR too

/** Last ป้อม 1 entry (old logs have no gate = ป้อม 1). */
export const entranceInLog = {
  where: { direction: 'IN', OR: [{ gate: 'ENTRANCE' }, { gate: null }] },
  orderBy: { loggedAt: 'desc' },
  take: 1,
  select: { loggedAt: true },
} satisfies Prisma.RequestVisitor$gateLogsArgs;

const bkkDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);

export function stayDeadline(enteredAt: Date | null | undefined, visitDateTo: Date, timeTo: string) {
  const entryDay = bkkDay(enteredAt ?? new Date());
  const last = dateOnly(visitDateTo);
  const day = entryDay < last ? entryDay : last;
  return new Date(`${day}T${timeTo}:00+07:00`);
}

/** Whole minutes past the deadline (0 = on time). */
export function overMinutes(deadline: Date, now = new Date()) {
  const m = Math.floor((now.getTime() - deadline.getTime()) / 60_000);
  return m > 0 ? m : 0;
}

/** 95 → "1 ชม. 35 นาที" */
export function fmtOver(min: number) {
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return [d && `${d} วัน`, h && `${h} ชม.`, (m || (!d && !h)) && `${m} นาที`].filter(Boolean).join(' ');
}
