import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RequestStatus } from '@prisma/client';
import { readFile, unlink } from 'node:fs/promises';
import { AuthUser, hasRole } from '../common/auth';
import { dateOnly, parseDateOnly, todayBkk, yearBe } from '../common/dates';
import { originalName, storedPath } from '../common/files';
import { PrismaService } from '../common/prisma.service';
import { selfRepeats } from './self-repeat';
import { SAFETY_QUEUE, safetyStepOn } from '../common/settings';
import { NotificationsService } from '../notifications/notifications';
import { officeOnly, inviteVisitors, TrainingService } from '../training/training';
import { WorkflowService } from './workflow.service';
import { entranceInLog, overMinutes, stayDeadline } from '../gate/overtime';
import { AddVisitorDto, AttachmentMetaDto, ExtendDto, ListQuery, RequestDto } from './dto';
import { randomBytes } from 'node:crypto';
import { maskIdCard, normalizeIdCard, validIdCard } from '../common/idcard';
import { readIdCard } from '../common/idcard-ocr';
import { ageFrom, newTrainingCode, passKeys, personKey, nameKey } from '../common/person-key';
import { type ResolvedType, typeResolver } from '../common/visitor-type';
import { behaviorFor, behaviorText } from '../people/behavior';
import { canTrack, trackedUnitIds } from '../common/tracker';
import { reviewsRequest, visibleRequests } from '../common/visibility';
import { cameWith, entranceInPlates } from '../common/plates';
import { pastOverstays, plateKeyOf, orgKeyOf } from '../gate/factory-timer';

const EDITABLE: RequestStatus[] = ['DRAFT', 'RETURNED'];
const CANCELLABLE: RequestStatus[] = ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'APPROVED'];
/** The person who made a request may delete it in these statuses (same list in web/components/delete-request.tsx). Approved ones are cancelled first. */
const OWNER_DELETABLE: RequestStatus[] = ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'REJECTED', 'CANCELLED', 'EXPIRED'];
const PAGE_SIZE = 20;

/** "2026-12" → first and last day of that month (date-only, same convention as parseDateOnly). */
function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { gte: parseDateOnly(`${month}-01`), lte: parseDateOnly(`${month}-${String(last).padStart(2, '0')}`) };
}

export const requestDetailInclude = {
  requester: { select: { id: true, fullName: true, position: true, phone: true, email: true } },
  department: true,
  approvalDepartment: true,
  approver: { select: { id: true, fullName: true, position: true } },
  visitorType: true,
  trainingSet: { select: { id: true, name: true, isActive: true } },
  areas: { include: { area: true } },
  // type + training set are per person since 16 ธ.ค. 2569
  visitors: { orderBy: { seq: 'asc' }, include: { visitorType: { select: { id: true, name: true, requiresOtherText: true, requiresBirthDate: true } }, trainingSet: { select: { id: true, name: true, isActive: true } }, gateLogs: entranceInPlates } },
  vehicles: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, plate: true, factoryAccess: true, passToken: true, addedLateAt: true, factoryInAt: true } },
  attachments: { orderBy: { uploadedAt: 'asc' } },
  // Problems รปภ. found on the way out (anti-theft check); open ones = the person is being held at the gate.
  gateIssues: {
    orderBy: { createdAt: 'desc' },
    select: { id: true, reason: true, note: true, gate: true, photo: true, createdAt: true, releasedAt: true, hrResult: true, hrNote: true, hrAt: true, hrBy: { select: { fullName: true } }, visitor: { select: { fullName: true, vehiclePlate: true } }, guard: { select: { fullName: true } } },
  },
  assessments: {
    where: { isCurrent: true },
    include: { assessor: { select: { id: true, fullName: true, position: true } }, measures: { include: { measure: true } } },
  },
  actions: {
    orderBy: { createdAt: 'asc' },
    include: { actor: { select: { id: true, fullName: true, position: true } } },
  },
} satisfies Prisma.RequestInclude;

export const requestListInclude = {
  requester: { select: { id: true, fullName: true } },
  department: { select: { id: true, name: true } },
  visitorType: { select: { id: true, name: true } },
  approvalDepartment: { select: { id: true, name: true } },
} satisfies Prisma.RequestInclude;

