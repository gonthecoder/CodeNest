import { expect, type APIRequestContext, type Page } from '@playwright/test';

type Account = { email?: string; password?: string };

async function retryThrottledLogin<
  T extends {
    status(): number;
    headers(): Record<string, string>;
    ok(): boolean;
  },
>(submit: () => Promise<T>) {
  let response = await submit();
  if (response.status() === 429) {
    // Auth journeys share an IP; respect the server's existing login limit.
    const seconds = Number(response.headers()['retry-after'] || 60);
    expect(Number.isFinite(seconds) && seconds > 0 && seconds <= 60).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 250));
    response = await submit();
  }
  expect(response.ok()).toBe(true);
  return response;
}

export async function signIn(page: Page, account: Account) {
  if (!account.email || !account.password)
    throw new Error('Missing E2E credentials.');
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await retryThrottledLogin(async () => {
    const response = page.waitForResponse(
      (item) =>
        item.url().endsWith('/auth/login') &&
        item.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Sign in' }).click();
    return response;
  });
  await expect(page).toHaveURL(/\/learning$/);
}

export const loginRequest = (
  request: APIRequestContext,
  api: string,
  account: Account,
) =>
  retryThrottledLogin(() =>
    request.post(`${api}/auth/login`, { data: account }),
  );
