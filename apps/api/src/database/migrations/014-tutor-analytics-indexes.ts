import type { Connection } from 'mongoose';

export const tutorAnalyticsIndexesMigration = {
  version: '014-tutor-analytics-indexes',
  description:
    'Index tutor-owned course analytics without changing learner data.',
  async up(connection: Connection) {
    await connection
      .collection('enrolments')
      .createIndex({ courseId: 1, userId: 1 });
    await connection
      .collection('lessonprogresses')
      .createIndex({ courseId: 1, completed: 1, userId: 1 });
    await connection
      .collection('quizzes')
      .createIndex({ tutorId: 1, courseId: 1 });
    await connection
      .collection('quizattempts')
      .createIndex({ quizId: 1, studentId: 1, createdAt: -1, _id: -1 });
  },
} as const;