/** List page only: + training set and ID numbers to count passes (dropped again in withTraining — never sent). */
const requestListWithTraining = {
  ...requestListInclude,
  visitors: { select: { id: true, idCardNo: true, fullName: true, birthDate: true, factoryAccess: true, trainingSetId: true, trainingSet: { select: { name: true } } } },
  vehicles: { select: { plate: true }, orderBy: { seq: 'asc' } },
} satisfies Prisma.RequestInclude;

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
    private readonly workflow: WorkflowService,
  ) {}

  async list(user: AuthUser, q: ListQuery) {
    const mineOnly = q.scope === 'mine' || !(hasRole(user, 'SAFETY', 'APPROVER', 'HR', 'CLERK') || (await trackedUnitIds(this.prisma, user)).length);
    const where: Prisma.RequestWhereInput = {
      ...(mineOnly && { requesterId: user.id }),
      ...(q.status && { status: { in: q.status.split(',') as RequestStatus[] } }),
      ...(q.safety === 'wait' && SAFETY_QUEUE),
      ...(q.safety === 'done' && { assessments: { some: { isDraft: false } }, NOT: SAFETY_QUEUE }),
      ...(q.self && { selfSubmitted: q.self === 'yes' }),
      ...(!mineOnly && !q.status && !q.safety && { status: { not: 'DRAFT' } }),
      AND: [
        ...(mineOnly ? [] : [await visibleRequests(this.prisma, user)]),
        ...(q.approver === 'me' && !user.roles.includes('ADMIN') ? [{ OR: [{ approverIds: { has: user.id } }, { approverIds: { isEmpty: true } }, { approverId: user.id }] }] : []),
      ],
      ...((q.from || q.to) && {
        visitDateFrom: {
          ...(q.from && { gte: parseDateOnly(q.from) }),
          ...(q.to && { lte: parseDateOnly(q.to) }),
        },
      }),
      ...(q.month && !q.from && !q.to && { visitDateFrom: monthRange(q.month) }),
      ...(q.q && {
        OR: [
          { requestNo: { contains: q.q } },
          { applicantName: { contains: q.q, mode: 'insensitive' } },
          { applicantOrg: { contains: q.q, mode: 'insensitive' } },
          { purpose: { contains: q.q, mode: 'insensitive' } },
          { visitors: { some: { fullName: { contains: q.q, mode: 'insensitive' } } } },
        ],
      }),
    };
    const page = Math.max(1, q.page ?? 1);
    const [items, total, visitors] = await Promise.all([
      this.prisma.request.findMany({
        where,
        include: requestListWithTraining,
        orderBy: { createdAt: q.order === 'asc' ? 'asc' : 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.request.count({ where }),
      // How many people those requests bring in (e.g. "ธ.ค. 100 คน") — shown above the list.
      this.prisma.requestVisitor.count({ where: { request: where } }),
    ]);
    // ยื่นเองที่ป้อม: other requests the same day with the same plate digits / birth date → "อาจยื่นซ้ำ" in the จป. queue
    const repeats = q.self === 'yes' ? await selfRepeats(this.prisma, items) : null;
    const rows = await this.withTraining(items);
    return { items: repeats ? rows.map((r) => ({ ...r, repeats: repeats.get(r.id) ?? [] })) : rows, total, visitors, page, pageSize: PAGE_SIZE };
  }

  /**
   * Each request's safety-training standing for the lists (จป. queue): which test set(s) and how many of the people who need one hold a valid pass.
   * One query for the whole page; the ID numbers themselves are dropped from the response.
   */
  private async withTraining<T extends { factoryAccess: boolean | null; visitors: { factoryAccess: boolean | null; id: number; idCardNo: string | null; fullName: string; birthDate: Date | null; trainingSetId: number | null; trainingSet: { name: string } | null }[] }>(items: T[]) {
    const passes = await this.training.passesFor(items.flatMap((r) => r.visitors));
    return items.map(({ visitors, ...r }) => {
      const need = visitors.filter((v) => v.trainingSet && !officeOnly(v, r));
      return {
        ...r,
        // ยื่นเองที่ป้อม box of the จป. queue: who and which car
        people: visitors.map((v) => v.fullName),
        training: need.length
          ? { setName: [...new Set(need.map((v) => v.trainingSet!.name))].join(' + '), passed: need.filter((v) => passes.has(v.id)).length, total: need.length }
          : null,
      };
    });
  }

  async get(user: AuthUser, id: number) {
    const req = await this.prisma.request.findUnique({ where: { id }, include: requestDetailInclude });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    const tracking = req.requesterId !== user.id && !(await reviewsRequest(this.prisma, user, id));
    if (tracking && !(await canTrack(this.prisma, user, req))) {
      throw new ForbiddenException('คุณไม่มีสิทธิ์ดูคำขอนี้');
    }
    // Who may still approve it, and whether the viewer is one of them (empty list = any approver).
    const pendingApprovers =
      req.status === 'PENDING_APPROVAL' && req.approverIds.length
        ? await this.prisma.user.findMany({ where: { id: { in: req.approverIds } }, select: { id: true, fullName: true, position: true }, orderBy: { id: 'asc' } })
        : [];
    const canApprove =
      req.status === 'PENDING_APPROVAL' &&
      (user.roles.includes('ADMIN') || (req.approverIds.length ? req.approverIds.includes(user.id) : hasRole(user, 'APPROVER')));
    // One QR for the whole group: made at approval; older approved requests get theirs the first time they are opened.
    let groupToken = req.groupToken;
    if (!groupToken && ['APPROVED', 'IN_PROGRESS', 'COMPLETED'].includes(req.status)) {
      groupToken = randomBytes(18).toString('base64url');
      await this.prisma.request.update({ where: { id }, data: { groupToken } });
    }
    // ID numbers are personal data — user, 12 ธ.ค. 2569: only HR (who keeps the records) sees them in full (ADMIN passes every role check);
    // everyone else, the host included, gets them masked. The birth date (typed by the host) stays visible to the people in the workflow.
    const fullId = hasRole(user, 'HR');
    const seeBirth = req.requesterId === user.id || hasRole(user, 'SECURITY', 'HR', 'SAFETY') || (!tracking && hasRole(user, 'APPROVER'));
    // Training codes let someone sit the quiz as that person: only the host (who sends them) and admin see them.
    const showCode = req.requesterId === user.id || hasRole(user, 'HR') || (req.selfSubmitted && hasRole(user, 'SAFETY'));
    const visitors = req.visitors.map(({ gateLogs: plateLogs, ...v }) => ({
      ...v,
      // the car the guard saw at ป้อม 1 when it is not the one on the request (user, 18 ธ.ค. 2569)
      cameWith: cameWith(v.vehiclePlate, plateLogs),
      ...(!fullId && { idCardNo: maskIdCard(v.idCardNo), idCardCopyId: null }),
      ...(!seeBirth && { birthDate: null }),
      trainingCode: showCode ? v.trainingCode : null,
      // A tracker follows the status only: no QR that opens a gate
      ...(tracking && { qrToken: null }),
    }));
    // อยู่เกินเวลา: exits at ป้อม 1 that were late, plus anyone still inside past the allowed time.
    const lateExits = await this.prisma.gateLog.findMany({
      where: { requestId: id, overtimeMin: { not: null } },
      orderBy: { loggedAt: 'desc' },
      select: { loggedAt: true, overtimeMin: true, visitor: { select: { fullName: true } } },
    });
    const stillIn = await this.prisma.requestVisitor.findMany({ where: { requestId: id, gateStatus: 'INSIDE' }, select: { fullName: true, gateLogs: entranceInLog } });
    const overtime = [
      ...stillIn
        .map((v) => ({ fullName: v.fullName, minutes: overMinutes(stayDeadline(v.gateLogs[0]?.loggedAt, req.visitDateTo, req.timeTo)), at: null as Date | null, inside: true }))
        .filter((o) => o.minutes > 0),
      ...lateExits.map((l) => ({ fullName: l.visitor.fullName, minutes: l.overtimeMin!, at: l.loggedAt as Date | null, inside: false })),
    ];
    // Every gate record: which gate, who scanned, and how far the phone was from that gate (พื้นที่ป้อม).
    const gateLogs = await this.prisma.gateLog.findMany({
      where: { requestId: id },
      orderBy: { loggedAt: 'asc' },
      select: {
        id: true, direction: true, loggedAt: true, gate: true, gateName: true, method: true, note: true, exitChecked: true, vehiclePlateChecked: true,
        geoChecked: true, geoDistanceM: true, geoAccuracyM: true,
        visitor: { select: { fullName: true } }, guard: { select: { fullName: true } },
      },
    });
    const over = await pastOverstays(this.prisma, req.vehicles.map((c) => c.plate), [req.applicantOrg], id);
    const factoryRepeat = { plates: req.vehicles.filter((c) => over.byPlate.get(plateKeyOf(c.plate))).map((c) => ({ plate: c.plate, count: over.byPlate.get(plateKeyOf(c.plate))! })), org: over.byOrg.get(orgKeyOf(req.applicantOrg)) ?? 0 };
    // ประวัติพฤติกรรมที่ HR บันทึก: staff in the workflow see who has notes and what kind (user, 14 ธ.ค. 2569).
    const behavior = hasRole(user, 'HR', 'SAFETY', 'SECURITY') || (!tracking && hasRole(user, 'APPROVER'))
      ? (await behaviorFor(this.prisma, req.visitors)).map((h, i) => ({ visitorId: req.visitors[i].id, fullName: req.visitors[i].fullName, ...h })).filter((h) => h.count > 0)
      : [];
    return { ...req, ...(tracking && { vehicles: req.vehicles.map((c) => ({ ...c, passToken: null })) }), groupToken: tracking ? null : groupToken, visitors, pendingApprovers, canApprove, overtime, gateLogs, factoryRepeat, behavior };
  }

  async create(user: AuthUser, dto: RequestDto) {
    this.validate(dto);
    const types = await this.resolveTypes(dto);
    await this.checkIdCardCopies(user, dto);
    return this.prisma.$transaction(async (tx) => {
      const requestNo = await this.nextRequestNo(tx);
      const req = await tx.request.create({
        data: {
          ...this.fields(dto, types[0]),
          requestNo,
          requesterId: user.id,
          departmentId: user.departmentId,
          areas: { create: dto.areaIds.map((areaId) => ({ areaId })) },
        },
      });
      // The party's link stays their training link, with the same 6-digit codes (user, 21 ธ.ค. 2569).
      const invite = dto.inviteId ? await tx.visitorInvite.findFirst({ where: { id: dto.inviteId, hostId: user.id, status: 'SUBMITTED' } }) : null;
      if (invite) await tx.request.update({ where: { id: req.id }, data: { trainingLinkToken: invite.token, trainingLinkAt: new Date() } });
      await this.saveCarsAndVisitors(tx, req.id, dto, types, invite ? inviteVisitors(invite) : []);
      await tx.requestAction.create({
        data: { requestId: req.id, step: 'REQUESTER', action: 'CREATE', toStatus: 'DRAFT', actorId: user.id, ...(dto.inviteId && { comment: 'ผู้มาเยือนกรอกข้อมูลเองผ่านลิงก์ พนักงานรับข้อมูลแล้ว' }) },
      });
      // The party's link is done: one link makes one request, and what they typed now lives on the request only.
      if (dto.inviteId) {
        const used = await tx.visitorInvite.updateMany({ where: { id: dto.inviteId, hostId: user.id, status: 'SUBMITTED' }, data: { status: 'USED', requestId: req.id, data: Prisma.DbNull, message: null } });
        if (!used.count) throw new BadRequestException('ข้อมูลจากลิงก์นี้ถูกรับไปแล้ว หรือสถานะเปลี่ยนไปแล้ว');
      }
      return req;
    });
  }

  /**
   * ยื่นเองที่ป้อม (user, 18 ธ.ค. 2569): saved straight as APPROVED with its QR — no host, no manager, no HR. ป้อม 1 lets the
   * people in after the guard records their card; ป้อม 2 waits for จป. and each person's training like any factory-zone request.
   * `requesterId` is the system account "บุคคลภายนอก (ยื่นเองที่ป้อม)" (see self.ts). Called only by SelfService.
   */
  async createSelf(systemUserId: number, dto: RequestDto) {
    const types = await this.resolveTypes(dto);
    return this.prisma.$transaction(async (tx) => {
      const requestNo = await this.nextRequestNo(tx);
      const token = () => randomBytes(18).toString('base64url');
      const req = await tx.request.create({
        data: {
          ...this.fields(dto, types[0]),
          requestNo,
          requesterId: systemUserId,
          departmentId: null,
          status: 'APPROVED',
          submittedAt: new Date(),
          approvedAt: new Date(),
          groupToken: token(),
          trainingLinkToken: token(),
          trainingLinkAt: new Date(),
          selfSubmitted: true,
          selfToken: token(),
        },
      });
      await this.saveCarsAndVisitors(tx, req.id, dto, types, []);
      // QR per person and per car, like HR's approval (WorkflowService.issuePasses)
      for (const v of await tx.requestVisitor.findMany({ where: { requestId: req.id }, select: { id: true } })) {
        await tx.requestVisitor.update({ where: { id: v.id }, data: { qrToken: token() } });
      }
      for (const c of await tx.requestVehicle.findMany({ where: { requestId: req.id }, select: { id: true } })) {
        await tx.requestVehicle.update({ where: { id: c.id }, data: { passToken: token() } });
      }
      const fresh = await tx.request.findUniqueOrThrow({ where: { id: req.id } });
      const safetyState = await this.workflow.safetyNeed(tx, fresh);
      await tx.request.update({ where: { id: req.id }, data: { safetyState } });
      await tx.requestAction.create({
        data: { requestId: req.id, step: 'REQUESTER', action: 'SUBMIT', fromStatus: 'DRAFT', toStatus: 'APPROVED', actorId: systemUserId, comment: 'บุคคลภายนอกยื่นเองที่ป้อม — ได้ QR ทันที (ไม่ผ่านผู้จัดการฝ่ายและ HR)' },
      });
      return { ...fresh, safetyState };
    });
  }

  async update(user: AuthUser, id: number, dto: RequestDto) {
    this.validate(dto);
    const types = await this.resolveTypes(dto);
    await this.ownedEditable(user, id);
    await this.checkIdCardCopies(user, dto, id);
    return this.prisma.$transaction(async (tx) => {
      // Keep each person's training code when the form is edited (rows are recreated), matched by name + birth date.
      const old = await tx.requestVisitor.findMany({ where: { requestId: id }, select: { fullName: true, birthDate: true, idCardNo: true, trainingCode: true } });
      await tx.requestVisitor.deleteMany({ where: { requestId: id } });
      await tx.requestVehicle.deleteMany({ where: { requestId: id } });
      await tx.requestArea.deleteMany({ where: { requestId: id } });
      const req = await tx.request.update({
        where: { id },
        data: {
          ...this.fields(dto, types[0]),
          areas: { create: dto.areaIds.map((areaId) => ({ areaId })) },
        },
      });
      await this.saveCarsAndVisitors(tx, id, dto, types, old);
      return req;
    });
  }

  /** Only an employee can bring outsiders in; submitting records them as the responsible host. */
  async submit(user: AuthUser, id: number, hostConfirmed: boolean) {
    if (!hostConfirmed) throw new BadRequestException('กรุณารับรองว่าคุณเป็นผู้พาบุคคลภายนอกเข้าพื้นที่');
    const req = await this.ownedEditable(user, id);
    await this.assertComplete(id);
    // Visitors must have passed the chosen safety training (checked here, not only in the browser).
    await this.training.assertTrained(id, user.id);
    if (req.visitDateFrom.toISOString().slice(0, 10) < todayBkk()) {
      throw new BadRequestException('วันที่เข้าพื้นที่ผ่านไปแล้ว กรุณาแก้ไขวันที่ก่อนส่ง');
    }
    if (req.hasAttachment && !(await this.prisma.requestAttachment.count({ where: { requestId: id } }))) {
      throw new BadRequestException('ระบุว่ามีเอกสารแนบ กรุณาแนบไฟล์ก่อนส่งคำขอ');
    }
    const resubmit = req.status === 'RETURNED';
    await this.prisma.$transaction([
      this.prisma.request.update({ where: { id }, data: { status: 'PENDING_APPROVAL', submittedAt: new Date() } }),
      this.prisma.requestAction.create({
        data: {
          requestId: id,
          step: 'REQUESTER',
          action: resubmit ? 'RESUBMIT' : 'SUBMIT',
          fromStatus: req.status,
          toStatus: 'PENDING_APPROVAL',
          actorId: user.id,
          comment: `${user.fullName} รับรองเป็นผู้พาเข้าและรับผิดชอบบุคคลภายนอก`,
        },
      }),
    ]);
    // Step 2 is the manager of the ฝ่าย the visitors will work in.
    const waiting = await this.workflow.routeToApprovers(req);
    await this.notify.toUsers([req.requesterId], {
      requestId: id,
      type: 'PROGRESS',
      title: `${resubmit ? 'ส่งคำขออีกครั้ง' : 'ส่งคำขอ'} ${req.requestNo} แล้ว`,
      message: waiting,
    });
    await this.workflow.track(req, 'PROGRESS', resubmit ? 'ส่งเข้ามาอีกครั้ง' : 'ส่งเข้ามาใหม่', `${req.visitorCount} คน · ${waiting}`);
    await this.warnRepeatOverstay(id);
    await this.warnBehavior(id);
  }

  /** Counts only (no categories) — the host learns that HR has notes, not what they say. */
  async historyCheck(people: { fullName: string; birthDate: string }[]) {
    const hits = await behaviorFor(this.prisma, people.map((p) => ({ fullName: p.fullName, birthDate: p.birthDate, idCardNo: null })));
    return hits.map((h) => h.count);
  }

  /** On submit: tell every HR user which visitors have behaviour notes. */
  private async warnBehavior(id: number) {
    const req = await this.prisma.request.findUniqueOrThrow({ where: { id }, select: { requestNo: true, applicantOrg: true, visitors: { select: { fullName: true, birthDate: true, idCardNo: true } } } });
    const hits = await behaviorFor(this.prisma, req.visitors);
    const named = req.visitors.map((v, i) => ({ v, h: hits[i] })).filter((x) => x.h.count > 0);
    if (!named.length) return;
    await this.notify.toRole('HR', {
      requestId: id,
      type: 'PERSON_HISTORY',
      title: `คำขอ ${req.requestNo}: มีผู้เข้าพื้นที่ที่มีประวัติพฤติกรรม`,
      message: `${req.applicantOrg} — ${named.map((x) => `${x.v.fullName} (${behaviorText(x.h)})`).join(' · ')}`,
    });
  }

  /** ทำผิดซ้ำ: a car or company that stayed over 60 minutes in the factory zone before is coming again → tell ธุรการ (user, 14 ธ.ค. 2569). */
  private async warnRepeatOverstay(id: number) {
    const req = await this.prisma.request.findUniqueOrThrow({ where: { id }, select: { requestNo: true, applicantOrg: true, vehicles: { select: { plate: true } } } });
    const past = await pastOverstays(this.prisma, req.vehicles.map((c) => c.plate), [req.applicantOrg], id);
    const plates = req.vehicles.filter((c) => past.byPlate.get(plateKeyOf(c.plate))).map((c) => `${c.plate} (${past.byPlate.get(plateKeyOf(c.plate))} ครั้ง)`);
    const org = past.byOrg.get(orgKeyOf(req.applicantOrg)) ?? 0;
    if (!plates.length && !org) return;
    await this.notify.toRole('CLERK', {
      requestId: id,
      type: 'FACTORY_REPEAT',
      title: `คำขอ ${req.requestNo}: เคยอยู่โซนโรงงานเกิน 60 นาที`,
      message: [plates.length && `รถ ${plates.join(', ')}`, org && `บริษัท ${req.applicantOrg} เคยเกิน ${org} ครั้ง`].filter(Boolean).join(' · '),
    });
  }

  /** Drafts may be incomplete; a request can only be submitted once every required field is filled. */
  private async assertComplete(id: number) {
    const r = await this.prisma.request.findUniqueOrThrow({ where: { id }, include: { visitors: { include: { visitorType: true } }, visitorType: true, areas: true } });
    const missing: string[] = [];
    if (!r.applicantName.trim()) missing.push('ชื่อผู้ขออนุญาต');
    if (!r.applicantOrg.trim()) missing.push('ชื่อหน่วยงาน/บริษัท');
    if (!r.applicantAddress?.trim()) missing.push('ที่อยู่');
    if (!r.applicantPhone?.trim()) missing.push('เบอร์ติดต่อ');
    if (!r.purpose.trim()) missing.push('วัตถุประสงค์');
    if (!r.approvalDepartmentId) missing.push('หน่วยงานต้นสังกัดของผู้ขออนุญาต');
    if (!r.areas.length && !r.areaOther) missing.push('พื้นที่ที่จะเข้า');
    // Zone per car, or per person for those without a car (user, 14 ธ.ค. 2569); older rows fall back to the request's zone.
    if (!r.visitors.length ? r.factoryAccess === null : r.visitors.some((v) => (v.factoryAccess ?? r.factoryAccess) === null)) missing.push('โซนที่จะเข้าของรถทุกคัน / ของคนที่ไม่ได้นำรถมา');
    if (!r.visitors.length) missing.push('รายชื่อผู้เข้าพื้นที่');
    else if (r.visitors.some((v) => !v.position?.trim())) missing.push('ตำแหน่งของผู้เข้าพื้นที่ทุกคน');
    if (r.visitors.some((v) => !v.visitorTypeId || (v.visitorType?.requiresOtherText && !v.visitorTypeOther))) missing.push('ประเภทบุคคลภายนอกของผู้เข้าพื้นที่ทุกคน');
    // Birth date (12 ธ.ค. 2569) only for the types that ask for it: contractors and deliveries, not the 4 visitor groups (user, 16 ธ.ค. 2569).
    // The ID number is taken by the guard at ป้อม 1 for everyone.
    const noBirth = r.visitors.filter((v) => !v.birthDate && (v.visitorType ?? r.visitorType).requiresBirthDate);
    if (noBirth.length) missing.push(`วันเกิดของ ${noBirth.map((v) => v.fullName).join(', ')}`);
    // หัวหน้าคณะ takes the quiz like everyone else, so they must be in the visitor list (user, 12 ธ.ค. 2569).
    if (r.applicantName.trim() && r.visitors.length && !r.visitors.some((v) => nameKey(v.fullName) === nameKey(r.applicantName))) missing.push('หัวหน้าคณะ (ชื่อผู้ขออนุญาต) ในรายชื่อผู้เข้าพื้นที่');
    if (missing.length) throw new BadRequestException(`กรอกข้อมูลไม่ครบ: ${missing.join(', ')}`);
  }

  async cancel(user: AuthUser, id: number, reason: string) {
    const req = await this.prisma.request.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    // จป. may cancel a repeat of a driver's own submission at ป้อม 1 (user, 23 ธ.ค. 2569)
    const safetySelf = req.selfSubmitted && hasRole(user, 'SAFETY');
    if (req.requesterId !== user.id && !hasRole(user, 'HR') && !safetySelf) throw new ForbiddenException('คุณไม่มีสิทธิ์ยกเลิกคำขอนี้');
    if (!CANCELLABLE.includes(req.status)) throw new BadRequestException('คำขอนี้ยกเลิกไม่ได้แล้ว');
    await this.prisma.$transaction([
      this.prisma.request.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: reason } }),
      this.prisma.requestAction.create({
        data: {
          requestId: id,
          step: req.requesterId === user.id ? 'REQUESTER' : hasRole(user, 'HR') ? 'HR' : 'SAFETY',
          action: 'CANCEL',
          fromStatus: req.status,
          toStatus: 'CANCELLED',
          actorId: user.id,
          comment: reason,
        },
      }),
    ]);
    if (req.requesterId !== user.id) {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'CANCELLED',
        title: `คำขอ ${req.requestNo} ถูกยกเลิก`,
        message: reason,
      });
    }
    // A draft was never shown to them
    if (req.status !== 'DRAFT') await this.workflow.track(req, 'CANCELLED', 'ถูกยกเลิก', reason);
  }

  async addAttachment(user: AuthUser, id: number, file: Express.Multer.File, meta: AttachmentMetaDto) {
    if (!file) throw new BadRequestException('กรุณาเลือกไฟล์');
    try {
      await this.ownedEditable(user, id);
    } catch (e) {
      await unlink(file.path).catch(() => undefined);
      throw e;
    }
    return this.prisma.requestAttachment.create({
      data: {
        requestId: id,
        docSubject: meta.docSubject || null,
        docNo: meta.docNo || null,
        docDate: meta.docDate ? parseDateOnly(meta.docDate) : null,
        fileName: originalName(file),
        filePath: file.filename,
        mimeType: file.mimetype,
        fileSize: file.size,
        uploadedBy: user.id,
      },
    });
  }

  async removeAttachment(user: AuthUser, id: number, attachmentId: number) {
    await this.ownedEditable(user, id);
    const att = await this.prisma.requestAttachment.findFirst({ where: { id: attachmentId, requestId: id } });
    if (!att) throw new NotFoundException('ไม่พบไฟล์แนบ');
    await this.prisma.requestAttachment.delete({ where: { id: attachmentId } });
    await unlink(storedPath(att.filePath)).catch(() => undefined);
  }

  /**
   * Delete a request for good (test data, mistakes). ADMIN: any request. The person who made it: their own, as long as it is
   * not approved and nobody has been through a gate (user, 16 ธ.ค. 2569). Everything hanging off it goes with it
   * (visitors, gate logs/issues, notifications, actions — cascades); its files in uploads/ are removed too, and ID card
   * copies no other request uses. The request number is not reused. Written to the audit log.
   */
  async remove(user: AuthUser, id: number) {
    const isAdmin = user.roles.includes('ADMIN');
    const req = await this.prisma.request.findUnique({
      where: { id },
      select: {
        requesterId: true,
        requestNo: true,
        status: true,
        applicantOrg: true,
        attachments: { select: { filePath: true } },
        gateIssues: { select: { photo: true } },
        visitors: { select: { idCardCopyId: true } },
      },
    });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (!isAdmin && req.requesterId !== user.id) throw new ForbiddenException('ลบได้เฉพาะคำขอของตัวเอง');
    const copyIds = [...new Set(req.visitors.map((v) => v.idCardCopyId).filter((x): x is number => !!x))];
    const files = [...req.attachments.map((a) => a.filePath), ...req.gateIssues.map((g) => g.photo).filter((p): p is string => !!p)];
    await this.prisma.$transaction(async (tx) => {
      if (!isAdmin) {
        // Locked and re-read, so a request approved or scanned in at this very moment is not deleted.
        await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id} FOR UPDATE`;
        const now = await tx.request.findUnique({ where: { id }, select: { status: true, _count: { select: { gateLogs: true, gateIssues: true } } } });
        if (!now) throw new NotFoundException('ไม่พบคำขอ');
        if (now._count.gateLogs || now._count.gateIssues) throw new BadRequestException('คำขอนี้มีบันทึกเข้า-ออกที่ป้อมแล้ว ลบเองไม่ได้ กรุณาติดต่อผู้ดูแลระบบ');
        if (now.status === 'APPROVED') throw new BadRequestException('คำขอนี้อนุมัติแล้ว กรุณากด “ยกเลิกคำขอ” ก่อน แล้วจึงลบได้');
        if (!OWNER_DELETABLE.includes(now.status)) throw new BadRequestException('คำขอสถานะนี้ลบเองไม่ได้ กรุณาติดต่อผู้ดูแลระบบ');
      }
      await tx.request.delete({ where: { id } });
      // Copies left with no visitor row (only this request used them) are deleted with their files.
      const orphans = await tx.idCardCopy.findMany({ where: { id: { in: copyIds }, visitors: { none: {} } }, select: { id: true, filePath: true } });
      if (orphans.length) await tx.idCardCopy.deleteMany({ where: { id: { in: orphans.map((o) => o.id) } } });
      files.push(...orphans.map((o) => o.filePath));
      await tx.auditLog.create({
        data: {
          userId: user.id,
          entity: 'request',
          entityId: String(id),
          action: 'DELETE',
          oldData: { requestNo: req.requestNo, status: req.status, applicantOrg: req.applicantOrg },
        },
      });
    });
    await Promise.all(files.map((f) => unlink(storedPath(f)).catch(() => undefined)));
  }

  async attachmentFile(user: AuthUser, id: number, attachmentId: number) {
    await this.get(user, id);
    const att = await this.prisma.requestAttachment.findFirst({ where: { id: attachmentId, requestId: id } });
    if (!att) throw new NotFoundException('ไม่พบไฟล์แนบ');
    return { ...att, absolutePath: storedPath(att.filePath) };
  }

  /**
   * More people came than were on the approved request (user, 14 ธ.ค. 2569): the host adds them on the visit day(s).
   * No new approval — HR is notified (name, age, position). ป้อม 1 lets them in like everyone else; ป้อม 2 asks for their training
   * (user, 16 ธ.ค. 2569), and for จป. when this is the first person of the request who goes into the factory zone.
   * Without a training set that is on, nobody can be added.
   */
  async addVisitor(user: AuthUser, id: number, dto: AddVisitorDto) {
    const fullName = dto.fullName.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!fullName) throw new BadRequestException('กรุณากรอกชื่อ-สกุล');
    const today = todayBkk();
    if (dto.birthDate && (dto.birthDate > today || dto.birthDate < '1900-01-01' || isNaN(parseDateOnly(dto.birthDate).getTime()))) throw new BadRequestException('วันเกิดไม่ถูกต้อง');
    const resolve = await typeResolver(this.prisma);
    const row = await this.prisma.$transaction(async (tx) => {
      // Lock the request so two adds at once can't take the same seq / training code.
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id} FOR UPDATE`;
      const req = await tx.request.findUnique({ where: { id }, include: { visitors: { orderBy: { seq: 'asc' } } } });
      if (!req) throw new NotFoundException('ไม่พบคำขอ');
      // HR may add on the host's behalf (user, 15 ธ.ค. 2569 — e.g. the host is away); ADMIN passes every role check.
      if (req.requesterId !== user.id && !hasRole(user, 'HR')) throw new ForbiddenException('เพิ่มผู้เข้าพื้นที่ได้เฉพาะพนักงานผู้พาเข้าของคำขอนี้ หรือ HR');
      if (!['APPROVED', 'IN_PROGRESS'].includes(req.status)) throw new BadRequestException('เพิ่มคนหน้างานได้เฉพาะคำขอที่อนุมัติแล้ว (ยังไม่ปิดงาน)');
      if (today > dateOnly(req.visitDateTo)) throw new BadRequestException('เลยวันที่ขอเข้าพื้นที่แล้ว เพิ่มคนไม่ได้');
      // No type sent = same as the head of the party.
      const type = resolve(dto.visitorTypeId ? dto : (req.visitors[0]?.visitorTypeId ? req.visitors[0] : req));
      const active = await tx.trainingSet.findMany({ where: { isActive: true }, select: { id: true } });
      const on = (setId: number | null) => !!setId && active.some((s) => s.id === setId);
      if (!req.visitors.some((v) => on(v.trainingSetId))) throw new BadRequestException('คำขอนี้ไม่มีชุดอบรมความปลอดภัย จึงเพิ่มคนหน้างานไม่ได้ — กรุณายื่นคำขอใหม่');
      if (!on(type.trainingSetId)) throw new BadRequestException('ประเภทบุคคลที่เลือกไม่มีชุดอบรมที่เปิดใช้ จึงเพิ่มคนหน้างานไม่ได้ — กรุณายื่นคำขอใหม่');
      if (type.requiresBirthDate && !dto.birthDate) throw new BadRequestException('กรุณาระบุวันเกิด');
      const birthDate = dto.birthDate ? parseDateOnly(dto.birthDate) : null;
      const key = personKey({ fullName, birthDate });
      if (req.visitors.some((v) => personKey(v) === key)) throw new BadRequestException(`${fullName} อยู่ในรายชื่อของคำขอนี้แล้ว`);
      const taken = new Set(req.visitors.map((v) => v.trainingCode).filter((x): x is string => !!x));
      // Car: an existing one of this request (rider takes its zone), or a new car with its own pass; no car = own zone.
      const plate = dto.vehiclePlate?.trim() || null;
      const pk = (p: string) => p.replace(/\s+/g, '').toLowerCase();
      let car = plate ? await tx.requestVehicle.findFirst({ where: { requestId: id, plate: { equals: plate, mode: 'insensitive' } } }) : null;
      if (plate && !car) car = (await tx.requestVehicle.findMany({ where: { requestId: id } })).find((c) => pk(c.plate) === pk(plate)) ?? null;
      if (!car && typeof dto.factoryAccess !== 'boolean') throw new BadRequestException(plate ? 'รถคันใหม่ — กรุณาเลือกโซนของรถคันนี้' : 'กรุณาเลือกโซนที่จะเข้า');
      if (plate && !car) {
        const seqCar = Math.max(0, ...(await tx.requestVehicle.findMany({ where: { requestId: id }, select: { seq: true } })).map((c) => c.seq)) + 1;
        car = await tx.requestVehicle.create({ data: { requestId: id, seq: seqCar, plate, factoryAccess: dto.factoryAccess!, passToken: randomBytes(18).toString('base64url'), addedLateAt: new Date() } });
      }
      const zone = car ? (car.factoryAccess ?? req.factoryAccess ?? false) : dto.factoryAccess!;
      const v = await tx.requestVisitor.create({
        data: {
          requestId: id,
          seq: Math.max(0, ...req.visitors.map((x) => x.seq)) + 1,
          fullName,
          position: dto.position?.trim() || null,
          vehiclePlate: car?.plate ?? null,
          vehicleId: car?.id ?? null,
          factoryAccess: zone,
          birthDate,
          age: dto.birthDate ? ageFrom(dto.birthDate, today) : null,
          visitorTypeId: type.visitorTypeId,
          visitorTypeOther: type.visitorTypeOther,
          trainingSetId: type.trainingSetId,
          trainingCode: newTrainingCode(taken),
          qrToken: randomBytes(18).toString('base64url'),
          addedLateAt: new Date(),
          addedLateById: user.id,
        },
      });
      // An office-only request never went to จป.; its first factory-zone person sends it there.
      const officeOnly = !req.visitors.some((x) => x.factoryAccess ?? req.factoryAccess);
      const toSafety = zone && officeOnly && !req.safetyState && (await safetyStepOn(this.prisma));
      await tx.request.update({ where: { id }, data: { visitorCount: req.visitors.length + 1, ...(toSafety && { safetyState: 'WAIT' as const }), ...(zone && !req.factoryAccess && { factoryAccess: true }) } });
      await tx.auditLog.create({
        data: { userId: user.id, entity: 'request', entityId: String(id), action: 'ADD_VISITOR', newData: { visitorId: v.id, fullName, position: v.position, age: v.age } },
      });
      return { v, req, toSafety };
    });
    const { v, req, toSafety } = row;
    if (toSafety) await this.workflow.notifySafety(req);
    const gateNote = v.factoryAccess ? 'ต้องอบรมผ่านก่อนเข้าป้อม 2' : 'เข้าป้อม 1 ได้เลย';
    await this.notify.toRole('HR', {
      requestId: id,
      type: 'VISITOR_ADDED',
      title: `มีผู้เข้าพื้นที่เพิ่มหน้างาน · ${req.requestNo}`,
      message: `${user.fullName} เพิ่ม ${v.fullName} (${[v.age != null && `อายุ ${v.age} ปี`, v.position, v.vehiclePlate && `รถ ${v.vehiclePlate}`, v.factoryAccess ? 'โซนโรงงาน' : 'โซนออฟฟิศ'].filter(Boolean).join(' · ')}) เข้าคณะ ${req.applicantOrg} — ${gateNote}`,
    });
    if (req.requesterId !== user.id) {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'VISITOR_ADDED',
        title: `${user.fullName} เพิ่มผู้เข้าพื้นที่ในคำขอ ${req.requestNo}`,
        message: `เพิ่ม ${v.fullName} เข้าคณะ ${req.applicantOrg} — ${gateNote}`,
      });
    }
    return { id: v.id, fullName: v.fullName, trainingCode: v.trainingCode };
  }

  /**
   * ขยายวัน/เวลา (user, 22 ธ.ค. 2569): the host (or HR) moves the last day and/or the daily hours. No approval, no limit;
   * a closed request (เสร็จสิ้น / หมดอายุ) opens again with the same QR. HR, the approving manager and the trackers are told.
   */
  async extend(user: AuthUser, id: number, dto: ExtendDto) {
    const today = todayBkk();
    const th = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return `${dd}/${m}/${y + 543}`; };
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id} FOR UPDATE`;
      const req = await tx.request.findUnique({ where: { id } });
      if (!req) throw new NotFoundException('ไม่พบคำขอ');
      if (req.requesterId !== user.id && !hasRole(user, 'HR')) throw new ForbiddenException('ขยายวัน/เวลาได้เฉพาะพนักงานผู้พาเข้าของคำขอนี้ หรือ HR');
      if (req.selfSubmitted) throw new BadRequestException('คำขอที่ยื่นเองที่ป้อมขยายไม่ได้ — กรุณายื่นใหม่');
      if (!['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'].includes(req.status)) throw new BadRequestException('ขยายได้เฉพาะคำขอที่อนุมัติแล้ว');
      const oldTo = dateOnly(req.visitDateTo);
      if (isNaN(parseDateOnly(dto.visitDateTo).getTime())) throw new BadRequestException('วันที่ไม่ถูกต้อง');
      if (dto.visitDateTo < oldTo) throw new BadRequestException('วันสิ้นสุดใหม่ต้องไม่ก่อนวันสิ้นสุดเดิม');
      if (dto.visitDateTo < today) throw new BadRequestException('วันสิ้นสุดใหม่ต้องไม่ก่อนวันนี้');
      if (dto.timeTo <= dto.timeFrom) throw new BadRequestException('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
      if (dto.visitDateTo === oldTo && dto.timeFrom === req.timeFrom && dto.timeTo === req.timeTo) throw new BadRequestException('วันและเวลาเหมือนเดิม — ยังไม่ได้เปลี่ยนอะไร');
      // A closed request opens again: someone came before → กำลังเข้าพื้นที่, nobody came → อนุมัติแล้ว.
      const came = await tx.gateLog.count({ where: { visitor: { requestId: id } } });
      const to: RequestStatus = ['COMPLETED', 'EXPIRED'].includes(req.status) ? (came ? 'IN_PROGRESS' : 'APPROVED') : req.status;
      const was = `${th(oldTo)} ${req.timeFrom}-${req.timeTo} น.`;
      const now = `${th(dto.visitDateTo)} ${dto.timeFrom}-${dto.timeTo} น.`;
      const reason = dto.reason?.trim() || null;
      await this.workflow.transition(tx, req, {
        to, step: 'REQUESTER', action: 'EXTEND', actorId: user.id,
        comment: `ขยายถึง ${now} (เดิม ${was})${reason ? ` · ${reason}` : ''}`,
        data: { visitDateTo: parseDateOnly(dto.visitDateTo), timeFrom: dto.timeFrom, timeTo: dto.timeTo },
      });
      // Passes that last "until the last day of the visit" follow the new last day, or ป้อม 2 would refuse
      // the visitors on the added days (user, 22 ธ.ค. 2569). Only ever lengthened here.
      const newEnd = parseDateOnly(dto.visitDateTo);
      const visitEndSets = await tx.trainingSet.findMany({ where: { validUntilVisitEnd: true }, select: { id: true } });
      if (visitEndSets.length) {
        await tx.trainingAttempt.updateMany({
          where: { requestId: id, passed: true, setId: { in: visitEndSets.map((s) => s.id) }, expiresAt: { lt: newEnd } },
          data: { expiresAt: newEnd },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: user.id, entity: 'request', entityId: String(id), action: 'EXTEND',
          oldData: { visitDateTo: oldTo, timeFrom: req.timeFrom, timeTo: req.timeTo, status: req.status },
          newData: { visitDateTo: dto.visitDateTo, timeFrom: dto.timeFrom, timeTo: dto.timeTo, status: to, reason },
        },
      });
      return { req, now, was, reason, to };
    });
    const { req, now, was, reason } = out;
    const title = `ขยายวัน/เวลาเข้าพื้นที่ · ${req.requestNo}`;
    const message = `${user.fullName} ขยายถึง ${now} (เดิม ${was}) — ${req.applicantOrg}${reason ? ` · ${reason}` : ''}`;
    await this.notify.toRole('HR', { requestId: id, type: 'EXTENDED', title, message });
    const others = [...new Set([req.approverId, req.requesterId])].filter((x): x is number => !!x && x !== user.id);
    if (others.length) await this.notify.toUsers(others, { requestId: id, type: 'EXTENDED', title, message });
    await this.workflow.track(req, 'EXTENDED', 'ขยายวัน/เวลาเข้าพื้นที่', `ขยายถึง ${now} (เดิม ${was})`);
    return { status: out.to };
  }

  private async ownedEditable(user: AuthUser, id: number) {
    const req = await this.prisma.request.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.requesterId !== user.id) throw new ForbiddenException('แก้ไขได้เฉพาะคำขอของตัวเอง');
    if (!EDITABLE.includes(req.status)) throw new BadRequestException('คำขออยู่ระหว่างพิจารณา แก้ไขไม่ได้');
    return req;
  }

  private validate(dto: RequestDto) {
    if (dto.visitDateTo < dto.visitDateFrom) throw new BadRequestException('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
    if (dto.visitDateFrom === dto.visitDateTo && dto.timeTo <= dto.timeFrom) {
      throw new BadRequestException('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
    }
    if (dto.photoRequested && !dto.photoReason?.trim()) throw new BadRequestException('กรุณาระบุเหตุผลที่ขอถ่ายภาพ');
    const today = todayBkk();
    const badBirth = dto.visitors.find((v) => v.birthDate && (v.birthDate > today || v.birthDate < '1900-01-01' || isNaN(parseDateOnly(v.birthDate).getTime())));
    if (badBirth) throw new BadRequestException(`วันเกิดของ "${badBirth.fullName}" ไม่ถูกต้อง`);
    const badId = dto.visitors.find((v) => v.idCardNo?.trim() && !validIdCard(v.idCardNo));
    if (badId) throw new BadRequestException(`เลขบัตรประชาชนของ "${badId.fullName}" ไม่ถูกต้อง (13 หลัก หรือเลขพาสปอร์ตของชาวต่างชาติ)`);
  }

  /** Each person's type + training set (a form from before 16 ธ.ค. 2569 sends them for the whole request only). */
  private async resolveTypes(dto: RequestDto): Promise<ResolvedType[]> {
    const resolve = await typeResolver(this.prisma);
    if (!dto.visitors.length) return [resolve(dto)];
    return dto.visitors.map((v) => resolve(v.visitorTypeId === undefined ? dto : v));
  }

  /** `head` = person 1's type: kept on the request for the FM form (one tick, as before), lists and reports. */
  private fields(dto: RequestDto, head: ResolvedType) {
    return {
      applicantName: dto.applicantName.trim(),
      applicantOrg: dto.applicantOrg.trim(),
      applicantAddress: dto.applicantAddress?.trim() || null,
      applicantPhone: dto.applicantPhone?.trim() || null,
      visitDateFrom: parseDateOnly(dto.visitDateFrom),
      visitDateTo: parseDateOnly(dto.visitDateTo),
      timeFrom: dto.timeFrom,
      timeTo: dto.timeTo,
      visitorCount: dto.visitors.length,
      hasAttachment: dto.hasAttachment,
      purpose: dto.purpose.trim(),
      photoRequested: dto.photoRequested,
      photoReason: dto.photoRequested ? dto.photoReason?.trim() || null : null,
      visitorTypeId: head.visitorTypeId ?? dto.visitorTypeId,
      approvalDepartmentId: dto.approvalDepartmentId || null, // 0 = not chosen yet (draft)
      visitorTypeOther: head.visitorTypeId ? head.visitorTypeOther : dto.visitorTypeOther?.trim() || null,
      areaOther: dto.areaOther?.trim() || null,
      factoryAccess: dto.factoryAccess ?? null,
      trainingSetId: head.trainingSetId,
    };
  }

  /**
   * Cars first (one row per plate, with its zone), then visitors linked to the car they ride in. A rider's zone is the car's;
   * someone without a car has their own. Request.factoryAccess = "someone goes into the factory zone" (null while any zone is missing),
   * kept for the FM form, the assess page and older screens.
   */
  private async saveCarsAndVisitors(tx: Prisma.TransactionClient, requestId: number, dto: RequestDto, types: ResolvedType[], old: Parameters<RequestsService['visitors']>[1]) {
    const pk = (p: string) => p.replace(/\s+/g, '').toLowerCase();
    const cars = new Map<string, { plate: string; factoryAccess: boolean | null }>();
    for (const c of dto.vehicles ?? []) if (c.plate.trim() && !cars.has(pk(c.plate))) cars.set(pk(c.plate), { plate: c.plate.trim(), factoryAccess: c.factoryAccess ?? null });
    for (const v of dto.visitors) {
      const p = v.vehiclePlate?.trim();
      if (p && !cars.has(pk(p))) cars.set(pk(p), { plate: p, factoryAccess: dto.vehicles ? (v.factoryAccess ?? null) : (dto.factoryAccess ?? null) });
    }
    const ids = new Map<string, { id: number; factoryAccess: boolean | null }>();
    let seq = 0;
    for (const [k, c] of cars) {
      const row = await tx.requestVehicle.create({ data: { requestId, seq: ++seq, plate: c.plate, factoryAccess: c.factoryAccess } });
      ids.set(k, { id: row.id, factoryAccess: c.factoryAccess });
    }
    const rows = this.visitors(dto, old).map((r, i) => {
      const car = r.vehiclePlate ? ids.get(pk(r.vehiclePlate)) : undefined;
      const own = dto.vehicles ? (dto.visitors[i].factoryAccess ?? null) : (dto.factoryAccess ?? null);
      const { visitorTypeId, visitorTypeOther, trainingSetId } = types[i];
      return { ...r, requestId, vehicleId: car?.id ?? null, factoryAccess: car ? car.factoryAccess : own, visitorTypeId, visitorTypeOther, trainingSetId };
    });
    if (rows.length) await tx.requestVisitor.createMany({ data: rows });
    const zones = rows.map((r) => r.factoryAccess);
    const factoryAccess = !rows.length ? (dto.factoryAccess ?? null) : zones.some((z) => z === null) ? null : zones.some((z) => z === true);
    await tx.request.update({ where: { id: requestId }, data: { factoryAccess } });
  }

  private visitors(dto: RequestDto, old: { fullName: string; birthDate: Date | null; idCardNo: string | null; trainingCode: string | null }[]) {
    const coded = old.filter((o) => o.trainingCode);
    const kept = new Map(coded.map((o) => [personKey(o), o.trainingCode!]));
    const taken = new Set<string>();
    const rows = dto.visitors.map((v, i) => {
      const birthDate = v.birthDate ? parseDateOnly(v.birthDate) : null;
      const row = {
        seq: i + 1,
        fullName: v.fullName.trim(),
        position: v.position?.trim() || null,
        vehiclePlate: v.vehiclePlate?.trim() || null,
        idCardNo: v.idCardNo?.trim() ? normalizeIdCard(v.idCardNo) : null,
        birthDate,
        age: v.birthDate ? ageFrom(v.birthDate, todayBkk()) : (v.age ?? null),
        idCardCopyId: v.idCardCopyId || null,
        trainingCode: null as string | null,
      };
      const code = kept.get(personKey(row));
      if (code && !taken.has(code)) { row.trainingCode = code; taken.add(code); }
      return row;
    });
    // Birth date added / removed with the person's type: same name on this request = same person, keep the code already sent.
    for (const r of rows) {
      if (r.trainingCode || !r.fullName) continue;
      const code = coded.find((o) => !taken.has(o.trainingCode!) && passKeys(o).some((k) => passKeys(r).includes(k)))?.trainingCode;
      if (code) { r.trainingCode = code; taken.add(code); }
    }
    // Everyone with a name gets a code the host sends them for the training link.
    for (const r of rows) if (!r.trainingCode && r.fullName) r.trainingCode = newTrainingCode(taken);
    return rows;
  }

  /** A form may only point at ID card copies its author uploaded, or ones already on this request (edits by the owner). */
  private async checkIdCardCopies(user: AuthUser, dto: RequestDto, requestId?: number) {
    const ids = [...new Set(dto.visitors.map((v) => v.idCardCopyId).filter((x): x is number => !!x))];
    if (!ids.length) return;
    const copies = await this.prisma.idCardCopy.findMany({
      where: { id: { in: ids } },
      select: { id: true, uploadedBy: true, visitors: { select: { requestId: true } } },
    });
    const ok = (id: number) => {
      const c = copies.find((x) => x.id === id);
      return !!c && (c.uploadedBy === user.id || (requestId != null && c.visitors.some((v) => v.requestId === requestId)));
    };
    if (ids.some((id) => !ok(id))) throw new BadRequestException('ไม่พบสำเนาบัตรที่แนบ กรุณาแนบใหม่');
  }

  async uploadIdCardCopy(user: AuthUser, file: Express.Multer.File) {
    if (!file) throw new BadRequestException('กรุณาเลือกรูปสำเนาบัตร');
    const copy = await this.prisma.idCardCopy.create({
      data: { filePath: file.filename, mimeType: file.mimetype, fileSize: file.size, uploadedBy: user.id },
    });
    // Reading is best effort: the copy is kept even if nothing could be read, and the employee types the fields.
    const read = await readIdCard(await readFile(file.path)).catch(() => null);
    return { id: copy.id, read };
  }

  /** Same people who may see the full ID number: the uploader / host, guards, HR, จป., department heads, admin. */
  async idCardCopyFile(user: AuthUser, copyId: number) {
    const c = await this.prisma.idCardCopy.findUnique({
      where: { id: copyId },
      include: { visitors: { select: { id: true, request: { select: { requesterId: true } } } } },
    });
    if (!c) throw new NotFoundException('ไม่พบสำเนาบัตร');
    const allowed =
      c.uploadedBy === user.id || hasRole(user, 'HR'); // ID card copies: HR only (+ the person who uploaded it), user 12 ธ.ค. 2569
    if (!allowed) throw new ForbiddenException('คุณไม่มีสิทธิ์ดูสำเนาบัตรนี้');
    if (c.uploadedBy !== user.id) {
      await this.prisma.auditLog
        .create({ data: { userId: user.id, entity: 'id_card_copy', entityId: String(c.id), action: 'VIEW' } })
        .catch(() => undefined);
    }
    return { mimeType: c.mimeType, absolutePath: storedPath(c.filePath) };
  }

  /** Running number per Buddhist year, e.g. 2569/0063. Row lock keeps it unique under concurrency. */
  private async nextRequestNo(tx: Prisma.TransactionClient) {
    const year = yearBe();
    await tx.$executeRaw`INSERT INTO request_no_sequences ("yearBe", "lastNo") VALUES (${year}, 0) ON CONFLICT DO NOTHING`;
    const [{ lastNo }] = await tx.$queryRaw<{ lastNo: number }[]>`
      UPDATE request_no_sequences SET "lastNo" = "lastNo" + 1 WHERE "yearBe" = ${year} RETURNING "lastNo"`;
    return `${year}/${String(lastNo).padStart(4, '0')}`;
  }
}
