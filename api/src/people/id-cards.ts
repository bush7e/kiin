import { Body, Controller, Get, HttpCode, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseIntPipe, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsBoolean } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { normalizeIdCard } from '../common/idcard';
import { dropCopyIfUnused } from '../common/idcard-copies';
import { ageFrom } from '../common/person-key';
import { PrismaService } from '../common/prisma.service';

class MarkDto {
  @IsBoolean() done!: boolean;
}

/**
 * หน้า "ข้อมูลบัตรผู้เข้าพื้นที่" (user, 12 ธ.ค. 2569): every ID card the guards recorded at ป้อม 1, for HR to copy into their own records.
 * "รอบันทึก" = HR has not ticked it yet (`hrRecordedAt` null). HR only (ADMIN passes); full ID numbers are shown here.
 */
const ID_CARD_PAGE = 50;
/** Cards still waiting this many days after the gate recorded them are marked "บันทึกแล้ว" by the system (user, 26 ธ.ค. 2569). */
export const AUTO_RECORD_DAYS = 3;

@Controller('id-cards')
@Roles('HR')
export class IdCardsController implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly prisma: PrismaService) {}
  private timer?: NodeJS.Timeout;

  onModuleInit() {
    void this.autoRecord();
    this.timer = setInterval(() => void this.autoRecord(), 5 * 60 * 1000);
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /**
   * Every 5 minutes: cards on "รอบันทึก" for AUTO_RECORD_DAYS days or more (counted from when ป้อม 1 recorded them) are marked
   * "บันทึกแล้ว" with no HR name (hrRecordedById null = ระบบบันทึกอัตโนมัติ), and their photos are deleted like HR's own tick.
   */
  async autoRecord() {
    try {
      const before = new Date(Date.now() - AUTO_RECORD_DAYS * 86_400_000);
      const rows = await this.prisma.requestVisitor.findMany({
        where: { ...this.where('pending'), OR: [{ idCardCheckedAt: { lt: before } }, { idCardCheckedAt: null, request: { createdAt: { lt: before } } }] },
        select: { id: true, idCardCopyId: true },
      });
      if (!rows.length) return;
      await this.prisma.requestVisitor.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { hrRecordedAt: new Date(), hrRecordedById: null, idCardCopyId: null } });
      for (const c of new Set(rows.map((r) => r.idCardCopyId).filter((x): x is number => !!x))) await dropCopyIfUnused(this.prisma, c);
      await this.prisma.auditLog.create({ data: { entity: 'id_card', action: 'AUTO_RECORDED', newData: { count: rows.length, days: AUTO_RECORD_DAYS } } }).catch(() => undefined);
    } catch {
      /* try again next round */
    }
  }

  private where(tab?: string, q?: string, from?: string, to?: string): Prisma.RequestVisitorWhereInput {
    const term = q?.trim();
    const idTerm = term ? normalizeIdCard(term) : '';
    const range = /^\d{4}-\d{2}-\d{2}$/;
    return {
      idCardNo: { not: null },
      request: { status: { not: 'DRAFT' } },
      ...(tab === 'done' ? { hrRecordedAt: { not: null } } : tab === 'all' ? {} : { hrRecordedAt: null }),
      ...(term && {
        OR: [
          { fullName: { contains: term, mode: 'insensitive' } },
          { idCardName: { contains: term, mode: 'insensitive' } },
          ...(idTerm ? [{ idCardNo: { contains: idTerm } }] : []),
          { request: { applicantOrg: { contains: term, mode: 'insensitive' } } },
          { request: { requestNo: { contains: term } } },
        ],
      }),
      ...((from && range.test(from)) || (to && range.test(to))
        ? {
            idCardCheckedAt: {
              ...(from && range.test(from) && { gte: new Date(`${from}T00:00:00+07:00`) }),
              ...(to && range.test(to) && { lt: new Date(parseDateOnly(to).getTime() + 86_400_000 - 7 * 3_600_000) }),
            },
          }
        : {}),
    };
  }

  private async rows(where: Prisma.RequestVisitorWhereInput, take: number, skip = 0) {
    const rows = await this.prisma.requestVisitor.findMany({
      where,
      orderBy: [{ idCardCheckedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take,
      skip,
      select: {
        id: true, fullName: true, position: true, vehiclePlate: true, idCardNo: true, idCardName: true, idCardExpiry: true, idCardDocType: true, birthDate: true, age: true,
        idCardCopyId: true, idCardCheckedAt: true, idCardCheckedById: true, hrRecordedAt: true, hrRecordedById: true, gateStatus: true,
        request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, visitDateFrom: true, visitDateTo: true, createdAt: true, requester: { select: { fullName: true } } } },
      },
    });
    const ids = [...new Set(rows.flatMap((r) => [r.idCardCheckedById, r.hrRecordedById]).filter((x): x is number => !!x))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const today = todayBkk();
    return rows.map(({ idCardCheckedById, hrRecordedById, ...r }) => ({
      ...r,
      // when the hourly sweep will mark it (still waiting only) — the page counts down to it
      autoAt: r.hrRecordedAt ? null : new Date((r.idCardCheckedAt ?? r.request.createdAt).getTime() + AUTO_RECORD_DAYS * 86_400_000),
      birthDate: r.birthDate ? dateOnly(r.birthDate) : null,
      age: r.birthDate ? ageFrom(dateOnly(r.birthDate), today) : r.age,
      idCardExpiry: r.idCardExpiry ? dateOnly(r.idCardExpiry) : null,
      expired: !!r.idCardExpiry && dateOnly(r.idCardExpiry) < today,
      checkedBy: idCardCheckedById ? users.get(idCardCheckedById) ?? null : null,
      hrBy: hrRecordedById ? users.get(hrRecordedById) ?? null : r.hrRecordedAt ? 'ระบบบันทึกอัตโนมัติ' : null,
    }));
  }

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query('tab') tab?: string, @Query('q') q?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('page') pageQ?: string) {
    const where = this.where(tab, q, from, to);
    // 50 a page (user, 18 ธ.ค. 2569)
    const page = Math.max(1, Math.floor(Number(pageQ)) || 1);
    const [items, pending, total] = await Promise.all([
      this.rows(where, ID_CARD_PAGE, (page - 1) * ID_CARD_PAGE),
      this.prisma.requestVisitor.count({ where: this.where('pending') }),
      this.prisma.requestVisitor.count({ where }),
    ]);
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'id_card', action: 'LIST', newData: { tab: tab ?? 'pending', q: q ?? null } } }).catch(() => undefined);
    return { pending, items, total, page, pageSize: ID_CARD_PAGE };
  }

  /** For the pop-up: the newest cards still waiting (no ID numbers — the pop-up shows names only and links to the page). */
  @Get('latest')
  async latest() {
    const [pending, items] = await Promise.all([
      this.prisma.requestVisitor.count({ where: this.where('pending') }),
      this.prisma.requestVisitor.findMany({
        where: { ...this.where('pending'), idCardCheckedAt: { not: null } },
        orderBy: { idCardCheckedAt: 'desc' },
        take: 5,
        select: { id: true, fullName: true, idCardCheckedAt: true, request: { select: { requestNo: true, applicantOrg: true } } },
      }),
    ]);
    return { pending, items };
  }

  @Put(':id')
  @HttpCode(204)
  async mark(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: MarkDto) {
    const v = await this.prisma.requestVisitor.findFirst({ where: { id, idCardNo: { not: null } }, select: { id: true, idCardCopyId: true } });
    if (!v) throw new NotFoundException('ไม่พบข้อมูลบัตรนี้');
    await this.prisma.requestVisitor.update({ where: { id }, data: dto.done ? { hrRecordedAt: new Date(), hrRecordedById: user.id, idCardCopyId: null } : { hrRecordedAt: null, hrRecordedById: null } });
    // the card photo is deleted once HR has recorded it (user, 19 ธ.ค. 2569); "ยกเลิก" does not bring it back
    if (dto.done && v.idCardCopyId) await dropCopyIfUnused(this.prisma, v.idCardCopyId);
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'id_card', entityId: String(id), action: dto.done ? 'HR_RECORDED' : 'HR_UNRECORDED', ...(dto.done && v.idCardCopyId && { newData: { photoDeleted: true } }) } }).catch(() => undefined);
  }
}
