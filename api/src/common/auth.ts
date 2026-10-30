import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { RoleCode } from '@prisma/client';
import { Request } from 'express';

export const AUTH_COOKIE = 'svp_token';

export interface AuthUser {
  id: number;
  fullName: string;
  departmentId: number | null;
  roles: RoleCode[];
}

const IS_PUBLIC = 'isPublic';
const ROLES = 'roles';

/** Route needs no login. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Route needs at least one of these roles. ADMIN always passes. */
export const Roles = (...roles: RoleCode[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

export function hasRole(user: AuthUser, ...roles: RoleCode[]) {
  return user.roles.includes('ADMIN') || roles.some((r) => user.roles.includes(r));
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = req.cookies?.[AUTH_COOKIE];
    if (!token) throw new UnauthorizedException('กรุณาเข้าสู่ระบบ');
    try {
      const { id, fullName, departmentId, roles } = this.jwt.verify<AuthUser>(token);
      req.user = { id, fullName, departmentId, roles };
    } catch {
      throw new UnauthorizedException('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }

    const roles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES, targets);
    if (roles?.length && !hasRole(req.user, ...roles)) {
      throw new ForbiddenException('คุณไม่มีสิทธิ์ใช้งานส่วนนี้');
    }
    return true;
  }
}
