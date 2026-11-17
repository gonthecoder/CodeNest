import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import type { Response } from 'express';
import { Model, Types } from 'mongoose';
import {
  AccountUnavailableException,
  EmailAlreadyExistsException,
  EmailVerificationRequiredException,
  EmailVerificationUnavailableException,
  InvalidCredentialsException,
  InvalidEmailVerificationTokenException,
  InvalidPasswordResetTokenException,
  InvalidRefreshSessionException,
} from '../common/exceptions';
import { isDuplicateKeyError } from '../common/utils/mongo-errors';
import { googleAuthConfigured, sepayConfigured } from '../config';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/types/notification.types';
import { ObjectStorageService } from '../storage/object-storage.service';
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/authentication.dto';
import { toPublicUser } from './public-user';
import { RefreshSession } from './schemas/refresh-session.schema';
import { User } from './schemas/user.schema';

/** Options for the auth cookies (refresh session and Google transaction). */
export function authCookieOptions() {
  const production = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: production,
    sameSite: production ? ('none' as const) : ('lax' as const),
    path: '/auth',
  };
}

/** Credentials, email verification, password reset and refresh sessions. */
@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name)
    private readonly refreshSessions: Model<RefreshSession>,
    private readonly jwt: JwtService,
    private readonly storage: ObjectStorageService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.users.exists({
      email: dto.email.toLowerCase(),
    });
    if (existing) throw new EmailAlreadyExistsException();
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });
    let user;
    try {
      user = await this.users.create({
        ...dto,
        email: dto.email.toLowerCase(),
        passwordHash,
        tutorApproval: dto.requestedRole === 'tutor' ? 'pending' : 'none',
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new EmailAlreadyExistsException();
      throw error;
    }
    const delivery = await this.sendVerificationEmail(user);
    return {
      user: toPublicUser(user),
      message:
        delivery.status === 'sent'
          ? 'Check your email to verify your CodeNest account.'
          : delivery.status === 'failed'
            ? 'Your account was created, but the verification email could not be sent. Try resending it from the sign-in page.'
            : 'Email delivery is not configured. Use the development verification link below.',
      verificationDelivery:
        delivery.status === 'sent' ? ('sent' as const) : ('failed' as const),
      verificationUrl: delivery.verificationUrl,
    };
  }

  async sendVerificationEmail(user: User & { _id: Types.ObjectId }) {
    const token = this.jwt.sign(
      { sub: user._id.toString(), type: 'verify-email' },
      { secret: this.emailVerificationSecret(), expiresIn: '24h' },
    );
    const url = `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/verify-email?token=${encodeURIComponent(token)}`;
    const delivery = await this.email.sendVerification({
      userId: user._id.toString(),
      email: user.email,
      verificationUrl: url,
    });
    return {
      status: delivery.status,
      verificationUrl:
        delivery.status === 'not_configured' &&
        process.env.NODE_ENV !== 'production'
          ? url
          : undefined,
    };
  }

  private emailVerificationSecret() {
    const secret = process.env.EMAIL_VERIFICATION_SECRET;
    if (secret) return secret;
    if (process.env.NODE_ENV === 'production')
      throw new EmailVerificationUnavailableException();
    return (
      process.env.JWT_ACCESS_SECRET || 'development-email-verification-secret'
    );
  }

  capabilities() {
    return {
      google: googleAuthConfigured(),
      smtp: this.email.configured,
      sepay: sepayConfigured(),
      r2: this.storage.configured,
    };
  }

  async resendVerification(dto: EmailDto) {
    const user = await this.users.findOne({
      email: dto.email.toLowerCase(),
      deactivated: false,
    });
    if (!user || user.emailVerified)
      return {
        message:
          'If this account needs verification, a new email will be sent.',
      };
    await this.sendVerificationEmail(user);
    return {
      message: 'If this account needs verification, a new email will be sent.',
    };
  }

  async verifyEmail(token: string) {
    let payload: { sub: string; type: string };
    try {
      payload = this.jwt.verify<{ sub: string; type: string }>(token, {
        secret: this.emailVerificationSecret(),
      });
    } catch (error) {
      throw new InvalidEmailVerificationTokenException(error);
    }
    if (payload.type !== 'verify-email' || !payload.sub)
      throw new InvalidEmailVerificationTokenException();

    const user = await this.users.findById(payload.sub);
    if (!user || user.deactivated)
      throw new InvalidEmailVerificationTokenException();
    if (!user.emailVerified) {
      user.emailVerified = true;
      await user.save();
      if (user.requestedRole === 'tutor' && user.tutorApproval === 'pending')
        await this.notifyAdminsOfTutorApplication(user);
    }
    return { message: 'Your email is verified. You can now sign in.' };
  }

  async forgotPassword(dto: EmailDto) {
    const message =
      'If an active password account exists for this email, a reset link will be sent.';
    const user = await this.users.findOne({
      email: dto.email.toLowerCase(),
      deactivated: false,
    });
    if (!user?.passwordHash) return { message };

    const token = this.jwt.sign(
      {
        sub: user._id.toString(),
        type: 'password-reset',
        passwordVersion: this.passwordVersion(user.passwordHash),
      },
      { secret: this.emailVerificationSecret(), expiresIn: '1h' },
    );
    const resetUrl = `${process.env.WEB_ORIGIN || 'http://localhost:5173'}/reset-password?token=${encodeURIComponent(token)}`;
    const delivery = await this.email.sendPasswordReset({
      userId: user._id.toString(),
      email: user.email,
      resetUrl,
    });
    return {
      message,
      resetUrl:
        delivery.status === 'not_configured' &&
        process.env.NODE_ENV !== 'production'
          ? resetUrl
          : undefined,
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    let payload: {
      sub: string;
      type: string;
      passwordVersion: string;
    };
    try {
      payload = this.jwt.verify(dto.token, {
        secret: this.emailVerificationSecret(),
      });
    } catch (error) {
      throw new InvalidPasswordResetTokenException(error);
    }
    if (
      payload.type !== 'password-reset' ||
      !payload.sub ||
      !payload.passwordVersion
    )
      throw new InvalidPasswordResetTokenException();

    const user = await this.users.findOne({
      _id: payload.sub,
      deactivated: false,
    });
    if (
      !user?.passwordHash ||
      this.passwordVersion(user.passwordHash) !== payload.passwordVersion
    )
      throw new InvalidPasswordResetTokenException();

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });
    await this.refreshSessions.updateMany(
      { userId: user._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
    const updated = await this.users.updateOne(
      {
        _id: user._id,
        passwordHash: user.passwordHash,
        deactivated: false,
      },
      { $set: { passwordHash } },
    );
    if (updated.modifiedCount !== 1)
      throw new InvalidPasswordResetTokenException();
    return { message: 'Your password has been reset. You can now sign in.' };
  }

  private passwordVersion(passwordHash: string) {
    return createHash('sha256').update(passwordHash).digest('base64url');
  }

  private async notifyAdminsOfTutorApplication(
    user: User & { _id: Types.ObjectId },
  ) {
    const adminIds = await this.notifications.activeAdminIds();
    await this.notifications.createManyNotifications(
      adminIds.map((recipientId) => ({
        recipientId,
        actorId: user._id.toString(),
        type: NotificationType.TUTOR_APPLICATION_PENDING,
        title: 'Review the pending tutor application',
        entityType: 'system' as const,
        entityId: user._id.toString(),
        dedupeKey: `tutor-application-pending:${user._id.toString()}`,
      })),
    );
  }

  async createSession(
    user: User & { _id: Types.ObjectId },
    response: Response,
  ) {
    const accessToken = this.jwt.sign(
      { id: user._id.toString(), role: user.role, email: user.email },
      { expiresIn: '15m' },
    );
    const refreshSecret = randomBytes(48).toString('base64url');
    const refreshSession = await this.refreshSessions.create({
      userId: user._id,
      tokenHash: await argon2.hash(refreshSecret, { type: argon2.argon2id }),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14),
    });
    response.cookie(
      'codenest_refresh',
      `${refreshSession._id.toString()}.${refreshSecret}`,
      {
        ...authCookieOptions(),
        maxAge: 1000 * 60 * 60 * 24 * 14,
      },
    );
    return { accessToken, user: toPublicUser(user) };
  }

  async login(dto: LoginDto, response: Response) {
    const user = await this.users.findOne({
      email: dto.email.toLowerCase(),
      deactivated: false,
    });
    if (
      !user?.passwordHash ||
      !(await argon2.verify(user.passwordHash, dto.password))
    )
      throw new InvalidCredentialsException();
    if (!user.emailVerified) throw new EmailVerificationRequiredException();
    return this.createSession(user, response);
  }

  async refresh(rawRefresh: string | undefined, response: Response) {
    const parsed = this.parseRefreshCookie(rawRefresh);
    if (!parsed) throw new InvalidRefreshSessionException();
    const session = await this.refreshSessions.findOne({
      _id: parsed.id,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
    if (!session || !(await argon2.verify(session.tokenHash, parsed.secret)))
      throw new InvalidRefreshSessionException();
    const revoked = await this.refreshSessions.updateOne(
      { _id: session._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
    if (revoked.modifiedCount !== 1) throw new InvalidRefreshSessionException();
    const user = await this.users.findById(session.userId);
    if (!user || user.deactivated) throw new AccountUnavailableException();
    return this.createSession(user, response);
  }

  async logout(rawRefresh: string | undefined, response: Response) {
    const parsed = this.parseRefreshCookie(rawRefresh);
    if (parsed) {
      const session = await this.refreshSessions.findOne({
        _id: parsed.id,
        revokedAt: { $exists: false },
      });
      if (session && (await argon2.verify(session.tokenHash, parsed.secret)))
        await this.refreshSessions.updateOne(
          { _id: session._id, revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date() } },
        );
    }
    response.clearCookie('codenest_refresh', authCookieOptions());
    return { message: 'Signed out.' };
  }

  private parseRefreshCookie(value?: string) {
    if (!value) return undefined;
    const separator = value.indexOf('.');
    if (separator < 1 || value.indexOf('.', separator + 1) !== -1)
      return undefined;
    const id = value.slice(0, separator);
    const secret = value.slice(separator + 1);
    if (!Types.ObjectId.isValid(id) || secret.length < 32) return undefined;
    return { id, secret };
  }
}
