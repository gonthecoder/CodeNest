import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, type User, useAuth } from './auth';
import { request } from './api';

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
