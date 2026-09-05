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
      <button onClick={() => setSession('next-token', nextUser)}>switch</button>
    </>
  );
}

describe('AuthProvider session isolation', () => {
  const mockedRequest = vi.mocked(request);

  beforeEach(() => {
    vi.clearAllMocks();
    mockedRequest.mockResolvedValue({ accessToken: 'token', user: firstUser });
  });

  afterEach(cleanup);

  it('deduplicates the StrictMode startup refresh', async () => {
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
    expect(mockedRequest).toHaveBeenCalledTimes(1);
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
});
