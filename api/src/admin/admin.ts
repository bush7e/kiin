import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Prisma, RiskLevel, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { divisionLabel, hrmDepartmentCode, syncEmployee } from '../auth/employees';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { HrmService } from '../common/hrm.service';
import { PrismaService } from '../common/prisma.service';
import { safetyStepOn, setSafetyStep } from '../common/settings';
import { loadGeofence, saveGeofence } from '../gate/geofence';
import { activeRiskCriteria } from '../requests/risk';

const ROLE_CODES = Object.values(RoleCode);
const RISK_LEVELS = Object.values(RiskLevel);

class MasterDto {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(20) code?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() requiresOtherText?: boolean;
  @IsOptional() @IsBoolean() requiresBirthDate?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsIn(RISK_LEVELS) defaultRiskLevel?: RiskLevel;
}

class UserDto {
  @IsString() @MinLength(1) @MaxLength(20) employeeCode: string;
  @IsString() @MinLength(1) @MaxLength(50) username: string;
  @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @IsOptional() @IsString() @MaxLength(100) position?: string;
  @IsOptional() @IsInt() departmentId?: number | null;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsArray() @IsIn(ROLE_CODES, { each: true }) roles: RoleCode[];
  /** ป้อมที่ รปภ. ประจำ (ENTRANCE = ป้อม 1, FACTORY = ป้อม 2); null = ไม่กำหนด */
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY', null]) gate?: 'ENTRANCE' | 'FACTORY' | null;
  /** Required when creating; optional on update (blank = keep current). */
  @IsOptional() @IsString() @MinLength(8, { message: 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' }) password?: string;
  /** ฝ่ายที่คนนี้เป็นผู้จัดการ (ใช้เมื่อมีสิทธิ์ APPROVER); undefined = ไม่เปลี่ยน */
  @IsOptional() @IsArray() @IsInt({ each: true }) headOfDepartmentIds?: number[];
  /** หน่วยงานที่คนนี้ติดตามคำขอได้ (ใช้เมื่อมีสิทธิ์ TRACKER); undefined = ไม่เปลี่ยน */
  @IsOptional() @IsArray() @IsInt({ each: true }) trackedUnitIds?: number[];
}

class ImportEmployeeDto {
  @IsString() @MinLength(1) code: string;
  @IsArray() @IsIn(ROLE_CODES, { each: true }) roles: RoleCode[];
  @IsOptional() @IsIn(['ENTRANCE', 'FACTORY', null]) gate?: 'ENTRANCE' | 'FACTORY' | null;
  @IsOptional() @IsArray() @IsInt({ each: true }) headOfDepartmentIds?: number[];
  @IsOptional() @IsArray() @IsInt({ each: true }) trackedUnitIds?: number[];
}

class RuleDto {
  @IsOptional() @IsInt() departmentId?: number | null;
  @IsOptional() @IsIn(RISK_LEVELS) riskLevel?: RiskLevel | null;
  @IsInt() approverUserId: number;
  @IsOptional() @IsInt() priority?: number;
}

class UnitDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
}

/** Add a head to an approval unit: an existing user, or an employee found in CyberHRM (by code). */
class UnitHeadDto {
  @IsOptional() @IsInt() userId?: number;
  @IsOptional() @IsString() @MaxLength(40) employeeCode?: string;
}

/** Which master tables the generic CRUD may touch, and the fields each accepts. */
const MASTER = {
  departments: { model: 'department', fields: ['code', 'name', 'isActive'] },
  'visitor-types': { model: 'visitorType', fields: ['name', 'isActive', 'requiresOtherText', 'requiresBirthDate', 'sortOrder'] },
  areas: { model: 'area', fields: ['name', 'isActive', 'defaultRiskLevel'] },
  measures: { model: 'controlMeasure', fields: ['name', 'isActive'] },
  'risk-criteria': { model: 'riskCriterion', fields: ['name', 'isActive', 'sortOrder'] },
} as const;
type MasterKey = keyof typeof MASTER;

const userSelect = {
  id: true,
  employeeCode: true,
  username: true,
  fullName: true,
  position: true,
  departmentId: true,
  department: { select: { name: true } },
  email: true,
  phone: true,
  isActive: true,
  gate: true,
  trackedUnitIds: true,
  lastLoginAt: true,
  roles: { select: { role: true } },
} satisfies Prisma.UserSelect;

/** Department codes of the customer's approval units (ฝ่าย or ส่วน), in their order. */
const APPROVAL_UNIT_PREFIX = 'APV-';

/** Lookups every logged-in user needs (form dropdowns). */
@Controller('master')
export class MasterController {
  private divisionsCache?: { at: number; ids: number[] };

