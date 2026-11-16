import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { Connection, Model, Types } from 'mongoose';
import { QuizAttempt } from '../assessment/schemas/quiz-attempt.schema';
import { ComprehensiveAssessmentAttempt } from '../assessment/schemas/comprehensive-assessment-attempt.schema';
import { Certificate } from '../certificates/certificate.schema';
import {
  AccountUnavailableException,
  EmailAlreadyExistsException,
  EmailVerificationRequiredException,
  EmailVerificationUnavailableException,
  InvalidCredentialsException,
  InvalidEmailVerificationTokenException,
  InvalidPasswordResetTokenException,
  InvalidRefreshSessionException,
  MemberProfileNotFoundException,
  TutorProfileNotFoundException,
} from '../common/exceptions';
import { DIFFICULTIES, Level } from '../common/types/domain.types';
import { googleAuthConfigured, sepayConfigured } from '../config';
import { CourseProgress } from '../courses/schemas/course-progress.schema';
import { Course } from '../courses/schemas/course.schema';
import { LessonProgress } from '../courses/schemas/lesson-progress.schema';
import { PUBLIC_COURSE_PROJECTION } from '../courses/utils/public-course.projection';
import { Tag } from '../database/schemas/tag.schema';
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
import { AvatarConfirmDto, AvatarUploadDto } from './dto/avatar.dto';
import { ProfileDto } from './dto/profile.dto';
import { RefreshSession } from './schemas/refresh-session.schema';
import { User } from './schemas/user.schema';
import { ProfileOverviewService } from './services/profile-overview.service';
import { LearningRoadmap } from '../learning-roadmap/schemas/learning-roadmap.schema';
import { LearningMessage } from '../learning-roadmap/schemas/learning-message.schema';
type GoogleErrorCode =
  | 'oauth_cancelled'
  | 'invalid_google_response'
  | 'account_requires_password'
  | 'account_unavailable'
  | 'email_verification_required'
  | 'email_verification_delivery_failed'
  | 'google_unavailable';

