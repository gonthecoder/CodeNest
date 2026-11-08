import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const api = createRequire(new URL('../apps/api/package.json', import.meta.url));
api('ts-node').register({
  project: fileURLToPath(new URL('../apps/api/tsconfig.json', import.meta.url)),
});
api('reflect-metadata');
const { Test } = api('@nestjs/testing');
const { ValidationPipe } = api('@nestjs/common');
const { ConfigService } = api('@nestjs/config');
const { JwtService } = api('@nestjs/jwt');
const { getConnectionToken } = api('@nestjs/mongoose');
const { getStorageToken } = api('@nestjs/throttler');
const { mongo, Types } = api('mongoose');

const sourceUri = process.env.MONGODB_URI;
assert(sourceUri, 'MONGODB_URI is required');
const databaseName =
  'codenest_rag3_' + randomUUID().replaceAll('-', '').slice(0, 16);
const ownedDatabase = () =>
  /^codenest_rag3_[a-f0-9]{16}$/.test(databaseName) &&
  new URL(sourceUri).pathname !== '/' + databaseName;
assert(ownedDatabase());
const testUri = new URL(sourceUri);
testUri.pathname = '/' + databaseName;
process.env.MONGODB_URI = testUri.toString();
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'phase3-disposable-fixture-jwt-secret';
for (const key of [
  'GEMINI_API_KEY',
  'SEPAY_MERCHANT_ID',
  'SEPAY_SECRET_KEY',
  'SEPAY_IPN_SECRET_KEY',
  'SEPAY_CALLBACK_ORIGIN',
  'SMTP_HOST',
  'SMTP_PASS',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'GOOGLE_CLIENT_ID',
])
  process.env[key] = '';

const { AppModule } = api('./src/app.module.ts');
const { GlobalExceptionFilter } = api(
  './src/common/filters/global-exception.filter.ts',
);
const { RagProvider, RagProviderError } = api(
  './src/learning-roadmap/rag-provider.ts',
);
const { OllamaProvider } = api('./src/learning-roadmap/ollama.provider.ts');
const approval = api('./src/learning-roadmap/catalog-approval.json');
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

class FixtureProvider extends RagProvider {
  live = false;
  fail = false;
  invalid = false;
  hold = null;
  prompts = [];
  local = new OllamaProvider(new ConfigService());
  describe() {
    return this.live
      ? this.local.describe()
      : Promise.resolve({ key: 'fixture/2', dimensions: 2 });
  }
  embed(texts) {
    return this.live
      ? this.local.embed(texts)
      : Promise.resolve({
          space: { key: 'fixture/2', dimensions: 2 },
          vectors: texts.map(() => [1, 0]),
        });
  }
  holdNext() {
    const hold = { entered: deferred(), release: deferred() };
    this.hold = hold;
    return hold;
  }
  async generate(messages, schema, signal) {
    this.prompts.push(messages);
    if (this.live) return this.local.generate(messages, schema, signal);
    if (this.fail) throw new RagProviderError('UNAVAILABLE');
    const content = messages[messages.length - 1].content;
    if (schema.properties.intent) {
      if (/new learning goal/i.test(content)) {
        const goal = /Python/i.test(content)
          ? 'Learn Python programming'
          : /Node/i.test(content)
            ? 'Build Node.js REST APIs'
            : 'Build React interfaces';
        return { intent: 'GOAL', query: goal, goal };
      }
      if (/write code/i.test(content))
        return { intent: 'OUT_OF_SCOPE', query: '', goal: null };
      return {
        intent: 'ADVICE',
        query: /React/i.test(content) ? 'React' : 'Node.js REST APIs',
        goal: null,
      };
    }
    const ids = schema.properties.courses.items.properties.courseId.enum || [];
    const refs = schema.properties.courses.items.properties.sourceId.enum || [];
    const courses = ids.slice(0, 2).map((courseId, i) => ({
      courseId,
      sourceId: refs[i],
    }));
    const result = schema.properties.answer
      ? {
          answer:
            'This advice uses reviewed public course metadata only. Full coverage and prerequisite relationships are not verified.',
          courses: courses.map((course) => ({
            ...course,
            reason:
              'The published metadata describes skills relevant to the confirmed goal.',
          })),
        }
      : { courses };
    if (this.invalid && result.courses.length)
      result.courses[0].courseId = 'f'.repeat(24);
    if (this.hold) {
      const hold = this.hold;
      this.hold = null;
      hold.entered.resolve();
      await hold.release.promise;
    }
    return result;
  }
}

