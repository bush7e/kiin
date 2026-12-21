/**
 * Order of the passes of one request = the number after the request number on each pass ("2569/0029-1", "-2", …)
 * (user, 18 ธ.ค. 2569). Must stay identical to api/src/common/pass-order.ts.
 *
 * One pass per car with a pass token, then one per visitor (with a QR) who is not in such a car.
 * Original passes first (cars before people, each by seq); passes added after approval go at the end, in the order they
 * were added — so a late car or person never renumbers a pass that was already sent out.
 */
export interface PassCar { id: number; seq: number; passToken?: string | null; addedLateAt?: Date | string | null }
export interface PassPerson { id: number; seq: number; vehicleId?: number | null; qrToken?: string | null; addedLateAt?: Date | string | null }
export type PassRef = { kind: 'car'; id: number } | { kind: 'person'; id: number };

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);

export function passOrder(cars: PassCar[], people: PassPerson[]): PassRef[] {
  const withPass = cars.filter((c) => c.passToken);
  const carById = new Map(withPass.map((c) => [c.id, c]));
  // in a car = covered by that car's pass — except an original person later moved into a car added after approval
  // (e.g. came in another car at ป้อม 1): they keep their own pass, so no number that was already sent out shifts
  const inCar = (p: PassPerson) => {
    const c = p.vehicleId ? carById.get(p.vehicleId) : undefined;
    return !!c && (!c.addedLateAt || !!p.addedLateAt);
  };
  const list = [
    ...withPass.map((c) => ({ ref: { kind: 'car', id: c.id } as PassRef, late: t(c.addedLateAt), k: 0, seq: c.seq })),
    ...people.filter((p) => p.qrToken && !inCar(p)).map((p) => ({ ref: { kind: 'person', id: p.id } as PassRef, late: t(p.addedLateAt), k: 1, seq: p.seq })),
  ];
  list.sort((a, b) => a.late - b.late || a.k - b.k || a.seq - b.seq);
  return list.map((x) => x.ref);
}
