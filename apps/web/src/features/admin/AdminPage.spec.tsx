import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPage } from './AdminPage';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({ useAuth: () => ({ token: 'admin-token' }) }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const tag = {
  _id: 'tag-1',
  name: 'React',
  slug: 'react',
  description: 'React fundamentals',
  active: true,
};
const report = {
  _id: 'report-1',
  targetType: 'question',
  reason: 'Spam',
  reporterId: { displayName: 'Sam' },
  context: { summary: 'Reported content' },
};

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AdminPage feedback and confirmations', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.request.mockImplementation(
      async (path: string, _token: string, init?: RequestInit) => {
        if (init) throw new Error('Service unavailable');
        if (path === '/admin/tags') return [tag];
        if (path === '/admin/reports') return [report];
        if (
          path.startsWith('/admin/users?') ||
          path.startsWith('/admin/courses?')
        )
          return {
            items: [],
            totalPlatformFeeVnd: 0,
            pagination: { page: 1, totalPages: 1, total: 0 },
          };
        return [];
      },
    );
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute('open');
    });
  });
  afterEach(cleanup);

  it('retains new-topic and edited-topic input when saving fails', async () => {
    mount();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New topic' }));
    await user.type(
      screen.getByLabelText('Name', { exact: true }),
      'TypeScript',
    );
    await user.type(
      screen.getByLabelText('Slug', { exact: true }),
      'typescript',
    );
    await user.type(
      screen.getByLabelText('Description', { exact: true }),
      'Typed interfaces',
    );
    await user.click(screen.getByRole('button', { name: 'Create topic' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Service unavailable',
    );
    expect(screen.getByLabelText('Name', { exact: true })).toHaveValue(
      'TypeScript',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Topic name'), ' updated');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByLabelText('Topic name')).toHaveValue('React updated');
  });

  it.each(['Hide content', 'Disable'])(
    'confirms %s and leaves the dialog open on request failure',
    async (action) => {
      mount();
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: action }));
      expect(mocks.request.mock.calls.some(([, , init]) => init)).toBe(false);
      const dialog = within(screen.getByRole('dialog'));
      await user.click(
        dialog.getByRole('button', {
          name: action === 'Disable' ? 'Disable topic' : action,
        }),
      );
      expect(await dialog.findByRole('alert')).toBeVisible();
      expect(screen.getByRole('dialog')).toBeVisible();
    },
  );

  it('loads independent management sections while reports are still loading', async () => {
    const normal = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation((path: string, ...args: unknown[]) =>
      path === '/admin/reports' ? new Promise(() => {}) : normal(path, ...args),
    );
    mount();
    expect(
      await screen.findByRole('heading', { name: 'User management' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Course management' }),
    ).toBeVisible();
    expect(await screen.findByText('React')).toBeVisible();
  });
});
