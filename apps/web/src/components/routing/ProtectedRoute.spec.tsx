import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from './ProtectedRoute';

const mocks = vi.hoisted(() => ({
  role: 'admin' as 'student' | 'tutor' | 'admin',
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    user: { role: mocks.role, displayName: 'Member' },
    loading: false,
  }),
}));

vi.mock('../../features/notifications/NotificationBell', () => ({
  NotificationBell: () => null,
}));

describe('learning route', () => {
  afterEach(cleanup);

  it('renders My Learning for all authenticated account roles', () => {
    for (const role of ['student', 'tutor', 'admin'] as const) {
      mocks.role = role;
      const view = render(
        <MemoryRouter initialEntries={['/learning']}>
          <Routes>
            <Route
              path="/learning"
              element={
                <ProtectedRoute>
                  <div>My learning</div>
                </ProtectedRoute>
              }
            />
            <Route path="/login" element={<div>Sign in</div>} />
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.getByText('My learning')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('explains denied access and offers My Learning without rendering the workspace', () => {
    mocks.role = 'admin';
    render(
      <MemoryRouter initialEntries={['/studio']}>
        <Routes>
          <Route
            path="/studio"
            element={
              <ProtectedRoute roles={['tutor']}>
                <div>Studio</div>
              </ProtectedRoute>
            }
          />
          <Route path="/learning" element={<div>My learning</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      "You don't have access to this page",
    );
    expect(
      screen.getByRole('link', { name: 'Go to My Learning' }),
    ).toHaveAttribute('href', '/learning');
    expect(screen.queryByText('Studio')).not.toBeInTheDocument();
  });
});
