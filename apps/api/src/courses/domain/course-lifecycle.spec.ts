import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { COURSE_STATUSES, type CourseStatus } from '../types/course-status';
import {
  applyModeration,
  MODERATION_ACTIONS,
  type ModerationAction,
  submitForReview,
} from './course-lifecycle';

const adminId = new Types.ObjectId().toString();
const now = new Date('2026-01-02T03:04:05.000Z');
const course = (status: CourseStatus) => ({
  status,
  submittedAt: new Date('2025-12-01T00:00:00.000Z'),
  reviewNote: 'old note',
  reviewedAt: new Date('2025-12-02T00:00:00.000Z'),
  reviewedBy: new Types.ObjectId(),
  accessRevoked: false,
  publishedAt: undefined as Date | undefined,
});

const allowed: Record<ModerationAction, CourseStatus[]> = {
  approve: ['pending_review'],
  reject: ['pending_review'],
  hide: ['published', 'hidden'],
};
const target: Record<ModerationAction, CourseStatus> = {
  approve: 'published',
  reject: 'rejected',
  hide: 'hidden',
};

describe('course lifecycle', () => {
  describe.each(MODERATION_ACTIONS)('%s', (action) => {
    it.each(COURSE_STATUSES)('from %s', (status) => {
      const item = course(status);
      const run = () =>
        applyModeration(item, action, { adminId, note: 'a reason' }, now);
      if (!allowed[action].includes(status)) {
        expect(run).toThrow(BadRequestException);
        expect(item.status).toBe(status);
        return;
      }
      run();
      expect(item).toMatchObject({
        status: target[action],
        reviewNote: 'a reason',
        reviewedAt: now,
        accessRevoked: false,
      });
      expect(item.reviewedBy.toString()).toBe(adminId);
    });
  });

  it.each(['reject', 'hide'] as const)('requires a note to %s', (action) => {
    const item = course(action === 'hide' ? 'published' : 'pending_review');
    expect(() =>
      applyModeration(item, action, { adminId, note: '   ' }, now),
    ).toThrow('Explain why the course is being rejected or hidden.');
    expect(item.reviewNote).toBe('old note');
  });

  it('approves without a note and keeps the first publication date', () => {
    const first = course('pending_review');
    applyModeration(first, 'approve', { adminId }, now);
    expect(first).toMatchObject({ reviewNote: '', publishedAt: now });

    const again = course('pending_review');
    again.publishedAt = new Date('2025-06-01T00:00:00.000Z');
    applyModeration(again, 'approve', { adminId }, now);
    expect(again.publishedAt).toEqual(new Date('2025-06-01T00:00:00.000Z'));
  });

  it('revokes access only when hiding, and any other decision lifts it', () => {
    const hidden = course('published');
    applyModeration(
      hidden,
      'hide',
      { adminId, note: 'abuse', revokeAccess: true },
      now,
    );
    expect(hidden.accessRevoked).toBe(true);
    applyModeration(hidden, 'hide', { adminId, note: 'restored' }, now);
    expect(hidden.accessRevoked).toBe(false);

    const approved = course('pending_review');
    approved.accessRevoked = true;
    applyModeration(approved, 'approve', { adminId, revokeAccess: true }, now);
    expect(approved.accessRevoked).toBe(false);
  });

  it('submitForReview queues the course and clears the previous review', () => {
    const item = course('rejected');
    submitForReview(item, now);
    expect(item).toMatchObject({
      status: 'pending_review',
      submittedAt: now,
      reviewNote: '',
      reviewedAt: undefined,
      reviewedBy: undefined,
    });
  });
});
