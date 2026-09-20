import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { Model, Types } from 'mongoose';
import { googleAuthConfigured } from '../config';
import { EmailService } from '../email/email.service';
import {
  Answer,
  Course,
  CourseProgress,
  DIFFICULTIES,
  Enrolment,
  LessonProgress,
  Level,
  Question,
  Quiz,
  QuizAttempt,
  RefreshSession,
  Tag,
  User,
  NotificationType,
} from '../schemas';
import { ObjectStorageService } from '../storage/object-storage.service';
import { summarizeLessonProgress } from '../courses/learning-progress';
import { NotificationsService } from '../notifications/notifications.service';

export class RegisterDto {
  @IsString() @Length(2, 80) displayName!: string;
  @IsEmail() email!: string;
  @IsString() @Length(10, 128) password!: string;
  @IsIn(['student', 'tutor']) requestedRole!: 'student' | 'tutor';
  @IsIn(DIFFICULTIES) skillLevel!: Level;
}
export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 128) password!: string;
}
export class EmailDto {
  @IsEmail() email!: string;
}
export class VerifyEmailDto {
  @IsString() @Length(1, 4096) token!: string;
}
export class ResetPasswordDto {
  @IsString() @Length(1, 4096) token!: string;
  @IsString() @Length(10, 128) password!: string;
}
export class GoogleStartDto {
  @IsOptional()
  @IsIn(['student', 'tutor'])
  requestedRole?: 'student' | 'tutor';
}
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
export class ProfileDto {
  @IsOptional() @IsString() @Length(2, 80) displayName?: string;
  @IsOptional() @IsIn(DIFFICULTIES) skillLevel?: Level;
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsMongoId({ each: true })
  followedTagIds?: string[];
  @IsOptional() @IsString() @MaxLength(600) shortBio?: string;
  @IsOptional() @IsString() @MaxLength(160) institution?: string;
  @IsOptional() @IsString() @MaxLength(160) fieldOfStudy?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  areasOfExpertise?: string[];
}
export class AvatarUploadDto {
  @IsString() @Length(1, 120) fileName!: string;
  @IsIn(['image/jpeg', 'image/png', 'image/webp']) contentType!:
    'image/jpeg' | 'image/png' | 'image/webp';
  @IsInt() @Min(1) @Max(5 * 1024 * 1024) sizeBytes!: number;
}
export class AvatarConfirmDto {
  @IsMongoId() uploadId!: string;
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
    @InjectModel(Quiz.name) private readonly quizzes: Model<Quiz>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    private readonly jwt: JwtService,
    private readonly storage: ObjectStorageService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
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
    if (existing)
      throw new UnauthorizedException(
        'An account already exists for this email.',
      );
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
      if (this.isDuplicateKey(error))
        throw new UnauthorizedException(
          'An account already exists for this email.',
        );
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
      throw new ServiceUnavailableException(
        'Email verification is not configured.',
      );
    return (
      process.env.JWT_ACCESS_SECRET || 'development-email-verification-secret'
    );
  }

  capabilities() {
    return {
      google: googleAuthConfigured(),
      smtp: this.email.configured,
      stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      r2: this.storage.configured,
      gemini: Boolean(process.env.GEMINI_API_KEY),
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
    try {
      const payload = this.jwt.verify<{ sub: string; type: string }>(token, {
        secret: this.emailVerificationSecret(),
      });
      if (payload.type !== 'verify-email')
        throw new Error('Invalid verification token');
      const user = await this.users.findById(payload.sub);
      if (!user || user.deactivated) throw new Error('Account unavailable');
      if (!user.emailVerified) {
        user.emailVerified = true;
        await user.save();
        if (user.requestedRole === 'tutor' && user.tutorApproval === 'pending')
          await this.notifyAdminsOfTutorApplication(user);
      }
      return { message: 'Your email is verified. You can now sign in.' };
    } catch {
      throw new UnauthorizedException(
        'This verification link is invalid or expired.',
      );
    }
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
    } catch {
      throw new UnauthorizedException(
        'This password reset link is invalid or expired.',
      );
    }
    if (
      payload.type !== 'password-reset' ||
      !payload.sub ||
      !payload.passwordVersion
    )
      throw new UnauthorizedException(
        'This password reset link is invalid or expired.',
      );

    const user = await this.users.findOne({
      _id: payload.sub,
      deactivated: false,
    });
    if (
      !user?.passwordHash ||
      this.passwordVersion(user.passwordHash) !== payload.passwordVersion
    )
      throw new UnauthorizedException(
        'This password reset link is invalid or expired.',
      );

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
      throw new UnauthorizedException(
        'This password reset link is invalid or expired.',
      );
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
      throw new UnauthorizedException('Invalid email or password.');
    if (!user.emailVerified)
      throw new UnauthorizedException('Verify your email before signing in.');
    return this.createSession(user, response);
  }

  async refresh(rawRefresh: string | undefined, response: Response) {
    const parsed = this.parseRefreshCookie(rawRefresh);
    if (!parsed) throw new UnauthorizedException('Refresh session is missing.');
    const session = await this.refreshSessions.findOne({
      _id: parsed.id,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
    if (!session || !(await argon2.verify(session.tokenHash, parsed.secret)))
      throw new UnauthorizedException('Refresh session is invalid.');
    const revoked = await this.refreshSessions.updateOne(
      { _id: session._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
    if (revoked.modifiedCount !== 1)
      throw new UnauthorizedException('Refresh session is invalid.');
    const user = await this.users.findById(session.userId);
    if (!user || user.deactivated)
      throw new UnauthorizedException('Account is unavailable.');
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
    if (!user) throw new UnauthorizedException();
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
    if (!user) throw new UnauthorizedException();
    return this.profile(userId);
  }

  async profileOverview(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException();
    const [enrolments, progress, courseProgress, attempts, tags] =
      await Promise.all([
        this.enrolments
          .find({ userId })
          .populate({
            path: 'courseId',
            populate: [
              { path: 'tutorId', select: 'displayName' },
              { path: 'tagIds', select: 'name slug description' },
            ],
          })
          .sort({ createdAt: -1 }),
        this.progress.find({ userId }).sort({ updatedAt: -1 }),
        this.courseProgress.find({ userId }),
        this.attempts
          .find({ studentId: userId })
          .sort({ createdAt: -1 })
          .limit(12),
        this.tags.find({ active: true }).sort({ name: 1 }),
      ]);
    const progressByCourse = new Map<string, typeof progress>();
    for (const entry of progress) {
      const key = entry.courseId.toString();
      progressByCourse.set(key, [...(progressByCourse.get(key) || []), entry]);
    }
    const courseProgressByCourse = new Map(
      courseProgress.map((entry) => [entry.courseId.toString(), entry]),
    );
    const currentStudies = enrolments
      .flatMap((item) => {
        const course = item.courseId as unknown as Course & {
          _id: Types.ObjectId;
          tutorId?: { _id: Types.ObjectId; displayName: string };
          tagIds?: {
            _id: Types.ObjectId;
            name: string;
            slug: string;
            description: string;
          }[];
        };
        if (!course?._id) return [];
        const lessonIds = course.modules
          .flatMap((module) => module.lessons)
          .map((lesson) => lesson._id?.toString())
          .filter((lessonId): lessonId is string => Boolean(lessonId));
        const summary = summarizeLessonProgress(
          lessonIds,
          progressByCourse.get(course._id.toString()) || [],
          courseProgressByCourse.get(course._id.toString()),
        );
        const courseProgress = summary.currentEntries;
        const latestProgress = courseProgress[0] as unknown as
          { updatedAt?: Date } | undefined;
        const enrolmentDates = item as unknown as { createdAt?: Date };
        return [
          {
            id: item._id.toString(),
            course: {
              id: course._id.toString(),
              title: course.title,
              summary: course.summary,
              difficulty: course.difficulty,
              tutor: course.tutorId
                ? {
                    id: course.tutorId._id.toString(),
                    displayName: course.tutorId.displayName,
                  }
                : undefined,
              tags: course.tagIds || [],
            },
            completedLessons: summary.completedLessons,
            lessonCount: summary.lessonCount,
            progressPercent: summary.progressPercent,
            status: summary.status,
            currentLessonId: summary.currentLessonId,
            lastActivityAt:
              courseProgressByCourse.get(course._id.toString())
                ?.lastAccessedAt ||
              latestProgress?.updatedAt ||
              enrolmentDates.createdAt,
          },
        ];
      })
      .sort(
        (left, right) =>
          new Date(right.lastActivityAt || 0).getTime() -
          new Date(left.lastActivityAt || 0).getTime(),
      );

    const tagById = new Map(tags.map((tag) => [tag._id.toString(), tag]));
    const topicTotals = new Map<string, { total: number; count: number }>();
    const assessmentAttempts = await Promise.all(
      attempts.map(async (attempt) => {
        const quiz = await this.quizzes.findById(attempt.quizId);
        const scoreEntries =
          attempt.tagScores instanceof Map
            ? [...attempt.tagScores.entries()]
            : Object.entries(attempt.tagScores || {});
        const tagScores = scoreEntries.flatMap(([tagId, score]) => {
          const tag = tagById.get(tagId);
          if (!tag) return [];
          const current = topicTotals.get(tagId) || { total: 0, count: 0 };
          current.total += Number(score);
          current.count += 1;
          topicTotals.set(tagId, current);
          return [
            {
              tag: { _id: tag._id, name: tag.name, slug: tag.slug },
              score: Number(score),
            },
          ];
        });
        const dates = attempt as unknown as { createdAt?: Date };
        return {
          id: attempt._id.toString(),
          quiz: {
            id: attempt.quizId.toString(),
            title: quiz?.title || 'Assessment',
          },
          score: attempt.score,
          tagScores,
          createdAt: dates.createdAt,
        };
      }),
    );
    const topicScores = [...topicTotals.entries()]
      .flatMap(([tagId, value]) => {
        const tag = tagById.get(tagId);
        return tag
          ? [
              {
                tag: { _id: tag._id, name: tag.name, slug: tag.slug },
                score: Math.round(value.total / value.count),
              },
            ]
          : [];
      })
      .sort((left, right) => right.score - left.score);

    const followedSet = new Set(user.followedTags.map(String));
    const enrolledTagIds = currentStudies.flatMap((study) =>
      study.course.tags.map((tag) => tag._id.toString()),
    );
    const suggestedIds = [
      ...topicScores
        .filter((item) => item.score < 70)
        .reverse()
        .map((item) => item.tag._id.toString()),
      ...enrolledTagIds,
      ...tags.map((tag) => tag._id.toString()),
    ].filter(
      (id, index, all) => !followedSet.has(id) && all.indexOf(id) === index,
    );
    const suggestedSubjects = suggestedIds.slice(0, 4).flatMap((id) => {
      const tag = tagById.get(id);
      if (!tag) return [];
      const assessment = topicScores.find(
        (item) => item.tag._id.toString() === id,
      );
      return [
        {
          _id: tag._id,
          name: tag.name,
          slug: tag.slug,
          description: tag.description,
          reason:
            assessment && assessment.score < 70
              ? `Your recent assessment average is ${assessment.score}% in this subject.`
              : 'Related to the curriculum available in CodeNest.',
        },
      ];
    });
    const contributions = await this.communityContributions(userId);
    const averageProgress = currentStudies.length
      ? Math.round(
          currentStudies.reduce((sum, item) => sum + item.progressPercent, 0) /
            currentStudies.length,
        )
      : 0;
    return {
      summary: {
        enrolledCourses: currentStudies.length,
        completedLessons: currentStudies.reduce(
          (total, study) => total + study.completedLessons,
          0,
        ),
        averageProgress,
        followedSubjects: user.followedTags.length,
      },
      currentStudies,
      followedSubjects: tags.filter((tag) =>
        followedSet.has(tag._id.toString()),
      ),
      suggestedSubjects,
      assessments: {
        attempts: assessmentAttempts,
        topicScores,
        strengths: topicScores.filter((item) => item.score >= 70).slice(0, 3),
        developmentAreas: [...topicScores]
          .reverse()
          .filter((item) => item.score < 70)
          .slice(0, 3),
      },
      contributions,
    };
  }

  private async communityContributions(userId: string) {
    const [questions, answers] = await Promise.all([
      this.questions
        .find({ authorId: userId, status: 'visible' })
        .sort({ createdAt: -1 })
        .limit(6),
      this.answers
        .find({ authorId: userId, status: 'visible' })
        .sort({ createdAt: -1 })
        .limit(6),
    ]);
    const answerQuestionIds = answers.map((answer) => answer.questionId);
    const parentQuestions = answerQuestionIds.length
      ? await this.questions.find({
          _id: { $in: answerQuestionIds },
          status: 'visible',
        })
      : [];
    const parentById = new Map(
      parentQuestions.map((question) => [question._id.toString(), question]),
    );
    const allAnswerIds = await this.answers
      .find({ authorId: userId, status: 'visible' })
      .distinct('_id');
    const [questionCount, answerCount, acceptedAnswers] = await Promise.all([
      this.questions.countDocuments({ authorId: userId, status: 'visible' }),
      this.answers.countDocuments({ authorId: userId, status: 'visible' }),
      allAnswerIds.length
        ? this.questions.countDocuments({
            acceptedAnswerId: { $in: allAnswerIds },
            status: 'visible',
          })
        : 0,
    ]);
    const recent = [
      ...questions.map((question) => ({
        type: 'question' as const,
        id: question._id.toString(),
        questionId: question._id.toString(),
        title: question.title,
        excerpt: question.body.slice(0, 150),
        createdAt: (question as unknown as { createdAt?: Date }).createdAt,
      })),
      ...answers.map((answer) => ({
        type: 'answer' as const,
        id: answer._id.toString(),
        questionId: answer.questionId.toString(),
        title:
          parentById.get(answer.questionId.toString())?.title ||
          'Community answer',
        excerpt: answer.body.slice(0, 150),
        createdAt: (answer as unknown as { createdAt?: Date }).createdAt,
      })),
    ]
      .sort(
        (left, right) =>
          new Date(right.createdAt || 0).getTime() -
          new Date(left.createdAt || 0).getTime(),
      )
      .slice(0, 8);
    return { questionCount, answerCount, acceptedAnswers, recent };
  }

  async clearLearningData(
    userId: string,
    scope: 'progress' | 'assessments' | 'subjects' | 'all' = 'all',
  ) {
    if (!['progress', 'assessments', 'subjects', 'all'].includes(scope))
      throw new BadRequestException('Choose a valid learning-data category.');
    const tasks: Promise<unknown>[] = [];
    if (scope === 'progress' || scope === 'all')
      tasks.push(
        this.progress.deleteMany({ userId }),
        this.courseProgress.deleteMany({ userId }),
      );
    if (scope === 'assessments' || scope === 'all')
      tasks.push(this.attempts.deleteMany({ studentId: userId }));
    if (scope === 'subjects' || scope === 'all')
      tasks.push(this.users.findByIdAndUpdate(userId, { followedTags: [] }));
    await Promise.all(tasks);
    const messages = {
      progress: 'Course progress reset. Your enrolments are unchanged.',
      assessments: 'Assessment history cleared.',
      subjects: 'Followed subjects cleared.',
      all: 'Course progress, assessment history, and followed subjects cleared. Your enrolments are unchanged.',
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
    if (!user) throw new UnauthorizedException();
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
      throw new NotFoundException('Member profile not found.');
    const user = await this.users.findOne({
      _id: userId,
      deactivated: false,
    });
    if (!user || (user.role === 'tutor' && user.tutorApproval !== 'approved'))
      throw new NotFoundException('Member profile not found.');

    const [courses, contributions] = await Promise.all([
      user.role === 'tutor'
        ? this.courses
            .find({ tutorId: userId, status: 'published' })
            .populate('tagIds', 'name slug description')
            .sort({ createdAt: -1 })
        : Promise.resolve([]),
      this.communityContributions(userId),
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
      throw new NotFoundException('Tutor profile not found.');
    return profile;
  }

  async googleStart(
    response: Response,
    requestedRole: 'student' | 'tutor' = 'student',
  ) {
    if (!googleAuthConfigured())
      throw new ServiceUnavailableException(
        'Google sign-in is not configured.',
      );
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const transaction = this.jwt.sign(
      { type: 'google-oauth', state, nonce, requestedRole },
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
      }>(transactionCookie);
      if (
        transaction.type !== 'google-oauth' ||
        transaction.state !== state ||
        !['student', 'tutor'].includes(transaction.requestedRole)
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
        skillLevel: 'beginner',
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
