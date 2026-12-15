import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';

/**
 * รถในโซนโรงงาน (user, 14 ธ.ค. 2569): once a car's first rider is recorded in at ป้อม 2 the car has 60 minutes to leave the
 * factory zone. Over the limit → รปภ. + ธุรการ are notified and a FactoryOverstay row is kept (history by plate and company,
 * used to warn about repeat offences). The stay ends when no rider of that car is left in the factory zone.
 * People without a car have no timer (the customer's rule is per car).
 */
export const FACTORY_LIMIT_MIN = 60;

/** "กข 1234", "กข-1234 " → "กข1234" */
export const plateKeyOf = (p: string) => p.replace(/[\s\-.]+/g, '').toLowerCase();

/** Company names written differently on different forms: drop spaces, punctuation and the usual "บริษัท … จำกัด (มหาชน)" words. */
export const orgKeyOf = (o: string) =>
  o
    .toLowerCase()
    .replace(/บริษัท|บจก\.?|หจก\.?|ห้างหุ้นส่วนจำกัด|จำกัด|\(มหาชน\)|มหาชน|company|co\.|ltd\.?|limited|inc\.?|\bplc\b/g, '')
    .replace(/[\s.,()\-]+/g, '');

export const minutesSince = (d: Date) => Math.floor((Date.now() - d.getTime()) / 60_000);

/** First rider of the car into the factory zone starts the clock (later riders do not restart it). */
export async function startCarStay(tx: Prisma.TransactionClient, vehicleId: number | null) {
  if (!vehicleId) return;
  await tx.requestVehicle.updateMany({ where: { id: vehicleId, factoryInAt: null }, data: { factoryInAt: new Date(), factoryOverNotifiedAt: null } });
}

/** Called after a rider leaves the factory zone (ป้อม 2 exit, or the final exit at ป้อม 1 when the ป้อม 2 exit was forgotten). */
export async function endCarStayIfEmpty(tx: Prisma.TransactionClient, vehicleId: number | null) {
  if (!vehicleId) return;
  const car = await tx.requestVehicle.findUnique({ where: { id: vehicleId }, include: { request: { select: { id: true, requestNo: true, applicantOrg: true } } } });
  if (!car?.factoryInAt) return;
  const still = await tx.requestVisitor.count({ where: { vehicleId, inFactory: true } });
  if (still) return;
  const minutes = minutesSince(car.factoryInAt);
  if (minutes > FACTORY_LIMIT_MIN) {
    const row = await tx.factoryOverstay.findFirst({ where: { vehicleId, enteredAt: car.factoryInAt } });
    const data = { exitedAt: new Date(), minutes };
    if (row) await tx.factoryOverstay.update({ where: { id: row.id }, data });
    else await tx.factoryOverstay.create({ data: { ...overstayBase(car), ...data } });
  }
  await tx.requestVehicle.update({ where: { id: vehicleId }, data: { factoryInAt: null, factoryOverNotifiedAt: null } });
}

export function overstayBase(car: { id: number; plate: string; factoryInAt: Date | null; request: { id: number; requestNo: string; applicantOrg: string } }) {
  return {
    requestId: car.request.id,
    vehicleId: car.id,
    requestNo: car.request.requestNo,
    plate: car.plate,
    plateKey: plateKeyOf(car.plate),
    applicantOrg: car.request.applicantOrg,
    orgKey: orgKeyOf(car.request.applicantOrg),
    enteredAt: car.factoryInAt!,
  };
}

/** Earlier overstays by plate and by company (this request's own excluded) — for the "ทำผิดซ้ำ" warnings. */
export async function pastOverstays(prisma: PrismaService | Prisma.TransactionClient, plates: string[], orgs: string[], excludeRequestId?: number) {
  const plateKeys = [...new Set(plates.map(plateKeyOf).filter(Boolean))];
  const orgKeys = [...new Set(orgs.map(orgKeyOf).filter(Boolean))];
  const rows = plateKeys.length || orgKeys.length
    ? await prisma.factoryOverstay.findMany({
        where: { OR: [{ plateKey: { in: plateKeys } }, { orgKey: { in: orgKeys } }] },
        select: { plateKey: true, orgKey: true, requestId: true },
      })
    : [];
  // Filtered here, not in SQL: NOT (requestId = x) would also drop rows whose request was deleted (requestId null).
  const other = (r: { requestId: number | null }, reqId?: number) => reqId == null || r.requestId !== reqId;
  const byPlate = new Map<string, number>();
  const byOrg = new Map<string, number>();
  for (const r of rows.filter((x) => other(x, excludeRequestId))) {
    if (plateKeys.includes(r.plateKey)) byPlate.set(r.plateKey, (byPlate.get(r.plateKey) ?? 0) + 1);
    if (orgKeys.includes(r.orgKey)) byOrg.set(r.orgKey, (byOrg.get(r.orgKey) ?? 0) + 1);
  }
  return {
    byPlate,
    byOrg,
    /** earlier overstays of this plate / company on requests other than reqId (lists that mix several requests) */
    plate: (plate: string, reqId: number) => rows.filter((x) => x.plateKey === plateKeyOf(plate) && other(x, reqId)).length,
    org: (org: string, reqId: number) => rows.filter((x) => x.orgKey === orgKeyOf(org) && other(x, reqId)).length,
  };
}
