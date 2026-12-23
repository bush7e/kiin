/**
 * Drivers who submit at ป้อม 1 again and again, typing their name or plate a bit differently each time (user, 23 ธ.ค. 2569:
 * "นายออม / ฉลอม / ฉลอง หมื่นกระโทก", "70-2044" / "บุรีรัมย์ 702044"). The plate's digits and the birth dates stay the same.
 */
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../common/prisma.service';

/** "บุรีรัมย์ 70-2044" → "702044"; fewer than 3 digits says nothing. */
export const plateDigits = (p: string) => {
  const d = p.replace(/\D/g, '');
  return d.length >= 3 ? d : '';
};

const dayBkk = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const dateKey = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

type Row = { id: number; createdAt: Date; vehicles: { plate: string }[]; visitors: { birthDate: Date | null }[] };

/**
 * For the จป. queue: other self-submitted requests made the same day with the same plate digits or a shared birth date.
 * A hint only ("อาจยื่นซ้ำ") — cancelled ones are left out. Keyed by request id → request numbers.
 */
export async function selfRepeats(prisma: PrismaService, items: Row[]) {
  const out = new Map<number, { id: number; requestNo: string }[]>();
  if (!items.length) return out;
  const days = items.map((r) => dayBkk(r.createdAt)).sort();
  const others = await prisma.request.findMany({
    where: {
      selfSubmitted: true,
      status: { not: 'CANCELLED' },
      createdAt: { gte: new Date(`${days[0]}T00:00:00+07:00`), lt: new Date(new Date(`${days[days.length - 1]}T00:00:00+07:00`).getTime() + 86400_000) },
    } satisfies Prisma.RequestWhereInput,
    select: { id: true, requestNo: true, createdAt: true, vehicles: { select: { plate: true } }, visitors: { select: { birthDate: true } } },
    orderBy: { id: 'asc' },
  });
  const keys = (r: Row) => ({
    plates: new Set(r.vehicles.map((v) => plateDigits(v.plate)).filter(Boolean)),
    births: new Set(r.visitors.map((v) => dateKey(v.birthDate)).filter(Boolean)),
  });
  const otherKeys = others.map((o) => ({ o, day: dayBkk(o.createdAt), ...keys(o) }));
  for (const r of items) {
    const day = dayBkk(r.createdAt);
    const k = keys(r);
    const hits = otherKeys.filter((x) => x.o.id !== r.id && x.day === day && ([...x.plates].some((p) => k.plates.has(p)) || [...x.births].some((b) => k.births.has(b))));
    if (hits.length) out.set(r.id, hits.map((x) => ({ id: x.o.id, requestNo: x.o.requestNo })));
  }
  return out;
}
