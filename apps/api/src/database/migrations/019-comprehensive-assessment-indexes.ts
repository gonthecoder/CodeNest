import type { Connection } from 'mongoose';
import { ComprehensiveAssessmentAttempt } from '../../assessment/schemas/comprehensive-assessment-attempt.schema';

export const comprehensiveAssessmentIndexesMigration = {
  version: '019-comprehensive-assessment-indexes',
  description: 'Create indexes for new comprehensive assessment attempts only.',
  async up(connection: Connection) {
    await connection.model(ComprehensiveAssessmentAttempt.name).createIndexes();
  },
} as const;
