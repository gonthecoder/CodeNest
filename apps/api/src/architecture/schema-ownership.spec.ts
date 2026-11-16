import type { DynamicModule, FactoryProvider, Type } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { SchemaFactory } from '@nestjs/mongoose';
import { Schema, createConnection } from 'mongoose';
import { DatabaseModule } from '../database/database.module';
import * as notificationTypes from '../notifications/types/notification.types';
import * as notificationSchemas from '../notifications/schemas/notification.schema';
import * as sharedTypes from '../common/types/domain.types';
import * as questionBankSchemas from '../assessment/schemas/question-bank-item.schema';
import * as quizSchemas from '../assessment/schemas/quiz.schema';
import * as quizAttemptSchemas from '../assessment/schemas/quiz-attempt.schema';
import {
  ComprehensiveAssessmentAttempt,
  ComprehensiveAssessmentAttemptSchema,
} from '../assessment/schemas/comprehensive-assessment-attempt.schema';
import * as questionSchemas from '../community/schemas/question.schema';
import * as answerSchemas from '../community/schemas/answer.schema';
import * as commentSchemas from '../community/schemas/comment.schema';
import * as voteSchemas from '../community/schemas/vote.schema';
import * as reportSchemas from '../community/schemas/report.schema';
import * as userSchemas from '../auth/schemas/user.schema';
import * as refreshSessionSchemas from '../auth/schemas/refresh-session.schema';
import * as certificateSchemas from '../certificates/certificate.schema';
import * as courseSchemas from '../courses/schemas/course.schema';
import * as studentReviewSchemas from '../courses/schemas/course-student-review.schema';
import * as courseProgressSchemas from '../courses/schemas/course-progress.schema';
import * as enrolmentSchemas from '../courses/schemas/enrolment.schema';
import * as lessonProgressSchemas from '../courses/schemas/lesson-progress.schema';
import * as paymentSchemas from '../courses/schemas/payment.schema';
import * as tagSchemas from '../database/schemas/tag.schema';
import * as roadmapSchemas from '../learning-roadmap/schemas/learning-roadmap.schema';
import * as messageSchemas from '../learning-roadmap/schemas/learning-message.schema';
import * as knowledgeSchemas from '../learning-roadmap/schemas/course-knowledge.schema';
import * as mediaUploadSchemas from '../storage/schemas/media-upload.schema';

describe('Canonical schema ownership and centralized model registration', () => {
  const connection = createConnection();

  beforeAll(() => {
    const featureModules = Reflect.getMetadata(
      MODULE_METADATA.IMPORTS,
      DatabaseModule,
    ) as DynamicModule[];
    for (const feature of featureModules)
      for (const provider of feature.providers || [])
        if (typeof provider === 'object' && 'useFactory' in provider)
          (provider as FactoryProvider).useFactory(connection);
  });

  afterAll(async () => {
    await connection.close();
  });

  it.each([
    ['course knowledge schema', knowledgeSchemas] as const,
    ['learning roadmap schema', roadmapSchemas] as const,
    ['learning message schema', messageSchemas] as const,
    ['shared types', sharedTypes] as const,
    ['notification types', notificationTypes] as const,
    ['notification schema', notificationSchemas] as const,
    ['course schemas', courseSchemas] as const,
    ['student review schema', studentReviewSchemas] as const,
    ['enrolment schemas', enrolmentSchemas] as const,
    ['course progress schemas', courseProgressSchemas] as const,
    ['lesson progress schemas', lessonProgressSchemas] as const,
    ['payment schemas', paymentSchemas] as const,
    ['media upload schemas', mediaUploadSchemas] as const,
    ['user schemas', userSchemas] as const,
    ['refresh session schemas', refreshSessionSchemas] as const,
    ['certificate schema', certificateSchemas] as const,
    ['shared tag schema', tagSchemas] as const,
    ['question schema', questionSchemas] as const,
    ['answer schema', answerSchemas] as const,
    ['comment schema', commentSchemas] as const,
    ['vote schema', voteSchemas] as const,
    ['report schema', reportSchemas] as const,
    ['question bank schema', questionBankSchemas] as const,
    ['quiz schema', quizSchemas] as const,
    ['quiz attempt schema', quizAttemptSchemas] as const,
    [
      'comprehensive assessment attempt schema',
      { ComprehensiveAssessmentAttempt, ComprehensiveAssessmentAttemptSchema },
    ] as const,
  ])('registers the canonical runtime contracts from %s', (_name, source) => {
    expect(Object.keys(source).length).toBeGreaterThan(0);
    expect(Object.keys(connection.models)).toHaveLength(24);
    const registeredSchemas = Object.values(connection.models).map(
      (model) => model.schema,
    );
    const modules = connection.models.Course.schema.path(
      'modules',
    ) as Schema.Types.DocumentArray;
    const lessons = modules.schema.path(
      'lessons',
    ) as Schema.Types.DocumentArray;
    for (const [name, value] of Object.entries(source)) {
      if (value instanceof Schema)
        expect([
          ...registeredSchemas,
          modules.schema,
          lessons.schema,
        ]).toContain(value);
      else if (typeof value === 'function') {
        const schema = (source as Record<string, unknown>)[
          `${value.name}Schema`
        ] as Schema;
        expect(schema).toBeInstanceOf(Schema);
        expect(
          SchemaFactory.createForClass(value as Type<unknown>).obj,
        ).toEqual(schema.obj);
      } else if (name === 'DIFFICULTIES')
        expect(
          connection.models.Course.schema.path('difficulty').options.enum,
        ).toEqual(value);
      else if (name === 'NotificationType')
        expect(
          connection.models.Notification.schema.path('type').options.enum,
        ).toEqual(value);
      else throw new Error(`Unexpected canonical export: ${name}`);
    }
  });
});
