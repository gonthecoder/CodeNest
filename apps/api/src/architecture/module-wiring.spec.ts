import { ValidationPipe } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types, createConnection } from 'mongoose';
import type { AddressInfo } from 'node:net';
import { AdminCoursesService } from '../admin/admin-courses.service';
import { AdminModerationService } from '../admin/services/admin-moderation.service';
import { AdminTagsService } from '../admin/services/admin-tags.service';
import { AdminUsersService } from '../admin/services/admin-users.service';
import { AppModule } from '../app.module';
import { AssessmentService } from '../assessment/services/assessment.service';
import { AssessmentAnalyticsService } from '../assessment/services/assessment-analytics.service';
import { ComprehensiveAssessmentService } from '../assessment/services/comprehensive-assessment.service';
import { AuthService } from '../auth/auth.service';
import { ProfileOverviewService } from '../auth/services/profile-overview.service';
import { CertificateSchema } from '../certificates/certificate.schema';
import { CertificateService } from '../certificates/certificate.service';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { CommunityService } from '../community/services/community.service';
import { CoursePaymentService } from '../courses/services/course-payment.service';
import { CourseUploadService } from '../courses/services/course-upload.service';
import { LearningService } from '../courses/services/learning.service';
import { CourseStudentReviewsService } from '../courses/services/course-student-reviews.service';
import { EnrolmentService } from '../courses/services/enrolment.service';
import { LearningProgressService } from '../courses/services/learning-progress.service';
import { TutorAnalyticsService } from '../courses/services/tutor-analytics.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationPresenterService } from '../notifications/services/notification-presenter.service';
import { RecommendationService } from '../recommendations/recommendation.service';
import { LearningRoadmapSchema } from '../learning-roadmap/schemas/learning-roadmap.schema';
import { LearningMessageSchema } from '../learning-roadmap/schemas/learning-message.schema';
import { LearningAssistantStore } from '../learning-roadmap/services/learning-assistant.store';
import { LearningAssistantService } from '../learning-roadmap/services/learning-assistant.service';
import { LearningAssistantAi } from '../learning-roadmap/services/learning-assistant.ai';
import { CourseKnowledgeSchema } from '../learning-roadmap/schemas/course-knowledge.schema';
import { CourseCatalogService } from '../learning-roadmap/services/course-catalog.service';
import { CourseIndexService } from '../learning-roadmap/services/course-index.service';
import { LearningSourcesService } from '../learning-roadmap/services/learning-sources.service';
import { OllamaProvider } from '../learning-roadmap/providers/ollama.provider';
import { LearningContextService } from '../learning-roadmap/services/learning-context.service';
import { UserSchema } from '../auth/schemas/user.schema';
import { RefreshSessionSchema } from '../auth/schemas/refresh-session.schema';
import { TagSchema } from '../database/schemas/tag.schema';
import { QuestionSchema } from '../community/schemas/question.schema';
import { AnswerSchema } from '../community/schemas/answer.schema';
import { CommentSchema } from '../community/schemas/comment.schema';
import { VoteSchema } from '../community/schemas/vote.schema';
import { ReportSchema } from '../community/schemas/report.schema';
import { CourseSchema } from '../courses/schemas/course.schema';
import { CourseStudentReviewSchema } from '../courses/schemas/course-student-review.schema';
import { CourseProgressSchema } from '../courses/schemas/course-progress.schema';
import { EnrolmentSchema } from '../courses/schemas/enrolment.schema';
import { PaymentSchema } from '../courses/schemas/payment.schema';
import { MediaUploadSchema } from '../storage/schemas/media-upload.schema';
import { LessonProgressSchema } from '../courses/schemas/lesson-progress.schema';
import { QuestionBankItemSchema } from '../assessment/schemas/question-bank-item.schema';
import { QuizSchema } from '../assessment/schemas/quiz.schema';
import { QuizAttemptSchema } from '../assessment/schemas/quiz-attempt.schema';
import { ComprehensiveAssessmentAttemptSchema } from '../assessment/schemas/comprehensive-assessment-attempt.schema';
import { NotificationSchema } from '../notifications/schemas/notification.schema';
import { ObjectStorageService } from '../storage/object-storage.service';

