import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { createConnection, Types } from 'mongoose';
import { AdminCoursesService } from '../admin/admin-courses.service';
import {
  QuizAttempt,
  QuizAttemptSchema,
} from '../assessment/schemas/quiz-attempt.schema';
import { Quiz, QuizSchema } from '../assessment/schemas/quiz.schema';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { AuthUser, JwtAuthGuard, RolesGuard } from '../common';
import { courseStudentReviewsMigration } from '../database/migrations/013-course-student-reviews';
import { tutorAnalyticsIndexesMigration } from '../database/migrations/014-tutor-analytics-indexes';
import { Tag, TagSchema } from '../database/schemas/tag.schema';
import type { NotificationsService } from '../notifications/notifications.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import { TutorAnalyticsController } from './controllers/tutor-analytics.controller';
import {
  CourseProgress,
  CourseProgressSchema,
} from './schemas/course-progress.schema';
import {
  CourseStudentReview,
  CourseStudentReviewSchema,
} from './schemas/course-student-review.schema';
import { Course, CourseSchema } from './schemas/course.schema';
import { Enrolment, EnrolmentSchema } from './schemas/enrolment.schema';
import {
  LessonProgress,
  LessonProgressSchema,
} from './schemas/lesson-progress.schema';
import { Payment, PaymentSchema } from './schemas/payment.schema';
import { CourseStudentReviewsService } from './services/course-student-reviews.service';
import { LearningProgressService } from './services/learning-progress.service';
import { TutorAnalyticsService } from './services/tutor-analytics.service';

const objectId = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
const timestamp = new Date('2026-10-20T12:00:00.000Z');
const record = (value: unknown): Record<string, unknown> => {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
};

