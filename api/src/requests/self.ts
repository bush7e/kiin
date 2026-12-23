import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import type { Request as ExpressRequest } from 'express';
import { randomBytes } from 'node:crypto';
import { Public } from '../common/auth';
import { clientIp } from '../common/client-ip';
import { dateOnly, parseDateOnly, timeBkk, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications';
import { publicUrl, TrainingService } from '../training/training';
import { RequestDto } from './dto';
import { RequestsService } from './requests.service';
import { plateDigits } from './self-repeat';

/**
 * ยื่นเองที่ป้อม (user, 18 ธ.ค. 2569) — ส่งของ / พัสดุ, รับ-ส่งน้ำตาล / โมลาส / ไม้สับ, ส่งน้ำมันและสารเคมี.
 * The driver scans the QR posted at ป้อม 1 (or opens the link), presses "ยื่นขอเข้าพื้นที่" on the login page and fills in this
 * form without an account. The request is APPROVED at once with its QR (yellow card = factory zone): ป้อม 1 records the ID card
 * and lets them in; ป้อม 2 opens when จป. has assessed and each person has passed the training (quiz on the phone or จป. on site).
 * No host employee, no manager, no HR. The page /self/<token> shows the QR and the progress.
 */

const SYSTEM_USERNAME = 'self-service';
const PER_PHONE_PER_DAY = 5;
const PER_DAY = 300;

/** ค้นหาบัตรของฉัน: failed searches allowed per name and per address (a whole gate may share one address) before a pause. */
const FIND_WINDOW_MS = 15 * 60 * 1000;
const FIND_MAX_PER_NAME = 5;
const FIND_MAX_PER_IP = 20;
/** Failed searches, kept in memory (a restart clears them). */
const misses = new Map<string, number[]>();
function recentMisses(key: string) {
  const list = (misses.get(key) ?? []).filter((t) => Date.now() - t < FIND_WINDOW_MS);
  if (list.length) misses.set(key, list);
  else misses.delete(key);
  return list;
}

const cleanName = (n: string) => n.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/** The name without its title, so "เดโม ใจดี" finds "นายเดโม ใจดี". */
const bareName = (n: string) => cleanName(n).replace(/^(นางสาว|นาง|นาย|mrs\.?|mr\.?|ms\.?)\s*/, '');
function sameName(stored: string, typed: string) {
  const s = cleanName(stored), t = cleanName(typed);
  // endsWith: titles typed by hand ("ดร. เดโม ใจดี")
  return s === t || bareName(s) === t || bareName(s) === bareName(t) || s.endsWith(` ${t}`);
}

class CompanionDto {
  @IsString() @MinLength(3) @MaxLength(150) fullName: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate: string;
}

class SelfSubmitDto {
  /** ชุดอบรมของงาน (TrainingSet.selfService) */
  @IsInt() setId: number;
  @IsString() @MinLength(3, { message: 'กรุณากรอกชื่อ-นามสกุล' }) @MaxLength(150) fullName: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate: string;
  @Matches(/^0\d{8,9}$/, { message: 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)' }) phone: string;
  @IsString() @MinLength(2, { message: 'กรุณากรอกชื่อบริษัท / หน่วยงาน' }) @MaxLength(200) org: string;
  @IsString() @MinLength(2, { message: 'กรุณากรอกทะเบียนรถ' }) @MaxLength(100) plate: string;
  /** สิ่งที่มาส่ง / มารับ */
  @IsString() @MinLength(2, { message: 'กรุณาระบุสิ่งที่มาส่ง / มารับ' }) @MaxLength(500) purpose: string;
  /** คนที่มาในรถด้วย (เด็กรถ) */
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => CompanionDto) companions?: CompanionDto[];
}

class FindDto {
  @IsString() @MinLength(3, { message: 'กรุณากรอกชื่อและนามสกุล' }) @MaxLength(150) fullName: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate: string;
}

@Injectable()
export class SelfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: RequestsService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
  ) {}

  /** The account recorded as "ผู้ยื่น" — cannot log in (switched off, random password). */
  private async systemUser() {
    const found = await this.prisma.user.findUnique({ where: { username: SYSTEM_USERNAME } });
    if (found) return found;
    return this.prisma.user.create({
      data: {
        username: SYSTEM_USERNAME,
        employeeCode: 'SELF-SERVICE',
        fullName: 'ยื่นเองที่ป้อม (ไม่มีพนักงานพาเข้า)',
        passwordHash: await bcrypt.hash(randomBytes(32).toString('base64'), 10),
        isActive: false,
      },
    });
  }

  async options() {
    const sets = await this.prisma.trainingSet.findMany({ where: { selfService: true, isActive: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, name: true, validDays: true } });
    // publicUrl: the address printed on the QR sign at ป้อม 1 (null = the browser's own address)
    return { sets, today: todayBkk(), publicUrl: publicUrl() };
  }

  async submit(dto: SelfSubmitDto) {
    const today = todayBkk();
    const set = await this.prisma.trainingSet.findFirst({ where: { id: dto.setId, selfService: true, isActive: true } });
    if (!set) throw new BadRequestException('กรุณาเลือกประเภทงาน');
    const people = [{ fullName: dto.fullName, birthDate: dto.birthDate }, ...(dto.companions ?? [])].map((p) => ({ fullName: p.fullName.replace(/\s+/g, ' ').trim(), birthDate: p.birthDate }));
    for (const p of people) {
      if (p.birthDate > today || p.birthDate < '1900-01-01' || isNaN(parseDateOnly(p.birthDate).getTime())) throw new BadRequestException(`วันเกิดของ ${p.fullName} ไม่ถูกต้อง`);
    }
    if (new Set(people.map((p) => p.fullName.toLowerCase())).size !== people.length) throw new BadRequestException('มีชื่อซ้ำกันในรายชื่อ');
    const now = timeBkk();

    // Someone who submitted already today and has not come in yet gets the same request back (pressed twice, reopened the page…).
    const start = new Date(`${today}T00:00:00+07:00`);
    const open = await this.prisma.request.findFirst({
      where: { selfSubmitted: true, applicantPhone: dto.phone, applicantName: people[0].fullName, status: 'APPROVED', visitDateFrom: parseDateOnly(today) },
      select: { selfToken: true },
    });
    if (open?.selfToken) return { token: open.selfToken, existing: true };
    // A card that is still good (it lasts as long as the training): same job, people and car → the same card, not a second one.
    const plateKey = (p: string) => p.replace(/\s+/g, '').toLowerCase();
    const sameNames = (names: string[]) => names.length === people.length && people.every((p) => names.some((n) => n.toLowerCase() === p.fullName.toLowerCase()));
    const cards = await this.prisma.request.findMany({
      where: { selfSubmitted: true, applicantPhone: dto.phone, status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateTo: { gt: parseDateOnly(today) }, trainingSetId: set.id },
      select: { selfToken: true, visitors: { select: { fullName: true } }, vehicles: { select: { plate: true } } },
      orderBy: { id: 'desc' },
    });
    const card = cards.find((c) => sameNames(c.visitors.map((v) => v.fullName)) && c.vehicles.some((x) => plateKey(x.plate) === plateKey(dto.plate)));
    if (card?.selfToken) return { token: card.selfToken, existing: true };
    // Same car (plate digits) and the same people (birth dates), still good today — even if the name, plate or phone is typed
    // differently this time (user, 23 ธ.ค. 2569: one driver made 5 requests in a day) → the card they already have.
    const digits = plateDigits(dto.plate);
    if (digits) {
      const births = people.map((p) => p.birthDate);
      const mates = await this.prisma.request.findMany({
        where: { selfSubmitted: true, status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateTo: { gte: parseDateOnly(today) }, trainingSetId: set.id, visitors: { some: { birthDate: { in: births.map(parseDateOnly) } } } },
        select: { selfToken: true, visitors: { select: { birthDate: true } }, vehicles: { select: { plate: true } } },
        orderBy: { id: 'desc' },
      });
      const same = mates.find((c) => c.vehicles.some((x) => plateDigits(x.plate) === digits) && c.visitors.length === people.length
        && births.every((b) => c.visitors.some((v) => v.birthDate && dateOnly(v.birthDate) === b)));
      if (same?.selfToken) return { token: same.selfToken, existing: true };
    }
    const [byPhone, all] = await Promise.all([
      this.prisma.request.count({ where: { selfSubmitted: true, applicantPhone: dto.phone, createdAt: { gte: start } } }),
      this.prisma.request.count({ where: { selfSubmitted: true, createdAt: { gte: start } } }),
    ]);
    if (byPhone >= PER_PHONE_PER_DAY) throw new BadRequestException('เบอร์นี้ยื่นคำขอครบจำนวนต่อวันแล้ว กรุณาติดต่อ รปภ. ป้อม 1');
    if (all >= PER_DAY) throw new BadRequestException('มีคำขอยื่นเองวันนี้มากเกินไป กรุณาติดต่อ รปภ. ป้อม 1');

    // "อื่นๆ" + the job name points the type resolver at this set (same as the employee form)
    const other = await this.prisma.visitorType.findFirst({ where: { requiresOtherText: true, isActive: true }, orderBy: { sortOrder: 'asc' } });
    if (!other) throw new BadRequestException('ระบบยังไม่ได้ตั้งค่าประเภท "อื่นๆ" — กรุณาติดต่อ รปภ. ป้อม 1');
    const plate = dto.plate.replace(/\s+/g, ' ').trim();
    const type = { visitorTypeId: other.id, visitorTypeOther: set.name, trainingSetId: set.id };
    const form: RequestDto = {
      applicantName: people[0].fullName,
      applicantOrg: dto.org.trim(),
      applicantPhone: dto.phone,
      visitDateFrom: today,
      visitDateTo: today,
      // good all day from the first day; the form no longer asks when they will leave (user, 21 ธ.ค. 2569)
      timeFrom: '00:00',
      timeTo: '23:59',
      purpose: dto.purpose.trim(),
      photoRequested: false,
      hasAttachment: false,
      areaIds: [],
      ...type,
      factoryAccess: true,
      visitors: people.map((p) => ({ fullName: p.fullName, birthDate: p.birthDate, vehiclePlate: plate, ...type, factoryAccess: true })),
      vehicles: [{ plate, factoryAccess: true }],
    };
    const sys = await this.systemUser();
    const req = await this.requests.createSelf(sys.id, form);
    // already trained on an earlier trip → the card runs to the end of that training at once
    await this.training.syncSelfCards({ requestId: req.id });
    await this.notify.toRole('SAFETY', {
      requestId: req.id,
      type: 'NEED_ASSESS',
      title: 'บุคคลภายนอกยื่นเข้าเอง — รอ จป. ประเมิน',
      message: `${people.map((p) => p.fullName).join(', ')} · ${set.name} · รถ ${plate} · ${req.applicantOrg} · ยื่นที่ป้อม 1 เวลา ${now} น. · คำขอ ${req.requestNo}`,
    });
    return { token: req.selfToken!, existing: false };
  }

  /**
   * ค้นหาบัตรของฉัน (user, 21 ธ.ค. 2569: ลืมบันทึกบัตร / เปลี่ยนเครื่อง) — cards still good for this exact name + birth date.
   * The token opens the card without a login, so a name alone is never enough, and failed searches are limited.
   */
  async find(dto: FindDto, ip: string) {
    const name = bareName(dto.fullName);
    const birth = parseDateOnly(dto.birthDate);
    if (!name.includes(' ')) throw new BadRequestException('กรุณากรอกทั้งชื่อและนามสกุล');
    if (isNaN(birth.getTime())) throw new BadRequestException('วันเกิดไม่ถูกต้อง');
    const nameKey = `n:${name}`, ipKey = `ip:${ip}`;
    if (recentMisses(nameKey).length >= FIND_MAX_PER_NAME || recentMisses(ipKey).length >= FIND_MAX_PER_IP)
      throw new BadRequestException('ค้นหาไม่พบหลายครั้งเกินไป กรุณาลองใหม่ในอีก 15 นาที หรือยื่นใหม่ / ติดต่อ รปภ. ป้อม 1');
    const rows = await this.prisma.requestVisitor.findMany({
      where: { birthDate: birth, request: { selfSubmitted: true, selfToken: { not: null }, status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateTo: { gte: parseDateOnly(todayBkk()) } } },
      select: { fullName: true, request: { select: { id: true, selfToken: true, requestNo: true, visitDateTo: true, trainingSet: { select: { name: true } }, vehicles: { orderBy: { seq: 'asc' }, take: 1, select: { plate: true } } } } },
      orderBy: { requestId: 'desc' },
    });
    const cards = rows.filter((v) => sameName(v.fullName, dto.fullName)).map((v) => v.request);
    if (!cards.length) {
      if (misses.size > 5000) for (const k of [...misses.keys()]) recentMisses(k);
      for (const k of [nameKey, ipKey]) misses.set(k, [...recentMisses(k), Date.now()]);
      return { cards: [] };
    }
    await this.prisma.auditLog.createMany({ data: cards.map((r) => ({ entity: 'request', entityId: String(r.id), action: 'SELF_FIND', ipAddress: ip })) }).catch(() => undefined);
    return { cards: cards.map((r) => ({ token: r.selfToken!, requestNo: r.requestNo, job: r.trainingSet?.name ?? null, plate: r.vehicles[0]?.plate ?? null, dateTo: dateOnly(r.visitDateTo) })) };
  }

  /** What the person sees on /self/<token>: the QR, the request number and whether ป้อม 2 is open yet. No ID numbers. */
  async status(token: string) {
    const r = await this.prisma.request.findUnique({
      where: { selfToken: token },
      include: {
        visitors: { orderBy: { seq: 'asc' }, select: { id: true, fullName: true, birthDate: true, idCardNo: true, trainingSetId: true, trainingCode: true, gateStatus: true, inFactory: true, priorVisitChecked: true } },
        vehicles: { orderBy: { seq: 'asc' }, select: { plate: true } },
        trainingSet: { select: { name: true, isActive: true, validDays: true } },
      },
    });
    if (!r || !r.selfSubmitted) throw new NotFoundException('ไม่พบคำขอนี้');
    const passes = await this.training.passesFor(r.visitors);
    return {
      requestNo: r.requestNo,
      status: r.status,
      safetyState: r.safetyState,
      groupToken: ['APPROVED', 'IN_PROGRESS'].includes(r.status) ? r.groupToken : null,
      org: r.applicantOrg,
      purpose: r.purpose,
      job: r.trainingSet?.name ?? null,
      date: dateOnly(r.visitDateFrom),
      /** last day the card works; later than `date` once somebody has passed the training */
      dateTo: dateOnly(r.visitDateTo),
      validDays: r.trainingSet?.validDays ?? null,
      timeFrom: r.timeFrom,
      timeTo: r.timeTo,
      plate: r.vehicles[0]?.plate ?? null,
      trainingLink: r.trainingSet?.isActive && r.trainingLinkToken ? r.trainingLinkToken : null,
      people: r.visitors.map((v) => ({
        fullName: v.fullName,
        trainingCode: v.trainingCode,
        gateStatus: v.gateStatus,
        inFactory: v.inFactory,
        trained: passes.has(v.id) || v.priorVisitChecked,
        trainedUntil: passes.get(v.id)?.expiresAt ? dateOnly(passes.get(v.id)!.expiresAt!) : null,
      })),
    };
  }
}

@Controller('self')
@Public()
export class SelfController {
  constructor(private readonly self: SelfService) {}

  @Get('options')
  options() {
    return this.self.options();
  }

  @Post('requests')
  @HttpCode(200)
  submit(@Body() dto: SelfSubmitDto) {
    return this.self.submit(dto);
  }

  @Post('find')
  @HttpCode(200)
  find(@Body() dto: FindDto, @Req() r: ExpressRequest) {
    return this.self.find(dto, clientIp(r));
  }

  @Get('requests/:token')
  status(@Param('token') token: string) {
    if (!/^[\w-]{10,64}$/.test(token)) throw new NotFoundException('ไม่พบคำขอนี้');
    return this.self.status(token);
  }
}
