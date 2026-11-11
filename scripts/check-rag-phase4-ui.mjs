import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The Phase 3 harness supplies its isolated Atlas database and real Nest application.
export async function checkLearningAdvisorUi({
  api,
  models,
  courses,
  provider,
  base,
  checked,
  live,
}) {
  const web = createRequire(
    new URL('../apps/web/package.json', import.meta.url),
  );
  const { chromium, expect } = web('@playwright/test');
  const AxeBuilder = web('@axe-core/playwright').default;
  const { createServer } = await import(
    pathToFileURL(web.resolve('vite')).href
  );
  const directory = fileURLToPath(
    new URL('../test-results/rag-phase4/', import.meta.url),
  );
  await mkdir(directory, { recursive: true });
  const previousDirectory = process.cwd();
  const password = 'Temporary-phase4-fixture-only!';
  const passwordHash = await api('argon2').hash(password);
  const [learner, other] = await models.User.create([
    {
      displayName: 'Roadmap demo student',
      email: 'ui@rag3.example.test',
      emailVerified: true,
      role: 'student',
      passwordHash,
      skillLevel: 'beginner',
    },
    {
      displayName: 'Other demo student',
      email: 'ui-other@rag3.example.test',
      emailVerified: true,
      role: 'student',
      passwordHash,
    },
  ]);
  const completedCourse = courses.find(
    (course) => course.title === 'JavaScript Foundations',
  );
  await models.Enrolment.create({
    userId: learner._id,
    courseId: completedCourse._id,
    source: 'free',
  });
  await models.LessonProgress.create({
    userId: learner._id,
    courseId: completedCourse._id,
    lessonId: completedCourse.modules[0].lessons[0]._id,
    completed: true,
  });
  process.chdir(fileURLToPath(new URL('../apps/web/', import.meta.url)));
  const vite = await createServer({
    root: fileURLToPath(new URL('../apps/web/', import.meta.url)),
    configFile: fileURLToPath(
      new URL('../apps/web/vite.config.ts', import.meta.url),
    ),
    cacheDir: fileURLToPath(
      new URL('../apps/web/node_modules/.vite-phase4/', import.meta.url),
    ),
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(base) },
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    logLevel: 'error',
  }).catch((error) => {
    process.chdir(previousDirectory);
    throw error;
  });
  let browser;
  let uiHold;
  const result = {
    realNest: true,
    realAtlas: true,
    realQwen: live,
    screenshots: [],
    accessibility: [],
  };
  try {
    await vite.listen();
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const login = async (email) => {
      await page.goto(origin + '/login');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      const response = page.waitForResponse(
        (item) =>
          item.url() === base + '/auth/login' &&
          item.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      const session = await (await response).json();
      assert(session.accessToken);
      await expect(
        page.getByRole('heading', { name: 'My Learning', exact: true }),
      ).toBeVisible();
      return session.accessToken;
    };
    let token = await login(learner.email);
    const apiRequest = async (path, method = 'GET', body) => {
      const response = await fetch(base + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }).catch((error) =>
        assert.fail(
          `Fixture API transport: ${error.cause?.code || error.message}`,
        ),
      );
      assert(response.ok, `${method} ${path} returned ${response.status}`);
      return response.json();
    };
    const state = () => apiRequest('/me/learning-roadmap');
    const region = (name) => page.getByRole('region', { name, exact: true });
    await page
      .getByRole('link', { name: 'Learning advisor', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Learning Advisor', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('No confirmed goal yet.')).toBeVisible();
    await page.getByText('Your learning evidence', { exact: true }).click();
    await expect(page.getByText('Not assessed', { exact: true })).toBeVisible();
    provider.live = live;
    const started = Date.now();
    await page.getByText('Set a learning goal', { exact: true }).click();
    await page
      .getByLabel('What do you want to learn?')
      .fill('Build Node.js REST APIs');
    await page
      .getByRole('button', { name: 'Propose goal', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Confirm goal', exact: true }),
    ).toBeVisible({ timeout: 120_000 });
    assert.equal((await state()).goal, null);
    await page
      .getByRole('button', { name: 'Confirm goal', exact: true })
      .click();
    await expect(page.getByText('No confirmed goal yet.')).toHaveCount(0);
    const proposalResponse = page.waitForResponse(
      (item) =>
        item.url() === base + '/me/learning-roadmap/proposals' &&
        item.request().method() === 'POST',
      { timeout: 240_000 },
    );
    await page
      .getByRole('button', { name: 'Create roadmap proposal', exact: true })
      .click();
    const draft = await (await proposalResponse).json();
    assert.equal(
      draft.assistantMessage.reply.mode,
      'AI',
      'UI must receive validated AI output, not silently fall back',
    );
    assert(draft.pending?.stages.length);
    assert.equal(draft.active, null);
    result.retrievalMode = draft.pending.retrievalMode;
    await expect(region('Roadmap proposal')).toBeVisible();
    await expect(
      region('Roadmap proposal')
        .getByText(
          'Completion criterion: complete the course using its lesson progress.',
        )
        .first(),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Accept roadmap', exact: true })
      .click();
    await expect(
      region('Accepted roadmap').getByText('Version 1', { exact: true }),
    ).toBeVisible();
    const accepted = await state();
    assert.equal(accepted.active.id, draft.pending.id);
    assert.equal(accepted.pending, null);
    result.generationFlowMs = Date.now() - started;
    provider.live = false;
    checked(
      'Browser: real login → propose goal → confirm → generate draft → accept; existing progress is kept',
    );

    const { JwtService } = api('@nestjs/jwt');
    const expired = new JwtService({
      secret: process.env.JWT_ACCESS_SECRET,
    }).sign({ id: String(learner._id), role: 'student' }, { expiresIn: -1 });
    let injectedExpiredToken = false;
    await page.route(base + '/me/learning-roadmap', async (route) => {
      if (injectedExpiredToken) return route.continue();
      injectedExpiredToken = true;
      return route.continue({
        headers: {
          ...route.request().headers(),
          authorization: 'Bearer ' + expired,
        },
      });
    });
    await page.reload();
    await expect(
      region('Accepted roadmap').getByText('Version 1', { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('log')
        .getByText('My new learning goal is: Build Node.js REST APIs', {
          exact: true,
        }),
    ).toBeVisible();
    assert.equal(
      (await state()).learnerContext.courses.find(
        (c) => c.courseId === String(completedCourse._id),
      ).status,
      'COMPLETED',
    );
    assert(injectedExpiredToken);
    await page.unroute(base + '/me/learning-roadmap');
    checked(
      'Browser: cookie renewal recovers from a real expired JWT; conversation and accepted plan survive reload',
    );

    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 768, height: 400 },
    ]) {
      await page.setViewportSize(viewport);
      const audit = await new AxeBuilder({ page }).include('main').analyze();
      assert.deepEqual(
        audit.violations
          .filter((v) => ['serious', 'critical'].includes(v.impact))
          .map((v) => ({
            id: v.id,
            impact: v.impact,
            targets: v.nodes.map((n) => n.target),
          })),
        [],
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
      const file = `advisor-${viewport.width}x${viewport.height}.png`;
      await page.screenshot({ path: directory + '/' + file, fullPage: true });
      result.screenshots.push(file);
      result.accessibility.push({
        ...viewport,
        seriousOrCritical: 0,
        overflow: false,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByLabel('Message the learning advisor').focus();
    await page.keyboard.press('Tab');
    assert(
      await page
        .getByRole('button', { name: 'Send message' })
        .evaluate((button) => button.disabled),
    );
    await page.getByRole('link', { name: 'My Learning', exact: true }).click();
    await expect(
      region('Your learning roadmap').getByText(accepted.active.goal, {
        exact: true,
      }),
    ).toBeVisible();
    checked(
      'Browser: My Learning roadmap, desktop/mobile/landscape, reduced motion and accessibility checks',
    );

    const freeCourse = courses.find(
      (course) => course.title === 'Testing the Full Stack',
    );
    await apiRequest(`/courses/${freeCourse._id}/enrol`, 'POST');
    await page.goto(origin + `/courses/${freeCourse._id}/learn`);
    await expect(
      page.getByRole('button', { name: 'Mark as completed', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Mark as completed', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Mark as incomplete', exact: true }),
    ).toBeVisible();
    await page.goto(origin + '/learning/advisor');
    await expect(
      page.getByText(
        'New learning data or course changes are available. You choose when to request and accept an update.',
      ),
    ).toBeVisible();
    const afterCompletion = await state();
    assert.equal(afterCompletion.active.id, accepted.active.id);
    assert.equal(
      afterCompletion.learnerContext.courses.find(
        (c) => c.courseId === String(freeCourse._id),
      ).status,
      'COMPLETED',
    );
    if (
      afterCompletion.active.stages.some(
        (s) => s.courseId === String(freeCourse._id),
      )
    )
      assert.equal(
        afterCompletion.active.stages.find(
          (s) => s.courseId === String(freeCourse._id),
        ).completionSatisfied,
        true,
      );
    checked(
      'Browser: completing a lesson updates progress and offers an update without replacing the roadmap',
    );

    const hold = provider.holdNext();
    const repliesBeforeReopen = await page
      .getByRole('log')
      .locator('article.advisor-message.assistant')
      .count();
    uiHold = hold;
    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    await hold.entered.promise;
    await page.reload();
    await expect(
      page.getByText(
        'Preparing your learning guidance. This may take a little while.',
      ),
    ).toBeVisible();
    hold.release.resolve();
    await expect(region('Roadmap proposal')).toBeVisible();
    await expect(
      page.getByRole('log').locator('article.advisor-message.assistant'),
    ).toHaveCount(repliesBeforeReopen + 1);
    await page
      .getByRole('button', { name: 'Discard proposal', exact: true })
      .click();
    await expect(region('Roadmap proposal')).toHaveCount(0);
    assert.equal((await state()).active.id, accepted.active.id);
    checked(
      'Browser: reopening during generation recovers the finished reply and proposal without resubmitting',
    );

    const proposeGoal = async (goal) => {
      if (
        (await page.locator('.advisor-goal-form').getAttribute('open')) === null
      )
        await page.getByText('Change learning goal', { exact: true }).click();
      await page.getByLabel('What do you want to learn?').fill(goal);
      await page
        .getByRole('button', { name: 'Propose goal', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'Confirm goal', exact: true }),
      ).toBeEnabled();
    };
    const confirmGoal = async (goal) => {
      await proposeGoal(goal);
      await page
        .getByRole('button', { name: 'Confirm goal', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'Confirm goal', exact: true }),
      ).toHaveCount(0);
    };
    await proposeGoal('Build React interfaces');
    assert.equal((await state()).goal, accepted.goal);
    assert.equal((await state()).active.id, accepted.active.id);
    await page
      .getByRole('button', { name: 'Discard goal', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Confirm goal', exact: true }),
    ).toHaveCount(0);
    assert.equal((await state()).goal, accepted.goal);
    await confirmGoal('Build React interfaces');
    const changedGoal = await state();
    assert.equal(changedGoal.goal, 'Build React interfaces');
    assert.equal(changedGoal.active.id, accepted.active.id);
    assert.equal(changedGoal.active.version, 1);
    assert.equal(changedGoal.pending, null);
    await confirmGoal('Build Node.js REST APIs');
    checked(
      'Browser: changing goals requires confirmation; discarding preserves the goal and confirmation preserves the accepted roadmap',
    );

    await confirmGoal('Learn Python programming');
    const noMatchResponse = page.waitForResponse(
      (item) =>
        item.url() === base + '/me/learning-roadmap/proposals' &&
        item.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    const noMatch = await (await noMatchResponse).json();
    assert.equal(noMatch.assistantMessage.reply.fallbackReason, 'NO_MATCH');
    assert.equal(noMatch.pending, null);
    assert.equal(noMatch.active.id, accepted.active.id);
    await expect(
      page
        .getByRole('log')
        .getByText(noMatch.assistantMessage.content, { exact: true }),
    ).toBeVisible();
    await expect(region('Roadmap proposal')).toHaveCount(0);
    await confirmGoal('Build Node.js REST APIs');
    checked(
      'Browser: an unsupported confirmed goal reports no match without inventing courses or replacing the roadmap',
    );

    await page
      .getByLabel('Message the learning advisor')
      .fill('Please write code for me.');
    const scopeResponse = page.waitForResponse(
      (item) =>
        item.url() === base + '/me/learning-chat/messages' &&
        item.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Send message', exact: true })
      .click();
    const outOfScope = await (await scopeResponse).json();
    assert.equal(outOfScope.assistantMessage.reply.intent, 'OUT_OF_SCOPE');
    assert.equal(outOfScope.active.id, accepted.active.id);
    assert.equal(outOfScope.pending, null);
    await expect(
      page
        .getByRole('log')
        .getByText(outOfScope.assistantMessage.content, { exact: true }),
    ).toBeVisible();
    checked(
      'Browser: general code-writing stays out of scope and preserves the learning plan',
    );

    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    await expect(region('Roadmap proposal')).toBeVisible();
    const beforeWithdrawal = await state();
    assert.equal(beforeWithdrawal.active.id, accepted.active.id);
    await expect(
      region('Roadmap proposal')
        .getByText(/Kept|Reordered|Updated/)
        .first(),
    ).toBeVisible();
    const withdrawnId = beforeWithdrawal.pending.stages[0].courseId;
    await models.Course.updateOne(
      { _id: withdrawnId },
      { $set: { status: 'hidden' } },
    );
    try {
      await page.reload();
      await expect(
        page.getByRole('button', { name: 'Accept roadmap', exact: true }),
      ).toBeDisabled();
      await expect(
        region('Roadmap proposal')
          .getByText(
            'This course source has changed or is no longer available. Review a new proposal.',
          )
          .first(),
      ).toBeVisible();
      const withdrawn = await state();
      assert.equal(withdrawn.pending.stale, true);
      assert.equal(
        withdrawn.pending.stages.find((s) => s.courseId === withdrawnId).course
          .url,
        null,
      );
      assert.equal(withdrawn.active.id, accepted.active.id);
    } finally {
      await models.Course.updateOne(
        { _id: withdrawnId },
        { $set: { status: 'published' } },
      );
    }
    await page
      .getByRole('button', { name: 'Discard proposal', exact: true })
      .click();
    await expect(region('Roadmap proposal')).toHaveCount(0);
    checked(
      'Browser: proposal comparison preserves the active plan; withdrawing a source disables acceptance and its course link',
    );

    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Accept roadmap', exact: true }),
    ).toBeEnabled();
    await models.User.updateOne(
      { _id: learner._id },
      { $set: { skillLevel: 'intermediate' } },
    );
    try {
      const conflictResponse = page.waitForResponse(
        (item) =>
          /\/me\/learning-roadmap\/proposals\/[^/]+\/accept$/.test(
            item.url(),
          ) && item.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Accept roadmap', exact: true })
        .click();
      const conflict = await conflictResponse;
      assert.equal(conflict.status(), 409);
      assert.equal((await conflict.json()).code, 'LEARNING_STATE_CONFLICT');
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: 'Your learning state changed' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Accept roadmap', exact: true }),
      ).toBeDisabled();
      assert.equal((await state()).active.id, accepted.active.id);
    } finally {
      await models.User.updateOne(
        { _id: learner._id },
        { $set: { skillLevel: 'beginner' } },
      );
    }
    await page
      .getByRole('button', { name: 'Discard proposal', exact: true })
      .click();
    await expect(region('Roadmap proposal')).toHaveCount(0);
    checked(
      'Browser: an evidence change after rendering causes a real acceptance conflict, refreshes state and keeps the active plan',
    );

    provider.fail = true;
    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    await expect(
      page.getByText('AI unavailable · Course suggestions use tag matching.'),
    ).toBeVisible();
    assert.equal((await state()).active.id, accepted.active.id);
    assert.equal((await state()).pending, null);
    provider.fail = false;
    checked(
      'Browser: provider failure shows rule-based course suggestions and keeps the accepted roadmap',
    );

    const restTag = await models.Tag.findOne({ slug: 'rest-api' }).lean();
    assert(restTag);
    const question = await models.QuestionBankItem.create({
      tutorId: other._id,
      tagId: restTag._id,
      learningOutcome:
        'Identify an HTTP status for successful resource creation',
      difficulty: 'beginner',
      stem: 'Which status means a resource was created?',
      options: [
        '201 Created',
        '404 Not Found',
        '409 Conflict',
        '500 Server Error',
      ],
      answerIndex: 0,
      explanation: '201 Created confirms a new resource was created.',
      status: 'approved',
      source: 'seed',
    });
    const quiz = await models.Quiz.create({
      tutorId: other._id,
      title: 'REST API status check',
      tagIds: [restTag._id],
      questionIds: [question._id],
      published: true,
    });
    await page.goto(origin + `/quizzes/${quiz._id}`);
    await page.getByRole('radio', { name: '201 Created' }).check();
    const promptsBeforeQuiz = provider.prompts.length;
    await page.getByRole('button', { name: 'Submit assessment' }).click();
    await expect(page.getByText('Assessment complete')).toBeVisible();
    await expect(
      region('Recommended courses').getByText('/100 suitability').first(),
    ).toBeVisible();
    assert.equal(provider.prompts.length, promptsBeforeQuiz);
    const beforeSelection = await state();
    assert.equal(beforeSelection.learnerContext.assessment.averageScore, 100);
    const suggestionResponse = page.waitForResponse(
      (item) =>
        item.url() === base + '/me/learning-roadmap/recommendations' &&
        item.request().method() === 'POST',
    );
    provider.live = live;
    await page.getByRole('button', { name: 'Get roadmap suggestions' }).click();
    const suggestions = await (await suggestionResponse).json();
    provider.live = false;
    assert.equal(suggestions.mode, 'AI');
    assert(suggestions.courses.length && suggestions.courses.length <= 3);
    assert(
      suggestions.courses.every((course) =>
        beforeSelection.active.stages.some(
          (stage) =>
            stage.courseId === course.courseId && stage.status !== 'COMPLETED',
        ),
      ),
    );
    await expect(
      region('Recommended courses').getByText('From your accepted roadmap'),
    ).toBeVisible();
    await expect(
      region('Recommended courses').getByText('/100 suitability'),
    ).toHaveCount(0);
    await region('Recommended courses').screenshot({
      path: directory + '/quiz-roadmap-recommendations.png',
    });
    result.screenshots.push('quiz-roadmap-recommendations.png');
    provider.fail = true;
    await page.getByRole('button', { name: 'Get roadmap suggestions' }).click();
    await expect(
      region('Recommended courses').getByText(
        'Roadmap suggestions are unavailable. Showing standard suggestions.',
      ),
    ).toBeVisible();
    await expect(
      region('Recommended courses').getByText('/100 suitability').first(),
    ).toBeVisible();
    provider.fail = false;
    const afterSelection = await state();
    assert.equal(afterSelection.revision, beforeSelection.revision);
    assert.deepEqual(afterSelection.active, beforeSelection.active);
    checked(
      'Browser: quiz score appears before Qwen; explicit accepted-roadmap recommendations and fallback keep the active plan',
    );
    await page.goto(origin + '/learning/advisor');

    const goalBeforeClear = (await state()).goal;
    await page
      .getByRole('button', { name: 'Delete chat', exact: true })
      .click();
    await expect(
      page.getByRole('dialog', { name: 'Delete conversation?' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Delete chat', exact: true }),
    ).toBeFocused();
    await page
      .getByRole('button', { name: 'Delete chat', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Delete conversation', exact: true })
      .click();
    await expect(
      page.getByText(
        'Conversation deleted. Your confirmed goal and accepted roadmap are kept.',
      ),
    ).toBeVisible();
    await expect(
      page
        .getByRole('log')
        .getByText('My new learning goal is: Build Node.js REST APIs', {
          exact: true,
        }),
    ).toHaveCount(0);
    assert.equal((await state()).active.id, accepted.active.id);
    assert.equal((await state()).goal, goalBeforeClear);
    checked(
      'Browser: chat deletion confirms, returns keyboard focus, clears history and preserves the goal/roadmap',
    );

    const resetHold = provider.holdNext();
    uiHold = resetHold;
    const resetReply = page.waitForResponse(
      (item) =>
        item.url() === base + '/me/learning-roadmap/proposals' &&
        item.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Request roadmap update', exact: true })
      .click();
    await resetHold.entered.promise;
    await page
      .getByRole('link', {
        name: "Open Roadmap demo student's profile",
        exact: true,
      })
      .click();
    await page
      .getByRole('button', { name: 'Clear assessments', exact: true })
      .click();
    await expect(
      page.getByRole('dialog', { name: 'Clear assessment history?' }),
    ).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    resetHold.release.resolve();
    assert.equal((await resetReply).status(), 409);
    await page.getByRole('link', { name: 'My learning', exact: true }).click();
    await page
      .getByRole('link', { name: 'Learning advisor', exact: true })
      .click();
    await expect(page.getByText('No confirmed goal yet.')).toBeVisible();
    const cleared = await state();
    assert.equal(cleared.active, null);
    assert.equal(cleared.goal, null);
    assert.equal(
      await models.LearningMessage.countDocuments({ userId: learner._id }),
      0,
    );
    assert.equal(
      cleared.learnerContext.courses.find(
        (c) => c.courseId === String(freeCourse._id),
      ).status,
      'COMPLETED',
    );
    checked(
      'Browser: Profile reset during generation clears caches, blocks a late reply and preserves course progress and enrolments',
    );

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    token = await login(other.email);
    await page
      .getByRole('link', { name: 'Learning advisor', exact: true })
      .click();
    await expect(page.getByText('No confirmed goal yet.')).toBeVisible();
    await expect(
      region('Accepted roadmap').getByText('Version 1', { exact: true }),
    ).toHaveCount(0);
    assert.equal((await state()).active, null);
    assert.deepEqual(pageErrors, []);
    checked(
      'Browser: changing accounts clears private roadmap and conversation from the UI',
    );
    return result;
  } catch (error) {
    if (browser) {
      const pages = browser.contexts().flatMap((context) => context.pages());
      await pages[0]
        ?.screenshot({ path: directory + '/failure.png', fullPage: true })
        .catch(() => undefined);
    }
    throw error;
  } finally {
    uiHold?.release.resolve();
    provider.live = false;
    provider.fail = false;
    await browser?.close();
    await vite.close();
    process.chdir(previousDirectory);
  }
}
