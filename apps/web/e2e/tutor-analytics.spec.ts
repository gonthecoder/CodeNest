import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { TutorAnalyticsResponse } from '../src/types/models';

const empty: TutorAnalyticsResponse = {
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
};
const populated: TutorAnalyticsResponse = {
  summary: {
    totalCourses: 2,
    uniqueStudents: 4,
    totalEnrollments: 6,
    eligibleEnrollments: 5,
    completedEnrollments: 2,
    completionRate: 40,
    averageQuizScore: 58,
    quizAttemptCount: 5,
    averageRating: 2.8,
    reviewCount: 5,
    tutorRevenueVnd: 90000,
  },
  courses: [
    {
      courseId: '111111111111111111111111',
      title: 'JavaScript foundations and asynchronous programming',
      status: 'published',
      enrollments: 4,
      eligibleEnrollments: 4,
      completedEnrollments: 1,
      completionRate: 25,
      averageQuizScore: 50,
      quizAttemptCount: 3,
      averageRating: 3.7,
      reviewCount: 3,
      tutorRevenueVnd: 90000,
    },
    {
      courseId: '222222222222222222222222',
      title: 'Algorithms',
      status: 'hidden',
      enrollments: 2,
      eligibleEnrollments: 1,
      completedEnrollments: 1,
      completionRate: 100,
      averageQuizScore: 70,
      quizAttemptCount: 2,
      averageRating: 1.5,
      reviewCount: 2,
      tutorRevenueVnd: 0,
    },
  ],
  topics: [
    { topicId: 'js', name: 'JavaScript', averageScore: 58, attemptCount: 5 },
  ],
  recentReviews: [
    {
      id: 'review-1',
      courseId: '111111111111111111111111',
      rating: 5,
      comment: 'Useful examples. ' + 'LongFeedback'.repeat(18),
      createdAt: '2026-10-29T07:00:00.000Z',
    },
  ],
};

async function mockStudio(page: Page) {
  const user = {
    id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    displayName: 'Analytics tutor',
    email: 'tutor@example.test',
    role: 'tutor',
    emailVerified: true,
  };
  await page.route('**/auth/refresh', (route) =>
    route.fulfill({
      json: {
        accessToken: 'browser-fixture-token',
        user,
      },
    }),
  );
  await page.route('**/me', (route) => route.fulfill({ json: user }));
  await page.route('**/notifications/unread-count', (route) =>
    route.fulfill({ json: { count: 0 } }),
  );
  for (const path of [
    '/tags',
    '/courses/mine',
    '/question-bank',
    '/me/tutor-quizzes',
  ])
    await page.route(`**${path}`, (route) => route.fulfill({ json: [] }));
}

test.beforeEach(async ({ page }) => {
  await mockStudio(page);
});

test('analytics overview, keyboard navigation and responsive accessibility', async ({
  page,
}, testInfo) => {
  await page.route('**/tutor/analytics', (route) =>
    route.fulfill({ json: populated }),
  );
  await page.goto('/studio?tab=analytics');
  await expect(
    page.getByRole('heading', { name: 'Tutor analytics', exact: true }),
  ).toBeVisible();
  const metrics = page.locator('.analytics-metrics').getByRole('definition');
  await expect(page.getByRole('region', { name: 'Net revenue' })).toContainText(
    /90\.000\s₫/,
  );
  await expect(
    page.getByRole('columnheader', { name: 'Net revenue' }),
  ).toBeAttached();
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Unique students' }),
  ).toContainText('4');
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Total enrollments' }),
  ).toContainText('6');
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Completion rate' }),
  ).toContainText('40%');
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Average quiz score' }),
  ).toContainText('58%');
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Average rating' }),
  ).toContainText('2.8 / 5');
  await expect(metrics).toHaveCount(6);
  await expect(page.getByRole('table')).toContainText('hidden');
  await expect(page.getByText('hidden', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('progressbar', { name: 'JavaScript' }),
  ).toHaveAttribute('aria-valuenow', '58');
  await expect(page.locator('.analytics-reviews')).toContainText(
    'Useful examples.',
  );
  await expect(page.locator('.analytics-reviews')).not.toContainText(
    'tutor@example.test',
  );
  const analytics = page.getByRole('tab', { name: 'Analytics', exact: true });
  await analytics.focus();
  await page.keyboard.press('Home');
  await expect(
    page.getByRole('tab', { name: 'Courses', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('End');
  await expect(analytics).toBeFocused();
  await expect(analytics).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('table')).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    ),
  ).toBe(false);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await testInfo.attach('accessibility', {
    body: JSON.stringify(result.violations),
    contentType: 'application/json',
  });
  expect(result.violations).toEqual([]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.screenshot({
    path: testInfo.outputPath('tutor-analytics.png'),
    fullPage: true,
    scale: 'css',
  });
});

