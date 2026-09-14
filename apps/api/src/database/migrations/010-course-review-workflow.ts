import { type Connection } from 'mongoose';

export const courseReviewWorkflowMigration = {
  version: '010-course-review-workflow',
  description:
    'Move legacy published courses into review and index moderation queues.',
  async up(connection: Connection) {
    const courses = connection.collection('courses');
    await courses.updateMany(
      { status: 'published', reviewedAt: { $exists: false } },
      [
        {
          $set: {
            status: 'pending_review',
            submittedAt: '$$NOW',
            publishedAt: { $ifNull: ['$updatedAt', '$createdAt'] },
            reviewNote: '',
          },
        },
      ],
    );
    await courses.createIndex(
      { status: 1, submittedAt: -1, updatedAt: -1 },
      { name: 'status_1_submittedAt_-1_updatedAt_-1' },
    );
  },
} as const;
