import { networkInterfaces } from 'os';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { diskStorage } from 'multer';
import { Prisma, RequestStatus, TrainingAttempt, TrainingSet, TrainingView } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  Matches,
} from 'class-validator';
import { AuthUser, CurrentUser, hasRole, Public, Roles } from '../common/auth';
import { storedPath, UPLOAD_DIR } from '../common/files';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { clientIp } from '../common/client-ip';
import { cleanKey, nameOnlyKey, newTrainingCode, passKeys, personKey, personKeyOf } from '../common/person-key';
import { PrismaService } from '../common/prisma.service';
import { canTrack } from '../common/tracker';
import { reviewsRequest } from '../common/visibility';

/** A clip / rules reading counts for quizzes taken within this long (one sitting with the visitors). */
const VIEW_VALID_MS = 12 * 60 * 60 * 1000;
/** Guard against someone hammering the quiz for one person. */
const MAX_ATTEMPTS_PER_DAY = 20;
/** Self-service link: wrong ID numbers allowed per link (and per address) before it locks for a while. */
const LINK_MAX_WRONG = 5;
/** The whole link (shared by the party) allows more before it locks, so one person's typos don't lock everyone at once. */
const LINK_MAX_WRONG_PER_LINK = 10;
const LINK_LOCK_MS = 15 * 60 * 1000;
/** The link works only before the request is sent (and again while it is returned for editing). */
/** The self-service link works from the draft until the visit is over (user, 12 ธ.ค. 2569: visitors may train after the request is sent). */
const LINK_OPEN_STATUSES = ['DRAFT', 'RETURNED', 'PENDING_APPROVAL', 'PENDING_HR', 'PENDING_SAFETY', 'APPROVED', 'IN_PROGRESS'];

/**
 * Public address for links and QR codes: PUBLIC_URL (set by IT for the real site), else the temporary Cloudflare tunnel's
 * address written to api/.public-url by web/scripts/public-tunnel.mjs, else null (= the employee's browser address).
 */
export function publicUrl() {
  let url = process.env.PUBLIC_URL?.trim();
  if (!url) {
    try {
      url = readFileSync(path.resolve(process.cwd(), '.public-url'), 'utf8').trim();
    } catch {
      /* no tunnel running */
    }
  }
  // may include a sub-path when the site shares a domain, e.g. https://app.surinsugar.com/enter
  return url && /^https?:\/\/[\w.-]+(:\d+)?(\/[\w.~-]+)*\/?$/.test(url) ? url.replace(/\/+$/, '') : null;
}

/**
 * Training is checked at ป้อม 2 only, so someone who stays in the office zone (บัตรเขียว) does not need it (user, 19 ธ.ค. 2569).
 * A zone not chosen yet counts as needing it. The set stays stored on the visitor, in case the zone changes.
 */
export const officeOnly = (v: { factoryAccess?: boolean | null }, req?: { factoryAccess?: boolean | null }) => (v.factoryAccess ?? req?.factoryAccess) === false;

/**
 * People on a visitor link (/i/<token>) that the employee has not taken yet, shaped like visitor rows so they can train before a request
 * exists (user, 21 ธ.ค. 2569). id = place in the list. The codes are given when the party sends its list and move on to the request.
 */
export function inviteVisitors(i: { data: Prisma.JsonValue; trainingSetId: number | null; factoryAccess: boolean | null }) {
  const people = (i.data as { people?: { fullName: string; birthDate: string | null; code?: string }[] } | null)?.people ?? [];
  return people.map((p, n) => ({ id: n + 1, fullName: p.fullName, birthDate: p.birthDate ? parseDateOnly(p.birthDate) : null, idCardNo: null, trainingCode: p.code ?? null, trainingSetId: i.trainingSetId, factoryAccess: i.factoryAccess }));
}

/** This PC's office-network address (dev / LAN use only): lets a link made on localhost still open on other phones. */
export function lanUrl() {
  if (process.env.NODE_ENV === 'production') return null;
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list ?? []) {
      if (n.family === 'IPv4' && !n.internal && /^(192.168.|10.|172.(1[6-9]|2d|3[01]).)/.test(n.address)) return `http://${n.address}:3000`;
    }
  }
  return null;
}

/** Quiz pictures: stored as <uuid>.<ext> in UPLOAD_DIR; only names of this shape are ever served. */
const IMAGE_NAME = /^[0-9a-f-]{36}.(png|jpe?g|webp|gif)$/;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const imageUpload = {
  storage: diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, randomUUID() + (path.extname(file.originalname).toLowerCase().replace('.jpeg', '.jpg') || '.png')),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req: unknown, file: Express.Multer.File, cb: (e: Error | null, ok: boolean) => void) => {
    if (IMAGE_TYPES.includes(file.mimetype) && /.(png|jpe?g|webp|gif)$/i.test(file.originalname)) cb(null, true);
    else cb(new BadRequestException('รองรับเฉพาะรูป PNG, JPG, WEBP หรือ GIF'), false);
  },
};
const imageName = (v: unknown) => (typeof v === 'string' && IMAGE_NAME.test(v) ? v : null);

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (value === '' ? null : typeof value === 'string' ? value.trim() : value);

class QuestionDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) text: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @IsString({ each: true }) @MinLength(1, { each: true }) @MaxLength(500, { each: true }) choices: string[];
  @IsInt() @Min(0) @Max(5) correctIndex: number;
  @IsOptional() @IsString() @MaxLength(100) image?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({ each: true }) @MaxLength(100, { each: true }) choiceImages?: string[];
}

class QuizDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsInt() @Min(1) passScore: number;
  @IsBoolean() answersConfirmed: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => QuestionDto) questions: QuestionDto[];
}

class SetDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) name: string;
  @Transform(emptyToNull) @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @Transform(emptyToNull) @IsOptional() @IsString() @MaxLength(500) rulesTitle?: string | null;
  @Transform(emptyToNull) @IsOptional() @IsString() @MaxLength(30000) rulesText?: string | null;
  @Transform(emptyToNull) @IsOptional() @IsString() @MaxLength(500) videoUrl?: string | null;
  @IsOptional() @IsInt() quizId?: number | null;
  @IsInt() @Min(1) @Max(3650) validDays: number;
  @IsOptional() @IsBoolean() validUntilVisitEnd?: boolean;
  @IsBoolean() isActive: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
}

class ViewDto {
  @IsInt() setId: number;
  @IsOptional() @IsInt() requestId?: number;
}

class ViewUpdateDto {
  @IsOptional() @IsBoolean() rulesAck?: boolean;
  @IsOptional() @IsBoolean() videoEnded?: boolean;
}

class AttemptDto {
  @IsInt() setId: number;
  @IsInt() viewId: number;
  /** person key: "P:<name>|<birth date>" (web/lib/person-key.ts) or an ID number on older requests */
  @IsString() @MaxLength(200) idCardNo: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @IsArray() @ArrayMaxSize(50) @IsInt({ each: true }) answers: number[];
  @IsOptional() @IsInt() @Min(0) durationSec?: number;
  @IsOptional() @IsInt() requestId?: number;
}

class FindCodeDto {
  /** เลขเข้าอบรม 6 หลัก printed on the pass */
  @IsString() @MaxLength(30) code: string;
  /** เลขตรวจสอบ on the pass ("2569/0091" or "2569/0091-2"), asked only when the code is on more than one open request */
  @IsOptional() @IsString() @MaxLength(30) checkNo?: string;
}

class LinkIdDto {
  /** the visitor's 6-digit training code (field name kept from the ID-number days) */
  @IsString() @MaxLength(30) idCardNo: string;
}

