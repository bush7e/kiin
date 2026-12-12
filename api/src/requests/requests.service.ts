import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RequestStatus } from '@prisma/client';
import { readFile, unlink } from 'node:fs/promises';
import { AuthUser, hasRole } from '../common/auth';
import { parseDateOnly, todayBkk, yearBe } from '../common/dates';
import { originalName, storedPath } from '../common/files';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications';
import { TrainingService } from '../training/training';
import { WorkflowService } from './workflow.service';
import { entranceInLog, overMinutes, stayDeadline } from '../gate/overtime';
import { AttachmentMetaDto, ListQuery, RequestDto } from './dto';
import { randomBytes } from 'node:crypto';
import { maskIdCard, normalizeIdCard, validIdCard } from '../common/idcard';
import { readIdCard } from '../common/idcard-ocr';
import { ageFrom, newTrainingCode, personKey, nameKey } from '../common/person-key';

const EDITABLE: RequestStatus[] = ['DRAFT', 'RETURNED'];
const CANCELLABLE: RequestStatus[] = ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR', 'APPROVED'];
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
  visitors: { orderBy: { seq: 'asc' } },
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
} satisfies Prisma.RequestInclude;

/** List page only: + training set and ID numbers to count passes (dropped again in withTraining — never sent). */
const requestListWithTraining = {
  ...requestListInclude,
  trainingSet: { select: { id: true, name: true } },
  visitors: { select: { idCardNo: true, fullName: true, birthDate: true } },
} satisfies Prisma.RequestInclude;

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
    private readonly workflow: WorkflowService,
  ) {}

  /** Staff who review requests may see every request; everyone else only their own. */
  canViewAll(user: AuthUser) {
    return hasRole(user, 'SAFETY', 'APPROVER', 'HR');
  }

  async list(user: AuthUser, q: ListQuery) {
    const mineOnly = q.scope === 'mine' || !this.canViewAll(user);
    const where: Prisma.RequestWhereInput = {
      ...(mineOnly && { requesterId: user.id }),
      ...(q.status && { status: { in: q.status.split(',') as RequestStatus[] } }),
      ...(!mineOnly && !q.status && { status: { not: 'DRAFT' } }),
      ...(q.approver === 'me' && !user.roles.includes('ADMIN') && { AND: [{ OR: [{ approverIds: { has: user.id } }, { approverIds: { isEmpty: true } }, { approverId: user.id }] }] }),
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
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.request.count({ where }),
      // How many people those requests bring in (e.g. "ธ.ค. 100 คน") — shown above the list.
      this.prisma.requestVisitor.count({ where: { request: where } }),
    ]);
    return { items: await this.withTraining(items), total, visitors, page, pageSize: PAGE_SIZE };
  }

  /**
   * Each request's safety-training standing for the lists (จป. queue): which test set and how many of its people hold a valid pass.
   * One query for the whole page; the ID numbers themselves are dropped from the response.
   */
  private async withTraining<T extends { trainingSet: { id: number; name: string } | null; visitors: { idCardNo: string | null; fullName: string; birthDate: Date | null }[]; visitorCount: number }>(items: T[]) {
    const wanted = items.filter((r) => r.trainingSet);
    const ids = [...new Set(wanted.flatMap((r) => r.visitors.map(personKey).filter(Boolean)))];
    const passes = ids.length
      ? await this.prisma.trainingAttempt.findMany({
          where: { setId: { in: [...new Set(wanted.map((r) => r.trainingSet!.id))] }, idCardNo: { in: ids }, passed: true, expiresAt: { gte: parseDateOnly(todayBkk()) } },
          select: { setId: true, idCardNo: true },
        })
      : [];
    const has = new Set(passes.map((p) => `${p.setId}:${p.idCardNo}`));
    return items.map(({ visitors, ...r }) => ({
      ...r,
      training: r.trainingSet
        ? { setName: r.trainingSet.name, passed: visitors.filter((v) => personKey(v) && has.has(`${r.trainingSet!.id}:${personKey(v)}`)).length, total: visitors.length }
        : null,
    }));
  }

  async get(user: AuthUser, id: number) {
    const req = await this.prisma.request.findUnique({ where: { id }, include: requestDetailInclude });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.requesterId !== user.id && !this.canViewAll(user)) {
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
    const seeBirth = req.requesterId === user.id || hasRole(user, 'SECURITY', 'HR', 'SAFETY', 'APPROVER');
    // Training codes let someone sit the quiz as that person: only the host (who sends them) and admin see them.
    const showCode = req.requesterId === user.id || hasRole(user, 'ADMIN');
    const visitors = req.visitors.map((v) => ({
      ...v,
      ...(!fullId && { idCardNo: maskIdCard(v.idCardNo), idCardCopyId: null }),
      ...(!seeBirth && { birthDate: null }),
      trainingCode: showCode ? v.trainingCode : null,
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
        id: true, direction: true, loggedAt: true, gate: true, gateName: true, method: true, note: true, exitChecked: true,
        geoChecked: true, geoDistanceM: true, geoAccuracyM: true,
        visitor: { select: { fullName: true } }, guard: { select: { fullName: true } },
      },
    });
    return { ...req, groupToken, visitors, pendingApprovers, canApprove, overtime, gateLogs };
  }

  async create(user: AuthUser, dto: RequestDto) {
    this.validate(dto);
    await this.checkTrainingSet(dto);
    await this.checkIdCardCopies(user, dto);
    return this.prisma.$transaction(async (tx) => {
      const requestNo = await this.nextRequestNo(tx);
      const req = await tx.request.create({
        data: {
          ...this.fields(dto),
          requestNo,
          requesterId: user.id,
          departmentId: user.departmentId,
          visitors: { create: this.visitors(dto, []) },
          areas: { create: dto.areaIds.map((areaId) => ({ areaId })) },
        },
      });
      await tx.requestAction.create({
        data: { requestId: req.id, step: 'REQUESTER', action: 'CREATE', toStatus: 'DRAFT', actorId: user.id },
      });
      return req;
    });
  }

  async update(user: AuthUser, id: number, dto: RequestDto) {
    this.validate(dto);
    await this.checkTrainingSet(dto);
    await this.ownedEditable(user, id);
    await this.checkIdCardCopies(user, dto, id);
    return this.prisma.$transaction(async (tx) => {
      // Keep each person's training code when the form is edited (rows are recreated), matched by name + birth date.
      const old = await tx.requestVisitor.findMany({ where: { requestId: id }, select: { fullName: true, birthDate: true, idCardNo: true, trainingCode: true } });
      await tx.requestVisitor.deleteMany({ where: { requestId: id } });
      await tx.requestArea.deleteMany({ where: { requestId: id } });
      return tx.request.update({
        where: { id },
        data: {
          ...this.fields(dto),
          visitors: { create: this.visitors(dto, old) },
          areas: { create: dto.areaIds.map((areaId) => ({ areaId })) },
        },
      });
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
  }

  /** Drafts may be incomplete; a request can only be submitted once every required field is filled. */
  private async assertComplete(id: number) {
    const r = await this.prisma.request.findUniqueOrThrow({ where: { id }, include: { visitors: true, areas: true } });
    const missing: string[] = [];
    if (!r.applicantName.trim()) missing.push('ชื่อผู้ขออนุญาต');
    if (!r.applicantOrg.trim()) missing.push('ชื่อหน่วยงาน/บริษัท');
    if (!r.applicantAddress?.trim()) missing.push('ที่อยู่');
    if (!r.applicantPhone?.trim()) missing.push('เบอร์ติดต่อ');
    if (!r.purpose.trim()) missing.push('วัตถุประสงค์');
    if (!r.approvalDepartmentId) missing.push('ฝ่ายที่บุคคลภายนอกจะไปทำงาน');
    if (!r.areas.length && !r.areaOther) missing.push('พื้นที่ที่จะเข้า');
    if (r.factoryAccess === null) missing.push('โซนที่จะเข้า (ออฟฟิศอย่างเดียว / เข้าโรงงานด้วย)');
    if (!r.visitors.length) missing.push('รายชื่อผู้เข้าพื้นที่');
    else if (r.visitors.some((v) => !v.position?.trim())) missing.push('ตำแหน่งของผู้เข้าพื้นที่ทุกคน');
    // Since 12 ธ.ค. 2569 the form asks for the birth date; the ID number is taken by the guard at ป้อม 1.
    if (r.visitors.length && r.visitors.some((v) => !v.birthDate)) missing.push('วันเกิดของผู้เข้าพื้นที่ทุกคน');
    // หัวหน้าคณะ takes the quiz like everyone else, so they must be in the visitor list (user, 12 ธ.ค. 2569).
    if (r.applicantName.trim() && r.visitors.length && !r.visitors.some((v) => nameKey(v.fullName) === nameKey(r.applicantName))) missing.push('หัวหน้าคณะ (ชื่อผู้ขออนุญาต) ในรายชื่อผู้เข้าพื้นที่');
    if (missing.length) throw new BadRequestException(`กรอกข้อมูลไม่ครบ: ${missing.join(', ')}`);
  }

  async cancel(user: AuthUser, id: number, reason: string) {
    const req = await this.prisma.request.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.requesterId !== user.id && !hasRole(user, 'HR')) throw new ForbiddenException('คุณไม่มีสิทธิ์ยกเลิกคำขอนี้');
    if (!CANCELLABLE.includes(req.status)) throw new BadRequestException('คำขอนี้ยกเลิกไม่ได้แล้ว');
    await this.prisma.$transaction([
      this.prisma.request.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: reason } }),
      this.prisma.requestAction.create({
        data: {
          requestId: id,
          step: req.requesterId === user.id ? 'REQUESTER' : 'HR',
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
   * ADMIN only: delete a request for good (test data typed by hand, mistakes). Everything hanging off it goes with it
   * (visitors, gate logs/issues, notifications, actions — cascades); its files in uploads/ are removed too, and ID card
   * copies no other request uses. The request number is not reused. Written to the audit log.
   */
  async remove(user: AuthUser, id: number) {
    if (!user.roles.includes('ADMIN')) throw new ForbiddenException('เฉพาะผู้ดูแลระบบที่ลบคำขอได้');
    const req = await this.prisma.request.findUnique({
      where: { id },
      select: {
        requestNo: true,
        status: true,
        applicantOrg: true,
        attachments: { select: { filePath: true } },
        gateIssues: { select: { photo: true } },
        visitors: { select: { idCardCopyId: true } },
      },
    });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    const copyIds = [...new Set(req.visitors.map((v) => v.idCardCopyId).filter((x): x is number => !!x))];
    const files = [...req.attachments.map((a) => a.filePath), ...req.gateIssues.map((g) => g.photo).filter((p): p is string => !!p)];
    await this.prisma.$transaction(async (tx) => {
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

  private async checkTrainingSet(dto: RequestDto) {
    if (!dto.trainingSetId) return;
    if (!(await this.prisma.trainingSet.findUnique({ where: { id: dto.trainingSetId }, select: { id: true } }))) {
      throw new BadRequestException('ไม่พบชุดอบรมความปลอดภัยที่เลือก');
    }
  }

  private fields(dto: RequestDto) {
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
      visitorTypeId: dto.visitorTypeId,
      approvalDepartmentId: dto.approvalDepartmentId || null, // 0 = not chosen yet (draft)
      visitorTypeOther: dto.visitorTypeOther?.trim() || null,
      areaOther: dto.areaOther?.trim() || null,
      factoryAccess: dto.factoryAccess ?? null,
      trainingSetId: dto.trainingSetId || null,
    };
  }

  private visitors(dto: RequestDto, old: { fullName: string; birthDate: Date | null; idCardNo: string | null; trainingCode: string | null }[]) {
    const kept = new Map(old.filter((o) => o.trainingCode).map((o) => [personKey(o), o.trainingCode!]));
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
