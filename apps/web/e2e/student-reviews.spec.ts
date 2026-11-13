import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { loginRequest, signIn } from './auth';

const courseId = process.env.E2E_REVIEW_COURSE_ID;
const account = {
  email: process.env.E2E_STUDENT_EMAIL,
  password: process.env.E2E_STUDENT_PASSWORD,
};
const api = process.env.VITE_API_URL || 'http://localhost:3000';

test.describe('student ratings and reviews', () => {
  test.skip(
    !courseId,
    'Set E2E_REVIEW_COURSE_ID to a published disposable course with at least 11 other learner reviews.',
  );

  test('public reviews sort, paginate and remain accessible on desktop and mobile', async ({
    page,
  }) => {
    await page.goto(`/courses/${courseId}`);
    const section = page.getByRole('region', {
      name: 'Student Ratings & Reviews',
    });
    await expect(section.locator('.student-review-card')).toHaveCount(10);
    await expect(section.getByRole('button', { name: 'Next' })).toBeEnabled();
    await section.getByRole('button', { name: 'Next' }).click();
    await expect(section.getByText(/Page 2 of/)).toBeVisible();
    await section.getByLabel('Sort reviews').selectOption('highest');
    await expect(section.getByText(/Page 1 of/)).toBeVisible();
    await expect(
      section
        .locator('.student-review-card')
        .first()
        .getByText('5 out of 5 stars'),
    ).toBeVisible();
    await section.getByLabel('Sort reviews').selectOption('lowest');
    await expect(
      section
        .locator('.student-review-card')
        .first()
        .getByText('1 out of 5 stars'),
    ).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include('main').analyze()).violations,
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('learner creates, edits after reset, confirms deletion and recreates a rating', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    test.skip(
      !account.email || !account.password,
      'Set disposable student credentials.',
    );
    const login = await loginRequest(request, api, account);
    const session = await login.json();
    const headers = { Authorization: `Bearer ${session.accessToken}` };
    const initial = await request.get(
      `${api}/courses/${courseId}/student-reviews/me`,
      { headers },
    );
    expect((await initial.json()).review).toBeNull();
    try {
      await signIn(page, account);
      await page.goto(`/courses/${courseId}/learn`);
      await expect(
        page.getByRole('checkbox', { name: 'Lesson completed' }),
      ).toBeVisible();
      await page.goto(`/courses/${courseId}`);
      const section = page.getByRole('region', {
        name: 'Student Ratings & Reviews',
      });
      const own = section.locator('.student-review-own');
      await expect(
        own.getByRole('button', { name: 'Submit review' }),
      ).toBeVisible();
      await own.locator('.student-rating-input label').nth(4).click();
      await own
        .getByLabel('Your review (optional)')
        .fill('The practical examples helped me learn.');
      await own.getByRole('button', { name: 'Submit review' }).click();
      await expect(
        own.getByRole('button', { name: 'Edit your review' }),
      ).toBeVisible();
      await expect(own.getByText('5 out of 5 stars')).toBeVisible();
      expect(
        (
          await request.post(`${api}/courses/${courseId}/student-reviews`, {
            headers,
            data: { rating: 5 },
          })
        ).status(),
      ).toBe(409);

      expect(
        (
          await request.delete(`${api}/me/learning-data/progress`, { headers })
        ).ok(),
      ).toBe(true);
      await page.reload();
      await own.getByRole('button', { name: 'Edit your review' }).click();
      const firstStar = own.getByRole('radio', { name: '1 star', exact: true });
      await firstStar.focus();
      await firstStar.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(
        own.getByRole('radio', { name: '3 stars', exact: true }),
      ).toBeChecked();
      await own.getByRole('button', { name: 'Save review' }).click();
      await expect(own.getByText('3 out of 5 stars')).toBeVisible();

      await own.getByRole('button', { name: 'Delete your review' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete your review?' });
      await expect(dialog).toBeVisible();
      expect(
        (await new AxeBuilder({ page }).include('dialog').analyze()).violations,
      ).toEqual([]);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(own.getByText('3 out of 5 stars')).toBeVisible();
      await own.getByRole('button', { name: 'Delete your review' }).click();
      await dialog
        .getByRole('button', { name: 'Delete review', exact: true })
        .click();
      await expect(
        own.getByText('Start learning this course before sharing a review.'),
      ).toBeVisible();

      await page.goto(`/courses/${courseId}/learn`);
      await expect(
        page.getByRole('checkbox', { name: 'Lesson completed' }),
      ).toBeVisible();
      await page.goto(`/courses/${courseId}`);
      await own.locator('.student-rating-input label').nth(3).click();
      await own.getByRole('button', { name: 'Submit review' }).click();
      await expect(own.getByText('4 out of 5 stars')).toBeVisible();
      expect(
        (await new AxeBuilder({ page }).include('main').analyze()).violations,
      ).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await own.getByRole('button', { name: 'Delete your review' }).click();
      await dialog
        .getByRole('button', { name: 'Delete review', exact: true })
        .click();
      await expect(
        own.getByRole('button', { name: 'Submit review' }),
      ).toBeVisible();
    } finally {
      const cleanup = await request.delete(
        `${api}/courses/${courseId}/student-reviews/me`,
        { headers },
      );
      expect([200, 404]).toContain(cleanup.status());
    }
  });
});
