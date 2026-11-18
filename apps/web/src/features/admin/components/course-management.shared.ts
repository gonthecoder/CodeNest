import type { Course, CourseStatus } from '../../../types/models';

export type CourseStatusFilter = '' | CourseStatus;
export type ModerationAction = 'reject' | 'hide';
export type ManagedCourse = Course & {
  platformFeePercent: number;
  platformFeeVnd: number;
  accessRevoked?: boolean;
};
export type ManagedCoursesResponse = {
  items: ManagedCourse[];
  totalPlatformFeeVnd: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};
export type Confirmation = { course: Course; action: ModerationAction };

export const statusLabels: Record<CourseStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  rejected: 'Rejected',
  hidden: 'Hidden',
};
export const reviewDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** The notice shown after a moderation decision succeeds. */
export const moderationMessage = (
  title: string,
  action: 'approve' | ModerationAction,
  revoke: boolean,
) =>
  action === 'approve'
    ? `${title} is now available in the catalogue.`
    : action === 'reject'
      ? `${title} was returned to the tutor.`
      : revoke
        ? `${title} was hidden and enrolled learners lost access.`
        : `${title} was hidden from the catalogue.`;
