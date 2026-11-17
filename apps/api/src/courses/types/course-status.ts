export const COURSE_STATUSES = [
  'draft',
  'pending_review',
  'published',
  'rejected',
  'hidden',
] as const;

export type CourseStatus = (typeof COURSE_STATUSES)[number];
