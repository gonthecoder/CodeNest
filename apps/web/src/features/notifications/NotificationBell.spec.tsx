import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '../../types/models';
import { NotificationBell } from './NotificationBell';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  socketHandlers: new Map<string, (payload: Notification) => void>(),
}));

vi.mock('../../api', () => ({
  apiUrl: () => 'http://localhost:3000',
  request: mocks.request,
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'access-token',
    user: { id: 'user-1', displayName: 'Learner' },
  }),
}));

vi.mock('socket.io-client', () => ({
  io: () => ({
    on: (event: string, handler: (payload: Notification) => void) => {
      mocks.socketHandlers.set(event, handler);
    },
    disconnect: vi.fn(),
  }),
}));

const item: Notification = {
  id: 'notification-1',
  recipientId: 'user-1',
  actor: { id: 'actor-1', displayName: 'Alex Tutor' },
  type: 'QUESTION_ANSWERED',
  title: 'New answer to your question',
  entityType: 'question',
  entityId: 'question-1',
  metadata: {},
  isRead: false,
  createdAt: new Date().toISOString(),
  isAvailable: true,
};

let notificationItems: Notification[] = [item];

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}

function renderBell() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NotificationBell />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('NotificationBell', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.request.mockReset();
    mocks.socketHandlers.clear();
    notificationItems = [item];
    mocks.request.mockImplementation((path: string) => {
      if (path === '/notifications/unread-count')
        return Promise.resolve({ count: 3 });
      if (path.startsWith('/notifications?'))
        return Promise.resolve({
          items: notificationItems,
          page: 1,
          total: notificationItems.length,
          pageCount: 1,
        });
      return Promise.resolve({});
    });
  });

  it('shows the unread badge and filters without reloading the page', async () => {
    const user = userEvent.setup();
    renderBell();
    expect(await screen.findByText('3')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /notifications, 3 unread/i }),
    );
    expect(
      await screen.findByText('Alex Tutor answered your question'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Unread' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        expect.stringContaining('filter=unread'),
        'access-token',
      ),
    );
  });

  it('marks one and all notifications as read', async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await user.click(
      await screen.findByText('Alex Tutor answered your question'),
    );
    expect(mocks.request).toHaveBeenCalledWith(
      '/notifications/notification-1/read',
      'access-token',
      { method: 'PATCH' },
    );

    await user.click(screen.getByRole('button', { name: /notifications/i }));
    await user.click(screen.getByRole('button', { name: /mark all as read/i }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/notifications/read-all',
        'access-token',
        { method: 'PATCH' },
      ),
    );
  });

  it('prepends a real-time notification and updates the badge', async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await screen.findByText('Alex Tutor answered your question');
    const live = { ...item, id: 'notification-2', title: 'Another answer' };

    act(() => mocks.socketHandlers.get('notification:new')?.(live));

    expect(await screen.findByText('4')).toBeInTheDocument();
    expect(
      screen.getAllByText('Alex Tutor answered your question'),
    ).toHaveLength(2);
  });

  it('shows review feedback and opens the reviewed course in Tutor Studio', async () => {
    const user = userEvent.setup();
    notificationItems = [
      {
        ...item,
        id: 'course-decision-1',
        actor: { id: 'admin-1', displayName: 'CodeNest Admin' },
        type: 'COURSE_REJECTED',
        title: 'Your course needs changes',
        entityType: 'course',
        entityId: 'course-42',
        entityLabel: 'Accessible React',
        metadata: { reviewNote: 'Add captions to the lesson video.' },
      },
    ];
    renderBell();

    await user.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    expect(await screen.findByText('Your course needs changes')).toBeVisible();
    expect(
      screen.getByText('Accessible React — Add captions to the lesson video.'),
    ).toBeVisible();

    await user.click(screen.getByText('Your course needs changes'));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/studio?course=course-42',
      ),
    );
  });
});
