import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ActionType, Prisma, Request, RequestStatus, RiskLevel, WorkflowStep } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AuthUser, hasRole } from '../common/auth';
import { parseDateOnly, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications';
import { safetyStepOn } from '../common/settings';
import { ApproveDto, AssessDto, HrReviewDto } from './dto';
import { activeRiskCriteria, overallRisk } from './risk';

interface Transition {
  to: RequestStatus;
  step: WorkflowStep;
  action: ActionType;
  actorId: number | null;
  comment?: string | null;
  data?: Prisma.RequestUpdateInput;
}

@Injectable()
export class WorkflowService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
  ) {}

  onModuleInit() {
    void this.closeOverdue();
    this.timer = setInterval(() => void this.closeOverdue(), 60 * 60 * 1000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** ขั้นที่ 4 (สุดท้าย): จป. ประเมินความเสี่ยงรายหัวข้อ → อนุญาต = ออก QR ให้ผู้เข้าพื้นที่ทุกคน (หรือบันทึกฉบับร่าง) */
  async assess(user: AuthUser, id: number, dto: AssessDto) {
    const req = await this.load(id, 'PENDING_SAFETY');
    const criteria = await activeRiskCriteria(this.prisma);
    const unknown = dto.items.filter((i) => !criteria.some((c) => c.key === i.key));
    if (unknown.length) throw new BadRequestException('หัวข้อประเมินมีการเปลี่ยนแปลง กรุณารีเฟรชหน้า');
    const riskLevel = overallRisk(dto.items);
    const data = {
      requestId: id,
      assessorId: user.id,
      riskLevel,
      // Keep the label as it was at assessment time, so renaming a criterion later does not rewrite history.
      items: dto.items.map((i) => ({
        key: i.key,
        label: criteria.find((c) => c.key === i.key)!.label,
        level: i.level,
        note: i.note?.trim() || undefined,
      })),
      summary: dto.summary?.trim() || null,
      conditions: dto.conditions?.trim() || null,
    };

    if (dto.draft) {
      await this.prisma.$transaction(async (tx) => {
        await tx.riskAssessment.deleteMany({ where: { requestId: id, isDraft: true } });
        await tx.riskAssessment.create({
          data: {
            ...data,
            result: dto.result ?? 'PASS',
            isDraft: true,
            isCurrent: false,
            measures: { create: dto.measureIds.map((measureId) => ({ measureId })) },
          },
        });
      });
      return;
    }

    if (!dto.result) throw new BadRequestException('กรุณาเลือกผลการประเมิน');
    const missing = criteria.filter((c) => !dto.items.some((i) => i.key === c.key));
    if (missing.length && dto.result !== 'RETURN') {
      throw new BadRequestException(`กรุณาประเมินให้ครบทุกหัวข้อ (ยังขาด: ${missing.map((c) => c.label).join(', ')})`);
    }
    if (dto.result === 'CONDITIONAL' && !data.conditions) throw new BadRequestException('กรุณาระบุเงื่อนไขในหมายเหตุเพิ่มเติม');
    if ((dto.result === 'REJECT' || dto.result === 'RETURN') && !data.conditions && !data.summary) {
      throw new BadRequestException('กรุณาระบุเหตุผล');
    }

    const result = dto.result;
    const allowed = result === 'PASS' || result === 'CONDITIONAL';
    // Training status is shown to จป. but does not block allowing entry (user, 12 ธ.ค. 2569 — reversed the same day).
    const reason = [data.summary, data.conditions && `${result === 'CONDITIONAL' ? 'เงื่อนไข' : 'หมายเหตุ'}: ${data.conditions}`]
      .filter(Boolean)
      .join('\n');

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id, 'PENDING_SAFETY');
      await tx.riskAssessment.deleteMany({ where: { requestId: id, isDraft: true } });
      await tx.riskAssessment.updateMany({ where: { requestId: id }, data: { isCurrent: false } });
      await tx.riskAssessment.create({
        data: { ...data, result, measures: { create: dto.measureIds.map((measureId) => ({ measureId })) } },
      });
      if (allowed) await this.issuePasses(tx, id);
      await this.transition(tx, req, {
        to: allowed ? 'APPROVED' : result === 'REJECT' ? 'REJECTED' : 'RETURNED',
        step: 'SAFETY',
        action: allowed ? 'PASS' : result,
        actorId: user.id,
        comment: reason,
        data: allowed ? { approvedAt: new Date(), groupToken: randomBytes(18).toString('base64url') } : {},
      });
    });

    if (allowed) {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'APPROVED',
        title: `คำขอ ${req.requestNo} ได้รับอนุญาตแล้ว`,
        message: `จป. ${result === 'CONDITIONAL' ? `อนุญาตแบบมีเงื่อนไข: ${data.conditions}` : 'อนุญาต'} (ความเสี่ยง${RISK_TH[riskLevel]}) — ดาวน์โหลด QR Code ให้ผู้เข้าพื้นที่ใช้แสดงที่ป้อม รปภ.`,
      });
    } else if (result === 'REJECT') {
      await this.notifyRejected(req, 'จป.', reason);
    } else {
      await this.notifyReturned(req, 'จป.', reason);
    }
  }

  /** The จป.'s unsent draft for this request, if any. */
  draft(id: number) {
    return this.prisma.riskAssessment.findFirst({
      where: { requestId: id, isDraft: true },
      include: { measures: true },
    });
  }

  /**
   * ขั้นที่ 3: ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล อนุมัติ / ไม่อนุมัติ → ส่งต่อ จป. ประเมินความเสี่ยง
   * — or, while the จป. step is switched off (ตั้งค่าระบบ), HR is the last step and approval issues the QR passes.
   */
  async hrReview(user: AuthUser, id: number, dto: HrReviewDto) {
    const req = await this.load(id, 'PENDING_HR');
    this.requireReason(dto);
    const final = dto.decision === 'APPROVE' && !(await safetyStepOn(this.prisma));

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id, 'PENDING_HR');
      if (final) await this.issuePasses(tx, id);
      await this.transition(tx, req, {
        to: NEXT_STATUS[dto.decision](final ? 'APPROVED' : 'PENDING_SAFETY'),
        step: 'HR',
        action: dto.decision,
        actorId: user.id,
        comment: dto.comment,
        data: final ? { approvedAt: new Date(), groupToken: randomBytes(18).toString('base64url') } : {},
      });
    });

    if (final) {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'APPROVED',
        title: `คำขอ ${req.requestNo} ได้รับอนุญาตแล้ว`,
        message: 'ผู้จัดการฝ่าย HR อนุมัติแล้ว — ดาวน์โหลด QR Code ให้ผู้เข้าพื้นที่ใช้แสดงที่ป้อม รปภ.',
      });
    } else if (dto.decision === 'APPROVE') {
      await this.notify.toRole('SAFETY', {
        requestId: id,
        type: 'NEED_ASSESS',
        title: `คำขอ ${req.requestNo} รอประเมินความเสี่ยง`,
        message: `${req.applicantOrg} — ${req.purpose.slice(0, 80)}`,
      });
      await this.notifyProgress(req, `คำขอ ${req.requestNo} ผู้จัดการฝ่าย HR อนุมัติแล้ว`, 'รอ จป. ประเมินความเสี่ยง');
    } else if (dto.decision === 'REJECT') {
      await this.notifyRejected(req, 'ผู้จัดการฝ่าย HR', dto.comment);
    } else {
      await this.notifyReturned(req, 'ผู้จัดการฝ่าย HR', dto.comment);
    }
  }

  /**
   * After submit: designates who may approve (stored as approverIds), tells them, and returns the
   * "waiting for …" line for the requester. Called by RequestsService.submit — approval is now step 2.
   * Risk-level approval rules can no longer match (จป. assesses last), so dept / catch-all rules decide.
   */
  async routeToApprovers(req: Request) {
    const approverIds = await this.pickApprovers(req);
    await this.prisma.request.update({ where: { id: req.id }, data: { approver: { disconnect: true }, approverIds: { set: approverIds } } });
    const area = req.approvalDepartmentId
      ? (await this.prisma.department.findUnique({ where: { id: req.approvalDepartmentId }, select: { name: true } }))?.name
      : null;
    const msg = {
      requestId: req.id,
      type: 'NEED_APPROVE',
      title: `คำขอ ${req.requestNo} รอผู้จัดการ${area ? `ฝ่าย${area.replace(/^ฝ่าย/, '')}` : 'ฝ่าย'}อนุมัติ`,
      message: `${req.applicantOrg} — ${req.visitorCount} คน`,
    };
    if (approverIds.length) await this.notify.toUsers(approverIds, msg);
    else await this.notify.toRole('APPROVER', msg);
    const heads = approverIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: approverIds } }, select: { fullName: true }, orderBy: { id: 'asc' } })
      : [];
    return `รอ${heads.length ? ` ${heads.map((h) => h.fullName).join(' หรือ ')}` : 'ผู้จัดการ'}${area ? ` (ฝ่าย${area.replace(/^ฝ่าย/, '')})` : ''} อนุมัติ`;
  }

  /** ขั้นที่ 2: ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่ อนุมัติ → ส่งต่อผู้จัดการฝ่าย HR */
  async approve(user: AuthUser, id: number, dto: ApproveDto) {
    const req = await this.load(id, 'PENDING_APPROVAL');
    // approverIds empty = nobody was designated for this ฝ่าย, so any approver may act.
    const isAssigned = req.approverIds.length ? req.approverIds.includes(user.id) : hasRole(user, 'APPROVER');
    if (!isAssigned && !user.roles.includes('ADMIN')) {
      throw new ForbiddenException('คำขอนี้ไม่ได้อยู่ในความรับผิดชอบของคุณ');
    }
    this.requireReason(dto);

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id, 'PENDING_APPROVAL');
      await this.transition(tx, req, {
        to: NEXT_STATUS[dto.decision]('PENDING_HR'),
        step: 'APPROVER',
        action: dto.decision,
        actorId: user.id,
        comment: dto.comment,
        // Record who actually decided (one of approverIds, or an admin).
        data: { approver: { connect: { id: user.id } } },
      });
    });

    if (dto.decision === 'APPROVE') {
      await this.notify.toRole('HR', {
        requestId: id,
        type: 'NEED_HR',
        title: `คำขอ ${req.requestNo} รอผู้จัดการฝ่าย HR อนุมัติ`,
        message: `${req.applicantOrg} — ${req.visitorCount} คน · ผู้จัดการฝ่ายอนุมัติแล้ว`,
      });
      await this.notifyProgress(req, `คำขอ ${req.requestNo} ผู้จัดการฝ่ายอนุมัติแล้ว`, 'รอผู้จัดการฝ่าย HR อนุมัติ');
    } else if (dto.decision === 'REJECT') {
      await this.notifyRejected(req, 'ผู้จัดการฝ่าย', dto.comment);
    } else {
      await this.notifyReturned(req, 'ผู้จัดการฝ่าย', dto.comment);
    }
  }

  /** One QR token per visitor, made when the request is finally allowed in. */
  private async issuePasses(tx: Prisma.TransactionClient, id: number) {
    const visitors = await tx.requestVisitor.findMany({ where: { requestId: id }, select: { id: true } });
    for (const v of visitors) {
      await tx.requestVisitor.update({ where: { id: v.id }, data: { qrToken: randomBytes(18).toString('base64url') } });
    }
    // บัตรผ่าน 1 ใบต่อรถ 1 คัน (user, 14 ธ.ค. 2569)
    const cars = await tx.requestVehicle.findMany({ where: { requestId: id }, select: { id: true } });
    for (const c of cars) {
      await tx.requestVehicle.update({ where: { id: c.id }, data: { passToken: randomBytes(18).toString('base64url') } });
    }
  }

  /** Shared by every step so status changes and history rows can never drift apart. */
  async transition(tx: Prisma.TransactionClient, req: Request, t: Transition) {
    await tx.request.update({ where: { id: req.id }, data: { ...t.data, status: t.to } });
    await tx.requestAction.create({
      data: {
        requestId: req.id,
        step: t.step,
        action: t.action,
        fromStatus: req.status,
        toStatus: t.to,
        actorId: t.actorId,
        comment: t.comment?.trim() || null,
      },
    });
  }

  /**
   * Approved requests whose visit window has passed: nobody came → EXPIRED,
   * somebody came and nobody is still inside → COMPLETED.
   */
  async closeOverdue() {
    try {
      const overdue = await this.prisma.request.findMany({
        where: { status: { in: ['APPROVED', 'IN_PROGRESS'] }, visitDateTo: { lt: parseDateOnly(todayBkk()) } },
        include: { visitors: { select: { gateStatus: true } } },
      });
      for (const req of overdue) {
        if (req.visitors.some((v) => v.gateStatus === 'INSIDE')) continue;
        const done = req.status === 'IN_PROGRESS';
        await this.prisma.$transaction((tx) =>
          this.transition(tx, req, {
            to: done ? 'COMPLETED' : 'EXPIRED',
            step: 'SYSTEM',
            action: done ? 'COMPLETE' : 'EXPIRE',
            actorId: null,
            comment: done ? 'ปิดคำขออัตโนมัติหลังสิ้นสุดวันเข้าพื้นที่' : 'ไม่มีผู้เข้าพื้นที่ภายในวันที่อนุญาต',
          }),
        );
        await this.notifyProgress(
          req,
          done ? `คำขอ ${req.requestNo} เสร็จสิ้นแล้ว` : `คำขอ ${req.requestNo} หมดอายุ`,
          done ? 'ระบบปิดคำขอหลังสิ้นสุดวันที่อนุญาต' : 'ไม่มีผู้เข้าพื้นที่ภายในวันที่ได้รับอนุญาต',
        );
      }
    } catch (e) {
      this.logger.error('closeOverdue failed', e as Error);
    }
  }

  private async load(id: number, expected: RequestStatus) {
    const req = await this.prisma.request.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (req.status !== expected) throw new BadRequestException('สถานะคำขอเปลี่ยนไปแล้ว กรุณารีเฟรชหน้า');
    return req;
  }

  private requireReason(dto: { decision: string; comment?: string }) {
    if (dto.decision !== 'APPROVE' && !dto.comment?.trim()) throw new BadRequestException('กรุณาระบุเหตุผล');
  }

  /**
   * ผู้จัดการทุกคนของ "ฝ่ายที่ต้องขออนุมัติ" (ที่ผู้ยื่นเลือก ไม่ใช่ฝ่ายของผู้ยื่น) — any one of them may approve.
   * The most specific tier of approval rules wins (department + risk, department, risk, catch-all) and everyone in
   * that tier is included; with no rule, every approver who belongs to that same ฝ่าย. Empty = any approver may act.
   */
  private async pickApprovers(req: Request): Promise<number[]> {
    const assessment = await this.prisma.riskAssessment.findFirst({ where: { requestId: req.id, isCurrent: true } });
    const riskLevel = assessment?.riskLevel;
    const rules = await this.prisma.approvalRule.findMany({
      where: {
        OR: [{ departmentId: req.approvalDepartmentId }, { departmentId: null }],
        AND: [{ OR: [...(riskLevel ? [{ riskLevel }] : []), { riskLevel: null }] }],
        approver: { isActive: true },
      },
    });
    const score = (r: (typeof rules)[number]) => (r.departmentId ? 2 : 0) + (r.riskLevel ? 1 : 0);
    const best = Math.max(-1, ...rules.map(score));
    if (best >= 0) return [...new Set(rules.filter((r) => score(r) === best).map((r) => r.approverUserId))];

    if (!req.approvalDepartmentId) return [];
    const heads = await this.prisma.user.findMany({
      where: { isActive: true, departmentId: req.approvalDepartmentId, roles: { some: { role: 'APPROVER' } } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return heads.map((h) => h.id);
  }

  /** Row-locks the request and re-checks its status, so two people acting at the same moment can't both succeed. */
  private async lock(tx: Prisma.TransactionClient, id: number, expected: RequestStatus) {
    await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id} FOR UPDATE`;
    const fresh = await tx.request.findUniqueOrThrow({ where: { id }, select: { status: true } });
    if (fresh.status !== expected) throw new BadRequestException('มีผู้อื่นดำเนินการคำขอนี้ไปแล้ว กรุณารีเฟรชหน้า');
  }

  /** Keeps the requester informed each time their request moves forward. */
  notifyProgress(req: Pick<Request, 'id' | 'requesterId'>, title: string, message: string) {
    return this.notify.toUsers([req.requesterId], { requestId: req.id, type: 'PROGRESS', title, message });
  }

  private notifyRejected(req: Request, by: string, comment?: string) {
    return this.notify.toUsers([req.requesterId], {
      requestId: req.id,
      type: 'REJECTED',
      title: `คำขอ ${req.requestNo} ไม่ได้รับอนุมัติ (โดย${by})`,
      message: comment ?? '',
    });
  }

  private notifyReturned(req: Request, by: string, comment?: string) {
    return this.notify.toUsers([req.requesterId], {
      requestId: req.id,
      type: 'RETURNED',
      title: `คำขอ ${req.requestNo} ถูกส่งกลับให้แก้ไข (โดย${by})`,
      message: comment ?? '',
    });
  }
}

const RISK_TH: Record<RiskLevel, string> = { LOW: 'ต่ำ', MEDIUM: 'ปานกลาง', HIGH: 'สูง' };

/** Where a decision sends the request; APPROVE moves on to the step-specific next status. */
const NEXT_STATUS: Record<'APPROVE' | 'REJECT' | 'RETURN', (next: RequestStatus) => RequestStatus> = {
  APPROVE: (next) => next,
  REJECT: () => 'REJECTED',
  RETURN: () => 'RETURNED',
};
