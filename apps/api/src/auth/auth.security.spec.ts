import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import type { Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { Types } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { InvalidRefreshSessionException } from '../common/exceptions';
import { AuthService } from './auth.service';
import { AuthController } from './controllers/auth.controller';
import { ProfileOverviewService } from './services/profile-overview.service';

const serviceWith = (overrides: Record<string, unknown> = {}) => {
  const dependencies = {
    users: { findById: jest.fn() },
    refreshSessions: {
      findOne: jest.fn(),
      updateOne: jest.fn(),
      create: jest.fn(),
    },
    tags: {},
    progress: {},
    attempts: {},
    quizzes: {},
    courses: {},
    enrolments: {},
    questions: {},
    answers: {},
    jwt: { sign: jest.fn().mockReturnValue('access-token') },
    storage: {},
    email: { configured: false, sendVerification: jest.fn() },
    notifications: {},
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

describe('AuthService security', () => {
  const originalEnvironment = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = {
      ...originalEnvironment,
      GOOGLE_CLIENT_ID: 'google-client',
      GOOGLE_CLIENT_SECRET: 'google-secret',
      GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/google/callback',
      WEB_ORIGIN: 'http://localhost:5173',
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnvironment;
    global.fetch = originalFetch;
  });

  it('looks up one refresh session by the cookie session id and rotates it', async () => {
    const id = new Types.ObjectId();
    const secret = 's'.repeat(48);
    const tokenHash = await argon2.hash(secret, { type: argon2.argon2id });
    const user = {
      _id: new Types.ObjectId(),
      displayName: 'Student',
      email: 'student@example.test',
      emailVerified: true,
      role: 'student',
      requestedRole: 'student',
      tutorApproval: 'none',
      followedTags: [],
      skillLevel: 'beginner',
      deactivated: false,
    };
    const refreshSessions = {
      findOne: jest
        .fn()
        .mockResolvedValue({ _id: id, userId: user._id, tokenHash }),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      create: jest.fn().mockResolvedValue({ _id: new Types.ObjectId() }),
    };
    const users = { findById: jest.fn().mockResolvedValue(user) };
    const { service, dependencies } = serviceWith({ users, refreshSessions });
    const response = { cookie: jest.fn() };

    await expect(
      service.refresh(`${id}.${secret}`, response as never),
    ).resolves.toMatchObject({
      accessToken: 'access-token',
      user: {
        id: user._id.toString(),
        role: 'student',
        skillLevel: 'beginner',
      },
    });

    expect(refreshSessions.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: id.toString() }),
    );
    expect(refreshSessions.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: id }),
      expect.anything(),
    );
    expect(response.cookie).toHaveBeenCalled();
    expect(dependencies.jwt.sign).toHaveBeenCalledWith(
      { id: user._id.toString(), role: user.role, email: user.email },
      { expiresIn: '15m' },
    );
  });

  it('rejects a malformed refresh cookie without querying the database', async () => {
    const { service, dependencies } = serviceWith();
    await expect(
      service.refresh('not-a-session', {} as never),
    ).rejects.toBeInstanceOf(InvalidRefreshSessionException);
    expect(dependencies.refreshSessions.findOne).not.toHaveBeenCalled();
  });

  it('signs the Google role, level, state, and nonce into a short-lived transaction', async () => {
    const jwt = { sign: jest.fn().mockReturnValue('signed-transaction') };
    const { service } = serviceWith({ jwt });
    const response = { cookie: jest.fn(), redirect: jest.fn() };

    await service.googleStart(response as never, 'tutor', 'advanced');

    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'google-oauth',
        requestedRole: 'tutor',
        skillLevel: 'advanced',
        state: expect.any(String),
        nonce: expect.any(String),
      }),
      { expiresIn: '10m' },
    );
    expect(response.cookie).toHaveBeenCalledWith(
      'codenest_google_transaction',
      'signed-transaction',
      expect.objectContaining({ httpOnly: true, maxAge: 600_000 }),
    );
    const providerUrl = new URL(response.redirect.mock.calls[0][0]);
    expect(providerUrl.origin).toBe('https://accounts.google.com');
    expect(providerUrl.searchParams.get('scope')).toBe('openid email profile');
    expect(providerUrl.searchParams.has('access_type')).toBe(false);
    expect(providerUrl.searchParams.has('skillLevel')).toBe(false);
  });

  it('passes the optional Google level through the HTTP boundary and rejects invalid levels', async () => {
    const googleStart = jest.fn((response: Response) =>
      response.status(204).end(),
    );
    const register = jest.fn();
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: { googleStart, register } },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );

    try {
      await app.listen(0, '127.0.0.1');
      const { port } = app.getHttpServer().address() as AddressInfo;
      const auth = 'http://127.0.0.1:' + port + '/auth';
      const get = (query = '') => fetch(auth + '/google' + query);

      expect(
        (await get('?requestedRole=tutor&skillLevel=intermediate')).status,
      ).toBe(204);
      expect(googleStart).toHaveBeenLastCalledWith(
        expect.anything(),
        'tutor',
        'intermediate',
      );
      expect((await get()).status).toBe(204);
      expect(googleStart).toHaveBeenLastCalledWith(
        expect.anything(),
        undefined,
        undefined,
      );
      expect((await get('?skillLevel=expert')).status).toBe(400);
      expect(
        (await get('?skillLevel=beginner&skillLevel=advanced')).status,
      ).toBe(400);
      expect(googleStart).toHaveBeenCalledTimes(2);

      const registration = await fetch(auth + '/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: 'Student',
          email: 'student@example.test',
          password: 'strong-password',
          requestedRole: 'student',
          skillLevel: 'expert',
        }),
      });
      expect(registration.status).toBe(400);
      expect(register).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('redirects safely when a verified Google token has the wrong nonce', async () => {
    const { service } = serviceWith({
      jwt: {
        sign: jest.fn(),
        verify: jest.fn().mockReturnValue({
          type: 'google-oauth',
          state: 'expected-state',
          nonce: 'expected-nonce',
          requestedRole: 'student',
        }),
      },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id_token: 'signed-token' }),
    }) as never;
    const verification = jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockResolvedValue({
        getPayload: () => ({
          sub: 'google-user',
          email: 'student@example.test',
          email_verified: true,
          nonce: 'wrong-nonce',
        }),
      } as never);
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      'code',
      'expected-state',
      undefined,
      {
        cookies: { codenest_google_transaction: 'signed-transaction' },
      } as never,
      response as never,
    );

    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=invalid_google_response',
    );

    verification.mockRestore();
  });

  it('rejects transactions with an unsupported skill level before token exchange', async () => {
    const { service } = serviceWith({
      jwt: {
        verify: jest.fn().mockReturnValue({
          type: 'google-oauth',
          state: 'state',
          nonce: 'nonce',
          requestedRole: 'student',
          skillLevel: 'expert',
        }),
      },
    });
    global.fetch = jest.fn();
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      'code',
      'state',
      undefined,
      { cookies: { codenest_google_transaction: 'transaction' } } as never,
      response as never,
    );

    expect(global.fetch).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=invalid_google_response',
    );
  });

  it('rejects a Google identity whose email is not verified', async () => {
    const { service } = serviceWith({
      jwt: {
        verify: jest.fn().mockReturnValue({
          type: 'google-oauth',
          state: 'state',
          nonce: 'nonce',
          requestedRole: 'student',
        }),
      },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id_token: 'signed-token' }),
    }) as never;
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-user',
        email: 'student@example.test',
        email_verified: false,
        nonce: 'nonce',
      }),
    } as never);
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      'code',
      'state',
      undefined,
      { cookies: { codenest_google_transaction: 'transaction' } } as never,
      response as never,
    );

    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=invalid_google_response',
    );
  });

  const googleLevels = [undefined, 'intermediate'] as const;
  it.each(googleLevels)(
    'creates a pending Google tutor with level %s',
    async (skillLevel) => {
      const expectedLevel = skillLevel ?? 'beginner';
      const tutor = {
        _id: new Types.ObjectId(),
        displayName: 'Tutor Applicant',
        email: 'tutor@example.test',
        emailVerified: false,
        role: 'student',
        requestedRole: 'tutor',
        tutorApproval: 'pending',
        followedTags: [],
        skillLevel: expectedLevel,
        deactivated: false,
      };
      const users = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(tutor),
      };
      const email = {
        configured: true,
        sendVerification: jest.fn().mockResolvedValue({ status: 'sent' }),
      };
      const jwt = new JwtService({ secret: 'google-transaction-test-secret' });
      const { service } = serviceWith({ users, jwt, email });
      const start = { cookie: jest.fn(), redirect: jest.fn() };
      await service.googleStart(start as never, 'tutor', skillLevel);
      const providerUrl = new URL(start.redirect.mock.calls[0][0]);
      const createSession = jest
        .spyOn(service, 'createSession')
        .mockResolvedValue({ accessToken: 'access', user: {} as never });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id_token: 'signed-token' }),
      }) as never;
      jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
        getPayload: () => ({
          sub: 'google-tutor',
          email: 'tutor@example.test',
          email_verified: true,
          nonce: providerUrl.searchParams.get('nonce'),
          name: 'Tutor Applicant',
        }),
      } as never);
      const response = { clearCookie: jest.fn(), redirect: jest.fn() };

      await service.googleCallback(
        'code',
        providerUrl.searchParams.get('state') ?? undefined,
        undefined,
        {
          cookies: {
            codenest_google_transaction: start.cookie.mock.calls[0][1],
          },
        } as never,
        response as never,
      );

      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'student',
          requestedRole: 'tutor',
          tutorApproval: 'pending',
          emailVerified: false,
          skillLevel: expectedLevel,
        }),
      );
      expect(email.sendVerification).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'tutor@example.test',
          verificationUrl: expect.stringContaining('/verify-email?token='),
        }),
      );
      expect(createSession).not.toHaveBeenCalled();
      expect(response.redirect).toHaveBeenCalledWith(
        'http://localhost:5173/auth/callback?error=email_verification_required',
      );
    },
  );

  const existingGoogleCases = [
    { alreadyLinked: true, skillLevel: undefined },
    { alreadyLinked: true, skillLevel: 'intermediate' },
    { alreadyLinked: false, skillLevel: 'intermediate' },
  ];
  it.each(existingGoogleCases)(
    'keeps tutor data (linked=$alreadyLinked, level=$skillLevel)',
    async ({ alreadyLinked, skillLevel }) => {
      const tutor = {
        _id: new Types.ObjectId(),
        googleId: undefined,
        email: 'tutor@example.test',
        emailVerified: true,
        role: 'tutor',
        skillLevel: 'advanced',
        deactivated: false,
      };
      const linkedTutor = {
        ...tutor,
        googleId: 'google-tutor',
        emailVerified: true,
      };
      const users = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(alreadyLinked ? linkedTutor : null)
          .mockResolvedValueOnce(tutor),
        findOneAndUpdate: jest.fn().mockResolvedValue(linkedTutor),
        create: jest.fn(),
      };
      const { service } = serviceWith({
        users,
        jwt: {
          verify: jest.fn().mockReturnValue({
            type: 'google-oauth',
            state: 'state',
            nonce: 'nonce',
            requestedRole: 'student',
            skillLevel,
          }),
        },
      });
      const createSession = jest
        .spyOn(service, 'createSession')
        .mockResolvedValue({ accessToken: 'access', user: {} as never });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id_token: 'signed-token' }),
      }) as never;
      jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
        getPayload: () => ({
          sub: 'google-tutor',
          email: 'tutor@example.test',
          email_verified: true,
          nonce: 'nonce',
        }),
      } as never);

      await service.googleCallback(
        'code',
        'state',
        undefined,
        { cookies: { codenest_google_transaction: 'transaction' } } as never,
        { clearCookie: jest.fn(), redirect: jest.fn() } as never,
      );

      if (alreadyLinked) {
        expect(users.findOneAndUpdate).not.toHaveBeenCalled();
      } else {
        expect(users.findOneAndUpdate).toHaveBeenCalledWith(
          { _id: tutor._id, googleId: { $exists: false } },
          { $set: { googleId: 'google-tutor' } },
          { new: true },
        );
      }
      expect(users.create).not.toHaveBeenCalled();
      expect(createSession).toHaveBeenCalledWith(
        linkedTutor,
        expect.anything(),
      );
    },
  );

  it('does not let Google bypass CodeNest verification for an existing account', async () => {
    const user = {
      _id: new Types.ObjectId(),
      googleId: undefined,
      email: 'student@example.test',
      emailVerified: false,
      role: 'student',
      deactivated: false,
    };
    const linkedUser = { ...user, googleId: 'google-student' };
    const users = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(user),
      findOneAndUpdate: jest.fn().mockResolvedValue(linkedUser),
    };
    const email = {
      configured: true,
      sendVerification: jest.fn().mockResolvedValue({ status: 'sent' }),
    };
    const { service } = serviceWith({
      users,
      email,
      jwt: {
        sign: jest.fn().mockReturnValue('verification-token'),
        verify: jest.fn().mockReturnValue({
          type: 'google-oauth',
          state: 'state',
          nonce: 'nonce',
          requestedRole: 'student',
        }),
      },
    });
    const createSession = jest.spyOn(service, 'createSession');
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id_token: 'signed-token' }),
    }) as never;
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-student',
        email: 'student@example.test',
        email_verified: true,
        nonce: 'nonce',
      }),
    } as never);
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      'code',
      'state',
      undefined,
      { cookies: { codenest_google_transaction: 'transaction' } } as never,
      response as never,
    );

    expect(users.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: user._id, googleId: { $exists: false } },
      { $set: { googleId: 'google-student' } },
      { new: true },
    );
    expect(email.sendVerification).toHaveBeenCalledTimes(1);
    expect(createSession).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=email_verification_required',
    );
  });

  it('shows a safe recovery state when Google verification email delivery fails', async () => {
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
      deactivated: false,
    };
    const users = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null),
      create: jest.fn().mockResolvedValue(user),
    };
    const { service } = serviceWith({
      users,
      email: {
        configured: true,
        sendVerification: jest.fn().mockResolvedValue({ status: 'failed' }),
      },
      jwt: {
        sign: jest.fn().mockReturnValue('verification-token'),
        verify: jest.fn().mockReturnValue({
          type: 'google-oauth',
          state: 'state',
          nonce: 'nonce',
          requestedRole: 'student',
        }),
      },
    });
    const createSession = jest.spyOn(service, 'createSession');
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id_token: 'signed-token' }),
    }) as never;
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-student',
        email: 'student@example.test',
        email_verified: true,
        nonce: 'nonce',
      }),
    } as never);
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      'code',
      'state',
      undefined,
      { cookies: { codenest_google_transaction: 'transaction' } } as never,
      response as never,
    );

    expect(createSession).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=email_verification_delivery_failed',
    );
  });

  it.each([
    ['admin', false, 'account_requires_password'],
    ['student', true, 'account_unavailable'],
  ])(
    'blocks Google access for role=%s deactivated=%s',
    async (role, deactivated, expectedCode) => {
      const users = {
        findOne: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId(),
          googleId: 'google-user',
          email: 'member@example.test',
          role,
          deactivated,
        }),
      };
      const { service } = serviceWith({
        users,
        jwt: {
          verify: jest.fn().mockReturnValue({
            type: 'google-oauth',
            state: 'state',
            nonce: 'nonce',
            requestedRole: 'student',
          }),
        },
      });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id_token: 'signed-token' }),
      }) as never;
      jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
        getPayload: () => ({
          sub: 'google-user',
          email: 'member@example.test',
          email_verified: true,
          nonce: 'nonce',
        }),
      } as never);
      const response = { clearCookie: jest.fn(), redirect: jest.fn() };

      await service.googleCallback(
        'code',
        'state',
        undefined,
        { cookies: { codenest_google_transaction: 'transaction' } } as never,
        response as never,
      );

      expect(response.redirect).toHaveBeenCalledWith(
        `http://localhost:5173/auth/callback?error=${expectedCode}`,
      );
    },
  );

  it('maps cancelled Google consent to a safe frontend error', async () => {
    const { service } = serviceWith();
    const response = { clearCookie: jest.fn(), redirect: jest.fn() };

    await service.googleCallback(
      undefined,
      undefined,
      'access_denied',
      { cookies: {} } as never,
      response as never,
    );

    expect(response.redirect).toHaveBeenCalledWith(
      'http://localhost:5173/auth/callback?error=oauth_cancelled',
    );
  });

  it('recovers a concurrent Google-user creation only for the same subject', async () => {
    const racedUser = {
      _id: new Types.ObjectId(),
      googleId: 'google-race',
      email: 'student@example.test',
      role: 'student',
      deactivated: false,
    };
    const users = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(racedUser),
      create: jest.fn().mockRejectedValue({ code: 11000 }),
    };
    const { service } = serviceWith({ users });
    const resolveGoogleUser = (
      service as unknown as {
        resolveGoogleUser: (input: {
          googleId: string;
          email: string;
          displayName?: string;
          requestedRole: 'student' | 'tutor';
        }) => Promise<unknown>;
      }
    ).resolveGoogleUser.bind(service);

    await expect(
      resolveGoogleUser({
        googleId: 'google-race',
        email: 'student@example.test',
        requestedRole: 'student',
      }),
    ).resolves.toBe(racedUser);
  });
});
