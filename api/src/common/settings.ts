import { PrismaService } from './prisma.service';

/**
 * Whether the จป. (risk assessment) step is part of the approval chain. Stored in `system_settings`
 * (key below, "off" = skipped); missing row = on. Switched in ตั้งค่าระบบ → ผู้จัดการฝ่าย (สายอนุมัติ), ADMIN only.
 * When off, HR approval is the last step and issues the QR passes (see WorkflowService.hrReview).
 */
const SAFETY_STEP = 'workflow.safetyStep';

export async function safetyStepOn(prisma: PrismaService) {
  const row = await prisma.systemSetting.findUnique({ where: { key: SAFETY_STEP } });
  return row?.value !== 'off';
}

export function setSafetyStep(prisma: PrismaService, on: boolean) {
  const value = on ? 'on' : 'off';
  return prisma.systemSetting.upsert({ where: { key: SAFETY_STEP }, create: { key: SAFETY_STEP, value }, update: { value } });
}
