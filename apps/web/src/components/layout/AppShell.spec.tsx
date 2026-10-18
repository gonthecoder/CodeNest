import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn().mockResolvedValue(undefined),
  role: 'tutor' as 'student' | 'tutor' | 'admin',
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    user: {
      id: 'tutor-1',
      displayName: 'Daniel Tutor',
      role: mocks.role,
    },
    signOut: mocks.signOut,
  }),
}));

vi.mock('../../features/notifications/NotificationBell', () => ({
  NotificationBell: () => null,
}));

describe('AppShell account actions', () => {
  afterEach(() => {
    cleanup();
    mocks.signOut.mockClear();
    mocks.role = 'tutor';
  });

  it('renders a compact, accessible sign-out action', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AppShell>
          <p>Page content</p>
        </AppShell>
      </MemoryRouter>,
    );

    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(button).toHaveClass('sign-out-button');
    expect(button).toHaveAttribute('title', 'Sign out');
    expect(button.querySelector('.sign-out-label')).toHaveTextContent(
      'Sign out',
    );

    await user.click(button);
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });

  it('offers My learning to student, tutor and admin accounts', () => {
    for (const role of ['admin', 'tutor', 'student'] as const) {
      mocks.role = role;
      const view = render(
        <MemoryRouter>
          <AppShell>Page content</AppShell>
        </MemoryRouter>,
      );
      expect(screen.getByRole('link', { name: 'My learning' })).toHaveAttribute(
        'href',
        '/learning',
      );
      expect(
        screen.queryByRole('link', { name: 'Dashboard' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Tutor studio' }) !== null,
      ).toBe(role === 'tutor');
      expect(screen.queryByRole('link', { name: 'Admin' }) !== null).toBe(
        role === 'admin',
      );
      view.unmount();
    }
  });
});
