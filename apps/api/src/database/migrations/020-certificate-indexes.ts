import type { Connection } from 'mongoose';
import { Certificate } from '../../certificates/certificate.schema';

export const certificateIndexesMigration = {
  version: '020-certificate-indexes',
  description: 'Create course completion certificate indexes.',
  async up(connection: Connection) {
    await connection.model(Certificate.name).createIndexes();
  },
} as const;
