import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

/**
 * Whether the จป. (risk assessment) step is part of the approval chain. Stored in `system_settings`
 * (key below, "off" = skipped); missing row = on. Switched in ตั้งค่าระบบ → ผู้จัดการฝ่าย (สายอนุมัติ), ADMIN only.
 * HR approval issues the QR passes either way; when off, nobody has to open ป้อม 2 (see WorkflowService.hrReview).
 */
const SAFETY_STEP = 'workflow.safetyStep';

/** Requests waiting for จป.: the QR is out (ป้อม 1 works), ป้อม 2 is shut until จป. decides (user, 16 ธ.ค. 2569). */
export const SAFETY_QUEUE = { status: { in: ['APPROVED', 'IN_PROGRESS'] }, safetyState: 'WAIT' } satisfies Prisma.RequestWhereInput;

export async function safetyStepOn(prisma: PrismaService) {
  const row = await prisma.systemSetting.findUnique({ where: { key: SAFETY_STEP } });
  return row?.value !== 'off';
}

export function setSafetyStep(prisma: PrismaService, on: boolean) {
  const value = on ? 'on' : 'off';
  return prisma.systemSetting.upsert({ where: { key: SAFETY_STEP }, create: { key: SAFETY_STEP, value }, update: { value } });
}
