import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { behaviorFor } from '../people/behavior';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { diskStorage } from 'multer';
import { GateKind, Prisma, SafetyState } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, ArrayNotEmpty, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { readFile } from 'node:fs/promises';
import { readIdCard } from '../common/idcard-ocr';
import { idCardCopyOptions, storedPath, UPLOAD_DIR } from '../common/files';
import { dropCopyIfUnused, sweepIdCardCopies } from '../common/idcard-copies';
import { NotificationsService } from '../notifications/notifications';
import { normalizeIdCard, validIdCard, maskIdCard } from '../common/idcard';
import { AuthUser, CurrentUser, Roles, hasRole } from '../common/auth';
import { dateOnly, parseDateOnly, timeBkk, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { WorkflowService } from '../requests/workflow.service';
import { publicUrl, TrainingService } from '../training/training';
import { nameOnlyKey } from '../common/person-key';
import { cameWith, entranceInPlates } from '../common/plates';
import { typeLabel, typeLabels } from '../common/visitor-type';
import { endCarStayIfEmpty, FACTORY_LIMIT_MIN, minutesSince, moveCarStay, orgKeyOf, overstayBase, pastOverstays, plateKeyOf, startCarStay } from './factory-timer';
import { GeoDto, GateLocation, loadGeofence, MAX_ACCURACY_M, resolveGate } from './geofence';
import { entranceInLog, fmtOver, OVERDUE_HOST_MIN, OVERDUE_HR_MIN, overMinutes, stayDeadline } from './overtime';
import { passOrder } from '../common/pass-order';

class IdCardDto {
  @IsString() @MaxLength(30) idCardNo: string;
  /** name as printed on the card (from the scan, the guard may correct it) */
  @IsOptional() @IsString() @MaxLength(150) idCardName?: string | null;
  /** card expiry YYYY-MM-DD; null = lifelong / not read */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) idCardExpiry?: string | null;
  /** birth date on the card YYYY-MM-DD — fills the visitor's birth date when the form had none */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) birthDate?: string | null;
  /** which document was shown (a driving licence when the ID card was forgotten) */
  @IsOptional() @IsIn(['thai_id', 'driving_licence', 'passport']) idCardDocType?: string | null;
  /** photo taken with the scan button (POST visitors/:id/id-card-scan) */
  @IsOptional() @IsInt() idCardCopyId?: number | null;
}

class GroupActionDto extends GeoDto {
  @IsIn(['QR', 'MANUAL']) method: 'QR' | 'MANUAL';
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY']) gate?: GateKind;
  @IsArray() @ArrayMinSize(1) @IsInt({ each: true }) visitorIds: number[];
  /** ป้อม 1 entry: the car each person came with, checked by the guard — { visitorId: plate } ('' = no car) */
  @IsOptional() @IsObject() plates?: Record<string, string>;
  /** Exit only: the guard confirmed the car / bags were checked and found nothing wrong. */
  @IsOptional() @IsIn(['PASS']) exitCheck?: 'PASS';
  /** ป้อม 2 entry: the guard handed over the safety handbook (required the first time a person enters the factory zone). */
  @IsOptional() @IsBoolean() handbook?: boolean;
}

/** รปภ. found a problem on the way out — the person is held and HR is told. */
class IssueDto extends GeoDto {
  @IsString() @MinLength(1) @MaxLength(200) reason: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY']) gate?: GateKind;
}

/** HR's follow-up on an exit problem (หน้า ปัญหาขาออก). */
const HR_RESULTS = ['NO_PROBLEM', 'RECOVERED', 'POLICE', 'OTHER'] as const;
class IssueHrDto {
  @IsIn(HR_RESULTS) result: (typeof HR_RESULTS)[number];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

/** Photo from the guard's phone camera: images only, 10 MB. */
const issuePhotoOptions = {
  storage: diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, 'gate-' + randomUUID() + (path.extname(file.originalname).toLowerCase() || '.jpg')),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req: unknown, file: Express.Multer.File, cb: (e: Error | null, ok: boolean) => void) => {
    if (/^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)) cb(null, true);
    else cb(new BadRequestException('แนบได้เฉพาะรูปภาพ'), false);
  },
};

class PlateFixDto extends GeoDto {
  /** the car they really came with ('' = no car) */
  @IsString() @MaxLength(100) plate: string;
  /** everyone the correction is for (people of the same car) */
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(200) @IsInt({ each: true }) visitorIds: number[];
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY']) gate?: GateKind;
}

class GateActionDto extends GeoDto {
  @IsIn(['QR', 'MANUAL']) method: 'QR' | 'MANUAL';
  /** ป้อมที่บันทึก — ใช้เมื่อ รปภ. ยังไม่ถูกกำหนดป้อมประจำ; ถ้ามีป้อมประจำ ระบบใช้ป้อมนั้นเสมอ */
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY']) gate?: GateKind;
  /** ป้อม 1 entry: the plate the person really came with ('' = no car; not sent = not asked) */
  @IsOptional() @IsString() @MaxLength(100) vehiclePlateChecked?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Exit only: the guard confirmed the car / bags were checked and found nothing wrong. */
  @IsOptional() @IsIn(['PASS']) exitCheck?: 'PASS';
  /** ป้อม 2 entry: the guard handed over the safety handbook (required the first time a person enters the factory zone). */
  @IsOptional() @IsBoolean() handbook?: boolean;
}

const RELEASED_NOTE = 'ปล่อยออกหลังแจ้งปัญหาขาออก (ตรวจซ้ำแล้ว)';

function holdView(i: { id: number; reason: string; note: string | null; gate: GateKind; createdAt: Date; photo: string | null; guard: { fullName: string } }) {
  return { id: i.id, reason: i.reason, note: i.note, gate: i.gate, at: i.createdAt, by: i.guard.fullName, hasPhoto: !!i.photo };
}

export const FACTORY_DENIED = 'คำขอนี้ได้รับอนุญาตเฉพาะโซนออฟฟิศ ไม่อนุญาตให้เข้าโซนโรงงาน';

export const GATE_LABEL: Record<GateKind, string> = {
  ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)',
  FACTORY: 'ป้อม 2 (โซนโรงงาน)',
};

type TrainRow = { id: number; fullName: string; birthDate: Date | null; idCardNo: string | null; trainingSetId: number | null; priorVisitChecked: boolean; trainingSet: { isActive: boolean } | null };

/** The open (not yet released) exit problem of a visitor, newest first. */
const openIssueSelect = {
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { id: true, reason: true, note: true, gate: true, createdAt: true, photo: true, guard: { select: { fullName: true } } },
} satisfies Prisma.RequestVisitor$gateIssuesArgs;

const gateRequestInclude = {
  visitorType: { select: { name: true } }, // head's type; everyone's own type is on the visitor rows
  department: { select: { name: true } },
  requester: { select: { fullName: true, phone: true } },
  approver: { select: { fullName: true, position: true } },
  approvalDepartment: { select: { name: true } },
  areas: { include: { area: { select: { name: true } } } },
  visitors: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, fullName: true, position: true, visitorType: { select: { name: true } }, visitorTypeOther: true, vehiclePlate: true, gateStatus: true, inFactory: true, handbookAt: true, addedLateAt: true, factoryAccess: true, vehicleId: true, trainingSetId: true, priorVisitChecked: true, trainingSet: { select: { isActive: true } }, trainingCode: true, idCardNo: true, age: true, birthDate: true, idCardName: true, idCardExpiry: true, idCardDocType: true, idCardCopyId: true, gateIssues: { where: { releasedAt: null }, ...openIssueSelect }, gateLogs: entranceInPlates } },
  vehicles: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, plate: true, factoryAccess: true, factoryInAt: true, addedLateAt: true } },
  assessments: {
    where: { isCurrent: true },
    select: { riskLevel: true, result: true, conditions: true, assessedAt: true, assessor: { select: { fullName: true } }, measures: { select: { measure: { select: { name: true } } } } },
  },
} satisfies Prisma.RequestInclude;

type GateRequest = Prisma.RequestGetPayload<{ include: typeof gateRequestInclude }>;

const thaiDate = (d: Date) => {
  const [y, m, day] = dateOnly(d).split('-').map(Number);
  return `${day}/${m}/${y + 543}`;
};

