import { type Connection } from 'mongoose';

export const courseReviewWorkflowMigration = {
  version: '010-course-review-workflow',
  description:
    'Index course review queues while preserving previously published courses.',
  async up(connection: Connection) {
    const courses = connection.collection('courses');
    await courses.updateMany(
      { status: 'published', publishedAt: { $exists: false } },
      [{ $set: { publishedAt: { $ifNull: ['$updatedAt', '$createdAt'] } } }],
    );
    await courses.createIndex(
      { status: 1, submittedAt: -1, updatedAt: -1 },
      { name: 'status_1_submittedAt_-1_updatedAt_-1' },
    );
  },
} as const;
