import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { createConnection, Types } from 'mongoose';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { ObjectStorageService } from '../storage/object-storage.service';

const transcript = 'ISSUE3_SYNTHETIC_TRANSCRIPT';
const storagePath = 'ISSUE3_SYNTHETIC_OBJECT_KEY';
const lessonDescription = 'ISSUE3_SYNTHETIC_LESSON_DESCRIPTION';
const reviewNote = 'ISSUE3_SYNTHETIC_REVIEW_NOTE';
const privateMarkers = [transcript, storagePath, lessonDescription, reviewNote];
const privateFields = new Set([
  'transcript',
  'storagePath',
  'videoUrl',
  'reviewNote',
  'reviewedBy',
  'submittedAt',
  'reviewedAt',
  'platformFeePercent',
  'priceCents',
  'accessRevoked',
]);

function record(value: unknown): Record<string, unknown> {
  assert(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function rows(value: unknown): Record<string, unknown>[] {
  assert(Array.isArray(value));
  return value.map(record);
}

function hasPrivateCourseData(value: unknown): boolean {
  if (typeof value === 'string') {
    return privateMarkers.some((marker) => value.includes(marker));
  }
  if (Array.isArray(value)) return value.some(hasPrivateCourseData);
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([key, entry]) => privateFields.has(key) || hasPrivateCourseData(entry),
  );
}

// Run with pnpm --filter @codenest/api test:course-security.
// Supply an isolated loopback replica via COURSE_SECURITY_TEST_MONGODB_URI.
async function verify() {
  const uri = process.env.COURSE_SECURITY_TEST_MONGODB_URI ?? '';
  assert.match(
    uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/codenest_test_course_security\?replicaSet=[\w-]+$/,
    'Use a disposable local replica set and the codenest_test_course_security database name.',
  );
  const target = new URL(uri);
  const databaseName = `codenest_test_course_security_${randomBytes(8).toString('hex')}`;
  target.pathname = `/${databaseName}`;
  const connection = await createConnection(target.toString(), {
    autoCreate: false,
    autoIndex: false,
    directConnection: true,
    serverSelectionTimeoutMS: 5000,
  }).asPromise();
  let app: INestApplication | undefined;
  let disposable = false;
  try {
    const db = connection.db;
    assert(db);
    assert.equal(db.databaseName, databaseName);
    const replica = await db.admin().command({ hello: 1 });
    assert.equal(replica.setName, target.searchParams.get('replicaSet'));
    assert.deepEqual(replica.hosts, [target.host]);
    assert.equal((await db.listCollections().toArray()).length, 0);
    disposable = true;
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = target.toString();
    process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
    const { AppModule } = await import('../app.module');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .overrideProvider(ObjectStorageService)
      .useValue({})
      .compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );

    const actor = (name: string, role: 'student' | 'tutor') => ({
      _id: new Types.ObjectId(),
      email: `${name}@course-security.example.test`,
      displayName: name,
      role,
      emailVerified: true,
      deactivated: false,
      tutorApproval: role === 'tutor' ? 'approved' : 'none',
    });
    const tutor = actor('fixture-tutor', 'tutor');
    const learner = actor('fixture-learner', 'student');
    const outsider = actor('fixture-outsider', 'student');
    const now = new Date();
    const tag = {
      _id: new Types.ObjectId(),
      name: 'JavaScript',
      slug: 'javascript',
    };
    const fixture = (status: 'published' | 'hidden', revoked = false) => ({
      _id: new Types.ObjectId(),
      tutorId: tutor._id,
      title: `Synthetic Security ${status} Course`,
      summary: 'Public course metadata',
      description: 'Public course description',
      status,
      tagIds: [tag._id],
      difficulty: 'beginner',
      priceVnd: status === 'published' ? 0 : 100_000,
      priceCents: 500,
      currency: 'VND',
      platformFeePercent: 8,
      accessRevoked: revoked,
      submittedAt: now,
      publishedAt: now,
      reviewedAt: now,
      reviewedBy: new Types.ObjectId(),
      reviewNote,
      modules: [1, 2].map((number) => ({
        _id: new Types.ObjectId(),
        title: `Module ${number}`,
        lessons: [1, 2].map((position) => ({
          _id: new Types.ObjectId(),
          title: `Lesson ${position}`,
          durationSeconds: 100,
          transcript,
          storagePath,
          description: lessonDescription,
        })),
      })),
    });
    const published = fixture('published');
    const hidden = fixture('hidden');
    const revoked = fixture('hidden', true);
    await Promise.all([
      db.collection('users').insertMany([tutor, learner, outsider]),
      db.collection('tags').insertOne(tag),
      db.collection('courses').insertMany([published, hidden, revoked]),
      db.collection('enrolments').insertMany([
        { userId: learner._id, courseId: published._id, source: 'free' },
        { userId: learner._id, courseId: hidden._id, source: 'paid' },
        { userId: learner._id, courseId: revoked._id, source: 'paid' },
      ]),
    ]);
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const jwt = module.get(JwtService);
    async function get(path: string, status: number, user?: typeof learner) {
      const response = await fetch(`${base}${path}`, {
        headers: user
          ? { Authorization: `Bearer ${jwt.sign({ id: String(user._id) })}` }
          : {},
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, status, path);
      return (await response.json()) as unknown;
    }

    const failures: string[] = [];
    function outline(value: unknown, course: typeof published, route: string) {
      if (hasPrivateCourseData(value)) failures.push(route);
      const body = record(value);
      assert.equal(body._id, String(course._id), route);
      assert.equal(body.status, course.status, route);
      assert.equal(body.title, course.title, route);
      assert.equal(record(body.tutorId).displayName, tutor.displayName, route);
      assert.equal(rows(body.tagIds)[0].slug, tag.slug, route);
      const modules = rows(body.modules);
      assert.equal(modules.length, 2, route);
      const lessons = rows(modules[1].lessons);
      assert.equal(lessons.length, 2, route);
      assert.equal(
        lessons[1]._id,
        String(course.modules[1].lessons[1]._id),
        route,
      );
      assert.equal(lessons[1].title, 'Lesson 2', route);
      assert.equal(lessons[1].durationSeconds, 100, route);
    }

    for (const path of [
      '/courses',
      `/courses?q=security&tag=${tag._id}&price=free`,
    ]) {
      const result = rows(await get(path, 200));
      assert.equal(result.length, 1, path);
      outline(result[0], published, path);
    }
    const detail = `/courses/${published._id}`;
    outline(await get(detail, 200), published, detail);
    outline(
      await get(detail, 200, outsider),
      published,
      `${detail} non-enrolled`,
    );
    for (const path of [`/tutors/${tutor._id}`, `/users/${tutor._id}`]) {
      const result = rows(record(await get(path, 200)).courses);
      assert.equal(result.length, 1, path);
      // Public profiles retain raw tutor/tag references, without populate.
      assert.equal(result[0]._id, String(published._id), path);
      if (hasPrivateCourseData(result[0])) failures.push(path);
    }

    const enrollmentRows = rows(await get('/enrolments', 200, learner));
    // The revoked course is enrolled in the database but must not be listed.
    assert.equal(enrollmentRows.length, 2);
    for (const course of [published, hidden]) {
      const entry = enrollmentRows.find(
        (row) => record(row.course)._id === String(course._id),
      );
      assert(entry);
      outline(entry.course, course, `/enrolments ${course.status}`);
      assert.equal(entry.lessonCount, 4);
      assert.equal(entry.progressPercent, 0);
      assert.equal(
        entry.source,
        course.status === 'published' ? 'free' : 'paid',
      );
    }
    assert.deepEqual(await get('/enrolments', 200, outsider), []);
    assert.equal(
      hasPrivateCourseData(await get(`${detail}/learn`, 401)),
      false,
    );
    assert.equal(
      hasPrivateCourseData(await get(`${detail}/learn`, 403, outsider)),
      false,
    );
    const learning = record(await get(`${detail}/learn`, 200, learner));
    const lessons = rows(rows(record(learning.course).modules)[0].lessons);
    assert.equal(lessons[0].transcript, transcript);
    assert.equal(lessons[0].description, lessonDescription);
    assert.equal(lessons[0].hasVideo, true);
    assert(!JSON.stringify(learning).includes(storagePath));
    // Enrolled learners keep access to a hidden course; others get 404.
    await get(`/courses/${hidden._id}/learn`, 200, learner);
    await get(`/courses/${hidden._id}/progress`, 200, learner);
    assert.equal(
      hasPrivateCourseData(
        await get(`/courses/${hidden._id}/learn`, 404, outsider),
      ),
      false,
    );
    // Revoked access ends learning, video and progress for enrolled learners.
    const revokedLesson = revoked.modules[0].lessons[0]._id;
    for (const path of [
      `/courses/${revoked._id}/learn`,
      `/courses/${revoked._id}/progress`,
      `/courses/${revoked._id}/lessons/${revokedLesson}/video-url`,
    ])
      assert.equal(hasPrivateCourseData(await get(path, 404, learner)), false);
    assert.deepEqual(
      failures,
      [],
      'Restricted course data must be absent from metadata responses',
    );
  } finally {
    try {
      if (disposable) await connection.dropDatabase();
    } finally {
      try {
        await app?.close();
      } finally {
        await connection.close();
      }
    }
  }
  console.log(
    'PASS public course and enrollment projections over Nest HTTP and MongoDB. Disposable database dropped.',
  );
}

void verify().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Course security integration failed.',
  );
  process.exitCode = 1;
});
