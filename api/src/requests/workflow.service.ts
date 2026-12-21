import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ActionType, Prisma, Request, RequestStatus, RiskLevel, SafetyState, WorkflowStep } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AuthUser, hasRole } from '../common/auth';
import { parseDateOnly, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications';
import { safetyStepOn } from '../common/settings';
import { TrainingService } from '../training/training';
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

/** จป. may still give a result: the passes are out, the visit is not over, and จป. has not allowed ป้อม 2 yet. */
export const assessable = (r: Pick<Request, 'status' | 'safetyState'>) =>
  ['APPROVED', 'IN_PROGRESS'].includes(r.status) && (r.safetyState === 'WAIT' || r.safetyState === 'REJECT');

@Injectable()
export class WorkflowService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotificationsService,
    private readonly training: TrainingService,
  ) {}

  onModuleInit() {
    void this.releasePendingSafety().then(() => this.closeOverdue());
    this.timer = setInterval(() => void this.closeOverdue(), 60 * 60 * 1000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /**
   * จป. ประเมินความเสี่ยงของคำขอที่มีคนเข้าโซนโรงงาน (user, 16 ธ.ค. 2569): the QR is already out since HR's approval and works at ป้อม 1;
   * this result opens (PASS / CONDITIONAL) or closes (REJECT) ป้อม 2. A rejected one may be assessed again.
   * RETURN takes the passes back and sends the request to its owner — only while nobody has come through a gate.
   */
  async assess(user: AuthUser, id: number, dto: AssessDto) {
    const req = await this.prisma.request.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('ไม่พบคำขอ');
    if (!assessable(req)) throw new BadRequestException('สถานะคำขอเปลี่ยนไปแล้ว กรุณารีเฟรชหน้า');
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
      await tx.$queryRaw`SELECT id FROM requests WHERE id = ${id} FOR UPDATE`;
      const cur = await tx.request.findUniqueOrThrow({ where: { id }, include: { _count: { select: { gateLogs: true } } } });
      if (!assessable(cur)) throw new BadRequestException('มีผู้อื่นดำเนินการคำขอนี้ไปแล้ว กรุณารีเฟรชหน้า');
      // ยื่นเองที่ป้อม: nobody to send it back to
      if (result === 'RETURN' && cur.selfSubmitted) throw new BadRequestException('คำขอที่ยื่นเองที่ป้อมส่งกลับแก้ไขไม่ได้ — เลือก "ไม่อนุญาต" ถ้าไม่ให้เข้าโซนโรงงาน');
      if (result === 'RETURN' && (cur.status !== 'APPROVED' || cur._count.gateLogs)) {
        throw new BadRequestException('มีผู้เข้าพื้นที่ผ่านป้อมแล้ว ส่งกลับให้แก้ไขไม่ได้ — เลือก "ไม่อนุญาต" เพื่อไม่ให้เข้าโซนโรงงาน (ประเมินใหม่ภายหลังได้)');
      }
      await tx.riskAssessment.deleteMany({ where: { requestId: id, isDraft: true } });
      await tx.riskAssessment.updateMany({ where: { requestId: id }, data: { isCurrent: false } });
      await tx.riskAssessment.create({
        data: { ...data, result, measures: { create: dto.measureIds.map((measureId) => ({ measureId })) } },
      });
      if (result === 'RETURN') await this.revokePasses(tx, id);
      await this.transition(tx, cur, {
        to: result === 'RETURN' ? 'RETURNED' : cur.status,
        step: 'SAFETY',
        action: allowed ? 'PASS' : result,
        actorId: user.id,
        comment: reason,
        data: result === 'RETURN' ? { safetyState: null, approvedAt: null, groupToken: null } : { safetyState: allowed ? 'PASS' : 'REJECT' },
      });
    });

    if (req.selfSubmitted) await this.training.syncSelfCards({ requestId: id });

    if (allowed) {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'APPROVED',
        title: `คำขอ ${req.requestNo} จป. อนุญาตเข้าโซนโรงงานแล้ว`,
        message: `จป. ${result === 'CONDITIONAL' ? `อนุญาตแบบมีเงื่อนไข: ${data.conditions}` : 'อนุญาต'} (ความเสี่ยง${RISK_TH[riskLevel]}) — คนที่อบรมผ่านแล้วใช้ QR ใบเดิมเข้าป้อม 2 ได้`,
      });
      await this.track(req, 'APPROVED', 'จป. อนุญาตเข้าโซนโรงงานแล้ว', 'คนที่อบรมผ่านแล้วเข้าป้อม 2 ได้');
    } else if (result === 'REJECT') {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'REJECTED',
        title: `คำขอ ${req.requestNo} จป. ไม่อนุญาตให้เข้าโซนโรงงาน`,
        message: `${reason} — QR ยังใช้ที่ป้อม 1 (โซนออฟฟิศ) ได้ แต่ผ่านป้อม 2 ไม่ได้`,
      });
      await this.track(req, 'REJECTED', 'จป. ไม่อนุญาตให้เข้าโซนโรงงาน', `${reason} — เข้าได้เฉพาะป้อม 1`);
    } else {
      await this.notifyReturned(req, 'จป.', `${reason} — QR เดิมใช้ไม่ได้แล้ว จะได้ใบใหม่เมื่อ HR อนุมัติอีกครั้ง`);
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
   * ขั้นที่ 3: ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล อนุมัติ / ไม่อนุมัติ. Approval always issues the QR passes (user, 16 ธ.ค. 2569): they work at
   * ป้อม 1 at once. When somebody goes into the factory zone the request also goes to จป. (`safetyState` WAIT), and ป้อม 2 stays
   * shut until จป. allows it — unless the จป. step is switched off (ตั้งค่าระบบ).
   */
  async hrReview(user: AuthUser, id: number, dto: HrReviewDto) {
    const req = await this.load(id, 'PENDING_HR');
    this.requireReason(dto);
    const approve = dto.decision === 'APPROVE';
    let safety: SafetyState | null = null;

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id, 'PENDING_HR');
      if (approve) {
        safety = await this.safetyNeed(tx, req);
        await this.issuePasses(tx, id);
        // a result from before the request was sent back for changes no longer counts
        await tx.riskAssessment.updateMany({ where: { requestId: id }, data: { isCurrent: false } });
      }
      await this.transition(tx, req, {
        to: NEXT_STATUS[dto.decision]('APPROVED'),
        step: 'HR',
        action: dto.decision,
        actorId: user.id,
        comment: dto.comment,
        data: approve ? { approvedAt: new Date(), groupToken: randomBytes(18).toString('base64url'), safetyState: safety } : {},
      });
    });

    if (approve) {
      await this.notifyPasses(req, safety, 'ผู้จัดการฝ่าย HR อนุมัติแล้ว');
      if (safety) await this.notifySafety(req);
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
    // Units are named ฝ่าย… or ส่วน…; only a bare name gets "ฝ่าย" put in front
    const unit = area ? (/^(ฝ่าย|ส่วน)/.test(area) ? area : `ฝ่าย${area}`) : '';
    const msg = {
      requestId: req.id,
      type: 'NEED_APPROVE',
      title: `คำขอ ${req.requestNo} รอผู้จัดการ${unit || 'ฝ่าย'}อนุมัติ`,
      message: `${req.applicantOrg} — ${req.visitorCount} คน`,
    };
    if (approverIds.length) await this.notify.toUsers(approverIds, msg);
    else await this.notify.toRole('APPROVER', msg);
    const heads = approverIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: approverIds } }, select: { fullName: true }, orderBy: { id: 'asc' } })
      : [];
    return `รอ${heads.length ? ` ${heads.map((h) => h.fullName).join(' หรือ ')}` : 'ผู้จัดการ'}${unit && ` (${unit})`} อนุมัติ`;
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
      await this.track(req, 'PROGRESS', 'ผู้จัดการฝ่ายอนุมัติแล้ว', 'รอผู้จัดการฝ่าย HR อนุมัติ');
    } else if (dto.decision === 'REJECT') {
      await this.notifyRejected(req, 'ผู้จัดการฝ่าย', dto.comment);
    } else {
      await this.notifyReturned(req, 'ผู้จัดการฝ่าย', dto.comment);
    }
  }

  /** One QR token per visitor, made when HR approves. */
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

  private async revokePasses(tx: Prisma.TransactionClient, id: number) {
    await tx.requestVisitor.updateMany({ where: { requestId: id }, data: { qrToken: null } });
    await tx.requestVehicle.updateMany({ where: { requestId: id }, data: { passToken: null } });
  }

  /** WAIT when somebody on the request goes into the factory zone and the จป. step is on, else null (ป้อม 2 asks for training only). */
  async safetyNeed(tx: Prisma.TransactionClient, req: Pick<Request, 'id' | 'factoryAccess'>): Promise<SafetyState | null> {
    if (!(await safetyStepOn(this.prisma))) return null;
    const people = await tx.requestVisitor.findMany({ where: { requestId: req.id }, select: { factoryAccess: true } });
    return people.some((v) => v.factoryAccess ?? req.factoryAccess) ? 'WAIT' : null;
  }

  private async notifyPasses(req: Request, safety: SafetyState | null, lead: string) {
    await this.track(req, 'APPROVED', 'อนุมัติครบแล้ว', `${lead} — เข้าป้อม 1 ได้เลย${safety ? ' · ป้อม 2 รอ จป. อนุญาต' : ''}`);
    return this.notify.toUsers([req.requesterId], {
      requestId: req.id,
      type: 'APPROVED',
      title: `คำขอ ${req.requestNo} ได้ QR Code แล้ว`,
      message: `${lead} — ดาวน์โหลด QR Code ส่งให้ผู้เข้าพื้นที่ ใช้เข้าป้อม 1 ได้เลย${safety ? ' · โซนโรงงาน (ป้อม 2) เข้าได้เมื่ออบรมผ่านและ จป. อนุญาตแล้ว' : ''}`,
    });
  }

  notifySafety(req: Pick<Request, 'id' | 'requestNo' | 'applicantOrg' | 'purpose'>) {
    return this.notify.toRole('SAFETY', {
      requestId: req.id,
      type: 'NEED_ASSESS',
      title: `คำขอ ${req.requestNo} รอประเมินความเสี่ยง`,
      message: `${req.applicantOrg} — ${req.purpose.slice(0, 80)}`,
    });
  }

  /**
   * Requests left in PENDING_SAFETY by the old order (HR → จป. → QR): HR has approved them, so they get their QR now and,
   * when they go into the factory zone, wait for จป. there. Runs at start; finds nothing once done.
   */
  async releasePendingSafety() {
    try {
      const rows = await this.prisma.request.findMany({ where: { status: 'PENDING_SAFETY' } });
      for (const req of rows) {
        let safety: SafetyState | null = null;
        await this.prisma.$transaction(async (tx) => {
          await this.lock(tx, req.id, 'PENDING_SAFETY');
          safety = await this.safetyNeed(tx, req);
          await this.issuePasses(tx, req.id);
          await tx.riskAssessment.updateMany({ where: { requestId: req.id }, data: { isCurrent: false } });
          await this.transition(tx, req, {
            to: 'APPROVED',
            step: 'SYSTEM',
            action: 'APPROVE',
            actorId: null,
            comment: 'ออก QR ตามขั้นตอนใหม่: HR อนุมัติแล้วเข้าป้อม 1 ได้เลย',
            data: { approvedAt: new Date(), groupToken: randomBytes(18).toString('base64url'), safetyState: safety },
          });
        });
        await this.notifyPasses(req, safety, 'HR อนุมัติไว้แล้ว');
      }
    } catch (e) {
      this.logger.error('releasePendingSafety failed', e as Error);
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
        await this.track(req, 'PROGRESS', done ? 'เสร็จสิ้นแล้ว' : 'หมดอายุ', done ? 'ระบบปิดคำขอหลังสิ้นสุดวันที่อนุญาต' : 'ไม่มีผู้เข้าพื้นที่ภายในวันที่ได้รับอนุญาต');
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

  /** The same step, told to the ผู้ติดตามคำขอ of the request's unit. */
  track(req: Request, type: string, what: string, message: string) {
    return this.notify.toTrackers(req, { type, title: `คำขอ ${req.requestNo} ${what}`, message: `${req.applicantOrg} — ${message}` });
  }

  private async notifyRejected(req: Request, by: string, comment?: string) {
    await this.track(req, 'REJECTED', `ไม่ได้รับอนุมัติ (โดย${by})`, comment ?? '');
    return this.notify.toUsers([req.requesterId], {
      requestId: req.id,
      type: 'REJECTED',
      title: `คำขอ ${req.requestNo} ไม่ได้รับอนุมัติ (โดย${by})`,
      message: comment ?? '',
    });
  }

  private async notifyReturned(req: Request, by: string, comment?: string) {
    await this.track(req, 'RETURNED', `ถูกส่งกลับให้ผู้ยื่นแก้ไข (โดย${by})`, comment ?? '');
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
