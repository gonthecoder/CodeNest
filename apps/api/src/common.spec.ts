import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  assertOwner,
  assertOwnerOrAdmin,
  type AuthUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from './common';
import {
  AccountUnavailableException,
  InvalidAccessTokenException,
  SessionExpiredException,
} from './common/exceptions';

const admin: AuthUser = {
  id: 'admin-id',
  role: 'admin',
  email: 'admin@example.com',
};
const author: AuthUser = {
  id: 'author-id',
  role: 'student',
  email: 'author@example.com',
};

describe('content ownership rules', () => {
  it('allows only the author to edit or accept content', () => {
    expect(() => assertOwner('author-id', author)).not.toThrow();
    expect(() => assertOwner('author-id', admin)).toThrow(ForbiddenException);
  });

  it('still allows an admin to hide content for moderation', () => {
    expect(() => assertOwnerOrAdmin('author-id', admin)).not.toThrow();
  });
});

describe('MongoDB identifier validation', () => {
  const pipe = new ParseMongoIdPipe();

  it('accepts canonical ObjectId strings and rejects malformed route ids', () => {
    expect(pipe.transform('507f1f77bcf86cd799439011')).toBe(
      '507f1f77bcf86cd799439011',
    );
    expect(() => pipe.transform('not-an-id')).toThrow(BadRequestException);
  });
});

describe('JwtAuthGuard account state', () => {
  const request = { headers: { authorization: 'Bearer token' } } as {
    headers: { authorization: string };
    user?: AuthUser;
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  };
  const jwt = {
    verify: jest.fn().mockReturnValue({
      id: '507f1f77bcf86cd799439011',
      role: 'tutor',
      email: 'old@example.com',
    }),
  };
  const query = {
    select: jest.fn().mockReturnThis(),
    lean: jest.fn(),
  };
  const users = { findOne: jest.fn().mockReturnValue(query) };
  const guard = new JwtAuthGuard(jwt as never, users as never);

  beforeEach(() => {
    jest.clearAllMocks();
    jwt.verify.mockReturnValue({
      id: '507f1f77bcf86cd799439011',
      role: 'tutor',
      email: 'old@example.com',
    });
    users.findOne.mockReturnValue(query);
  });

  it('uses the current database role instead of a stale token role', async () => {
    query.lean.mockResolvedValue({
      _id: { toString: () => '507f1f77bcf86cd799439011' },
      role: 'student',
      email: 'current@example.com',
    });

    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: '507f1f77bcf86cd799439011',
      role: 'student',
      email: 'current@example.com',
    });
    expect(users.findOne).toHaveBeenCalledWith({
      _id: '507f1f77bcf86cd799439011',
      deactivated: false,
      emailVerified: true,
    });
  });

  it('rejects a token when its account is no longer active', async () => {
    query.lean.mockResolvedValue(null);
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      AccountUnavailableException,
    );
  });

  it('distinguishes expired and invalid access tokens', async () => {
    jwt.verify.mockImplementationOnce(() => {
      const error = new Error('expired');
      error.name = 'TokenExpiredError';
      throw error;
    });
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      SessionExpiredException,
    );

    jwt.verify.mockImplementationOnce(() => {
      throw new Error('malformed');
    });
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(
      InvalidAccessTokenException,
    );
  });

  it('does not translate a database failure into a 401', async () => {
    const databaseError = new Error('database unavailable');
    query.lean.mockRejectedValue(databaseError);

    await expect(guard.canActivate(context as never)).rejects.toBe(
      databaseError,
    );
  });
});
