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
import { QuestionGenerationService } from '../assessment/services/question-generation.service';
import { AuthService } from '../auth/auth.service';
import { ProfileOverviewService } from '../auth/services/profile-overview.service';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { CommunityService } from '../community/services/community.service';
import { CoursePaymentService } from '../courses/services/course-payment.service';
import { CourseUploadService } from '../courses/services/course-upload.service';
import { LearningService } from '../courses/services/courses.service';
import { EnrolmentService } from '../courses/services/enrolment.service';
import { LearningProgressService } from '../courses/services/learning-progress.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationPresenterService } from '../notifications/services/notification-presenter.service';
import { RecommendationService } from '../recommendations/recommendation.service';
import * as registeredSchemas from '../schemas';
import { ObjectStorageService } from '../storage/object-storage.service';

describe('Nest feature/provider wiring', () => {
  it('compiles and initializes the real module graph with unchanged model tokens, without connecting to a database', async () => {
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
        'CourseProgress',
        'Enrolment',
        'Payment',
        'MediaUpload',
        'LessonProgress',
        'QuestionBankItem',
        'Quiz',
        'QuizAttempt',
        'Notification',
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
        LearningProgressService,
        CourseUploadService,
        EnrolmentService,
        CoursePaymentService,
        AuthService,
        ProfileOverviewService,
        AssessmentService,
        QuestionGenerationService,
        RecommendationService,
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
      priceCents: 0,
      modules: [],
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const query = {
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockResolvedValue([course]),
    };
    jest
      .spyOn(connection.models.Course, 'find')
      .mockReturnValue(query as never);
    const missing = Object.assign(Promise.resolve(null), {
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
