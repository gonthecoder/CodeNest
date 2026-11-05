import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { MyLearningPage } from './MyLearningPage';
import { initialState } from '../learning-advisor/test-fixtures';
import type {
  AssessmentPerformance,
  MyLearningProgress,
  QuizHistory,
  Recommendation,
} from '../../types/models';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {
    token: 'access-token',
    user: { id: 'student-1', role: 'student', displayName: 'Student' },
  },
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const base: MyLearningProgress = {
  courseId: 'not-started',
  title: 'Not started course',
  currentLessonTitle: 'First lesson',
  status: 'NOT_STARTED',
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
  enrolledAt: '2026-10-17T00:00:00Z',
};
const courses: MyLearningProgress[] = [
  base,
  {
    ...base,
    courseId: 'in-progress',
    title: 'Course in progress',
    status: 'IN_PROGRESS',
    progressPercentage: 50,
    currentLessonId: 'lesson-2',
    currentLessonTitle: 'Async functions',
    completedLessonsCount: 2,
    lastAccessedAt: '2026-10-16T08:00:00Z',
  },
  {
    ...base,
    courseId: 'completed',
    title: 'Completed course',
    status: 'COMPLETED',
    progressPercentage: 100,
    completedLessonsCount: 4,
    completedAt: '2026-10-15T08:00:00Z',
  },
];
const topic = {
  tag: { _id: 'js', name: 'JavaScript', slug: 'javascript' },
  averageScore: 82,
  latestScore: 90,
  bestScore: 100,
  attemptCount: 4,
  trend: 'INSUFFICIENT_DATA' as const,
};
const weak = {
  ...topic,
  tag: { _id: 'db', name: 'Databases', slug: 'databases' },
  averageScore: 0,
};
const performance: AssessmentPerformance = {
  assessmentSummary: {
    attemptCount: 7,
    averageScore: 65,
    topicPerformance: [topic, weak],
    strengths: [topic],
    developmentAreas: [weak],
  },
};
const history: QuizHistory = {
  items: [
    {
      id: 'attempt-1',
      quiz: { id: 'quiz-1', title: 'JavaScript quiz' },
      course: null,
      score: 0,
      tagScores: [],
      createdAt: '2026-10-17T08:00:00Z',
    },
  ],
  total: 7,
  page: 1,
  pageCount: 3,
};
const recommendation: Recommendation = {
  course: {
    id: 'recommended',
    title: 'Recommended algorithms',
    summary: '',
    difficulty: 'beginner',
    priceCents: 0,
    currency: 'USD',
    tags: [],
  },
  breakdown: {
    assessmentGap: 50,
    tagMatch: 100,
    difficultyFit: 100,
    engagement: 0,
    total: 68,
  },
  evidence: ['Matches a topic you follow.'],
  explanation: 'A course for your next topic.',
  disclaimer: 'A study suggestion.',
};
let progressData: MyLearningProgress[];
let performanceData: AssessmentPerformance;
let historyData: QuizHistory;

function renderPage(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const element = (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MyLearningPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(element), client, element };
}
const region = (name: string) => within(screen.getByRole('region', { name }));

