import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Role } from './schemas';

export interface AuthUser { id: string; role: Role; email: string; }
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest<Request & { user: AuthUser }>().user);
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('A valid access token is required.');
    try {
      const payload = this.jwt.verify<AuthUser>(header.slice(7));
      request.user = payload;
      return true;
    } catch {
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!roles?.length) return true;
    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException('Your role does not have access to this action.');
    return true;
  }
}

export const assertOwnerOrAdmin = (ownerId: { toString(): string } | string, user: AuthUser) => {
  if (user.role !== 'admin' && ownerId.toString() !== user.id) throw new ForbiddenException('You can only manage your own content.');
};

export const assertOwner = (ownerId: { toString(): string } | string, user: AuthUser) => {
  if (ownerId.toString() !== user.id) throw new ForbiddenException('Only the author can edit or accept this content.');
};
