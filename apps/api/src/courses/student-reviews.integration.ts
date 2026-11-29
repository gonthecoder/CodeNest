import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { ConflictException } from '@nestjs/common';
import { createConnection, Types } from 'mongoose';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { AuthUser } from '../common';
import { ObjectStorageService } from '../storage/object-storage.service';
import { ListStudentReviewsQueryDto } from './dto/student-review-query.dto';
import {
  CourseStudentReview,
  CourseStudentReviewSchema,
} from './schemas/course-student-review.schema';
import { Course, CourseSchema } from './schemas/course.schema';
import { CourseStudentReviewsService } from './services/course-student-reviews.service';
import { LearningProgressService } from './services/learning-progress.service';

async function verify() {
  const uri = process.env.STUDENT_REVIEW_TEST_MONGODB_URI || '';
  assert.match(
    uri,
    /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/codenest_test_student_reviews_[a-f\d]+(?:\?.*)?$/,
    'Use an empty disposable loopback database named codenest_test_student_reviews_<hex>.',
  );
  const connection = await createConnection(uri).asPromise();
  let disposable = false;
  try {
    assert.equal(
      (await connection.db!.listCollections().toArray()).length,
      0,
      'Refusing to use an existing nonempty database.',
    );
    disposable = true;
    const users = connection.model(User.name, UserSchema);
    const courses = connection.model(Course.name, CourseSchema);
    const reviews = connection.model(
      CourseStudentReview.name,
      CourseStudentReviewSchema,
    );
    await Promise.all([users.init(), courses.init(), reviews.init()]);
    const tutor = await users.create({
      displayName: 'Tutor',
      email: 'tutor@review.test',
      role: 'tutor',
      tutorApproval: 'approved',
    });
    const learners = await users.create(
      [1, 2, 3].map((value) => ({
        displayName: `Learner ${value}`,
        email: `learner-${value}@review.test`,
      })),
    );
    const course = await courses.create({
      tutorId: tutor._id,
      title: 'Integration course',
      priceVnd: 0,
      summary: 'Rating test course',
      description: 'Disposable course',
      difficulty: 'beginner',
      tagIds: [],
      status: 'published',
    });
    let started = true;
    const progress = {
      getCourseProgress: async () => ({
        status: started ? 'IN_PROGRESS' : 'NOT_STARTED',
      }),
    } as unknown as LearningProgressService;
    const storage = {
      signedGet: async () => {
        throw new Error('storage unavailable');
      },
    } as unknown as ObjectStorageService;
    const service = new CourseStudentReviewsService(
      reviews,
      courses,
      progress,
      storage,
    );
    const actors: AuthUser[] = learners.map((user) => ({
      id: String(user._id),
      email: user.email,
      role: 'student',
    }));
    const courseId = String(course._id);
    const query = () => new ListStudentReviewsQueryDto();
    assert.deepEqual(await service.list(courseId, query()), {
      items: [],
      averageRating: null,
      reviewCount: 0,
      page: 1,
      limit: 10,
      total: 0,
      pageCount: 1,
    });
    const race = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        service.create(courseId, actors[0], { rating: 5 }),
      ),
    );
    assert.equal(
      race.filter((result) => result.status === 'fulfilled').length,
      1,
    );
    for (const result of race)
      if (result.status === 'rejected')
        assert.ok(result.reason instanceof ConflictException);
    assert.equal(
      await reviews.countDocuments({ courseId, userId: actors[0].id }),
      1,
    );
    await service.create(courseId, actors[1], { rating: 4 });
    await service.create(courseId, actors[2], { rating: 3 });
    const summary = (await service.summaries([courseId])).get(courseId);
    assert.deepEqual(summary, { averageRating: 4, reviewCount: 3 });
    for (const [sort, expected] of [
      ['highest', [5, 4, 3]],
      ['lowest', [3, 4, 5]],
    ] as const) {
      assert.deepEqual(
        (await service.list(courseId, { ...query(), sort })).items.map(
          (item) => item.rating,
        ),
        expected,
      );
    }
    const fixedDate = new Date('2026-01-01');
    await reviews.updateMany({ courseId }, { $set: { createdAt: fixedDate } });
    const ordered = await service.list(courseId, query());
    assert.deepEqual(
      ordered.items.map((item) => item.id),
      ordered.items
        .map((item) => item.id)
        .sort()
        .reverse(),
    );
    assert.equal(
      (await service.list(courseId, { ...query(), page: 2, limit: 1 })).items[0]
        .id,
      ordered.items[1].id,
    );
    assert.equal(
      (await service.list(courseId, { ...query(), page: 99 })).items.length,
      0,
    );
    assert.doesNotMatch(
      JSON.stringify(ordered),
      /email|passwordHash|avatarPath|userId|deactivated/,
    );
    started = false;
    assert.ok((await service.mine(courseId, actors[0])).review);
    await service.update(courseId, actors[0], {
      rating: 2,
      comment: 'My review survives a progress reset.',
    });
    assert.deepEqual((await service.summaries([courseId])).get(courseId), {
      averageRating: 3,
      reviewCount: 3,
    });
    await users.updateOne(
      { _id: learners[1]._id },
      { $set: { deactivated: true } },
    );
    const deactivated = await service.list(courseId, query());
    assert.deepEqual(
      deactivated.items.find((item) => item.rating === 4)!.author,
      { displayName: 'CodeNest learner' },
    );
    assert.equal(deactivated.reviewCount, 3);
    await users.deleteOne({ _id: learners[2]._id });
    assert.deepEqual((await service.summaries([courseId])).get(courseId), {
      averageRating: 3,
      reviewCount: 2,
    });
    assert.equal(
      (await service.list(courseId, query())).items.some(
        (item) => item.rating === 3,
      ),
      false,
    );
    await service.remove(courseId, actors[0]);
    assert.deepEqual((await service.summaries([courseId])).get(courseId), {
      averageRating: 4,
      reviewCount: 1,
    });
    await assert.rejects(
      () => service.create(courseId, actors[0], { rating: 5 }),
      /Start learning/,
    );
    started = true;
    await service.create(courseId, actors[0], { rating: 5 });
    const stranger: AuthUser = {
      id: String(new Types.ObjectId()),
      email: 'stranger@review.test',
      role: 'admin',
    };
    await assert.rejects(
      () => service.update(courseId, stranger, { rating: 1 }),
      /not found/,
    );
    await assert.rejects(() => service.remove(courseId, stranger), /not found/);
    const indexes = await reviews.collection.indexes();
    assert.equal(
      indexes.find((index) => index.name === 'userId_1_courseId_1')!.unique,
      true,
    );
    console.log(
      'PASS real Mongo: unique race, aggregates, stable sorts, pagination, ownership, reset, deactivate and missing authors',
    );
  } finally {
    if (disposable) await connection.dropDatabase();
    await connection.close();
  }
}

void verify().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
