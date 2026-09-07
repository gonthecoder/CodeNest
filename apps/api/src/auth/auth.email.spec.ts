import { UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthService } from './auth.service';

const serviceWith = (overrides: Record<string, unknown> = {}) => {
  const dependencies = {
    users: {
      exists: jest.fn(),
      create: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
    },
    refreshSessions: {},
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
    email: { configured: true, sendVerification: jest.fn() },
    notifications: {
      activeAdminIds: jest.fn().mockResolvedValue([]),
      createManyNotifications: jest.fn().mockResolvedValue([]),
    },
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
      dependencies.quizzes as never,
      dependencies.courses as never,
      dependencies.enrolments as never,
      dependencies.questions as never,
      dependencies.answers as never,
      dependencies.jwt as never,
      dependencies.storage as never,
      dependencies.email as never,
      dependencies.notifications as never,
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

  it('keeps a newly created account when verification delivery fails', async () => {
    const user = {
      _id: new Types.ObjectId(),
      displayName: 'Student',
      email: 'student@example.test',
      emailVerified: false,
      role: 'student',
      requestedRole: 'student',
      tutorApproval: 'none',
      followedTags: [],
      skillLevel: 'beginner',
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
        skillLevel: 'beginner',
      }),
    ).resolves.toMatchObject({
      verificationDelivery: 'failed',
      message: expect.stringContaining('account was created'),
    });
    expect(users.create).toHaveBeenCalledTimes(1);
  });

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
    ).rejects.toBeInstanceOf(UnauthorizedException);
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
      UnauthorizedException,
    );
    await expect(service.verifyEmail('wrong-type')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
