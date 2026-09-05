import type { Connection } from 'mongoose';

export const r2MediaUploadsMigration = {
  version: '005-r2-media-uploads',
  description:
    'Create transient media-upload indexes for private Cloudflare R2 uploads.',
  async up(connection: Connection) {
    await connection.collection('mediauploads').createIndexes([
      { key: { ownerId: 1 }, name: 'ownerId_1' },
      {
        key: { providerUploadId: 1 },
        name: 'providerUploadId_1',
        unique: true,
        sparse: true,
      },
      {
        key: { expiresAt: 1 },
        name: 'expiresAt_1',
        expireAfterSeconds: 0,
      },
    ]);
  },
} as const;
