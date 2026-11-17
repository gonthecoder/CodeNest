import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { CourseManagement } from './CourseManagement';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('../../../api', () => ({ request: mocks.request }));

const course = {
  _id: 'course-1',
  title: 'Accessible React',
  summary: 'Build reliable interfaces with accessible React patterns.',
  description: 'A detailed course description for an administrator to review.',
  difficulty: 'intermediate',
  priceVnd: 100000,
  currency: 'VND',
  platformFeePercent: 10,
  platformFeeVnd: 10000,
  status: 'pending_review',
  submittedAt: '2026-09-12T00:00:00.000Z',
  tutorId: {
    _id: 'tutor-1',
    displayName: 'Taylor Tutor',
    email: 'taylor@example.test',
    role: 'tutor',
  },
  tagIds: [
    {
      _id: 'tag-1',
      name: 'React',
      slug: 'react',
      description: 'React development',
    },
  ],
  modules: [
    {
      _id: 'module-1',
      title: 'Foundations',
      lessons: [
        {
          _id: 'lesson-1',
          title: 'Semantic components',
          description: '',
          transcript: '',
          durationSeconds: 300,
        },
      ],
    },
  ],
} as const;

const response = {
  items: [course],
  totalPlatformFeeVnd: 25000,
  pagination: { page: 1, limit: 8, total: 1, totalPages: 1 },
};

function renderManagement(initialEntry = '/admin') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={client}>
        <CourseManagement token="admin-token" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function listCourse(overrides: Record<string, unknown>) {
  const next = { ...course, ...overrides };
  mocks.request.mockImplementation(
    (path: string, _token: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return Promise.resolve(next);
      if (path.startsWith('/admin/courses?'))
        return Promise.resolve({ ...response, items: [next] });
      return Promise.reject(new Error('Unexpected request'));
    },
  );
}

describe('CourseManagement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.request.mockImplementation(
      (path: string, _token: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') return Promise.resolve(course);
        if (path.startsWith('/admin/courses?'))
          return Promise.resolve(response);
        return Promise.reject(new Error('Unexpected request'));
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

  it('shows total and per-course fees and sends an explicit rate update', async () => {
    renderManagement();
    const user = userEvent.setup();
    expect(
      await screen.findByRole('region', { name: 'Total platform fees' }),
    ).toHaveTextContent(/25\.000\s₫/);
    const course = within(screen.getByRole('article'));
    expect(course.getByText('Course price').parentElement).toHaveTextContent(
      /100\.000\s₫/,
    );
    expect(
      course.getByText('Platform fee rate').parentElement,
    ).toHaveTextContent('10%');
    expect(course.getByText('Fees collected').parentElement).toHaveTextContent(
      /10\.000\s₫/,
    );
    await user.click(screen.getByRole('button', { name: 'Edit platform fee' }));
    const dialog = within(screen.getByRole('dialog'));
    const fee = dialog.getByRole('combobox', { name: 'Platform fee' });
    expect(fee).toHaveValue('10');
    await user.selectOptions(fee, '5');
    await user.click(dialog.getByRole('button', { name: 'Save fee' }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/admin/courses/course-1/platform-fee',
        'admin-token',
        { method: 'PATCH', body: JSON.stringify({ platformFeePercent: 5 }) },
      ),
    );
  });

  it('loads the pending queue and approves a submitted course', async () => {
    renderManagement();
    const user = userEvent.setup();

    expect(await screen.findByText('Accessible React')).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      expect.stringContaining('status=pending_review'),
      'admin-token',
    );

    await user.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/admin/courses/course-1',
        'admin-token',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ action: 'approve' }),
        }),
      ),
    );
  });

  it('opens a linked course from an admin notification', async () => {
    renderManagement('/admin?course=course-1');

    expect(await screen.findByText('Accessible React')).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      expect.stringContaining('courseId=course-1'),
      'admin-token',
    );
  });

  it('requires a reason before rejecting a course', async () => {
    renderManagement();
    const user = userEvent.setup();

    await screen.findByText('Accessible React');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const reason = screen.getByRole('textbox', { name: 'Reason' });
    await user.type(reason, 'Needs a complete transcript');
    await user.click(screen.getByRole('button', { name: 'Reject course' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/admin/courses/course-1',
        'admin-token',
        expect.objectContaining({
          body: JSON.stringify({
            action: 'reject',
            note: 'Needs a complete transcript',
          }),
        }),
      ),
    );
  });

  it('preserves the moderation reason and shows failures inside the open dialog', async () => {
    renderManagement();
    const user = userEvent.setup();
    await screen.findByText('Accessible React');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(
      dialog.getByRole('textbox', { name: 'Reason' }),
      'Needs a complete transcript',
    );
    mocks.request.mockRejectedValueOnce(new Error('Moderation unavailable'));
    await user.click(dialog.getByRole('button', { name: 'Reject course' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Moderation unavailable',
    );
    expect(dialog.getByRole('textbox', { name: 'Reason' })).toHaveValue(
      'Needs a complete transcript',
    );
    expect(dialog.getByRole('button', { name: 'Reject course' })).toBeEnabled();
  });

  it.each([
    { ticked: false, revokeAccess: false },
    { ticked: true, revokeAccess: true },
  ])(
    'hides a published course with revokeAccess=$revokeAccess',
    async ({ ticked, revokeAccess }) => {
      listCourse({ status: 'published' });
      renderManagement();
      const user = userEvent.setup();
      await screen.findByText('Accessible React');
      await user.click(screen.getByRole('button', { name: 'Hide course' }));
      const dialog = within(screen.getByRole('dialog'));
      if (ticked)
        await user.click(
          dialog.getByRole('checkbox', { name: /end access for learners/i }),
        );
      await user.type(
        dialog.getByRole('textbox', { name: 'Reason' }),
        'Policy issue',
      );
      await user.click(dialog.getByRole('button', { name: 'Hide course' }));

      await waitFor(() =>
        expect(mocks.request).toHaveBeenCalledWith(
          '/admin/courses/course-1',
          'admin-token',
          expect.objectContaining({
            body: JSON.stringify({
              action: 'hide',
              note: 'Policy issue',
              revokeAccess,
            }),
          }),
        ),
      );
    },
  );

  it('revokes learner access for an already hidden course', async () => {
    listCourse({ status: 'hidden' });
    renderManagement();
    const user = userEvent.setup();
    await screen.findByText('Accessible React');
    await user.click(
      screen.getByRole('button', { name: 'Revoke learner access' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByRole('checkbox')).not.toBeInTheDocument();
    await user.type(
      dialog.getByRole('textbox', { name: 'Reason' }),
      'Confirmed violation',
    );
    await user.click(dialog.getByRole('button', { name: 'Revoke access' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/admin/courses/course-1',
        'admin-token',
        expect.objectContaining({
          body: JSON.stringify({
            action: 'hide',
            note: 'Confirmed violation',
            revokeAccess: true,
          }),
        }),
      ),
    );
  });

  it('labels a course whose learner access is revoked and offers no second revoke', async () => {
    listCourse({ status: 'hidden', accessRevoked: true });
    renderManagement();
    await screen.findByText('Accessible React');

    expect(screen.getByText('Learner access revoked')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Revoke learner access' }),
    ).not.toBeInTheDocument();
  });
});
