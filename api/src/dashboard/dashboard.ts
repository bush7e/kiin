import { Controller, Get, Injectable, Query, Res } from '@nestjs/common';
import { Prisma, RequestStatus } from '@prisma/client';
import { Response } from 'express';
import { AuthUser, CurrentUser, hasRole, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { requestListInclude } from '../requests/requests.service';

const GROUPS: Record<string, RequestStatus[]> = {
  approved: ['APPROVED', 'IN_PROGRESS', 'COMPLETED'],
  pending: ['PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'RETURNED'],
  rejected: ['REJECTED'],
  cancelled: ['CANCELLED', 'EXPIRED'],
};

export const STATUS_TH: Record<RequestStatus, string> = {
  DRAFT: 'ร่าง',
  PENDING_SAFETY: 'รอ จป. ประเมิน',
  PENDING_APPROVAL: 'รอหัวหน้าฝ่ายอนุมัติ',
  PENDING_HR: 'รอผู้จัดการฝ่าย HR อนุมัติ',
  APPROVED: 'อนุมัติแล้ว',
  IN_PROGRESS: 'อยู่ในพื้นที่',
  COMPLETED: 'เสร็จสิ้น',
  RETURNED: 'ส่งกลับแก้ไข',
  REJECTED: 'ไม่อนุมัติ',
  CANCELLED: 'ยกเลิก',
  EXPIRED: 'หมดอายุ',
};

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(user: AuthUser) {
    const scope: Prisma.RequestWhereInput = hasRole(user, 'SAFETY', 'APPROVER', 'HR')
      ? { status: { not: 'DRAFT' } }
      : { requesterId: user.id, status: { not: 'DRAFT' } };

    const byStatus = await this.prisma.request.groupBy({ by: ['status'], where: scope, _count: true });
    const count = (statuses: RequestStatus[]) =>
      byStatus.filter((s) => statuses.includes(s.status)).reduce((n, s) => n + s._count, 0);
    const total = byStatus.reduce((n, s) => n + s._count, 0);

    const today = todayBkk();
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+07:00`);
    const prevMonthStart = new Date(monthStart);
    prevMonthStart.setMonth(prevMonthStart.getMonth() - 1);
    const [thisMonth, lastMonth, insideNow, expectedToday] = await Promise.all([
      this.prisma.request.count({ where: { ...scope, submittedAt: { gte: monthStart } } }),
      this.prisma.request.count({ where: { ...scope, submittedAt: { gte: prevMonthStart, lt: monthStart } } }),
      this.prisma.requestVisitor.count({ where: { gateStatus: 'INSIDE' } }),
      this.prisma.requestVisitor.count({
        where: {
          request: {
            status: { in: ['APPROVED', 'IN_PROGRESS'] },
            visitDateFrom: { lte: parseDateOnly(today) },
            visitDateTo: { gte: parseDateOnly(today) },
          },
        },
      }),
    ]);

    return {
      total,
      approved: count(GROUPS.approved),
      pending: count(GROUPS.pending),
      rejected: count(GROUPS.rejected),
      cancelled: count(GROUPS.cancelled),
      thisMonth,
      lastMonth,
      insideNow,
      expectedToday,
      tasks: await this.tasks(user),
    };
  }

  /** Counts for the sidebar badges: what is waiting on this user. */
  async tasks(user: AuthUser) {
    const [assess, approve, hr, returned] = await Promise.all([
      hasRole(user, 'SAFETY') ? this.prisma.request.count({ where: { status: 'PENDING_SAFETY' } }) : 0,
      hasRole(user, 'APPROVER')
        ? this.prisma.request.count({
            where: {
              status: 'PENDING_APPROVAL',
              ...(user.roles.includes('ADMIN') ? {} : { OR: [{ approverIds: { has: user.id } }, { approverIds: { isEmpty: true } }] }),
            },
          })
        : 0,
      hasRole(user, 'HR') ? this.prisma.request.count({ where: { status: 'PENDING_HR' } }) : 0,
      this.prisma.request.count({ where: { requesterId: user.id, status: 'RETURNED' } }),
    ]);
    return { assess, approve, hr, returned };
  }

  async recent(user: AuthUser) {
    const where: Prisma.RequestWhereInput = hasRole(user, 'SAFETY', 'APPROVER', 'HR')
      ? { status: { not: 'DRAFT' } }
      : { requesterId: user.id };
    return this.prisma.request.findMany({ where, include: requestListInclude, orderBy: { createdAt: 'desc' }, take: 5 });
  }

  /** Requests submitted per month for the last 12 months (Thai time). */
  async monthly() {
    const months: string[] = [];
    const d = new Date(`${todayBkk().slice(0, 7)}-01T00:00:00Z`);
    for (let i = 11; i >= 0; i--) {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      months.push(m.toISOString().slice(0, 7));
    }
    const since = new Date(`${months[0]}-01T00:00:00+07:00`);

    // Prisma stores timestamps as UTC without zone; convert to Thai time before bucketing.
    const rows = await this.prisma.$queryRaw<{ month: string; status: RequestStatus; count: bigint }[]>`
      SELECT to_char(("submittedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM') AS month,
             status, count(*) AS count
      FROM requests
      WHERE "submittedAt" >= ${since}
      GROUP BY 1, 2`;
    return months.map((month) => {
      const inMonth = rows.filter((r) => r.month === month);
      const sum = (statuses?: RequestStatus[]) =>
        inMonth.filter((r) => !statuses || statuses.includes(r.status)).reduce((n, r) => n + Number(r.count), 0);
      return { month, total: sum(), approved: sum(GROUPS.approved), rejected: sum(GROUPS.rejected) };
    });
  }

  async byVisitorType() {
    const [groups, types] = await Promise.all([
      this.prisma.request.groupBy({ by: ['visitorTypeId'], where: { status: { not: 'DRAFT' } }, _count: true }),
      this.prisma.visitorType.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);
    return types.map((t) => ({ name: t.name, count: groups.find((g) => g.visitorTypeId === t.id)?._count ?? 0 }));
  }

  /** Everything the reports page shows besides the two charts: totals, rankings and turnaround time. */
  async breakdown() {
    const real: Prisma.RequestWhereInput = { status: { not: 'DRAFT' } };
    const [byStatus, byDept, areas, topOrgs, risks, decided, visitors, requests] = await Promise.all([
      this.prisma.request.groupBy({ by: ['status'], where: real, _count: true }),
      this.prisma.request.groupBy({ by: ['approvalDepartmentId'], where: real, _count: true }),
      this.prisma.requestArea.groupBy({ by: ['areaId'], where: { request: real }, _count: true }),
      this.prisma.request.groupBy({ by: ['applicantOrg'], where: real, _count: true, orderBy: { _count: { applicantOrg: 'desc' } }, take: 5 }),
      this.prisma.riskAssessment.groupBy({ by: ['riskLevel'], where: { isCurrent: true, request: real }, _count: true }),
      this.prisma.request.findMany({ where: { approvedAt: { not: null }, submittedAt: { not: null } }, select: { submittedAt: true, approvedAt: true } }),
      this.prisma.request.aggregate({ where: { status: { in: ['APPROVED', 'IN_PROGRESS', 'COMPLETED'] } }, _sum: { visitorCount: true } }),
      this.prisma.request.count({ where: real }),
    ]);
    const [depts, areaRows] = await Promise.all([
      this.prisma.department.findMany({ where: { id: { in: byDept.map((d) => d.approvalDepartmentId).filter((x): x is number => !!x) } } }),
      this.prisma.area.findMany(),
    ]);
    const hours = decided.map((r) => (r.approvedAt!.getTime() - r.submittedAt!.getTime()) / 3_600_000);
    return {
      requests,
      visitors: visitors._sum.visitorCount ?? 0,
      avgApprovalHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
      byStatus: byStatus.map((s) => ({ status: s.status, label: STATUS_TH[s.status], count: s._count })),
      byDepartment: byDept
        .map((d) => ({ name: depts.find((x) => x.id === d.approvalDepartmentId)?.name ?? 'ไม่ระบุฝ่าย', count: d._count }))
        .sort((a, b) => b.count - a.count),
      byArea: areas
        .map((a) => ({ name: areaRows.find((x) => x.id === a.areaId)?.name ?? '-', count: a._count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      byRisk: ['LOW', 'MEDIUM', 'HIGH'].map((level) => ({ level, count: risks.find((r) => r.riskLevel === level)?._count ?? 0 })),
      topOrgs: topOrgs.map((o) => ({ name: o.applicantOrg, count: o._count })),
    };
  }

  async exportCsv(from?: string, to?: string) {
    const requests = await this.prisma.request.findMany({
      where: {
        status: { not: 'DRAFT' },
        ...((from || to) && {
          visitDateFrom: { ...(from && { gte: parseDateOnly(from) }), ...(to && { lte: parseDateOnly(to) }) },
        }),
      },
      include: {
        ...requestListInclude,
        approver: { select: { fullName: true } },
        visitors: { orderBy: { seq: 'asc' } },
        assessments: { where: { isCurrent: true }, select: { riskLevel: true } },
      },
      orderBy: { requestNo: 'asc' },
    });
    const header = ['เลขที่คำขอ', 'สถานะ', 'วันที่เข้า', 'ถึงวันที่', 'เวลา', 'ผู้ขออนุญาต', 'หน่วยงาน/บริษัท', 'ประเภท',
      'วัตถุประสงค์', 'จำนวนคน', 'รายชื่อ', 'ทะเบียนรถ', 'ระดับความเสี่ยง', 'ผู้สร้างคำขอ', 'หน่วยงานภายใน', 'ผู้อนุมัติ'];
    const rows = requests.map((r) => [
      r.requestNo,
      STATUS_TH[r.status],
      dateOnly(r.visitDateFrom),
      dateOnly(r.visitDateTo),
      `${r.timeFrom}-${r.timeTo}`,
      r.applicantName,
      r.applicantOrg,
      r.visitorTypeOther ? `${r.visitorType.name}: ${r.visitorTypeOther}` : r.visitorType.name,
      r.purpose,
      r.visitorCount,
      r.visitors.map((v) => v.fullName).join(', '),
      r.visitors.map((v) => v.vehiclePlate).filter(Boolean).join(', '),
      r.assessments[0]?.riskLevel ?? '',
      r.requester.fullName,
      r.department?.name ?? '',
      r.approver?.fullName ?? '',
    ]);
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    // BOM so Excel opens Thai text correctly.
    return '﻿' + [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.dashboard.summary(user);
  }

  @Get('tasks')
  tasks(@CurrentUser() user: AuthUser) {
    return this.dashboard.tasks(user);
  }

  @Get('recent')
  recent(@CurrentUser() user: AuthUser) {
    return this.dashboard.recent(user);
  }

  @Get('monthly')
  @Roles('HR', 'SAFETY', 'APPROVER')
  monthly() {
    return this.dashboard.monthly();
  }

  @Get('by-type')
  @Roles('HR', 'SAFETY', 'APPROVER')
  byType() {
    return this.dashboard.byVisitorType();
  }

  @Get('breakdown')
  @Roles('HR', 'SAFETY', 'APPROVER')
  breakdown() {
    return this.dashboard.breakdown();
  }

  @Get('export')
  @Roles('HR')
  async export(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Res() res: Response) {
    const csv = await this.dashboard.exportCsv(from, to);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="visitor-requests-${todayBkk()}.csv"`);
    res.send(csv);
  }
}
