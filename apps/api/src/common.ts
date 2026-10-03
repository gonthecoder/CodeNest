import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  PipeTransform,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import type { Model } from 'mongoose';
import { User } from './auth/schemas/user.schema';
import {
  AccessTokenRequiredException,
  AccountUnavailableException,
  InvalidAccessTokenException,
  SessionExpiredException,
} from './common/exceptions';
import { type Role } from './common/types/domain.types';

export interface AuthUser {
  id: string;
  role: Role;
  email: string;
}
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<Request & { user: AuthUser }>().user,
);
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer '))
      throw new AccessTokenRequiredException();
    let payload: AuthUser;
    try {
      payload = this.jwt.verify<AuthUser>(header.slice(7));
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        error.name === 'TokenExpiredError'
      )
        throw new SessionExpiredException(error);
      throw new InvalidAccessTokenException(error);
    }
    if (!/^[a-f\d]{24}$/i.test(payload.id))
      throw new InvalidAccessTokenException();

    const user = await this.users
      .findOne({ _id: payload.id, deactivated: false, emailVerified: true })
      .select('email role')
      .lean();
    if (!user) throw new AccountUnavailableException();
    request.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
    };
    return true;
  }
}

@Injectable()
export class ParseMongoIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^[a-f\d]{24}$/i.test(value))
      throw new BadRequestException('A valid MongoDB identifier is required.');
    return value;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user || !roles.includes(user.role))
      throw new ForbiddenException(
        'Your role does not have access to this action.',
      );
    return true;
  }
}

export const assertOwnerOrAdmin = (
  ownerId: { toString(): string } | string,
  user: AuthUser,
) => {
  if (user.role !== 'admin' && ownerId.toString() !== user.id)
    throw new ForbiddenException('You can only manage your own content.');
};

export const assertOwner = (
  ownerId: { toString(): string } | string,
  user: AuthUser,
) => {
  if (ownerId.toString() !== user.id)
    throw new ForbiddenException(
      'Only the author can edit or accept this content.',
    );
};