  constructor(
    private readonly prisma: PrismaService,
    private readonly hrm: HrmService,
  ) {}

  /**
   * ฝ่ายที่เลือกเป็นผู้อนุมัติได้ (ฝ่ายจาก CyberHRM) พร้อมชื่อผู้อนุมัติที่ระบบจะส่งให้ —
   * ฝ่ายถูกสร้างในระบบทันทีที่ดึงจาก HR จึงไม่ต้องรอให้ใครในฝ่ายนั้น login ก่อน
   */
  /** Which steps the approval chain has right now (the จป. step can be switched off). */
  @Get('workflow')
  async workflow() {
    return { safetyStep: await safetyStepOn(this.prisma) };
  }

  @Get('divisions')
  async divisions() {
    // The customer's own list of approval units (APV-xx, migration 20261212200000_approval_units) wins over HR's ฝ่าย list.
    const units = await this.prisma.department.findMany({ where: { isActive: true, code: { startsWith: APPROVAL_UNIT_PREFIX } }, select: { id: true } });
    let ids = units.length ? units.map((u) => u.id) : this.divisionsCache && Date.now() - this.divisionsCache.at < 10 * 60_000 ? this.divisionsCache.ids : null;
    if (!ids && this.hrm.enabled) {
      try {
        const divs = await this.hrm.divisions();
        const rows = await Promise.all(
          divs.map((d) =>
            this.prisma.department.upsert({
              where: { code: hrmDepartmentCode(d.id) },
              create: { code: hrmDepartmentCode(d.id), name: divisionLabel(d.name) },
              update: { name: divisionLabel(d.name) },
            }),
          ),
        );
        ids = rows.map((r) => r.id);
        this.divisionsCache = { at: Date.now(), ids };
      } catch {
        ids = null; // HR unreachable: fall back to the departments already in the system
      }
    }
    const departments = await this.prisma.department.findMany({
      where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: units.length ? { code: 'asc' } : { name: 'asc' },
      select: { id: true, name: true, code: true },
    });
    const [rules, approvers] = await Promise.all([
      this.prisma.approvalRule.findMany({ where: { departmentId: { not: null }, approver: { isActive: true } }, select: { departmentId: true, approver: { select: { id: true, fullName: true, position: true } } } }),
      this.prisma.user.findMany({ where: { isActive: true, roles: { some: { role: 'APPROVER' } } }, select: { id: true, fullName: true, position: true, departmentId: true } }),
    ]);
    return departments.map((d) => {
      // Same order the workflow uses: explicit rules, else the approvers belonging to that ฝ่าย.
      const fromRules = rules.filter((r) => r.departmentId === d.id).map((r) => r.approver);
      const heads = fromRules.length ? fromRules : approvers.filter((x) => x.departmentId === d.id);
      const unique = heads.filter((h, i) => heads.findIndex((x) => x.id === h.id) === i);
      return { ...d, approvers: unique.map((h) => ({ id: h.id, fullName: h.fullName, position: h.position })) };
    });
  }

  @Get()
  async all() {
    const [departments, visitorTypes, areas, measures, riskCriteria] = await Promise.all([
      this.prisma.department.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.visitorType.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.area.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.controlMeasure.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } }),
      activeRiskCriteria(this.prisma),
    ]);
    return { departments, visitorTypes, areas, measures, riskCriteria };
  }
}

