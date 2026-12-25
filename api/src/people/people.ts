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
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import ExcelJS from 'exceljs';
import { Response } from 'express';
import { unlink } from 'node:fs/promises';
import { AuthUser, CurrentUser, hasRole, Roles } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk } from '../common/dates';
import { originalName, storedPath, uploadOptions } from '../common/files';
import { maskIdCard, normalizeIdCard } from '../common/idcard';
import { nameOnlyKey, personKeyOf } from '../common/person-key';
import { cameWith, entranceInPlates } from '../common/plates';
import { PrismaService } from '../common/prisma.service';
import { behaviorFor } from './behavior';
import { TrainingService } from '../training/training';

/** Requests that actually allowed the person in (drafts, rejected and cancelled ones do not count as a visit). */
const VISIT_STATUSES: RequestStatus[] = ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'];
/** "ใกล้หมดอายุ" starts this many days before the end; short-lived records (≤ 60 days, e.g. the drivers' 30-day training) only in the last week. */
const EXPIRING_DAYS = 30;
const EXPIRING_DAYS_SHORT = 7;
const SHORT_LIFE_DAYS = 60;
const DAY_MS = 86_400_000;

/**
 * Every key that identifies the person on one visitor row: the ID number (filled by the guard at ป้อม 1) and
 * name + birth date (asked on the form since 12 ธ.ค. 2569; training passes are stored under it). Rows sharing
 * any key are the same person, so someone without an ID number yet still has a history and training standing.
 */
function keysOf(r: { fullName: string; birthDate: Date | null; idCardNo: string | null }): string[] {
  const k: string[] = [];
  if (r.idCardNo) k.push(normalizeIdCard(r.idCardNo));
  if (r.birthDate) k.push(personKeyOf(r.fullName, dateOnly(r.birthDate)));
  return k;
}
const overlaps = (keys: Set<string>, r: Parameters<typeof keysOf>[0]) => keysOf(r).some((k) => keys.has(k));
/** DB filter for rows that may carry one of these keys (exact match is checked with overlaps()). */
function rowsWithKeys(keys: Set<string>): Prisma.RequestVisitorWhereInput {
  const ids = [...keys].filter((k) => !k.startsWith('P:'));
  const births = [...keys].filter((k) => k.startsWith('P:')).map((k) => new Date(k.slice(-10) + 'T00:00:00Z'));
  return { OR: [...(ids.length ? [{ idCardNo: { in: ids } }] : []), ...(births.length ? [{ birthDate: { in: births } }] : [])] };
}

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

function recordState({ issuedAt, expiresAt }: { issuedAt: Date | null; expiresAt: Date | null }, today: string): RecordState {
  if (!expiresAt) return 'NO_EXPIRY';
  const exp = dateOnly(expiresAt);
  if (exp < today) return 'EXPIRED';
  const daysFrom = (d: string) => Math.round((parseDateOnly(exp).getTime() - parseDateOnly(d).getTime()) / DAY_MS);
  const warn = issuedAt && daysFrom(dateOnly(issuedAt)) <= SHORT_LIFE_DAYS ? EXPIRING_DAYS_SHORT : EXPIRING_DAYS;
  return daysFrom(today) <= warn ? 'EXPIRING' : 'VALID';
}

/** Overall standing of one kind of record: any record still in date counts; only expiring ones → "expiring". */
function standing(records: { issuedAt: Date | null; expiresAt: Date | null }[], today: string): Standing {
  if (!records.length) return 'NONE';
  const states = records.map((r) => recordState(r, today)).filter((s) => s !== 'EXPIRED');
  if (!states.length) return 'EXPIRED';
  return states.every((s) => s === 'EXPIRING') ? 'EXPIRING' : 'VALID';
}

/** The record that decides the standing: still in date (no expiry counts as latest), else the most recently expired. */
function bestRecord(records: PersonRecord[], kind: PersonRecordKind) {
  const rank = (r: PersonRecord) => (r.expiresAt ? r.expiresAt.getTime() : Number.MAX_SAFE_INTEGER);
  return records.filter((r) => r.kind === kind).sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/** ประวัติพฤติกรรม (HR writes, user 14 ธ.ค. 2569). One row = one incident. */
class BehaviorDto {
  @IsString() @MinLength(2) @MaxLength(120) category: string;
  @Transform(emptyToUndefined) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) incidentAt?: string;
  @Transform(emptyToUndefined) @IsOptional() @IsString() @MaxLength(2000) detail?: string;
  @Transform(emptyToUndefined) @IsOptional() @IsString() @MaxLength(30) requestNo?: string;
}

class PriorVisitDto {
  @IsBoolean() checked: boolean;
}

/** ตัวกรองหน้าค้นหาบุคคล (user, 18 ธ.ค. 2569) — the same for the list and the Excel file. */
const PEOPLE_PAGE = 50;

class PeopleFilter {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  /** host = เคยมีพนักงานพาเข้า, self = เคยยื่นเองที่ป้อม (a person may have both) */
  @IsOptional() @IsIn(['host', 'self']) source?: 'host' | 'self';
  @IsOptional() @IsIn(['VALID', 'EXPIRING', 'EXPIRED', 'NONE']) training?: Standing;
  @IsOptional() @IsIn(['VALID', 'EXPIRING', 'EXPIRED', 'NONE']) certificate?: Standing;
  /** ชุดอบรม: people who sat this set's quiz (any result) — replaces the hidden ใบเซอร์ filter (user, 18 ธ.ค. 2569) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) set?: number;
  /** list page (50 a page, user 18 ธ.ค. 2569); the Excel ignores it */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  /** มาล่าสุด: today / 7 / 30 (days) / YYYY-MM (that month) */
  @IsOptional() @Matches(/^(today|7|30|\d{4}-(0[1-9]|1[0-2]))$/) last?: string;
  /** comma list: behavior (มีประวัติพฤติกรรม), noid (ยังไม่มีเลขบัตร), cardexpired (บัตรหมดอายุ) */
  @IsOptional() @Matches(/^(behavior|noid|cardexpired)(,(behavior|noid|cardexpired))*$/) flags?: string;
}

