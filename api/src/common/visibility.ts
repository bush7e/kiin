import { Prisma } from '@prisma/client';
import { AuthUser, hasRole } from './auth';
import { PrismaService } from './prisma.service';
import { trackedRequests, trackedUnitIds } from './tracker';

/**
 * Who sees which requests (user, 17 ธ.ค. 2569): จป. / HR / ธุรการ / ADMIN every request; ผู้จัดการฝ่าย only what concerns their own unit;
 * ผู้ติดตามคำขอ the units chosen for them; everyone else only their own requests.
 */
export function seesAllRequests(user: AuthUser) {
  // ธุรการ reads the form data of the cars coming in (read-only; no approval step)
  return hasRole(user, 'SAFETY', 'HR', 'CLERK');
}

/**
 * A ผู้จัดการฝ่าย's requests: sent to them (waiting or decided), sent to a unit they manage (another manager may have decided), and their own.
 * A pending request with no named approver stays visible to every manager — any of them may approve it, so somebody must see it.
 */
export async function managedRequests(prisma: PrismaService, user: AuthUser): Promise<Prisma.RequestWhereInput> {
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { departmentId: true } });
  const rules = await prisma.approvalRule.findMany({ where: { approverUserId: user.id, departmentId: { not: null } }, select: { departmentId: true } });
  const units = [...new Set([me?.departmentId, ...rules.map((r) => r.departmentId)].filter((x): x is number => x != null))];
  return {
    OR: [
      { requesterId: user.id },
      {
        status: { not: 'DRAFT' },
        OR: [{ approverIds: { has: user.id } }, { approverId: user.id }, { approvalDepartmentId: { in: units } }],
      },
      { status: 'PENDING_APPROVAL', approverIds: { isEmpty: true } },
    ],
  };
}

/** Filter for lists and numbers. */
export async function visibleRequests(prisma: PrismaService, user: AuthUser): Promise<Prisma.RequestWhereInput> {
  if (seesAllRequests(user)) return {};
  const units = await trackedUnitIds(prisma, user);
  if (hasRole(user, 'APPROVER')) {
    const managed = await managedRequests(prisma, user);
    return units.length ? { OR: [managed, trackedRequests(units)] } : managed;
  }
  return units.length ? trackedRequests(units) : { requesterId: user.id };
}

/** Full view of one request as a reviewer (not merely following it, see canTrack). */
export async function reviewsRequest(prisma: PrismaService, user: AuthUser, requestId: number) {
  if (seesAllRequests(user)) return true;
  if (!hasRole(user, 'APPROVER')) return false;
  return (await prisma.request.count({ where: { AND: [{ id: requestId }, await managedRequests(prisma, user)] } })) > 0;
}
