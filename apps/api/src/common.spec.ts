import { ForbiddenException } from '@nestjs/common';
import { assertOwner, assertOwnerOrAdmin, type AuthUser } from './common';

const admin: AuthUser = { id: 'admin-id', role: 'admin', email: 'admin@example.com' };
const author: AuthUser = { id: 'author-id', role: 'student', email: 'author@example.com' };

describe('content ownership rules', () => {
  it('allows only the author to edit or accept content', () => {
    expect(() => assertOwner('author-id', author)).not.toThrow();
    expect(() => assertOwner('author-id', admin)).toThrow(ForbiddenException);
  });

  it('still allows an admin to hide content for moderation', () => {
    expect(() => assertOwnerOrAdmin('author-id', admin)).not.toThrow();
  });
});
