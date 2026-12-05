import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { FileInterceptor } from '@nestjs/platform-express';
import { PersonRecord, PersonRecordKind, Prisma, RequestStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Response } from 'express';
import { unlink } from 'node:fs/promises';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { originalName, storedPath, uploadOptions } from '../common/files';
import { normalizeIdCard } from '../common/idcard';
import { PrismaService } from '../common/prisma.service';

/** Requests that actually allowed the person in (drafts, rejected and cancelled ones do not count as a visit). */
const VISIT_STATUSES: RequestStatus[] = ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'];
const EXPIRING_DAYS = 30;

type Standing = 'NONE' | 'VALID' | 'EXPIRING' | 'EXPIRED';
type RecordState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);

class RecordDto {
  @IsIn(Object.values(PersonRecordKind)) kind: PersonRecordKind;
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @Transform(emptyToUndefined) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) issuedAt?: string;
  @Transform(emptyToUndefined) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiresAt?: string;
  @Transform(emptyToUndefined) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

function recordState(expiresAt: Date | null, today: string): RecordState {
  if (!expiresAt) return 'NO_EXPIRY';
  const exp = dateOnly(expiresAt);
  if (exp < today) return 'EXPIRED';
  const days = Math.round((parseDateOnly(exp).getTime() - parseDateOnly(today).getTime()) / 86_400_000);
  return days <= EXPIRING_DAYS ? 'EXPIRING' : 'VALID';
}

/** Overall standing of one kind of record: any record still in date counts; only expiring ones → "expiring". */
function standing(records: { expiresAt: Date | null }[], today: string): Standing {
  if (!records.length) return 'NONE';
  const states = records.map((r) => recordState(r.expiresAt, today)).filter((s) => s !== 'EXPIRED');
  if (!states.length) return 'EXPIRED';
  return states.every((s) => s === 'EXPIRING') ? 'EXPIRING' : 'VALID';
}

