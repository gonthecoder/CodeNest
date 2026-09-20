import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CourseDetailPage } from './CoursePages';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  enrolmentError: false,
}));

vi.mock('../../api', () => ({
  apiUrl: () => 'http://localhost:3000',
  request: mocks.request,
}));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'access-token',
    user: { id: 'student-1', displayName: 'Student', role: 'student' },
    loading: false,
  }),
}));
vi.mock('socket.io-client', () => ({
  io: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

const course = {
  _id: 'course-1',
  title: 'C++ Learning',
  summary: 'Learning about C++',
  description: 'Course description',
  difficulty: 'beginner',
  priceCents: 0,
  currency: 'USD',
  tagIds: [],
  tutorId: { _id: 'tutor-1', displayName: 'Avery Tutor', role: 'tutor' },
  modules: [],
};

function renderCourse() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/courses/course-1']}>
        <Routes>
          <Route path="/courses/:id" element={<CourseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CourseDetailPage feedback', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.enrolmentError = false;
    mocks.request.mockReset();
    mocks.request.mockImplementation((path: string) => {
      if (path === '/courses/course-1') return Promise.resolve(course);
      if (path === '/me/learning-progress') return Promise.resolve([]);
      if (path === '/courses/course-1/enrol')
        return mocks.enrolmentError
          ? Promise.reject(new Error('Enrolment failed.'))
          : Promise.resolve({
              message: 'You are enrolled in this free course.',
            });
      return Promise.resolve({});
    });
  });

  it('shows successful enrolment as a green success toast', async () => {
    const user = userEvent.setup();
    renderCourse();

    await user.click(
      await screen.findByRole('button', { name: /enrol free/i }),
    );

    const toast = await screen.findByRole('status');
    expect(toast).toHaveClass('feedback-toast', 'success');
    expect(toast).toHaveTextContent('You are enrolled in this free course.');
  });

  it('shows failed enrolment as a red error toast', async () => {
    mocks.enrolmentError = true;
    const user = userEvent.setup();
    renderCourse();

    await user.click(
      await screen.findByRole('button', { name: /enrol free/i }),
    );

    const toast = await screen.findByRole('alert');
    expect(toast).toHaveClass('feedback-toast', 'error');
    expect(toast).toHaveTextContent('Enrolment failed.');
  });
});
