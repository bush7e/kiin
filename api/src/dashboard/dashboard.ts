import { BadRequestException, Controller, Get, Injectable, Query, Res } from '@nestjs/common';
import { Prisma, RequestStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import { cameWith, entranceInPlates } from '../common/plates';
import { Response } from 'express';
import { AuthUser, CurrentUser, hasRole, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { SAFETY_QUEUE } from '../common/settings';
import { typeLabels } from '../common/visitor-type';
import { visibleRequests } from '../common/visibility';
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
  PENDING_APPROVAL: 'รอผู้จัดการฝ่ายอนุมัติ',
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

  /** Whose requests the home page and the reports are about: the ones this user may open (common/visibility.ts). */
  private async scope(user: AuthUser): Promise<Prisma.RequestWhereInput> {
    // ธุรการ alone works with cars; their home page is about their own requests
    if (!hasRole(user, 'SAFETY', 'APPROVER', 'HR') && user.roles.includes('CLERK')) return { requesterId: user.id };
    const visible = await visibleRequests(this.prisma, user);
    return hasRole(user, 'SAFETY', 'APPROVER', 'HR') ? { AND: [visible], status: { not: 'DRAFT' } } : visible;
  }

  /** People-at-the-gate numbers: a ผู้จัดการฝ่าย gets those of their own unit, everyone else the whole factory. */
  private async gateScope(user: AuthUser): Promise<Prisma.RequestWhereInput> {
    return hasRole(user, 'APPROVER') ? this.scope(user) : {};
  }

  async summary(user: AuthUser) {
    const scope: Prisma.RequestWhereInput = { ...(await this.scope(user)), status: { not: 'DRAFT' } };
    const atGate = await this.gateScope(user);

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
      this.prisma.requestVisitor.count({ where: { gateStatus: 'INSIDE', request: atGate } }),
      this.prisma.requestVisitor.count({
        where: {
          // month cards (ยื่นเอง): after their first day only the people who came count
          NOT: { gateStatus: 'NOT_ARRIVED', request: { selfSubmitted: true, visitDateFrom: { lt: parseDateOnly(today) } } },
          request: {
            AND: [atGate],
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
    const [assess, approve, hr, returned, gateIssues, idCards, invites] = await Promise.all([
      hasRole(user, 'SAFETY') ? this.prisma.request.count({ where: SAFETY_QUEUE }) : 0,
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
      // ID cards recorded at ป้อม 1 that HR has not copied yet (หน้า ข้อมูลบัตรผู้เข้าพื้นที่)
      hasRole(user, 'HR') ? this.prisma.requestVisitor.count({ where: { idCardNo: { not: null }, hrRecordedAt: null, request: { status: { not: 'DRAFT' } } } }) : 0,
      // parties that filled in their link and wait for this employee to take it (หน้า ลิงก์ให้ผู้มาเยือนกรอก)
      this.prisma.visitorInvite.count({ where: { hostId: user.id, status: 'SUBMITTED' } }),
    ]);
    return { assess, approve, hr, returned, gateIssues, idCards, invites };
  }

  async recent(user: AuthUser) {
    const where = await this.scope(user);
    return this.prisma.request.findMany({ where, include: requestListInclude, orderBy: { createdAt: 'desc' }, take: 5 });
  }

  /** Requests submitted per month for the last 12 months (Thai time). */
  async monthly(user: AuthUser) {
    const months: string[] = [];
    const d = new Date(`${todayBkk().slice(0, 7)}-01T00:00:00Z`);
    for (let i = 11; i >= 0; i--) {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      months.push(m.toISOString().slice(0, 7));
    }
    const since = new Date(`${months[0]}-01T00:00:00+07:00`);

    const rows = (
      await this.prisma.request.findMany({ where: { AND: [await this.scope(user)], submittedAt: { gte: since } }, select: { status: true, submittedAt: true } })
    ).map((r) => ({ status: r.status, month: new Date(r.submittedAt!.getTime() + 7 * 3_600_000).toISOString().slice(0, 7) })); // Thai time
    return months.map((month) => {
      const inMonth = rows.filter((r) => r.month === month);
      const sum = (statuses?: RequestStatus[]) =>
        inMonth.filter((r) => !statuses || statuses.includes(r.status)).length;
      return { month, total: sum(), approved: sum(GROUPS.approved), rejected: sum(GROUPS.rejected) };
    });
  }

  async byVisitorType(user: AuthUser) {
    const scope = await this.scope(user);
    const [groups, types] = await Promise.all([
      this.prisma.request.groupBy({ by: ['visitorTypeId'], where: { AND: [scope], status: { not: 'DRAFT' } }, _count: true }),
      this.prisma.visitorType.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);
    return types.map((t) => ({ name: t.name, count: groups.find((g) => g.visitorTypeId === t.id)?._count ?? 0 }));
  }

  /** A past day at ป้อม 1: expected that day, came in, went out, and who never came. */
  async gateDay(user: AuthUser, date: string) {
    const scope = await this.gateScope(user);
    const day = parseDateOnly(date);
    const start = new Date(`${date}T00:00:00+07:00`);
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const logs = (direction: 'IN' | 'OUT') =>
      this.prisma.gateLog.findMany({
        where: { direction, loggedAt: { gte: start, lt: end }, NOT: { gate: 'FACTORY' }, visitor: { request: scope } },
        select: { visitorId: true },
        distinct: ['visitorId'],
      });
    const [expected, came, left, submitted] = await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: {
          request: { AND: [scope], status: { in: ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'] }, visitDateFrom: { lte: day }, visitDateTo: { gte: day },
            NOT: { selfSubmitted: true, visitDateFrom: { lt: day } } },
        },
        select: { id: true, requestId: true },
      }),
      logs('IN'),
      logs('OUT'),
      this.submittedOn(scope, start, end),
    ]);
    const cameIds = new Set(came.map((c) => c.visitorId));
    const noShow = expected.filter((v) => !cameIds.has(v.id)).length;
    const requests = new Set(expected.map((v) => v.requestId)).size;
    return { date, expected: expected.length, came: came.length, left: left.length, noShow, requests, submitted };
  }

  /** Requests sent in (submitted) during [start, end) — shown on the reports hero (user, 24 ธ.ค. 2569). */
  private submittedOn(scope: Prisma.RequestWhereInput, start: Date, end: Date) {
    return this.prisma.request.count({ where: { AND: [scope], submittedAt: { gte: start, lt: end }, status: { not: 'DRAFT' } } });
  }

  /** People at the gates today: still expected, inside now, already left (ป้อม 1 exits), and the total. */
  async gateToday(user: AuthUser) {
    const scope = await this.gateScope(user);
    const today = todayBkk();
    const day = parseDateOnly(today);
    const start = new Date(`${today}T00:00:00+07:00`);
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const [waiting, inside, left, submitted] = await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: {
          gateStatus: 'NOT_ARRIVED',
          request: { AND: [scope], status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateFrom: { lte: day }, visitDateTo: { gte: day },
            // month cards (ยื่นเอง) are not "expected today" after their first day
            NOT: { selfSubmitted: true, visitDateFrom: { lt: day } } },
        },
        select: { requestId: true },
      }),
      this.prisma.requestVisitor.findMany({ where: { gateStatus: 'INSIDE', request: scope }, select: { requestId: true } }),
      this.prisma.gateLog.findMany({
        where: { direction: 'OUT', loggedAt: { gte: start, lt: end }, NOT: { gate: 'FACTORY' }, visitor: { request: scope } },
        select: { visitorId: true, visitor: { select: { requestId: true } } },
        distinct: ['visitorId'],
      }),
      this.submittedOn(scope, start, end),
    ]);
    // requests behind "ทั้งหมดวันนี้": the same people, counted by their request
    const requests = new Set([...waiting, ...inside, ...left.map((l) => l.visitor)].map((v) => v.requestId)).size;
    return { waiting: waiting.length, inside: inside.length, left: left.length, total: waiting.length + inside.length + left.length, requests, submitted };
  }

  /** Everything the reports page shows besides the two charts: totals, rankings and turnaround time. */
  async breakdown(user: AuthUser) {
    const scope = await this.scope(user);
    const real: Prisma.RequestWhereInput = { AND: [scope], status: { not: 'DRAFT' } };
    const [byStatus, byDept, areas, topOrgs, risks, decided, visitors, requests] = await Promise.all([
      this.prisma.request.groupBy({ by: ['status'], where: real, _count: true }),
      this.prisma.request.groupBy({ by: ['approvalDepartmentId'], where: real, _count: true }),
      this.prisma.requestArea.groupBy({ by: ['areaId'], where: { request: real }, _count: true }),
      this.prisma.request.groupBy({ by: ['applicantOrg'], where: real, _count: true, orderBy: { _count: { applicantOrg: 'desc' } }, take: 5 }),
      this.prisma.riskAssessment.groupBy({ by: ['riskLevel'], where: { isCurrent: true, request: real }, _count: true }),
      this.prisma.request.findMany({ where: { AND: [scope], approvedAt: { not: null }, submittedAt: { not: null } }, select: { submittedAt: true, approvedAt: true } }),
      this.prisma.request.aggregate({ where: { AND: [scope], status: { in: ['APPROVED', 'IN_PROGRESS', 'COMPLETED'] } }, _sum: { visitorCount: true } }),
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
        visitors: { orderBy: { seq: 'asc' }, include: { visitorType: { select: { name: true } }, gateLogs: entranceInPlates } },
        assessments: { where: { isCurrent: true }, select: { riskLevel: true } },
      },
      orderBy: { requestNo: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ระบบขออนุญาตเข้าพื้นที่';
    const HEAD_ROW = 6;
    const ws = wb.addWorksheet('คำขอเข้าพื้นที่', {
      views: [{ state: 'frozen', ySplit: HEAD_ROW, xSplit: 2, showGridLines: false }],
      properties: { defaultRowHeight: 20 },
    });
    type Col = { header: string; key: string; width: number; center?: boolean };
    // Columns in three bands so the reader can find things: the request, the visitors, who brought / approved them.
    const groups: { title: string; fill: string; cols: Col[] }[] = [
      {
        title: 'คำขอ', fill: 'FF0F2A5C', cols: [
          { header: 'ลำดับ', key: 'no', width: 8, center: true },
          { header: 'เลขที่คำขอ', key: 'requestNo', width: 14, center: true },
          { header: 'สถานะ', key: 'status', width: 22, center: true },
          { header: 'วันที่เข้า', key: 'from', width: 12, center: true },
          { header: 'ถึงวันที่', key: 'to', width: 12, center: true },
          { header: 'เวลา', key: 'time', width: 13, center: true },
        ],
      },
      {
        title: 'บุคคลภายนอก', fill: 'FF0369A1', cols: [
          { header: 'หน่วยงาน / บริษัท', key: 'org', width: 30 },
          { header: 'ผู้ขออนุญาต', key: 'applicant', width: 22 },
          { header: 'ประเภท', key: 'type', width: 32 },
          { header: 'วัตถุประสงค์', key: 'purpose', width: 36 },
          { header: 'จำนวน (คน)', key: 'count', width: 9, center: true },
          { header: 'รายชื่อผู้เข้าพื้นที่', key: 'names', width: 30 },
          { header: 'ทะเบียนรถ', key: 'plates', width: 18 },
          { header: 'โซนที่เข้า', key: 'zone', width: 18, center: true },
        ],
      },
      {
        title: 'ผู้พาเข้าและการอนุมัติ', fill: 'FF475569', cols: [
          { header: 'พนักงานผู้พาเข้า', key: 'host', width: 22 },
          { header: 'หน่วยงานผู้พาเข้า', key: 'dept', width: 24 },
          { header: 'หน่วยงานต้นสังกัด (ผู้อนุมัติ)', key: 'workDept', width: 24 },
          { header: 'ความเสี่ยง', key: 'risk', width: 11, center: true },
          { header: 'ผู้อนุมัติ', key: 'approver', width: 22 },
          { header: 'ส่งคำขอเมื่อ', key: 'submitted', width: 17, center: true },
          { header: 'อนุมัติเมื่อ', key: 'approved', width: 17, center: true },
        ],
      },
    ];
    const cols = groups.flatMap((g) => g.cols);
    ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
    const last = cols.length;
    const FONT = 'Tahoma';
    const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const thin = (argb = 'FFE2E8F0'): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb } });

    // Dates in Thai style with the Buddhist year (06/11/2569), as people here read them.
    const thDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${Number(iso.slice(0, 4)) + 543}`;
    const thDateTime = (d: Date | null) => {
      if (!d) return '';
      const iso = new Date(d.getTime() + 7 * 3_600_000).toISOString();
      return `${thDate(iso)} ${iso.slice(11, 16)}`;
    };

    // ----- title -----
    ws.mergeCells(1, 1, 1, last);
    const title = ws.getCell(1, 1);
    title.value = 'รายงานคำขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน';
    title.font = { name: FONT, size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    title.fill = solid('FF0F2A5C');
    title.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(1).height = 34;
    ws.mergeCells(2, 1, 2, last);
    const sub = ws.getCell(2, 1);
    const range = from || to
      ? `วันที่เข้าพื้นที่ ${from ? thDate(from) : 'เริ่มต้น'} ถึง ${to ? thDate(to) : 'ปัจจุบัน'}`
      : 'ทุกช่วงเวลา';
    sub.value = `บริษัท น้ำตาลสุรินทร์ จำกัด  ·  ${range}  ·  ออกรายงานวันที่ ${thDate(todayBkk())}  ·  แบบฟอร์มอ้างอิง FM-51110-60`;
    sub.font = { name: FONT, size: 10, color: { argb: 'FFDBEAFE' } };
    sub.fill = solid('FF0F2A5C');
    sub.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(2).height = 22;

    // ----- summary strip: big numbers per status family -----
    const fam = (statuses: RequestStatus[]) => requests.filter((r) => statuses.includes(r.status)).length;
    const kpis: { label: string; value: number; fill: string; font: string }[] = [
      { label: 'คำขอทั้งหมด', value: requests.length, fill: 'FFF1F5F9', font: 'FF0F2A5C' },
      { label: 'อนุมัติ / เข้าพื้นที่แล้ว', value: fam(GROUPS.approved), fill: 'FFDCFCE7', font: 'FF166534' },
      { label: 'รอดำเนินการ', value: fam(GROUPS.pending), fill: 'FFFEF3C7', font: 'FF92400E' },
      { label: 'ไม่อนุมัติ', value: fam(GROUPS.rejected), fill: 'FFFEE2E2', font: 'FF991B1B' },
      { label: 'ยกเลิก / หมดอายุ', value: fam(GROUPS.cancelled), fill: 'FFF1F5F9', font: 'FF64748B' },
      { label: 'ผู้เข้าพื้นที่ (คน)', value: requests.reduce((n, r) => n + r.visitorCount, 0), fill: 'FFE0F2FE', font: 'FF075985' },
    ];
    ws.getRow(3).height = 8;
    ws.getRow(4).height = 38;
    // spread the boxes over the first columns, about 3 columns each
    let c0 = 1;
    for (const k of kpis) {
      const span = c0 === 1 ? 3 : 2;
      ws.mergeCells(4, c0, 4, c0 + span - 1);
      const cell = ws.getCell(4, c0);
      cell.value = { richText: [
        { text: `${k.value.toLocaleString('th-TH')}  `, font: { name: FONT, size: 16, bold: true, color: { argb: k.font } } },
        { text: k.label, font: { name: FONT, size: 10, color: { argb: k.font } } },
      ] };
      cell.fill = solid(k.fill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { top: thin('FFFFFFFF'), left: thin('FFFFFFFF'), bottom: thin('FFFFFFFF'), right: thin('FFFFFFFF') };
      c0 += span;
    }
    ws.getRow(5).height = 8;

    // ----- two header rows: band + column names -----
    const band = ws.getRow(HEAD_ROW - 1);
    band.height = 20;
    const head = ws.getRow(HEAD_ROW);
    head.height = 30;
    let start = 1;
    for (const g of groups) {
      const end = start + g.cols.length - 1;
      ws.mergeCells(HEAD_ROW - 1, start, HEAD_ROW - 1, end);
      const cell = band.getCell(start);
      cell.value = g.title;
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = solid(g.fill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      g.cols.forEach((c, i) => {
        const h = head.getCell(start + i);
        h.value = c.header;
        h.font = { name: FONT, size: 10, bold: true, color: { argb: 'FF0F172A' } };
        h.fill = solid('FFE2E8F0');
        h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        h.border = { bottom: { style: 'medium', color: { argb: g.fill } }, right: thin('FFFFFFFF') };
      });
      start = end + 1;
    }

    // ----- data -----
    const RISK_TH: Record<string, string> = { LOW: 'ต่ำ', MEDIUM: 'ปานกลาง', HIGH: 'สูง' };
    const STATUS_STYLE: Record<RequestStatus, [string, string]> = {
      DRAFT: ['FFF1F5F9', 'FF64748B'],
      PENDING_APPROVAL: ['FFFEF3C7', 'FF92400E'],
      PENDING_HR: ['FFFEF3C7', 'FF92400E'],
      PENDING_SAFETY: ['FFFEF3C7', 'FF92400E'],
      RETURNED: ['FFFFEDD5', 'FF9A3412'],
      APPROVED: ['FFDCFCE7', 'FF166534'],
      IN_PROGRESS: ['FFDBEAFE', 'FF1E40AF'],
      COMPLETED: ['FFCCFBF1', 'FF115E59'],
      REJECTED: ['FFFEE2E2', 'FF991B1B'],
      CANCELLED: ['FFF1F5F9', 'FF64748B'],
      EXPIRED: ['FFF1F5F9', 'FF64748B'],
    };
    const RISK_STYLE: Record<string, [string, string]> = {
      LOW: ['FFDCFCE7', 'FF166534'], MEDIUM: ['FFFEF3C7', 'FF92400E'], HIGH: ['FFFEE2E2', 'FF991B1B'],
    };

    requests.forEach((r, idx) => {
      const risk = r.assessments[0]?.riskLevel;
      const row = ws.addRow({
        no: idx + 1,
        requestNo: r.requestNo,
        status: STATUS_TH[r.status],
        from: thDate(dateOnly(r.visitDateFrom)),
        to: thDate(dateOnly(r.visitDateTo)),
        time: `${r.timeFrom}–${r.timeTo}`,
        org: r.applicantOrg,
        applicant: r.applicantName,
        type: typeLabels(r).join('\n'),
        purpose: r.purpose,
        count: r.visitorCount,
        names: r.visitors.map((v, i) => `${i + 1}. ${v.fullName}`).join('\n'),
        // the car seen at ป้อม 1 when the guard corrected it: "ขข 2222 (ในคำขอ: กก 1111)" (user, 18 ธ.ค. 2569)
        plates: [...new Set(r.visitors.map((v) => cameWith(v.vehiclePlate, v.gateLogs).label).filter(Boolean))].join('\n') || '-',
        zone: r.factoryAccess === false ? 'โซนนอก (ออฟฟิศ)' : 'โซนใน (โรงงาน)',
        host: r.requester.fullName,
        dept: r.department?.name ?? '',
        workDept: r.approvalDepartment?.name ?? '',
        risk: risk ? RISK_TH[risk] : '-',
        approver: r.approver?.fullName ?? '',
        submitted: thDateTime(r.submittedAt),
        approved: thDateTime(r.approvedAt),
      });
      const stripe = idx % 2 ? 'FFF8FAFC' : 'FFFFFFFF';
      row.eachCell({ includeEmpty: true }, (cell, n) => {
        const c = cols[n - 1];
        if (!c) return;
        cell.font = { name: FONT, size: 10, color: { argb: 'FF1E293B' } };
        cell.fill = solid(stripe);
        cell.alignment = { vertical: 'middle', horizontal: c.center ? 'center' : 'left', wrapText: true, indent: c.center ? 0 : 1 };
        cell.border = { bottom: thin(), right: thin('FFF1F5F9') };
      });
      row.getCell('requestNo').font = { name: FONT, size: 10, bold: true, color: { argb: 'FF0F2A5C' } };
      row.getCell('org').font = { name: FONT, size: 10, bold: true, color: { argb: 'FF1E293B' } };
      const pill = (key: string, style?: [string, string]) => {
        if (!style) return;
        const cell = row.getCell(key);
        cell.fill = solid(style[0]);
        cell.font = { name: FONT, size: 10, bold: true, color: { argb: style[1] } };
      };
      pill('status', STATUS_STYLE[r.status]);
      pill('risk', risk ? RISK_STYLE[risk] : undefined);
      for (const key of ['from', 'to', 'time', 'submitted', 'approved']) row.getCell(key).font = { name: FONT, size: 10, color: { argb: 'FF334155' } };
    });

    if (!requests.length) {
      ws.mergeCells(HEAD_ROW + 1, 1, HEAD_ROW + 1, last);
      const e = ws.getCell(HEAD_ROW + 1, 1);
      e.value = 'ไม่มีคำขอในช่วงเวลาที่เลือก';
      e.font = { name: FONT, size: 11, italic: true, color: { argb: 'FF64748B' } };
      e.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(HEAD_ROW + 1).height = 30;
    }

    ws.autoFilter = { from: { row: HEAD_ROW, column: 1 }, to: { row: HEAD_ROW, column: last } };
    ws.pageSetup = {
      orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: `${HEAD_ROW - 1}:${HEAD_ROW}`, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.2 },
    };
    ws.headerFooter = { oddFooter: '&8รายงานคำขอเข้าพื้นที่ — บริษัท น้ำตาลสุรินทร์ จำกัด&Rหน้า &P / &N' };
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
  @Roles('HR') // รายงาน: HR + ADMIN only (user, 18 ธ.ค. 2569)
  monthly(@CurrentUser() user: AuthUser) {
    return this.dashboard.monthly(user);
  }

  @Get('by-type')
  @Roles('HR') // รายงาน: HR + ADMIN only (user, 18 ธ.ค. 2569)
  byType(@CurrentUser() user: AuthUser) {
    return this.dashboard.byVisitorType(user);
  }

  @Get('gate-today')
  @Roles('HR') // รายงาน: HR + ADMIN only (user, 18 ธ.ค. 2569)
  gateToday(@CurrentUser() user: AuthUser) {
    return this.dashboard.gateToday(user);
  }

  /** ดูย้อนหลัง: one past day at ป้อม 1 (user, 22 ธ.ค. 2569) */
  @Get('gate-day')
  @Roles('HR')
  gateDay(@CurrentUser() user: AuthUser, @Query('date') date: string | undefined) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new BadRequestException('วันที่ไม่ถูกต้อง');
    if (date > todayBkk()) throw new BadRequestException('เลือกได้แค่วันนี้หรือย้อนหลัง');
    return this.dashboard.gateDay(user, date);
  }

  @Get('breakdown')
  @Roles('HR') // รายงาน: HR + ADMIN only (user, 18 ธ.ค. 2569)
  breakdown(@CurrentUser() user: AuthUser) {
    return this.dashboard.breakdown(user);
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
