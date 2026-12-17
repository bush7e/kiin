import { Prisma, RequestStatus } from '@prisma/client';
import { AuthUser } from './auth';
import { PrismaService } from './prisma.service';

/**
 * ผู้ติดตามคำขอ (TRACKER; user, 17 ธ.ค. 2569): follows the requests of chosen units (Request.approvalDepartmentId), read-only.
 * The units are the gate, read live from the database (admin.ts empties them when the role is taken away), so a change works at once
 * without a new login. Drafts are never shown. Reviewers (จป. / ผู้จัดการฝ่าย / HR / ธุรการ) see everything already — check them first.
 */
export async function trackedUnitIds(prisma: PrismaService, user: AuthUser): Promise<number[]> {
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { trackedUnitIds: true } });
  return row?.trackedUnitIds ?? [];
}

export function trackedRequests(unitIds: number[]): Prisma.RequestWhereInput {
  return { approvalDepartmentId: { in: unitIds }, status: { not: 'DRAFT' } };
}

export async function canTrack(prisma: PrismaService, user: AuthUser, req: { status: RequestStatus; approvalDepartmentId: number | null }) {
  return req.status !== 'DRAFT' && req.approvalDepartmentId !== null && (await trackedUnitIds(prisma, user)).includes(req.approvalDepartmentId);
}
