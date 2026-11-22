import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserManagement } from './UserManagement';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('../../../api', () => ({ request: mocks.request }));

const student = {
  _id: 'student-1',
  displayName: 'Sam Student',
  email: 'sam@example.test',
  emailVerified: true,
  role: 'student',
  requestedRole: 'student',
  tutorApproval: 'none',
  skillLevel: 'beginner',
  deactivated: false,
  createdAt: '2026-01-10T00:00:00.000Z',
};

const tutor = {
  _id: 'tutor-1',
  displayName: 'Taylor Tutor',
  email: 'taylor@example.test',
  emailVerified: true,
  role: 'student',
  requestedRole: 'tutor',
  tutorApproval: 'pending',
  skillLevel: 'advanced',
  deactivated: false,
  createdAt: '2026-02-10T00:00:00.000Z',
};

const response = (items: Array<typeof student | typeof tutor>) => ({
  items,
  pagination: { page: 1, limit: 8, total: items.length, totalPages: 1 },
});

const renderDirectory = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onTutorDecision = vi.fn().mockResolvedValue(undefined);
  const onStatusChange = vi.fn().mockResolvedValue(true);
  const onDelete = vi.fn().mockResolvedValue(true);

  render(
    <QueryClientProvider client={client}>
      <UserManagement
        token="admin-token"
        busy=""
        onTutorDecision={onTutorDecision}
        onStatusChange={onStatusChange}
        onDelete={onDelete}
      />
    </QueryClientProvider>,
  );

  return { onTutorDecision, onStatusChange, onDelete };
};

describe('UserManagement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.request.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('group=tutor') ? response([tutor]) : response([student]),
      ),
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

  it('switches between student and tutor accounts and approves a pending tutor', async () => {
    const handlers = renderDirectory();
    const user = userEvent.setup();

    expect(await screen.findByText('Sam Student')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tutors' }));
    expect(await screen.findByText('Taylor Tutor')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(handlers.onTutorDecision).toHaveBeenCalledWith(
      'tutor-1',
      'approved',
    );
  });

  it('sends the selected search and account filters to the API', async () => {
    renderDirectory();
    const user = userEvent.setup();

    await screen.findByText('Sam Student');
    await user.type(screen.getByLabelText('Search users'), 'Sam Student');
    await user.selectOptions(
      screen.getByLabelText('Account status'),
      'deactivated',
    );
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        expect.stringContaining(
          'group=student&page=1&limit=8&status=deactivated&q=Sam+Student',
        ),
        'admin-token',
      ),
    );
  });

  it('requires confirmation before deactivating an account', async () => {
    const handlers = renderDirectory();
    const user = userEvent.setup();

    await screen.findByText('Sam Student');
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));

    expect(
      screen.getByRole('heading', { name: 'Deactivate account?' }),
    ).toBeInTheDocument();
    expect(handlers.onStatusChange).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: 'Deactivate account' }),
    );
    expect(handlers.onStatusChange).toHaveBeenCalledWith(
      'student-1',
      'deactivate',
    );
  });

  it('keeps the confirmation open with retry feedback after a failed status change', async () => {
    const handlers = renderDirectory();
    handlers.onStatusChange.mockResolvedValueOnce(false);
    const user = userEvent.setup();
    await screen.findByText('Sam Student');
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    await user.click(
      screen.getByRole('button', { name: 'Deactivate account' }),
    );
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Please try again.');
    await user.click(
      screen.getByRole('button', { name: 'Deactivate account' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('deletes a user only after their email is typed to confirm', async () => {
    const handlers = renderDirectory();
    const user = userEvent.setup();
    await screen.findByText('Sam Student');
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    const confirm = screen.getByRole('button', { name: 'Delete permanently' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/to confirm/i), 'wrong@example.com');
    expect(confirm).toBeDisabled();

    await user.clear(screen.getByLabelText(/to confirm/i));
    await user.type(screen.getByLabelText(/to confirm/i), student.email);
    await user.click(confirm);
    expect(handlers.onDelete).toHaveBeenCalledWith('student-1');
  });
});