@Controller('admin')
@Roles('HR')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hrm: HrmService,
  ) {}

  // ----- approval chain switches -----

  @Put('workflow')
  @Roles('ADMIN')
  async setWorkflow(@CurrentUser() user: AuthUser, @Body() body: { safetyStep?: unknown }) {
    if (typeof body.safetyStep !== 'boolean') throw new BadRequestException('safetyStep ต้องเป็น true / false');
    const before = await safetyStepOn(this.prisma);
    await setSafetyStep(this.prisma, body.safetyStep);
    await this.audit(user, 'setting', 0, 'UPDATE', { safetyStep: before }, { safetyStep: body.safetyStep });
    return { safetyStep: body.safetyStep };
  }

  // ----- พื้นที่ป้อม (geofence) -----

  @Get('geofence')
  @Roles('ADMIN')
  async geofence() {
    const fence = await loadGeofence(this.prisma);
    // Who changed the pins / switch, newest first.
    const logs = await this.prisma.auditLog.findMany({ where: { entity: 'setting', action: 'UPDATE' }, orderBy: { createdAt: 'desc' }, take: 100 });
    const mine = logs.filter((l) => l.newData && typeof l.newData === 'object' && 'geofence' in l.newData).slice(0, 10);
    const users = await this.prisma.user.findMany({ where: { id: { in: mine.map((l) => l.userId).filter((x): x is number => x != null) } }, select: { id: true, fullName: true } });
    const history = mine.map((l) => {
      const n = (l.newData as { geofence: { enabled: boolean } }).geofence;
      const o = (l.oldData as { geofence?: { enabled: boolean } } | null)?.geofence;
      return { at: l.createdAt, by: users.find((u) => u.id === l.userId)?.fullName ?? '-', enabled: n.enabled, switched: o ? o.enabled !== n.enabled : false };
    });
    return { ...fence, history };
  }

  @Put('geofence')
  @Roles('ADMIN')
  async setGeofence(@CurrentUser() user: AuthUser, @Body() body: { enabled?: unknown; gates?: Record<string, unknown> }) {
    const before = await loadGeofence(this.prisma);
    const after = await saveGeofence(this.prisma, body ?? {});
    await this.audit(user, 'setting', 0, 'UPDATE', { geofence: before }, { geofence: after });
    return after;
  }

  // ----- master data -----

  @Get('master/:entity')
  listMaster(@Param('entity') entity: string) {
    const { model } = this.master(entity);
    return (this.prisma[model] as any).findMany({ orderBy: { id: 'asc' } });
  }

  @Post('master/:entity')
  async createMaster(@CurrentUser() user: AuthUser, @Param('entity') entity: string, @Body() dto: MasterDto) {
    const { model, fields } = this.master(entity);
    const data = this.pick(dto, fields);
    if (model === 'department' && !data.code) throw new BadRequestException('กรุณาระบุรหัสหน่วยงาน');
    // Criteria get a generated, never-changing code; assessments store it instead of the editable name.
    if (model === 'riskCriterion') data.code = `c${Date.now().toString(36)}`;
    const row = await (this.prisma[model] as any).create({ data });
    await this.audit(user, model, row.id, 'CREATE', null, row);
    return row;
  }

  @Put('master/:entity/:id')
  async updateMaster(
    @CurrentUser() user: AuthUser,
    @Param('entity') entity: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MasterDto,
  ) {
    const { model, fields } = this.master(entity);
    const delegate = this.prisma[model] as any;
    const before = await delegate.findUniqueOrThrow({ where: { id } });
    const row = await delegate.update({ where: { id }, data: this.pick(dto, fields) });
    await this.audit(user, model, id, 'UPDATE', before, row);
    return row;
  }

  // ----- users -----

  @Get('users')
  async users() {
    const [rows, heads] = await Promise.all([
      this.prisma.user.findMany({ select: { ...userSelect, passwordHash: true }, orderBy: { id: 'asc' } }),
      this.headRules(),
    ]);
    // HRM = employee who logs in with CyberHRM; LOCAL = account with a password kept in this system.
    return rows.map(({ passwordHash, ...u }) => ({
      ...u,
      source: passwordHash ? 'LOCAL' : 'HRM',
      headOf: heads.filter((h) => h.approverUserId === u.id).map((h) => ({ id: h.department!.id, name: h.department!.name })),
    }));
  }

  /** ค้นหาพนักงานจาก CyberHRM เพื่อเพิ่มเป็นผู้ใช้และกำหนดสิทธิ์ ก่อนที่เขาจะ login ครั้งแรก */
  @Get('hrm/employees')
  async searchEmployees(@Query('q') q = '') {
    if (q.trim().length < 2) throw new BadRequestException('พิมพ์รหัสพนักงานหรือชื่ออย่างน้อย 2 ตัวอักษร');
    const employees = await this.hrm.search(q);
    const [users, heads] = await Promise.all([
      this.prisma.user.findMany({
        where: { employeeCode: { in: employees.map((e) => e.code) } },
        select: { id: true, employeeCode: true, gate: true, trackedUnitIds: true, roles: { select: { role: true } } },
      }),
      this.headRules(),
    ]);
    return employees.map((e) => {
      const u = users.find((x) => x.employeeCode === e.code);
      return {
        ...e,
        userId: u?.id ?? null,
        roles: u?.roles.map((r) => r.role) ?? [],
        gate: u?.gate ?? null,
        trackedUnitIds: u?.trackedUnitIds ?? [],
        headOfDepartmentIds: u ? heads.filter((h) => h.approverUserId === u.id).map((h) => h.departmentId!) : [],
      };
    });
  }

  @Post('hrm/employees')
  @Roles('ADMIN')
  async importEmployee(@CurrentUser() user: AuthUser, @Body() dto: ImportEmployeeDto) {
    const emp = await this.hrm.findActive(dto.code);
    if (!emp) throw new BadRequestException('ไม่พบพนักงานรหัสนี้ หรือพนักงานพ้นสภาพแล้ว');
    const row = await this.prisma.$transaction(async (tx) => {
      const u = await syncEmployee(tx, emp, dto.roles);
      await tx.userRole.deleteMany({ where: { userId: u.id } });
      await tx.userRole.createMany({ data: dto.roles.map((role) => ({ userId: u.id, role })) });
      await this.applyHeadOf(tx, u.id, dto.roles, dto.headOfDepartmentIds);
      return tx.user.update({ where: { id: u.id }, data: { isActive: true, ...this.gateField(dto), ...(await this.trackerField(tx, dto)) }, select: userSelect });
    });
    await this.audit(user, 'user', row.id, 'IMPORT_HRM', null, row);
    return row;
  }

  @Post('users')
  @Roles('ADMIN')
  async createUser(@CurrentUser() user: AuthUser, @Body() dto: UserDto) {
    if (!dto.password) throw new BadRequestException('กรุณากำหนดรหัสผ่าน');
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { ...this.userFields(dto), ...this.gateField(dto), ...(await this.trackerField(tx, dto)), passwordHash, roles: { create: dto.roles.map((role) => ({ role })) } },
        select: userSelect,
      });
      await this.applyHeadOf(tx, created.id, dto.roles, dto.headOfDepartmentIds);
      return created;
    });
    await this.audit(user, 'user', row.id, 'CREATE', null, row);
    return row;
  }

  @Put('users/:id')
  @Roles('ADMIN')
  async updateUser(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UserDto) {
    if (id === user.id && !dto.roles.includes('ADMIN') && user.roles.includes('ADMIN')) {
      throw new BadRequestException('ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบของตัวเองได้');
    }
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { ...userSelect, passwordHash: true } });
    const isHrm = !before.passwordHash;
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await this.applyHeadOf(tx, id, dto.roles, dto.headOfDepartmentIds);
      return tx.user.update({
        where: { id },
        data: {
          // Employee profile and password belong to CyberHRM; only roles and the active flag are edited here.
          ...(isHrm ? { isActive: dto.isActive ?? true } : this.userFields(dto)),
          ...this.gateField(dto),
          ...(await this.trackerField(tx, dto)),
          ...(!isHrm && dto.password && { passwordHash: await bcrypt.hash(dto.password, 10) }),
          roles: { create: dto.roles.map((role) => ({ role })) },
        },
        select: userSelect,
      });
    });
    const { passwordHash: _hash, ...beforeSafe } = before;
    await this.audit(user, 'user', id, 'UPDATE', beforeSafe, row);
    return row;
  }

  // ----- approval units (ฝ่าย / ส่วน in the form) — ADMIN + HR (user, 14 ธ.ค. 2569) -----

  /** New unit: next APV-NN code, so it shows in the form's list and the "ผู้จัดการฝ่าย" tab. */
  @Post('units')
  async createUnit(@CurrentUser() user: AuthUser, @Body() dto: UnitDto) {
    const name = dto.name.trim().replace(/\s+/g, ' ');
    const units = await this.prisma.department.findMany({ where: { code: { startsWith: APPROVAL_UNIT_PREFIX } }, select: { id: true, code: true, name: true, isActive: true } });
    const same = units.find((u) => u.name.replace(/\s+/g, '') === name.replace(/\s+/g, ''));
    if (same?.isActive) throw new BadRequestException(`มี "${same.name}" อยู่แล้ว`);
    // A unit closed earlier under the same name is opened again (keeps its heads and old requests).
    if (same) {
      const row = await this.prisma.department.update({ where: { id: same.id }, data: { isActive: true, name } });
      await this.audit(user, 'department', row.id, 'REOPEN', same, row);
      return row;
    }
    const next = Math.max(0, ...units.map((u) => Number(u.code.slice(APPROVAL_UNIT_PREFIX.length)) || 0)) + 1;
    const row = await this.prisma.department.create({ data: { code: `${APPROVAL_UNIT_PREFIX}${String(next).padStart(2, '0')}`, name } });
    await this.audit(user, 'department', row.id, 'CREATE', null, row);
    return row;
  }

  @Put('units/:id')
  async renameUnit(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UnitDto) {
    const before = await this.unit(id);
    const row = await this.prisma.department.update({ where: { id }, data: { name: dto.name.trim().replace(/\s+/g, ' ') } });
    await this.audit(user, 'department', id, 'UPDATE', before, row);
    return row;
  }

  /** Close a unit: hidden from the form and the tab; requests that used it keep it. */
  @Delete('units/:id')
  @HttpCode(204)
  async closeUnit(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const before = await this.unit(id);
    if ((await this.prisma.department.count({ where: { isActive: true, code: { startsWith: APPROVAL_UNIT_PREFIX } } })) <= 1) {
      throw new BadRequestException('ต้องเหลืออย่างน้อย 1 ฝ่าย');
    }
    await this.prisma.department.update({ where: { id }, data: { isActive: false } });
    await this.audit(user, 'department', id, 'CLOSE', before, { ...before, isActive: false });
  }

  /**
   * Make someone a head of the unit. They get the APPROVER role if they lack it (and REQUESTER when new);
   * an employee picked from CyberHRM is added as a user first. Other roles are left alone.
   */
  @Post('units/:id/heads')
  async addUnitHead(@CurrentUser() actor: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UnitHeadDto) {
    const unit = await this.unit(id);
    if (!dto.userId && !dto.employeeCode?.trim()) throw new BadRequestException('กรุณาเลือกพนักงาน');
    const result = await this.prisma.$transaction(async (tx) => {
      let userId = dto.userId ?? 0;
      if (!userId) {
        const emp = await this.hrm.findActive(dto.employeeCode!.trim());
        if (!emp) throw new BadRequestException('ไม่พบพนักงานรหัสนี้ใน HR หรือพนักงานพ้นสภาพแล้ว');
        userId = (await syncEmployee(tx, emp, ['REQUESTER', 'APPROVER'])).id;
      }
      const u = await tx.user.findUnique({ where: { id: userId }, include: { roles: true } });
      if (!u) throw new BadRequestException('ไม่พบผู้ใช้นี้');
      if (!u.isActive) throw new BadRequestException(`บัญชีของ ${u.fullName} ถูกปิดใช้งานอยู่`);
      const grantedRole = !u.roles.some((r) => r.role === 'APPROVER');
      if (grantedRole) await tx.userRole.create({ data: { userId, role: 'APPROVER' } });
      const exists = await tx.approvalRule.findFirst({ where: { departmentId: id, riskLevel: null, approverUserId: userId } });
      if (exists) throw new BadRequestException(`${u.fullName} เป็นผู้จัดการของ${unit.name}อยู่แล้ว`);
      const rule = await tx.approvalRule.create({ data: { departmentId: id, riskLevel: null, approverUserId: userId } });
      return { rule, user: { id: u.id, fullName: u.fullName }, grantedRole };
    });
    await this.audit(actor, 'approvalRule', result.rule.id, 'CREATE', null, { ...result.rule, unit: unit.name, grantedApproverRole: result.grantedRole });
    return result;
  }

  private async unit(id: number) {
    const d = await this.prisma.department.findUnique({ where: { id } });
    if (!d || !d.code.startsWith(APPROVAL_UNIT_PREFIX)) throw new BadRequestException('ไม่พบฝ่ายนี้ในรายการสายอนุมัติ');
    return d;
  }

  // ----- approval routing -----

  @Get('approval-rules')
  rules() {
    return this.prisma.approvalRule.findMany({
      include: { department: { select: { name: true } }, approver: { select: { fullName: true } } },
      orderBy: { id: 'asc' },
    });
  }

  @Post('approval-rules')
  async createRule(@CurrentUser() user: AuthUser, @Body() dto: RuleDto) {
    const approver = await this.prisma.user.findFirst({
      where: { id: dto.approverUserId, roles: { some: { role: 'APPROVER' } } },
    });
    if (!approver) throw new BadRequestException('ผู้ใช้ที่เลือกไม่มีสิทธิ์ผู้อนุมัติ');
    const row = await this.prisma.approvalRule.create({
      data: {
        departmentId: dto.departmentId ?? null,
        riskLevel: dto.riskLevel ?? null,
        approverUserId: dto.approverUserId,
        priority: dto.priority ?? 0,
      },
    });
    await this.audit(user, 'approvalRule', row.id, 'CREATE', null, row);
    return row;
  }

  @Delete('approval-rules/:id')
  @HttpCode(204)
  async deleteRule(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    const before = await this.prisma.approvalRule.delete({ where: { id } });
    await this.audit(user, 'approvalRule', id, 'DELETE', before, null);
  }

  @Get('audit-logs')
  auditLogs() {
    return this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  /** Rules that name a ฝ่าย manager outright (no risk-level condition). */
  private headRules() {
    return this.prisma.approvalRule.findMany({
      where: { departmentId: { not: null }, riskLevel: null },
      select: { approverUserId: true, departmentId: true, department: { select: { id: true, name: true } } },
    });
  }

  /**
   * Makes userId a manager of exactly departmentIds. A ฝ่าย may have several managers (any one can approve);
   * other people's rows are never touched. Rules with a risk level are left alone. Without the APPROVER role
   * the user manages nothing. undefined keeps things as they are (unless APPROVER was removed).
   */
  private async applyHeadOf(tx: Prisma.TransactionClient, userId: number, roles: RoleCode[], departmentIds?: number[]) {
    const ids = roles.includes('APPROVER') ? departmentIds : [];
    if (ids === undefined) return;
    const unique = [...new Set(ids)];
    if ((await tx.department.count({ where: { id: { in: unique } } })) !== unique.length) {
      throw new BadRequestException('ไม่พบฝ่ายที่เลือก กรุณารีเฟรชหน้า');
    }
    await tx.approvalRule.deleteMany({
      where: { approverUserId: userId, riskLevel: null, AND: [{ departmentId: { not: null } }, { departmentId: { notIn: unique } }] },
    });
    for (const departmentId of unique) {
      const exists = await tx.approvalRule.findFirst({ where: { departmentId, riskLevel: null, approverUserId: userId } });
      if (!exists) await tx.approvalRule.create({ data: { departmentId, riskLevel: null, approverUserId: userId } });
    }
  }

  private master(entity: string) {
    const def = MASTER[entity as MasterKey];
    if (!def) throw new BadRequestException('ไม่รู้จักข้อมูลประเภทนี้');
    return def;
  }

  private pick(dto: MasterDto, fields: readonly string[]) {
    return Object.fromEntries(
      fields.filter((f) => dto[f as keyof MasterDto] !== undefined).map((f) => [f, dto[f as keyof MasterDto]]),
    );
  }

  /** Only a security guard has a gate; undefined means "leave as is". */
  private gateField(dto: { roles: RoleCode[]; gate?: 'ENTRANCE' | 'FACTORY' | null }) {
    if (!dto.roles.includes('SECURITY')) return { gate: null };
    return dto.gate === undefined ? {} : { gate: dto.gate };
  }

  /** Units a TRACKER follows; without the role they are emptied (the API reads only this list, see common/tracker.ts). */
  private async trackerField(tx: Prisma.TransactionClient, dto: { roles: RoleCode[]; trackedUnitIds?: number[] }) {
    if (!dto.roles.includes('TRACKER')) return { trackedUnitIds: [] };
    if (dto.trackedUnitIds === undefined) return {};
    const ids = [...new Set(dto.trackedUnitIds)];
    if (!ids.length) throw new BadRequestException('เลือกหน่วยงานที่จะให้ติดตามอย่างน้อย 1 หน่วยงาน');
    if ((await tx.department.count({ where: { id: { in: ids } } })) !== ids.length) throw new BadRequestException('ไม่พบหน่วยงานที่เลือก กรุณารีเฟรชหน้า');
    return { trackedUnitIds: ids };
  }

  private userFields(dto: UserDto) {
    return {
      employeeCode: dto.employeeCode.trim(),
      username: dto.username.trim(),
      fullName: dto.fullName.trim(),
      position: dto.position?.trim() || null,
      departmentId: dto.departmentId ?? null,
      email: dto.email?.trim() || null,
      phone: dto.phone?.trim() || null,
      isActive: dto.isActive ?? true,
    };
  }

  private audit(user: AuthUser, entity: string, entityId: number, action: string, oldData: unknown, newData: unknown) {
    return this.prisma.auditLog.create({
      data: {
        userId: user.id,
        entity,
        entityId: String(entityId),
        action,
        oldData: (oldData ?? undefined) as Prisma.InputJsonValue | undefined,
        newData: (newData ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}
