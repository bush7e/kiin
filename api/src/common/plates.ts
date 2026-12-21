import { Prisma } from '@prisma/client';

/**
 * The car a visitor actually came with (user, 18 ธ.ค. 2569). At ป้อม 1 entry the guard confirms or corrects the plate
 * (GateLog.vehiclePlateChecked): a plate = came with that car, '' = came without a car, null = not asked (older records,
 * group entries before this rule) → the plate on the request counts. Without any entry the request's plate is shown.
 */
export const plateKey = (p: string) => p.replace(/\s+/g, '').toLowerCase();

/** Prisma select for the entries at ป้อม 1 that carry the checked plate (newest first). */
export const entranceInPlates = {
  where: { direction: 'IN', OR: [{ gate: 'ENTRANCE' }, { gate: null }] },
  orderBy: { loggedAt: 'desc' },
  select: { vehiclePlateChecked: true },
} satisfies Prisma.RequestVisitor$gateLogsArgs;

export function cameWith(requestPlate: string | null, entries: { vehiclePlateChecked: string | null }[]) {
  const asked = requestPlate?.trim() || null;
  // same car typed with other spacing → keep the request's spelling
  const same = (p: string | null) => (p && asked && plateKey(p) === plateKey(asked) ? asked : p);
  const seen = entries.length ? entries.map((e) => same(e.vehiclePlateChecked === null ? asked : e.vehiclePlateChecked.trim() || null)) : [asked];
  const plates = [...new Map(seen.filter((p): p is string => !!p).map((p) => [plateKey(p), p])).values()];
  const changed = entries.length > 0 && seen.some((p) => (p ? plateKey(p) : '') !== (asked ? plateKey(asked) : ''));
  return {
    /** every car seen at entry (newest first); [] = no car */
    plates,
    /** the guard recorded something other than the request */
    changed,
    /** request plate when it differs (for "ในคำขอ: …") */
    requested: changed ? asked : null,
    /** short text: "ขข 2222 (ในคำขอ: กก 1111)" / "ไม่ได้นำรถมา (ในคำขอ: …)" */
    label: changed
      ? `${plates.join(', ') || 'ไม่ได้นำรถมา'} (ในคำขอ: ${asked ?? 'ไม่ได้นำรถมา'})`
      : plates.join(', '),
  };
}
