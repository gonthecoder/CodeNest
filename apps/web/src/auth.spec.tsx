import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, type User, useAuth } from './auth';
import { request } from './api';
import {
  readComprehensiveDraft,
  saveComprehensiveDraft,
} from './features/assessment/comprehensive-draft';

vi.mock('./api', () => ({ request: vi.fn() }));

const firstUser: User = {
  id: 'user-1',
  displayName: 'First User',
  email: 'first@example.com',
  emailVerified: true,
  role: 'tutor',
  requestedRole: 'tutor',
  tutorApproval: 'approved',
  followedTags: [],
  skillLevel: 'beginner',
  shortBio: '',
  institution: '',
  fieldOfStudy: '',
  areasOfExpertise: [],
  hasAvatar: false,
};

function SessionProbe({ nextUser }: { nextUser: User }) {
  const { user, setSession } = useAuth();
  return (
    <>
      <span>{user?.displayName || 'loading'}</span>
      <span data-testid="avatar-url">{user?.avatarUrl || 'no-avatar'}</span>
      <button onClick={() => setSession('next-token', nextUser)}>switch</button>
    </>
  );
}

function RefreshProbe() {
  const { user, refresh } = useAuth();
  return (
    <>
      <span>{user?.displayName || 'signed-out'}</span>
      <button onClick={() => refresh().catch(() => undefined)}>refresh</button>
    </>
  );
}

function ProfileSessionProbe({ nextUser }: { nextUser: User }) {
  const {
    user,
    token,
    refresh,
    setSession,
    signOut,
    updateProfile,
    clearLearningData,
  } = useAuth();
  return (
    <>
      <span>
        {user ? `${user.displayName}: ${user.skillLevel}` : 'signed-out'}
      </span>
      <button onClick={() => void updateProfile({ skillLevel: 'advanced' })}>
        save level
      </button>
      <button onClick={() => setSession('next-token', nextUser)}>switch</button>
      <button onClick={() => void signOut()}>sign out</button>
      <button onClick={() => void refresh()}>refresh</button>
      <button onClick={() => void clearLearningData('all')}>
        clear all data
      </button>
      <span>{token}</span>
      <p>Goal: {user?.learningGoal || 'empty'}</p>
      <p>Subjects: {user?.followedTags.join(',') || 'empty'}</p>
    </>
  );
}

