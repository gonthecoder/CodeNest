import type { Connection } from 'mongoose';

export const quizHistoryMigration = {
  version: '012-quiz-history',
  description:
    'Index personal assessment history in stable newest-first order.',
  async up(connection: Connection) {
    await connection
      .collection('quizattempts')
      .createIndex(
        { studentId: 1, createdAt: -1, _id: -1 },
        { name: 'studentId_1_createdAt_-1__id_-1' },
      );
  },
} as const;
