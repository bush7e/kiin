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
import { ApproveDto, AssessDto, HrReviewDto } from './dto';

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

  /** ขั้นที่ 2: จป. ประเมินความเสี่ยง */
  async assess(user: AuthUser, id: number, dto: AssessDto) {
    const req = await this.load(id, 'PENDING_SAFETY');
    if (dto.result === 'RETURN' && !dto.summary?.trim()) {
      throw new BadRequestException('กรุณาระบุเหตุผลที่ส่งกลับแก้ไข');
    }

    const approverId = dto.result === 'PASS' ? await this.pickApprover(req, dto.riskLevel) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.riskAssessment.updateMany({ where: { requestId: id }, data: { isCurrent: false } });
      await tx.riskAssessment.create({
        data: {
          requestId: id,
          assessorId: user.id,
          riskLevel: dto.riskLevel,
          summary: dto.summary?.trim() || null,
          result: dto.result,
          measures: { create: dto.measureIds.map((measureId) => ({ measureId })) },
        },
      });
      await this.transition(tx, req, {
        to: dto.result === 'PASS' ? 'PENDING_APPROVAL' : 'RETURNED',
        step: 'SAFETY',
        action: dto.result === 'PASS' ? 'PASS' : 'RETURN',
        actorId: user.id,
        comment: dto.summary,
        data: dto.result === 'PASS' ? { approver: approverId ? { connect: { id: approverId } } : { disconnect: true } } : {},
      });
    });

    if (dto.result === 'PASS') {
      const msg = {
        requestId: id,
        type: 'NEED_APPROVE',
        title: `คำขอ ${req.requestNo} รออนุมัติ`,
        message: `ผ่านการประเมินความเสี่ยง (ระดับ${RISK_TH[dto.riskLevel]})`,
      };
      if (approverId) await this.notify.toUsers([approverId], msg);
      else await this.notify.toRole('APPROVER', msg);
    } else {
      await this.notifyReturned(req, 'จป.', dto.summary);
    }
  }

  /** ขั้นที่ 3: ผู้มีอำนาจอนุมัติ */
  async approve(user: AuthUser, id: number, dto: ApproveDto) {
    const req = await this.load(id, 'PENDING_APPROVAL');
    const isAssigned = req.approverId === user.id || (req.approverId === null && hasRole(user, 'APPROVER'));
    if (!isAssigned && !user.roles.includes('ADMIN')) {
      throw new ForbiddenException('คำขอนี้ไม่ได้อยู่ในความรับผิดชอบของคุณ');
    }
    if (dto.decision !== 'APPROVE' && !dto.comment?.trim()) {
      throw new BadRequestException('กรุณาระบุเหตุผล');
    }

    const to: RequestStatus = { APPROVE: 'PENDING_HR', REJECT: 'REJECTED', RETURN: 'RETURNED' }[dto.decision] as RequestStatus;
    await this.prisma.$transaction((tx) =>
      this.transition(tx, req, {
        to,
        step: 'APPROVER',
        action: dto.decision,
        actorId: user.id,
        comment: dto.comment,
        // Record who actually approved, in case another approver acted on an unassigned request.
        data: { approver: { connect: { id: user.id } } },
      }),
    );

    if (dto.decision === 'APPROVE') {
      await this.notify.toRole('HR', {
        requestId: id,
        type: 'NEED_HR',
        title: `คำขอ ${req.requestNo} อนุมัติแล้ว รอ HR ดำเนินการ`,
        message: `${req.applicantOrg} — ${req.visitorCount} คน`,
      });
    } else if (dto.decision === 'REJECT') {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'REJECTED',
        title: `คำขอ ${req.requestNo} ไม่ได้รับอนุมัติ`,
        message: dto.comment ?? '',
      });
    } else {
      await this.notifyReturned(req, 'ผู้อนุมัติ', dto.comment);
    }
  }

  /** ขั้นที่ 4: HR รับทราบ ออก QR ให้ผู้เข้าพื้นที่ทุกคน */
  async hrReview(user: AuthUser, id: number, dto: HrReviewDto) {
    const req = await this.load(id, 'PENDING_HR');
    if (dto.decision === 'RETURN' && !dto.comment?.trim()) {
      throw new BadRequestException('กรุณาระบุเหตุผลที่ส่งกลับแก้ไข');
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.decision === 'ACKNOWLEDGE') {
        const visitors = await tx.requestVisitor.findMany({ where: { requestId: id } });
        for (const v of visitors) {
          await tx.requestVisitor.update({ where: { id: v.id }, data: { qrToken: randomBytes(18).toString('base64url') } });
        }
      }
      await this.transition(tx, req, {
        to: dto.decision === 'ACKNOWLEDGE' ? 'APPROVED' : 'RETURNED',
        step: 'HR',
        action: dto.decision,
        actorId: user.id,
        comment: dto.comment,
        data: dto.decision === 'ACKNOWLEDGE' ? { approvedAt: new Date() } : {},
      });
    });

    if (dto.decision === 'ACKNOWLEDGE') {
      await this.notify.toUsers([req.requesterId], {
        requestId: id,
        type: 'APPROVED',
        title: `คำขอ ${req.requestNo} ได้รับอนุญาตแล้ว`,
        message: 'ดาวน์โหลด QR Code ให้ผู้เข้าพื้นที่ใช้แสดงที่ป้อม รปภ.',
      });
    } else {
      await this.notifyReturned(req, 'HR', dto.comment);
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

  /** Most specific matching rule wins: department + risk, then department, then risk, then catch-all. */
  private async pickApprover(req: Request, riskLevel: RiskLevel) {
    const rules = await this.prisma.approvalRule.findMany({
      where: {
        OR: [{ departmentId: req.departmentId }, { departmentId: null }],
        AND: [{ OR: [{ riskLevel }, { riskLevel: null }] }],
        approver: { isActive: true },
      },
    });
    const score = (r: (typeof rules)[number]) => (r.departmentId ? 2 : 0) + (r.riskLevel ? 1 : 0);
    rules.sort((a, b) => score(b) - score(a) || b.priority - a.priority);
    return rules[0]?.approverUserId ?? null;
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
