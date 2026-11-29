import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import { MemoryRouter } from 'react-router-dom';
import { ProfilePage } from './ProfilePage';

vi.mock('../../api', () => ({ request: vi.fn() }));
vi.mock('../../auth', () => ({ useAuth: vi.fn() }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('../../components/ui/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));

const user: User = {
  id: 'user-1',
  displayName: 'Student',
  email: 'student@example.test',
  emailVerified: true,
  role: 'student',
  requestedRole: 'student',
  tutorApproval: 'none',
  followedTags: [],
  skillLevel: 'beginner',
  shortBio: '',
  institution: '',
  fieldOfStudy: '',
  areasOfExpertise: [],
  hasAvatar: true,
  avatarUrl: 'https://r2.example/avatar.jpg',
};

describe('ProfileAvatarRemoval', () => {
  const mockedRequest = vi.mocked(request);
  const mockedUseAuth = vi.mocked(useAuth);
  const setSession = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockedRequest.mockReset();
    mockedRequest.mockImplementation(async (path) =>
      path === '/tags' ? [] : null,
    );
    mockedUseAuth.mockReturnValue({
      user,
      token: 'token',
      loading: false,
      signIn: vi.fn(),
      register: vi.fn(),
      signOut: vi.fn(),
      setSession,
      captureSession: () => () => true,
      updateProfile: vi.fn(),
      clearLearningData: vi.fn(),
      refresh: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    document.body.innerHTML = '';
  });

  const renderRemoval = () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ProfilePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return { client, invalidate };
  };

  it('locks removal while uploading and upload while removing', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    let finishUpload!: (value: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishUpload = resolve;
        }),
    );
    let finishRemoval!: (value: unknown) => void;
    mockedRequest.mockImplementation(async (path) => {
      if (path === '/tags') return [];
      if (path === '/me/avatar/upload-url')
        return { uploadUrl: 'https://r2.example/upload', uploadId: 'upload-1' };
      if (path === '/me/avatar/confirm') return user;
      if (path === '/me/avatar')
        return new Promise((resolve) => {
          finishRemoval = resolve;
        });
      return null;
    });
    renderRemoval();
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    await userEvent.upload(
      input,
      new File(['photo'], 'photo.png', { type: 'image/png' }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(
      screen.getByRole('button', { name: 'Upload in progress…' }),
    ).toBeDisabled();
    finishUpload({ ok: true } as Response);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Remove photo' }),
      ).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Remove photo' })[1],
    );
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeDisabled();
    finishRemoval({ ...user, hasAvatar: false });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Change photo' }),
      ).toBeEnabled(),
    );
    fetchMock.mockRestore();
  });

  it('does not show removal without an avatar', () => {
    mockedUseAuth.mockReturnValue({
      ...mockedUseAuth(),
      user: { ...user, hasAvatar: false },
    });
    renderRemoval();
    expect(
      screen.queryByRole('button', { name: 'Remove photo' }),
    ).not.toBeInTheDocument();
  });

  it('cancels without deleting and permits retry after failure', async () => {
    renderRemoval();
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockedRequest).not.toHaveBeenCalledWith('/me/avatar', 'token', {
      method: 'DELETE',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    mockedRequest.mockRejectedValueOnce(new Error('Storage unavailable'));
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Remove photo' })[1],
    );
    expect(await screen.findByText('Storage unavailable')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeEnabled();
    expect(setSession).not.toHaveBeenCalled();
    mockedRequest.mockResolvedValueOnce({ ...user, hasAvatar: false });
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Remove photo' })[1],
    );
    await waitFor(() => expect(setSession).toHaveBeenCalled());
  });

  it('removes the avatar and invalidates the cached public profile', async () => {
    const updated = { ...user, hasAvatar: false, avatarUrl: null };
    mockedRequest.mockImplementation(async (path) =>
      path === '/tags' ? [] : path === '/me/avatar' ? updated : null,
    );
    const { invalidate } = renderRemoval();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove photo' }),
    );
    const buttons = screen.getAllByRole('button', { name: 'Remove photo' });
    await userEvent.click(buttons[buttons.length - 1]);

    await waitFor(() =>
      expect(setSession).toHaveBeenCalledWith('token', updated),
    );
    expect(mockedRequest).toHaveBeenCalledWith('/me/avatar', 'token', {
      method: 'DELETE',
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['public-profile', 'user-1'],
    });
  });
});
