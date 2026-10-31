import type { Connection } from 'mongoose';

export const courseStudentReviewsMigration = {
  version: '013-course-student-reviews',
  description:
    'Enforce one student review per user/course and index the three public review orders.',
  async up(connection: Connection) {
    const reviews = connection.collection('coursestudentreviews');
    await reviews.createIndex({ userId: 1, courseId: 1 }, { unique: true });
    await reviews.createIndex({ courseId: 1, createdAt: -1, _id: -1 });
    await reviews.createIndex({
      courseId: 1,
      rating: -1,
      createdAt: -1,
      _id: -1,
    });
    await reviews.createIndex({
      courseId: 1,
      rating: 1,
      createdAt: -1,
      _id: -1,
    });
  },
} as const;
