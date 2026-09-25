import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from './ProtectedRoute';

const mocks = vi.hoisted(() => ({
  role: 'admin' as 'student' | 'tutor' | 'admin',
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({ user: { role: mocks.role }, loading: false }),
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
            <Route path="/dashboard" element={<div>Dashboard</div>} />
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.getByText('My learning')).toBeInTheDocument();
      expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
