import { expect, test, type Page } from '@playwright/test';

const credentials = {
  student: {
    email: process.env.E2E_STUDENT_EMAIL,
    password: process.env.E2E_STUDENT_PASSWORD,
  },
  tutor: {
    email: process.env.E2E_TUTOR_EMAIL,
    password: process.env.E2E_TUTOR_PASSWORD,
  },
  admin: {
    email: process.env.E2E_ADMIN_EMAIL,
    password: process.env.E2E_ADMIN_PASSWORD,
  },
};

const signIn = async (page: Page, role: keyof typeof credentials) => {
  const account = credentials[role];
  if (!account.email || !account.password)
    throw new Error(`Missing ${role} E2E credentials.`);
  await page.goto('/login');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
};

test.describe('role navigation', () => {
  test.beforeEach(async ({ isMobile }) => {
    test.skip(
      isMobile,
      'Authenticated role journeys run once on desktop Chromium.',
    );
  });
  test.skip(
    !credentials.student.email ||
      !credentials.tutor.email ||
      !credentials.admin.email,
    'Set all E2E role credentials to run authenticated journeys.',
  );

  test('student can enrol in a seeded free course', async ({ page }) => {
    await signIn(page, 'student');
    await page.getByRole('link', { name: 'Course catalogue' }).click();
    const freeCourse = page
      .locator('.course-card')
      .filter({ hasText: 'Free' })
      .first();
    await expect(freeCourse).toBeVisible();
    await freeCourse.click();
    const enrol = page.getByRole('button', { name: 'Enrol free' });
    const continueLearning = page.getByRole('link', {
      name: /^(Start learning|Continue learning|Review course)/,
    });
    await expect(continueLearning.or(enrol)).toBeVisible();
    if (await enrol.isVisible()) {
      const responsePromise = page.waitForResponse(
        (response) =>
          response.url().includes('/enrol') &&
          response.request().method() === 'POST',
      );
      await enrol.click();
      expect((await responsePromise).ok()).toBe(true);
    }
    await expect(continueLearning).toBeVisible();
    await expect(continueLearning).toHaveAttribute(
      'href',
      /^\/courses\/[a-f\d]{24}\/learn(?:\?lesson=[a-f\d]{24})?$/i,
    );
    await continueLearning.click();
    await expect(
      page
        .getByRole('heading', { name: 'Learning space' })
        .or(page.locator('.page-heading').getByText('Learning space')),
    ).toBeVisible();
    const markComplete = page.getByRole('button', {
      name: 'Mark as completed',
    });
    const markIncomplete = page.getByRole('button', {
      name: 'Mark as incomplete',
    });
    await expect(markComplete.or(markIncomplete)).toBeVisible();
    if (await markComplete.isVisible()) {
      const progressResponse = page.waitForResponse(
        (response) =>
          response.url().includes('/progress') &&
          response.request().method() === 'PATCH',
      );
      await markComplete.click();
      expect((await progressResponse).ok()).toBe(true);
      await expect(markIncomplete).toBeVisible();
    }
    await page.reload();
    await expect(markIncomplete).toBeVisible();
  });

  test('tutor can open Studio but not Admin', async ({ page }) => {
    await signIn(page, 'tutor');
    await page.goto('/studio');
    await expect(
      page.getByRole('heading', { name: /Build learning material/ }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  });

  test('admin can moderate but cannot open Tutor Studio', async ({ page }) => {
    await signIn(page, 'admin');
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', { name: 'Keep CodeNest supportive and safe' }),
    ).toBeVisible();
    await page.goto('/studio');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('question and answer vote selections survive reload', async ({
    page,
    request,
  }) => {
    const api = process.env.VITE_API_URL || 'http://localhost:3000';
    const login = await request.post(`${api}/auth/login`, {
      data: credentials.tutor,
    });
    expect(login.ok()).toBe(true);
    const session = await login.json();
    const headers = { Authorization: `Bearer ${session.accessToken}` };
    const tagsResponse = await request.get(`${api}/tags`);
    expect(tagsResponse.ok()).toBe(true);
    const tags = await tagsResponse.json();
    const questionResponse = await request.post(`${api}/questions`, {
      headers,
      data: {
        title: `Vote reload regression ${Date.now()}`,
        body: 'Disposable E2E fixture for restoring personal vote selection.',
        tagIds: [tags[0]._id],
      },
    });
    expect(questionResponse.ok()).toBe(true);
    const question = await questionResponse.json();
    let answerId: string | undefined;
    try {
      const answerResponse = await request.post(
        `${api}/questions/${question._id}/answers`,
        {
          headers,
          data: {
            body: 'Reload must restore the vote stored for this account.',
          },
        },
      );
      expect(answerResponse.ok()).toBe(true);
      answerId = (await answerResponse.json())._id;
      await signIn(page, 'student');
      await page.goto(`/questions/${question._id}`);
      await expect(
        page.getByRole('button', { name: 'Sign out' }),
      ).toBeVisible();
      const upvote = page
        .getByRole('button', { name: 'Upvote', exact: true })
        .nth(0);
      const downvote = page
        .getByRole('button', { name: 'Downvote', exact: true })
        .nth(1);
      const voteResponse = (target: string) =>
        page.waitForResponse(
          (response) =>
            response.url().endsWith(`/${target}/vote`) &&
            response.request().method() === 'POST',
        );
      const questionVote = voteResponse(question._id);
      await upvote.click();
      expect((await questionVote).ok()).toBe(true);
      await expect(upvote).toHaveAttribute('aria-pressed', 'true');
      const answerVote = voteResponse(answerId!);
      await downvote.click();
      expect((await answerVote).ok()).toBe(true);
      await expect(downvote).toHaveAttribute('aria-pressed', 'true');
      await page.reload();
      await expect(upvote).toHaveAttribute('aria-pressed', 'true');
      await expect(downvote).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByLabel('1 votes', { exact: true })).toBeVisible();
      await expect(page.getByLabel('-1 votes', { exact: true })).toBeVisible();
      const removeVote = voteResponse(question._id);
      await upvote.click();
      expect((await removeVote).ok()).toBe(true);
      await expect(upvote).toHaveAttribute('aria-pressed', 'false');
      await page.reload();
      await expect(
        page.getByRole('button', { name: 'Sign out' }),
      ).toBeVisible();
      await expect(upvote).toBeEnabled();
      await expect(upvote).toHaveAttribute('aria-pressed', 'false');
      await expect(downvote).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByLabel('0 votes', { exact: true })).toBeVisible();
    } finally {
      if (answerId) {
        const removed = await request.delete(`${api}/answers/${answerId}`, {
          headers,
        });
        expect(removed.ok()).toBe(true);
      }
      const removed = await request.delete(`${api}/questions/${question._id}`, {
        headers,
      });
      expect(removed.ok()).toBe(true);
    }
  });
});
