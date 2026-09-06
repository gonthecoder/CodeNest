import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import { ProfileAvatarRemoval } from './ProfileAvatarRemoval';

vi.mock('../../api', () => ({ request: vi.fn() }));
vi.mock('../../auth', () => ({ useAuth: vi.fn() }));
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
    document.body.innerHTML = `
      <div class="profile-masthead-actions">
        <button class="button secondary" type="button">Change photo</button>
      </div>
      <div id="root"></div>
    `;
    mockedUseAuth.mockReturnValue({
      user,
      token: 'token',
      loading: false,
      signIn: vi.fn(),
      register: vi.fn(),
      signOut: vi.fn(),
      setSession,
      refresh: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  const renderRemoval = () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <ProfileAvatarRemoval />
      </QueryClientProvider>,
      { container: document.getElementById('root')! },
    );
    return { client, invalidate };
  };

  it('disables removal while the existing avatar upload is in progress', async () => {
    const changePhoto = screen.getByRole('button', { name: 'Change photo' });
    (changePhoto as HTMLButtonElement).disabled = true;
    renderRemoval();

    const remove = await screen.findByRole('button', {
      name: 'Upload in progress…',
    });
    expect((remove as HTMLButtonElement).disabled).toBe(true);

    (changePhoto as HTMLButtonElement).disabled = false;
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Remove photo' }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  });

  it('removes the avatar and invalidates the cached public profile', async () => {
    const updated = { ...user, hasAvatar: false, avatarUrl: undefined };
    mockedRequest.mockResolvedValue(updated);
    const { invalidate } = renderRemoval();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove photo' }),
    );
    const buttons = screen.getAllByRole('button', { name: 'Remove photo' });
    await userEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(setSession).toHaveBeenCalledWith('token', updated));
    expect(mockedRequest).toHaveBeenCalledWith('/me/avatar', 'token', {
      method: 'DELETE',
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['public-profile', 'user-1'],
    });
  });
});
