import { createHash } from 'crypto';
import { Types } from 'mongoose';
import {
  EmailAlreadyExistsException,
  InvalidEmailVerificationTokenException,
  InvalidPasswordResetTokenException,
} from '../common/exceptions';
import { DIFFICULTIES } from '../common/types/domain.types';
import { AuthService } from './auth.service';
import { ProfileOverviewService } from './services/profile-overview.service';

const serviceWith = (overrides: Record<string, unknown> = {}) => {
  const dependencies = {
    users: {
      exists: jest.fn(),
      create: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
      updateOne: jest.fn(),
    },
    refreshSessions: { updateMany: jest.fn() },
    tags: {},
    progress: {},
    attempts: {},
    quizzes: {},
    courses: {},
    enrolments: {},
    questions: {},
    answers: {},
    jwt: {
      sign: jest.fn().mockReturnValue('verification-token'),
      verify: jest.fn(),
    },
    storage: { configured: false },
    email: {
      configured: true,
      sendVerification: jest.fn(),
      sendPasswordReset: jest.fn(),
    },
    notifications: {
      activeAdminIds: jest.fn().mockResolvedValue([]),
      createManyNotifications: jest.fn().mockResolvedValue([]),
    },
    courseProgress: {},
    ...overrides,
  };
  return {
    dependencies,
    service: new AuthService(
      dependencies.users as never,
      dependencies.refreshSessions as never,
      dependencies.tags as never,
      dependencies.progress as never,
      dependencies.attempts as never,
      dependencies.courses as never,
      dependencies.jwt as never,
      dependencies.storage as never,
      dependencies.email as never,
      dependencies.notifications as never,
      dependencies.courseProgress as never,
      new ProfileOverviewService(
        dependencies.users as never,
        dependencies.tags as never,
        dependencies.progress as never,
        {} as never,
        dependencies.enrolments as never,
        dependencies.questions as never,
        dependencies.answers as never,
        dependencies.courseProgress as never,
      ),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    ),
  };
};

