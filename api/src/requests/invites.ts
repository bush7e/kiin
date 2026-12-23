import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Prisma, VisitorInvite } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { randomBytes } from 'node:crypto';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { newTrainingCode, passKeys } from '../common/person-key';
import { PrismaService } from '../common/prisma.service';
import { typeResolver } from '../common/visitor-type';
import { NotificationsService } from '../notifications/notifications';
import { inviteVisitors, lanUrl, officeOnly, publicUrl, TrainingService } from '../training/training';

/**
 * ลิงก์ให้บุคคลภายนอกกรอกข้อมูลเอง (user, 21 ธ.ค. 2569) — parties brought by an employee (ผู้รับเหมา, ผู้ตรวจ, แขก, สื่อ).
 * The employee makes one link per party and sends it; the head of the party fills in everyone's details without an account; the employee
 * then takes it (the request form opens filled in: RequestDto.inviteId), sends it back with a note, or declines it. From the request on,
 * nothing changes: manager → HR → QR. The zone (card colour, chosen when
 * making the link), dates and purpose are always the employee's to fill in, never the visitor's.
 * No ID numbers are asked: the guard records the card at ป้อม 1.
 */

const VALID_DAYS = 7;
/** a sent list waits this long for the employee; the party can train meanwhile (expiresOn moves to this day when the list is sent) */
const WAIT_DAYS = 30;
/** what the party typed is wiped this long after the link ran out and nobody took it */
const KEEP_DAYS = 30;
const MAX_OPEN = 30;

class CreateInviteDto {
  @IsString() @MinLength(2, { message: 'กรุณาตั้งชื่อลิงก์' }) @MaxLength(100) label: string;
  @IsInt({ message: 'กรุณาเลือกประเภทบุคคลภายนอก' }) visitorTypeId: number;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string | null;
  @IsOptional() @IsInt() trainingSetId?: number | null;
  /** true = บัตรเหลือง (ต้องอบรม), false = บัตรเขียว (ไม่ต้องอบรม) */
  @IsBoolean({ message: 'กรุณาเลือกบัตรเขียวหรือบัตรเหลือง' }) factoryAccess: boolean;
}
class InviteMessageDto {
  @IsString() @MinLength(2, { message: 'กรุณาระบุข้อความถึงผู้กรอก' }) @MaxLength(500) message: string;
}
class InvitePersonDto {
  @IsString() @MinLength(2) @MaxLength(150) fullName: string;
  @IsString() @MaxLength(40) title: string;
  @IsOptional() @IsString() @MaxLength(40) titleOther?: string;
  @IsString() @MinLength(1) @MaxLength(150) name: string;
  @IsString() @MinLength(1, { message: 'กรุณากรอกตำแหน่ง / หน้าที่ให้ครบทุกคน' }) @MaxLength(100) position: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate?: string | null;
  /** '' = ไม่ได้นำรถมา */
  @IsOptional() @IsString() @MaxLength(100) plate?: string;
}
class InviteFormDto {
  @IsString() @MinLength(2, { message: 'กรุณากรอกชื่อบริษัท / หน่วยงาน' }) @MaxLength(200) org: string;
  @IsString() @MinLength(2, { message: 'กรุณากรอกที่อยู่' }) @MaxLength(500) address: string;
  @Matches(/^0\d{8,9}$/, { message: 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)' }) phone: string;
  /** คนแรก = หัวหน้าคณะ */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50, { message: 'กรอกได้ไม่เกิน 50 คนต่อลิงก์' }) @ValidateNested({ each: true }) @Type(() => InvitePersonDto) people: InvitePersonDto[];
}

const squash = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const inDays = (n: number) => parseDateOnly(dateOnly(new Date(parseDateOnly(todayBkk()).getTime() + n * 86_400_000)));
const expired = (i: Pick<VisitorInvite, 'expiresOn'>) => dateOnly(i.expiresOn) < todayBkk();