class LinkViewUpdateDto extends LinkIdDto {
  @IsOptional() @IsBoolean() rulesAck?: boolean;
  @IsOptional() @IsBoolean() videoEnded?: boolean;
}

class LinkAttemptDto extends LinkIdDto {
  @IsInt() viewId: number;
  @IsArray() @ArrayMaxSize(50) @IsInt({ each: true }) answers: number[];
  @IsOptional() @IsInt() @Min(0) durationSec?: number;
}

class StatusDto {
  @IsInt() setId: number;
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(200, { each: true }) idCardNos: string[];
}

class ManualDto {
  @IsInt() setId: number;
  /** birth date YYYY-MM-DD (new) — or an ID number for older records */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate?: string;
  @IsOptional() @IsString() @MaxLength(30) idCardNo?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @Transform(trim) @IsString() @MinLength(3, { message: 'กรุณาระบุหมายเหตุ เช่น อบรมหน้างานโดยใคร เมื่อไร' }) @MaxLength(1000) note: string;
}

interface AnswerRecord {
  seq: number;
  text: string;
  choices: string[];
  chosen: number;
  correct: number;
}

const addDays = (day: string, n: number) => new Date(parseDateOnly(day).getTime() + n * 86_400_000);

@Injectable()
export class TrainingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The request's training link and every visitor's 6-digit code, made on first use — for the QR on the ป้อม 2 screen and the
   * QR on the pass (user, 23 ธ.ค. 2569: make it easier to reach the training). An existing link is kept (links already sent go on working).
   */
  async ensureLink(requestId: number) {
    const req = await this.prisma.request.findUniqueOrThrow({ where: { id: requestId }, select: { trainingLinkToken: true, visitors: { select: { id: true, trainingCode: true } } } });
    const taken = new Set(req.visitors.map((v) => v.trainingCode).filter((x): x is string => !!x));
    const codes = new Map<number, string>();
    for (const v of req.visitors) {
      let code = v.trainingCode;
      if (!code) {
        code = newTrainingCode(taken);
        await this.prisma.requestVisitor.update({ where: { id: v.id }, data: { trainingCode: code } });
      }
      codes.set(v.id, code);
    }
    let token = req.trainingLinkToken;
    if (!token) {
      token = randomBytes(18).toString('base64url');
      await this.prisma.request.update({ where: { id: requestId }, data: { trainingLinkToken: token, trainingLinkAt: new Date() } });
    }
    return { token, codes, base: publicUrl() };
  }

  /**
   * Last day a pass counts (user, 14 ธ.ค. 2569): VISITOR-type sets (`validUntilVisitEnd`) until the last day of the visit,
   * others `validDays` from today (contractor 1 year, the other groups 1 month). With no request yet (unsaved form,
   * จป.'s manual pass) a visit-end set falls back to `validDays`; `assertTrained` moves it to the visit end on submit.
   */
  passExpiry(set: Pick<TrainingSet, 'validDays' | 'validUntilVisitEnd'>, visitEnd: Date | null) {
    const today = todayBkk();
    if (set.validUntilVisitEnd && visitEnd) {
      const end = dateOnly(visitEnd);
      return parseDateOnly(end < today ? today : end);
    }
    return addDays(today, set.validDays);
  }

  /**
   * บัตรยื่นเอง (ส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี) = usable for as long as the training (user, 19 ธ.ค. 2569).
   * It starts as a card for the day it was made. Once somebody on it holds a valid pass, its last day moves to the day that pass ends
   * (the latest one in the car; ป้อม 2 still checks each person), at any hour, and never later than `validDays` after the request was made —
   * so จป. looks at each driver again at least once per training period. จป. "ไม่อนุญาต" puts it back to a one-day card.
   * Called after a pass is recorded, after จป.'s result and when the request is made; only open requests are touched.
   */
  async syncSelfCards(where: { requestId: number } | { setId: number }) {
    const today = todayBkk();
    const reqs = await this.prisma.request.findMany({
      where: {
        selfSubmitted: true,
        status: { in: ['APPROVED', 'IN_PROGRESS'] },
        visitDateTo: { gte: parseDateOnly(today) },
        ...('requestId' in where ? { id: where.requestId } : { visitors: { some: { trainingSetId: where.setId } } }),
      },
      include: { visitors: { include: { trainingSet: { select: { validDays: true } } } } },
    });
    for (const r of reqs) {
      const passes = await this.passesFor(r.visitors);
      const from = dateOnly(r.visitDateFrom);
      let end = today > from ? today : from;
      if (r.safetyState !== 'REJECT') {
        for (const v of r.visitors) {
          const pass = passes.get(v.id);
          if (!pass?.expiresAt) continue;
          const cap = dateOnly(addDays(from, v.trainingSet?.validDays ?? 0));
          const until = dateOnly(pass.expiresAt) < cap ? dateOnly(pass.expiresAt) : cap;
          if (until > end) end = until;
        }
      }
      if (end === dateOnly(r.visitDateTo)) continue;
      // Cards made before 21 ธ.ค. 2569 carry a leaving time typed in the form, meant for the first day only.
      await this.prisma.request.update({ where: { id: r.id }, data: { visitDateTo: parseDateOnly(end), ...(end > from && r.safetyState !== 'REJECT' && { timeFrom: '00:00', timeTo: '23:59' }) } });
    }
  }

  /** The pass that still counts today for each ID number (latest first). */
  async validPasses(setId: number, idCardNos: string[]) {
    const ids = [...new Set(idCardNos.filter(Boolean))];
    if (!ids.length) return new Map<string, TrainingAttempt>();
    const rows = await this.prisma.trainingAttempt.findMany({
      where: { setId, idCardNo: { in: ids }, passed: true, expiresAt: { gte: parseDateOnly(todayBkk()) } },
      orderBy: { finishedAt: 'desc' },
    });
    const map = new Map<string, TrainingAttempt>();
    for (const r of rows) if (!map.has(r.idCardNo)) map.set(r.idCardNo, r);
    return map;
  }

  /**
   * The pass that counts today for each visitor row, for that person's own training set (per person since 16 ธ.ค. 2569).
   * Found under any key of theirs — someone who trained with a name only gets an ID number at ป้อม 1 later. Keyed by visitor id.
   */
  async passesFor(visitors: { id: number; fullName: string; birthDate: Date | null; idCardNo: string | null; trainingSetId: number | null }[]) {
    const people = visitors.filter((v) => v.trainingSetId).map((v) => ({ id: v.id, setId: v.trainingSetId!, keys: passKeys(v) }));
    const map = new Map<number, TrainingAttempt>();
    if (!people.length) return map;
    const rows = await this.prisma.trainingAttempt.findMany({
      where: {
        setId: { in: [...new Set(people.map((p) => p.setId))] },
        idCardNo: { in: [...new Set(people.flatMap((p) => p.keys))] },
        passed: true,
        expiresAt: { gte: parseDateOnly(todayBkk()) },
      },
      orderBy: { finishedAt: 'desc' },
    });
    for (const p of people) {
      const hit = rows.find((r) => r.setId === p.setId && p.keys.includes(r.idCardNo));
      if (hit) map.set(p.id, hit);
    }
    return map;
  }

  /** Sets whose people are known by name only: a visitor type without a birth date points to them (user, 16 ธ.ค. 2569). */
  async nameOnlySets(): Promise<Set<number>> {
    const types = await this.prisma.visitorType.findMany({ where: { requiresBirthDate: false, trainingSetId: { not: null } }, select: { trainingSetId: true } });
    return new Set(types.map((t) => t.trainingSetId!));
  }

  /** A name alone may not carry a contractor / delivery pass (those last for months and need the birth date). */
  async assertKeyAllowed(setId: number, key: string) {
    if (key.startsWith('N:') && !(await this.nameOnlySets()).has(setId)) {
      throw new BadRequestException('ชุดอบรมนี้ต้องมีวันเกิดของผู้เข้าพื้นที่ — กรุณากรอกวันเกิดในแบบคำขอก่อนทำแบบทดสอบ');
    }
  }

  /**
   * On submit: attempts made for this request on the employee's device before it was saved are linked to it,
   * so จป. sees them on the assessment page. Training no longer blocks submitting (user, 12 ธ.ค. 2569) —
   * visitors may train until the visit; จป. sees each person's standing before approving.
   */
  async assertTrained(requestId: number, requesterId: number) {
    const req = await this.prisma.request.findUniqueOrThrow({ where: { id: requestId }, include: { visitors: { include: { trainingSet: true } } } });
    // One round per training set used in the party.
    const sets = new Map(req.visitors.flatMap((v) => (v.trainingSet?.isActive ? [[v.trainingSet.id, v.trainingSet] as const] : [])));
    for (const set of sets.values()) await this.linkAttempts(req, set, req.visitors.filter((v) => v.trainingSetId === set.id).flatMap(passKeys), requesterId);
  }

  private async linkAttempts(req: { id: number; visitDateTo: Date }, set: TrainingSet, ids: string[], requesterId: number) {
    const requestId = req.id;
    const passes = await this.validPasses(set.id, ids);
    const since = new Date(Date.now() - 14 * 86_400_000);
    const linked = await this.prisma.trainingAttempt.findMany({
      where: {
        setId: set.id,
        idCardNo: { in: ids.filter(Boolean) },
        requestId: null,
        OR: [{ id: { in: [...passes.values()].map((p) => p.id) } }, { userId: requesterId, finishedAt: { gte: since } }],
      },
      select: { id: true, viewId: true },
    });
    if (linked.length) {
      await this.prisma.$transaction([
        this.prisma.trainingAttempt.updateMany({ where: { id: { in: linked.map((a) => a.id) } }, data: { requestId } }),
        this.prisma.trainingView.updateMany({
          where: { id: { in: linked.map((a) => a.viewId).filter((x): x is number => !!x) }, requestId: null },
          data: { requestId },
        }),
      ]);
    }
    // Visit-end passes follow this request's (possibly edited) last day.
    if (set.validUntilVisitEnd) {
      await this.prisma.trainingAttempt.updateMany({
        where: { requestId, setId: set.id, passed: true, method: 'QUIZ' },
        data: { expiresAt: this.passExpiry(set, req.visitDateTo) },
      });
    }
  }

