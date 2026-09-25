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

describe('student learning route', () => {
  afterEach(cleanup);

  it('redirects admin and tutor accounts before rendering student content', () => {
    for (const role of ['admin', 'tutor'] as const) {
      mocks.role = role;
      const view = render(
        <MemoryRouter initialEntries={['/learning']}>
          <Routes>
            <Route
              path="/learning"
              element={
                <ProtectedRoute roles={['student']}>
                  <div>Student progress</div>
                </ProtectedRoute>
              }
            />
            <Route path="/dashboard" element={<div>Dashboard</div>} />
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.getByText('Dashboard')).toBeInTheDocument();
      expect(screen.queryByText('Student progress')).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('renders the page for a student', () => {
    mocks.role = 'student';
    render(
      <MemoryRouter initialEntries={['/learning']}>
        <Routes>
          <Route
            path="/learning"
            element={
              <ProtectedRoute roles={['student']}>
                <div>Student progress</div>
              </ProtectedRoute>
            }
          />
          <Route path="/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Student progress')).toBeInTheDocument();
  });
});
