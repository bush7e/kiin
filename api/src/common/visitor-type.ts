import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from './prisma.service';

/**
 * Visitor type + training set per person (user, 16 ธ.ค. 2569). The same rule as the form (web/lib/visitor-type.ts):
 *   - a type with its own set (4 groups → VISITOR, ผู้รับเหมา → contractor) always uses that set
 *   - "อื่นๆ" + one of the named jobs (ส่งของ / รับ-ส่งน้ำตาล… / ส่งน้ำมัน…) uses the set with that name
 *   - "อื่นๆ (ระบุเอง)" or a type without a set: whatever the host picked, or none
 */
export interface TypeChoice {
  visitorTypeId?: number | null;
  visitorTypeOther?: string | null;
  trainingSetId?: number | null;
}
export interface ResolvedType {
  visitorTypeId: number | null;
  visitorTypeOther: string | null;
  trainingSetId: number | null;
  requiresBirthDate: boolean;
}

export async function typeResolver(prisma: PrismaService) {
  const [types, sets] = await Promise.all([
    prisma.visitorType.findMany({ select: { id: true, requiresOtherText: true, requiresBirthDate: true, trainingSetId: true } }),
    prisma.trainingSet.findMany({ select: { id: true, name: true } }),
  ]);
  const mapped = new Set(types.map((t) => t.trainingSetId).filter(Boolean));
  return (c: TypeChoice): ResolvedType => {
    if (!c.visitorTypeId) return { visitorTypeId: null, visitorTypeOther: null, trainingSetId: null, requiresBirthDate: true };
    const t = types.find((x) => x.id === c.visitorTypeId);
    if (!t) throw new BadRequestException('ไม่พบประเภทบุคคลภายนอกที่เลือก');
    const other = t.requiresOtherText ? c.visitorTypeOther?.trim() || null : null;
    const named = other ? sets.find((s) => !mapped.has(s.id) && s.name === other) : undefined;
    const picked = c.trainingSetId || null;
    if (picked && !sets.some((s) => s.id === picked)) throw new BadRequestException('ไม่พบชุดอบรมความปลอดภัยที่เลือก');
    return { visitorTypeId: t.id, visitorTypeOther: other, trainingSetId: t.trainingSetId ?? named?.id ?? picked, requiresBirthDate: t.requiresBirthDate };
  };
}

type Labelled = { visitorType: { name: string } | null; visitorTypeOther: string | null };

/** "ผู้รับเหมา", or the job typed / chosen under "อื่นๆ". */
export const typeLabel = (v: Labelled) => v.visitorTypeOther || v.visitorType?.name || null;

/** Every type in the party, each once, in list order; falls back to the request's own (head's) type. */
export function typeLabels(req: Labelled & { visitors: Labelled[] }): string[] {
  const all = [...new Set(req.visitors.map(typeLabel).filter((x): x is string => !!x))];
  return all.length ? all : [typeLabel(req)].filter((x): x is string => !!x);
}