const FILTER_LABEL = {
  source: { host: 'มีพนักงานพาเข้า', self: 'ยื่นเองที่ป้อม' },
  standing: { VALID: 'ผ่าน/ยังใช้ได้', EXPIRING: 'ใกล้หมดอายุ', EXPIRED: 'หมดอายุ', NONE: 'ไม่มีข้อมูล' },
  flags: { behavior: 'มีประวัติพฤติกรรม', noid: 'ยังไม่มีเลขบัตร', cardexpired: 'บัตรหมดอายุ' },
} as const;

function present(r: PersonRecord, today: string) {
  const { filePath, createdBy, ...rest } = r;
  return { ...rest, hasFile: !!filePath, state: recordState(r, today) };
}

/** จป. (SAFETY) records training/certificates; HR can look people up; ADMIN does both. */
@Controller('people')
@Roles('HR', 'SAFETY')
export class PeopleController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly training: TrainingService,
  ) {}

  /**
   * All keys of the person behind a visitor row (the URL carries the visitor id, never the ID number itself),
   * following links: a row with both an ID number and a birth date ties the two together.
   * `primary` = where new records go: the ID number when known, else name + birth date.
   */
  private async keysForRef(ref: number) {
    const v = await this.prisma.requestVisitor.findUnique({ where: { id: ref }, select: { fullName: true, birthDate: true, idCardNo: true } });
    const keys = new Set(v ? keysOf(v) : []);
    if (!keys.size) throw new NotFoundException('ไม่พบบุคคลนี้ หรือยังไม่มีเลขบัตร/วันเกิด');
    for (let round = 0; round < 3; round++) {
      const rows = await this.prisma.requestVisitor.findMany({ where: rowsWithKeys(keys), select: { fullName: true, birthDate: true, idCardNo: true } });
      const before = keys.size;
      for (const r of rows) if (overlaps(keys, r)) keysOf(r).forEach((k) => keys.add(k));
      if (keys.size === before) break;
    }
    const primary = [...keys].find((k) => !k.startsWith('P:')) ?? [...keys][0];
    return { keys, primary };
  }

  private audit(user: AuthUser, entityId: string, action: string, data?: Prisma.InputJsonValue) {
    return this.prisma.auditLog.create({ data: { userId: user.id, entity: 'person', entityId, action, newData: data } }).catch(() => undefined);
  }

  /**
   * Visitor rows grouped into people by ID number, newest first: name/position/company from their latest request,
   * every car they came with, and how many requests actually let them in. Used by the search and the Excel export.
   */
  private async collect(q: string | undefined, take?: number, byId = true) {
    const term = q?.trim();
    // Only HR may search by ID number (others would learn numbers by trying parts of them).
    const idTerm = term && byId ? normalizeIdCard(term) : '';
    const rows = await this.prisma.requestVisitor.findMany({
      where: {
        OR: [{ idCardNo: { not: null } }, { birthDate: { not: null } }],
        request: { status: { not: 'DRAFT' } },
        ...(term && { AND: [{ OR: [{ fullName: { contains: term, mode: 'insensitive' } }, ...(idTerm ? [{ idCardNo: { contains: idTerm } }] : [])] }] }),
      },
      orderBy: { id: 'desc' },
      ...(take && { take }),
      select: {
        id: true,
        fullName: true,
        position: true,
        idCardNo: true,
        vehiclePlate: true,
        birthDate: true,
        age: true,
        idCardName: true,
        idCardExpiry: true,
        idCardDocType: true,
        request: { select: { id: true, applicantOrg: true, status: true, visitDateFrom: true, visitDateTo: true, selfSubmitted: true } },
        gateLogs: entranceInPlates,
      },
    });

    interface Group { ref: number; keys: Set<string>; nameKeys: Set<string>; allRequests: Set<number>; idCardNo: string | null; fullName: string; position: string | null; org: string; requests: Set<number>; lastVisit: Date | null; plates: Map<string, string>; birthDate: Date | null; age: number | null; cardName: string | null; cardExpiry: Date | null; cardDoc: string | null; selfVisit: boolean; hostVisit: boolean }
    // Group rows into people: rows sharing an ID number or name + birth date are one person (merged when a row links two groups).
    const byKey = new Map<string, Group>();
    const people: Group[] = [];
    for (const r of rows) {
      const keys = keysOf(r);
      const found = [...new Set(keys.map((k) => byKey.get(k)).filter((g): g is Group => !!g))].sort((a, b) => people.indexOf(a) - people.indexOf(b));
      let g = found[0];
      if (!g) {
        g = { ref: r.id, keys: new Set(), nameKeys: new Set(), allRequests: new Set(), idCardNo: null, fullName: r.fullName, position: r.position, org: r.request.applicantOrg, requests: new Set(), lastVisit: null, plates: new Map(), birthDate: null, age: null, cardName: null, cardExpiry: null, cardDoc: null, selfVisit: false, hostVisit: false };
        people.push(g);
      }
      for (const other of found.slice(1)) {
        other.keys.forEach((k) => { g.keys.add(k); byKey.set(k, g); });
        other.nameKeys.forEach((k) => g.nameKeys.add(k));
        other.allRequests.forEach((id) => g.allRequests.add(id));
        other.requests.forEach((id) => g.requests.add(id));
        other.plates.forEach((v, k) => { if (!g.plates.has(k)) g.plates.set(k, v); });
        if (other.lastVisit && (!g.lastVisit || other.lastVisit > g.lastVisit)) g.lastVisit = other.lastVisit;
        g.idCardNo ??= other.idCardNo;
        g.selfVisit ||= other.selfVisit;
        g.hostVisit ||= other.hostVisit;
        g.birthDate ??= other.birthDate;
        g.age ??= other.age;
        g.cardName ??= other.cardName;
        if (!g.cardExpiry) { g.cardExpiry = other.cardExpiry; g.cardDoc = other.cardDoc ?? g.cardDoc; }
        people.splice(people.indexOf(other), 1);
      }
      keys.forEach((k) => { g.keys.add(k); byKey.set(k, g); });
      g.nameKeys.add(nameOnlyKey(r.fullName));
      g.allRequests.add(r.request.id);
      if (r.request.selfSubmitted) g.selfVisit = true;
      else g.hostVisit = true;
      g.idCardNo ??= r.idCardNo ? normalizeIdCard(r.idCardNo) : null;
      // Card data recorded by the guard at ป้อม 1 (newest first: keep the latest value seen).
      g.birthDate ??= r.birthDate;
      g.age ??= r.age;
      g.cardName ??= r.idCardName;
      // the expiry belongs to the document it was read from
      if (!g.cardExpiry && (r.idCardExpiry || !g.cardDoc)) { g.cardExpiry = r.idCardExpiry; g.cardDoc = r.idCardDocType; }
      // Cars this person came with (rows are newest first, so the first plate seen is the latest). Same plate typed with other spacing counts once.
      // the car seen at ป้อม 1 when the guard corrected it (user, 18 ธ.ค. 2569)
      for (const plate of cameWith(r.vehiclePlate, r.gateLogs).plates) {
        const k = plate.replace(/\s+/g, '').toLowerCase();
        if (!g.plates.has(k)) g.plates.set(k, plate);
      }
      if (VISIT_STATUSES.includes(r.request.status)) {
        g.requests.add(r.request.id);
        if (!g.lastVisit || r.request.visitDateFrom > g.lastVisit) g.lastVisit = r.request.visitDateFrom;
      }
    }

    return people;
  }

  /**
   * Training of each person for the Excel export (17 ธ.ค. 2569), one line per set: the pass that still counts, else the latest
   * attempt. Training จป. typed in by hand on the profile is listed too, without a score.
   */
  private async trainingOf(people: { keys: Set<string>; nameKeys: Set<string>; allRequests: Set<number> }[]) {
    const today = todayBkk();
    const bkkDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
    // Read whole tables rather than an IN list of every key: thousands of people would exceed the parameter limit.
    const [attempts, records] = await Promise.all([
      this.prisma.trainingAttempt.findMany({
        orderBy: { finishedAt: 'desc' },
        select: { setId: true, idCardNo: true, requestId: true, method: true, score: true, total: true, passed: true, finishedAt: true, expiresAt: true, set: { select: { name: true } } },
      }),
      this.prisma.personRecord.findMany({ where: { kind: 'TRAINING' }, orderBy: { id: 'desc' }, select: { idCardNo: true, title: true, issuedAt: true, expiresAt: true } }),
    ]);
    const group = <T extends { idCardNo: string }>(rows: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of rows) m.set(r.idCardNo, [...(m.get(r.idCardNo) ?? []), r]);
      return m;
    };
    const attemptsBy = group(attempts);
    const recordsBy = group(records);

    return people.map((p) => {
      const mine = [...p.keys].flatMap((k) => attemptsBy.get(k) ?? []);
      // Passes stored under a name only (VISITOR sets): not another request's namesake.
      for (const k of p.nameKeys) mine.push(...(attemptsBy.get(k) ?? []).filter((a) => !a.requestId || p.allRequests.has(a.requestId)));
      mine.sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime());
      const valid = (d: Date | null) => !d || dateOnly(d) >= today;
      const lines = [...new Set(mine.map((a) => a.setId))].map((setId) => {
        const ofSet = mine.filter((a) => a.setId === setId);
        const a = ofSet.find((x) => x.passed && valid(x.expiresAt)) ?? ofSet[0];
        return {
          setId: a.setId as number | null,
          name: a.set.name,
          score: a.method === 'MANUAL' ? 'จป. บันทึก' : `${a.score ?? '-'}/${a.total ?? '-'}`,
          passed: a.passed,
          expired: a.passed && !valid(a.expiresAt),
          day: bkkDay(a.finishedAt) as string | null,
          until: a.passed && a.expiresAt ? dateOnly(a.expiresAt) : null,
        };
      });
      for (const r of [...p.keys].flatMap((k) => recordsBy.get(k) ?? [])) {
        // Every pass also wrote a record of its own: already listed above.
        if (mine.some((a) => r.title === `อบรมความปลอดภัย: ${a.set.name}`)) continue;
        lines.push({ setId: null, name: r.title, score: 'จป. บันทึก', passed: true, expired: !valid(r.expiresAt), day: r.issuedAt ? dateOnly(r.issuedAt) : null, until: r.expiresAt ? dateOnly(r.expiresAt) : null });
      }
      return lines;
    });
  }

  /** Search by name or ID number; with no search text, the people who came most recently. */
  /**
   * Standing of each person (training, certificate, behaviour notes) and the filters applied. Whole tables are read: an IN list of
   * every key would exceed the parameter limit with thousands of people. Without filters only the newest 800 rows are grouped.
   */
  /**
   * People matching the filter. With no filter and a `window`, only that page is worked out (training, notes) —
   * the filters need every person worked out first.
   */
  private async filtered(f: PeopleFilter, hr: boolean, window?: { skip: number; take: number }) {
    const active = !!(f.source || f.training || f.certificate || f.last || f.flags || f.set);
    const everyone = await this.collect(f.q, undefined, hr);
    const people = !active && window ? everyone.slice(window.skip, window.skip + window.take) : everyone;
    const [records, notes] = await Promise.all([
      this.prisma.personRecord.findMany({ select: { idCardNo: true, kind: true, issuedAt: true, expiresAt: true } }),
      this.prisma.personBehavior.findMany({ select: { personKey: true } }),
    ]);
    const byKey = new Map<string, { kind: PersonRecordKind; issuedAt: Date | null; expiresAt: Date | null }[]>();
    for (const r of records) byKey.set(r.idCardNo, [...(byKey.get(r.idCardNo) ?? []), r]);
    const noteCount = new Map<string, number>();
    for (const n of notes) noteCount.set(n.personKey, (noteCount.get(n.personKey) ?? 0) + 1);
    const today = todayBkk();
    const since = f.last === 'today' ? today : f.last === '7' || f.last === '30' ? dateOnly(new Date(parseDateOnly(today).getTime() - (Number(f.last) - 1) * 86_400_000)) : null;
    const flags = new Set(f.flags?.split(',') ?? []);
    const sets = await this.trainingOf(people);
    const rows = people.map((p, i) => {
      const mine = [...p.keys].flatMap((k) => byKey.get(k) ?? []);
      return {
        p,
        sets: sets[i],
        training: standing(mine.filter((r) => r.kind === 'TRAINING'), today),
        certificate: standing(mine.filter((r) => r.kind === 'CERTIFICATE'), today),
        behaviorCount: [...p.keys].reduce((n, k) => n + (noteCount.get(k) ?? 0), 0),
      };
    });
    const items = rows.filter(({ p, training, certificate, behaviorCount, sets: lines }) => {
      if (f.set && !lines.some((l) => l.setId === f.set)) return false;
      if (f.source === 'self' && !p.selfVisit) return false;
      if (f.source === 'host' && !p.hostVisit) return false;
      if (f.training && training !== f.training) return false;
      if (f.certificate && certificate !== f.certificate) return false;
      if (f.last) {
        const last = p.lastVisit ? dateOnly(p.lastVisit) : null;
        if (!last) return false;
        if (since ? last < since || last > today : last.slice(0, 7) !== f.last) return false;
      }
      if (flags.has('behavior') && !behaviorCount) return false;
      if (flags.has('noid') && p.idCardNo) return false;
      if (flags.has('cardexpired') && !(p.cardExpiry && dateOnly(p.cardExpiry) < today)) return false;
      return true;
    });
    return { items, active, total: active || !window ? items.length : everyone.length };
  }

  /** "อบรม: หมดอายุ · ยื่นเองที่ป้อม …" for the Excel heading */
  private filterText(f: PeopleFilter, setName?: string | null) {
    const parts = [
      setName && `ชุดอบรม: ${setName}`,
      f.q?.trim() && `ค้นหา “${f.q.trim()}”`,
      f.source && FILTER_LABEL.source[f.source],
      f.training && `อบรม: ${FILTER_LABEL.standing[f.training]}`,
      f.certificate && `ใบเซอร์: ${FILTER_LABEL.standing[f.certificate]}`,
      f.last && `มาล่าสุด: ${f.last === 'today' ? 'วันนี้' : f.last === '7' ? '7 วัน' : f.last === '30' ? '30 วัน' : `เดือน ${f.last.slice(5)}/${Number(f.last.slice(0, 4)) + 543}`}`,
      ...(f.flags?.split(',') ?? []).map((x) => FILTER_LABEL.flags[x as keyof typeof FILTER_LABEL.flags]),
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'ทุกคน';
  }

  @Get()
  async search(@CurrentUser() user: AuthUser, @Query() f: PeopleFilter) {
    const hr = hasRole(user, 'HR');
    const page = f.page ?? 1;
    const skip = (page - 1) * PEOPLE_PAGE;
    const [{ items: found, active, total }, setList] = await Promise.all([
      this.filtered(f, hr, { skip, take: PEOPLE_PAGE }),
      this.prisma.trainingSet.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, name: true, isActive: true } }),
    ]);
    const all = active ? found.slice(skip, skip + PEOPLE_PAGE) : found;
    return {
      total,
      page,
      pageSize: PEOPLE_PAGE,
      /** every set, for the ชุดอบรม filter (switched-off ones too: people may have sat them) */
      sets: setList,
      items: all.map(({ p, training, certificate, behaviorCount, sets }) => ({
        ref: p.ref,
        idCardNo: hr ? p.idCardNo : maskIdCard(p.idCardNo),
        fullName: p.fullName,
        position: p.position,
        org: p.org,
        visitCount: p.requests.size,
        lastVisit: p.lastVisit,
        vehicles: [...p.plates.values()].slice(0, 4),
        vehicleCount: p.plates.size,
        birthDate: p.birthDate ? dateOnly(p.birthDate) : null,
        age: p.age,
        cardName: p.cardName,
        cardExpiry: p.cardExpiry ? dateOnly(p.cardExpiry) : null,
        cardDoc: p.cardDoc,
        training,
        certificate,
        behaviorCount,
        selfVisit: p.selfVisit,
        hostVisit: p.hostVisit,
        /** one line per set this person sat: the pass that still counts, else the latest attempt */
        sets: sets.map((l) => ({ setId: l.setId, name: l.name, passed: l.passed, expired: l.expired, until: l.until, score: l.score })),
      })),
    };
  }

  /**
   * Excel list of people (all of them, or those matching the search): name, position, ID number, company,
   * cars they came with, number of visits and training results. Contains ID numbers, so every export is audited.
   */
  @Get('export')
  async exportXlsx(@CurrentUser() user: AuthUser, @Query() f: PeopleFilter, @Res() res: Response) {
    const hr = hasRole(user, 'HR');
    // every matching person, not the newest 800 rows
    const people = f.source || f.training || f.certificate || f.last || f.flags || f.set ? (await this.filtered(f, hr)).items.map((x) => x.p) : await this.collect(f.q, undefined, hr);
    const setName = f.set ? (await this.prisma.trainingSet.findUnique({ where: { id: f.set }, select: { name: true } }))?.name : null;
    const training = await this.trainingOf(people);
    await this.audit(user, 'export', 'EXPORT', { q: f.q?.trim() || null, filter: this.filterText(f, setName), count: people.length });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ระบบขออนุญาตเข้าพื้นที่';
    const ws = wb.addWorksheet('รายชื่อบุคคลภายนอก', { views: [{ state: 'frozen', ySplit: 4, xSplit: 2, showGridLines: false }] });
    const cols: { header: string; key: string; width: number; center?: boolean }[] = [
      { header: 'ลำดับ', key: 'no', width: 9, center: true },
      { header: 'ชื่อ - สกุล', key: 'name', width: 28 },
      { header: 'ตำแหน่ง / หน้าที่', key: 'position', width: 24 },
      { header: 'เลขบัตรประชาชน / พาสปอร์ต', key: 'id', width: 26, center: true },
      { header: 'ชื่อตามบัตร', key: 'cardName', width: 28 },
      { header: 'วันเกิด', key: 'birth', width: 16, center: true },
      { header: 'อายุ', key: 'age', width: 8, center: true },
      { header: 'เอกสารที่ใช้', key: 'doc', width: 16, center: true },
      { header: 'บัตรหมดอายุ', key: 'expiry', width: 16, center: true },
      { header: 'บริษัท / หน่วยงาน', key: 'org', width: 34 },
      { header: 'ทะเบียนรถที่เคยนำเข้ามา', key: 'plates', width: 28 },
      { header: 'เคยมา (ครั้ง)', key: 'visits', width: 15, center: true },
      { header: 'มาล่าสุด', key: 'last', width: 15, center: true },
      // wide enough for the longest set name, so the lines of the five columns stay side by side
      { header: 'ชุดอบรม / ข้อสอบที่ทำ', key: 'trSet', width: Math.min(70, Math.max(30, ...training.flat().map((x) => x.name.length + 6))) },
      { header: 'คะแนน', key: 'trScore', width: 13, center: true },
      { header: 'ผล', key: 'trResult', width: 20, center: true },
      { header: 'วันที่ทำ', key: 'trDay', width: 14, center: true },
      { header: 'ใช้ได้ถึง', key: 'trUntil', width: 14, center: true },
    ];
    ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
    const FONT = 'Tahoma';
    const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const thDate = (d: Date) => { const iso = dateOnly(d); return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${Number(iso.slice(0, 4)) + 543}`; };
    const fmtId = (v: string) => (/^\d{13}$/.test(v) ? `${v[0]}-${v.slice(1, 5)}-${v.slice(5, 10)}-${v.slice(10, 12)}-${v[12]}` : v);

    ws.mergeCells(1, 1, 1, cols.length);
    const t = ws.getCell(1, 1);
    t.value = 'รายชื่อบุคคลภายนอกที่เคยขออนุญาตเข้าพื้นที่';
    t.font = { name: FONT, size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    t.fill = solid('FF0F2A5C');
    t.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(1).height = 32;
    ws.mergeCells(2, 1, 2, cols.length);
    const sub = ws.getCell(2, 1);
    sub.value = `บริษัท น้ำตาลสุรินทร์ จำกัด  ·  ${this.filterText(f, setName)}  ·  ${people.length} คน  ·  ออกรายงานวันที่ ${thDate(parseDateOnly(todayBkk()))}  ·  มีข้อมูลส่วนบุคคล — ใช้ภายในเท่านั้น`;
    sub.font = { name: FONT, size: 10, color: { argb: 'FFDBEAFE' } };
    sub.fill = solid('FF0F2A5C');
    sub.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 8;

    const head = ws.getRow(4);
    head.height = 30;
    cols.forEach((c, n) => {
      const h = head.getCell(n + 1);
      h.value = c.header;
      h.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      h.fill = solid('FF0369A1');
      h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    people.forEach((p, idx) => {
      const tr = training[idx];
      const trLines = (f: (x: (typeof tr)[number]) => string) => tr.map(f).join('\n') || '-';
      const resultText = (x: (typeof tr)[number]) => (x.expired ? 'ผ่าน (หมดอายุแล้ว)' : x.passed ? 'ผ่าน' : 'ไม่ผ่าน');
      const trDate = (d: string | null) => (d ? thDate(parseDateOnly(d)) : '-');
      const row = ws.addRow({
        no: idx + 1,
        name: p.fullName,
        position: p.position ?? '-',
        id: p.idCardNo ? (hr ? fmtId(p.idCardNo) : maskIdCard(p.idCardNo)) : '',
        cardName: p.cardName ?? '-',
        birth: p.birthDate ? thDate(p.birthDate) : '-',
        age: p.age ?? '-',
        doc: p.cardDoc === 'driving_licence' ? 'ใบขับขี่' : p.cardDoc === 'passport' ? 'พาสปอร์ต' : p.cardDoc === 'thai_id' ? 'บัตรประชาชน' : '-',
        expiry: p.cardExpiry ? thDate(p.cardExpiry) : '-',
        org: p.org,
        plates: [...p.plates.values()].join('\n') || '-',
        visits: p.requests.size,
        last: p.lastVisit ? thDate(p.lastVisit) : '-',
        trSet: trLines((x) => x.name),
        trScore: trLines((x) => x.score),
        trResult: tr.length ? trLines(resultText) : 'ยังไม่ได้อบรม',
        trDay: trLines((x) => trDate(x.day)),
        trUntil: trLines((x) => (x.passed && !x.until ? 'ไม่มีวันหมดอายุ' : trDate(x.until))),
      });
      if (p.plates.size < 2 && tr.length < 2) row.height = 22;
      row.eachCell({ includeEmpty: true }, (cell, n) => {
        const c = cols[n - 1];
        if (!c) return;
        cell.font = { name: FONT, size: 10, color: { argb: 'FF1E293B' } };
        cell.fill = solid(idx % 2 ? 'FFF8FAFC' : 'FFFFFFFF');
        cell.alignment = { vertical: 'middle', horizontal: c.center ? 'center' : 'left', wrapText: true, indent: c.center ? 0 : 1 };
        cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
      });
      row.getCell('name').font = { name: FONT, size: 10, bold: true, color: { argb: 'FF0F2A5C' } };
      row.getCell('id').font = { name: 'Consolas', size: 10, color: { argb: 'FF334155' } };
      const result = row.getCell('trResult');
      if (!tr.length) result.font = { name: FONT, size: 10, color: { argb: 'FF94A3B8' } };
      // one colour per set: a pass must not turn red because of another set
      else result.value = {
        richText: tr.map((x, n) => ({
          text: (n ? '\n' : '') + resultText(x),
          font: { name: FONT, size: 10, bold: true, color: { argb: !x.passed ? 'FFB91C1C' : x.expired ? 'FFB45309' : 'FF15803D' } },
        })),
      };
      const visits = row.getCell('visits');
      visits.font = { name: FONT, size: 11, bold: true, color: { argb: p.requests.size ? 'FF1E40AF' : 'FF94A3B8' } };
    });

    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };
    ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
    ws.headerFooter = { oddFooter: '&8รายชื่อบุคคลภายนอก — ข้อมูลส่วนบุคคล ใช้ภายในเท่านั้น&Rหน้า &P / &N' };

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="people-${todayBkk()}.xlsx"`);
    res.send(buf);
  }

  /**
   * For the risk assessment: every visitor of one request with what the system already knows about them
   * (earlier visits, training / certificate standing) and whether จป. has ticked "เคยมาแล้ว".
   */
  @Get('by-request/:id')
  async forRequest(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const hr = hasRole(user, 'HR');
    const request = await this.prisma.request.findUnique({ where: { id }, select: { id: true, status: true, visitors: { orderBy: { seq: 'asc' } } } });
    if (!request) throw new NotFoundException('ไม่พบคำขอ');
    const all = new Set(request.visitors.flatMap(keysOf));
    const [earlier, records] = all.size ? await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: { AND: [rowsWithKeys(all)], requestId: { not: id }, request: { status: { in: VISIT_STATUSES } } },
        orderBy: { id: 'desc' },
        select: { fullName: true, birthDate: true, idCardNo: true, request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, visitDateFrom: true } } },
      }),
      this.prisma.personRecord.findMany({ where: { idCardNo: { in: [...all] } } }),
    ]) : [[], []];
    // Visitor groups without a birth date train under their name only, until ป้อม 1 records the card (user, 16 ธ.ค. 2569).
    const nameKeys = request.visitors.filter((v) => !v.birthDate).map((v) => nameOnlyKey(v.fullName));
    const byName = nameKeys.length ? await this.prisma.personRecord.findMany({ where: { idCardNo: { in: nameKeys }, kind: 'TRAINING' } }) : [];
    const today = todayBkk();
    const behavior = await behaviorFor(this.prisma, request.visitors);
    const detail = (r: PersonRecord | null) => (r ? { title: r.title, expiresAt: r.expiresAt } : null);
    return request.visitors.map((v, i) => {
      const keys = new Set(keysOf(v));
      const mine = earlier.filter((e) => overlaps(keys, e));
      const reqs = new Map(mine.map((e) => [e.request.id, e.request]));
      const last = [...reqs.values()].sort((a, b) => b.visitDateFrom.getTime() - a.visitDateFrom.getTime())[0] ?? null;
      const rec = [...records.filter((r) => keys.has(r.idCardNo)), ...(v.birthDate ? [] : byName.filter((r) => r.idCardNo === nameOnlyKey(v.fullName)))];
      return {
        visitorId: v.id,
        fullName: v.fullName,
        position: v.position,
        idCardNo: hr ? v.idCardNo : maskIdCard(v.idCardNo),
        birthDate: v.birthDate ? dateOnly(v.birthDate) : null,
        canOpen: keys.size > 0,
        priorVisitChecked: v.priorVisitChecked,
        previousVisits: reqs.size,
        lastVisit: last && { requestId: last.id, requestNo: last.requestNo, org: last.applicantOrg, purpose: last.purpose, date: last.visitDateFrom },
        training: standing(rec.filter((r) => r.kind === 'TRAINING'), today),
        certificate: standing(rec.filter((r) => r.kind === 'CERTIFICATE'), today),
        trainingRecord: detail(bestRecord(rec, 'TRAINING')),
        certificateRecord: detail(bestRecord(rec, 'CERTIFICATE')),
        behavior: behavior[i],
      };
    });
  }

  /** จป. ticks (or clears) "เคยมาแล้ว / ไม่ต้องอบรมซ้ำ" for one visitor, while the request is approved and not over (it counts as trained at ป้อม 2). */
  @Put('visitors/:id/prior-visit')
  @Roles('SAFETY')
  @HttpCode(204)
  async setPriorVisit(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: PriorVisitDto) {
    const v = await this.prisma.requestVisitor.findUnique({ where: { id }, select: { request: { select: { status: true } } } });
    if (!v) throw new NotFoundException('ไม่พบผู้เข้าพื้นที่');
    if (!['APPROVED', 'IN_PROGRESS'].includes(v.request.status)) throw new BadRequestException('แก้ไขได้เฉพาะคำขอที่ HR อนุมัติแล้วและยังไม่ปิดงาน');
    await this.prisma.requestVisitor.update({ where: { id }, data: { priorVisitChecked: dto.checked } });
    await this.audit(user, String(id), dto.checked ? 'PRIOR_VISIT_CHECKED' : 'PRIOR_VISIT_CLEARED');
  }

  @Get(':ref')
  async profile(@CurrentUser() user: AuthUser, @Param('ref', ParseIntPipe) ref: number) {
    const hr = hasRole(user, 'HR');
    const { keys } = await this.keysForRef(ref);
    const [candidates, records] = await Promise.all([
      this.prisma.requestVisitor.findMany({
        where: { AND: [rowsWithKeys(keys)], request: { status: { not: 'DRAFT' } } },
        orderBy: { id: 'desc' },
        include: {
          request: { select: { id: true, requestNo: true, applicantOrg: true, purpose: true, status: true, visitDateFrom: true, visitDateTo: true, factoryAccess: true } },
          gateLogs: { orderBy: { loggedAt: 'asc' }, select: { direction: true, loggedAt: true, gate: true, vehiclePlateChecked: true } },
        },
      }),
      this.prisma.personRecord.findMany({ where: { idCardNo: { in: [...keys] } }, orderBy: [{ kind: 'asc' }, { issuedAt: 'desc' }, { id: 'desc' }] }),
    ]);
    const behaviors = await this.prisma.personBehavior.findMany({
      where: { personKey: { in: [...keys] } },
      orderBy: [{ incidentAt: 'desc' }, { id: 'desc' }],
      select: { id: true, category: true, incidentAt: true, detail: true, requestNo: true, createdAt: true, updatedAt: true, creator: { select: { fullName: true } } },
    });
    const visitors = candidates.filter((v) => overlaps(keys, v));
    if (!visitors.length) throw new NotFoundException('ไม่พบบุคคลนี้');
    const idCardNo = visitors.find((v) => v.idCardNo)?.idCardNo ?? null;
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
        /** the car seen at ป้อม 1 entry (user, 18 ธ.ค. 2569) */
        cameWith: cameWith(v.vehiclePlate, [...ins].reverse()),
        /** สำเนาบัตร/พาสปอร์ตที่แนบมากับคำขอนี้ — GET /requests/id-card-copies/:id (ดูแล้วถูกบันทึก) */
        idCardCopyId: hr ? v.idCardCopyId : null,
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
      cur.idCardCopyId ??= v.idCardCopyId;
      if (v.firstIn && (!cur.firstIn || v.firstIn < cur.firstIn)) cur.firstIn = v.firstIn;
      if (v.lastOut && (!cur.lastOut || v.lastOut > cur.lastOut)) cur.lastOut = v.lastOut;
    }
    const visits = [...byRequest.values()];
    const counted = visits.filter((v) => VISIT_STATUSES.includes(v.status));

    // Cars this person came with: one entry per plate (spacing/case ignored), newest first.
    const carMap = new Map<string, { plate: string; requests: Set<number>; last: Date }>();
    for (const v of visits) {
      for (const plate of v.cameWith.plates) {
        const k = plate.replace(/\s+/g, '').toLowerCase();
        const c = carMap.get(k) ?? { plate, requests: new Set<number>(), last: v.dateFrom };
        c.requests.add(v.requestId);
        if (v.dateFrom > c.last) c.last = v.dateFrom;
        carMap.set(k, c);
      }
    }
    const vehicles = [...carMap.values()]
      .sort((a, b) => b.last.getTime() - a.last.getTime())
      .map((c) => ({ plate: c.plate, visits: c.requests.size, lastDate: c.last }));

    await this.audit(user, String(ref), 'VIEW');
    const latest = visitors[0];
    return {
      ref,
      idCardNo: hr ? idCardNo : maskIdCard(idCardNo),
      fullName: latest.fullName,
      position: latest.position,
      /** ข้อมูลบัตรที่ รปภ. บันทึกที่ป้อม 1 (ล่าสุด) */
      card: {
        name: visitors.find((v) => v.idCardName)?.idCardName ?? null,
        birthDate: (() => { const b = visitors.find((v) => v.birthDate)?.birthDate; return b ? dateOnly(b) : null; })(),
        age: visitors.find((v) => v.age != null)?.age ?? null,
        expiry: (() => { const e = visitors.find((v) => v.idCardExpiry)?.idCardExpiry; return e ? dateOnly(e) : null; })(),
        docType: (visitors.find((v) => v.idCardExpiry) ?? visitors.find((v) => v.idCardDocType))?.idCardDocType ?? null,
        checkedAt: visitors.find((v) => v.idCardCheckedAt)?.idCardCheckedAt ?? null,
      },
      /** สำเนาบัตรล่าสุดที่มี (ใหม่สุดก่อน) */
      idCardCopyId: hr ? visitors.find((v) => v.idCardCopyId)?.idCardCopyId ?? null : null,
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
      behaviors: behaviors.map((b) => ({ ...b, incidentAt: b.incidentAt ? dateOnly(b.incidentAt) : null, createdBy: b.creator.fullName, creator: undefined })),
      vehicles,
      visits,
    };
  }

  @Post(':ref/records')
  @Roles('SAFETY')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  async addRecord(@CurrentUser() user: AuthUser, @Param('ref', ParseIntPipe) ref: number, @Body() dto: RecordDto, @UploadedFile() file?: Express.Multer.File) {
    const idCardNo = await this.keysForRef(ref).then((k) => k.primary).catch(async (e) => {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    });
    try {
      this.checkDates(dto);
    } catch (e) {
      if (file) await unlink(file.path).catch(() => undefined);
      throw e;
    }
    // ชื่อรายการ = ชุดอบรม → นับเป็นผลผ่านด้วย เหมือน "บันทึกผลอบรมหน้างาน (จป.)" ป้อม 2 / คำขอเห็นทันที (user, 25 ธ.ค. 2569)
    const set = await this.setOf(dto);
    let passKey = '';
    let passName = '';
    if (set) {
      const { keys } = await this.keysForRef(ref);
      const v = await this.prisma.requestVisitor.findUnique({ where: { id: ref }, select: { fullName: true } });
      passName = v?.fullName ?? '';
      const byName = (await this.training.nameOnlySets()).has(set.id);
      passKey = byName ? nameOnlyKey(v?.fullName ?? '') : ([...keys].find((k) => k.startsWith('P:')) ?? idCardNo);
      if (!passKey || passKey.startsWith('N:') && !byName) {
        if (file) await unlink(file.path).catch(() => undefined);
        throw new BadRequestException('ชุดอบรมนี้ต้องมีวันเกิดหรือเลขบัตรของบุคคลนี้ก่อน');
      }
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const rec = await tx.personRecord.create({
        data: {
          idCardNo,
          ...this.fields(dto),
          createdBy: user.id,
          ...(file && { fileName: originalName(file), filePath: file.filename, mimeType: file.mimetype }),
        },
      });
      if (set) {
        await tx.trainingAttempt.create({
          data: {
            setId: set.id, idCardNo: passKey, fullName: passName, method: 'MANUAL', userId: user.id, passed: true,
            note: `จป. บันทึกจากหน้าประวัติบุคคล${dto.note ? ': ' + dto.note : ''}`, expiresAt: rec.expiresAt,
          },
        });
      }
      return rec;
    });
    if (set) await this.training.syncSelfCards({ setId: set.id });
    await this.audit(user, String(ref), 'ADD_RECORD', { recordId: row.id, kind: row.kind, title: row.title, ...(set && { pass: set.id }) });
    return present(row, todayBkk());
  }

  @Put('records/:id')
  @Roles('SAFETY')
  async updateRecord(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RecordDto) {
    const before = await this.prisma.personRecord.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบรายการนี้');
    // same set and same วันที่อบรม → keep the stored expiry (a VISITOR pass ends with its visit, not after validDays)
    const sameSet = dto.title.trim() === before.title && (dto.issuedAt || '') === (before.issuedAt ? dateOnly(before.issuedAt) : '');
    if (!sameSet) await this.setOf(dto);
    else if (await this.setOf({ ...dto })) dto.expiresAt = before.expiresAt ? dateOnly(before.expiresAt) : undefined;
    this.checkDates(dto);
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

  // ----- ประวัติพฤติกรรม: HR writes (ADMIN passes), จป. reads on the profile -----

  @Post(':ref/behaviors')
  @Roles('HR')
  async addBehavior(@CurrentUser() user: AuthUser, @Param('ref', ParseIntPipe) ref: number, @Body() dto: BehaviorDto) {
    const { primary } = await this.keysForRef(ref);
    const row = await this.prisma.personBehavior.create({ data: { personKey: primary, ...this.behaviorFields(dto), createdBy: user.id } });
    await this.audit(user, String(ref), 'ADD_BEHAVIOR', { behaviorId: row.id, category: row.category });
    return row;
  }

  @Put('behaviors/:id')
  @Roles('HR')
  async updateBehavior(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: BehaviorDto) {
    const before = await this.prisma.personBehavior.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบรายการนี้');
    const row = await this.prisma.personBehavior.update({ where: { id }, data: this.behaviorFields(dto) });
    await this.audit(user, String(id), 'UPDATE_BEHAVIOR', { before: { category: before.category, detail: before.detail }, after: { category: row.category, detail: row.detail } });
    return row;
  }

  @Delete('behaviors/:id')
  @Roles('HR')
  @HttpCode(204)
  async removeBehavior(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const row = await this.prisma.personBehavior.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)');
    await this.prisma.personBehavior.delete({ where: { id } });
    await this.audit(user, String(id), 'DELETE_BEHAVIOR', { category: row.category, detail: row.detail, incidentAt: row.incidentAt?.toISOString() ?? null });
  }

  private behaviorFields(dto: BehaviorDto) {
    if (dto.incidentAt && dto.incidentAt > todayBkk()) throw new BadRequestException('วันที่เกิดเหตุต้องไม่เกินวันนี้');
    return {
      category: dto.category.trim(),
      incidentAt: dto.incidentAt ? parseDateOnly(dto.incidentAt) : null,
      detail: dto.detail?.trim() || null,
      requestNo: dto.requestNo?.trim() || null,
    };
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

  /**
   * The training set a record's title names ("ชื่อชุด" or "อบรมความปลอดภัย: ชื่อชุด"), or null. When found the title takes the
   * same form as passes recorded elsewhere, and วันหมดอายุ is set by the system: วันที่อบรม (default today) + the set's validDays.
   */
  private async setOf(dto: RecordDto) {
    if (dto.kind !== 'TRAINING') return null;
    const name = dto.title.trim().replace(/^อบรมความปลอดภัย:\s*/, '');
    const set = await this.prisma.trainingSet.findFirst({ where: { name }, orderBy: { id: 'asc' } });
    if (!set) return null;
    dto.title = `อบรมความปลอดภัย: ${set.name}`;
    dto.issuedAt ||= todayBkk();
    dto.expiresAt = dateOnly(new Date(parseDateOnly(dto.issuedAt).getTime() + set.validDays * 86_400_000));
    return set;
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
