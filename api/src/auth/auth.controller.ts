import { BadRequestException, Body, Controller, Get, HttpCode, Post, Res, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { IsString, MinLength } from 'class-validator';
import { Response } from 'express';
import { AUTH_COOKIE, AuthUser, CurrentUser, Public } from '../common/auth';
import { HrmService } from '../common/hrm.service';
import { PrismaService } from '../common/prisma.service';
import { syncEmployee } from './employees';

class LoginDto {
  @IsString() username: string;
  @IsString() @MinLength(1) password: string;
}

class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(8) newPassword: string;
}

const SESSION_HOURS = 12;

/** Cookie path = the sub-path of PUBLIC_URL (e.g. /enter), so the session cookie is not sent to other apps on the same host. */
function cookiePath(): string {
  try {
    const p = new URL(process.env.PUBLIC_URL ?? '').pathname.replace(/\/+$/, '');
    return p || '/';
  } catch {
    return '/';
  }
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly hrm: HrmService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.authenticate(dto.username.trim(), dto.password);

    const payload: AuthUser = {
      id: user.id,
      fullName: user.fullName,
      departmentId: user.departmentId,
      roles: user.roles.map((r) => r.role),
    };
    const token = this.jwt.sign(payload, { expiresIn: `${SESSION_HOURS}h` });
    res.cookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_HOURS * 3600 * 1000,
      path: cookiePath(),
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.me(payload);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(AUTH_COOKIE, { path: cookiePath() });
  }

  /**
   * Local accounts (admin, outsourced guards…) have a password hash and are checked here;
   * everyone else is an employee checked live against CyberHRM (PersonCode + Pws) and synced.
   */
  private async authenticate(username: string, password: string) {
    const invalid = new UnauthorizedException('รหัสพนักงาน / ชื่อผู้ใช้ หรือรหัสผ่านไม่ถูกต้อง');
    const local = await this.prisma.user.findUnique({ where: { username }, include: { roles: true } });

    if (local?.passwordHash) {
      if (!(await bcrypt.compare(password, local.passwordHash))) throw invalid;
      if (!local.isActive) throw new UnauthorizedException('บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
      return local;
    }
    if (!this.hrm.enabled) throw invalid;

    const result = await this.hrm.verify(username, password);
    if (result.status === 'resigned') {
      if (local) await this.prisma.user.update({ where: { id: local.id }, data: { isActive: false } });
      throw new UnauthorizedException('พนักงานพ้นสภาพแล้ว ไม่สามารถเข้าใช้งานได้');
    }
    if (result.status !== 'ok') throw invalid;
    const user = await syncEmployee(this.prisma, result.employee);
    if (!user.isActive) throw new UnauthorizedException('บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
    return user;
  }

  @Get('me')
  async me(@CurrentUser() auth: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: auth.id },
      include: { roles: true, department: true },
    });
    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      position: user.position,
      email: user.email,
      phone: user.phone,
      department: user.department,
      gate: user.gate,
      roles: user.roles.map((r) => r.role),
      source: user.passwordHash ? 'LOCAL' : 'HRM',
    };
  }

  @Post('change-password')
  @HttpCode(204)
  async changePassword(@CurrentUser() auth: AuthUser, @Body() dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (!user.passwordHash) throw new BadRequestException('บัญชีพนักงานใช้รหัสผ่านของระบบ HR กรุณาเปลี่ยนรหัสผ่านที่ CyberHRM');
    if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }
    await this.prisma.user.update({
      where: { id: auth.id },
      data: { passwordHash: await bcrypt.hash(dto.newPassword, 10) },
    });
  }
}
