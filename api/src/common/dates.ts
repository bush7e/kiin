const TZ = 'Asia/Bangkok';

/** Today's date in Thailand as YYYY-MM-DD. */
export function todayBkk(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** Current time in Thailand as HH:mm. */
export function timeBkk(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
}

/** Current Buddhist-era year in Thailand, e.g. 2569. */
export function yearBe(): number {
  return Number(todayBkk().slice(0, 4)) + 543;
}

/** A @db.Date column value as YYYY-MM-DD. */
export function dateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** YYYY-MM-DD → Date at UTC midnight, the form Prisma uses for @db.Date. */
export function parseDateOnly(s: string): Date {
  return new Date(`${s}T00:00:00.000Z`);
}