@Injectable()
export class GateService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Gate');
  private overdueTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: WorkflowService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
  ) {}

  /** Outside the allowed hours on an otherwise valid day: a warning for the guard, not a refusal. */
  onModuleInit() {
    // Overstay alerts: check every 5 minutes.
    this.overdueTimer = setInterval(() => void this.notifyOverdue(), 5 * 60 * 1000);
    setTimeout(() => void this.notifyOverdue(), 20_000);
    // รถอยู่โซนโรงงานเกิน 60 นาที: check every minute.
    this.factoryTimer = setInterval(() => void this.notifyFactoryOver(), 60 * 1000);
    // ID card photos nobody needs any more: check every hour.
    const sweep = () => void sweepIdCardCopies(this.prisma).then((n) => n && this.logger.log(`Deleted ${n} unused ID card photo(s)`)).catch((e) => this.logger.error('ID card photo sweep failed', e as Error));
    this.copyTimer = setInterval(sweep, 60 * 60 * 1000);
    setTimeout(sweep, 30_000);
  }

  private copyTimer?: NodeJS.Timeout;
  private factoryTimer?: NodeJS.Timeout;

  /** Cars past 60 minutes in the factory zone: one alert per stay to the ป้อม 2 guards + ธุรการ, and the overstay goes on record at once. */
  async notifyFactoryOver() {
    try {
      const limit = new Date(Date.now() - FACTORY_LIMIT_MIN * 60_000);
      const cars = await this.prisma.requestVehicle.findMany({
        where: { factoryInAt: { lte: limit }, factoryOverNotifiedAt: null },
        include: { request: { select: { id: true, requestNo: true, applicantOrg: true, applicantName: true, applicantPhone: true, requester: { select: { fullName: true, phone: true } } } }, visitors: { where: { inFactory: true }, select: { fullName: true } } },
      });
      for (const car of cars) {
        const claimed = await this.prisma.requestVehicle.updateMany({ where: { id: car.id, factoryOverNotifiedAt: null, factoryInAt: car.factoryInAt }, data: { factoryOverNotifiedAt: new Date() } });
        if (!claimed.count) continue;
        const minutes = minutesSince(car.factoryInAt!);
        await this.prisma.factoryOverstay.create({ data: { ...overstayBase(car), minutes } });
        const past = await pastOverstays(this.prisma, [car.plate], [car.request.applicantOrg], car.request.id);
        const repeat = (past.byPlate.get(plateKeyOf(car.plate)) ?? 0) + (past.byOrg.get(orgKeyOf(car.request.applicantOrg)) ?? 0);
        const input = {
          requestId: car.request.id,
          type: 'FACTORY_OVERTIME',
          title: `รถ ${car.plate} อยู่โซนโรงงานเกิน ${FACTORY_LIMIT_MIN} นาที${repeat ? ' (เคยเกินมาก่อน)' : ''}`,
          message: `${car.request.applicantOrg} · คำขอ ${car.request.requestNo} · เข้าป้อม 2 เวลา ${timeBkk(car.factoryInAt!)} น. (${minutes} นาทีแล้ว)${car.visitors.length ? ` · ในรถ: ${car.visitors.map((v) => v.fullName).join(', ')}` : ''} — ให้ออกจากโซนโรงงาน · โทร ${car.request.applicantName} ${car.request.applicantPhone || '(ไม่มีเบอร์)'} / ผู้พาเข้า ${car.request.requester.fullName} ${car.request.requester.phone || '(ไม่มีเบอร์)'}`,
        };
        await this.notify.toUsers(await this.factoryGateGuards(), input);
        await this.notify.toRole('CLERK', input);
      }
    } catch (e) {
      this.logger.error(`factory timer: ${(e as Error).message}`);
    }
  }

  /**
   * Guards working ป้อม 2 (user, 15 ธ.ค. 2569: ป้อม 1 guards do not get the 60-minute alerts). With พื้นที่ป้อม on, guards swap gates freely:
   * the gate of their latest record in the last 12 h decides, else the home gate. With it off the home gate comes first.
   */
  private async factoryGateGuards() {
    const [fence, guards] = await Promise.all([
      loadGeofence(this.prisma),
      this.prisma.user.findMany({ where: { isActive: true, roles: { some: { role: 'SECURITY' } } }, select: { id: true, gate: true } }),
    ]);
    const logs = await this.prisma.gateLog.findMany({
      where: { guardId: { in: guards.map((g) => g.id) }, gate: { not: null }, loggedAt: { gte: new Date(Date.now() - 12 * 3600_000) } },
      orderBy: { loggedAt: 'desc' },
      distinct: ['guardId'],
      select: { guardId: true, gate: true },
    });
    const last = new Map(logs.map((l) => [l.guardId, l.gate]));
    return guards.filter((g) => (fence.enabled ? last.get(g.id) ?? g.gate : g.gate ?? last.get(g.id)) === 'FACTORY').map((g) => g.id);
  }

  /** Cars in the factory zone now, with their clock — only for a guard at ป้อม 2 and ธุรการ (user, 15 ธ.ค. 2569); anyone else gets an empty list. */
  async factoryCars(user: AuthUser, geo: GeoDto, picked: GateKind | null) {
    if (!hasRole(user, 'CLERK')) {
      const gate = await resolveGate(this.prisma, user, picked ?? undefined, geo).then((l) => l.gate, () => null);
      if (gate !== 'FACTORY') return [];
    }
    const cars = await this.prisma.requestVehicle.findMany({
      where: { factoryInAt: { not: null } },
      orderBy: { factoryInAt: 'asc' },
      include: { request: { select: { id: true, requestNo: true, applicantOrg: true, applicantName: true, applicantPhone: true, requester: { select: { fullName: true, phone: true } } } }, visitors: { where: { inFactory: true }, select: { fullName: true } } },
    });
    const past = await pastOverstays(this.prisma, cars.map((c) => c.plate), cars.map((c) => c.request.applicantOrg));
    return cars.map((c) => {
      const minutes = minutesSince(c.factoryInAt!);
      return {
        id: c.id, plate: c.plate, factoryInAt: c.factoryInAt, minutes, leftMin: FACTORY_LIMIT_MIN - minutes, over: minutes >= FACTORY_LIMIT_MIN,
        request: c.request, riders: c.visitors.map((v) => v.fullName),
        pastPlate: past.plate(c.plate, c.request.id), pastOrg: past.org(c.request.applicantOrg, c.request.id),
      };
    });
  }

  onModuleDestroy() {
    clearInterval(this.overdueTimer);
    clearInterval(this.factoryTimer);
    clearInterval(this.copyTimer);
  }

  /**
   * Visitors still inside past the allowed end time: after OVERDUE_HOST_MIN (15) min tell the host employee, after OVERDUE_HR_MIN (60) min tell HR too.
   * Once per stay (flags cleared on the next ป้อม 1 entry). One notification per request, listing the people.
   */
  async notifyOverdue() {
    try {
      const inside = await this.prisma.requestVisitor.findMany({
        where: { gateStatus: 'INSIDE', OR: [{ overdueNotifiedAt: null }, { overdueHrNotifiedAt: null }] },
        select: {
          id: true, fullName: true, overdueNotifiedAt: true, overdueHrNotifiedAt: true,
          request: { select: { id: true, requestNo: true, applicantOrg: true, timeTo: true, visitDateTo: true, requesterId: true } },
          gateLogs: entranceInLog,
        },
      });
      const byReq = new Map<number, { req: (typeof inside)[number]['request']; host: { id: number; name: string; min: number }[]; hr: { id: number; name: string; min: number }[] }>();
      for (const v of inside) {
        const min = overMinutes(stayDeadline(v.gateLogs[0]?.loggedAt, v.request.visitDateTo, v.request.timeTo));
        const e = byReq.get(v.request.id) ?? { req: v.request, host: [], hr: [] };
        if (min >= OVERDUE_HOST_MIN && !v.overdueNotifiedAt) e.host.push({ id: v.id, name: v.fullName, min });
        if (min >= OVERDUE_HR_MIN && !v.overdueHrNotifiedAt) e.hr.push({ id: v.id, name: v.fullName, min });
        byReq.set(v.request.id, e);
      }
      const now = new Date();
      for (const { req, host, hr } of byReq.values()) {
        const list = (xs: { name: string; min: number }[]) => xs.map((x) => `${x.name} (เกิน ${fmtOver(x.min)})`).join(', ');
        if (host.length) {
          await this.notify.toUsers([req.requesterId], {
            requestId: req.id,
            type: 'OVERDUE',
            title: `⏰ บุคคลภายนอกอยู่เกินเวลา — คำขอ ${req.requestNo}`,
            message: `${list(host)} ยังไม่ออก (อนุญาตถึง ${req.timeTo} น.) กรุณาพาออกที่ป้อม 1`,
          });
          await this.prisma.requestVisitor.updateMany({ where: { id: { in: host.map((x) => x.id) } }, data: { overdueNotifiedAt: now } });
        }
        if (hr.length) {
          await this.notify.toRole('HR', {
            requestId: req.id,
            type: 'OVERDUE',
            title: `⏰ อยู่เกินเวลาเกิน 1 ชม. — ${req.applicantOrg}`,
            message: `คำขอ ${req.requestNo}: ${list(hr)} ยังอยู่ในพื้นที่ (อนุญาตถึง ${req.timeTo} น.)`,
          });
          await this.prisma.requestVisitor.updateMany({ where: { id: { in: hr.map((x) => x.id) } }, data: { overdueHrNotifiedAt: now } });
        }
      }
    } catch (e) {
      this.logger.error(`overstay check failed: ${(e as Error).message}`);
    }
  }

  timeWarning(req: Pick<GateRequest, 'timeFrom' | 'timeTo'>) {
    const now = timeBkk();
    if (now < req.timeFrom) return `ยังไม่ถึงเวลาที่อนุญาต (เริ่ม ${req.timeFrom} น.) ขณะนี้ ${now} น.`;
    if (now > req.timeTo) return `เลยเวลาที่อนุญาตแล้ว (ถึง ${req.timeTo} น.) ขณะนี้ ${now} น.`;
    return null;
  }

  /** Why this request may not enter right now, or null when it may. */
  denyReason(req: Pick<GateRequest, 'status' | 'visitDateFrom' | 'visitDateTo'>) {
    const today = todayBkk();
    // The hourly job may already have closed a past-dated request (EXPIRED / COMPLETED); say "past the date" rather than a vague "closed".
    if (['APPROVED', 'IN_PROGRESS', 'EXPIRED', 'COMPLETED'].includes(req.status) && today > dateOnly(req.visitDateTo)) {
      return `เลยกำหนดวันที่ขออนุญาตเข้าแล้ว (สิ้นสุด ${thaiDate(req.visitDateTo)})`;
    }
    if (req.status === 'COMPLETED') return 'ทุกคนออกจากพื้นที่ครบแล้ว — คำขอนี้ปิดแล้ว';
    if (!['APPROVED', 'IN_PROGRESS'].includes(req.status)) return 'คำขอนี้ยังไม่ได้รับอนุญาต หรือถูกยกเลิก/ปิดไปแล้ว';
    if (today < dateOnly(req.visitDateFrom)) return `ยังไม่ถึงวันที่อนุญาต (เริ่ม ${thaiDate(req.visitDateFrom)})`;
    return null;
  }

  /** Recent QR scans, so a guard's PC can show what the phone just scanned. Kept in memory: it only needs to live a minute. */
  // Starts from the clock so numbers keep increasing across API restarts (open pages remember the last one they saw).
  private scanSeq = Date.now();
  private scans: { seq: number; at: number; token: string; client: string; by: string; gate: GateKind | null }[] = [];

  /** A screen set to a gate sees only scans made at that same gate (ป้อม 1 never pops up ป้อม 2's scans); a screen with no gate sees all. */
  scanFeed(since: number, gate?: GateKind) {
    const cutoff = Date.now() - 60_000;
    this.scans = this.scans.filter((x) => x.at >= cutoff);
    return { last: this.scanSeq, scans: this.scans.filter((x) => x.seq > since && (!gate || x.gate === gate)) };
  }

  /**
   * Scanning a pass or typing a request number. With พื้นที่ป้อม on, a guard (not ADMIN) must be inside a gate's circle for this too
   * (user, 10 ธ.ค. 2569: outside the area they may not scan or type). The one exception: a guard console on a desktop PC showing a scan that
   * a phone just made and the server already checked (`echo`, only for a token scanned within the last minute).
   */
  async lookupQr(user: AuthUser, token: string, geo: GeoDto, scanned?: { client: string; by: string; gate: GateKind | null }, echo = false) {
    let gateAt: GateKind | null = null;
    const guard = user.roles.includes('SECURITY') && !user.roles.includes('ADMIN');
    if (guard && (await loadGeofence(this.prisma)).enabled) {
      const t = token.trim();
      const shown = echo && this.scans.some((x) => x.token === t && Date.now() - x.at < 60_000);
      if (!shown) gateAt = (await resolveGate(this.prisma, user, undefined, geo)).gate;
    }
    const res = await this.findQr(token);
    if (scanned) this.scans.push({ seq: ++this.scanSeq, at: Date.now(), token: token.trim(), ...scanned, gate: gateAt ?? scanned.gate });
    return res;
  }

  /**
   * Multi-day requests: someone who left on an earlier day is expected again today, so put them back to NOT_ARRIVED
   * (once per day, the first time the gate is used). Without this, "everyone has left" is true on the last day as soon as
   * the people who did come leave, and the request is closed before the others arrive. Idempotent: anyone with an OUT
   * record today is left alone.
   */
  private resetDay: string | null = null;
  private async resetNewDay() {
    const today = todayBkk();
    if (this.resetDay === today) return;
    await this.prisma.$executeRaw`
      UPDATE request_visitors v
      SET "gateStatus" = 'NOT_ARRIVED', "inFactory" = false
      WHERE v."gateStatus" = 'LEFT'
        AND v."requestId" IN (
          SELECT r.id FROM requests r
          WHERE r.status IN ('APPROVED', 'IN_PROGRESS') AND r."visitDateFrom" <= ${today}::date AND r."visitDateTo" >= ${today}::date
        )
        AND NOT EXISTS (
          SELECT 1 FROM gate_logs l
          WHERE l."visitorId" = v.id AND l.direction = 'OUT'
            AND (l."loggedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bangkok')::date = ${today}::date
        )`;
    this.resetDay = today;
  }

  /**
   * "2569/0044", "2569-44", "0044" or "44" → { no: "2569/0044" } (no year = this Buddhist year).
   * A pass number after it ("2569/0044-2", "44-2") → { no, pass: 2 } = that one pass, like scanning its QR (user, 18 ธ.ค. 2569).
   * Anything else (a QR token) → null.
   */
  private typedRequestNo(input: string): { no: string; pass: number | null } | null {
    const s = input.trim();
    const m = /^(?:(2[5-6]\d{2})\s*[/-]\s*)?(\d{1,4})(?:\s*[-.]\s*(\d{1,3}))?$/.exec(s);
    if (!m) return null;
    const year = m[1] ?? String(Number(todayBkk().slice(0, 4)) + 543);
    return { no: `${year}/${m[2].padStart(4, '0')}`, pass: m[3] ? Number(m[3]) : null };
  }

  private async findQr(token: string) {
    await this.resetNewDay();
    const visitor = await this.prisma.requestVisitor.findUnique({
      where: { qrToken: token.trim() },
      include: { request: { include: gateRequestInclude } },
    });
    if (!visitor) {
      // บัตรผ่านของรถ (user, 14 ธ.ค. 2569): opens the party with that car's riders ticked.
      const car = await this.prisma.requestVehicle.findUnique({ where: { passToken: token.trim() }, select: { id: true, requestId: true } });
      if (car) {
        const r = await this.prisma.request.findUniqueOrThrow({ where: { id: car.requestId }, include: gateRequestInclude });
        return { visitorId: null as number | null, group: true, vehicleId: car.id as number | null, request: await this.present(r) };
      }
      // The group QR: one scan opens the whole party.
      // Typed by hand: the request number printed big on the pass ("2569/0044", "0044" or "44" = this year) opens the party like the group QR.
      const typed = this.typedRequestNo(token);
      const requestNo = typed?.no;
      const group = await this.prisma.request.findUnique({
        where: requestNo ? { requestNo } : { groupToken: token.trim() },
        include: gateRequestInclude,
      });
      if (!group) throw new NotFoundException(requestNo ? `ไม่พบคำขอเลขที่ ${requestNo}` : 'ไม่พบ QR Code นี้ในระบบ');
      if (requestNo && !group.approvedAt) throw new BadRequestException(`คำขอ ${requestNo} ยังไม่ได้รับอนุมัติ — ไม่มีบัตรผ่าน`);
      if (typed?.pass) {
        // "2569/0044-2" = pass no. 2 of that request (same order as the pass page): act as if its QR was scanned
        const all = await this.prisma.request.findUniqueOrThrow({
          where: { id: group.id },
          select: {
            vehicles: { select: { id: true, seq: true, passToken: true, addedLateAt: true } },
            visitors: { select: { id: true, seq: true, vehicleId: true, qrToken: true, addedLateAt: true } },
          },
        });
        const order = passOrder(all.vehicles, all.visitors);
        const ref = order[typed.pass - 1];
        if (!ref) throw new NotFoundException(`คำขอ ${requestNo} มีบัตร ${order.length} ใบ — ไม่มีใบที่ ${typed.pass}`);
        const request = await this.present(group);
        return ref.kind === 'car'
          ? { visitorId: null as number | null, group: true, vehicleId: ref.id as number | null, request }
          : { visitorId: ref.id as number | null, group: false, vehicleId: null as number | null, request };
      }
      return { visitorId: null as number | null, group: true, vehicleId: null as number | null, request: await this.present(group) };
    }
    const { request, ...v } = visitor;
    return { visitorId: v.id as number | null, group: false, vehicleId: null as number | null, request: await this.present(request) };
  }

  /** One request as the gate sees it, whatever its status — used to refresh the open dialog after a check-in/out. */
  async one(id: number) {
    const r = await this.prisma.request.findUnique({ where: { id }, include: gateRequestInclude });
    if (!r) throw new NotFoundException('ไม่พบคำขอ');
    return await this.present(r);
  }

  /** Requests allowed in today, optionally filtered by name / plate / number. */
  async today(q?: string) {
    await this.resetNewDay();
    const today = parseDateOnly(todayBkk());
    const term = q?.trim();
    const requests = await this.prisma.request.findMany({
      where: {
        status: { in: ['APPROVED', 'IN_PROGRESS'] },
        visitDateFrom: { lte: today },
        visitDateTo: { gte: today },
        // บัตรยื่นเอง that lasts a month: listed on its first day and on days its people came; a search finds it any day
        ...(!term && { NOT: { selfSubmitted: true, visitDateFrom: { lt: today }, visitors: { every: { gateStatus: 'NOT_ARRIVED' } } } }),
        ...(term && {
          OR: [
            { requestNo: { contains: term } },
            { applicantOrg: { contains: term, mode: 'insensitive' } },
            { visitors: { some: { fullName: { contains: term, mode: 'insensitive' } } } },
            { visitors: { some: { vehiclePlate: { contains: term, mode: 'insensitive' } } } },
            { visitors: { some: { idCardNo: { contains: term.replace(/[\s-]/g, '') } } } },
          ],
        }),
      },
      include: gateRequestInclude,
      orderBy: { timeFrom: 'asc' },
    });
    return Promise.all(requests.map((r) => this.present(r)));
  }

  async inside() {
    const visitors = await this.prisma.requestVisitor.findMany({
      where: { gateStatus: 'INSIDE' },
      include: {
        request: { select: { id: true, requestNo: true, applicantOrg: true, timeTo: true, visitDateTo: true } },
        gateLogs: { ...entranceInLog, take: undefined, select: { loggedAt: true, vehiclePlateChecked: true } },
        gateIssues: { where: { releasedAt: null }, ...openIssueSelect },
      },
    });
    return visitors.map(({ gateLogs, gateIssues, ...v }) => {
      const car = cameWith(v.vehiclePlate, gateLogs);
      const deadline = stayDeadline(gateLogs[0]?.loggedAt, v.request.visitDateTo, v.request.timeTo);
      return { ...v, cameWith: car, enteredAt: gateLogs[0]?.loggedAt ?? null, hold: gateIssues[0] ? holdView(gateIssues[0]) : null, deadline, overdueMin: overMinutes(deadline) };
    });
  }

  async logs(date?: string) {
    const day = date ?? todayBkk();
    const start = new Date(`${day}T00:00:00+07:00`);
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    return this.prisma.gateLog.findMany({
      where: { loggedAt: { gte: start, lt: end } },
      orderBy: { loggedAt: 'desc' },
      include: {
        visitor: { select: { fullName: true, vehiclePlate: true } },
        request: { select: { id: true, requestNo: true, applicantOrg: true } },
        guard: { select: { fullName: true } },
      },
    });
  }

  /** Which gate this action is recorded at — from the phone's position when พื้นที่ป้อม is on (see geofence.ts). */
  private gateFor(user: AuthUser, dto: GeoDto & { gate?: GateKind }): Promise<GateLocation> {
    return resolveGate(this.prisma, user, dto.gate, dto);
  }

  /** What the gate page needs: the switch, both pins, and whether this user is checked. */
  async geofence(user: AuthUser) {
    const fence = await loadGeofence(this.prisma);
    return { ...fence, checked: fence.enabled && !user.roles.includes('ADMIN'), maxAccuracy: MAX_ACCURACY_M };
  }

  async checkIn(user: AuthUser, visitorId: number, dto: GateActionDto, preset?: GateLocation) {
    const visitor = await this.visitorWithRequest(visitorId);
    const loc = preset ?? (await this.gateFor(user, dto));
    const gate = loc.gate;
    const reason = this.denyReason(visitor.request);
    if (reason) throw new BadRequestException(reason);

    if (gate === 'FACTORY') {
      if ((visitor.factoryAccess ?? visitor.request.factoryAccess) === false) throw new BadRequestException(FACTORY_DENIED);
      // Everyone must come through ป้อม 1 (office zone) first; ป้อม 2 only lets them into the factory zone.
      if (visitor.gateStatus !== 'INSIDE') throw new BadRequestException('ต้องผ่านป้อม 1 (โซนออฟฟิศ) และบันทึกเข้าก่อน จึงจะเข้าโซนโรงงานได้');
      if (visitor.inFactory) throw new BadRequestException('บุคคลนี้บันทึกเข้าโซนโรงงานแล้ว');
      const safety = this.safetyBlock(visitor.request) ?? (await this.untrainedReasons([visitor])).get(visitorId);
      if (safety) throw new BadRequestException(safety);
      // ผู้เข้าโซนโรงงานต้องมีคู่มือความปลอดภัย — รับจาก รปภ. ป้อม 2 ครั้งแรกที่เข้า (user, 12 ธ.ค. 2569).
      if (!visitor.handbookAt && !dto.handbook) throw new BadRequestException(`${visitor.fullName} ยังไม่ได้รับคู่มือความปลอดภัย — มอบคู่มือแล้วกด "มอบคู่มือแล้ว" ก่อนเข้าโซนโรงงาน`);
      const giveHandbook = !visitor.handbookAt;
      await this.prisma.$transaction(async (tx) => {
        // Lock the request, then re-check on fresh data so a double click / two scanners can't both pass.
        const cur = await this.lockFresh(tx, visitorId);
        if (cur.gateStatus !== 'INSIDE') throw new BadRequestException('ต้องผ่านป้อม 1 (โซนออฟฟิศ) และบันทึกเข้าก่อน จึงจะเข้าโซนโรงงานได้');
        if (cur.inFactory) throw new BadRequestException('บุคคลนี้บันทึกเข้าโซนโรงงานแล้ว');
        const blocked = this.safetyBlock(cur.request);
        if (blocked) throw new BadRequestException(blocked);
        await tx.requestVisitor.update({ where: { id: visitorId }, data: { inFactory: true, ...(giveHandbook && { handbookAt: new Date(), handbookById: user.id }) } });
        await startCarStay(tx, cur.vehicleId);
        await tx.gateLog.create({ data: { ...this.log(user, visitor, 'IN', dto, loc), handbookGiven: giveHandbook, ...(giveHandbook && { note: [dto.note, 'มอบคู่มือความปลอดภัย'].filter(Boolean).join(' · ') }) } });
      });
      return;
    }

    if (visitor.gateStatus === 'INSIDE') throw new BadRequestException('บุคคลนี้บันทึกเข้าพื้นที่แล้ว');
    if (!visitor.idCardNo) throw new BadRequestException(`ยังไม่มีเลขบัตรประชาชนของ ${visitor.fullName} — กรอกเลขบัตรก่อนบันทึกเข้า`);

    let first = false;
    await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockFresh(tx, visitorId);
      if (cur.gateStatus === 'INSIDE') throw new BadRequestException('บุคคลนี้บันทึกเข้าพื้นที่แล้ว');
      const reasonNow = this.denyReason(cur.request);
      if (reasonNow) throw new BadRequestException(reasonNow);
      first = cur.request.status === 'APPROVED';
      await tx.requestVisitor.update({ where: { id: visitorId }, data: { gateStatus: 'INSIDE', overdueNotifiedAt: null, overdueHrNotifiedAt: null } });
      await this.rideActualCar(tx, cur, dto.vehiclePlateChecked);
      await tx.gateLog.create({ data: this.log(user, visitor, 'IN', dto, loc) });
      if (first) {
        await this.workflow.transition(tx, cur.request, {
          to: 'IN_PROGRESS',
          step: 'SYSTEM',
          action: 'ENTER',
          actorId: user.id,
          comment: 'ผู้เข้าพื้นที่คนแรกผ่านป้อม รปภ.',
        });
      }
    });
    if (first) {
      await this.workflow.notifyProgress(
        visitor.request,
        `คำขอ ${visitor.request.requestNo} ผู้เข้าพื้นที่เข้าโรงงานแล้ว`,
        `${visitor.fullName} ผ่าน ${GATE_LABEL[gate]} เวลา ${timeBkk()} น.`,
      );
    }
  }

  /**
   * The guard fills in (or corrects) the ID card data at the gate — typed, or read from a photo of the card (scanCard).
   * Since 12 ธ.ค. 2569 the request form no longer asks for the ID number; this is where it is collected, and HR sees it in ค้นหาบุคคล.
   */
  async setIdCard(user: AuthUser, visitorId: number, dto: IdCardDto) {
    if (!validIdCard(dto.idCardNo)) throw new BadRequestException('เลขบัตรประชาชนไม่ถูกต้อง (13 หลัก หรือเลขพาสปอร์ตของชาวต่างชาติ)');
    // an 8-digit licence number would pass as a passport number
    if (dto.idCardDocType === 'driving_licence' && /^\d{1,12}$/.test(normalizeIdCard(dto.idCardNo))) throw new BadRequestException('นี่คือเลขที่ใบขับขี่ — กรุณาใช้เลขประจำตัวประชาชน 13 หลักที่อยู่บนใบขับขี่');
    const v = await this.visitorWithRequest(visitorId);
    if (dto.idCardCopyId) {
      const c = await this.prisma.idCardCopy.findUnique({ where: { id: dto.idCardCopyId }, select: { uploadedBy: true } });
      if (!c || c.uploadedBy !== user.id) throw new BadRequestException('ไม่พบรูปบัตรที่สแกน กรุณาสแกนใหม่');
    }
    const idCardNo = normalizeIdCard(dto.idCardNo);
    const changed = v.idCardNo !== idCardNo;
    // photos are kept only until HR has recorded the card: same number, already recorded → the new photo is not needed
    const keepPhoto = !!dto.idCardCopyId && (changed || !v.hrRecordedAt);
    await this.prisma.requestVisitor.update({
      where: { id: visitorId },
      data: {
        idCardNo,
        // a new / corrected number goes back to HR's "รอบันทึก" list
        ...(changed && { hrRecordedAt: null, hrRecordedById: null }),
        ...(dto.idCardName !== undefined && { idCardName: dto.idCardName?.trim() || null }),
        ...(dto.idCardExpiry !== undefined && { idCardExpiry: dto.idCardExpiry ? parseDateOnly(dto.idCardExpiry) : null }),
        ...(dto.idCardDocType !== undefined && { idCardDocType: dto.idCardDocType }),
        ...(dto.birthDate && !v.birthDate && { birthDate: parseDateOnly(dto.birthDate) }),
        ...(keepPhoto && { idCardCopyId: dto.idCardCopyId }),
        idCardCheckedAt: new Date(),
        idCardCheckedById: user.id,
      },
    });
    if (dto.idCardCopyId && !keepPhoto) await dropCopyIfUnused(this.prisma, dto.idCardCopyId);
    if (keepPhoto && v.idCardCopyId && v.idCardCopyId !== dto.idCardCopyId) await dropCopyIfUnused(this.prisma, v.idCardCopyId);
    // Trained with a name only (visitor groups without a birth date): now that the ID number is known, their training record
    // moves under it so it shows in ค้นหาบุคคล. Only this visit's record — the name alone may be someone else's.
    if (!v.birthDate) {
      await this.prisma.personRecord.updateMany({
        where: { idCardNo: nameOnlyKey(v.fullName), kind: 'TRAINING', expiresAt: v.request.visitDateTo },
        data: { idCardNo },
      });
    }
    // HR keeps these records (user, 12 ธ.ค. 2569): tell every HR user; the pop-up and the page show the details. No ID number in the message.
    if (changed) {
      await this.notify.toRole('HR', {
        requestId: v.requestId,
        type: 'ID_CARD',
        title: `🪪 รปภ. บันทึกบัตรแล้ว — ${v.fullName}`,
        message: `${v.request.applicantOrg} (คำขอ ${v.request.requestNo}) · กรอกข้อมูลที่หน้า "ข้อมูลบัตรผู้เข้าพื้นที่"`,
      });
    }
  }

  /** Photo of the card from the guard's phone: kept as an ID card copy and read (name, number, birth date, expiry) for the guard to confirm. */
  async scanCard(user: AuthUser, visitorId: number, file: Express.Multer.File) {
    if (!file) throw new BadRequestException('กรุณาถ่ายรูปบัตร');
    await this.visitorWithRequest(visitorId);
    const copy = await this.prisma.idCardCopy.create({ data: { filePath: file.filename, mimeType: file.mimetype, fileSize: file.size, uploadedBy: user.id } });
    const read = await readIdCard(await readFile(file.path)).catch(() => null);
    return { copyId: copy.id, read };
  }

  /** The guard cancelled or took the photo again: the unsaved photo goes at once. Only their own, and never one already saved. */
  async discardScan(user: AuthUser, copyId: number) {
    const own = await this.prisma.idCardCopy.findFirst({ where: { id: copyId, uploadedBy: user.id }, select: { id: true } });
    if (own) await dropCopyIfUnused(this.prisma, copyId);
  }

  /** Record several people of one group at once; each person still follows the normal gate rules. */
  async groupAction(user: AuthUser, requestId: number, direction: 'in' | 'out', dto: GroupActionDto) {
    const visitors = await this.prisma.requestVisitor.findMany({ where: { requestId, id: { in: dto.visitorIds } }, orderBy: { seq: 'asc' } });
    const done: number[] = [];
    const failed: { id: number; name: string; reason: string }[] = [];
    // Position checked once for the whole group (outside every gate → nothing is recorded).
    const loc = await this.gateFor(user, dto);
    for (const v of visitors) {
      try {
        const plate = direction === 'in' ? dto.plates?.[String(v.id)] : undefined;
        const body = { method: dto.method, gate: dto.gate, exitCheck: dto.exitCheck, handbook: dto.handbook, vehiclePlateChecked: typeof plate === 'string' ? plate.slice(0, 100) : undefined } as GateActionDto;
        if (direction === 'in') await this.checkIn(user, v.id, body, loc);
        else await this.checkOut(user, v.id, body, loc);
        done.push(v.id);
      } catch (e) {
        failed.push({ id: v.id, name: v.fullName, reason: (e as Error).message });
      }
    }
    return { done: done.length, failed };
  }

  async checkOut(user: AuthUser, visitorId: number, dto: GateActionDto, preset?: GateLocation) {
    const visitor = await this.visitorWithRequest(visitorId);
    const loc = preset ?? (await this.gateFor(user, dto));
    const gate = loc.gate;
    if (visitor.gateStatus !== 'INSIDE') throw new BadRequestException('บุคคลนี้ยังไม่ได้บันทึกเข้าพื้นที่');
    if (gate === 'FACTORY') {
      // Leaving the factory zone only — no car/bag check here (customer, 7 ธ.ค. 2569): everyone is checked once, at ป้อม 1.
      if (!visitor.inFactory) throw new BadRequestException('บุคคลนี้ไม่ได้อยู่ในโซนโรงงาน');
      await this.prisma.$transaction(async (tx) => {
        const cur = await this.lockFresh(tx, visitorId);
        if (cur.gateStatus !== 'INSIDE') throw new BadRequestException('บุคคลนี้ยังไม่ได้บันทึกเข้าพื้นที่');
        if (!cur.inFactory) throw new BadRequestException('บุคคลนี้ไม่ได้อยู่ในโซนโรงงาน');
        await tx.requestVisitor.update({ where: { id: visitorId }, data: { inFactory: false } });
        await tx.gateLog.create({ data: this.log(user, visitor, 'OUT', { ...dto, exitCheck: undefined }, loc) });
        await endCarStayIfEmpty(tx, cur.vehicleId);
      });
      return;
    }

    // The final exit (ป้อม 1) always starts with checking the car and bags.
    if (dto.exitCheck !== 'PASS') throw new BadRequestException('กรุณาตรวจรถและสัมภาระก่อนบันทึกออก');

    const completed = await this.prisma.$transaction(async (tx) => {
      const cur = await this.lockFresh(tx, visitorId);
      if (cur.gateStatus !== 'INSIDE') throw new BadRequestException('บุคคลนี้ยังไม่ได้บันทึกเข้าพื้นที่');
      // Leaving the company at ป้อม 1 while the record still says "in the factory" (ป้อม 2 exit forgotten): allow, and note it.
      const forgotFactoryExit = cur.inFactory;
      await tx.requestVisitor.update({ where: { id: visitorId }, data: { gateStatus: 'LEFT', inFactory: false } });
      if (forgotFactoryExit) await endCarStayIfEmpty(tx, cur.vehicleId);
      const released = await this.release(tx, user, visitorId);
      const entered = await tx.gateLog.findFirst({ where: { visitorId, ...entranceInLog.where }, orderBy: { loggedAt: 'desc' }, select: { loggedAt: true } });
      const overtimeMin = overMinutes(stayDeadline(entered?.loggedAt, cur.request.visitDateTo, cur.request.timeTo)) || null;
      const note = [dto.note, overtimeMin && `ออกเกินเวลา ${fmtOver(overtimeMin)}`, forgotFactoryExit && 'ออกที่ป้อม 1 โดยไม่ได้บันทึกออกจากโซนโรงงานที่ป้อม 2', released && RELEASED_NOTE].filter(Boolean).join(' · ');
      await tx.gateLog.create({ data: { ...this.log(user, visitor, 'OUT', { ...dto, note: note || undefined }, loc), overtimeMin } });
      const remaining = await tx.requestVisitor.count({
        where: { requestId: visitor.requestId, gateStatus: { not: 'LEFT' } },
      });
      // Everyone has left on the last permitted day → the visit is over. A month card (ยื่นเอง) stays usable to the end of its last day.
      const monthCard = visitor.request.selfSubmitted && visitor.request.visitDateTo > visitor.request.visitDateFrom;
      if (!monthCard && remaining === 0 && todayBkk() >= dateOnly(visitor.request.visitDateTo)) {
        await this.workflow.transition(tx, { ...visitor.request, status: 'IN_PROGRESS' }, {
          to: 'COMPLETED',
          step: 'SYSTEM',
          action: 'COMPLETE',
          actorId: user.id,
          comment: 'ผู้เข้าพื้นที่ออกครบทุกคนแล้ว',
        });
        return true;
      }
      return false;
    });
    if (completed) {
      await this.workflow.notifyProgress(
        visitor.request,
        `คำขอ ${visitor.request.requestNo} เสร็จสิ้นแล้ว`,
        `ผู้เข้าพื้นที่ออกจากโรงงานครบทุกคน เวลา ${timeBkk()} น.`,
      );
    }
  }

  /**
   * The guard found something on the way out (company property in the car, refused a search…). The person is NOT checked out:
   * they stay on the "inside" list marked "รอ HR", and HR + the host employee are notified at once.
   */
  async reportIssue(user: AuthUser, visitorId: number, dto: IssueDto, file?: Express.Multer.File) {
    const visitor = await this.visitorWithRequest(visitorId);
    const { gate } = await this.gateFor(user, dto);
    if (visitor.gateStatus !== 'INSIDE') throw new BadRequestException('บุคคลนี้ไม่ได้อยู่ในพื้นที่');
    const issue = await this.prisma.gateIssue.create({
      data: {
        requestId: visitor.requestId,
        visitorId,
        gate,
        reason: dto.reason.trim(),
        note: dto.note?.trim() || null,
        photo: file?.filename ?? null,
        guardId: user.id,
      },
    });
    const msg = {
      requestId: visitor.requestId,
      type: 'GATE_ISSUE',
      title: `⚠️ รปภ. ตรวจพบปัญหาขาออก — ${visitor.fullName}`,
      message: `${visitor.request.applicantOrg} (คำขอ ${visitor.request.requestNo}) · ${GATE_LABEL[gate]} · ${dto.reason}${dto.note ? ` — ${dto.note}` : ''} · ยังไม่ให้ออก รอตรวจสอบ`,
    };
    await this.notify.toRole('HR', msg);
    await this.notify.toUsers([visitor.request.requesterId], msg);
    return { id: issue.id };
  }

  /** HR's list: open = people still held at a gate; all = history, newest first (filter by text / date). */
  async listIssues(query: { tab?: string; q?: string; from?: string; to?: string }) {
    const where: Prisma.GateIssueWhereInput = {};
    if (query.tab !== 'all') where.releasedAt = null;
    const q = query.q?.trim();
    if (q) {
      where.OR = [
        { visitor: { fullName: { contains: q, mode: 'insensitive' } } },
        { visitor: { vehiclePlate: { contains: q, mode: 'insensitive' } } },
        { request: { applicantOrg: { contains: q, mode: 'insensitive' } } },
        { request: { requestNo: { contains: q } } },
        { reason: { contains: q } },
      ];
    }
    const from = query.from && new Date(query.from + 'T00:00:00+07:00');
    const to = query.to && new Date(query.to + 'T23:59:59.999+07:00');
    if ((from && !isNaN(+from)) || (to && !isNaN(+to))) where.createdAt = { ...(from && !isNaN(+from) ? { gte: from } : {}), ...(to && !isNaN(+to) ? { lte: to } : {}) };
    const rows = await this.prisma.gateIssue.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: {
        id: true, reason: true, note: true, gate: true, photo: true, createdAt: true, releasedAt: true,
        hrResult: true, hrNote: true, hrAt: true, hrBy: { select: { fullName: true } },
        guard: { select: { fullName: true } },
        visitor: { select: { id: true, fullName: true, position: true, idCardNo: true, vehiclePlate: true, gateStatus: true } },
        request: {
          select: {
            id: true, requestNo: true, applicantOrg: true, applicantName: true, purpose: true, visitDateFrom: true, visitDateTo: true, timeFrom: true, timeTo: true,
            requester: { select: { fullName: true, phone: true, position: true, department: { select: { name: true } } } },
          },
        },
      },
    });
    const openCount = query.tab === 'all' ? await this.prisma.gateIssue.count({ where: { releasedAt: null } }) : rows.length;
    return { openCount, rows: rows.map(({ photo, ...r }) => ({ ...r, hasPhoto: !!photo })) };
  }

  /** HR records what they found / did. Does not let the person out — the guard still presses "ปกติ" at the gate. */
  async setIssueHr(user: AuthUser, id: number, dto: IssueHrDto) {
    if (dto.result !== 'NO_PROBLEM' && !dto.note?.trim()) throw new BadRequestException('กรุณาระบุรายละเอียด');
    const issue = await this.prisma.gateIssue.findUnique({ where: { id }, select: { id: true } });
    if (!issue) throw new NotFoundException('ไม่พบรายการ');
    await this.prisma.gateIssue.update({ where: { id }, data: { hrResult: dto.result, hrNote: dto.note?.trim() || null, hrAt: new Date(), hrById: user.id } });
    await this.prisma.auditLog.create({ data: { userId: user.id, entity: 'gate_issue', entityId: String(id), action: 'HR_RESULT', newData: { result: dto.result, note: dto.note ?? null } } }).catch(() => undefined);
  }

  /** File path of a problem photo (guards, HR and admin only — see controller). */
  async issuePhoto(id: number) {
    const issue = await this.prisma.gateIssue.findUnique({ where: { id }, select: { photo: true } });
    const file = issue?.photo ? storedPath(issue.photo) : null;
    if (!file || !existsSync(file)) throw new NotFoundException('ไม่พบรูป');
    return file;
  }

  /** Marks the visitor's open problems as released (the guard checked again and let them out). */
  private async release(tx: Prisma.TransactionClient, user: AuthUser, visitorId: number) {
    const r = await tx.gateIssue.updateMany({ where: { visitorId, releasedAt: null }, data: { releasedAt: new Date(), releasedById: user.id } });
    return r.count > 0;
  }

  /** Lock the visitor's request row (serialises gate actions on one request) and return fresh visitor + request. */
  /**
   * ป้อม 1 entry: put the person in the car they really came with (user, 18 ธ.ค. 2569), so the 60-minute clock at ป้อม 2,
   * its alerts and the overstay history use the real plate. Another car of the request with that plate is reused; an unknown
   * plate becomes a new car of the request (zone = the person's own, like a car added on site). '' = came without a car.
   * The plate typed on the request (visitor.vehiclePlate) is kept as it was.
   */
  private async rideActualCar(
    tx: Prisma.TransactionClient,
    v: { id: number; requestId: number; vehicleId: number | null; factoryAccess: boolean | null; request: { factoryAccess: boolean | null } },
    checked: string | undefined,
  ) {
    if (typeof checked !== 'string') return; // not asked (older screens)
    const plate = checked.trim();
    const cars = await tx.requestVehicle.findMany({ where: { requestId: v.requestId } });
    const now = cars.find((c) => c.id === v.vehicleId) ?? null;
    if (!plate) {
      if (now) await tx.requestVisitor.update({ where: { id: v.id }, data: { vehicleId: null } });
      return;
    }
    if (now && plateKeyOf(now.plate) === plateKeyOf(plate)) return;
    const car =
      cars.find((c) => plateKeyOf(c.plate) === plateKeyOf(plate)) ??
      (await tx.requestVehicle.create({
        data: {
          requestId: v.requestId,
          seq: Math.max(0, ...cars.map((c) => c.seq)) + 1,
          plate,
          factoryAccess: v.factoryAccess ?? v.request.factoryAccess ?? false,
          passToken: randomBytes(18).toString('base64url'),
          addedLateAt: new Date(),
        },
      }));
    await tx.requestVisitor.update({ where: { id: v.id }, data: { vehicleId: car.id } });
  }

  /**
   * แก้ทะเบียนหลังบันทึกเข้า (user, 19 ธ.ค. 2569): the guard at ป้อม 1 typed the wrong plate (or noticed another car) and the people are already
   * inside. Corrects their latest ป้อม 1 entry and moves them to the right car; no extra in/out record. The old value stays in the entry's
   * note and in audit_logs.
   */
  async fixPlate(user: AuthUser, requestId: number, dto: PlateFixDto) {
    const loc = await this.gateFor(user, dto);
    if (loc.gate !== 'ENTRANCE') throw new BadRequestException('แก้ทะเบียนได้ที่ป้อม 1 เท่านั้น');
    const plate = dto.plate.trim().replace(/\s+/g, ' ');
    if (plate && !plateKeyOf(plate)) throw new BadRequestException('ทะเบียนรถไม่ถูกต้อง');
    const ids = [...new Set(dto.visitorIds)];
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${requestId} FOR UPDATE`;
      const people = await tx.requestVisitor.findMany({ where: { id: { in: ids }, requestId }, include: { request: { select: { factoryAccess: true } }, vehicle: true } });
      if (people.length !== ids.length) throw new NotFoundException('ไม่พบผู้เข้าพื้นที่');
      const out = people.find((v) => v.gateStatus !== 'INSIDE');
      if (out) throw new BadRequestException(`${out.fullName} ไม่ได้อยู่ในพื้นที่ — แก้ทะเบียนไม่ได้`);
      if (!plate && people.some((v) => v.inFactory)) throw new BadRequestException('มีคนอยู่ในโซนโรงงาน ระบบจับเวลารถอยู่ — ลบทะเบียนไม่ได้ พิมพ์ทะเบียนที่ถูกต้องแทน');
      // people who came in different cars are moved car by car, so each car's clock follows its own riders
      const byCar = new Map<number | null, typeof people>();
      for (const v of people) byCar.set(v.vehicleId, [...(byCar.get(v.vehicleId) ?? []), v]);
      for (const [fromId, group] of byCar) {
        let since = new Date();
        let typedHere = false;
        for (const v of group) {
          const entry = await tx.gateLog.findFirst({ where: { visitorId: v.id, ...entranceInLog.where }, orderBy: { loggedAt: 'desc' } });
          if (!entry) throw new BadRequestException(`ไม่พบบันทึกเข้าของ ${v.fullName}`);
          if (entry.loggedAt < since) since = entry.loggedAt;
          const old = entry.vehiclePlateChecked ?? v.vehicle?.plate ?? v.vehiclePlate ?? '';
          // the wrong car was created by this very entry
          if (v.vehicle?.addedLateAt && Math.abs(v.vehicle.addedLateAt.getTime() - entry.loggedAt.getTime()) < 60_000) typedHere = true;
          if (old.trim() === plate) continue;
          const note = `แก้ทะเบียน ${timeBkk()} น. โดย ${user.fullName}: ${old.trim() || 'ไม่ได้นำรถมา'} → ${plate || 'ไม่ได้นำรถมา'}`;
          await tx.gateLog.update({ where: { id: entry.id }, data: { vehiclePlateChecked: plate, note: [entry.note, note].filter(Boolean).join(' · ') } });
          await tx.auditLog.create({ data: { userId: user.id, entity: 'gate_plate', entityId: String(v.id), action: 'UPDATE', oldData: { plate: old }, newData: { plate } } });
          await this.rideActualCar(tx, v, plate);
        }
        const moved = await tx.requestVisitor.findMany({ where: { id: { in: group.map((v) => v.id) } }, select: { id: true, vehicleId: true } });
        const toId = moved[0].vehicleId;
        if (toId !== fromId) {
          if (toId) await moveCarStay(tx, fromId, toId, group.map((v) => v.id), since);
          // a car that only existed because of the typing mistake disappears again
          if (fromId && typedHere) await tx.requestVehicle.deleteMany({ where: { id: fromId, visitors: { none: {} }, overstays: { none: {} } } });
        } else if (toId && typedHere) {
          // same car, only the spelling differs
          await tx.requestVehicle.update({ where: { id: toId }, data: { plate } });
        }
      }
    });
  }

  private async lockFresh(tx: Prisma.TransactionClient, visitorId: number) {
    await tx.$queryRaw`SELECT id FROM requests WHERE id = (SELECT "requestId" FROM request_visitors WHERE id = ${visitorId}) FOR UPDATE`;
    const v = await tx.requestVisitor.findUnique({ where: { id: visitorId }, include: { request: true } });
    if (!v) throw new NotFoundException('ไม่พบผู้เข้าพื้นที่');
    return v;
  }

  /** Why ป้อม 2 is shut for the whole request: จป. has not allowed it (user, 16 ธ.ค. 2569). ป้อม 1 never asks. */
  private safetyBlock(r: { safetyState: SafetyState | null }) {
    if (r.safetyState === 'WAIT') return 'จป. ยังไม่ได้อนุมัติ — เข้าได้เฉพาะป้อม 1 (โซนออฟฟิศ)';
    if (r.safetyState === 'REJECT') return 'จป. ไม่อนุญาตให้เข้าโซนโรงงาน — เข้าได้เฉพาะป้อม 1 (โซนออฟฟิศ)';
    return null;
  }

  /**
   * ป้อม 2 needs a valid pass for the person's own training set — a quiz taken via the link, an earlier unexpired pass, or จป.'s
   * manual record. No set / a set switched off = no check; จป.'s tick "เคยมาแล้ว ไม่ต้องอบรมซ้ำ" counts too. Keyed by visitor id.
   */
  private async untrainedReasons(people: TrainRow[]) {
    const need = people.filter((v) => v.trainingSetId && v.trainingSet?.isActive && !v.priorVisitChecked);
    const passes = need.length ? await this.training.passesFor(need) : new Map<number, unknown>();
    return new Map(need.filter((v) => !passes.has(v.id)).map((v) => [v.id, `${v.fullName} ยังไม่ผ่านการอบรมความปลอดภัย — ให้ทำแบบทดสอบจากลิงก์อบรมให้ผ่านก่อนเข้าป้อม 2`]));
  }

  private async visitorWithRequest(id: number) {
    const v = await this.prisma.requestVisitor.findUnique({ where: { id }, include: { request: true, trainingSet: { select: { isActive: true } } } });
    if (!v) throw new NotFoundException('ไม่พบผู้เข้าพื้นที่');
    return v;
  }

  private log(user: AuthUser, v: { id: number; requestId: number }, direction: 'IN' | 'OUT', dto: GateActionDto, loc: GateLocation) {
    const { gate, ...geo } = loc;
    return {
      ...geo,
      requestId: v.requestId,
      visitorId: v.id,
      direction,
      guardId: user.id,
      method: dto.method,
      gate,
      gateName: GATE_LABEL[gate],
      // only ป้อม 1 entry asks for the car; '' is kept (= came without a car)
      vehiclePlateChecked: direction === 'IN' && loc.gate !== 'FACTORY' && typeof dto.vehiclePlateChecked === 'string' ? dto.vehiclePlateChecked.trim() : null,
      note: dto.note || null,
      exitChecked: direction === 'OUT' && dto.exitCheck === 'PASS',
    };
  }

  private async present(r: GateRequest) {
    // Problems found on earlier visits (same ID number, other requests) — a warning for the guard at the door.
    const ids = r.visitors.map((v) => v.idCardNo).filter((x): x is string => !!x);
    const past = ids.length
      ? await this.prisma.gateIssue.groupBy({ by: ['visitorId'], where: { requestId: { not: r.id }, visitor: { idCardNo: { in: ids } } }, _count: true })
      : [];
    const pastRows = past.length ? await this.prisma.requestVisitor.findMany({ where: { id: { in: past.map((x) => x.visitorId) } }, select: { id: true, idCardNo: true } }) : [];
    const pastBy = new Map<string, number>();
    for (const p of past) {
      const id = pastRows.find((x) => x.id === p.visitorId)?.idCardNo;
      if (id) pastBy.set(id, (pastBy.get(id) ?? 0) + p._count);
    }
    // รถคันนี้ / บริษัทนี้เคยอยู่โซนโรงงานเกิน 60 นาทีมาก่อน (other requests)
    const over = await pastOverstays(this.prisma, r.vehicles.map((c) => c.plate), [r.applicantOrg], r.id);
    const zoneOf = (v: { factoryAccess: boolean | null }) => v.factoryAccess ?? r.factoryAccess ?? false;
    // ประวัติพฤติกรรมที่ HR บันทึก (user, 14 ธ.ค. 2569) — a warning only, entry is not blocked.
    const behavior = await behaviorFor(this.prisma, r.visitors);
    // ป้อม 2 only: จป.'s result for the request, then each person's own training (user, 16 ธ.ค. 2569).
    const safetyBlock = r.visitors.some((v) => zoneOf(v)) ? this.safetyBlock(r) : null;
    const untrained = await this.untrainedReasons(r.visitors.filter((v) => zoneOf(v)));
    // ป้อม 2 shows a QR for each untrained person: they scan it and train on their own phone right there (user, 23 ธ.ค. 2569)
    // The list at the gate calls this for every request on each refresh: use the link and codes already loaded, and make them only when missing.
    const codes = new Map(r.visitors.flatMap((v) => (v.trainingCode ? [[v.id, v.trainingCode] as const] : [])));
    const link = !untrained.size ? null
      : r.trainingLinkToken && [...untrained.keys()].every((id) => codes.has(id)) ? { token: r.trainingLinkToken, codes, base: publicUrl() }
      : await this.training.ensureLink(r.id);
    return {
      id: r.id,
      requestNo: r.requestNo,
      status: r.status,
      selfSubmitted: r.selfSubmitted,
      vehicles: r.vehicles.map((c) => ({
        ...c,
        factoryAccess: c.factoryAccess ?? r.factoryAccess ?? false,
        minutes: c.factoryInAt ? minutesSince(c.factoryInAt) : null,
        pastOverstays: over.byPlate.get(plateKeyOf(c.plate)) ?? 0,
      })),
      orgPastOverstays: over.byOrg.get(orgKeyOf(r.applicantOrg)) ?? 0,
      factoryLimitMin: FACTORY_LIMIT_MIN,
      applicantName: r.applicantName,
      applicantOrg: r.applicantOrg,
      applicantPhone: r.applicantPhone,
      visitDateFrom: r.visitDateFrom,
      visitDateTo: r.visitDateTo,
      timeFrom: r.timeFrom,
      timeTo: r.timeTo,
      purpose: r.purpose,
      photoRequested: r.photoRequested,
      visitorType: typeLabels(r).join(' · '),
      department: r.department?.name ?? null,
      host: r.requester,
      areas: [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])],
      approvalDepartment: r.approvalDepartment?.name ?? null,
      // "anyone may go into the factory zone"; each visitor carries their own zone (by car) below
      factoryAccess: r.visitors.some((v) => zoneOf(v)),
      factoryDenyReason: r.visitors.some((v) => zoneOf(v)) ? null : FACTORY_DENIED,
      safetyState: r.safetyState,
      safetyBlock,
      trainingLink: link ? { token: link.token, base: link.base } : null,
      approval: r.approver ? { by: r.approver.fullName, position: r.approver.position, at: r.approvedAt } : null,
      assessment: r.assessments[0]
        ? { result: r.assessments[0].result, by: r.assessments[0].assessor.fullName, at: r.assessments[0].assessedAt }
        : null,
      timeWarning: this.timeWarning(r),
      riskLevel: r.assessments[0]?.riskLevel ?? null,
      measures: r.assessments[0]?.measures.map((m) => m.measure.name) ?? [],
      riskConditions: r.assessments[0]?.result === 'CONDITIONAL' ? r.assessments[0].conditions : null,
      visitors: r.visitors.map(({ gateIssues, gateLogs, trainingSet: _set, trainingCode: _code, ...v }, i) => ({
        ...v,
        cameWith: cameWith(v.vehiclePlate, gateLogs),
        factoryBlock: zoneOf(v) ? safetyBlock ?? untrained.get(v.id) ?? null : null,
        untrained: untrained.has(v.id),
        trainingCode: untrained.has(v.id) ? link?.codes.get(v.id) ?? null : null,
        visitorType: typeLabel(v),
        behavior: behavior[i].count ? behavior[i] : null,
        factoryAccess: zoneOf(v),
        hold: gateIssues[0] ? holdView(gateIssues[0]) : null,
        pastIssues: v.idCardNo ? pastBy.get(v.idCardNo) ?? 0 : 0,
      })),
      denyReason: this.denyReason(r),
    };
  }
}

/**
 * ID numbers on gate screens: the guard types / scans it at ป้อม 1, but once saved only HR sees it in full (user, 12 ธ.ค. 2569).
 * Masks every `visitors[].idCardNo` in a gate response (one request, a list, or { request }) for anyone without the HR role.
 */
function maskForViewer<T>(user: AuthUser, x: T): T {
  if (hasRole(user, 'HR')) return x;
  const req = (r: any) => (r && Array.isArray(r.visitors) ? { ...r, visitors: r.visitors.map((v: any) => ({ ...v, idCardNo: maskIdCard(v.idCardNo ?? null), idCardCopyId: null })) } : r);
  const one = (o: any) => (o && o.request ? { ...o, request: req(o.request) } : req(o));
  return (Array.isArray(x) ? x.map(one) : one(x)) as T;
}

const asGate = (g?: string): GateKind | null => (g === 'ENTRANCE' || g === 'FACTORY' ? g : null);

@Controller('gate')
@Roles('SECURITY', 'HR')
export class GateController {
  constructor(private readonly gate: GateService) {}

  @Get('qr/:token')
  lookup(@CurrentUser() user: AuthUser, @Param('token') token: string, @Query() geo: GeoDto, @Query('client') client?: string, @Query('gate') gate?: string, @Query('echo') echo?: string) {
    return this.gate.lookupQr(user, token, geo, client ? { client, by: user.fullName, gate: asGate(gate) } : undefined, echo === '1').then((r) => maskForViewer(user, r));
  }

  @Get('geofence')
  geofence(@CurrentUser() user: AuthUser) {
    return this.gate.geofence(user);
  }

  @Get('scan-feed')
  scanFeed(@Query('since') since?: string, @Query('gate') gate?: string) {
    return this.gate.scanFeed(Number(since) || 0, asGate(gate) ?? undefined);
  }

  @Get('today')
  today(@CurrentUser() user: AuthUser, @Query('q') q?: string) {
    return this.gate.today(q).then((r) => maskForViewer(user, r));
  }

  @Get('requests/:id')
  one(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.gate.one(id).then((r) => maskForViewer(user, r));
  }

  @Get('inside')
  inside() {
    return this.gate.inside();
  }

  @Get('logs')
  logs(@Query('date') date?: string) {
    return this.gate.logs(date);
  }

  @Put('visitors/:id/id-card')
  @HttpCode(204)
  @Roles('SECURITY')
  idCard(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: IdCardDto) {
    return this.gate.setIdCard(user, id, dto);
  }

  @Post('visitors/:id/id-card-scan')
  @HttpCode(200)
  @Roles('SECURITY')
  @UseInterceptors(FileInterceptor('file', idCardCopyOptions))
  scanCard(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @UploadedFile() file: Express.Multer.File) {
    return this.gate.scanCard(user, id, file);
  }

  @Delete('id-card-scans/:copyId')
  @HttpCode(204)
  @Roles('SECURITY')
  discardScan(@CurrentUser() user: AuthUser, @Param('copyId', ParseIntPipe) copyId: number) {
    return this.gate.discardScan(user, copyId);
  }

  @Post('requests/:id/in')
  @HttpCode(200)
  @Roles('SECURITY')
  groupIn(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: GroupActionDto) {
    return this.gate.groupAction(user, id, 'in', dto);
  }

  @Post('requests/:id/out')
  @HttpCode(200)
  @Roles('SECURITY')
  groupOut(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: GroupActionDto) {
    return this.gate.groupAction(user, id, 'out', dto);
  }

  /** รถที่อยู่ในโซนโรงงานตอนนี้ + เวลาที่เหลือจาก 60 นาที */
  @Get('factory-cars')
  @Roles('SECURITY', 'CLERK')
  factoryCars(@CurrentUser() user: AuthUser, @Query() geo: GeoDto, @Query('gate') gate?: string) {
    return this.gate.factoryCars(user, geo, asGate(gate));
  }

  @Put('requests/:id/plate')
  @HttpCode(204)
  @Roles('SECURITY')
  fixPlate(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: PlateFixDto) {
    return this.gate.fixPlate(user, id, dto);
  }

  @Post('visitors/:id/in')
  @HttpCode(204)
  @Roles('SECURITY')
  checkIn(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: GateActionDto) {
    return this.gate.checkIn(user, id, dto);
  }

  @Post('visitors/:id/out')
  @HttpCode(204)
  @Roles('SECURITY')
  checkOut(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: GateActionDto) {
    return this.gate.checkOut(user, id, dto);
  }

  /** ตรวจขาออกไม่ผ่าน: multipart (reason, note?, gate?, photo?) */
  @Post('visitors/:id/issue')
  @HttpCode(200)
  @Roles('SECURITY')
  @UseInterceptors(FileInterceptor('photo', issuePhotoOptions))
  issue(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: IssueDto, @UploadedFile() photo?: Express.Multer.File) {
    return this.gate.reportIssue(user, id, dto, photo);
  }

  @Get('issues')
  @Roles('HR')
  issues(@Query() query: { tab?: string; q?: string; from?: string; to?: string }) {
    return this.gate.listIssues(query);
  }

  @Put('issues/:id/hr')
  @HttpCode(204)
  @Roles('HR')
  issueHr(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: IssueHrDto) {
    return this.gate.setIssueHr(user, id, dto);
  }

  @Get('issues/:id/photo')
  async issuePhoto(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    res.sendFile(await this.gate.issuePhoto(id));
  }
}
