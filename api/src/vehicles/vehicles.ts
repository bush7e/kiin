import { BadRequestException, Controller, Get, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { parseDateOnly, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { typeLabels } from '../common/visitor-type';
import { FACTORY_LIMIT_MIN, minutesSince, orgKeyOf, pastOverstays, plateKeyOf } from '../gate/factory-timer';
import { buildVehiclesXlsx, EXPORT_MAX_DAYS } from './vehicles-export';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayRange = (day: string) => {
  const start = new Date(`${day}T00:00:00+07:00`);
  return { gte: start, lt: new Date(start.getTime() + 24 * 3600 * 1000) };
};

/**
 * ธุรการ (CLERK, user 14 ธ.ค. 2569): cars coming in on a day — zone, company and what was filled in on the form, the ป้อม 1 / ป้อม 2
 * times, cars over 60 minutes in the factory zone, and the overstay history (repeat offences by plate / company).
 * Read-only: ธุรการ has no approval step.
 */
@Controller('vehicles')
@Roles('CLERK')
export class VehiclesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('day')
  async day(@Query('date') date?: string) {
    const day = date && DATE.test(date) ? date : todayBkk();
    const d = parseDateOnly(day);
    const cars = await this.prisma.requestVehicle.findMany({
      where: { request: { status: { in: ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'] }, visitDateFrom: { lte: d }, visitDateTo: { gte: d } } },
      orderBy: [{ requestId: 'asc' }, { seq: 'asc' }],
      include: {
        visitors: { orderBy: { seq: 'asc' }, select: { id: true, fullName: true, position: true, gateStatus: true, inFactory: true, addedLateAt: true, visitorType: { select: { name: true } }, visitorTypeOther: true } },
        request: {
          select: {
            id: true, requestNo: true, status: true, applicantName: true, applicantOrg: true, applicantPhone: true, purpose: true,
            visitDateFrom: true, visitDateTo: true, timeFrom: true, timeTo: true, visitorTypeOther: true,
            visitorType: { select: { name: true } }, requester: { select: { fullName: true, phone: true } },
            approvalDepartment: { select: { name: true } }, areas: { select: { area: { select: { name: true } } } }, areaOther: true,
          },
        },
      },
    });
    const visitorIds = cars.flatMap((c) => c.visitors.map((v) => v.id));
    const logs = visitorIds.length
      ? await this.prisma.gateLog.findMany({
          where: { visitorId: { in: visitorIds }, loggedAt: dayRange(day) },
          orderBy: { loggedAt: 'asc' },
          select: { visitorId: true, direction: true, gate: true, gateName: true, loggedAt: true },
        })
      : [];
    const overToday = await this.prisma.factoryOverstay.findMany({ where: { enteredAt: dayRange(day) }, select: { vehicleId: true, minutes: true, exitedAt: true } });
    const past = await pastOverstays(this.prisma, cars.map((c) => c.plate), cars.map((c) => c.request.applicantOrg));
    const isFactory = (l: { gate: string | null; gateName: string | null }) => l.gate === 'FACTORY' || (!l.gate && !!l.gateName?.includes('ป้อม 2'));

    const rows = cars.map((c) => {
      const ids = new Set(c.visitors.map((v) => v.id));
      const mine = logs.filter((l) => ids.has(l.visitorId));
      const p1 = mine.filter((l) => !isFactory(l));
      const p2 = mine.filter((l) => isFactory(l));
      const over = overToday.filter((o) => o.vehicleId === c.id);
      // "before" = overstays on other requests (this visit's own overstay is shown separately)
      const plateBefore = past.plate(c.plate, c.request.id);
      const orgBefore = past.org(c.request.applicantOrg, c.request.id);
      const r = c.request;
      return {
        id: c.id,
        plate: c.plate,
        factoryAccess: c.factoryAccess,
        addedLateAt: c.addedLateAt,
        riders: c.visitors.map((v) => ({ fullName: v.fullName, position: v.position, gateStatus: v.gateStatus, inFactory: v.inFactory, addedLateAt: v.addedLateAt })),
        entrance: { firstIn: p1.find((l) => l.direction === 'IN')?.loggedAt ?? null, lastOut: [...p1].reverse().find((l) => l.direction === 'OUT')?.loggedAt ?? null },
        factory: {
          firstIn: p2.find((l) => l.direction === 'IN')?.loggedAt ?? null,
          lastOut: [...p2].reverse().find((l) => l.direction === 'OUT')?.loggedAt ?? null,
          inNowSince: c.factoryInAt,
          minutesNow: c.factoryInAt ? minutesSince(c.factoryInAt) : null,
        },
        overstays: over.map((o) => ({ minutes: o.minutes, exitedAt: o.exitedAt })),
        pastPlate: plateBefore,
        pastOrg: orgBefore,
        request: {
          id: r.id, requestNo: r.requestNo, status: r.status, applicantName: r.applicantName, applicantOrg: r.applicantOrg, applicantPhone: r.applicantPhone,
          purpose: r.purpose, visitDateFrom: r.visitDateFrom, visitDateTo: r.visitDateTo, timeFrom: r.timeFrom, timeTo: r.timeTo,
          visitorType: typeLabels({ ...r, visitors: c.visitors }).join(' · '), host: r.requester, approvalDepartment: r.approvalDepartment?.name ?? null,
          areas: [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])],
        },
      };
    });
    return {
      date: day,
      limitMin: FACTORY_LIMIT_MIN,
      summary: {
        cars: rows.length,
        factory: rows.filter((r) => r.factoryAccess).length,
        office: rows.filter((r) => r.factoryAccess === false).length,
        arrived: rows.filter((r) => r.entrance.firstIn).length,
        inFactoryNow: rows.filter((r) => r.factory.inNowSince).length,
        overNow: rows.filter((r) => (r.factory.minutesNow ?? 0) >= FACTORY_LIMIT_MIN).length,
        overToday: rows.filter((r) => r.overstays.length).length,
        companies: new Set(rows.map((r) => orgKeyOf(r.request.applicantOrg))).size,
      },
      rows,
    };
  }

  /** Excel of a date range: cars, the people in them, overstays (user, 19 ธ.ค. 2569). Has names and phone numbers, so every download is audited. */
  @Get('export')
  async exportXlsx(@CurrentUser() user: AuthUser, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @Res() res: Response) {
    const valid = (s?: string): s is string => !!s && DATE.test(s) && !Number.isNaN(parseDateOnly(s).getTime());
    if (!valid(from) || !valid(to)) throw new BadRequestException('เลือกวันที่เริ่มและวันที่สิ้นสุด');
    const days = (parseDateOnly(to).getTime() - parseDateOnly(from).getTime()) / 86_400_000 + 1;
    if (days < 1) throw new BadRequestException('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
    if (days > EXPORT_MAX_DAYS) throw new BadRequestException('เลือกได้ไม่เกิน 1 ปีต่อไฟล์');
    const { file, ...count } = await buildVehiclesXlsx(this.prisma, from, to);
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'Vehicle', entityId: 'export', action: 'EXPORT', newData: { from, to, ...count } } });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vehicles-${from}${from === to ? '' : `-to-${to}`}.xlsx"`);
    res.send(file);
  }

  /** Every overstay on record, newest first, with how often that plate / company has done it. */
  @Get('overstays')
  async overstays(@Query('q') q?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('page') pageQ?: string) {
    // 50 a page (user, 18 ธ.ค. 2569)
    const page = Math.max(1, Math.floor(Number(pageQ)) || 1);
    const pageSize = 50;
    const term = q?.trim();
    const where: Prisma.FactoryOverstayWhereInput = {
      ...(term && {
        OR: [
          { plateKey: { contains: plateKeyOf(term) } },
          { applicantOrg: { contains: term, mode: 'insensitive' } },
          { requestNo: { contains: term } },
        ],
      }),
      ...((from && DATE.test(from)) || (to && DATE.test(to))
        ? { enteredAt: { ...(from && DATE.test(from) && { gte: dayRange(from).gte }), ...(to && DATE.test(to) && { lt: dayRange(to).lt }) } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.factoryOverstay.findMany({ where, orderBy: { enteredAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { vehicle: { select: { factoryInAt: true } } } }),
      this.prisma.factoryOverstay.count({ where }),
    ]);
    const all = await this.prisma.factoryOverstay.groupBy({ by: ['plateKey'], _count: true });
    const allOrg = await this.prisma.factoryOverstay.groupBy({ by: ['orgKey'], _count: true });
    const nPlate = new Map(all.map((x) => [x.plateKey, x._count]));
    const nOrg = new Map(allOrg.map((x) => [x.orgKey, x._count]));
    const items = rows.map((r) => ({
      id: r.id, requestId: r.requestId, requestNo: r.requestNo, plate: r.plate, applicantOrg: r.applicantOrg,
      enteredAt: r.enteredAt, exitedAt: r.exitedAt,
      // still in the factory zone on this same stay → count up live; otherwise the minutes recorded
      stillIn: !r.exitedAt && r.vehicle?.factoryInAt?.getTime() === r.enteredAt.getTime(),
      minutes: !r.exitedAt && r.vehicle?.factoryInAt?.getTime() === r.enteredAt.getTime() ? minutesSince(r.enteredAt) : r.minutes,
      plateCount: nPlate.get(r.plateKey) ?? 1,
      orgCount: nOrg.get(r.orgKey) ?? 1,
    }));
    return { items, total, page, pageSize };
  }
}
