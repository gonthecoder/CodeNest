import type { Connection } from 'mongoose';

export const courseKnowledgeMigration = {
  version: '015-course-knowledge',
  description:
    'One derived public-metadata embedding per reviewed course. Vector index is managed by rag:index.',
  async up(connection: Connection) {
    await connection
      .collection('courseknowledges')
      .createIndex({ courseId: 1 }, { unique: true });
  },
} as const;
