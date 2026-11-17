import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import type { Course } from '../schemas/course.schema';
import type { CourseStatus } from '../types/course-status';

/** The review fields of a course; the only place that assigns `status` is this file. */
type ReviewState = Pick<
  Course,
  | 'status'
  | 'submittedAt'
  | 'reviewNote'
  | 'reviewedAt'
  | 'reviewedBy'
  | 'accessRevoked'
  | 'publishedAt'
>;

export const MODERATION_ACTIONS = ['approve', 'reject', 'hide'] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

const PENDING_ONLY =
  'Only a course pending review can be approved or rejected.';

const MODERATION: Record<
  ModerationAction,
  { from: readonly CourseStatus[]; to: CourseStatus; error: string }
> = {
  approve: { from: ['pending_review'], to: 'published', error: PENDING_ONLY },
  reject: { from: ['pending_review'], to: 'rejected', error: PENDING_ONLY },
  // Hiding an already hidden course lets an admin escalate to (or lift) a revocation.
  hide: {
    from: ['published', 'hidden'],
    to: 'hidden',
    error: 'Only a published or hidden course can be hidden.',
  },
};

/** Tutor sends the course (back) to the admin queue and clears the previous review. */
export function submitForReview(course: ReviewState, now = new Date()) {
  course.status = 'pending_review';
  course.submittedAt = now;
  course.reviewNote = '';
  course.reviewedAt = undefined;
  course.reviewedBy = undefined;
}

/** Admin decision. Throws 400 when the action does not apply to the current status. */
export function applyModeration(
  course: ReviewState,
  action: ModerationAction,
  decision: { adminId: string; note?: string; revokeAccess?: boolean },
  now = new Date(),
) {
  const rule = MODERATION[action];
  if (!rule.from.includes(course.status))
    throw new BadRequestException(rule.error);
  const reviewNote = decision.note?.trim() || '';
  if (action !== 'approve' && !reviewNote)
    throw new BadRequestException(
      'Explain why the course is being rejected or hidden.',
    );
  course.status = rule.to;
  course.accessRevoked = action === 'hide' && Boolean(decision.revokeAccess);
  course.reviewNote = reviewNote;
  course.reviewedAt = now;
  course.reviewedBy = new Types.ObjectId(decision.adminId);
  if (action === 'approve' && !course.publishedAt) course.publishedAt = now;
}
