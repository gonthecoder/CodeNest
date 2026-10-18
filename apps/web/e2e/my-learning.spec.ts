import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './auth';

for (const role of ['student', 'tutor', 'admin'] as const) {
  test(`${role} signs in to the shared My Learning home`, async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(120_000);
    const email = process.env[`E2E_${role.toUpperCase()}_EMAIL`];
    const password = process.env[`E2E_${role.toUpperCase()}_PASSWORD`];
    test.skip(!email || !password, 'Set the role E2E credentials.');
    await signIn(page, { email, password });
    await expect(
      page.getByRole('heading', { name: 'My Learning', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Learning overview' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Recent quizzes' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Assessment summary' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Recommended courses' }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    if (isMobile)
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(
      page.getByRole('link', { name: 'My learning', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Dashboard', exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Tutor studio', exact: true }),
    ).toHaveCount(role === 'tutor' ? 1 : 0);
    await expect(
      page.getByRole('link', { name: 'Admin', exact: true }),
    ).toHaveCount(role === 'admin' ? 1 : 0);
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/learning$/);
    await expect(
      page.getByRole('heading', { name: 'My Learning', exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Gathering your learning space' }),
    ).toHaveCount(0);
    const accessibility = await new AxeBuilder({ page })
      .include('main')
      .analyze();
    expect(accessibility.violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
