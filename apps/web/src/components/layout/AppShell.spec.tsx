import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';

const mocks = vi.hoisted(() => ({
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    user: {
      id: 'tutor-1',
      displayName: 'Daniel Tutor',
      role: 'tutor',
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
});