/**
   * Grades one person's quiz (the answer key never leaves the server) and stores the attempt.
   * Shared by the employee's device (door 1) and the self-service link (door 2).
   */
  async grade(a: {
    set: TrainingSet & { quiz: (Prisma.TrainingQuizGetPayload<{ include: { questions: true } }>) | null };
    view: TrainingView | null;
    idCardNo: string;
    fullName: string;
    answers: number[];
    durationSec?: number;
    requestId: number | null;
    userId: number;
    viaLink?: boolean;
    /** last day of the visit when there is no request yet (visitor link) */
    visitEnd?: Date;
  }) {
    const { set, view, idCardNo } = a;
    const quiz = set.quiz;
    await this.assertKeyAllowed(set.id, idCardNo);
    if (!quiz) throw new NotFoundException('ไม่พบชุดอบรมนี้ หรือยังไม่เปิดใช้');
    if (!view || view.setId !== set.id) throw new BadRequestException('กรุณาเริ่มโหมดอบรมใหม่อีกครั้ง');
    if (Date.now() - view.createdAt.getTime() > VIEW_VALID_MS) throw new BadRequestException('การอบรมรอบนี้นานเกิน 12 ชั่วโมงแล้ว กรุณาเริ่มใหม่ (อ่านกฎและดูคลิปอีกครั้ง)');
    if (set.rulesText && !view.rulesAckAt) throw new BadRequestException('กรุณาอ่านและติ๊กรับทราบกฎระเบียบก่อนทำแบบทดสอบ');
    if (set.videoUrl && !view.videoEndedAt) throw new BadRequestException('กรุณาดูคลิปอบรมให้จบก่อนทำแบบทดสอบ');

    const today = todayBkk();
    const [already, todayCount] = await Promise.all([
      this.validPasses(set.id, [idCardNo]),
      this.prisma.trainingAttempt.count({ where: { setId: set.id, idCardNo, finishedAt: { gte: new Date(`${today}T00:00:00+07:00`) } } }),
    ]);
    if (already.has(idCardNo)) throw new BadRequestException(`${a.fullName} ผ่านการอบรมชุดนี้แล้ว ไม่ต้องสอบซ้ำ`);
    if (todayCount >= MAX_ATTEMPTS_PER_DAY) throw new BadRequestException('ทำแบบทดสอบครบจำนวนครั้งต่อวันแล้ว กรุณาติดต่อ จป.');

    const qs = quiz.questions;
    if (a.answers.length !== qs.length) throw new BadRequestException('กรุณาตอบให้ครบทุกข้อ');
    const answers: AnswerRecord[] = qs.map((q, i) => {
      const chosen = a.answers[i];
      if (!Number.isInteger(chosen) || chosen < 0 || chosen >= q.choices.length) throw new BadRequestException(`กรุณาตอบข้อ ${i + 1}`);
      return { seq: q.seq, text: q.text, choices: q.choices, chosen, correct: q.correctIndex };
    });
    const score = answers.filter((x) => x.chosen === x.correct).length;
    const passed = score >= quiz.passScore;
    const visitEnd = a.requestId ? (await this.prisma.request.findUnique({ where: { id: a.requestId }, select: { visitDateTo: true } }))?.visitDateTo ?? null : (a.visitEnd ?? null);
    const expiresAt = passed ? this.passExpiry(set, visitEnd) : null;
    const durationSec = Math.min(a.durationSec ?? 0, 6 * 3600);

    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.trainingAttempt.create({
        data: {
          setId: set.id,
          idCardNo,
          fullName: a.fullName,
          method: 'QUIZ',
          viaLink: !!a.viaLink,
          requestId: a.requestId,
          viewId: view.id,
          userId: a.userId,
          score,
          total: qs.length,
          passed,
          answers: answers as unknown as Prisma.InputJsonValue,
          startedAt: new Date(Date.now() - durationSec * 1000),
          expiresAt,
        },
      });
      if (passed && expiresAt) {
        await this.personRecord(tx, { idCardNo, setName: set.name, expiresAt, userId: a.userId, note: `สอบผ่าน ${score}/${qs.length} ในระบบ` });
      }
      return r;
    });
    if (passed) await this.syncSelfCards({ setId: set.id });
    return {
      id: row.id,
      score,
      total: qs.length,
      passScore: quiz.passScore,
      passed,
      expiresAt,
      wrong: answers.filter((x) => x.chosen !== x.correct).map((x) => x.seq),
    };
  }

  /** Why a self-service link no longer works (null = it works). */
  linkClosedReason(req: { status: string; visitDateTo: Date; factoryAccess: boolean | null; visitors: { factoryAccess: boolean | null; trainingSet: { isActive: boolean } | null }[] }) {
    if (!LINK_OPEN_STATUSES.includes(req.status)) return 'คำขอนี้ปิดแล้ว (ไม่อนุมัติ / ยกเลิก / เสร็จสิ้น) ลิงก์อบรมจึงใช้ไม่ได้';
    if (!req.visitors.some((v) => v.trainingSet?.isActive && !officeOnly(v, req))) return 'คำขอนี้ไม่มีผู้เข้าพื้นที่ที่ต้องอบรม (เข้าเฉพาะโซนออฟฟิศ ชุดอบรมปิดอยู่ หรือไม่มีชุดอบรมสำหรับงานนี้)';
    if (dateOnly(req.visitDateTo) < todayBkk()) return 'เลยวันเข้าพื้นที่ของคำขอนี้แล้ว ลิงก์อบรมจึงหมดอายุ';
    return null;
  }

  linkInfo(req: { status: string; visitDateTo: Date; trainingLinkToken: string | null; trainingLinkAt: Date | null; factoryAccess: boolean | null; visitors: { factoryAccess: boolean | null; fullName: string; trainingCode: string | null; trainingSet: { name: string; isActive: boolean } | null }[] }) {
    const closed = this.linkClosedReason(req);
    return {
      /** each visitor's own code: the host sends it with the link, one person at a time */
      people: req.visitors.filter((v) => v.trainingSet?.isActive && !officeOnly(v, req)).map((v) => ({ fullName: v.fullName, code: v.trainingCode, setName: v.trainingSet!.name })),
      token: req.trainingLinkToken,
      createdAt: req.trainingLinkAt,
      expiresOn: dateOnly(req.visitDateTo),
      open: !closed,
      closedReason: closed,
      /** Address the visitors use (set PUBLIC_URL in api/.env when IT puts the site online); null = the browser's own address. */
      baseUrl: publicUrl(),
      /** Fallback when the host opened the form on localhost (nobody else can open that). */
      lanUrl: lanUrl(),
    };
  }

  /** Passing (quiz or recorded by จป.) also goes into the person's training records in "ค้นหาบุคคล". */
  personRecord(tx: Prisma.TransactionClient, a: { idCardNo: string; setName: string; expiresAt: Date; userId: number; note: string }) {
    return tx.personRecord.create({
      data: {
        idCardNo: a.idCardNo,
        kind: 'TRAINING',
        title: `อบรมความปลอดภัย: ${a.setName}`,
        issuedAt: parseDateOnly(todayBkk()),
        expiresAt: a.expiresAt,
        note: a.note,
        createdBy: a.userId,
      },
    });
  }
}

