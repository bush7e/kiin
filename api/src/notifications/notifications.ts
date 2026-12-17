import { Controller, Get, HttpCode, Injectable, Param, ParseIntPipe, Post } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { AuthUser, CurrentUser } from '../common/auth';
import { PrismaService } from '../common/prisma.service';

interface NotifyInput {
  requestId?: number;
  type: string;
  title: string;
  message: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** In-app notifications. Email / LINE Messaging API delivery plugs in here later. */
  async toUsers(userIds: number[], input: NotifyInput) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    await this.prisma.notification.createMany({
      data: ids.map((userId) => ({ userId, ...input })),
    });
  }

  async toRole(role: RoleCode, input: NotifyInput) {
    const users = await this.prisma.user.findMany({
      where: { isActive: true, roles: { some: { role } } },
      select: { id: true },
    });
    await this.toUsers(users.map((u) => u.id), input);
  }

  /**
   * ผู้ติดตามคำขอ of the request's unit (user, 17 ธ.ค. 2569): a new request and every status change the requester is told about.
   * The requester is left out — they get their own message. Gate scans are not announced.
   */
  async toTrackers(req: { id: number; requesterId: number; approvalDepartmentId: number | null }, input: Omit<NotifyInput, 'requestId'>) {
    if (!req.approvalDepartmentId) return;
    const users = await this.prisma.user.findMany({
      where: { isActive: true, id: { not: req.requesterId }, trackedUnitIds: { has: req.approvalDepartmentId } },
      select: { id: true },
    });
    await this.toUsers(users.map((u) => u.id), { ...input, requestId: req.id });
  }
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { sentAt: 'desc' },
        take: 30,
        include: { request: { select: { requestNo: true } } },
      }),
      this.prisma.notification.count({ where: { userId: user.id, isRead: false } }),
    ]);
    return { items, unread };
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    await this.prisma.notification.updateMany({
      where: { id, userId: user.id },
      data: { isRead: true, readAt: new Date() },
    });
  }

  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentUser() user: AuthUser) {
    await this.prisma.notification.updateMany({
      where: { userId: user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }
}
