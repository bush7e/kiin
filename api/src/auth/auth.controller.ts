import { Body, Controller, Get, HttpCode, Post, Res, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { IsString, MinLength } from 'class-validator';
import { Response } from 'express';
import { AUTH_COOKIE, AuthUser, CurrentUser, Public } from '../common/auth';
import { PrismaService } from '../common/prisma.service';

class LoginDto {
  @IsString() username: string;
  @IsString() @MinLength(1) password: string;
}

class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(8) newPassword: string;
}

const SESSION_HOURS = 12;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.prisma.user.findUnique({
      where: { username: dto.username.trim() },
      include: { roles: true },
    });
    const ok = user?.isActive && user.passwordHash && (await bcrypt.compare(dto.password, user.passwordHash));
    if (!user || !ok) throw new UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');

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
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.me(payload);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(AUTH_COOKIE);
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
      roles: user.roles.map((r) => r.role),
    };
  }

  @Post('change-password')
  @HttpCode(204)
  async changePassword(@CurrentUser() auth: AuthUser, @Body() dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
    if (!user.passwordHash || !(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }
    await this.prisma.user.update({
      where: { id: auth.id },
      data: { passwordHash: await bcrypt.hash(dto.newPassword, 10) },
    });
  }
}
