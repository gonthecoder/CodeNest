import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  assertOwner,
  assertOwnerOrAdmin,
  type AuthUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from './common';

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
      UnauthorizedException,
    );
  });
});
