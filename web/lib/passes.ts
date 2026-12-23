import { type PassCar, type PassPerson, passOrder } from './pass-order';

interface PassSource {
  requestNo: string;
  factoryAccess: boolean | null;
  vehicles?: (PassCar & { plate: string; factoryAccess: boolean | null })[];
  visitors: (PassPerson & { fullName: string; position?: string | null; factoryAccess?: boolean | null; trainingCode?: string | null })[];
}

/**
 * The passes of a request: บัตรผ่าน 1 ใบต่อรถ 1 คัน (user, 14 ธ.ค. 2569) — the QR opens that car's riders at the gate; people without a car
 * keep their own pass. Same order the gate uses for "2569/0029-2" (lib/pass-order.ts), numbered 1..n (user, 18 ธ.ค. 2569).
 * Used by /print/[id]/passes (employee) and /i/[token] (the visitor's own link).
 */
export function buildPasses(r: PassSource) {
  const zoneOf = (z: boolean | null | undefined) => z ?? r.factoryAccess ?? false;
  const visitors = r.visitors.filter((v) => v.qrToken);
  const cars = (r.vehicles ?? []).filter((c) => c.passToken);
  const unsorted = [
    ...cars.map((c, i) => {
      const people = visitors.filter((v) => v.vehicleId === c.id);
      return { id: `pass-car-${c.id}`, token: c.passToken!, zone: zoneOf(c.factoryAccess), plate: c.plate as string | null, people, note: `รถคันที่ ${i + 1} จาก ${cars.length} · คนในรถ ${people.length} คน`, file: c.plate };
    }),
    // every person; passOrder below keeps only those who get their own pass
    ...visitors.map((v) => ({ id: `pass-person-${v.id}`, token: v.qrToken!, zone: zoneOf(v.factoryAccess), plate: null, people: [v], note: 'ไม่ได้นำรถเข้ามา · บัตรรายคน', file: v.fullName })),
  ];
  const order = passOrder(cars, visitors).map((p) => `pass-${p.kind}-${p.id}`);
  return order.map((id) => unsorted.find((p) => p.id === id)!).filter(Boolean).map((p, i, all) => ({
    ...p,
    checkNo: all.length > 1 ? `${r.requestNo}-${i + 1}` : r.requestNo,
    passLabel: all.length > 1 ? `ใบที่ ${i + 1} จาก ${all.length}` : undefined,
  }));
}
