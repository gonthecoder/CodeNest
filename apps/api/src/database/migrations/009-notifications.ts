import { type Connection } from 'mongoose';

export const notificationsMigration = {
  version: '009-notifications',
  description:
    'Create recipient feeds, unread lookups, and idempotency indexes.',
  async up(connection: Connection) {
    const notifications = connection.collection('notifications');
    await notifications.createIndex(
      { recipientId: 1, createdAt: -1 },
      { name: 'recipientId_1_createdAt_-1' },
    );
    await notifications.createIndex(
      { recipientId: 1, isRead: 1, createdAt: -1 },
      { name: 'recipientId_1_isRead_1_createdAt_-1' },
    );
    await notifications.createIndex(
      { dedupeKey: 1 },
      { name: 'dedupeKey_1', unique: true },
    );
  },
} as const;
