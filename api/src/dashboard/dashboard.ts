import { Controller, Get, Injectable, Query, Res } from '@nestjs/common';
import { Prisma, RequestStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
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
    const [assess, approve, hr, returned, gateIssues] = await Promise.all([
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
      // people held at a gate after a failed exit check (หน้า ปัญหาขาออก)
      hasRole(user, 'HR') ? this.prisma.gateIssue.count({ where: { releasedAt: null } }) : 0,
    ]);
    return { assess, approve, hr, returned, gateIssues };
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

  /** People at the gates today: still expected, inside now, already left (ป้อม 1 exits), and the total. */
  async gateToday() {
    const today = todayBkk();
    const day = parseDateOnly(today);
    const start = new Date(`${today}T00:00:00+07:00`);
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const [waiting, inside, left] = await Promise.all([
      this.prisma.requestVisitor.count({
        where: {
          gateStatus: 'NOT_ARRIVED',
          request: { status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateFrom: { lte: day }, visitDateTo: { gte: day } },
        },
      }),
      this.prisma.requestVisitor.count({ where: { gateStatus: 'INSIDE' } }),
      this.prisma.gateLog.findMany({
        where: { direction: 'OUT', loggedAt: { gte: start, lt: end }, NOT: { gate: 'FACTORY' } },
        select: { visitorId: true },
        distinct: ['visitorId'],
      }),
    ]);
    return { waiting, inside, left: left.length, total: waiting + inside + left.length };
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

  async exportXlsx(from?: string, to?: string) {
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
        approvalDepartment: { select: { name: true } },
        visitors: { orderBy: { seq: 'asc' } },
        assessments: { where: { isCurrent: true }, select: { riskLevel: true } },
      },
      orderBy: { requestNo: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ระบบขออนุญาตเข้าพื้นที่';
    const ws = wb.addWorksheet('คำขอเข้าพื้นที่', { views: [{ state: 'frozen', ySplit: 4, xSplit: 2 }] });
    const cols: { header: string; key: string; width: number; center?: boolean; date?: boolean }[] = [
      { header: 'ลำดับ', key: 'no', width: 7, center: true },
      { header: 'เลขที่คำขอ', key: 'requestNo', width: 13, center: true },
      { header: 'สถานะ', key: 'status', width: 22 },
      { header: 'วันที่เข้า', key: 'from', width: 13, center: true, date: true },
      { header: 'ถึงวันที่', key: 'to', width: 13, center: true, date: true },
      { header: 'เวลา', key: 'time', width: 14, center: true },
      { header: 'ผู้ขออนุญาต', key: 'applicant', width: 24 },
      { header: 'หน่วยงาน / บริษัท', key: 'org', width: 28 },
      { header: 'ประเภท', key: 'type', width: 26 },
      { header: 'วัตถุประสงค์', key: 'purpose', width: 40 },
      { header: 'จำนวนคน', key: 'count', width: 10, center: true },
      { header: 'รายชื่อผู้เข้าพื้นที่', key: 'names', width: 36 },
      { header: 'ทะเบียนรถ', key: 'plates', width: 18 },
      { header: 'ระดับความเสี่ยง', key: 'risk', width: 14, center: true },
      { header: 'พนักงานผู้พาเข้า', key: 'host', width: 24 },
      { header: 'หน่วยงานผู้พาเข้า', key: 'dept', width: 26 },
      { header: 'ฝ่ายที่ไปทำงาน', key: 'workDept', width: 26 },
      { header: 'โซนที่เข้า', key: 'zone', width: 20 },
      { header: 'ผู้อนุมัติ', key: 'approver', width: 24 },
      { header: 'วันที่ส่งคำขอ', key: 'submitted', width: 17, center: true, date: true },
      { header: 'วันที่อนุมัติ', key: 'approved', width: 17, center: true, date: true },
    ];
    ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
    const last = cols.length;

    ws.mergeCells(1, 1, 1, last);
    ws.getCell('A1').value = 'รายงานคำขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน — บริษัท น้ำตาลสุรินทร์ จำกัด';
    ws.getCell('A1').font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FF0F2A5C' } };
    ws.mergeCells(2, 1, 2, last);
    const range = from || to ? `วันที่เข้าพื้นที่ ${from || 'เริ่มต้น'} ถึง ${to || 'ปัจจุบัน'}` : 'ทุกช่วงเวลา';
    ws.getCell('A2').value = `${range} · จำนวน ${requests.length} คำขอ · ออกรายงาน ${todayBkk()}`;
    ws.getCell('A2').font = { name: 'Tahoma', size: 10, color: { argb: 'FF64748B' } };
    ws.getRow(1).height = 26;

    const head = ws.getRow(4);
    cols.forEach((c, i) => (head.getCell(i + 1).value = c.header));
    head.height = 28;
    head.eachCell((cell) => {
      cell.font = { name: 'Tahoma', bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FF0F2A5C' } } };
    });

    const RISK_TH: Record<string, string> = { LOW: 'ต่ำ', MEDIUM: 'ปานกลาง', HIGH: 'สูง' };
    const STATUS_FILL: Record<string, string> = {
      APPROVED: 'FFDCFCE7', IN_PROGRESS: 'FFCFFAFE', COMPLETED: 'FFDBEAFE',
      REJECTED: 'FFFEE2E2', CANCELLED: 'FFF1F5F9', EXPIRED: 'FFF1F5F9',
    };
    const RISK_FILL: Record<string, string> = { LOW: 'FFDCFCE7', MEDIUM: 'FFFEF3C7', HIGH: 'FFFEE2E2' };
    const bkk = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3_600_000) : null);

    requests.forEach((r, idx) => {
      const risk = r.assessments[0]?.riskLevel;
      const row = ws.addRow({
        no: idx + 1,
        requestNo: r.requestNo,
        status: STATUS_TH[r.status],
        from: r.visitDateFrom,
        to: r.visitDateTo,
        time: `${r.timeFrom} - ${r.timeTo}`,
        applicant: r.applicantName,
        org: r.applicantOrg,
        type: r.visitorTypeOther ? `${r.visitorType.name}: ${r.visitorTypeOther}` : r.visitorType.name,
        purpose: r.purpose,
        count: r.visitorCount,
        names: r.visitors.map((v) => v.fullName).join('\n'),
        plates: r.visitors.map((v) => v.vehiclePlate).filter(Boolean).join('\n'),
        risk: risk ? RISK_TH[risk] : '-',
        host: r.requester.fullName,
        dept: r.department?.name ?? '',
        workDept: r.approvalDepartment?.name ?? '',
        zone: r.factoryAccess === false ? 'เฉพาะโซนออฟฟิศ' : 'ออฟฟิศ + โรงงาน',
        approver: r.approver?.fullName ?? '',
        submitted: bkk(r.submittedAt),
        approved: bkk(r.approvedAt),
      });
      row.font = { name: 'Tahoma', size: 10 };
      row.eachCell({ includeEmpty: true }, (cell, n) => {
        const c = cols[n - 1];
        if (!c) return;
        cell.alignment = { vertical: 'top', horizontal: c.center ? 'center' : 'left', wrapText: true };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } } };
        if (c.key === 'from' || c.key === 'to') cell.numFmt = 'dd/mm/yyyy';
        if (c.key === 'submitted' || c.key === 'approved') cell.numFmt = 'dd/mm/yyyy hh:mm';
      });
      const fill = (key: string, argb?: string) => {
        if (!argb) return;
        row.getCell(key).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
      };
      fill('status', STATUS_FILL[r.status]);
      fill('risk', risk && RISK_FILL[risk]);
      if (idx % 2) {
        row.eachCell({ includeEmpty: true }, (cell) => {
          if (!cell.fill || cell.fill.type !== 'pattern') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        });
      }
    });

    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: last } };
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    return Buffer.from(await wb.xlsx.writeBuffer());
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
  @Roles('HR', 'APPROVER')
  monthly() {
    return this.dashboard.monthly();
  }

  @Get('by-type')
  @Roles('HR', 'APPROVER')
  byType() {
    return this.dashboard.byVisitorType();
  }

  @Get('gate-today')
  @Roles('HR', 'APPROVER')
  gateToday() {
    return this.dashboard.gateToday();
  }

  @Get('breakdown')
  @Roles('HR', 'APPROVER')
  breakdown() {
    return this.dashboard.breakdown();
  }

  @Get('export')
  @Roles('HR')
  async export(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Res() res: Response) {
    const file = await this.dashboard.exportXlsx(from, to);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="visitor-requests-${todayBkk()}.xlsx"`);
    res.send(file);
  }
}