test('new tutor, no activity, and zero scores have truthful empty states', async ({
  page,
}) => {
  let data = structuredClone(empty);
  await page.route('**/tutor/analytics', (route) =>
    route.fulfill({ json: data }),
  );
  await page.goto('/studio?tab=analytics');
  await expect(
    page.getByRole('heading', { name: 'No courses yet' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Create your first course' }).click();
  await expect(
    page.getByRole('tab', { name: 'Courses', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  data = {
    ...structuredClone(empty),
    summary: { ...empty.summary, totalCourses: 1 },
    courses: [
      {
        ...populated.courses[0],
        enrollments: 0,
        eligibleEnrollments: 0,
        completedEnrollments: 0,
        completionRate: null,
        averageQuizScore: null,
        quizAttemptCount: 0,
        averageRating: null,
        reviewCount: 0,
        tutorRevenueVnd: 0,
      },
    ],
  };
  await page.getByRole('tab', { name: 'Analytics', exact: true }).click();
  await expect(page.getByText('No learner activity yet.')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'No quiz performance data yet' }),
  ).toBeVisible();
  await expect(
    page.getByText('No ratings yet.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Completion rate' }),
  ).toContainText('No data');
  data.summary.averageQuizScore = 0;
  data.summary.quizAttemptCount = 1;
  data.topics = [
    { topicId: 'js', name: 'JavaScript', averageScore: 0, attemptCount: 1 },
  ];
  await page.getByRole('button', { name: 'Refresh analytics' }).click();
  await expect(
    page.locator('.analytics-metric').filter({ hasText: 'Average quiz score' }),
  ).toContainText('0%');
  await expect(
    page.getByRole('progressbar', { name: 'JavaScript' }),
  ).toHaveAttribute('aria-valuenow', '0');
});

test('loading and failed analytics can recover without loading other Studio data', async ({
  page,
}) => {
  let fail = true;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const otherRequests: string[] = [];
  page.on('request', (request) => {
    if (
      [
        '/tags',
        '/courses/mine',
        '/question-bank',
        '/me/tutor-quizzes',
      ].includes(new URL(request.url()).pathname)
    )
      otherRequests.push(request.url());
  });
  await page.route('**/tutor/analytics', async (route) => {
    await gate;
    await route.fulfill(
      fail
        ? {
            status: 503,
            json: { message: 'Analytics temporarily unavailable.' },
          }
        : { json: populated },
    );
  });
  await page.goto('/studio?tab=analytics', { waitUntil: 'domcontentloaded' });
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Gathering your learning space' }),
  ).toBeVisible();
  release();
  await expect(page.getByRole('alert')).toContainText(
    'Analytics temporarily unavailable.',
  );
  fail = false;
  await page.getByRole('button', { name: 'Retry analytics' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(otherRequests).toEqual([]);
});

test('tablet, narrow phone and landscape layouts keep the page within its viewport', async ({
  page,
}) => {
  await page.route('**/tutor/analytics', (route) =>
    route.fulfill({ json: populated }),
  );
  await page.goto('/studio?tab=analytics');
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 375, height: 812 },
    { width: 851, height: 393 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByText('hidden', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      ),
    ).toBe(false);
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(result.violations).toEqual([]);
  }
});
