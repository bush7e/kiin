import { Prisma, RoleCode } from '@prisma/client';
import { HrmEmployee } from '../common/hrm.service';
import { PrismaService } from '../common/prisma.service';

/** Department codes for HR divisions (ฝ่าย / Cmb1), kept apart from locally created departments. */
export const hrmDepartmentCode = (divisionId: number) => `HRM-${divisionId}`;

/** HR stores ฝ่าย names bare ("ผลิต", "การเงิน"); show them with the prefix so they read as a ฝ่าย. */
export const divisionLabel = (name: string) => (name.startsWith('ฝ่าย') ? name : `ฝ่าย${name}`);

/**
 * Creates or refreshes the local copy of an HR employee: name, position, ฝ่าย and phone come from
 * CyberHRM on every login; roles and the active flag stay under the system admin's control.
 * HR users have no local password (passwordHash = null) — they always log in against CyberHRM.
 */
export async function syncEmployee(
  prisma: PrismaService | Prisma.TransactionClient,
  emp: HrmEmployee,
  newUserRoles: RoleCode[] = ['REQUESTER'],
) {
  let departmentId: number | null = null;
  if (emp.divisionId !== null && emp.divisionName) {
    const code = hrmDepartmentCode(emp.divisionId);
    const dept = await prisma.department.upsert({
      where: { code },
      create: { code, name: divisionLabel(emp.divisionName) },
      update: { name: divisionLabel(emp.divisionName) },
    });
    departmentId = dept.id;
  }

  const profile = { fullName: emp.fullName, position: emp.position, departmentId, phone: emp.phone };
  const existing = await prisma.user.findUnique({ where: { employeeCode: emp.code } });
  if (existing) {
    return prisma.user.update({ where: { id: existing.id }, data: profile, include: { roles: true } });
  }
  return prisma.user.create({
    data: {
      ...profile,
      employeeCode: emp.code,
      username: emp.code,
      passwordHash: null,
      roles: { create: newUserRoles.map((role) => ({ role })) },
    },
    include: { roles: true },
  });
}