@Injectable()
export class InvitesService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
  ) {}

  onModuleInit() {
    const sweep = () => void this.prisma.visitorInvite
      .updateMany({ where: { OR: [{ expiresOn: { lt: inDays(-KEEP_DAYS) }, status: { in: ['OPEN', 'RETURNED'] } }, { expiresOn: { lt: inDays(0) }, status: 'SUBMITTED' }] }, data: { status: 'CANCELLED', data: Prisma.DbNull } })
      .catch(() => undefined);
    sweep();
    this.timer = setInterval(sweep, 60 * 60 * 1000);
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async list(user: AuthUser) {
    const rows = await this.prisma.visitorInvite.findMany({
      where: { hostId: user.id, status: { not: 'CANCELLED' } },
      include: { request: { select: { id: true, requestNo: true, status: true } } },
      orderBy: { id: 'desc' },
      take: 100,
    });
    const types = new Map((await this.prisma.visitorType.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    const trained = new Map(await Promise.all(rows.filter((i) => i.status === 'SUBMITTED').map(async (i) => [i.id, (await this.trainingOf(i))?.people.map((p) => p.trained) ?? null] as const)));
    return {
      baseUrl: publicUrl(),
      lanUrl: lanUrl(),
      items: rows.map(({ hostId, expiresOn, ...i }) => ({
        ...i,
        expiresOn: dateOnly(expiresOn),
        expired: expired({ expiresOn }),
        /** per person in the list: passed the training already? null = this type has none */
        trained: trained.get(i.id) ?? null,
        typeName: i.visitorTypeOther || types.get(i.visitorTypeId) || '',
      })),
    };
  }

  async create(user: AuthUser, dto: CreateInviteDto) {
    const type = (await typeResolver(this.prisma))(dto);
    const master = await this.prisma.visitorType.findUnique({ where: { id: dto.visitorTypeId }, select: { requiresOtherText: true } });
    if (master?.requiresOtherText && !type.visitorTypeOther) throw new BadRequestException('กรุณาระบุประเภทบุคคลภายนอก');
    if (dto.factoryAccess && !type.trainingSetId) throw new BadRequestException('บัตรเหลืองต้องอบรม กรุณาเลือกชุดอบรม');
    const open = await this.prisma.visitorInvite.count({ where: { hostId: user.id, status: { in: ['OPEN', 'RETURNED', 'SUBMITTED'] }, expiresOn: { gte: parseDateOnly(todayBkk()) } } });
    if (open >= MAX_OPEN) throw new BadRequestException(`มีลิงก์ที่ยังเปิดอยู่ ${open} ลิงก์แล้ว กรุณายกเลิกลิงก์ที่ไม่ใช้ก่อน`);
    return this.prisma.visitorInvite.create({
      data: {
        token: randomBytes(18).toString('base64url'),
        hostId: user.id,
        label: squash(dto.label),
        visitorTypeId: type.visitorTypeId!,
        visitorTypeOther: type.visitorTypeOther,
        trainingSetId: type.trainingSetId,
        factoryAccess: dto.factoryAccess,
        expiresOn: inDays(VALID_DAYS),
      },
      select: { id: true, token: true },
    });
  }

  /** Only the employee who made the link sees what was typed. */
  async one(user: AuthUser, id: number) {
    const i = await this.prisma.visitorInvite.findFirst({ where: { id, hostId: user.id } });
    if (!i) throw new NotFoundException('ไม่พบลิงก์นี้');
    return { ...i, expiresOn: dateOnly(i.expiresOn) };
  }

  /**
   * อบรมต่อหลังส่งรายชื่อ (user, 21 ธ.ค. 2569: ทำเลย หรือข้ามไปทำวันหลัง): who on this link has training to do. Works as soon as the list is
   * sent; once taken it follows the request (until the last day of the visit), as long as the employee has not replaced the training link.
   */
  private async trainingOf(i: VisitorInvite) {
    if (i.status === 'SUBMITTED' && !expired(i)) {
      if (officeOnly(i)) return null; // บัตรเขียว
      const set = i.trainingSetId ? await this.prisma.trainingSet.findUnique({ where: { id: i.trainingSetId }, select: { isActive: true, quizId: true } }) : null;
      if (!set?.isActive || !set.quizId) return null;
      return { until: dateOnly(i.expiresOn), people: await this.standing(inviteVisitors(i)) };
    }
    if (i.status !== 'USED' || !i.requestId) return null;
    const req = await this.prisma.request.findUnique({ where: { id: i.requestId }, include: { visitors: { orderBy: { seq: 'asc' }, include: { trainingSet: { select: { isActive: true } } } } } });
    if (!req || req.trainingLinkToken !== i.token || this.training.linkClosedReason(req)) return null;
    return { until: dateOnly(req.visitDateTo), people: await this.standing(req.visitors.filter((v) => v.trainingSet?.isActive && !officeOnly(v, req))) };
  }
  /**
   * บัตรผ่านในลิงก์เดิม (user, 21 ธ.ค. 2569): how the request is going and, once approved, the same passes the employee sees on /print/<id>/passes.
   * The QR codes go out only while they open a gate (APPROVED / IN_PROGRESS); never ID numbers, birth dates or a refusal's reason.
   */
  private async visitOf(i: VisitorInvite) {
    if (i.status !== 'USED' || !i.requestId) return null;
    const r = await this.prisma.request.findUnique({
      where: { id: i.requestId },
      select: {
        requestNo: true, status: true, applicantOrg: true, visitDateFrom: true, visitDateTo: true, timeFrom: true, timeTo: true, photoRequested: true, factoryAccess: true, safetyState: true, areaOther: true,
        requester: { select: { fullName: true, phone: true } },
        areas: { select: { area: { select: { id: true, name: true } } } },
        assessments: { where: { isCurrent: true }, orderBy: { id: 'desc' }, take: 1, select: { riskLevel: true } },
        vehicles: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, plate: true, factoryAccess: true, passToken: true, addedLateAt: true } },
        visitors: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, fullName: true, position: true, factoryAccess: true, vehicleId: true, qrToken: true, addedLateAt: true, trainingCode: true } },
      },
    });
    if (!r) return null;
    const { assessments, vehicles, visitors, requester, areas, ...rest } = r;
    if (!['APPROVED', 'IN_PROGRESS'].includes(r.status)) return { status: r.status, pass: null };
    return { status: r.status, pass: { ...rest, visitDateFrom: dateOnly(r.visitDateFrom), visitDateTo: dateOnly(r.visitDateTo), requester, areas, risk: assessments[0]?.riskLevel ?? null, vehicles, visitors } };
  }

  private async standing(visitors: (Parameters<TrainingService['passesFor']>[0][number] & { trainingCode: string | null })[]) {
    const passes = await this.training.passesFor(visitors);
    return visitors.map((v) => ({ fullName: v.fullName, code: v.trainingCode, trained: passes.has(v.id) }));
  }

  /** Change the state only from the states listed: two tabs, or the visitor sending at the same moment, cannot overwrite each other. */
  private async move(user: AuthUser, id: number, from: VisitorInvite['status'][], data: Prisma.VisitorInviteUpdateManyMutationInput) {
    const r = await this.prisma.visitorInvite.updateMany({ where: { id, hostId: user.id, status: { in: from } }, data });
    if (!r.count) throw new BadRequestException('สถานะของลิงก์นี้เปลี่ยนไปแล้ว กรุณาเปิดหน้าใหม่');
  }
  returnBack = (user: AuthUser, id: number, message: string) =>
    this.move(user, id, ['SUBMITTED'], { status: 'RETURNED', message: message.trim(), expiresOn: inDays(VALID_DAYS) });
  decline = (user: AuthUser, id: number, message: string) => this.move(user, id, ['SUBMITTED', 'RETURNED'], { status: 'DECLINED', message: message.trim(), data: Prisma.DbNull });
  cancel = (user: AuthUser, id: number) => this.move(user, id, ['OPEN', 'RETURNED', 'SUBMITTED'], { status: 'CANCELLED', data: Prisma.DbNull });

  // ---------- the party's side (no login, the token is the key) ----------

  private async byToken(token: string) {
    const i = /^[\w-]{20,64}$/.test(token) ? await this.prisma.visitorInvite.findUnique({ where: { token }, include: { host: { select: { fullName: true, isActive: true, department: { select: { name: true } } } } } }) : null;
    if (!i || i.status === 'CANCELLED') throw new NotFoundException('ลิงก์นี้ใช้ไม่ได้แล้ว กรุณาขอลิงก์ใหม่จากพนักงานที่ติดต่อ');
    return i;
  }

  async view(token: string) {
    const i = await this.byToken(token);
    const type = await this.prisma.visitorType.findUnique({ where: { id: i.visitorTypeId }, select: { name: true, requiresBirthDate: true } });
    const canFill = ['OPEN', 'RETURNED'].includes(i.status);
    return {
      host: i.host.fullName,
      department: i.host.department?.name ?? null,
      typeName: i.visitorTypeOther || type?.name || '',
      needsBirth: type?.requiresBirthDate ?? true,
      factoryAccess: i.factoryAccess,
      status: i.status,
      expired: canFill && (expired(i) || !i.host.isActive),
      expiresOn: dateOnly(i.expiresOn),
      message: ['RETURNED', 'DECLINED'].includes(i.status) ? i.message : null,
      // names and birth dates go back out only while the party has something to correct
      data: i.status === 'RETURNED' && !expired(i) ? i.data : null,
      training: await this.trainingOf(i),
      visit: await this.visitOf(i),
      /** dev only (null in production): a page opened on localhost gives out links other devices can open */
      lanUrl: lanUrl(),
    };
  }

  async submit(token: string, dto: InviteFormDto) {
    const i = await this.byToken(token);
    if (!['OPEN', 'RETURNED'].includes(i.status)) throw new BadRequestException('ส่งข้อมูลไปแล้ว ถ้าต้องการแก้ไข กรุณาแจ้งพนักงานที่ติดต่อ');
    if (expired(i) || !i.host.isActive) throw new BadRequestException('ลิงก์หมดอายุแล้ว กรุณาขอลิงก์ใหม่จากพนักงานที่ติดต่อ');
    const type = await this.prisma.visitorType.findUnique({ where: { id: i.visitorTypeId }, select: { requiresBirthDate: true } });
    const needsBirth = type?.requiresBirthDate ?? true;
    const today = todayBkk();
    const people = dto.people.map((p) => ({
      fullName: squash(p.fullName),
      title: p.title,
      titleOther: squash(p.titleOther ?? ''),
      name: squash(p.name),
      position: squash(p.position),
      birthDate: needsBirth ? (p.birthDate ?? null) : null,
      plate: squash(p.plate ?? ''),
    }));
    for (const p of people) {
      if (!p.position) throw new BadRequestException(`กรุณากรอกตำแหน่ง / หน้าที่ของ ${p.fullName}`);
      if (needsBirth && (!p.birthDate || p.birthDate > today || p.birthDate < '1900-01-01' || isNaN(parseDateOnly(p.birthDate).getTime()))) throw new BadRequestException(`วันเกิดของ ${p.fullName} ไม่ถูกต้อง`);
    }
    if (new Set(people.map((p) => `${p.fullName.toLowerCase()}|${p.birthDate}`)).size !== people.length) throw new BadRequestException('มีชื่อซ้ำกันในรายชื่อ');
    // A corrected list keeps the codes of the people still on it: they may have been passed on already.
    const old = inviteVisitors(i);
    const taken = new Set(old.flatMap((o) => (o.trainingCode ? [o.trainingCode] : [])));
    const coded = people.map((p) => {
      const keys = passKeys({ fullName: p.fullName, birthDate: p.birthDate ? parseDateOnly(p.birthDate) : null });
      return { ...p, code: old.find((o) => o.trainingCode && passKeys(o)[0] === keys[0])?.trainingCode ?? newTrainingCode(taken) };
    });
    const data = { org: squash(dto.org), address: squash(dto.address), phone: dto.phone, people: coded };
    const r = await this.prisma.visitorInvite.updateMany({ where: { id: i.id, status: { in: ['OPEN', 'RETURNED'] } }, data: { status: 'SUBMITTED', data, message: null, submittedAt: new Date(), expiresOn: inDays(WAIT_DAYS) } });
    if (!r.count) throw new BadRequestException('ส่งข้อมูลไปแล้ว');
    await this.notify.toUsers([i.hostId], {
      type: 'INVITE',
      title: `ผู้มาเยือนกรอกข้อมูลแล้ว — ${i.label}`,
      message: `${data.org} · ${people[0].fullName}${people.length > 1 ? ` และอีก ${people.length - 1} คน` : ''} · กดเพื่อตรวจและรับข้อมูล`,
    });
    return { ok: true };
  }
}

@Controller('invites')
@Roles('REQUESTER')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get() list(@CurrentUser() user: AuthUser) {
    return this.invites.list(user);
  }
  @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CreateInviteDto) {
    return this.invites.create(user, dto);
  }
  @Get(':id') one(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.invites.one(user, id);
  }
  @Post(':id/return') @HttpCode(204) returnBack(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: InviteMessageDto) {
    return this.invites.returnBack(user, id, dto.message);
  }
  @Post(':id/decline') @HttpCode(204) decline(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: InviteMessageDto) {
    return this.invites.decline(user, id, dto.message);
  }
  @Post(':id/cancel') @HttpCode(204) cancel(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.invites.cancel(user, id);
  }
}

@Controller('invite')
@Public()
export class InvitePublicController {
  constructor(private readonly invites: InvitesService) {}

  @Get(':token') view(@Param('token') token: string) {
    return this.invites.view(token);
  }
  @Post(':token') @HttpCode(200) submit(@Param('token') token: string, @Body() dto: InviteFormDto) {
    return this.invites.submit(token, dto);
  }
}
