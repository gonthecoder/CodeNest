import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CourseDetailPage, CoursesPage } from './CoursePages';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  enrolmentError: false,
  role: 'student' as 'student' | 'tutor' | 'admin',
  userId: 'student-1',
}));

vi.mock('../../api', () => ({
  apiUrl: () => 'http://localhost:3000',
  request: mocks.request,
}));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'access-token',
    user: { id: mocks.userId, displayName: 'Learner', role: mocks.role },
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
  priceVnd: 0,
  currency: 'VND',
  tagIds: [],
  tutorId: { _id: 'tutor-1', displayName: 'Avery Tutor', role: 'tutor' },
  modules: [],
};

function CheckoutRoute() {
  return <p>{new URLSearchParams(useLocation().search).get('session_id')}</p>;
}

function renderCourse() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/courses/course-1']}>
        <Routes>
          <Route path="/courses/:id" element={<CourseDetailPage />} />
          <Route path="/checkout/success" element={<CheckoutRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CourseDetailPage feedback', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.enrolmentError = false;
    mocks.role = 'student';
    mocks.userId = 'student-1';
    mocks.request.mockReset();
    mocks.request.mockImplementation((path: string) => {
      if (path.includes('/student-reviews/me'))
        return Promise.resolve({
          review: null,
          eligible: false,
          reason:
            'Enrol and start learning this course before sharing a review.',
        });
      if (path.includes('/student-reviews'))
        return Promise.resolve({
          items: [],
          averageRating: null,
          reviewCount: 0,
          page: 1,
          pageCount: 1,
          total: 0,
          limit: 10,
        });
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

  it('opens the existing checkout by invoice without sending a price to CodeNest', async () => {
    const sessionId = 'CN-existing-invoice';
    const fallback = mocks.request.getMockImplementation();
    mocks.request.mockImplementation((path: string) => {
      if (path === '/courses/course-1')
        return Promise.resolve({ ...course, priceVnd: 100000 });
      if (path === '/courses/course-1/checkout')
        return Promise.resolve({ sessionId, resumed: true });
      return fallback?.(path);
    });
    renderCourse();
    await userEvent.click(
      await screen.findByRole('button', { name: /checkout/i }),
    );
    expect(await screen.findByText(sessionId)).toBeVisible();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/checkout',
      'access-token',
      { method: 'POST' },
    );
  });

  it('retries a failed catalogue without claiming no matching courses', async () => {
    let failed = true;
    mocks.request.mockImplementation((path: string) =>
      path === '/tags'
        ? Promise.resolve([])
        : failed
          ? Promise.reject(new Error('Catalogue unavailable.'))
          : Promise.resolve([]),
    );
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter>
          <CoursesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Catalogue unavailable.',
    );
    expect(screen.queryByText('No matching courses')).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry courses' }),
    );
    expect(await screen.findByText('No matching courses')).toBeInTheDocument();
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

  it.each([
    ['tutor', 'tutor-2'],
    ['admin', 'admin-1'],
  ] as const)('%s can enrol in another tutor’s course', async (role, id) => {
    mocks.role = role;
    mocks.userId = id;
    renderCourse();

    expect(
      await screen.findByRole('button', { name: /enrol free/i }),
    ).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      '/me/learning-progress',
      'access-token',
    );
  });

  it('keeps the tutor’s own course as Preview', async () => {
    mocks.role = 'tutor';
    mocks.userId = 'tutor-1';
    renderCourse();

    expect(
      await screen.findByRole('link', { name: /preview learning space/i }),
    ).toHaveAttribute('href', '/courses/course-1/learn');
    expect(
      screen.queryByRole('button', { name: /enrol free/i }),
    ).not.toBeInTheDocument();
  });
});