class GoogleFlowError extends Error {
  constructor(readonly code: GoogleErrorCode) {
    super(code);
  }
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name)
    private readonly refreshSessions: Model<RefreshSession>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(LessonProgress.name)
    private readonly progress: Model<LessonProgress>,
    @InjectModel(QuizAttempt.name)
    private readonly attempts: Model<QuizAttempt>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly jwt: JwtService,
    private readonly storage: ObjectStorageService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
    private readonly profileOverviewData: ProfileOverviewService,
    @InjectModel(LearningRoadmap.name)
    private readonly learningRoadmaps: Model<LearningRoadmap>,
    @InjectModel(LearningMessage.name)
    private readonly learningMessages: Model<LearningMessage>,
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(ComprehensiveAssessmentAttempt.name)
    private readonly comprehensiveAttempts: Model<ComprehensiveAssessmentAttempt>,
    @InjectModel(Certificate.name)
    private readonly certificates: Model<Certificate>,
  ) {}

  private publicUser(user: User & { _id: Types.ObjectId }) {
    return {
      id: user._id.toString(),
      displayName: user.displayName,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      requestedRole: user.requestedRole,
      tutorApproval: user.tutorApproval,
      followedTags: user.followedTags?.map(String) || [],
      skillLevel: user.skillLevel,
      learningGoal: user.learningGoal || '',
      shortBio: user.shortBio || '',
      institution: user.institution || '',
      fieldOfStudy: user.fieldOfStudy || '',
      areasOfExpertise: user.areasOfExpertise || [],
      hasAvatar: Boolean(user.avatarPath),
    };
  }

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
      if (this.isDuplicateKey(error)) throw new EmailAlreadyExistsException();
      throw error;
    }
    const delivery = await this.sendVerificationEmail(user);
    return {
      user: this.publicUser(user),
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
    try {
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
    } catch {
      this.logger.warn(
        `notification.tutor-application.failed applicantId=${user._id.toString()}`,
      );
    }
  }

  private cookieOptions() {
    const production = process.env.NODE_ENV === 'production';
    return {
      httpOnly: true,
      secure: production,
      sameSite: production ? ('none' as const) : ('lax' as const),
      path: '/auth',
    };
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
        ...this.cookieOptions(),
        maxAge: 1000 * 60 * 60 * 24 * 14,
      },
    );
    return { accessToken, user: this.publicUser(user) };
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
    response.clearCookie('codenest_refresh', this.cookieOptions());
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

  async profile(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();
    return {
      ...this.publicUser(user),
      avatarUrl: await this.signedAvatarUrl(user.avatarPath),
    };
  }

  async updateProfile(userId: string, dto: ProfileDto) {
    if (dto.followedTagIds) {
      const validTagCount = await this.tags.countDocuments({
        _id: { $in: dto.followedTagIds },
        active: true,
      });
      if (validTagCount !== dto.followedTagIds.length)
        throw new BadRequestException(
          'One or more selected tags are unavailable.',
        );
    }
    const { followedTagIds, areasOfExpertise, ...fields } = dto;
    const update: Record<string, unknown> = { ...fields };
    if (followedTagIds) update.followedTags = followedTagIds;
    if (areasOfExpertise)
      update.areasOfExpertise = [
        ...new Set(
          areasOfExpertise
            .map((item) => item.trim())
            .filter((item) => item.length >= 2),
        ),
      ];
    const user = await this.users.findByIdAndUpdate(userId, update, {
      new: true,
    });
    if (!user) throw new AccountUnavailableException();
    return this.profile(userId);
  }

  async profileOverview(userId: string) {
    return this.profileOverviewData.profileOverview(userId);
  }

  async clearLearningData(
    userId: string,
    scope: 'progress' | 'assessments' | 'subjects' | 'all' = 'all',
  ) {
    if (!['progress', 'assessments', 'subjects', 'all'].includes(scope))
      throw new BadRequestException('Choose a valid learning-data category.');
    const clearAssessments = scope === 'assessments' || scope === 'all';
    await Promise.all([
      this.learningRoadmaps.init(),
      this.learningMessages.init(),
      ...(clearAssessments ? [this.comprehensiveAttempts.init()] : []),
      ...(scope === 'all' ? [this.certificates.init()] : []),
    ]);
    await this.connection.transaction(async (session) => {
      await this.users.findByIdAndUpdate(
        userId,
        {
          $set: {
            learningGoal: '',
            ...(scope === 'subjects' || scope === 'all'
              ? { followedTags: [] }
              : {}),
          },
          $inc: { learningAssistantRevision: 1 },
        },
        { session },
      );
      await this.learningRoadmaps.deleteMany({ userId }, { session });
      await this.learningMessages.deleteMany({ userId }, { session });
      if (scope === 'progress' || scope === 'all') {
        await this.progress.deleteMany({ userId }, { session });
        await this.courseProgress.deleteMany({ userId }, { session });
      }
      if (clearAssessments) {
        await this.attempts.deleteMany({ studentId: userId }, { session });
        await this.comprehensiveAttempts.deleteMany({ ownerId: userId }, { session });
        await this.notifications.clearAssessmentResults(userId, session);
      }
      if (scope === 'all')
        await this.certificates.deleteMany({ userId }, { session });
    });
    if (clearAssessments)
      this.notifications.notifyChanged(userId, 'assessments-cleared');
    const messages = {
      progress: 'Course progress reset. Your enrolments are unchanged.',
      assessments: 'Assessment history cleared.',
      subjects: 'Followed subjects cleared.',
      all: 'Course progress, assessment history, followed subjects, and course certificates cleared. Your enrolments are unchanged.',
    };
    return { message: messages[scope] };
  }

  private async signedAvatarUrl(path?: string) {
    if (!path) return undefined;
    try {
      return (await this.storage.signedGet(path, 60 * 60)).url;
    } catch {
      return undefined;
    }
  }

  async avatarUploadUrl(userId: string, dto: AvatarUploadDto) {
    const extension =
      dto.contentType === 'image/png'
        ? 'png'
        : dto.contentType === 'image/webp'
          ? 'webp'
          : 'jpg';
    const safeName =
      dto.fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'profile';
    const objectPath = `avatars/${userId}/${Date.now()}-${safeName}.${extension}`;
    return this.storage.createAvatarUpload({
      ownerId: userId,
      objectPath,
      contentType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });
  }

  async confirmAvatar(userId: string, dto: AvatarConfirmDto) {
    const upload = await this.storage.confirmAvatarUpload(dto.uploadId, userId);
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();
    const previousPath = user.avatarPath;
    user.avatarPath = upload.objectPath;
    try {
      await user.save();
    } catch (error) {
      user.avatarPath = previousPath;
      await this.storage
        .delete(upload.objectPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete kind=avatar userId=${userId}`,
          ),
        );
      throw error;
    }
    if (previousPath && previousPath !== upload.objectPath)
      this.storage
        .delete(previousPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete kind=avatar userId=${userId}`,
          ),
        );
    return this.profile(userId);
  }

  async publicUserProfile(userId: string) {
    if (!Types.ObjectId.isValid(userId))
      throw new MemberProfileNotFoundException(userId);
    const user = await this.users.findOne({
      _id: userId,
      deactivated: false,
    });
    if (!user || (user.role === 'tutor' && user.tutorApproval !== 'approved'))
      throw new MemberProfileNotFoundException(userId);

    const [courses, contributions] = await Promise.all([
      user.role === 'tutor'
        ? this.courses
            .find({ tutorId: userId, status: 'published' })
            .select(PUBLIC_COURSE_PROJECTION)
            .populate('tagIds', 'name slug description')
            .sort({ createdAt: -1 })
        : Promise.resolve([]),
      this.profileOverviewData.communityContributions(userId),
    ]);
    return {
      id: user._id.toString(),
      displayName: user.displayName,
      role: user.role,
      tutorApproval: user.role === 'tutor' ? user.tutorApproval : undefined,
      shortBio: user.shortBio || '',
      institution: user.institution || '',
      fieldOfStudy: user.fieldOfStudy || '',
      areasOfExpertise: user.areasOfExpertise || [],
      avatarUrl: await this.signedAvatarUrl(user.avatarPath),
      courses,
      contributions,
    };
  }

  async publicTutorProfile(tutorId: string) {
    const profile = await this.publicUserProfile(tutorId);
    if (profile.role !== 'tutor')
      throw new TutorProfileNotFoundException(tutorId);
    return profile;
  }

  async googleStart(
    response: Response,
    requestedRole: 'student' | 'tutor' = 'student',
    skillLevel?: Level,
  ) {
    if (!googleAuthConfigured())
      throw new ServiceUnavailableException(
        'Google sign-in is not configured.',
      );
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const transaction = this.jwt.sign(
      { type: 'google-oauth', state, nonce, requestedRole, skillLevel },
      { expiresIn: '10m' },
    );
    response.cookie('codenest_google_transaction', transaction, {
      ...this.cookieOptions(),
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      redirect_uri: process.env.GOOGLE_CALLBACK_URL || '',
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
    });
    response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }

  async googleCallback(
    code: string | undefined,
    state: string | undefined,
    providerError: string | undefined,
    request: Request,
    response: Response,
  ) {
    const transactionCookie = request.cookies?.codenest_google_transaction as
      string | undefined;
    response.clearCookie('codenest_google_transaction', this.cookieOptions());

    if (providerError)
      return this.redirectGoogleError(
        response,
        providerError === 'access_denied'
          ? 'oauth_cancelled'
          : 'google_unavailable',
      );

    try {
      if (!googleAuthConfigured())
        throw new GoogleFlowError('google_unavailable');
      if (!transactionCookie || !code || !state)
        throw new GoogleFlowError('invalid_google_response');
      const transaction = this.jwt.verify<{
        type: string;
        state: string;
        nonce: string;
        requestedRole: 'student' | 'tutor';
        skillLevel?: Level;
      }>(transactionCookie);
      if (
        transaction.type !== 'google-oauth' ||
        transaction.state !== state ||
        !['student', 'tutor'].includes(transaction.requestedRole) ||
        (transaction.skillLevel !== undefined &&
          !DIFFICULTIES.includes(transaction.skillLevel))
      )
        throw new GoogleFlowError('invalid_google_response');

      const body = new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: process.env.GOOGLE_CALLBACK_URL || '',
        grant_type: 'authorization_code',
      });
      let tokenResponse: globalThis.Response;
      try {
        tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new GoogleFlowError('google_unavailable');
      }
      if (!tokenResponse.ok) throw new GoogleFlowError('google_unavailable');
      const token = (await tokenResponse.json()) as { id_token?: string };
      if (!token.id_token) throw new GoogleFlowError('invalid_google_response');
      const ticket = await new OAuth2Client().verifyIdToken({
        idToken: token.id_token,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      const profile = ticket.getPayload();
      if (
        !profile?.sub ||
        !profile.email ||
        !profile.email_verified ||
        profile.nonce !== transaction.nonce
      )
        throw new GoogleFlowError('invalid_google_response');

      const user = await this.resolveGoogleUser({
        googleId: profile.sub,
        email: profile.email.toLowerCase(),
        displayName: profile.name,
        requestedRole: transaction.requestedRole,
        skillLevel: transaction.skillLevel,
      });
      if (!user.emailVerified) {
        const delivery = await this.sendVerificationEmail(user);
        return this.redirectGoogleError(
          response,
          delivery.status === 'sent'
            ? 'email_verification_required'
            : 'email_verification_delivery_failed',
        );
      }
      const session = await this.createSession(user, response);
      return response.redirect(
        `${this.webOrigin()}/auth/callback#access_token=${encodeURIComponent(session.accessToken)}`,
      );
    } catch (error) {
      const code =
        error instanceof GoogleFlowError
          ? error.code
          : 'invalid_google_response';
      this.logger.warn(`auth.google.failed code=${code}`);
      return this.redirectGoogleError(response, code);
    }
  }

  private async resolveGoogleUser(input: {
    googleId: string;
    email: string;
    displayName?: string;
    requestedRole: 'student' | 'tutor';
    skillLevel?: Level;
  }) {
    const linked = await this.users.findOne({ googleId: input.googleId });
    if (linked) return this.assertGoogleAccountAllowed(linked);

    const existing = await this.users.findOne({ email: input.email });
    if (existing) {
      this.assertGoogleAccountAllowed(existing);
      if (existing.googleId && existing.googleId !== input.googleId)
        throw new GoogleFlowError('account_requires_password');
      const linkedUser = await this.users.findOneAndUpdate(
        { _id: existing._id, googleId: { $exists: false } },
        { $set: { googleId: input.googleId } },
        { new: true },
      );
      if (linkedUser) return linkedUser;
      const racedUser = await this.users.findOne({
        _id: existing._id,
        googleId: input.googleId,
      });
      if (racedUser) return this.assertGoogleAccountAllowed(racedUser);
      throw new GoogleFlowError('account_requires_password');
    }

    try {
      return await this.users.create({
        displayName: (input.displayName || input.email.split('@')[0]).slice(
          0,
          80,
        ),
        email: input.email,
        googleId: input.googleId,
        emailVerified: false,
        role: 'student',
        requestedRole: input.requestedRole,
        tutorApproval: input.requestedRole === 'tutor' ? 'pending' : 'none',
        skillLevel: input.skillLevel ?? 'beginner',
      });
    } catch (error) {
      if (!this.isDuplicateKey(error)) throw error;
      const racedUser = await this.users.findOne({
        $or: [{ googleId: input.googleId }, { email: input.email }],
      });
      if (racedUser?.googleId === input.googleId)
        return this.assertGoogleAccountAllowed(racedUser);
      throw new GoogleFlowError('account_requires_password');
    }
  }

  private assertGoogleAccountAllowed<T extends User>(user: T): T {
    if (user.deactivated) throw new GoogleFlowError('account_unavailable');
    if (user.role === 'admin')
      throw new GoogleFlowError('account_requires_password');
    return user;
  }

  private isDuplicateKey(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
  }

  private webOrigin() {
    return (process.env.WEB_ORIGIN || 'http://localhost:5173').replace(
      /\/$/,
      '',
    );
  }

  private redirectGoogleError(response: Response, code: GoogleErrorCode) {
    return response.redirect(
      `${this.webOrigin()}/auth/callback?error=${encodeURIComponent(code)}`,
    );
  }
}
