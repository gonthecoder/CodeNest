import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import mongoose, { type Connection } from 'mongoose';
import { AppModule } from '../app.module';
import { baselineMigration } from './migrations/001-baseline';
import { objectIdReferencesMigration } from './migrations/002-object-id-references';
import { schemaReferenceTypesMigration } from './migrations/003-schema-reference-types';
import { questionAnswerCountsMigration } from './migrations/004-question-answer-counts';
import { r2MediaUploadsMigration } from './migrations/005-r2-media-uploads';
import { googleAuthIdentityMigration } from './migrations/006-google-auth-identity';
import { codeNestGoogleEmailVerificationMigration } from './migrations/007-codenest-google-email-verification';
import { openReportUniquenessMigration } from './migrations/008-open-report-uniqueness';
import { notificationsMigration } from './migrations/009-notifications';
import { courseReviewWorkflowMigration } from './migrations/010-course-review-workflow';
import { learningProgressTrackingMigration } from './migrations/011-learning-progress-tracking';
import { quizHistoryMigration } from './migrations/012-quiz-history';
import { courseStudentReviewsMigration } from './migrations/013-course-student-reviews';
import { tutorAnalyticsIndexesMigration } from './migrations/014-tutor-analytics-indexes';
import { courseKnowledgeMigration } from './migrations/015-course-knowledge';
import { learningAssistantMigration } from './migrations/016-learning-assistant';
import { coursePriceVndMigration } from './migrations/017-course-price-vnd';
import { courseCheckoutKeyMigration } from './migrations/018-course-checkout-key';
import { comprehensiveAssessmentIndexesMigration } from './migrations/019-comprehensive-assessment-indexes';
import { certificateIndexesMigration } from './migrations/020-certificate-indexes';

const migrations = [
  baselineMigration,
  objectIdReferencesMigration,
  schemaReferenceTypesMigration,
  questionAnswerCountsMigration,
  r2MediaUploadsMigration,
  googleAuthIdentityMigration,
  codeNestGoogleEmailVerificationMigration,
  openReportUniquenessMigration,
  notificationsMigration,
  courseReviewWorkflowMigration,
  learningProgressTrackingMigration,
  quizHistoryMigration,
  courseStudentReviewsMigration,
  tutorAnalyticsIndexesMigration,
  courseKnowledgeMigration,
  learningAssistantMigration,
  coursePriceVndMigration,
  courseCheckoutKeyMigration,
  comprehensiveAssessmentIndexesMigration,
  certificateIndexesMigration,
];

async function migrate() {
  const version = process.argv[2];
  const selected = version
    ? migrations.filter((migration) => migration.version === version)
    : migrations;
  if (!selected.length)
    throw new Error(`Unknown migration version: ${version}`);
  if (version && version !== baselineMigration.version) {
    mongoose.set('autoCreate', false);
    mongoose.set('autoIndex', false);
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const connection = app.get<Connection>(getConnectionToken());
    const history = connection.collection('schema_migrations');

    await history.createIndex({ version: 1 }, { unique: true });

    for (const migration of selected) {
      const completed = await history.findOne({ version: migration.version });
      if (completed) {
        console.log(`Skipping ${migration.version}; already applied.`);
        continue;
      }

      await migration.up(connection);
      await history.insertOne({
        version: migration.version,
        description: migration.description,
        appliedAt: new Date(),
      });
      console.log(`Applied ${migration.version}.`);
    }
  } finally {
    await app.close();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
