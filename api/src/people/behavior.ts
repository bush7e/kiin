import { normalizeIdCard } from '../common/idcard';
import { dateOnly } from '../common/dates';
import { personKeyOf } from '../common/person-key';
import { PrismaService } from '../common/prisma.service';

/**
 * ประวัติพฤติกรรมที่ HR บันทึก (user, 14 ธ.ค. 2569). Ready-made choices for the "เรื่อง" field; HR may type another.
 * It never blocks a request or entry — it only warns (HR on submit, request page, gate dialog, the host's form).
 */
export const BEHAVIOR_CATEGORIES = [
  'ขโมยของ / ลักลอบนำของออก',
  'ทะเลาะวิวาท / ก่อความวุ่นวาย',
  'ฝ่าฝืนกฎความปลอดภัย',
  'ไม่ยอมให้ตรวจ / ไม่ทำตามคำสั่ง รปภ.',
  'เมาสุรา / สารเสพติด',
  'เข้าพื้นที่ที่ไม่ได้รับอนุญาต',
  'ทำทรัพย์สินบริษัทเสียหาย',
] as const;

export interface BehaviorHit {
  count: number;
  categories: string[];
  last: string | null;
}

type Row = { fullName: string; birthDate: Date | string | null; idCardNo: string | null };

function keysOf(r: Row): string[] {
  const k: string[] = [];
  if (r.idCardNo?.trim()) k.push(normalizeIdCard(r.idCardNo));
  if (r.birthDate && r.fullName.trim()) k.push(personKeyOf(r.fullName, typeof r.birthDate === 'string' ? r.birthDate.slice(0, 10) : dateOnly(r.birthDate)));
  return k;
}

/**
 * HR's behaviour notes for each row (same order). A person is found by ID number or name + birth date, following
 * earlier visitor rows that tie the two (a new request has only name + birth date; notes may sit under the ID number).
 */
export async function behaviorFor(prisma: PrismaService, rows: Row[]): Promise<BehaviorHit[]> {
  const empty = rows.map((): BehaviorHit => ({ count: 0, categories: [], last: null }));
  if (!rows.length || !(await prisma.personBehavior.count())) return empty;
  const sets = rows.map((r) => new Set(keysOf(r)));
  const all = new Set(sets.flatMap((s) => [...s]));
  if (!all.size) return empty;
  const ids = [...all].filter((k) => !k.startsWith('P:'));
  const births = [...all].filter((k) => k.startsWith('P:')).map((k) => new Date(k.slice(-10) + 'T00:00:00Z'));
  const linked = await prisma.requestVisitor.findMany({
    where: { OR: [...(ids.length ? [{ idCardNo: { in: ids } }] : []), ...(births.length ? [{ birthDate: { in: births } }] : [])] },
    select: { fullName: true, birthDate: true, idCardNo: true },
  });
  for (const s of sets) {
    for (const l of linked) {
      const lk = keysOf(l);
      if (lk.some((k) => s.has(k))) lk.forEach((k) => s.add(k));
    }
  }
  const notes = await prisma.personBehavior.findMany({
    where: { personKey: { in: [...new Set(sets.flatMap((s) => [...s]))] } },
    orderBy: [{ incidentAt: 'desc' }, { id: 'desc' }],
    select: { personKey: true, category: true, incidentAt: true, createdAt: true },
  });
  return sets.map((s) => {
    const mine = notes.filter((n) => s.has(n.personKey));
    const dates = mine.map((n) => dateOnly(n.incidentAt ?? n.createdAt)).sort();
    return { count: mine.length, categories: [...new Set(mine.map((n) => n.category))], last: dates.at(-1) ?? null };
  });
}

/** "ขโมยของ ×2, ทะเลาะวิวาท" style summary for notifications. */
export function behaviorText(h: BehaviorHit) {
  return `${h.count} ครั้ง${h.categories.length ? `: ${h.categories.join(', ')}` : ''}`;
}
