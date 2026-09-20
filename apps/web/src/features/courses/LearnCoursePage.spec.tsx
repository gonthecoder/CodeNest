import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LearnCoursePage } from './LearnCoursePage';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  completionFails: false,
}));

vi.mock('../../api', () => ({
  apiUrl: () => 'http://localhost:3000',
  request: mocks.request,
}));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'access-token',
    user: {
      id: 'student-1',
      role: 'student',
      displayName: 'Student One',
      email: 'student@example.test',
    },
  }),
}));
vi.mock('socket.io-client', () => ({
  io: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

const course = {
  _id: 'course-1',
  title: 'TypeScript Foundations',
  summary: 'Learn TypeScript',
  description: 'Course description',
  difficulty: 'beginner',
  priceCents: 0,
  currency: 'USD',
  tagIds: [],
  tutorId: { _id: 'tutor-1', displayName: 'Tutor', role: 'tutor' },
  modules: [
    {
      _id: 'module-1',
      title: 'Module one',
      lessons: [
        {
          _id: 'lesson-1',
          title: 'Types',
          description: 'Learn types',
          transcript: 'Transcript one',
          durationSeconds: 100,
        },
        {
          _id: 'lesson-2',
          title: 'Functions',
          description: 'Learn functions',
          transcript: 'Transcript two',
          durationSeconds: 100,
        },
      ],
    },
  ],
};

const initialProgress = {
  courseId: 'course-1',
  status: 'IN_PROGRESS',
  progressPercentage: 50,
  completedLessons: [
    { lessonId: 'lesson-1', completedAt: '2026-09-19T00:00:00.000Z' },
  ],
  currentLessonId: 'lesson-2',
  totalLessons: 2,
  completedLessonsCount: 1,
  lastAccessedAt: '2026-09-19T00:00:00.000Z',
  startedAt: '2026-09-19T00:00:00.000Z',
  completedAt: null,
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/courses/course-1/learn']}>
        <Routes>
          <Route path="/courses/:id/learn" element={<LearnCoursePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LearnCoursePage progress controls', () => {
  afterEach(cleanup);

  beforeEach(() => {
    mocks.completionFails = false;
    mocks.request.mockReset();
    mocks.request.mockImplementation(
      (path: string, _token: string, init?: RequestInit) => {
        if (path === '/courses/course-1/learn')
          return Promise.resolve({ course, progress: [] });
        if (path === '/courses/course-1/progress')
          return Promise.resolve(initialProgress);
        if (path === '/courses/course-1/progress/current-lesson')
          return Promise.resolve(initialProgress);
        if (
          path === '/courses/course-1/lessons/lesson-2/progress' &&
          init?.method === 'PATCH'
        )
          return mocks.completionFails
            ? Promise.reject(new Error('Progress update failed.'))
            : Promise.resolve({
                ...initialProgress,
                status: 'COMPLETED',
                progressPercentage: 100,
                completedLessonsCount: 2,
                completedLessons: [
                  ...initialProgress.completedLessons,
                  {
                    lessonId: 'lesson-2',
                    completedAt: '2026-09-19T00:01:00.000Z',
                  },
                ],
                completedAt: '2026-09-19T00:01:00.000Z',
              });
        return Promise.resolve(initialProgress);
      },
    );
  });

  it('shows completed, current and incomplete states without relying on color', async () => {
    renderPage();

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(screen.getAllByText('Current lesson')).toHaveLength(2);
    expect(
      screen.getByRole('progressbar', {
        name: 'Course progress: 1 of 2 lessons completed',
      }),
    ).toHaveAttribute('aria-valuenow', '50');
  });

  it('marks a lesson completed and updates the course progress without reload', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: 'Mark as completed' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Mark as incomplete' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Lesson marked as completed.',
    );
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/lessons/lesson-2/progress',
      'access-token',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('rolls an optimistic completion back when the server rejects it', async () => {
    mocks.completionFails = true;
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: 'Mark as completed' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Progress update failed.',
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Mark as completed' }),
      ).toBeInTheDocument(),
    );
  });
});