async function verify() {
  const uri = process.env.TUTOR_ANALYTICS_TEST_MONGODB_URI || '';
  assert.match(
    uri,
    /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/codenest_test_tutor_analytics_[a-f\d]+(?:\?.*)?$/,
    'Use an empty disposable loopback database named codenest_test_tutor_analytics_<hex>.',
  );
  const connection = await createConnection(uri).asPromise();
  let disposable = false;
  let app: INestApplication | undefined;
  let evidence: { response: unknown; explains: unknown[] } | undefined;
  const checks: string[] = [];
  try {
    assert.equal(
      (await connection.db!.listCollections().toArray()).length,
      0,
      'Refusing to use an existing nonempty database.',
    );
    disposable = true;
    const users = connection.model(User.name, UserSchema);
    const courses = connection.model(Course.name, CourseSchema);
    const enrolments = connection.model(Enrolment.name, EnrolmentSchema);
    const payments = connection.model(Payment.name, PaymentSchema);
    const lessonProgress = connection.model(
      LessonProgress.name,
      LessonProgressSchema,
    );
    const courseProgress = connection.model(
      CourseProgress.name,
      CourseProgressSchema,
    );
    const quizzes = connection.model(Quiz.name, QuizSchema);
    const attempts = connection.model(QuizAttempt.name, QuizAttemptSchema);
    const tags = connection.model(Tag.name, TagSchema);
    const reviews = connection.model(
      CourseStudentReview.name,
      CourseStudentReviewSchema,
    );
    await Promise.all(
      Object.values(connection.models).map((model) => model.init()),
    );
    const progressService = new LearningProgressService(
      courses,
      enrolments,
      lessonProgress,
      courseProgress,
      { issueIfEligible: async () => undefined } as never,
    );
    const storage = {} as ObjectStorageService;
    const reviewService = new CourseStudentReviewsService(
      reviews,
      courses,
      progressService,
      storage,
    );
    const service = new TutorAnalyticsService(
      courses,
      enrolments,
      lessonProgress,
      quizzes,
      attempts,
      tags,
      reviewService,
      payments,
    );
    const makeUser = (
      name: string,
      role: User['role'] = 'student',
      deactivated = false,
    ) =>
      users.create({
        displayName: name,
        email: `${name.toLowerCase().replaceAll(' ', '-')}@analytics.test`,
        role,
        emailVerified: true,
        deactivated,
        passwordHash: 'disposable-private-field',
      });
    const tutor = await makeUser('Tutor Alpha', 'tutor');
    const otherTutor = await makeUser('Tutor Beta', 'tutor');
    const emptyTutor = await makeUser('Tutor Empty', 'tutor');
    const learners = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        makeUser(
          `Learner ${index}`,
          index === 1 ? 'tutor' : index === 2 ? 'admin' : 'student',
          index === 4,
        ),
      ),
    );
    const outsider = await makeUser('Not Enrolled');
    const deletedLearner = await makeUser('Deleted Learner');
    const actor = (user: {
      _id: Types.ObjectId;
      role: User['role'];
      email: string;
    }): AuthUser => ({
      id: String(user._id),
      role: user.role,
      email: user.email,
    });
    const empty = await service.overview(actor(emptyTutor));
    assert.deepEqual(empty, {
      summary: {
        totalCourses: 0,
        uniqueStudents: 0,
        totalEnrollments: 0,
        eligibleEnrollments: 0,
        completedEnrollments: 0,
        completionRate: null,
        averageQuizScore: null,
        quizAttemptCount: 0,
        averageRating: null,
        reviewCount: 0,
        tutorRevenueVnd: 0,
      },
      courses: [],
      topics: [],
      recentReviews: [],
    });
    checks.push('empty tutor returns zero counts and null unavailable metrics');

    const p1 = objectId(101),
      p2 = objectId(102),
      p3 = objectId(103),
      h1 = objectId(104),
      b1 = objectId(105);
    const createCourse = (
      title: string,
      status: Course['status'],
      lessonIds: Types.ObjectId[],
      owner = tutor._id,
    ) =>
      courses.create({
        tutorId: owner,
        title,
        status,
        summary: 'Disposable analytics course',
        description: 'Only this isolated test database.',
        difficulty: 'beginner',
        priceVnd: 0,
        tagIds: [],
        modules: [
          {
            title: 'Module',
            lessons: lessonIds.map((_id, index) => ({
              _id,
              title: `Lesson ${index + 1}`,
            })),
          },
        ],
      });
    const published = await createCourse('Published Course', 'published', [
      p1,
      p2,
    ]);
    const hidden = await createCourse('Hidden Course', 'hidden', [h1]);
    const zero = await createCourse('Zero Lesson Draft', 'draft', []);
    const pending = await createCourse('Pending Course', 'pending_review', [
      objectId(106),
    ]);
    const rejected = await createCourse('Rejected Course', 'rejected', [
      objectId(107),
    ]);
    const otherCourse = await createCourse(
      'Other Tutor Course',
      'published',
      [b1],
      otherTutor._id,
    );
    const ownedIds = [published, hidden, zero, pending, rejected].map(
      (course) => course._id,
    );
    await courses.collection.insertOne({
      _id: objectId(1500),
      tutorId: [tutor._id],
      title: 'Malformed owner reference',
      status: 'published',
      modules: [],
    });
    let overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.totalCourses, 5);
    assert.equal(overview.summary.totalEnrollments, 0);
    assert.equal(overview.summary.completionRate, null);
    assert.equal(overview.summary.averageQuizScore, null);
    assert.equal(overview.summary.averageRating, null);
    assert.deepEqual(
      new Set(overview.courses.map((course) => course.status)),
      new Set(['published', 'hidden', 'draft', 'pending_review', 'rejected']),
    );
    checks.push(
      'all five owned statuses count; courses without learners expose null metrics',
    );

    const payment = (courseId: Types.ObjectId, tutorId: Types.ObjectId) => ({
      sessionId: `CN-${new Types.ObjectId()}`,
      userId: learners[0]._id,
      courseId,
      tutorId,
      expectedAmount: 100000,
      currency: 'VND',
      status: 'paid',
      platformFeePercent: 10,
      platformFeeVnd: 10000,
      tutorRevenueVnd: 90000,
    });
    await payments.collection.insertMany([
      payment(published._id, tutor._id),
      payment(otherCourse._id, otherTutor._id),
      { ...payment(hidden._id, tutor._id), status: 'pending' },
      {
        ...payment(hidden._id, tutor._id),
        currency: 'USD',
        sessionId: 'cs_test_legacy',
      },
    ]);
    const adminCourses = new AdminCoursesService(
      users,
      courses,
      {} as NotificationsService,
      payments,
    );
    await adminCourses.updatePlatformFee(String(published._id), 5);
    const adminRevenue = await adminCourses.list({
      courseId: String(published._id),
    });
    assert.equal(adminRevenue.totalPlatformFeeVnd, 20000);
    assert.equal(adminRevenue.items[0].platformFeeVnd, 10000);
    assert.equal(adminRevenue.items[0].platformFeePercent, 5);
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.tutorRevenueVnd, 90000);
    assert.equal(
      overview.courses.find((course) => course.courseId === String(hidden._id))
        ?.tutorRevenueVnd,
      0,
    );
    checks.push(
      'confirmed Sandbox fees preserve the recorded split after a rate change and stay scoped by tutor',
    );

    await enrolments.create([
      ...learners.slice(0, 6).map((user) => ({
        userId: user._id,
        courseId: published._id,
        source: 'free',
      })),
      ...[learners[0], learners[6]].map((user) => ({
        userId: user._id,
        courseId: hidden._id,
        source: 'paid',
      })),
      { userId: learners[0]._id, courseId: zero._id, source: 'free' },
      { userId: learners[7]._id, courseId: pending._id, source: 'free' },
      { userId: learners[7]._id, courseId: otherCourse._id, source: 'free' },
    ]);
    await enrolments.collection.insertMany([
      { userId: [objectId(1601)], courseId: published._id, source: 'free' },
      { userId: objectId(1602), courseId: [published._id], source: 'free' },
      {
        userId: String(objectId(1603)),
        courseId: published._id,
        source: 'free',
      },
      {
        userId: objectId(1604),
        courseId: String(published._id),
        source: 'free',
      },
    ]);
    const completed = (
      userIndex: number,
      courseId: Types.ObjectId,
      lessonId: Types.ObjectId,
    ) => ({
      userId: learners[userIndex]._id,
      courseId,
      lessonId,
      completed: true,
    });
    await lessonProgress.create([
      completed(0, published._id, p1),
      completed(0, published._id, p2),
      completed(1, published._id, p1),
      completed(3, published._id, p1),
      completed(3, published._id, p2),
      completed(4, published._id, objectId(999)),
      { ...completed(5, published._id, p1), completed: false },
      completed(5, published._id, p2),
      completed(0, hidden._id, h1),
      completed(0, zero._id, objectId(998)),
      completed(7, otherCourse._id, b1),
      {
        userId: outsider._id,
        courseId: published._id,
        lessonId: p1,
        completed: true,
      },
      {
        userId: outsider._id,
        courseId: published._id,
        lessonId: p2,
        completed: true,
      },
    ]);
    await courseProgress.create({
      userId: learners[2]._id,
      courseId: published._id,
      startedAt: timestamp,
      lastAccessedAt: timestamp,
      completedAt: timestamp,
    });
    assert.equal(
      (
        await progressService.getCourseProgress(
          String(published._id),
          actor(learners[0]),
        )
      ).status,
      'COMPLETED',
    );
    assert.equal(
      (
        await progressService.getCourseProgress(
          String(published._id),
          actor(learners[1]),
        )
      ).status,
      'IN_PROGRESS',
    );
    assert.equal(
      (
        await progressService.getCourseProgress(
          String(published._id),
          actor(learners[4]),
        )
      ).status,
      'NOT_STARTED',
    );
    assert.notEqual(
      (
        await progressService.getCourseProgress(
          String(published._id),
          actor(learners[2]),
        )
      ).status,
      'COMPLETED',
    );
    await lessonProgress.collection.insertMany([
      {
        userId: learners[4]._id,
        courseId: published._id,
        lessonId: p1,
        completed: [true],
      },
      {
        userId: learners[4]._id,
        courseId: published._id,
        lessonId: p2,
        completed: [true],
      },
      {
        userId: learners[2]._id,
        courseId: published._id,
        lessonId: null,
        completed: true,
      },
      { userId: learners[5]._id, courseId: published._id, completed: true },
      {
        userId: [objectId(1606)],
        courseId: published._id,
        lessonId: p1,
        completed: true,
      },
      {
        userId: objectId(1605),
        courseId: [published._id],
        lessonId: p1,
        completed: true,
      },
      {
        userId: learners[1]._id,
        courseId: published._id,
        lessonId: [p2],
        completed: true,
      },
    ]);
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.uniqueStudents, 8);
    assert.equal(overview.summary.totalEnrollments, 10);
    assert.equal(overview.summary.eligibleEnrollments, 9);
    assert.equal(overview.summary.completedEnrollments, 3);
    assert.equal(overview.summary.completionRate, 33.3);
    const courseMetrics = (courseId: Types.ObjectId) => {
      const course = overview.courses.find(
        (item) => item.courseId === String(courseId),
      );
      assert.ok(course);
      return course;
    };
    assert.equal(courseMetrics(published._id).completedEnrollments, 2);
    assert.equal(courseMetrics(hidden._id).completionRate, 50);
    assert.equal(courseMetrics(zero._id).eligibleEnrollments, 0);
    assert.equal(courseMetrics(zero._id).completionRate, null);
    assert.equal(courseMetrics(pending._id).completionRate, 0);
    checks.push(
      '8 distinct learners across roles, 10 enrolments, 9 eligible, 3 complete; orphan/non-enrolled progress and stale completedAt excluded',
    );

    await courses.updateOne(
      { _id: published._id },
      { $push: { 'modules.0.lessons': { _id: p3, title: 'Added Lesson' } } },
    );
    await progressService.handleCurriculumChange(
      String(published._id),
      [p1, p2, p3].map(String),
      [],
    );
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.completedEnrollments, 1);
    assert.equal(courseMetrics(published._id).completedEnrollments, 0);
    await progressService.setLessonCompletion(
      String(published._id),
      String(p3),
      actor(learners[0]),
      true,
    );
    assert.equal(
      (await service.overview(actor(tutor))).summary.completedEnrollments,
      2,
    );
    await courses.updateOne(
      { _id: published._id },
      {
        $set: { 'modules.0.lessons': [{ _id: p1, title: 'Retained Lesson' }] },
      },
    );
    await progressService.handleCurriculumChange(
      String(published._id),
      [String(p1)],
      [p2, p3].map(String),
    );
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.completedEnrollments, 4);
    assert.equal(courseMetrics(published._id).completedEnrollments, 3);
    await courses.updateOne(
      { _id: published._id },
      {
        $set: {
          'modules.0.lessons': [
            { _id: p1, title: 'Lesson 1' },
            { _id: p2, title: 'Lesson 2' },
          ],
        },
      },
    );
    await progressService.setLessonCompletion(
      String(published._id),
      String(p2),
      actor(learners[0]),
      true,
    );
    await progressService.setLessonCompletion(
      String(published._id),
      String(p2),
      actor(learners[3]),
      true,
    );
    assert.equal(
      (await service.overview(actor(tutor))).summary.completedEnrollments,
      3,
    );
    checks.push(
      'adding/removing current curriculum changes completion through real canonical progress service',
    );

    const active = await tags.create({
      slug: 'active',
      name: 'Original Topic',
      description: 'Active',
    });
    const second = await tags.create({
      slug: 'second',
      name: 'Second Topic',
      description: 'Second',
    });
    const inactive = await tags.create({
      slug: 'inactive',
      name: 'Inactive Topic',
      description: 'Inactive',
      active: false,
    });
    const deleted = await tags.create({
      slug: 'deleted',
      name: 'Deleted Topic',
      description: 'Deleted',
    });
    await tags.updateOne(
      { _id: active._id },
      { $set: { name: 'Renamed Topic' } },
    );
    await tags.deleteOne({ _id: deleted._id });
    const makeQuiz = (
      title: string,
      courseId?: Types.ObjectId,
      tutorId = tutor._id,
    ) =>
      quizzes.create({
        title,
        courseId,
        tutorId,
        tagIds: [active._id],
        questionIds: [],
        published: false,
      });
    const qPublished = await makeQuiz('Published quiz', published._id);
    const qHidden = await makeQuiz('Hidden quiz', hidden._id);
    const qUnused = await makeQuiz('No attempts quiz', rejected._id);
    const qStandalone = await makeQuiz('Standalone quiz');
    const qWrongTutor = await makeQuiz(
      'Wrong tutor relation',
      published._id,
      otherTutor._id,
    );
    const qWrongCourse = await makeQuiz(
      'Wrong course relation',
      otherCourse._id,
    );
    const qOtherTutor = await makeQuiz(
      'Other tutor quiz',
      otherCourse._id,
      otherTutor._id,
    );
    const qMissingCourse = await makeQuiz('Missing course', objectId(997));
    const qDeleted = await makeQuiz('Deleted quiz', published._id);
    await quizzes.deleteOne({ _id: qDeleted._id });
    const rawAttempt = (
      quizId: Types.ObjectId,
      studentId: Types.ObjectId,
      score: unknown,
      value: number,
      tagScores: unknown = {},
      createdAt = timestamp,
    ) => ({
      _id: objectId(value),
      quizId,
      studentId,
      score,
      tagScores,
      createdAt,
      updatedAt: createdAt,
      answers: [{ questionId: objectId(9000), answerIndex: 3 }],
    });
    await attempts.collection.insertMany([
      rawAttempt(
        qPublished._id,
        learners[0]._id,
        90,
        1000,
        {},
        new Date('2026-10-19'),
      ),
      rawAttempt(qPublished._id, learners[0]._id, 49.2, 1001, {
        [String(active._id)]: 80,
        [String(second._id)]: 10,
        [String(inactive._id)]: 100,
        [String(deleted._id)]: 100,
        [String(objectId(996))]: 100,
      }),
      rawAttempt(qPublished._id, learners[1]._id, 0, 1002),
      rawAttempt(qPublished._id, learners[1]._id, 49.4, 1003, {
        [String(active._id)]: 60,
        [String(second._id)]: 40,
      }),
      rawAttempt(qPublished._id, learners[3]._id, 49.6, 1004, {
        [String(active._id)]: 20,
        [String(second._id)]: Number.NaN,
      }),
      rawAttempt(qHidden._id, learners[0]._id, 50.4, 1005, {
        [String(active._id)]: 100,
        [String(second._id)]: 30,
      }),
      ...[
        '99',
        null,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        -1,
        101,
        [80],
        { score: 80 },
      ].map((score, index) =>
        rawAttempt(
          qPublished._id,
          learners[0]._id,
          score,
          1100 + index,
          { [String(active._id)]: 100 },
          new Date('2026-10-21'),
        ),
      ),
      ...[qStandalone, qWrongTutor, qWrongCourse, qMissingCourse, qDeleted].map(
        (quiz, index) =>
          rawAttempt(quiz._id, learners[0]._id, 100, 1200 + index, {
            [String(active._id)]: 100,
          }),
      ),
      rawAttempt(objectId(995), learners[0]._id, 100, 1205),
      rawAttempt(qPublished._id, outsider._id, 100, 1206, {
        [String(active._id)]: 100,
      }),
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1207),
        studentId: String(learners[0]._id),
      },
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1208),
        quizId: String(qPublished._id),
      },
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1209),
        studentId: [learners[0]._id],
      },
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1211),
        quizId: [qPublished._id],
      },
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1212),
        quizId: null,
      },
      {
        ...rawAttempt(qPublished._id, learners[0]._id, 100, 1213),
        studentId: null,
      },
      rawAttempt(qOtherTutor._id, learners[7]._id, 77, 1210, {
        [String(active._id)]: 77,
      }),
    ]);
    const malformedQuiz = objectId(1300);
    await quizzes.collection.insertOne({
      _id: malformedQuiz,
      tutorId: tutor._id,
      courseId: String(published._id),
      title: 'Malformed course reference',
      questionIds: [],
      tagIds: [],
    });
    await attempts.collection.insertOne(
      rawAttempt(malformedQuiz, learners[0]._id, 100, 1301),
    );
    await quizzes.collection.insertMany([
      {
        _id: objectId(1302),
        tutorId: [tutor._id],
        courseId: published._id,
        title: 'Malformed tutor reference',
        questionIds: [],
        tagIds: [],
      },
      {
        _id: objectId(1303),
        tutorId: tutor._id,
        courseId: [published._id],
        title: 'Malformed array course reference',
        questionIds: [],
        tagIds: [],
      },
    ]);
    await attempts.collection.insertMany([
      rawAttempt(objectId(1302), learners[0]._id, 100, 1304),
      rawAttempt(objectId(1303), learners[0]._id, 100, 1305),
    ]);
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.quizAttemptCount, 4);
    assert.equal(overview.summary.averageQuizScore, 50);
    assert.equal(courseMetrics(published._id).averageQuizScore, 49);
    assert.equal(courseMetrics(hidden._id).averageQuizScore, 50);
    assert.equal(courseMetrics(rejected._id).averageQuizScore, null);
    assert.equal(await attempts.countDocuments({ quizId: qUnused._id }), 0);
    assert.deepEqual(overview.topics, [
      {
        topicId: String(active._id),
        name: 'Renamed Topic',
        averageScore: 65,
        attemptCount: 4,
      },
      {
        topicId: String(second._id),
        name: 'Second Topic',
        averageScore: 27,
        attemptCount: 3,
      },
    ]);
    await attempts.collection.insertOne(
      rawAttempt(qPublished._id, learners[2]._id, 0, 1400),
    );
    assert.equal(
      (await service.overview(actor(tutor))).summary.averageQuizScore,
      40,
    );
    await attempts.collection.insertOne(
      rawAttempt(qPublished._id, learners[2]._id, 100, 1401),
    );
    assert.equal(
      (await service.overview(actor(tutor))).summary.averageQuizScore,
      60,
    );
    await attempts.deleteMany({
      _id: { $in: [objectId(1400), objectId(1401)] },
    });
    checks.push(
      'latest valid numeric attempts before tie-breaking, raw weighted mean, 0/100 bounds, invalid/array scores and unowned/malformed/deleted/standalone/non-enrolled relations excluded',
    );
    checks.push(
      'topic means use selected attempts, active current names, and independent valid tag-score denominators',
    );

    const longComment = `${'🙂'.repeat(239)}A🙂excluded suffix`;
    const reviewFixtures = [
      ...learners.slice(0, 6).map((user, index) => ({
        _id: objectId(2000 + index),
        courseId: published._id,
        userId: user._id,
        rating: index === 0 ? 2 : 1,
        comment: 'A public course review.',
        createdAt: timestamp,
        updatedAt: timestamp,
      })),
      {
        _id: objectId(2006),
        courseId: hidden._id,
        userId: learners[0]._id,
        rating: 5,
        comment: 'A hidden course review.',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      {
        _id: objectId(2007),
        courseId: hidden._id,
        userId: learners[6]._id,
        rating: 5,
        comment: longComment,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ];
    await reviews.create(reviewFixtures);
    await reviews.collection.insertMany([
      {
        courseId: [published._id, hidden._id],
        userId: outsider._id,
        rating: 5,
        comment: 'Malformed course reference review.',
        createdAt: new Date('2026-10-22'),
      },
      {
        courseId: published._id,
        userId: [learners[7]._id],
        rating: 5,
        comment: 'Malformed author reference review.',
        createdAt: new Date('2026-10-22'),
      },
      {
        courseId: published._id,
        userId: String(learners[6]._id),
        rating: 5,
        comment: 'String author reference review.',
      },
      {
        courseId: String(published._id),
        userId: learners[6]._id,
        rating: 5,
        comment: 'String course reference review.',
      },
    ]);
    await reviews.create([
      {
        courseId: published._id,
        userId: objectId(994),
        rating: 5,
        comment: 'Missing learner review.',
      },
      {
        courseId: hidden._id,
        userId: deletedLearner._id,
        rating: 5,
        comment: 'Deleted learner review.',
      },
      {
        courseId: otherCourse._id,
        userId: learners[7]._id,
        rating: 5,
        comment: 'Other tutor course review.',
      },
    ]);
    await users.deleteOne({ _id: deletedLearner._id });
    overview = await service.overview(actor(tutor));
    assert.equal(overview.summary.reviewCount, 8);
    assert.equal(overview.summary.averageRating, 2.1);
    assert.equal(courseMetrics(published._id).averageRating, 1.2);
    assert.equal(courseMetrics(hidden._id).averageRating, 5);
    assert.deepEqual(
      overview.recentReviews.map((review) => review.id),
      [2007, 2006, 2005, 2004, 2003].map((value) => String(objectId(value))),
    );
    assert.equal(overview.recentReviews[0].comment, `${'🙂'.repeat(239)}A`);
    assert.equal([...overview.recentReviews[0].comment].length, 240);
    assert.ok(
      overview.recentReviews.some(
        (review) => review.id === String(objectId(2004)),
      ),
    );
    await reviewService.remove(String(hidden._id), actor(learners[6]));
    assert.equal((await service.overview(actor(tutor))).summary.reviewCount, 7);
    assert.equal(
      (await service.overview(actor(tutor))).summary.averageRating,
      1.7,
    );
    await reviews.create(reviewFixtures[7]);
    checks.push(
      'raw weighted ratings, hidden courses, deactivated authors, missing/deleted author exclusion, hard deletion, stable newest 5 and 240-codepoint anonymous excerpts',
    );

    const module = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: randomBytes(32).toString('hex') }),
      ],
      controllers: [TutorAnalyticsController],
      providers: [
        { provide: TutorAnalyticsService, useValue: service },
        { provide: getModelToken(User.name), useValue: users },
        JwtAuthGuard,
        RolesGuard,
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const jwt = module.get(JwtService);
    const request = (user?: AuthUser, claimRole = user?.role, query = '') =>
      fetch(`${base}/tutor/analytics${query}`, {
        headers: user
          ? {
              authorization: `Bearer ${jwt.sign({ ...user, role: claimRole })}`,
            }
          : {},
      });
    assert.equal((await request()).status, 401);
    assert.equal((await request(actor(learners[0]))).status, 403);
    assert.equal((await request(actor(learners[2]))).status, 403);
    assert.equal((await request(actor(learners[0]), 'tutor')).status, 403);
    const tutorResponse = await request(
      actor(tutor),
      'student',
      `?tutorId=${otherTutor._id}`,
    );
    assert.equal(tutorResponse.status, 200);
    const response: unknown = await tutorResponse.json();
    assert.deepEqual(
      response,
      JSON.parse(
        JSON.stringify(await service.overview(actor(tutor))),
      ) as unknown,
    );
    const otherResponse = await request(actor(otherTutor));
    assert.equal(otherResponse.status, 200);
    const otherBody: unknown = await otherResponse.json();
    assert.deepEqual(
      otherBody,
      JSON.parse(
        JSON.stringify(await service.overview(actor(otherTutor))),
      ) as unknown,
    );
    const beta = await service.overview(actor(otherTutor));
    assert.equal(beta.summary.totalCourses, 1);
    assert.equal(beta.summary.totalEnrollments, 1);
    assert.equal(beta.summary.completedEnrollments, 1);
    assert.equal(beta.summary.averageQuizScore, 77);
    assert.equal(beta.summary.reviewCount, 1);
    assert.equal(beta.summary.averageRating, 5);
    for (const body of [response, otherBody]) {
      assert.doesNotMatch(
        JSON.stringify(body),
        /email|passwordHash|answers|answerIndex|avatar|userId|studentId|author|deactivated|privateProfile/,
      );
    }
    assert.doesNotMatch(
      JSON.stringify(response),
      new RegExp(String(otherCourse._id)),
    );
    for (const courseId of ownedIds)
      assert.doesNotMatch(
        JSON.stringify(otherBody),
        new RegExp(String(courseId)),
      );
    checks.push(
      'real HTTP 401/403/200 guards, database role overrides forged JWT claims, query injection cannot change tutor scope; no learner identity or answers serialized',
    );

    const countsBefore = await Promise.all([
      enrolments.countDocuments(),
      lessonProgress.countDocuments(),
      quizzes.countDocuments(),
      attempts.countDocuments(),
      reviews.countDocuments(),
    ]);
    await courseStudentReviewsMigration.up(connection);
    await tutorAnalyticsIndexesMigration.up(connection);
    await tutorAnalyticsIndexesMigration.up(connection);
    assert.deepEqual(
      await Promise.all([
        enrolments.countDocuments(),
        lessonProgress.countDocuments(),
        quizzes.countDocuments(),
        attempts.countDocuments(),
        reviews.countDocuments(),
      ]),
      countsBefore,
    );
    const plans = [
      {
        collection: enrolments.collection,
        filter: { courseId: { $in: ownedIds } },
        hint: { courseId: 1, userId: 1 },
        index: 'courseId_1_userId_1',
      },
      {
        collection: lessonProgress.collection,
        filter: { courseId: { $in: ownedIds }, completed: true },
        hint: { courseId: 1, completed: 1, userId: 1 },
        index: 'courseId_1_completed_1_userId_1',
      },
      {
        collection: quizzes.collection,
        filter: { tutorId: tutor._id, courseId: { $in: ownedIds } },
        hint: { tutorId: 1, courseId: 1 },
        index: 'tutorId_1_courseId_1',
      },
      {
        collection: attempts.collection,
        filter: { quizId: { $in: [qPublished._id, qHidden._id] } },
        hint: { quizId: 1, studentId: 1, createdAt: -1, _id: -1 },
        index: 'quizId_1_studentId_1_createdAt_-1__id_-1',
      },
      {
        collection: reviews.collection,
        filter: { courseId: published._id },
        hint: { courseId: 1, createdAt: -1, _id: -1 },
        index: 'courseId_1_createdAt_-1__id_-1',
      },
    ];
    const explains = [];
    for (const plan of plans) {
      assert.ok(
        (await plan.collection.indexes()).some(
          (index) => index.name === plan.index,
        ),
      );
      const explain: unknown = await plan.collection
        .find(plan.filter)
        .hint(plan.hint)
        .explain('executionStats');
      const details = record(explain);
      const execution = record(details.executionStats);
      assert.equal(execution.executionSuccess, true);
      assert.ok(
        JSON.stringify(record(details.queryPlanner).winningPlan).includes(
          plan.index,
        ),
      );
      explains.push({
        index: plan.index,
        returned: execution.nReturned,
        keysExamined: execution.totalKeysExamined,
        documentsExamined: execution.totalDocsExamined,
      });
    }
    checks.push(
      'migration 014 safely repeats without data changes; actual MongoDB explain confirms all four analytics indexes plus canonical recent-review index are usable',
    );
    evidence = { response, explains };
  } finally {
    try {
      await app?.close();
    } finally {
      try {
        if (disposable) await connection.dropDatabase();
      } finally {
        await connection.close();
      }
    }
  }
  assert.ok(evidence);
  const output = resolve(__dirname, '../../../../test-results/tutor-analytics');
  await mkdir(output, { recursive: true });
  await writeFile(
    resolve(output, 'integration-response.json'),
    JSON.stringify(evidence.response, null, 2),
  );
  await writeFile(
    resolve(output, 'integration-verification.json'),
    JSON.stringify(
      {
        passed: true,
        checks,
        explains: evidence.explains,
        scope:
          'fresh disposable loopback database; no application database used',
        disposableDatabaseDropped: true,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS real Mongo + HTTP tutor analytics: ${checks.length} verification groups; disposable database dropped; response and index explains saved in test-results/tutor-analytics.`,
  );
}

void verify().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
