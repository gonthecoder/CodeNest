import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '../../types/models';
import { NotificationBell } from './NotificationBell';
import { SessionSocketProvider } from '../../components/layout/SessionSocketProvider';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  io: vi.fn(),
  disconnect: vi.fn(),
  auth: {
    token: 'access-token',
    user: { id: 'user-1', displayName: 'Learner' },
  },
  socketHandlers: new Map<string, (payload?: Notification | string) => void>(),
}));

vi.mock('../../api', () => ({
  apiUrl: () => 'http://localhost:3000',
  request: mocks.request,
}));

vi.mock('../../auth', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('socket.io-client', () => ({
  io: (...args: unknown[]) => {
    mocks.io(...args);
    return {
      on: (event: string, handler: (payload?: Notification | string) => void) => {
        mocks.socketHandlers.set(event, handler);
      },
      off: (event: string, handler: (payload?: Notification | string) => void) => {
        if (mocks.socketHandlers.get(event) === handler)
          mocks.socketHandlers.delete(event);
      },
      disconnect: mocks.disconnect,
    };
  },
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
let unreadCount = 3;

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
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SessionSocketProvider>
          <NotificationBell />
        </SessionSocketProvider>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

describe('NotificationBell', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.request.mockReset();
    mocks.io.mockClear();
    mocks.disconnect.mockClear();
    mocks.auth.token = 'access-token';
    mocks.auth.user = { id: 'user-1', displayName: 'Learner' };
    mocks.socketHandlers.clear();
    notificationItems = [item];
    unreadCount = 3;
    mocks.request.mockImplementation((path: string) => {
      if (path === '/notifications/unread-count')
        return Promise.resolve({ count: unreadCount });
      if (path.startsWith('/notifications?')) {
        const params = new URL(path, 'http://localhost').searchParams;
        const page = Number(params.get('page'));
        const items = notificationItems.filter(
          (entry) => params.get('filter') !== 'unread' || !entry.isRead,
        );
        return Promise.resolve({
          items: items.slice((page - 1) * 20, page * 20),
          page,
          total: items.length,
          pageCount: Math.max(1, Math.ceil(items.length / 20)),
        });
      }
      if (path.endsWith('/read-all')) {
        notificationItems = notificationItems.map((entry) => ({
          ...entry,
          isRead: true,
        }));
        unreadCount = 0;
      } else if (path.endsWith('/read')) {
        notificationItems = notificationItems.map((entry) => ({
          ...entry,
          isRead: entry.id === path.split('/')[2] || entry.isRead,
        }));
        unreadCount -= 1;
      }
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
    const unreadFilter = screen.getByRole('button', { name: 'Unread' });
    expect(unreadFilter).toHaveAttribute('aria-pressed', 'false');
    await user.click(unreadFilter);
    expect(unreadFilter).toHaveAttribute('aria-pressed', 'true');

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        expect.stringContaining('filter=unread'),
        'access-token',
        { signal: expect.any(AbortSignal) },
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

    await user.click(
      await screen.findByRole('button', { name: /notifications, 2 unread/i }),
    );
    await user.click(screen.getByRole('button', { name: /mark all as read/i }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/notifications/read-all',
        'access-token',
        { method: 'PATCH' },
      ),
    );
    expect(
      await screen.findByRole('button', { name: 'Notifications' }),
    ).toBeInTheDocument();
  });

  it('retries a failed fetch and falls back to an initial for a broken actor avatar', async () => {
    notificationItems = [
      {
        ...item,
        actor: { ...item.actor!, avatarUrl: 'https://example.test/broken.png' },
      },
    ];
    const request = mocks.request.getMockImplementation()!;
    let failed = true;
    mocks.request.mockImplementation((path: string) => {
      if (path.startsWith('/notifications?') && failed)
        return Promise.reject(new Error('Unavailable'));
      return request(path);
    });
    renderBell();
    await userEvent.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notifications could not be loaded.',
    );
    expect(screen.queryByText('No notifications yet.')).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(item.title);
    const avatar = document.querySelector<HTMLImageElement>(
      '.notification-avatar img',
    )!;
    fireEvent.error(avatar);
    expect(document.querySelector('.notification-avatar img')).toBeNull();
    expect(document.querySelector('.notification-avatar')).toHaveTextContent(
      'A',
    );
    failed = true;
    act(() => mocks.socketHandlers.get('connect')?.(item));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notifications could not be loaded.',
    );
    expect(screen.getByText(item.title)).toBeVisible();
  });

  it('reloads a real-time notification and the server badge', async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await screen.findByText('Alex Tutor answered your question');
    const live = { ...item, id: 'notification-2', title: 'Another answer' };
    notificationItems.unshift(live);
    unreadCount = 4;

    act(() => mocks.socketHandlers.get('notification:new')?.(live));

    expect(await screen.findByText('4')).toBeInTheDocument();
    expect(
      screen.getAllByText('Alex Tutor answered your question'),
    ).toHaveLength(2);
  });

  it('loads an estimate improvement from the server and opens My Learning', async () => {
    renderBell();
    await userEvent.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await screen.findByText(item.title);
    const title =
      'Estimated JavaScript level is now Intermediate. Low confidence.';
    notificationItems.unshift({
      ...item,
      id: 'skill-estimate',
      actor: null,
      entityType: 'system',
      entityId: undefined,
      type: 'SKILL_ESTIMATE_IMPROVED',
      title,
    });
    unreadCount = 4;
    act(() => mocks.socketHandlers.get('notifications:changed')?.());
    await screen.findByRole('button', { name: /notifications, 4 unread/i });
    expect(await screen.findByText('Skill estimate updated')).toBeVisible();
    await userEvent.click(screen.getByText(title));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/learning'),
    );
  });

  it('cancels a stale response and resets only the current owner on assessment clear', async () => {
    const { client } = renderBell();
    await userEvent.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await screen.findByText(item.title);
    const ownKey = ['skill-estimates', 'user-1'];
    const otherKey = ['skill-estimates', 'user-2'];
    client.setQueryData(ownKey, 'old evidence');
    client.setQueryData(otherKey, 'other owner');

    const respond = mocks.request.getMockImplementation();
    let staleSignal: AbortSignal | undefined;
    let resolveStale: (value: unknown) => void = () => undefined;
    mocks.request.mockImplementation((path, token, options) => {
      if (!staleSignal && path.startsWith('/notifications?')) {
        staleSignal = options.signal;
        return new Promise((resolve) => {
          resolveStale = resolve;
        });
      }
      return respond?.(path, token, options);
    });
    void client.invalidateQueries({ queryKey: ['notifications', 'user-1'] });
    await waitFor(() => expect(staleSignal).toBeDefined());
    notificationItems = [];
    unreadCount = 0;
    act(() =>
      mocks.socketHandlers.get('notifications:changed')?.('assessments-cleared'),
    );
    expect(await screen.findByText('No notifications yet.')).toBeVisible();
    expect(staleSignal?.aborted).toBe(true);
    expect(client.getQueryData(ownKey)).toBeUndefined();
    expect(client.getQueryData(otherKey)).toBe('other owner');
    await act(async () =>
      resolveStale({ items: [item], page: 1, total: 1, pageCount: 1 }),
    );
    expect(screen.queryByText(item.title)).not.toBeInTheDocument();
  });

  it.each([false, true])(
    'keeps 41 notifications distinct across three pages (multiple pages loaded: %s)',
    async (loadSecondFirst) => {
      notificationItems = Array.from({ length: 40 }, (_, index) => ({
        ...item,
        id: `notification-${index + 1}`,
        title: `Entry ${index + 1}`,
      }));
      unreadCount = 40;
      const user = userEvent.setup();
      renderBell();
      await user.click(
        await screen.findByRole('button', {
          name: /notifications, 40 unread/i,
        }),
      );
      await screen.findByText('Entry 1');
      if (loadSecondFirst) {
        await user.click(
          screen.getByRole('button', { name: 'View older notifications' }),
        );
        await screen.findByText('Entry 40');
      }
      const live = { ...item, id: 'notification-41', title: 'Entry 41' };
      notificationItems.unshift(live);
      unreadCount = 41;
      act(() => {
        mocks.socketHandlers.get('notification:new')?.(live);
        mocks.socketHandlers.get('notification:new')?.(live);
      });
      await screen.findByText('Entry 41');
      await screen.findByRole('button', { name: /notifications, 41 unread/i });
      if (!loadSecondFirst) {
        await user.click(
          screen.getByRole('button', { name: 'View older notifications' }),
        );
        await screen.findByText('Entry 39');
      }
      await user.click(
        screen.getByRole('button', { name: 'View older notifications' }),
      );
      await screen.findByText('Entry 40');
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: 'View older notifications' }),
        ).not.toBeInTheDocument(),
      );
      for (let index = 1; index <= 41; index++)
        expect(screen.getAllByText(`Entry ${index}`)).toHaveLength(1);
    },
  );

  it('refreshes unread filtering on reconnect without reconnecting for profile edits', async () => {
    const user = userEvent.setup();
    const view = renderBell();
    await user.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await screen.findByText(item.title);
    await user.click(screen.getByRole('button', { name: 'Unread' }));
    notificationItems = [{ ...item, isRead: true }];
    unreadCount = 0;
    act(() => mocks.socketHandlers.get('connect')?.(item));
    await screen.findByText("You're all caught up.");
    expect(
      screen.getByRole('button', { name: 'Notifications' }),
    ).toBeInTheDocument();
    mocks.auth.user = { ...mocks.auth.user, displayName: 'Updated profile' };
    view.rerender(
      <QueryClientProvider client={view.client}>
        <MemoryRouter>
          <SessionSocketProvider>
            <NotificationBell />
          </SessionSocketProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(mocks.io).toHaveBeenCalledTimes(1);
  });

  it('replaces the socket on token rotation and closes it on sign-out', async () => {
    const { client, rerender } = renderBell();
    const refresh = () =>
      rerender(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <SessionSocketProvider>
              <NotificationBell />
              <LocationProbe />
            </SessionSocketProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    expect(mocks.io).toHaveBeenCalledTimes(1);
    mocks.auth.token = 'rotated-token';
    refresh();
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.io).toHaveBeenLastCalledWith(
      'http://localhost:3000',
      expect.objectContaining({ auth: { token: 'rotated-token' } }),
    );
    mocks.auth.token = '';
    refresh();
    expect(mocks.disconnect).toHaveBeenCalledTimes(2);
    expect(mocks.io).toHaveBeenCalledTimes(2);
    expect(mocks.socketHandlers.size).toBe(0);
  });

  it.each(['one', 'all'])(
    'keeps cache and route intact when marking %s read fails',
    async (scope) => {
      const user = userEvent.setup();
      renderBell();
      await user.click(
        await screen.findByRole('button', { name: /notifications, 3 unread/i }),
      );
      await screen.findByText(item.title);
      mocks.request.mockRejectedValueOnce(new Error('Unavailable'));
      await user.click(
        scope === 'all'
          ? screen.getByRole('button', { name: /mark all as read/i })
          : screen.getByText(item.title),
      );
      await screen.findByText(
        scope === 'all'
          ? 'Notifications could not be updated. Please try again.'
          : 'That notification could not be updated. Please try again.',
      );
      expect(screen.getByText(item.title)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /notifications, 3 unread/i }),
      ).toBeInTheDocument();
      expect(screen.getByTestId('location')).toHaveTextContent('/');
    },
  );

  it('opens My Learning from a saved recommendation notification', async () => {
    notificationItems = [
      {
        ...item,
        type: 'AI_RECOMMENDATION',
        entityType: 'recommendation',
        title: 'Suggested courses',
      },
    ];
    renderBell();
    await userEvent.click(
      await screen.findByRole('button', { name: /notifications, 3 unread/i }),
    );
    await userEvent.click(await screen.findByText('Suggested courses'));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/learning'),
    );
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