/** The record that decides the standing: still in date (no expiry counts as latest), else the most recently expired. */
function bestRecord(records: PersonRecord[], kind: PersonRecordKind) {
  const rank = (r: PersonRecord) => (r.expiresAt ? r.expiresAt.getTime() : Number.MAX_SAFE_INTEGER);
  return records.filter((r) => r.kind === kind).sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

class PriorVisitDto {
  @IsBoolean() checked: boolean;
}

function present(r: PersonRecord, today: string) {
  const { filePath, createdBy, ...rest } = r;
  return { ...rest, hasFile: !!filePath, state: recordState(r.expiresAt, today) };
}

/** จป. (SAFETY) records training/certificates; HR can look people up; ADMIN does both. */
@Controller('people')
@Roles('HR', 'SAFETY')
export class PeopleController {
  constructor(private readonly prisma: PrismaService) {}

  /** The ID number behind a visitor row (the URL carries the visitor id, never the ID number itself). */
  private async idCardOf(ref: number) {
    const v = await this.prisma.requestVisitor.findUnique({ where: { id: ref }, select: { idCardNo: true } });
    if (!v?.idCardNo) throw new NotFoundException('ไม่พบบุคคลนี้ หรือยังไม่มีเลขบัตร');
    return v.idCardNo;
  }

  private audit(user: AuthUser, entityId: string, action: string, data?: Prisma.InputJsonValue) {
    return this.prisma.auditLog.create({ data: { userId: user.id, entity: 'person', entityId, action, newData: data } }).catch(() => undefined);
  }

  /** Search by name or ID number; with no search text, the people who came most recently. */
  @Get()
  async search(@Query('q') q?: string) {
    const term = q?.trim();
    const idTerm = term ? normalizeIdCard(term) : '';
    const rows = await this.prisma.requestVisitor.findMany({
      where: {
        idCardNo: { not: null },
        request: { status: { not: 'DRAFT' } },
        ...(term && { OR: [{ fullName: { contains: term, mode: 'insensitive' } }, { idCardNo: { contains: idTerm } }] }),
      },
      orderBy: { id: 'desc' },
      take: 800,
      select: {
        id: true,
        fullName: true,
        position: true,
        idCardNo: true,
        vehiclePlate: true,
        request: { select: { id: true, applicantOrg: true, status: true, visitDateFrom: true, visitDateTo: true } },
      },
    });

    interface Group { ref: number; idCardNo: string; fullName: string; position: string | null; org: string; requests: Set<number>; lastVisit: Date | null; plates: Map<string, string> }
    const people = new Map<string, Group>();
    for (const r of rows) {
      const key = r.idCardNo!;
      let g = people.get(key);
      if (!g) {
        g = { ref: r.id, idCardNo: key, fullName: r.fullName, position: r.position, org: r.request.applicantOrg, requests: new Set(), lastVisit: null, plates: new Map() };
        people.set(key, g);
      }
      // Cars this person came with (rows are newest first, so the first plate seen is the latest). Same plate typed with other spacing counts once.
      const plate = r.vehiclePlate?.trim();
      if (plate) {
        const k = plate.replace(/\s+/g, '').toLowerCase();
        if (!g.plates.has(k)) g.plates.set(k, plate);
      }
      if (VISIT_STATUSES.includes(r.request.status)) {
        g.requests.add(r.request.id);
        if (!g.lastVisit || r.request.visitDateFrom > g.lastVisit) g.lastVisit = r.request.visitDateFrom;
      }
    }

    const list = [...people.values()].slice(0, 60);
    const records = await this.prisma.personRecord.findMany({ where: { idCardNo: { in: list.map((p) => p.idCardNo) } } });
    const today = todayBkk();
    return list.map((p) => {
      const mine = records.filter((r) => r.idCardNo === p.idCardNo);
      return {
        ref: p.ref,
        idCardNo: p.idCardNo,
        fullName: p.fullName,
        position: p.position,
        org: p.org,
        visitCount: p.requests.size,
        lastVisit: p.lastVisit,
        vehicles: [...p.plates.values()].slice(0, 4),
        vehicleCount: p.plates.size,
        training: standing(mine.filter((r) => r.kind === 'TRAINING'), today),
        certificate: standing(mine.filter((r) => r.kind === 'CERTIFICATE'), today),
      };
    });
  }

  /**
   * For the risk assessment: every visitor of one request with what the system already knows about them
   * (earlier visits, training / certificate standing) and whether จป. has ticked "เคยมาแล้ว".
   */
  @Get('by-request/:id')
  async forRequest(@Param('id', ParseIntPipe) id: number) {
    const request = await this.prisma.request.findUnique({ where: { id }, select: { id: true, status: true, visitors: { orderBy: { seq: 'asc' } } } });
    if (!request) throw new NotFoundException('ไม่พบคำขอ');
    const ids = request.visitors.map((v) => v.idCardNo).filter((x): x is string => !!x);
    const [earlier, records] = await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: { idCardNo: { in: ids }, requestId: { not: id }, request: { status: { in: VISIT_STATUSES } } },
        orderBy: { id: 'desc' },
        select: { idCardNo: true, request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, visitDateFrom: true } } },
      }),
      this.prisma.personRecord.findMany({ where: { idCardNo: { in: ids } } }),
    ]);
    const today = todayBkk();
    const detail = (r: PersonRecord | null) => (r ? { title: r.title, expiresAt: r.expiresAt } : null);
    return request.visitors.map((v) => {
      const mine = v.idCardNo ? earlier.filter((e) => e.idCardNo === v.idCardNo) : [];
      const reqs = new Map(mine.map((e) => [e.request.id, e.request]));
      const last = [...reqs.values()].sort((a, b) => b.visitDateFrom.getTime() - a.visitDateFrom.getTime())[0] ?? null;
      const rec = records.filter((r) => r.idCardNo === v.idCardNo);
      return {
        visitorId: v.id,
        fullName: v.fullName,
        position: v.position,
        idCardNo: v.idCardNo,
        priorVisitChecked: v.priorVisitChecked,
        previousVisits: reqs.size,
        lastVisit: last && { requestId: last.id, requestNo: last.requestNo, org: last.applicantOrg, purpose: last.purpose, date: last.visitDateFrom },
        training: standing(rec.filter((r) => r.kind === 'TRAINING'), today),
        certificate: standing(rec.filter((r) => r.kind === 'CERTIFICATE'), today),
        trainingRecord: detail(bestRecord(rec, 'TRAINING')),
        certificateRecord: detail(bestRecord(rec, 'CERTIFICATE')),
      };
    });
  }

  /** จป. ticks (or clears) "เคยมาแล้ว / ไม่ต้องอบรมซ้ำ" for one visitor, while the request is in the safety step. */
  @Put('visitors/:id/prior-visit')
  @Roles('SAFETY')
  @HttpCode(204)
  async setPriorVisit(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: PriorVisitDto) {
    const v = await this.prisma.requestVisitor.findUnique({ where: { id }, select: { request: { select: { status: true } } } });
    if (!v) throw new NotFoundException('ไม่พบผู้เข้าพื้นที่');
    if (v.request.status !== 'PENDING_SAFETY') throw new BadRequestException('แก้ไขได้เฉพาะคำขอที่อยู่ในขั้นประเมินความเสี่ยง');
    await this.prisma.requestVisitor.update({ where: { id }, data: { priorVisitChecked: dto.checked } });
    await this.audit(user, String(id), dto.checked ? 'PRIOR_VISIT_CHECKED' : 'PRIOR_VISIT_CLEARED');
  }

  @Get(':ref')
  async profile(@CurrentUser() user: AuthUser, @Param('ref', ParseIntPipe) ref: number) {
    const idCardNo = await this.idCardOf(ref);
    const [visitors, records] = await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: { idCardNo, request: { status: { not: 'DRAFT' } } },
        orderBy: { id: 'desc' },
        include: {
          request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, status: true, visitDateFrom: true, visitDateTo: true, factoryAccess: true } },
          gateLogs: { orderBy: { loggedAt: 'asc' }, select: { direction: true, loggedAt: true, gate: true } },
        },
      }),
      this.prisma.personRecord.findMany({ where: { idCardNo }, orderBy: [{ kind: 'asc' }, { issuedAt: 'desc' }, { id: 'desc' }] }),
    ]);
    const today = todayBkk();
    const bkkDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);

    const entryDays = new Set<string>();
    let lastEntry: Date | null = null;
    const perRow = visitors.map((v) => {
      const ins = v.gateLogs.filter((l) => l.direction === 'IN' && l.gate !== 'FACTORY');
      const outs = v.gateLogs.filter((l) => l.direction === 'OUT' && l.gate !== 'FACTORY');
      ins.forEach((l) => {
        entryDays.add(bkkDay(l.loggedAt));
        if (!lastEntry || l.loggedAt > lastEntry) lastEntry = l.loggedAt;
      });
      return {
        requestId: v.request.id,
        requestNo: v.request.requestNo,
        org: v.request.applicantOrg,
        purpose: v.request.purpose,
        status: v.request.status,
        dateFrom: v.request.visitDateFrom,
        dateTo: v.request.visitDateTo,
        factoryAccess: v.request.factoryAccess,
        position: v.position,
        vehiclePlate: v.vehiclePlate,
        entries: ins.length,
        firstIn: ins[0]?.loggedAt ?? null,
        lastOut: outs.length ? outs[outs.length - 1].loggedAt : null,
      };
    });
    // The same ID typed twice in one request (e.g. two rows by mistake) is still one visit: merge them.
    const byRequest = new Map<number, (typeof perRow)[number]>();
    for (const v of perRow) {
      const cur = byRequest.get(v.requestId);
      if (!cur) {
        byRequest.set(v.requestId, v);
        continue;
      }
      cur.entries += v.entries;
      if (v.firstIn && (!cur.firstIn || v.firstIn < cur.firstIn)) cur.firstIn = v.firstIn;
      if (v.lastOut && (!cur.lastOut || v.lastOut > cur.lastOut)) cur.lastOut = v.lastOut;
    }
    const visits = [...byRequest.values()];
    const counted = visits.filter((v) => VISIT_STATUSES.includes(v.status));

    // Cars this person came with: one entry per plate (spacing/case ignored), newest first.
    const carMap = new Map<string, { plate: string; requests: Set<number>; last: Date }>();
    for (const v of visits) {
      const plate = v.vehiclePlate?.trim();
      if (!plate) continue;
      const k = plate.replace(/\s+/g, '').toLowerCase();
      const c = carMap.get(k) ?? { plate, requests: new Set<number>(), last: v.dateFrom };
      c.requests.add(v.requestId);
      if (v.dateFrom > c.last) c.last = v.dateFrom;
      carMap.set(k, c);
    }
    const vehicles = [...carMap.values()]
      .sort((a, b) => b.last.getTime() - a.last.getTime())
      .map((c) => ({ plate: c.plate, visits: c.requests.size, lastDate: c.last }));

    await this.audit(user, String(ref), 'VIEW');
    const latest = visitors[0];
    return {
      ref,
      idCardNo,
      fullName: latest.fullName,
      position: latest.position,
      names: [...new Set(visitors.map((v) => v.fullName))],
      orgs: [...new Set(visits.map((v) => v.org))],
      summary: {
        visitCount: new Set(counted.map((v) => v.requestId)).size,
        enteredDays: entryDays.size,
        firstVisit: counted.length ? counted.reduce((a, b) => (a.dateFrom < b.dateFrom ? a : b)).dateFrom : null,
        lastVisit: counted.length ? counted.reduce((a, b) => (a.dateFrom > b.dateFrom ? a : b)).dateFrom : null,
        lastEntry,
      },
      training: standing(records.filter((r) => r.kind === 'TRAINING'), today),
      certificate: standing(records.filter((r) => r.kind === 'CERTIFICATE'), today),
      records: records.map((r) => present(r, today)),
      vehicles,
      visits,
    };
  }

  @Post(':ref/records')
  @Roles('SAFETY')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async addRecord(@CurrentUser() user: AuthUser, @Param('ref', ParseIntPipe) ref: number, @Body() dto: RecordDto, @UploadedFile() file?: Express.Multer.File) {
    const idCardNo = await this.idCardOf(ref).catch(async (e) => {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    });
    try {
      this.checkDates(dto);
    } catch (e) {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    }
    const row = await this.prisma.personRecord.create({
      data: {
        idCardNo,
        ...this.fields(dto),
        createdBy: user.id,
        ...(file && { fileName: originalName(file), filePath: file.filename, mimeType: file.mimetype }),
      },
    });
    await this.audit(user, String(ref), 'ADD_RECORD', { recordId: row.id, kind: row.kind, title: row.title });
    return present(row, todayBkk());
  }

  @Put('records/:id')
  @Roles('SAFETY')
  async updateRecord(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RecordDto) {
    this.checkDates(dto);
    const before = await this.prisma.personRecord.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบรายการนี้');
    const row = await this.prisma.personRecord.update({ where: { id }, data: this.fields(dto) });
    await this.audit(user, String(id), 'UPDATE_RECORD', { before: { title: before.title, expiresAt: before.expiresAt?.toISOString() ?? null }, after: { title: row.title, expiresAt: row.expiresAt?.toISOString() ?? null } });
    return present(row, todayBkk());
  }

  @Delete('records/:id')
  @Roles('SAFETY')
  @HttpCode(204)
  async removeRecord(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const row = await this.prisma.personRecord.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)');
    await this.prisma.personRecord.delete({ where: { id } });
    if (row.filePath) await unlink(storedPath(row.filePath)).catch(() => undefined);
    await this.audit(user, String(id), 'DELETE_RECORD', { kind: row.kind, title: row.title });
  }

  @Get('records/:id/file')
  async download(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const row = await this.prisma.personRecord.findUnique({ where: { id } });
    if (!row?.filePath) throw new NotFoundException('ไม่พบไฟล์แนบ');
    res.setHeader('Content-Type', row.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.fileName ?? 'file')}`);
    res.sendFile(storedPath(row.filePath));
  }

  private checkDates(dto: RecordDto) {
    if (dto.issuedAt && dto.expiresAt && dto.expiresAt < dto.issuedAt) throw new BadRequestException('วันหมดอายุต้องไม่ก่อนวันที่ออก/อบรม');
  }

  private fields(dto: RecordDto) {
    return {
      kind: dto.kind,
      title: dto.title.trim(),
      issuedAt: dto.issuedAt ? parseDateOnly(dto.issuedAt) : null,
      expiresAt: dto.expiresAt ? parseDateOnly(dto.expiresAt) : null,
      note: dto.note?.trim() || null,
    };
  }
}
