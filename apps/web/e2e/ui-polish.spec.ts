import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const api = process.env.VITE_API_URL || 'http://localhost:3000';
const viewports = [
  { width: 375, height: 812 },
  { width: 393, height: 851 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 900 },
  { width: 1440, height: 900 },
];

async function mockSession(page: Page, role = 'student') {
  const user = {
    id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    displayName: 'AcademicLearner'.repeat(6),
    email: 'learner@example.test',
    emailVerified: true,
    role,
    followedTags: [],
    areasOfExpertise: [],
  };
  await page.route(`${api}/auth/refresh`, (route) =>
    route.fulfill({ json: { accessToken: 'presentation-fixture', user } }),
  );
  await page.route(`${api}/me`, (route) => route.fulfill({ json: user }));
  await page.route(`${api}/notifications**`, (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/unread-count')
        ? { count: 0 }
        : { items: [], page: 1, total: 0, pageCount: 1 },
    }),
  );
  await page.route('**/socket.io/**', (route) => route.abort());
}

async function expectAccessible(page: Page, selector = 'main') {
  const results = await new AxeBuilder({ page }).include(selector).analyze();
  expect(
    results.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact || ''),
    ),
  ).toEqual([]);
}

test('unknown and forbidden routes explain recovery without redirecting silently', async ({
  page,
}) => {
  await mockSession(page);
  await page.goto('/a-page-that-does-not-exist');
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/a-page-that-does-not-exist$/);
  await expect(
    page.getByRole('link', { name: 'Back to home' }),
  ).toHaveAttribute('href', '/');
  await expectAccessible(page);
  await page.goto('/admin');
  await expect(
    page.getByRole('heading', { name: "You don't have access to this page" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole('link', { name: 'Go to My Learning' }),
  ).toHaveAttribute('href', '/learning');
  await expectAccessible(page);
});

test('role navigation fits narrow and landscape screens and closes by keyboard', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const role of ['student', 'tutor', 'admin']) {
    await mockSession(page, role);
    for (const viewport of [...viewports, { width: 768, height: 400 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(
        page.getByRole('heading', {
          name: 'A rigorous place to study computer science.',
        }),
      ).toBeVisible();
      await expect(page.locator('.sign-out-button')).toBeAttached();
      const nav = page.locator('#main-navigation');
      await expect(nav.locator('a[href="/studio"]')).toHaveCount(
        role === 'tutor' ? 1 : 0,
      );
      await expect(nav.locator('a[href="/admin"]')).toHaveCount(
        role === 'admin' ? 1 : 0,
      );
      const toggle = page.getByRole('button', { name: 'Open navigation' });
      if (await toggle.isVisible()) {
        await toggle.click();
        await nav
          .getByRole('button', { name: 'Notifications', exact: true })
          .click();
        await expect(
          page.getByRole('dialog', { name: 'Notifications' }),
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(nav).toBeVisible();
        await expect(
          nav.getByRole('button', { name: 'Notifications', exact: true }),
        ).toBeFocused();
        const signOut = nav.getByRole('button', { name: 'Sign out' });
        await signOut.scrollIntoViewIfNeeded();
        const box = await signOut.boundingBox();
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
        await signOut.focus();
        await page.keyboard.press('Escape');
        await expect(
          page.getByRole('button', { name: 'Open navigation' }),
        ).toBeFocused();
        await expect(nav).toBeHidden();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await page
          .locator('.nav-row, #main-navigation')
          .evaluateAll((elements) =>
            elements.every(
              (element) => element.scrollWidth <= element.clientWidth + 1,
            ),
          ),
      ).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.locator('.sign-out-button')).toBeAttached();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    expect(
      await page
        .locator('.site-header a, .site-header button')
        .evaluateAll((elements) =>
          elements.every((element) => {
            const box = element.getBoundingClientRect();
            return (
              box.width === 0 || (box.left >= 0 && box.right <= innerWidth + 1)
            );
          }),
        ),
    ).toBe(true);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page
      .getByRole('button', { name: 'Notifications', exact: true })
      .click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toBeVisible();
    const panelBox = await panel.boundingBox();
    expect(panelBox!.x).toBeGreaterThanOrEqual(0);
    expect(panelBox!.y).toBeGreaterThanOrEqual(0);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(375);
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(812);
  }
});

test('long learning content fits all target widths and mobile lesson choices return focus', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await mockSession(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const lessons = Array.from({ length: 30 }, (_, index) => ({
    _id: `lesson-${index}`,
    title: `Lesson ${index + 1}: ${'LongTopic'.repeat(8)}`,
    description: 'A focused lesson.',
    transcript:
      'A readable transcript with a long URL: https://example.test/' +
      'long-path'.repeat(20),
    durationSeconds: 100,
  }));
  const progress = {
    status: 'IN_PROGRESS',
    progressPercentage: 0,
    completedLessons: [],
    currentLessonId: lessons[0]._id,
    totalLessons: lessons.length,
    completedLessonsCount: 0,
  };
  await page.route(`${api}/courses/polish-course/learn`, (route) =>
    route.fulfill({
      json: {
        course: {
          _id: 'polish-course',
          title: 'Computing foundations',
          modules: [{ _id: 'module', title: 'Curriculum', lessons }],
        },
        preview: false,
      },
    }),
  );
  await page.route(`${api}/courses/polish-course/progress`, (route) =>
    route.fulfill({ json: progress }),
  );
  await page.route(
    `${api}/courses/polish-course/progress/current-lesson`,
    (route) => route.fulfill({ json: progress }),
  );
  await page.route(
    `${api}/courses/polish-course/lessons/*/progress`,
    (route) => {
      const { completed } = route.request().postDataJSON();
      return route.fulfill({
        json: {
          ...progress,
          progressPercentage: completed ? Math.round(100 / lessons.length) : 0,
          completedLessonsCount: completed ? 1 : 0,
          completedLessons: completed
            ? [
                {
                  lessonId: lessons[0]._id,
                  completedAt: new Date().toISOString(),
                },
              ]
            : [],
        },
      });
    },
  );
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/courses/polish-course/learn');
    await expect(page.locator('.transcript-card h2')).toHaveText(
      lessons[0].title,
    );
    const toggle = page.getByRole('button', { name: 'Show course lessons' });
    if (viewport.width <= 820) {
      await expect(toggle).toBeVisible();
      await expect(page.locator('.lesson-nav-list')).toBeHidden();
      await toggle.click();
      await page.locator('.lesson-nav-list button').last().click();
      await expect(toggle).toBeFocused();
      await expect(page.locator('.lesson-nav-list')).toBeHidden();
      await expect(page.locator('.transcript-card h2')).toHaveText(
        lessons.at(-1)!.title,
      );
    } else {
      await expect(toggle).toBeHidden();
      await expect(page.locator('.lesson-nav-list')).toBeVisible();
    }
    if (viewport.width === 1440) {
      const completion = page.getByRole('checkbox', {
        name: 'Lesson completed',
      });
      await completion.click();
      const first = page.getByText('Lesson marked as completed.', {
        exact: true,
      });
      await expect(first).toBeVisible();
      await expect(completion).toBeChecked();
      await completion.click();
      const second = page.getByText('Lesson marked as incompleted.', {
        exact: true,
      });
      await expect(second).toBeVisible();
      await expect(completion).not.toBeChecked();
      const firstBox = await first.boundingBox();
      const secondBox = await second.boundingBox();
      expect(firstBox).not.toBeNull();
      expect(secondBox!.y).toBeGreaterThan(firstBox!.y + firstBox!.height);
      const dismiss = page.getByRole('button', {
        name: 'Dismiss success message',
      });
      await dismiss.first().click();
      await dismiss.click();
    }
    const clipped = await page
      .locator('.lesson-layout, .lesson-nav, .lesson-content, .transcript-card')
      .evaluateAll((elements) =>
        elements.some((element) => {
          const box = element.getBoundingClientRect();
          return (
            box.left < -1 ||
            box.right > innerWidth + 1 ||
            element.scrollWidth > element.clientWidth + 1
          );
        }),
      );
    expect(clipped).toBe(false);
    await expectAccessible(page);
    if (viewport.width === 375 || viewport.width === 1440) {
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot({
        path: testInfo.outputPath(`learning-${viewport.width}.png`),
        fullPage: true,
        animations: 'disabled',
      });
    }
  }
});

test('modal failure remains visible and focused, and topics failure can retry without losing input', async ({
  page,
}, testInfo) => {
  await mockSession(page);
  await page.route(`${api}/me/overview`, (route) =>
    route.fulfill({
      json: {
        summary: {
          enrolledCourses: 0,
          completedLessons: 0,
          averageProgress: 0,
          followedSubjects: 0,
        },
        currentStudies: [],
        followedSubjects: [],
        suggestedSubjects: [],
        assessments: {
          attempts: [],
          topicScores: [],
          strengths: [],
          developmentAreas: [],
        },
        contributions: {
          questionCount: 0,
          answerCount: 0,
          acceptedAnswers: 0,
          recent: [],
        },
      },
    }),
  );
  let topicsFailed = false;
  await page.route(`${api}/tags`, (route) =>
    route.fulfill(
      topicsFailed
        ? {
            status: 503,
            json: { message: 'Topics are temporarily unavailable.' },
          }
        : {
            json: [
              {
                _id: 'topic',
                name: 'TypeScript',
                description: 'Typed JavaScript',
              },
            ],
          },
    ),
  );
  await page.route(`${api}/me/learning-data/progress`, (route) =>
    route.fulfill({
      status: 503,
      json: { message: 'Unable to reset progress. Please try again.' },
    }),
  );
  await page.goto('/profile');
  await page
    .getByRole('button', { name: 'Reset progress', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Reset course progress?' });
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Unable to reset progress',
  );
  await expectAccessible(page, 'dialog[open]');
  await page.screenshot({
    path: testInfo.outputPath('modal-failure.png'),
    animations: 'disabled',
  });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Reset progress', exact: true }),
  ).toBeFocused();
  topicsFailed = true;
  await page.goto('/questions/ask');
  await page
    .getByLabel('Question title', { exact: true })
    .fill('Why does this typed function fail?');
  await page
    .getByLabel('Details (Markdown supported)', { exact: true })
    .fill('A detailed question with enough context for a helpful answer.');
  await expect(page.getByRole('alert')).toContainText(
    'Topics are temporarily unavailable',
    { timeout: 20_000 },
  );
  await expect(
    page.getByRole('button', { name: 'Publish question' }),
  ).toBeDisabled();
  topicsFailed = false;
  await page.getByRole('button', { name: /retry topics/i }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByLabel('Question title', { exact: true })).toHaveValue(
    'Why does this typed function fail?',
  );
});