@Controller('training')
export class TrainingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly training: TrainingService,
  ) {}

  private audit(user: AuthUser, entityId: string, action: string, data?: Prisma.InputJsonValue) {
    return this.prisma.auditLog.create({ data: { userId: user.id, entity: 'training', entityId, action, newData: data } }).catch(() => undefined);
  }

  /** Address for QR codes printed on passes (PUBLIC_URL / tunnel; null = the page's own address). No login: the visitor's pages need it. */
  @Public()
  @Get('base')
  base() {
    return { baseUrl: publicUrl() };
  }

  /**
   * The QR on a pass, opened with a phone's own camera (user, 23 ธ.ค. 2569): who this pass is for and, for anyone still
   * untrained, their code so the page can open the training straight away. The guards' scanner reads the same QR as before.
   * Shows only what the pass itself shows (names) — no birth dates, no ID numbers.
   */
  @Public()
  @Get('pass/:token')
  async pass(@Param('token') raw: string) {
    const token = String(raw ?? '').trim();
    const notFound = new NotFoundException('ไม่พบบัตรนี้ในระบบ หรือบัตรถูกยกเลิกแล้ว');
    if (!token || token.length > 64) throw notFound;
    let requestId: number | null = null;
    let only: number[] | null = null;
    const person = await this.prisma.requestVisitor.findUnique({ where: { qrToken: token }, select: { id: true, requestId: true } });
    if (person) [requestId, only] = [person.requestId, [person.id]];
    else {
      const car = await this.prisma.requestVehicle.findUnique({ where: { passToken: token }, select: { id: true, requestId: true, visitors: { select: { id: true } } } });
      if (car) [requestId, only] = [car.requestId, car.visitors.map((v) => v.id)];
      else requestId = (await this.prisma.request.findUnique({ where: { groupToken: token }, select: { id: true } }))?.id ?? null;
    }
    if (!requestId) throw notFound;
    const req = await this.prisma.request.findUniqueOrThrow({ where: { id: requestId }, include: { visitors: { orderBy: { seq: 'asc' }, include: { trainingSet: true } } } });
    if (!req.approvedAt || ['CANCELLED', 'REJECTED'].includes(req.status)) throw notFound;
    const people = req.visitors.filter((v) => !only || only.includes(v.id));
    const need = people.filter((v) => v.trainingSet?.isActive && !officeOnly(v, req) && !v.priorVisitChecked);
    const passes = need.length ? await this.training.passesFor(need) : new Map<number, unknown>();
    const closed = this.training.linkClosedReason(req);
    const link = !closed && need.some((v) => !passes.has(v.id)) ? await this.training.ensureLink(req.id) : null;
    return {
      requestNo: req.requestNo,
      org: req.applicantOrg,
      closed: need.some((v) => !passes.has(v.id)) ? closed : null,
      link: link?.token ?? null,
      people: people.map((v) => {
        const needs = need.includes(v);
        const passed = passes.has(v.id);
        return { fullName: v.fullName, setName: needs ? v.trainingSet!.name : null, needs, passed, code: needs && !passed && link ? link.codes.get(v.id) ?? null : null };
      }),
    };
  }

  // ---------- for the request form ----------

  /** Training sets the requester can pick (switched on and with a quiz). */
  @Get('sets')
  async sets() {
    const rows = await this.prisma.trainingSet.findMany({
      where: { isActive: true, quizId: { not: null } },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      include: { quiz: { select: { passScore: true, _count: { select: { questions: true } } } } },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      hasRules: !!s.rulesText,
      hasVideo: !!s.videoUrl,
      questionCount: s.quiz?._count.questions ?? 0,
      passScore: s.quiz?.passScore ?? 0,
      validDays: s.validDays,
      validUntilVisitEnd: s.validUntilVisitEnd,
    }));
  }

  /** Everything needed to run the training — without the answer key. */
  @Get('sets/:id/take')
  async take(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const s = await this.prisma.trainingSet.findUnique({ where: { id }, include: { quiz: { include: { questions: { orderBy: { seq: 'asc' } } } } } });
    if (!s || (!s.isActive && !hasRole(user, 'SAFETY'))) throw new NotFoundException('ไม่พบชุดอบรมนี้ หรือยังไม่เปิดใช้');
    return {
      id: s.id,
      name: s.name,
      rulesTitle: s.rulesTitle,
      rules: s.rulesText ? s.rulesText.split('\n').map((x) => x.trim()).filter(Boolean) : [],
      videoUrl: s.videoUrl,
      validDays: s.validDays,
      validUntilVisitEnd: s.validUntilVisitEnd,
      passScore: s.quiz?.passScore ?? 0,
      questions: (s.quiz?.questions ?? []).map((q) => ({ id: q.id, seq: q.seq, text: q.text, choices: q.choices, image: q.image, choiceImages: q.choiceImages })),
    };
  }

  /** Training standing of each person (by ID number) for one set. */
  @Post('status')
  @HttpCode(200)
  async status(@Body() dto: StatusDto) {
    const ids = dto.idCardNos.map(cleanKey).filter(Boolean);
    const passes = await this.training.validPasses(dto.setId, ids);
    const recent = ids.length
      ? await this.prisma.trainingAttempt.findMany({
          where: { setId: dto.setId, idCardNo: { in: ids }, finishedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
          orderBy: { finishedAt: 'desc' },
          select: { idCardNo: true, score: true, total: true, passed: true, finishedAt: true },
        })
      : [];
    return ids.map((idCardNo) => {
      const p = passes.get(idCardNo);
      const mine = recent.filter((r) => r.idCardNo === idCardNo);
      return {
        idCardNo,
        pass: p ? { method: p.method, score: p.score, total: p.total, finishedAt: p.finishedAt, expiresAt: p.expiresAt } : null,
        last: mine[0] ?? null,
        attempts: mine.length,
      };
    });
  }

  /** Start one sitting (rules + clip) on the employee's device. */
  @Post('views')
  async startView(@CurrentUser() user: AuthUser, @Body() dto: ViewDto) {
    const s = await this.prisma.trainingSet.findUnique({ where: { id: dto.setId } });
    if (!s || (!s.isActive && !hasRole(user, 'SAFETY'))) throw new NotFoundException('ไม่พบชุดอบรมนี้ หรือยังไม่เปิดใช้');
    const requestId = dto.requestId ? (await this.prisma.request.findFirst({ where: { id: dto.requestId, requesterId: user.id }, select: { id: true } }))?.id : undefined;
    const v = await this.prisma.trainingView.create({ data: { setId: s.id, userId: user.id, requestId: requestId ?? null } });
    return { id: v.id, rulesAckAt: null, videoEndedAt: null };
  }

  @Put('views/:id')
  async updateView(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ViewUpdateDto) {
    const v = await this.prisma.trainingView.findUnique({ where: { id } });
    if (!v || v.userId !== user.id) throw new NotFoundException('ไม่พบการอบรมนี้');
    const now = new Date();
    const row = await this.prisma.trainingView.update({
      where: { id },
      data: {
        ...(dto.rulesAck && !v.rulesAckAt && { rulesAckAt: now }),
        ...(dto.videoEnded && !v.videoEndedAt && { videoEndedAt: now }),
      },
    });
    return { id: row.id, rulesAckAt: row.rulesAckAt, videoEndedAt: row.videoEndedAt };
  }

  /** One person's quiz: graded here, the answer key never leaves the server. */
  @Post('attempts')
  async attempt(@CurrentUser() user: AuthUser, @Body() dto: AttemptDto) {
    const idCardNo = cleanKey(dto.idCardNo);
    if (!idCardNo) throw new BadRequestException('กรุณากรอกชื่อและวันเกิดของผู้เข้าพื้นที่ให้ครบก่อนทำแบบทดสอบ');
    const set = await this.prisma.trainingSet.findUnique({ where: { id: dto.setId }, include: { quiz: { include: { questions: { orderBy: { seq: 'asc' } } } } } });
    if (!set || !set.quiz || (!set.isActive && !hasRole(user, 'SAFETY'))) throw new NotFoundException('ไม่พบชุดอบรมนี้ หรือยังไม่เปิดใช้');

    const view = await this.prisma.trainingView.findUnique({ where: { id: dto.viewId } });
    if (!view || view.userId !== user.id || view.viaLink) throw new BadRequestException('กรุณาเริ่มโหมดอบรมใหม่อีกครั้ง');
    const requestId = dto.requestId ? (await this.prisma.request.findFirst({ where: { id: dto.requestId, requesterId: user.id }, select: { id: true } }))?.id : undefined;
    return this.training.grade({ set, view, idCardNo, fullName: dto.fullName, answers: dto.answers, durationSec: dto.durationSec, requestId: requestId ?? null, userId: user.id });
  }

  /** Training of one request for the request page, the risk assessment and the gate. */
  @Get('request/:id')
  async forRequest(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const req = await this.prisma.request.findUnique({
      where: { id },
      include: { visitors: { orderBy: { seq: 'asc' }, include: { trainingSet: true } }, trainingViews: { include: { user: { select: { fullName: true } } }, orderBy: { createdAt: 'asc' } } },
    });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.requesterId !== user.id && !hasRole(user, 'SECURITY') && !(await reviewsRequest(this.prisma, user, id)) && !(await canTrack(this.prisma, user, req))) throw new ForbiddenException('คุณไม่มีสิทธิ์ดูคำขอนี้');
    // Each person has the set of their own visitor type (user, 16 ธ.ค. 2569); [] = nobody on this request has one.
    const sets = [...new Map(req.visitors.flatMap((v) => (v.trainingSet && !officeOnly(v, req) ? [[v.trainingSet.id, v.trainingSet] as const] : []))).values()];
    if (!sets.length) return { sets: [], views: [], visitors: [], canSeeAnswers: false, link: null };

    const canSeeAnswers = hasRole(user, 'SAFETY');
    const [passes, attempts] = await Promise.all([
      this.training.passesFor(req.visitors),
      this.prisma.trainingAttempt.findMany({
        where: { setId: { in: sets.map((s) => s.id) }, requestId: id },
        orderBy: { finishedAt: 'asc' },
        include: { user: { select: { fullName: true } } },
      }),
    ]);
    const present = (a: TrainingAttempt & { user: { fullName: string } }) => ({
      id: a.id,
      method: a.method,
      score: a.score,
      total: a.total,
      passed: a.passed,
      finishedAt: a.finishedAt,
      durationSec: a.startedAt ? Math.round((a.finishedAt.getTime() - a.startedAt.getTime()) / 1000) : null,
      note: a.note,
      by: a.user.fullName,
      wrong: canSeeAnswers ? ((a.answers as unknown as AnswerRecord[] | null) ?? []).filter((x) => x.chosen !== x.correct) : undefined,
      /** จป. only: every question with the answer chosen and the right one. */
      answers: canSeeAnswers ? ((a.answers as unknown as AnswerRecord[] | null) ?? []) : undefined,
    });
    const passRows = await this.prisma.trainingAttempt.findMany({
      where: { id: { in: [...passes.values()].map((p) => p.id) } },
      include: { user: { select: { fullName: true } }, request: { select: { requestNo: true } } },
    });
    return {
      sets: sets.map((s) => ({ id: s.id, name: s.name, isActive: s.isActive })),
      views: req.trainingViews.map((v) => ({ id: v.id, setId: v.setId, by: v.user.fullName, viaLink: v.viaLink, createdAt: v.createdAt, rulesAckAt: v.rulesAckAt, videoEndedAt: v.videoEndedAt })),
      canSeeAnswers,
      /** The host (or admin) can send / resend the self-service link while it is open. */
      // ยื่นเองที่ป้อม: no host — จป. runs the training on site with this link (user, 18 ธ.ค. 2569)
      link: req.requesterId === user.id || hasRole(user, 'HR') || (req.selfSubmitted && hasRole(user, 'SAFETY')) ? { open: !this.training.linkClosedReason(req) } : null,
      visitors: req.visitors.map((v) => {
        const keys = passKeys(v);
        const p = passes.get(v.id);
        const pr = p && passRows.find((x) => x.id === p.id);
        return {
          visitorId: v.id,
          fullName: v.fullName,
          officeOnly: officeOnly(v, req),
          set: v.trainingSet && !officeOnly(v, req) ? { id: v.trainingSet.id, name: v.trainingSet.name, isActive: v.trainingSet.isActive } : null,
          pass: pr
            ? {
                method: pr.method,
                score: pr.score,
                total: pr.total,
                finishedAt: pr.finishedAt,
                expiresAt: pr.expiresAt,
                note: pr.note,
                by: pr.user.fullName,
                thisRequest: pr.requestId === id,
                requestNo: pr.request?.requestNo ?? null,
              }
            : null,
          attempts: attempts.filter((a) => a.setId === v.trainingSetId && keys.includes(a.idCardNo)).map(present),
        };
      }),
    };
  }

  // ---------- self-service link (door 2): the employee shares it, visitors train on their own phones ----------

  private async ownRequestForLink(user: AuthUser, id: number) {
    const req = await this.prisma.request.findUnique({ where: { id }, include: { visitors: { orderBy: { seq: 'asc' }, include: { trainingSet: true } } } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.requesterId !== user.id && !hasRole(user, 'HR') && !(req.selfSubmitted && hasRole(user, 'SAFETY'))) throw new ForbiddenException('ส่งลิงก์อบรมได้เฉพาะพนักงานเจ้าของคำขอ หรือ HR');
    // Requests saved before codes existed get them now.
    const missing = req.visitors.filter((v) => !v.trainingCode);
    if (missing.length) {
      const taken = new Set(req.visitors.map((v) => v.trainingCode).filter((x): x is string => !!x));
      for (const v of missing) {
        v.trainingCode = newTrainingCode(taken);
        await this.prisma.requestVisitor.update({ where: { id: v.id }, data: { trainingCode: v.trainingCode } });
      }
    }
    return req;
  }

  /** The current link of a request (null when none was made yet), with whether it still works. */
  @Get('request/:id/link')
  async link(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const req = await this.ownRequestForLink(user, id);
    return this.training.linkInfo(req);
  }

  /** Make the link (or, with renew, replace it so the old one stops working). */
  @Post('request/:id/link')
  @HttpCode(200)
  async makeLink(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() body: { renew?: boolean }) {
    const req = await this.ownRequestForLink(user, id);
    const closed = this.training.linkClosedReason(req);
    if (closed) throw new BadRequestException(closed);
    if (req.trainingLinkToken && !body?.renew) return this.training.linkInfo(req);
    const row = await this.prisma.request.update({
      where: { id },
      data: { trainingLinkToken: randomBytes(18).toString('base64url'), trainingLinkAt: new Date() },
    });
    await this.audit(user, String(id), body?.renew ? 'RENEW_LINK' : 'CREATE_LINK');
    return this.training.linkInfo({ ...row, visitors: req.visitors });
  }

  // ---------- จป. (SAFETY) ----------

  @Get('admin')
  @Roles('SAFETY')
  async admin() {
    const nameOnly = await this.training.nameOnlySets();
    const [sets, quizzes, manual] = await Promise.all([
      this.prisma.trainingSet.findMany({
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        include: { _count: { select: { attempts: { where: { passed: true } } } } },
      }),
      this.prisma.trainingQuiz.findMany({ orderBy: { id: 'asc' }, include: { questions: { orderBy: { seq: 'asc' } }, sets: { select: { id: true, name: true } } } }),
      this.prisma.trainingAttempt.findMany({
        where: { method: 'MANUAL' },
        orderBy: { finishedAt: 'desc' },
        take: 20,
        include: { set: { select: { name: true } }, user: { select: { fullName: true } } },
      }),
    ]);
    return {
      sets: sets.map(({ _count, ...s }) => ({ ...s, passedCount: _count.attempts, nameOnly: nameOnly.has(s.id) })),
      quizzes: quizzes.map((q) => ({ ...q, questions: q.questions.map(({ id, seq, text, choices, correctIndex, image, choiceImages }) => ({ id, seq, text, choices, correctIndex, image, choiceImages })) })),
      manual: manual.map((m) => ({ id: m.id, setName: m.set.name, fullName: m.fullName, idCardNo: m.idCardNo, note: m.note, by: m.user.fullName, finishedAt: m.finishedAt, expiresAt: m.expiresAt })),
    };
  }

  @Post('admin/sets')
  @Roles('SAFETY')
  async createSet(@CurrentUser() user: AuthUser, @Body() dto: SetDto) {
    await this.checkSet(dto);
    const max = await this.prisma.trainingSet.aggregate({ _max: { sortOrder: true } });
    const row = await this.prisma.trainingSet.create({ data: { ...this.setFields(dto), sortOrder: dto.sortOrder ?? (max._max.sortOrder ?? 0) + 1 } });
    await this.audit(user, String(row.id), 'CREATE_SET', { name: row.name });
    return row;
  }

  @Put('admin/sets/:id')
  @Roles('SAFETY')
  async updateSet(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: SetDto) {
    const before = await this.prisma.trainingSet.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบชุดอบรมนี้');
    await this.checkSet(dto);
    const row = await this.prisma.trainingSet.update({ where: { id }, data: { ...this.setFields(dto), ...(dto.sortOrder !== undefined && { sortOrder: dto.sortOrder }) } });
    await this.audit(user, String(id), 'UPDATE_SET', { name: row.name, isActive: row.isActive, videoUrl: row.videoUrl, quizId: row.quizId, validDays: row.validDays, validUntilVisitEnd: row.validUntilVisitEnd });
    return row;
  }

  @Post('admin/quizzes')
  @Roles('SAFETY')
  async createQuiz(@CurrentUser() user: AuthUser, @Body() dto: QuizDto) {
    this.checkQuiz(dto);
    const row = await this.prisma.trainingQuiz.create({
      data: { name: dto.name, passScore: dto.passScore, answersConfirmed: dto.answersConfirmed, questions: { create: this.questions(dto) } },
    });
    await this.audit(user, String(row.id), 'CREATE_QUIZ', { name: row.name });
    return row;
  }

  /** Replaces the questions; earlier attempts keep their own copy of the questions and answers. */
  @Put('admin/quizzes/:id')
  @Roles('SAFETY')
  async updateQuiz(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: QuizDto) {
    if (!(await this.prisma.trainingQuiz.findUnique({ where: { id } }))) throw new NotFoundException('ไม่พบชุดข้อสอบนี้');
    this.checkQuiz(dto);
    await this.prisma.$transaction([
      this.prisma.trainingQuestion.deleteMany({ where: { quizId: id } }),
      this.prisma.trainingQuiz.update({
        where: { id },
        data: { name: dto.name, passScore: dto.passScore, answersConfirmed: dto.answersConfirmed, questions: { create: this.questions(dto) } },
      }),
    ]);
    await this.audit(user, String(id), 'UPDATE_QUIZ', { name: dto.name, passScore: dto.passScore, questions: dto.questions.length, answersConfirmed: dto.answersConfirmed });
    return { id };
  }

  /** A picture for a question or a choice (sign, symbol…). Returns the stored name to put in the quiz. */
  @Post('admin/images')
  @Roles('SAFETY')
  @UseInterceptors(FileInterceptor('file', imageUpload))
  uploadImage(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('กรุณาเลือกรูป');
    return { file: file.filename };
  }

  /** Quiz pictures are not personal data; public so the self-service page (no login) can show them later. */
  @Get('images/:file')
  @Public()
  image(@Param('file') file: string, @Res() res: Response) {
    if (!IMAGE_NAME.test(file)) throw new NotFoundException();
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(storedPath(file), (err) => err && !res.headersSent && res.status(404).end());
  }

  /** จป. trained someone on site (no phone, no internet…) and records the pass by hand. */
  @Post('manual')
  @Roles('SAFETY')
  async manual(@CurrentUser() user: AuthUser, @Body() dto: ManualDto) {
    // Sets of the visitor groups without a birth date (VISITOR) are always recorded by name — that key is found for everyone on such a set.
    const byName = (await this.training.nameOnlySets()).has(dto.setId);
    const idCardNo = byName ? nameOnlyKey(dto.fullName) : dto.birthDate ? personKeyOf(dto.fullName, dto.birthDate) : cleanKey(dto.idCardNo ?? '');
    if (!byName && idCardNo.startsWith('N:')) throw new BadRequestException('กรุณาระบุวันเกิด');
    if (!idCardNo) throw new BadRequestException('กรุณาระบุวันเกิด (หรือเลขบัตรประชาชน)');
    const set = await this.prisma.trainingSet.findUnique({ where: { id: dto.setId } });
    if (!set) throw new NotFoundException('ไม่พบชุดอบรมนี้');
    const expiresAt = this.training.passExpiry(set, null);
    const row = await this.prisma.$transaction(async (tx) => {
      const a = await tx.trainingAttempt.create({
        data: { setId: set.id, idCardNo, fullName: dto.fullName, method: 'MANUAL', userId: user.id, passed: true, note: dto.note, expiresAt },
      });
      await this.training.personRecord(tx, { idCardNo, setName: set.name, expiresAt, userId: user.id, note: `จป. บันทึกผลอบรมหน้างาน: ${dto.note}` });
      return a;
    });
    await this.training.syncSelfCards({ setId: set.id });
    await this.audit(user, String(row.id), 'MANUAL_PASS', { setId: set.id, fullName: dto.fullName });
    return { id: row.id, expiresAt: dateOnly(expiresAt) };
  }

  private setFields(dto: SetDto) {
    return {
      name: dto.name,
      description: dto.description ?? null,
      rulesTitle: dto.rulesTitle ?? null,
      rulesText: dto.rulesText ?? null,
      videoUrl: dto.videoUrl ?? null,
      quizId: dto.quizId ?? null,
      validDays: dto.validDays,
      ...(dto.validUntilVisitEnd !== undefined && { validUntilVisitEnd: dto.validUntilVisitEnd }),
      isActive: dto.isActive,
    };
  }

  private async checkSet(dto: SetDto) {
    if (dto.videoUrl && !/^https?:\/\//i.test(dto.videoUrl)) throw new BadRequestException('ลิงก์คลิปต้องขึ้นต้นด้วย http:// หรือ https://');
    if (dto.quizId) {
      const quiz = await this.prisma.trainingQuiz.findUnique({ where: { id: dto.quizId }, include: { _count: { select: { questions: true } } } });
      if (!quiz) throw new BadRequestException('ไม่พบชุดข้อสอบที่เลือก');
    }
    if (dto.isActive && !dto.quizId) throw new BadRequestException('เปิดใช้ชุดอบรมได้เมื่อเลือกชุดข้อสอบแล้ว');
  }

  private checkQuiz(dto: QuizDto) {
    if (dto.passScore > dto.questions.length) throw new BadRequestException(`เกณฑ์ผ่าน (${dto.passScore}) มากกว่าจำนวนข้อ (${dto.questions.length})`);
    dto.questions.forEach((q, i) => {
      if (q.correctIndex >= q.choices.length) throw new BadRequestException(`ข้อ ${i + 1}: กรุณาเลือกข้อที่ถูก`);
      if (q.choices.some((c) => !c.trim())) throw new BadRequestException(`ข้อ ${i + 1}: ตัวเลือกต้องไม่ว่าง`);
    });
  }

  private questions(dto: QuizDto) {
    return dto.questions.map((q, i) => {
      const pics = q.choices.map((_, k) => imageName(q.choiceImages?.[k]) ?? '');
      return {
        seq: i + 1,
        text: q.text,
        choices: q.choices.map((c) => c.trim()),
        correctIndex: q.correctIndex,
        image: imageName(q.image),
        choiceImages: pics.some(Boolean) ? pics : [],
      };
    });
  }
}

/** Wrong ID numbers on a link, per link and per address, kept in memory (a restart clears them). */
const wrongTries = new Map<string, number[]>();
function limitOf(key: string) {
  return key.startsWith('t:') ? LINK_MAX_WRONG_PER_LINK : LINK_MAX_WRONG;
}
function lockedFor(key: string) {
  const now = Date.now();
  const tries = (wrongTries.get(key) ?? []).filter((t) => now - t < LINK_LOCK_MS);
  wrongTries.set(key, tries);
  return tries.length >= limitOf(key) ? Math.ceil((tries[0] + LINK_LOCK_MS - now) / 60000) : 0;
}

/**
 * Door 2 — the page a visitor opens from the link the employee sent (no login).
 * It shows no names of anyone: the visitor types their own 6-digit code and gets the training set of their own visitor type.
 */
@Controller('training/link')
export class TrainingLinkController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly training: TrainingService,
  ) {}

  /** The request behind a training link, or the visitor link (/i/<token>) whose list was sent but not taken yet: same token before and after. */
  private async open(token: string) {
    const include = { quiz: { include: { questions: { orderBy: { seq: 'asc' as const } } } } };
    const req = token && token.length <= 64
      ? await this.prisma.request.findUnique({
          where: { trainingLinkToken: token },
          include: { visitors: { orderBy: { seq: 'asc' }, include: { trainingSet: { include } } } },
        })
      : null;
    if (req) {
      return {
        key: String(req.id), requestId: req.id as number | null, requesterId: req.requesterId, org: req.applicantOrg,
        from: dateOnly(req.visitDateFrom) as string | null, to: dateOnly(req.visitDateTo) as string | null, visitEnd: req.visitDateTo,
        closed: this.training.linkClosedReason(req), visitors: req.visitors, self: req.selfSubmitted,
      };
    }
    const i = token && token.length <= 64 ? await this.prisma.visitorInvite.findUnique({ where: { token } }) : null;
    if (!i || !['SUBMITTED', 'RETURNED'].includes(i.status)) throw new NotFoundException('ลิงก์นี้ใช้ไม่ได้ หรือถูกยกเลิกแล้ว — ขอลิงก์ใหม่จากพนักงานผู้พาเข้า');
    const trainingSet = i.trainingSetId ? await this.prisma.trainingSet.findUnique({ where: { id: i.trainingSetId }, include }) : null;
    return {
      key: `invite:${i.id}`, requestId: null, requesterId: i.hostId, org: (i.data as { org?: string } | null)?.org ?? '', from: null, to: null, visitEnd: i.expiresOn,
      closed: i.status === 'RETURNED' ? 'พนักงานส่งรายชื่อกลับมาให้แก้ไข กรุณาแก้ไขและส่งรายชื่อก่อน แล้วจึงอบรม' : dateOnly(i.expiresOn) < todayBkk() ? 'ลิงก์หมดอายุแล้ว' : null,
      visitors: inviteVisitors(i).map((v) => ({ ...v, trainingSet })), self: false,
    };
  }

  private assertOpen(req: Awaited<ReturnType<TrainingLinkController['open']>>) {
    if (req.closed) throw new BadRequestException(req.closed);
  }

  /** A sitting started on the visitor link goes on after the employee turned it into a request. */
  private sameParty(req: Awaited<ReturnType<TrainingLinkController['open']>>, view: TrainingView) {
    return view.requestId === req.requestId || (view.requestId === null && view.userId === req.requesterId);
  }

  /** The visitor row with this training code; wrong codes count towards the lock. Returns their training set and the key passes are stored under. */
  private person(req: Awaited<ReturnType<TrainingLinkController['open']>>, raw: string, ip: string) {
    const keys = [`t:${req.key}`, `ip:${ip}`];
    const wait = Math.max(...keys.map(lockedFor));
    if (wait) throw new BadRequestException(`ใส่รหัสไม่ตรงหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${wait} นาที`);
    const code = String(raw ?? '').replace(/\D/g, '');
    const v = /^\d{6}$/.test(code) ? req.visitors.find((x) => x.trainingCode === code) : undefined;
    if (!v) {
      for (const k of keys) wrongTries.set(k, [...(wrongTries.get(k) ?? []), Date.now()]);
      const left = Math.min(...keys.map((k) => limitOf(k) - wrongTries.get(k)!.length));
      throw new BadRequestException(`รหัสไม่ถูกต้อง — ตรวจรหัส 6 หลัก${req.self ? 'ในหน้าบัตรของคุณ' : 'ที่ได้รับจากพนักงานผู้พาเข้า'}อีกครั้ง${left > 0 ? ` (เหลือ ${left} ครั้ง)` : ''}`);
    }
    const set = v.trainingSet;
    if (!set?.isActive) throw new BadRequestException(`${v.fullName} ไม่ต้องอบรมผ่านลิงก์นี้ (งานประเภทนี้ไม่มีชุดอบรมที่เปิดใช้)`);
    if (!set.quiz) throw new BadRequestException('ชุดอบรมของคุณยังไม่มีแบบทดสอบ กรุณาติดต่อ จป.');
    return { visitor: v, set: set as typeof set & { quiz: NonNullable<typeof set.quiz> }, idCardNo: personKey(v), keys: passKeys(v) };
  }

  private log(key: string, action: string, data: Prisma.InputJsonValue, ip: string) {
    return this.prisma.auditLog.create({ data: { entity: 'training', entityId: key, action, newData: data, ipAddress: ip } }).catch(() => undefined);
  }

  /** What the page shows before the code: company, dates — no names. The training set comes with identify (it depends on the person). */
  @Get(':token')
  @Public()
  async info(@Param('token') token: string) {
    const req = await this.open(token);
    return { org: req.org, visitDateFrom: req.from, visitDateTo: req.to, open: !req.closed, closedReason: req.closed, self: req.self };
  }

  /**
   * "เข้าอบรมและสอบ" on the login page (user, 23 ธ.ค. 2569): the visitor types the เลขเข้าอบรม printed on their pass and goes to
   * their training. Codes are unique per request only, so when one is on two open requests the เลขตรวจสอบ on the pass is asked too.
   * Wrong codes count towards the same per-address lock as the link page. Returns only the link and the code — no name.
   */
  @Post('find')
  @Public()
  @HttpCode(200)
  async find(@Body() dto: FindCodeDto, @Req() r: ExpressRequest) {
    const key = `ip:${clientIp(r)}`;
    const wait = lockedFor(key);
    if (wait) throw new BadRequestException(`ใส่เลขไม่ตรงหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${wait} นาที`);
    const code = String(dto.code ?? '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(code)) throw new BadRequestException('กรอกเลขเข้าอบรม 6 หลักที่อยู่บนบัตร');
    let rows = await this.prisma.requestVisitor.findMany({
      where: { trainingCode: code, request: { status: { in: LINK_OPEN_STATUSES as RequestStatus[] }, visitDateTo: { gte: parseDateOnly(todayBkk()) } } },
      select: { requestId: true, request: { select: { requestNo: true } } },
    });
    const m = dto.checkNo?.match(/(\d{4})\D*(\d{1,4})/);
    if (m) rows = rows.filter((x) => x.request.requestNo === `${m[1]}/${m[2].padStart(4, '0')}`);
    if (!rows.length) {
      wrongTries.set(key, [...(wrongTries.get(key) ?? []), Date.now()]);
      const left = limitOf(key) - wrongTries.get(key)!.length;
      throw new BadRequestException(`ไม่พบเลขนี้ — ตรวจ${m ? 'เลขเข้าอบรมและเลขตรวจสอบ' : 'เลขเข้าอบรม 6 หลัก'}บนบัตรอีกครั้ง${left > 0 ? ` (เหลือ ${left} ครั้ง)` : ''}`);
    }
    if (new Set(rows.map((x) => x.requestId)).size > 1) return { needCheckNo: true as const };
    const link = await this.training.ensureLink(rows[0].requestId);
    return { token: link.token, code };
  }

  /** "Who are you?" — the code must be on this request; returns only that person's name, training set (no answer key) and standing. */
  @Post(':token/identify')
  @Public()
  @HttpCode(200)
  async identify(@Param('token') token: string, @Body() dto: LinkIdDto, @Req() r: ExpressRequest) {
    const req = await this.open(token);
    this.assertOpen(req);
    const { visitor, set: s } = this.person(req, dto.idCardNo, clientIp(r));
    const pass = (await this.training.passesFor([visitor])).get(visitor.id);
    const set = {
      id: s.id,
      name: s.name,
      rulesTitle: s.rulesTitle,
      rules: s.rulesText ? s.rulesText.split('\n').map((x) => x.trim()).filter(Boolean) : [],
      videoUrl: s.videoUrl,
      validDays: s.validDays,
      validUntilVisitEnd: s.validUntilVisitEnd,
      passScore: s.quiz.passScore,
      questions: s.quiz.questions.map((q) => ({ id: q.id, seq: q.seq, text: q.text, choices: q.choices, image: q.image, choiceImages: q.choiceImages })),
    };
    return { fullName: visitor.fullName, set, pass: pass ? { score: pass.score, total: pass.total, expiresAt: pass.expiresAt, method: pass.method } : null };
  }

  /** Start this person's sitting (rules + clip). */
  @Post(':token/views')
  @Public()
  async startView(@Param('token') token: string, @Body() dto: LinkIdDto, @Req() r: ExpressRequest) {
    const req = await this.open(token);
    this.assertOpen(req);
    const { idCardNo, set } = this.person(req, dto.idCardNo, clientIp(r));
    const v = await this.prisma.trainingView.create({ data: { setId: set.id, userId: req.requesterId, requestId: req.requestId, viaLink: true, idCardNo } });
    return { id: v.id, rulesAckAt: null, videoEndedAt: null };
  }

  @Put(':token/views/:id')
  @Public()
  async updateView(@Param('token') token: string, @Param('id', ParseIntPipe) id: number, @Body() dto: LinkViewUpdateDto, @Req() r: ExpressRequest) {
    const req = await this.open(token);
    this.assertOpen(req);
    const { keys } = this.person(req, dto.idCardNo, clientIp(r));
    const v = await this.prisma.trainingView.findUnique({ where: { id } });
    if (!v || !v.viaLink || !this.sameParty(req, v) || !keys.includes(v.idCardNo ?? '')) throw new NotFoundException('ไม่พบการอบรมนี้ กรุณาเริ่มใหม่');
    const now = new Date();
    const row = await this.prisma.trainingView.update({
      where: { id },
      data: {
        ...(dto.rulesAck && !v.rulesAckAt && { rulesAckAt: now }),
        ...(dto.videoEnded && !v.videoEndedAt && { videoEndedAt: now }),
      },
    });
    return { id: row.id, rulesAckAt: row.rulesAckAt, videoEndedAt: row.videoEndedAt };
  }

  @Post(':token/attempts')
  @Public()
  async attempt(@Param('token') token: string, @Body() dto: LinkAttemptDto, @Req() r: ExpressRequest) {
    const req = await this.open(token);
    this.assertOpen(req);
    const ip = clientIp(r);
    const { visitor, idCardNo, set, keys } = this.person(req, dto.idCardNo, ip);
    const view = await this.prisma.trainingView.findUnique({ where: { id: dto.viewId } });
    if (!view || !view.viaLink || !this.sameParty(req, view) || !keys.includes(view.idCardNo ?? '')) throw new BadRequestException('กรุณาเริ่มอบรมใหม่อีกครั้ง (อ่านกฎและดูคลิปของตัวเองก่อน)');
    const result = await this.training.grade({
      set,
      view,
      idCardNo,
      fullName: visitor.fullName,
      answers: dto.answers,
      durationSec: dto.durationSec,
      requestId: req.requestId,
      visitEnd: req.visitEnd,
      userId: req.requesterId,
      viaLink: true,
    });
    await this.log(req.key, 'LINK_ATTEMPT', { attemptId: result.id, visitorId: visitor.id, score: result.score, passed: result.passed }, ip);
    return result;
  }
}