describe('AuthProvider session isolation', () => {
  const mockedRequest = vi.mocked(request);

  beforeEach(() => {
    vi.clearAllMocks();
    mockedRequest.mockImplementation(async (path) => {
      if (path === '/auth/refresh')
        return { accessToken: 'token', user: firstUser };
      if (path === '/me') return firstUser;
      throw new Error(`Unexpected request: ${path}`);
    });
  });

  afterEach(cleanup);

  it('deduplicates the StrictMode startup refresh and hydrates the profile once', async () => {
    const client = new QueryClient();
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <SessionProbe nextUser={firstUser} />
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await screen.findByText('First User');
    expect(mockedRequest).toHaveBeenCalledTimes(2);
    expect(mockedRequest).toHaveBeenCalledWith('/auth/refresh', null, {
      method: 'POST',
    });
    expect(mockedRequest).toHaveBeenCalledWith('/me', 'token');
  });

  it('restores the signed avatar URL after a startup refresh', async () => {
    const client = new QueryClient();
    const hydratedUser = {
      ...firstUser,
      hasAvatar: true,
      avatarUrl: 'https://r2.example/avatar.jpg',
    };
    mockedRequest.mockImplementation(async (path) => {
      if (path === '/auth/refresh')
        return {
          accessToken: 'token',
          user: { ...hydratedUser, avatarUrl: undefined },
        };
      if (path === '/me') return hydratedUser;
      throw new Error(`Unexpected request: ${path}`);
    });

    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <SessionProbe nextUser={firstUser} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('avatar-url').textContent).toBe(
        'https://r2.example/avatar.jpg',
      ),
    );
  });

  it('clears user-specific query data when account or role changes', async () => {
    const client = new QueryClient();
    const nextUser = {
      ...firstUser,
      id: 'user-2',
      displayName: 'Second User',
      role: 'student' as const,
      requestedRole: 'student' as const,
    };
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <SessionProbe nextUser={nextUser} />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('First User');
    client.setQueryData(['profile-overview'], { private: true });

    await userEvent.click(screen.getByRole('button', { name: 'switch' }));

    await waitFor(() => expect(screen.getByText('Second User')).toBeTruthy());
    expect(client.getQueryData(['profile-overview'])).toBeUndefined();
  });

  it.each(['switch', 'sign out'] as const)('discards the assessment draft on %s', async (action) => {
    const client = new QueryClient();
    const nextUser = { ...firstUser, id: 'user-2', displayName: 'Second User' };
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <ProfileSessionProbe nextUser={nextUser} />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('First User: beginner');
    saveComprehensiveDraft({ ownerId: firstUser.id, attemptId: 'attempt-1', position: 0, answers: { q1: 1 } });
    await userEvent.click(screen.getByRole('button', { name: action }));
    await screen.findByText(action === 'switch' ? 'Second User: beginner' : 'signed-out');
    expect(readComprehensiveDraft(firstUser.id, 'attempt-1', [{ id: 'q1', options: ['One', 'Two'] }]).answers).toEqual({});
  });

  it('clears the session when refresh is rejected with 401', async () => {
    const client = new QueryClient();
    let refreshCount = 0;
    mockedRequest.mockImplementation(async (path) => {
      if (path === '/auth/refresh') {
        refreshCount += 1;
        if (refreshCount === 1)
          return { accessToken: 'token', user: firstUser };
        throw Object.assign(new Error('invalid refresh'), {
          status: 401,
          code: 'REFRESH_SESSION_INVALID',
        });
      }
      if (path === '/me') return firstUser;
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RefreshProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('First User');

    await userEvent.click(screen.getByRole('button', { name: 'refresh' }));

    await screen.findByText('signed-out');
  });

  it.each(['same session', 'switch', 'sign out'] as const)(
    'applies a pending profile response only to the session that saved it (%s)',
    async (action) => {
      let finish!: (user: User) => void;
      const pending = new Promise<User>((resolve) => {
        finish = resolve;
      });
      mockedRequest.mockImplementation(async (path, _token, init) => {
        if (path === '/me')
          return init?.method === 'PATCH' ? pending : firstUser;
        if (path === '/auth/refresh')
          return { accessToken: 'token', user: firstUser };
        if (path === '/auth/logout') return {};
        throw new Error(`Unexpected request: ${path}`);
      });
      const nextUser = {
        ...firstUser,
        id: 'user-2',
        displayName: 'Second User',
      };
      const client = new QueryClient();
      render(
        <QueryClientProvider client={client}>
          <AuthProvider>
            <ProfileSessionProbe nextUser={nextUser} />
          </AuthProvider>
        </QueryClientProvider>,
      );
      await screen.findByText('First User: beginner');
      await userEvent.click(screen.getByRole('button', { name: 'save level' }));
      expect(mockedRequest).toHaveBeenCalledWith('/me', 'token', {
        method: 'PATCH',
        body: JSON.stringify({ skillLevel: 'advanced' }),
      });
      if (action !== 'same session')
        await userEvent.click(screen.getByRole('button', { name: action }));
      const key = [
        'recommendations',
        action === 'switch' ? nextUser.id : firstUser.id,
      ];
      const currentCache = { items: [] };
      if (action !== 'sign out') client.setQueryData(key, currentCache);
      await act(async () => finish({ ...firstUser, skillLevel: 'advanced' }));
      const expected = {
        'same session': 'First User: advanced',
        switch: 'Second User: beginner',
        'sign out': 'signed-out',
      }[action];
      expect(screen.getByText(expected)).toBeVisible();
      expect(client.getQueryData(key)).toEqual(
        action === 'sign out' ? undefined : currentCache,
      );
    },
  );

  it('keeps a saved level when an overlapping refresh returns an older profile', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <ProfileSessionProbe nextUser={firstUser} />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('First User: beginner');
    let finishRefresh!: (user: User) => void;
    const delayedProfile = new Promise<User>((resolve) => {
      finishRefresh = resolve;
    });
    mockedRequest.mockImplementation(async (path, _token, init) => {
      if (path === '/auth/refresh')
        return { accessToken: 'renewed-token', user: firstUser };
      if (path === '/me' && init?.method === 'PATCH')
        return { ...firstUser, skillLevel: 'advanced' };
      return delayedProfile;
    });
    await userEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() =>
      expect(mockedRequest).toHaveBeenCalledWith('/me', 'renewed-token'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'save level' }));
    await screen.findByText('First User: advanced');
    await act(async () => finishRefresh(firstUser));
    expect(await screen.findByText('renewed-token')).toBeVisible();
    expect(screen.getByText('First User: advanced')).toBeVisible();
  });

  it.each(['stay', 'switch', 'sign out'] as const)(
    'applies an in-flight clear only to its original login session (%s)',
    async (action) => {
      const current = {
        ...firstUser,
        learningGoal: 'Original goal',
        followedTags: ['original-tag'],
      };
      const next = {
        ...current,
        id: 'user-2',
        displayName: 'Second User',
        learningGoal: 'Other goal',
        followedTags: ['other-tag'],
      };
      let finish!: (value: { message: string }) => void;
      const pending = new Promise<{ message: string }>((resolve) => {
        finish = resolve;
      });
      mockedRequest.mockImplementation(async (path) => {
        if (path === '/auth/refresh')
          return { accessToken: 'token', user: current };
        if (path === '/me') return current;
        if (path === '/me/learning-data/all') return pending;
        if (path === '/auth/logout') return {};
        throw new Error(`Unexpected request: ${path}`);
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider>
            <ProfileSessionProbe nextUser={next} />
          </AuthProvider>
        </QueryClientProvider>,
      );
      await screen.findByText('Goal: Original goal');
      await userEvent.click(
        screen.getByRole('button', { name: 'clear all data' }),
      );
      expect(mockedRequest).toHaveBeenCalledWith(
        '/me/learning-data/all',
        'token',
        { method: 'DELETE' },
      );
      if (action !== 'stay')
        await userEvent.click(screen.getByRole('button', { name: action }));
      await act(async () => finish({ message: 'Cleared' }));
      const expected = {
        stay: ['First User: beginner', 'Goal: empty', 'Subjects: empty'],
        switch: [
          'Second User: beginner',
          'Goal: Other goal',
          'Subjects: other-tag',
        ],
        'sign out': ['signed-out', 'Goal: empty', 'Subjects: empty'],
      }[action];
      for (const text of expected) expect(screen.getByText(text)).toBeVisible();
    },
  );

  it('keeps the current session during a transient refresh failure', async () => {
    const client = new QueryClient();
    let refreshCount = 0;
    mockedRequest.mockImplementation(async (path) => {
      if (path === '/auth/refresh') {
        refreshCount += 1;
        if (refreshCount === 1)
          return { accessToken: 'token', user: firstUser };
        throw Object.assign(new Error('service unavailable'), {
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
        });
      }
      if (path === '/me') return firstUser;
      throw new Error(`Unexpected request: ${path}`);
    });
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RefreshProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('First User');

    await userEvent.click(screen.getByRole('button', { name: 'refresh' }));

    await waitFor(() => expect(refreshCount).toBe(2));
    expect(screen.getByText('First User')).toBeTruthy();
  });
});
