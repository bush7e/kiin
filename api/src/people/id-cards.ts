import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsBoolean } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { normalizeIdCard } from '../common/idcard';
import { ageFrom } from '../common/person-key';
import { PrismaService } from '../common/prisma.service';

class MarkDto {
  @IsBoolean() done!: boolean;
}

/**
 * หน้า "ข้อมูลบัตรผู้เข้าพื้นที่" (user, 12 ธ.ค. 2569): every ID card the guards recorded at ป้อม 1, for HR to copy into their own records.
 * "รอบันทึก" = HR has not ticked it yet (`hrRecordedAt` null). HR only (ADMIN passes); full ID numbers are shown here.
 */
@Controller('id-cards')
@Roles('HR')
export class IdCardsController {
  constructor(private readonly prisma: PrismaService) {}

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

  private async rows(where: Prisma.RequestVisitorWhereInput, take: number) {
    const rows = await this.prisma.requestVisitor.findMany({
      where,
      orderBy: [{ idCardCheckedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take,
      select: {
        id: true, fullName: true, position: true, vehiclePlate: true, idCardNo: true, idCardName: true, idCardExpiry: true, idCardDocType: true, birthDate: true, age: true,
        idCardCopyId: true, idCardCheckedAt: true, idCardCheckedById: true, hrRecordedAt: true, hrRecordedById: true, gateStatus: true,
        request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, visitDateFrom: true, visitDateTo: true, requester: { select: { fullName: true } } } },
      },
    });
    const ids = [...new Set(rows.flatMap((r) => [r.idCardCheckedById, r.hrRecordedById]).filter((x): x is number => !!x))];
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const today = todayBkk();
    return rows.map(({ idCardCheckedById, hrRecordedById, ...r }) => ({
      ...r,
      birthDate: r.birthDate ? dateOnly(r.birthDate) : null,
      age: r.birthDate ? ageFrom(dateOnly(r.birthDate), today) : r.age,
      idCardExpiry: r.idCardExpiry ? dateOnly(r.idCardExpiry) : null,
      expired: !!r.idCardExpiry && dateOnly(r.idCardExpiry) < today,
      checkedBy: idCardCheckedById ? users.get(idCardCheckedById) ?? null : null,
      hrBy: hrRecordedById ? users.get(hrRecordedById) ?? null : null,
    }));
  }

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query('tab') tab?: string, @Query('q') q?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const where = this.where(tab, q, from, to);
    const [items, pending] = await Promise.all([this.rows(where, 300), this.prisma.requestVisitor.count({ where: this.where('pending') })]);
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'id_card', action: 'LIST', newData: { tab: tab ?? 'pending', q: q ?? null } } }).catch(() => undefined);
    return { pending, items };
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
    const v = await this.prisma.requestVisitor.findFirst({ where: { id, idCardNo: { not: null } }, select: { id: true } });
    if (!v) throw new NotFoundException('ไม่พบข้อมูลบัตรนี้');
    await this.prisma.requestVisitor.update({ where: { id }, data: dto.done ? { hrRecordedAt: new Date(), hrRecordedById: user.id } : { hrRecordedAt: null, hrRecordedById: null } });
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'id_card', entityId: String(id), action: dto.done ? 'HR_RECORDED' : 'HR_UNRECORDED' } }).catch(() => undefined);
  }
}