const registeredSchemas = {
  LearningRoadmapSchema,
  LearningMessageSchema,
  CourseKnowledgeSchema,
  UserSchema,
  RefreshSessionSchema,
  TagSchema,
  QuestionSchema,
  AnswerSchema,
  CommentSchema,
  VoteSchema,
  ReportSchema,
  CourseSchema,
  CourseStudentReviewSchema,
  CourseProgressSchema,
  EnrolmentSchema,
  PaymentSchema,
  MediaUploadSchema,
  LessonProgressSchema,
  QuestionBankItemSchema,
  QuizSchema,
  QuizAttemptSchema,
  ComprehensiveAssessmentAttemptSchema,
  CertificateSchema,
  NotificationSchema,
};

describe('Nest feature/provider wiring', () => {
  it('compiles and initializes the real module graph without connecting to a database', async () => {
    const connection = createConnection();
    const app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .compile();
    try {
      await app.init();
      const names = [
        'User',
        'RefreshSession',
        'Tag',
        'Question',
        'Answer',
        'Comment',
        'Vote',
        'Report',
        'Course',
        'CourseStudentReview',
        'CourseProgress',
        'Enrolment',
        'Payment',
        'MediaUpload',
        'LessonProgress',
        'QuestionBankItem',
        'Quiz',
        'QuizAttempt',
        'ComprehensiveAssessmentAttempt',
        'Certificate',
        'Notification',
        'CourseKnowledge',
        'LearningRoadmap',
        'LearningMessage',
      ];
      expect(Object.keys(connection.models).sort()).toEqual([...names].sort());
      for (const name of names)
        expect(app.get(getModelToken(name))).toBe(connection.models[name]);
      for (const name of names)
        expect(connection.models[name].schema).toBe(
          (registeredSchemas as Record<string, unknown>)[`${name}Schema`],
        );
      expect(
        Object.fromEntries(
          names.map((name) => [name, connection.models[name].collection.name]),
        ),
      ).toMatchSnapshot('model collection mapping');
      for (const service of [
        LearningService,
        CourseStudentReviewsService,
        TutorAnalyticsService,
        LearningProgressService,
        CourseUploadService,
        EnrolmentService,
        CoursePaymentService,
        AuthService,
        ProfileOverviewService,
        AssessmentService,
        AssessmentAnalyticsService,
        ComprehensiveAssessmentService,
        CertificateService,
        RecommendationService,
        LearningContextService,
        CourseCatalogService,
        CourseIndexService,
        LearningSourcesService,
        OllamaProvider,
        LearningAssistantStore,
        LearningAssistantService,
        LearningAssistantAi,
        NotificationsService,
        NotificationPresenterService,
        ObjectStorageService,
        AdminCoursesService,
        AdminModerationService,
        AdminTagsService,
        AdminUsersService,
        CommunityService,
      ])
        expect(app.get(service)).toBeInstanceOf(service);
    } finally {
      await app.close();
    }
  });

  it('preserves course JSON serialization and the public error envelope through the real HTTP pipeline', async () => {
    const connection = createConnection();
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .compile();
    const app = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    const course = new connection.models.Course({
      _id: new Types.ObjectId('111111111111111111111111'),
      tutorId: new Types.ObjectId('222222222222222222222222'),
      title: 'Contract course',
      summary: 'Contract summary',
      description: 'A fixed serialization fixture.',
      status: 'published',
      tagIds: [],
      difficulty: 'beginner',
      priceVnd: 0,
      modules: [],
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const query = {
      select: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockResolvedValue([course]),
    };
    jest
      .spyOn(connection.models.Course, 'find')
      .mockReturnValue(query as never);
    jest
      .spyOn(connection.models.CourseStudentReview, 'aggregate')
      .mockResolvedValue([]);
    const missing = Object.assign(Promise.resolve(null), {
      select: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
    });
    jest
      .spyOn(connection.models.Course, 'findOne')
      .mockReturnValue(missing as never);
    try {
      await app.listen(0, '127.0.0.1');
      const address = app.getHttpServer().address() as AddressInfo;
      const base = `http://127.0.0.1:${address.port}`;
      const response = await fetch(`${base}/courses`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchSnapshot('catalogue JSON');
      for (const path of [
        '/courses/111111111111111111111111',
        '/courses/invalid',
        '/courses?q=' + 'x'.repeat(161),
      ]) {
        const failure = await fetch(`${base}${path}`, {
          headers: { 'x-request-id': 'contract-request' },
        });
        const body = (await failure.json()) as Record<string, unknown>;
        expect({
          status: failure.status,
          header: failure.headers.get('x-request-id'),
          body: { ...body, timestamp: '[timestamp]' },
        }).toMatchSnapshot(path);
      }
    } finally {
      jest.restoreAllMocks();
      await app.close();
    }
  });
});
