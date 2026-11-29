import type { Connection } from 'mongoose';

export const learningAssistantMigration = {
  version: '016-learning-assistant',
  description:
    'One roadmap/conversation state per learner and paginated chat history without automatic expiry.',
  async up(connection: Connection) {
    await connection
      .collection('learningroadmaps')
      .createIndex({ userId: 1 }, { unique: true });
    await connection
      .collection('learningmessages')
      .createIndex({ userId: 1, conversationId: 1, _id: -1 });
  },
} as const;
