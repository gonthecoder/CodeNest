import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { MyLearningPage } from './MyLearningPage';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({ token: 'access-token' }),
}));

const item = {
  progressPercentage: 0,
  completedLessons: [],
  currentLessonId: null,
  totalLessons: 4,
  completedLessonsCount: 0,
  lastAccessedAt: null,
  startedAt: null,
  completedAt: null,
  summary: 'Course summary',
  thumbnail: null,
  difficulty: 'beginner',
  source: 'free',
  enrolledAt: '2026-09-19T00:00:00.000Z',
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MyLearningPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MyLearningPage actions', () => {
  afterEach(cleanup);

  beforeEach(() => {
    mocks.request.mockReset();
    mocks.request.mockResolvedValue([
      {
        ...item,
        courseId: 'not-started',
        title: 'Not started course',
        status: 'NOT_STARTED',
      },
      {
        ...item,
        courseId: 'in-progress',
        title: 'Course in progress',
        status: 'IN_PROGRESS',
        progressPercentage: 50,
        currentLessonId: 'lesson-2',
        completedLessonsCount: 2,
      },
      {
        ...item,
        courseId: 'completed',
        title: 'Completed course',
        status: 'COMPLETED',
        progressPercentage: 100,
        completedLessonsCount: 4,
      },
    ]);
  });

  it('renders Start, Continue and Review destinations from progress status', async () => {
    renderPage();

    expect(
      await screen.findByRole('link', { name: 'Start learning' }),
    ).toHaveAttribute('href', '/courses/not-started/learn');
    expect(
      screen.getByRole('link', { name: 'Continue learning' }),
    ).toHaveAttribute('href', '/courses/in-progress/learn?lesson=lesson-2');
    expect(screen.getByRole('link', { name: 'Review course' })).toHaveAttribute(
      'href',
      '/courses/completed/learn',
    );
  });

  it('shows an API error without an unrelated empty enrolment state', async () => {
    mocks.request.mockRejectedValueOnce(new Error('Progress unavailable'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Progress unavailable',
    );
    expect(
      screen.queryByText('No enrolled courses yet'),
    ).not.toBeInTheDocument();
  });
});
