import { RiskLevel } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';

/** หัวข้อการประเมินความเสี่ยงที่เปิดใช้งาน (HR edits them in ตั้งค่าระบบ → หัวข้อประเมินความเสี่ยง). */
export async function activeRiskCriteria(prisma: PrismaService) {
  const rows = await prisma.riskCriterion.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
  return rows.map((r) => ({ key: r.code, label: r.name }));
}

const ORDER: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];

/** ระดับความเสี่ยงโดยรวม = the highest level among the criteria. */
export function overallRisk(items: { level: RiskLevel }[]): RiskLevel {
  return items.reduce<RiskLevel>((max, i) => (ORDER.indexOf(i.level) > ORDER.indexOf(max) ? i.level : max), 'LOW');
}