describe('My Learning dashboard', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.auth.user.id = 'student-1';
    progressData = courses;
    historyData = history;
    performanceData = performance;
    mocks.request.mockReset();
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/me/learning-roadmap') return initialState;
      if (path === '/me/learning-progress') return progressData;
      if (path.startsWith('/me/quiz-history')) return historyData;
      if (path === '/me/assessment-performance') return performanceData;
      if (path === '/recommendations') return [recommendation];
      throw new Error('Unexpected request: ' + path);
    });
  });

  it('prioritizes the first in-progress course over a newer not-started course and resumes its lesson', async () => {
    renderPage();
    await screen.findByText('Current lesson:');
    expect(
      region('Continue Learning').getByRole('heading', {
        name: 'Course in progress',
      }),
    ).toBeInTheDocument();
    expect(
      region('Continue Learning').getByText('Async functions'),
    ).toBeInTheDocument();
    expect(
      region('Continue Learning').getByRole('link', {
        name: 'Continue learning',
      }),
    ).toHaveAttribute('href', '/courses/in-progress/learn?lesson=lesson-2');
    expect(
      region('Your courses').getByRole('link', { name: 'Start learning' }),
    ).toHaveAttribute('href', '/courses/not-started/learn');
    expect(
      region('Your courses').getByRole('link', { name: 'Revisit course' }),
    ).toHaveAttribute('href', '/courses/completed/learn');
    expect(region('Your courses').getByText(/Completed:/)).toBeInTheDocument();
  });

  it('counts all available courses and averages completed, in-progress and not-started progress', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Learning overview' });
    const summary = region('Learning overview');
    expect(
      summary.getByText('Enrolled courses').nextElementSibling,
    ).toHaveTextContent('3');
    expect(
      summary.getByText('In progress').nextElementSibling,
    ).toHaveTextContent('1');
    expect(summary.getByText('Completed').nextElementSibling).toHaveTextContent(
      '1',
    );
    expect(
      summary.getByText('Average progress').nextElementSibling,
    ).toHaveTextContent('50%');
  });

  it('starts the first not-started course when there is no in-progress course', async () => {
    progressData = [
      courses[2],
      base,
      { ...base, courseId: 'older', title: 'Older course' },
    ];
    renderPage();
    await screen.findByRole('region', { name: 'Continue Learning' });
    expect(
      region('Continue Learning').getByRole('heading', { name: base.title }),
    ).toBeInTheDocument();
    expect(
      region('Continue Learning').getByRole('link', { name: 'Start learning' }),
    ).toHaveAttribute('href', '/courses/not-started/learn');
  });

  it('never offers completed courses in Continue Learning', async () => {
    progressData = [courses[2]];
    renderPage();
    await screen.findByRole('link', { name: 'Revisit course' });
    expect(
      screen.queryByRole('region', { name: 'Continue Learning' }),
    ).not.toBeInTheDocument();
  });

  it('preserves missing legacy activity dates without claiming the course was never studied', async () => {
    progressData = [
      { ...courses[1], lastAccessedAt: null },
      { ...courses[2], completedAt: null },
    ];
    renderPage();
    await screen.findByRole('region', { name: 'Continue Learning' });
    expect(
      region('Continue Learning').getByText('Last study date unavailable'),
    ).toBeInTheDocument();
    expect(
      region('Your courses').getByText('Completion date unavailable'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not studied yet')).not.toBeInTheDocument();
  });

  it('falls back to the course learning route when the current lesson is unavailable', async () => {
    progressData = [
      { ...courses[1], currentLessonId: null, currentLessonTitle: null },
    ];
    renderPage();
    await screen.findByRole('region', { name: 'Continue Learning' });
    expect(
      region('Continue Learning').getByRole('link', {
        name: 'Continue learning',
      }),
    ).toHaveAttribute('href', '/courses/in-progress/learn');
  });

  it('filters the course list without changing the overall statistics or Continue Learning', async () => {
    renderPage();
    const filter = await screen.findByRole('combobox', {
      name: 'Course status',
    });
    for (const [value, title] of [
      ['IN_PROGRESS', 'Course in progress'],
      ['NOT_STARTED', base.title],
      ['COMPLETED', 'Completed course'],
    ]) {
      await userEvent.selectOptions(filter, value);
      expect(region('Your courses').getAllByRole('article')).toHaveLength(1);
      expect(
        region('Your courses').getByRole('heading', { name: title }),
      ).toBeInTheDocument();
      expect(
        region('Learning overview').getByText('Average progress')
          .nextElementSibling,
      ).toHaveTextContent('50%');
    }
    await userEvent.selectOptions(filter, 'ALL');
    expect(region('Your courses').getAllByRole('article')).toHaveLength(3);
    expect(
      region('Continue Learning').getByText('Course in progress'),
    ).toBeInTheDocument();
  });

  it('has independent loading states and renders ready sections while another query is pending', async () => {
    mocks.request.mockImplementation((path: string) =>
      path === '/me/learning-progress'
        ? Promise.resolve(courses)
        : new Promise(() => undefined),
    );
    renderPage();
    expect(screen.getAllByRole('status').length).toBeGreaterThanOrEqual(3);
    await screen.findByRole('region', { name: 'Continue Learning' });
    expect(region('Recent quizzes').getByRole('status')).toBeInTheDocument();
    expect(
      region('Assessment summary').getByRole('status'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No quiz attempts yet')).not.toBeInTheDocument();
  });

  it('keeps course errors separate from assessment data and retries only the failed section', async () => {
    let failed = true;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/me/learning-progress') {
        if (failed) throw new Error('Progress unavailable');
        return courses;
      }
      if (path.startsWith('/me/quiz-history')) return history;
      if (path === '/me/assessment-performance') return performance;
      return [recommendation];
    });
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Progress unavailable',
    );
    expect(await screen.findByText('JavaScript quiz')).toBeInTheDocument();
    expect(
      screen.queryByText('No enrolled courses yet'),
    ).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry course progress' }),
    );
    await screen.findByRole('region', { name: 'Continue Learning' });
    expect(
      mocks.request.mock.calls.filter(([path]) =>
        path.startsWith('/me/quiz-history'),
      ),
    ).toHaveLength(1);
  });

  it('shows real empty states without inventing zero assessment scores', async () => {
    progressData = [];
    historyData = { ...history, items: [], total: 0, pageCount: 1 };
    performanceData = {
      assessmentSummary: {
        attemptCount: 0,
        averageScore: null,
        topicPerformance: [],
        strengths: [],
        developmentAreas: [],
      },
    };
    renderPage();
    await screen.findByText('No enrolled courses yet');
    expect(await screen.findByText('No quiz attempts yet')).toBeInTheDocument();
    expect(
      region('Assessment summary').getByText('No score yet'),
    ).toBeInTheDocument();
    expect(
      region('Learning overview').getByText('Average progress')
        .nextElementSibling,
    ).toHaveTextContent('—');
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(
      region('Your courses').getByRole('link', { name: 'Browse courses' }),
    ).toHaveAttribute('href', '/courses');
  });

  it('uses bounded recent history and canonical scores and topic groups, preserving a genuine zero', async () => {
    performanceData = {
      assessmentSummary: {
        ...performance.assessmentSummary,
        topicPerformance: Array.from({ length: 4 }, (_, i) => ({
          ...topic,
          tag: { ...topic.tag, _id: 't' + i, name: 'Topic ' + i },
        })),
        strengths: Array.from({ length: 4 }, (_, i) => ({
          ...topic,
          tag: { ...topic.tag, _id: 't' + i, name: 'Topic ' + i },
        })),
      },
    };
    renderPage();
    expect(await screen.findByText('JavaScript quiz')).toBeInTheDocument();
    expect(
      region('Recent quizzes').getByLabelText('Score 0%'),
    ).toBeInTheDocument();
    expect(
      region('Assessment summary').getByText('Average quiz score')
        .nextElementSibling,
    ).toHaveTextContent('65%');
    expect(region('Strengths').getByText('Topic 2')).toBeInTheDocument();
    expect(screen.queryByText('Topic 3')).not.toBeInTheDocument();
    expect(
      region('Development areas').getByText('Databases'),
    ).toBeInTheDocument();
    expect(region('Development areas').getByText('0%')).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      '/me/quiz-history?page=1&limit=3',
      'access-token',
    );
    expect(
      screen.getByRole('link', { name: 'View all assessments' }),
    ).toHaveAttribute('href', '/learning/assessments');
  });

  it.each([
    '/me/quiz-history?page=1&limit=3',
    '/me/assessment-performance',
    '/recommendations',
  ])('keeps learning usable when %s fails', async (failingPath) => {
    const implementation = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === failingPath) throw new Error('Section unavailable');
      return implementation(path);
    });
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Section unavailable',
    );
    expect(
      await screen.findByRole('region', { name: 'Continue Learning' }),
    ).toBeInTheDocument();
  });

  it('reuses recommendation explanations and score breakdowns', async () => {
    renderPage();
    expect(
      await screen.findByText('Recommended algorithms'),
    ).toBeInTheDocument();
    expect(screen.getByText(recommendation.explanation)).toBeInTheDocument();
    await userEvent.click(screen.getByText('See score breakdown'));
    expect(screen.getByText('50 × 45%')).toBeVisible();
    expect(screen.getByRole('link', { name: 'View course' })).toHaveAttribute(
      'href',
      '/courses/recommended',
    );
  });

  it('does not reuse the previous learner course or assessment cache after the identity changes', async () => {
    const view = renderPage();
    await screen.findByText('JavaScript quiz');
    await screen.findByRole('region', { name: 'Continue Learning' });
    mocks.auth.user.id = 'student-2';
    mocks.request.mockImplementation(() => new Promise(() => undefined));
    view.rerender(
      <QueryClientProvider client={view.client}>
        <MemoryRouter>
          <MyLearningPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByText('JavaScript quiz')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Course in progress')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Recommended algorithms'),
    ).not.toBeInTheDocument();
  });
});