describe('AuthService email verification', () => {
  const originalEnvironment = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnvironment,
      EMAIL_VERIFICATION_SECRET: 'v'.repeat(32),
      WEB_ORIGIN: 'https://web.example.test',
    };
  });

  afterEach(() => {
    process.env = originalEnvironment;
  });

  it.each(DIFFICULTIES)(
    'registers %s after an email delivery failure',
    async (skillLevel) => {
      const user = {
        _id: new Types.ObjectId(),
        displayName: 'Student',
        email: 'student@example.test',
        emailVerified: false,
        role: 'student',
        requestedRole: 'student',
        tutorApproval: 'none',
        followedTags: [],
        skillLevel,
      };
      const users = {
        exists: jest.fn().mockResolvedValue(false),
        create: jest.fn().mockResolvedValue(user),
      };
      const email = {
        configured: true,
        sendVerification: jest.fn().mockResolvedValue({ status: 'failed' }),
      };
      const { service } = serviceWith({ users, email });

      await expect(
        service.register({
          displayName: 'Student',
          email: 'student@example.test',
          password: 'strong-password',
          requestedRole: 'student',
          skillLevel,
        }),
      ).resolves.toMatchObject({
        verificationDelivery: 'failed',
        message: expect.stringContaining('account was created'),
        user: { skillLevel },
      });
      expect(users.create).toHaveBeenCalledTimes(1);
      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ skillLevel }),
      );
    },
  );

  it('maps a concurrent duplicate registration to the normal account error', async () => {
    const users = {
      exists: jest.fn().mockResolvedValue(false),
      create: jest.fn().mockRejectedValue({ code: 11000 }),
    };
    const { service } = serviceWith({ users });

    await expect(
      service.register({
        displayName: 'Student',
        email: 'student@example.test',
        password: 'strong-password',
        requestedRole: 'student',
        skillLevel: 'beginner',
      }),
    ).rejects.toBeInstanceOf(EmailAlreadyExistsException);
  });

  it('returns the same resend message for missing and unverified accounts', async () => {
    const user = {
      _id: new Types.ObjectId(),
      email: 'student@example.test',
      emailVerified: false,
    };
    const users = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(user),
    };
    const email = {
      configured: true,
      sendVerification: jest.fn().mockResolvedValue({ status: 'sent' }),
    };
    const { service } = serviceWith({ users, email });

    const missing = await service.resendVerification({
      email: 'missing@example.test',
    });
    const existing = await service.resendVerification({
      email: 'student@example.test',
    });

    expect(existing).toEqual(missing);
    expect(existing).not.toHaveProperty('verificationDelivery');
    expect(email.sendVerification).toHaveBeenCalledTimes(1);
  });

  it('verifies a valid token and treats repeated use as success', async () => {
    const user = {
      emailVerified: false,
      deactivated: false,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const users = { findById: jest.fn().mockResolvedValue(user) };
    const jwt = {
      sign: jest.fn(),
      verify: jest
        .fn()
        .mockReturnValue({ sub: 'user-1', type: 'verify-email' }),
    };
    const { service } = serviceWith({ users, jwt });

    await service.verifyEmail('valid-token');
    await service.verifyEmail('valid-token');

    expect(user.save).toHaveBeenCalledTimes(1);
    expect(jwt.verify).toHaveBeenCalledWith('valid-token', {
      secret: 'v'.repeat(32),
    });
  });

  it('notifies active admins after a pending tutor verifies their email', async () => {
    const applicantId = new Types.ObjectId();
    const user = {
      _id: applicantId,
      displayName: 'Tutor Applicant',
      emailVerified: false,
      deactivated: false,
      requestedRole: 'tutor',
      tutorApproval: 'pending',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const users = { findById: jest.fn().mockResolvedValue(user) };
    const jwt = {
      sign: jest.fn(),
      verify: jest
        .fn()
        .mockReturnValue({ sub: applicantId.toString(), type: 'verify-email' }),
    };
    const adminIds = [new Types.ObjectId().toString()];
    const notifications = {
      activeAdminIds: jest.fn().mockResolvedValue(adminIds),
      createManyNotifications: jest.fn().mockResolvedValue([]),
    };
    const { service } = serviceWith({ users, jwt, notifications });

    await service.verifyEmail('valid-token');

    expect(notifications.createManyNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientId: adminIds[0],
        actorId: applicantId.toString(),
        type: 'TUTOR_APPLICATION_PENDING',
        entityId: applicantId.toString(),
        dedupeKey: `tutor-application-pending:${applicantId.toString()}`,
      }),
    ]);
  });

  it('rejects malformed, expired, and wrong-type verification tokens', async () => {
    const jwt = {
      sign: jest.fn(),
      verify: jest
        .fn()
        .mockImplementationOnce(() => {
          throw new Error('expired');
        })
        .mockReturnValueOnce({ sub: 'user-1', type: 'access' }),
    };
    const { service } = serviceWith({ jwt });

    await expect(service.verifyEmail('expired')).rejects.toBeInstanceOf(
      InvalidEmailVerificationTokenException,
    );
    await expect(service.verifyEmail('wrong-type')).rejects.toBeInstanceOf(
      InvalidEmailVerificationTokenException,
    );
  });

  it('uses the same forgot-password response without revealing account existence', async () => {
    const user = {
      _id: new Types.ObjectId(),
      email: 'student@example.test',
      passwordHash: 'current-password-hash',
    };
    const users = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(user),
    };
    const jwt = { sign: jest.fn().mockReturnValue('reset-token') };
    const email = {
      configured: true,
      sendPasswordReset: jest.fn().mockResolvedValue({ status: 'sent' }),
    };
    const { service } = serviceWith({ users, jwt, email });

    const missing = await service.forgotPassword({
      email: 'missing@example.test',
    });
    const existing = await service.forgotPassword({
      email: 'student@example.test',
    });

    expect(existing).toEqual(missing);
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: user._id.toString(),
        type: 'password-reset',
      }),
      { secret: 'v'.repeat(32), expiresIn: '1h' },
    );
    expect(email.sendPasswordReset).toHaveBeenCalledWith(
      expect.objectContaining({
        email: user.email,
        resetUrl: expect.stringContaining('/reset-password?token=reset-token'),
      }),
    );
  });

  it('resets the password once and revokes active refresh sessions', async () => {
    const oldHash = 'current-password-hash';
    const user = {
      _id: new Types.ObjectId(),
      passwordHash: oldHash,
      deactivated: false,
    };
    const passwordVersion = createHash('sha256')
      .update(oldHash)
      .digest('base64url');
    const users = {
      findOne: jest.fn().mockResolvedValue(user),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const refreshSessions = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
    };
    const jwt = {
      verify: jest.fn().mockReturnValue({
        sub: user._id.toString(),
        type: 'password-reset',
        passwordVersion,
      }),
    };
    const { service } = serviceWith({ users, refreshSessions, jwt });

    await expect(
      service.resetPassword({
        token: 'valid-reset-token',
        password: 'new-strong-password',
      }),
    ).resolves.toEqual({
      message: 'Your password has been reset. You can now sign in.',
    });

    expect(users.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: user._id,
        passwordHash: oldHash,
        deactivated: false,
      }),
      { $set: { passwordHash: expect.not.stringMatching(oldHash) } },
    );
    expect(refreshSessions.updateMany).toHaveBeenCalledWith(
      { userId: user._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: expect.any(Date) } },
    );
  });

  it('rejects a reset token issued for an older password', async () => {
    const users = {
      findOne: jest.fn().mockResolvedValue({
        _id: new Types.ObjectId(),
        passwordHash: 'changed-password-hash',
        deactivated: false,
      }),
      updateOne: jest.fn(),
    };
    const jwt = {
      verify: jest.fn().mockReturnValue({
        sub: new Types.ObjectId().toString(),
        type: 'password-reset',
        passwordVersion: 'version-before-password-change',
      }),
    };
    const { service } = serviceWith({ users, jwt });

    await expect(
      service.resetPassword({
        token: 'already-used-token',
        password: 'another-strong-password',
      }),
    ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
    expect(users.updateOne).not.toHaveBeenCalled();
  });

  it('does not accept an email-verification token as a password reset token', async () => {
    const users = { findOne: jest.fn(), updateOne: jest.fn() };
    const jwt = {
      verify: jest.fn().mockReturnValue({
        sub: new Types.ObjectId().toString(),
        type: 'verify-email',
      }),
    };
    const { service } = serviceWith({ users, jwt });

    await expect(
      service.resetPassword({
        token: 'verification-token',
        password: 'new-strong-password',
      }),
    ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
    expect(users.findOne).not.toHaveBeenCalled();
  });
});
