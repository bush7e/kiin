import { RiskLevel } from '@prisma/client';

/** หัวข้อการประเมินความเสี่ยงของ จป. Move to a master table if the customer wants to edit them. */
export const RISK_CRITERIA = [
  { key: 'work', label: 'ลักษณะงาน (เช่น งานไฟฟ้า งานเชื่อม งานสูง)' },
  { key: 'area', label: 'พื้นที่ปฏิบัติงาน (พื้นที่ควบคุม พื้นที่อับอากาศ ฯลฯ)' },
  { key: 'tools', label: 'เครื่องมือ/อุปกรณ์' },
  { key: 'chemicals', label: 'สารเคมี/วัตถุอันตราย' },
  { key: 'environment', label: 'สภาพแวดล้อม (ความร้อน เสียง ฝุ่น ฯลฯ)' },
  { key: 'experience', label: 'ประสบการณ์และความชำนาญของผู้ปฏิบัติงาน' },
] as const;

export type RiskCriterionKey = (typeof RISK_CRITERIA)[number]['key'];

export interface RiskItem {
  key: RiskCriterionKey;
  level: RiskLevel;
  note?: string;
}

const ORDER: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];

/** ระดับความเสี่ยงโดยรวม = the highest level among the criteria. */
export function overallRisk(items: { level: RiskLevel }[]): RiskLevel {
  return items.reduce<RiskLevel>((max, i) => (ORDER.indexOf(i.level) > ORDER.indexOf(max) ? i.level : max), 'LOW');
}