const client = new mongo.MongoClient(sourceUri, {
  serverSelectionTimeoutMS: 15000,
});
const provider = new FixtureProvider();
const checks = [];
const report = {
  status: 'FAIL',
  checks,
  liveRequested: process.argv.includes('--live'),
};
const uiRequested = process.argv.includes('--ui');
const phase5Requested = process.argv.includes('--phase5');
let app;
const checked = (name) => {
  checks.push(name);
  console.log(JSON.stringify({ check: name, status: 'PASS' }));
};

async function main() {
  try {
    await client.connect();
    const original = client.db();
    const publicCourses = await original
      .collection('courses')
      .find(
        {
          _id: {
            $in: approval.courses.map((c) => new Types.ObjectId(c.courseId)),
          },
          status: 'published',
        },
        {
          projection: {
            title: 1,
            summary: 1,
            description: 1,
            difficulty: 1,
            tagIds: 1,
            priceVnd: 1,
            currency: 1,
            'modules.title': 1,
            'modules.lessons.title': 1,
          },
        },
      )
      .toArray();
    assert.equal(
      publicCourses.length,
      4,
      'Reviewed demo courses must be available',
    );
    const tagIds = [
      ...new Set(publicCourses.flatMap((c) => c.tagIds.map(String))),
    ].map((id) => new Types.ObjectId(id));
    const publicTags = await original
      .collection('tags')
      .find(
        { _id: { $in: tagIds }, active: true },
        { projection: { name: 1, slug: 1, active: 1 } },
      )
      .toArray();
    // Exercise lifecycle races without spending the per-minute rate allowance; JWT/validation remain real.
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RagProvider)
      .useValue(provider)
      .overrideProvider(getStorageToken())
      .useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    if (uiRequested) {
      app.enableCors({ origin: true, credentials: true });
      app.use(api('cookie-parser')());
    }
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0, '127.0.0.1');
    const connection = app.get(getConnectionToken());
    assert.equal(connection.name, databaseName);
    const models = connection.models;
    await Promise.all(Object.values(models).map((model) => model.init()));
    await models.Tag.create(
      publicTags.map((tag) => ({
        ...tag,
        description: 'Temporary integration fixture',
      })),
    );
    const [a, b] = await models.User.create([
      {
        displayName: 'PRIVATE_STUDENT_A',
        email: 'a@rag3.example.test',
        emailVerified: true,
        role: 'student',
        followedTags: [],
        learningGoal: '',
      },
      {
        displayName: 'PRIVATE_STUDENT_B',
        email: 'b@rag3.example.test',
        emailVerified: true,
        role: 'student',
        learningGoal: 'Other learner private goal',
      },
    ]);
    const courses = await models.Course.create(
      publicCourses.map((course) => ({
        ...course,
        priceVnd: course.priceVnd ?? 0,
        tutorId: b._id,
        status: 'published',
        modules: course.modules.map((m) => ({
          title: m.title,
          lessons: m.lessons.map((lesson) => ({
            title: lesson.title,
            durationSeconds: 300,
            description: 'PRIVATE_LESSON_BODY',
            transcript: 'PRIVATE_TRANSCRIPT placeholder',
            storagePath: 'PRIVATE_STORAGE_PATH',
          })),
        })),
      })),
    );
    const jwt = app.get(JwtService);
    const base = 'http://127.0.0.1:' + app.getHttpServer().address().port;
    const request = async (
      path,
      owner = a,
      body,
      method = body === undefined ? 'GET' : 'POST',
    ) => {
      const response = await fetch(base + path, {
        method,
        signal: AbortSignal.timeout(240000),
        headers: {
          'Content-Type': 'application/json',
          ...(owner
            ? {
                Authorization:
                  'Bearer ' +
                  jwt.sign({
                    id: String(owner._id),
                    role: 'admin',
                    nonce: randomUUID(),
                  }),
              }
            : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    };
    const chat = (owner = a) => request('/me/learning-chat', owner);
    const history = (owner = a) => request('/me/learning-chat/messages', owner);
    const send = async (content, owner = a) => {
      const state = await chat(owner);
      return request('/me/learning-chat/messages', owner, {
        expectedRevision: state.body.revision,
        content,
      });
    };
    const propose = async (owner = a) => {
      const state = await chat(owner);
      return request('/me/learning-roadmap/proposals', owner, {
        expectedRevision: state.body.revision,
      });
    };
    const accept = async (state, owner = a) =>
      request(
        `/me/learning-roadmap/proposals/${state.pending.id}/accept`,
        owner,
        { expectedRevision: state.revision },
      );
    const confirm = async (state, owner = a) =>
      request(
        `/me/learning-chat/goals/${state.pendingGoal.id}/confirm`,
        owner,
        { expectedRevision: state.revision },
      );
    const waitForGeneration = async (hold) => {
      let timer;
      try {
        await Promise.race([
          hold.entered.promise,
          new Promise((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('FIXTURE_GENERATION_NOT_STARTED')),
              30000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };

    assert.equal((await request('/me/learning-chat', null)).status, 401);
    assert.equal(
      (
        await request('/me/learning-chat/messages', a, {
          expectedRevision: 0,
          content: 'Hello',
          userId: String(b._id),
          score: 100,
        })
      ).status,
      400,
    );
    for (const body of [
      { expectedRevision: '0', content: 'Hello' },
      { expectedRevision: -1, content: 'Hello' },
      { expectedRevision: 0, content: '  ' },
      { expectedRevision: 0, content: 'x'.repeat(2001) },
    ])
      assert.equal(
        (await request('/me/learning-chat/messages', a, body)).status,
        400,
      );
    assert.equal(
      (await request('/me/learning-chat/messages?limit=51')).status,
      400,
    );
    assert.equal(
      (await request('/me/learning-chat/messages?before=invalid')).status,
      400,
    );
    assert.equal((await chat()).body.revision, 0);
    checked(
      'JWT ownership, strict DTOs, bounded input/history and no implicit state creation on GET',
    );

    const noGoal = await propose();
    assert.equal(
      noGoal.body.assistantMessage.reply.fallbackReason,
      'GOAL_REQUIRED',
    );
    assert.equal(noGoal.body.pending, null);
    assert.equal(noGoal.body.goal, null);
    let result = await send(
      'My new learning goal is to build React interfaces.',
    );
    assert.equal(result.status, 200);
    assert.equal(result.body.goal, null);
    assert(result.body.pendingGoal);
    assert.equal((await models.User.findById(a._id).lean()).learningGoal, '');
    assert.equal((await confirm(result.body, b)).status, 404);
    result = await confirm(result.body);
    assert.equal(result.status, 200);
    assert.equal(result.body.goal, 'Build React interfaces');
    assert.equal(result.body.active, null);
    assert.equal(
      (await models.User.findById(b._id).lean()).learningGoal,
      'Other learner private goal',
    );
    checked(
      'Goal proposals do not save goals until explicit owner confirmation',
    );

    result = await propose();
    assert.equal(result.status, 200);
    assert.equal(result.body.assistantMessage.reply.mode, 'AI');
    assert(result.body.pending?.stages.length);
    assert.equal(result.body.active, null);
    const pending = result.body;
    assert.equal((await accept(pending, b)).status, 404);
    const duplicate = await request('/me/learning-roadmap/proposals', a, {
      expectedRevision: pending.revision - 2,
    });
    assert.equal(duplicate.status, 409);
    result = await accept(pending);
    assert.equal(result.status, 200);
    assert.equal(result.body.active.version, 1);
    assert.equal(result.body.pending, null);
    const activeId = result.body.active.id;
    const again = await accept(pending);
    assert.equal(again.status, 200);
    assert.equal(again.body.active.version, 1);
    checked(
      'Draft is never auto-active; owner acceptance, stale revisions and double accept are safe',
    );

    const reactCourse = courses.find(
      (course) => course.title === 'React Interfaces that Work',
    );
    await models.Enrolment.create({
      userId: a._id,
      courseId: reactCourse._id,
      source: 'free',
    });
    await models.LessonProgress.create({
      userId: a._id,
      courseId: reactCourse._id,
      lessonId: reactCourse.modules[0].lessons[0]._id,
      completed: true,
    });
    let state = (await chat()).body;
    assert.equal(
      state.active.stages.find((s) => s.courseId === String(reactCourse._id))
        .completionSatisfied,
      true,
    );
    assert.equal(state.updateAvailable, true);
    result = await propose();
    const stableId = result.body.pending.stages.find(
      (s) => s.courseId === String(reactCourse._id),
    ).id;
    assert.equal(
      stableId,
      state.active.stages.find((s) => s.courseId === String(reactCourse._id))
        .id,
    );
    const reactTag = publicTags.find((tag) => tag.slug === 'react');
    await models.QuizAttempt.create({
      studentId: a._id,
      quizId: new Types.ObjectId(),
      score: 0,
      answers: [],
      tagScores: { [String(reactTag._id)]: 0 },
    });
    assert.equal((await accept(result.body)).status, 409);
    state = (await chat()).body;
    assert.equal(state.active.id, activeId);
    assert.equal(state.pending.stale, true);
    const discarded = await request(
      `/me/learning-roadmap/proposals/${state.pending.id}`,
      a,
      { expectedRevision: state.revision },
      'DELETE',
    );
    assert.equal(discarded.body.active.id, activeId);
    assert.equal(discarded.body.updateAvailable, true);
    checked(
      'Canonical progress and stage IDs survive; new quiz evidence invalidates drafts without replacing the active baseline',
    );

    provider.fail = true;
    result = await send('Which React course should I take?');
    assert.equal(result.status, 200);
    assert.equal(result.body.assistantMessage.reply.mode, 'RULE_BASED');
    assert.equal(result.body.active.id, activeId);
    assert.equal(result.body.pending, null);
    assert(
      result.body.assistantMessage.reply.courses.some(
        (c) => c.courseId === String(reactCourse._id),
      ),
    );
    const calls = provider.prompts.length;
    assert.equal((await chat()).body.active.id, activeId);
    assert.equal(provider.prompts.length, calls);
    provider.fail = false;
    provider.invalid = true;
    result = await propose();
    assert.equal(result.body.assistantMessage.reply.mode, 'RULE_BASED');
    assert.equal(result.body.active.id, activeId);
    assert.equal(result.body.pending, null);
    provider.invalid = false;
    checked(
      'Provider/invalid-output fallback supplies rule-based courses only and preserves the accepted roadmap',
    );

    const page = await request('/me/learning-chat/messages?limit=2');
    assert.equal(page.body.items.length, 2);
    assert(page.body.nextCursor);
    const next = await request(
      '/me/learning-chat/messages?limit=2&before=' + page.body.nextCursor,
    );
    assert(
      !next.body.items.some((item) =>
        page.body.items.some((old) => old.id === item.id),
      ),
    );
    assert((await history()).body.items.length >= 2);
    for (const value of [
      'PRIVATE_LESSON_BODY',
      'PRIVATE_TRANSCRIPT',
      'PRIVATE_STORAGE_PATH',
      '@rag3.example',
      'PRIVATE_STUDENT_A',
      String(a._id),
    ])
      assert(
        !JSON.stringify(provider.prompts).includes(value),
        'Private account/lesson data must not enter model prompts',
      );
    assert(
      (await models.LearningMessage.collection.indexes()).every(
        (index) => !('expireAfterSeconds' in index),
      ),
    );
    checked(
      'Owner-scoped cursor pagination, history across new JWT sessions, no automatic expiry and no private prompt fields',
    );

    const holdChat = provider.holdNext();
    const inFlightChat = send('Which React course should I take?');
    await waitForGeneration(holdChat);
    state = (await chat()).body;
    assert.equal(state.processing, true);
    assert.equal(
      (
        await request('/me/learning-chat/messages', a, {
          expectedRevision: state.revision,
          content: 'Duplicate request',
        })
      ).status,
      409,
    );
    const cleared = await request(
      '/me/learning-chat',
      a,
      { expectedRevision: state.revision },
      'DELETE',
    );
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.goal, 'Build React interfaces');
    assert.equal(cleared.body.active.id, activeId);
    assert.equal(cleared.body.pending, null);
    assert.equal((await history()).body.items.length, 0);
    holdChat.release.resolve();
    assert.equal((await inFlightChat).status, 409);
    assert.equal(
      await models.LearningMessage.countDocuments({ userId: a._id }),
      0,
    );
    checked(
      'Deleting chat preserves the confirmed goal/active roadmap and blocks late assistant writes',
    );

    const holdReset = provider.holdNext();
    const inFlightReset = propose();
    await waitForGeneration(holdReset);
    assert.equal(
      (await request('/me/learning-data/assessments', a, undefined, 'DELETE'))
        .status,
      200,
    );
    holdReset.release.resolve();
    assert.equal((await inFlightReset).status, 409);
    assert.equal(
      await models.LearningRoadmap.countDocuments({ userId: a._id }),
      0,
    );
    assert.equal(
      await models.LearningMessage.countDocuments({ userId: a._id }),
      0,
    );
    assert.equal((await models.User.findById(a._id).lean()).learningGoal, '');
    assert.equal(await models.Enrolment.countDocuments({ userId: a._id }), 1);
    checked(
      'Atomic learning-data reset prevents in-flight resurrection while preserving enrolments',
    );

    for (const scope of ['progress', 'subjects', 'all']) {
      await models.User.updateOne(
        { _id: a._id },
        { $set: { learningGoal: 'Build React interfaces' } },
      );
      await send('Which React course should I take?');
      assert.equal(
        (await request(`/me/learning-data/${scope}`, a, undefined, 'DELETE'))
          .status,
        200,
      );
      assert.equal(
        await models.LearningRoadmap.countDocuments({ userId: a._id }),
        0,
      );
      assert.equal(
        await models.LearningMessage.countDocuments({ userId: a._id }),
        0,
      );
      assert.equal((await models.User.findById(a._id).lean()).learningGoal, '');
    }
    assert.equal(
      (await models.User.findById(b._id).lean()).learningGoal,
      'Other learner private goal',
    );
    checked(
      'All privacy scopes clear only the owner learning goal, history and roadmap',
    );

    await models.User.updateOne(
      { _id: a._id },
      { $set: { learningGoal: 'Learn Python programming' } },
    );
    result = await propose();
    assert.equal(result.status, 200);
    assert.equal(result.body.assistantMessage.reply.fallbackReason, 'NO_MATCH');
    assert.equal(result.body.pending, null);
    await models.User.updateOne(
      { _id: a._id },
      { $set: { learningGoal: 'Build React interfaces' } },
    );
    result = await propose();
    assert.equal(result.status, 200);
    const sourcePending = result.body;
    await models.Course.updateOne(
      { _id: reactCourse._id },
      { $set: { status: 'hidden' } },
    );
    assert.equal((await accept(sourcePending)).status, 409);
    state = (await chat()).body;
    assert.equal(
      state.pending.stages.find((s) => s.courseId === String(reactCourse._id))
        .course.available,
      false,
    );
    assert.equal(
      state.pending.stages.find((s) => s.courseId === String(reactCourse._id))
        .course.url,
      null,
    );
    await models.Course.updateOne(
      { _id: reactCourse._id },
      { $set: { status: 'published' } },
    );
    result = await send('Please write code for me.');
    assert.equal(result.body.assistantMessage.reply.intent, 'OUT_OF_SCOPE');
    checked(
      'Unsupported goals abstain, withdrawn sources block acceptance/links and general code-writing requests stay out of scope',
    );

    if (report.liveRequested && !uiRequested) {
      const liveUser = await models.User.create({
        displayName: 'Live fixture',
        email: 'live@rag3.example.test',
        emailVerified: true,
        role: 'student',
      });
      provider.live = true;
      const liveStart = Date.now();
      result = await send(
        'My new learning goal is to build React interfaces.',
        liveUser,
      );
      assert.equal(result.status, 200);
      assert(
        result.body.pendingGoal,
        'Real Qwen must propose, rather than save, the goal',
      );
      assert.equal(result.body.goal, null);
      result = await confirm(result.body, liveUser);
      assert.equal(result.status, 200);
      result = await propose(liveUser);
      assert.equal(result.status, 200);
      assert.equal(
        result.body.assistantMessage.reply.mode,
        'AI',
        'Real Ollama must produce a validated roadmap draft',
      );
      assert(result.body.pending?.stages.length);
      assert.equal(result.body.active, null);
      assert.equal(
        (await accept(result.body, liveUser)).body.active.version,
        1,
      );
      result = await send(
        'Dựa vào bài kiểm tra, tôi nên tập trung vào kỹ năng nào?',
        liveUser,
      );
      assert.equal(result.status, 200);
      assert.equal(result.body.assistantMessage.reply.mode, 'AI');
      assert(/[A-Za-z]/.test(result.body.assistantMessage.content));
      assert(
        !/[\u00c0-\u024f]/.test(result.body.assistantMessage.content),
        'Fixture response prose should be English',
      );
      report.liveWallMs = Date.now() - liveStart;
      checked(
        'Real Qwen: propose goal → student confirms → generate grounded draft → accept; English reply to Vietnamese input',
      );
    }
    if (uiRequested) {
      const { checkLearningAdvisorUi } =
        await import('./check-rag-phase4-ui.mjs');
      report.ui = await checkLearningAdvisorUi({
        api,
        models,
        courses,
        provider,
        base,
        checked,
        live: report.liveRequested,
      });
    }
    if (phase5Requested) {
      const { checkPhase5Lifecycle } =
        await import('./check-rag-phase5-lifecycle.mjs');
      report.phase5 = await checkPhase5Lifecycle({
        api,
        app,
        models,
        request,
        chat,
        checked,
      });
    }
    report.status = 'PASS';
  } catch (error) {
    report.failure = {
      error: error.name,
      code: error.code ?? null,
      location: error.stack
        ?.split('\n')
        .find((line) => /check-rag-phase[34]/.test(line))
        ?.trim(),
      ...(error.name === 'AssertionError' ? { check: error.message } : {}),
      ...(uiRequested ? { uiMessage: error.message?.slice(0, 1600) } : {}),
    };
    process.exitCode = 1;
  } finally {
    await app?.close();
    try {
      assert(ownedDatabase());
      await client.db(databaseName).dropDatabase();
      report.temporaryDatabaseRemoved = true;
    } catch {
      report.temporaryDatabaseRemoved = false;
      report.status = 'FAIL';
      process.exitCode = 1;
    }
    await client.close();
    const reportDirectory = phase5Requested
      ? 'test-results/rag-phase5/integration'
      : uiRequested
        ? 'test-results/rag-phase4'
        : 'test-results/rag-phase3';
    await mkdir(reportDirectory, { recursive: true });
    await writeFile(
      `${reportDirectory}/latest.json`,
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(JSON.stringify(report));
  }
}

await main();
