import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssessmentHistoryPage } from './AssessmentHistoryPage';
import { QuizAttemptPage } from './AssessmentPages';
import { ProfilePage } from '../profile/ProfilePage';
import type { AssessmentPerformance, QuizHistory } from '../../types/models';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  clearLearningData: vi.fn(),
  auth: {
    token: 'token',
    user: {
      id: 'student-1',
      displayName: 'Student',
      followedTags: [],
      role: 'student',
      emailVerified: true,
    },
    setSession: vi.fn(),
  },
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    ...mocks.auth,
    clearLearningData: mocks.clearLearningData,
  }),
}));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('../../components/ui/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));

const js = { _id: 'js', name: 'JavaScript', slug: 'javascript' };
const db = { _id: 'db', name: 'Databases', slug: 'databases' };
const strong = {
  tag: js,
  averageScore: 80,
  latestScore: 90,
  bestScore: 100,
  attemptCount: 6,
  trend: 'IMPROVING' as const,
};
const weak = {
  tag: db,
  averageScore: 0,
  latestScore: 0,
  bestScore: 0,
  attemptCount: 1,
  trend: 'INSUFFICIENT_DATA' as const,
};
const performance: AssessmentPerformance = {
  assessmentSummary: {
    attemptCount: 7,
    averageScore: 70,
    topicPerformance: [strong, weak],
    strengths: [strong],
    developmentAreas: [weak],
  },
};
const history: QuizHistory = {
  items: [
    {
      id: 'attempt-1',
      quiz: { id: 'quiz-1', title: 'JavaScript Fundamentals' },
      course: { id: 'course-1', title: 'JavaScript Basics' },
      score: 90,
      tagScores: [{ tag: js, score: 90 }],
      createdAt: '2026-10-16T08:00:00Z',
    },
  ],
  page: 1,
  total: 11,
  pageCount: 2,
};
const emptyPerformance: AssessmentPerformance = {
  assessmentSummary: {
    attemptCount: 0,
    averageScore: null,
    topicPerformance: [],
    strengths: [],
    developmentAreas: [],
  },
};
const emptyHistory: QuizHistory = {
  items: [],
  page: 1,
  total: 0,
  pageCount: 1,
};

function renderPage(
  element = <AssessmentHistoryPage />,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/quizzes/quiz-1']}>
        <Routes>
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

describe('assessment history and performance', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.auth.user.id = 'student-1';
    mocks.request.mockReset();
    mocks.clearLearningData.mockImplementation(async (scope: string) => ({
      ...(await mocks.request('/me/learning-data/' + scope, 'token', {
        method: 'DELETE',
      })),
      sessionCurrent: () => true,
    }));
    mocks.request.mockImplementation(async (path: string) =>
      path.startsWith('/me/quiz-history') ? history : performance,
    );
  });
  it('shows separate loading states', () => {
    mocks.request.mockImplementation(() => new Promise(() => {}));
    renderPage();
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(
      screen.queryByText('No completed quizzes yet'),
    ).not.toBeInTheDocument();
  });
  it('shows empty history and topic evidence with an action to take a quiz', async () => {
    mocks.request.mockImplementation(async (path: string) =>
      path.startsWith('/me/quiz-history') ? emptyHistory : emptyPerformance,
    );
    renderPage();
    expect(
      await screen.findByText('No completed quizzes yet'),
    ).toBeInTheDocument();
    expect(screen.getByText('No topic evidence yet')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Take your first quiz' }),
    ).toHaveAttribute('href', '/quizzes');
  });
  it('renders history, topic breakdown, metrics, strengths, development and trend', async () => {
    renderPage();
    expect(
      await screen.findByText('JavaScript Fundamentals'),
    ).toBeInTheDocument();
    expect(screen.getByText('JavaScript Basics')).toBeInTheDocument();
    expect(screen.getByText('JavaScript · 90%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'JavaScript average' }),
    ).toHaveAttribute('aria-valuenow', '80');
    expect(
      screen.getByRole('progressbar', { name: 'Databases average' }),
    ).toHaveAttribute('aria-valuenow', '0');
    expect(
      within(
        screen.getByRole('heading', { name: 'Your Strengths' }).parentElement!,
      ).getByText('JavaScript'),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('heading', { name: 'Development Areas' })
          .parentElement!,
      ).getByText('Databases'),
    ).toBeInTheDocument();
    expect(screen.getByText('Improving')).toBeInTheDocument();
    expect(screen.getByText('Insufficient data')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });
  it('paginates through the API and restores the first page', async () => {
    mocks.request.mockImplementation(async (path: string) =>
      path.includes('page=2')
        ? {
            ...history,
            page: 2,
            items: [
              {
                ...history.items[0],
                id: 'attempt-2',
                quiz: { id: null, title: 'Older attempt' },
              },
            ],
          }
        : path.startsWith('/me/quiz-history')
          ? history
          : performance,
    );
    renderPage();
    await screen.findByText('JavaScript Fundamentals');
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Older attempt')).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      '/me/quiz-history?page=2&limit=10',
      'token',
    );
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(
      await screen.findByText('JavaScript Fundamentals'),
    ).toBeInTheDocument();
  });
  it('keeps topic results visible when history fails and retries the failed section', async () => {
    let failed = true;
    mocks.request.mockImplementation(async (path: string) => {
      if (!path.startsWith('/me/quiz-history')) return performance;
      if (failed) throw new Error('History unavailable');
      return history;
    });
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'History unavailable',
    );
    expect(screen.getByText('Improving')).toBeInTheDocument();
    expect(
      screen.queryByText('No completed quizzes yet'),
    ).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry quiz history' }),
    );
    expect(
      await screen.findByText('JavaScript Fundamentals'),
    ).toBeInTheDocument();
  });
  it('isolates personal history caches when the authenticated identity changes', async () => {
    const view = renderPage();
    await screen.findByText('JavaScript Fundamentals');
    mocks.auth.user.id = 'student-2';
    mocks.request.mockImplementation(async (path: string) =>
      path.startsWith('/me/quiz-history') ? emptyHistory : emptyPerformance,
    );
    view.rerender(
      <QueryClientProvider client={view.client}>
        <MemoryRouter>
          <AssessmentHistoryPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('No completed quizzes yet');
    expect(
      screen.queryByText('JavaScript Fundamentals'),
    ).not.toBeInTheDocument();
  });
  it('refreshes past quiz evidence and the current learner skill estimates after submission', async () => {
    mocks.request.mockImplementation(async (path: string) =>
      path.endsWith('/attempts')
        ? { attempt: { score: 100 }, feedback: [], recommendations: [] }
        : {
            id: 'quiz-1',
            title: 'Quiz',
            tags: [],
            questions: [
              {
                id: 'q1',
                stem: 'Pick an option',
                options: ['One', 'Two', 'Three', 'Four'],
              },
            ],
          },
    );
    const view = renderPage(<QuizAttemptPage />);
    const ownEstimates = ['skill-estimates', 'student-1'];
    const otherEstimates = ['skill-estimates', 'student-2'];
    let estimateSignal: AbortSignal | undefined;
    const pendingEstimate = view.client
      .fetchQuery({
        queryKey: ownEstimates,
        queryFn: ({ signal }) => {
          estimateSignal = signal;
          return new Promise<never>(() => undefined);
        },
      })
      .catch(() => undefined);
    view.client.setQueryData(otherEstimates, { otherEvidence: true });
    const invalidate = vi.spyOn(view.client, 'invalidateQueries');
    await userEvent.click(await screen.findByRole('radio', { name: 'One' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit assessment' }),
    );
    await screen.findByText('Here is your next-study evidence');
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(8));
    expect(estimateSignal?.aborted).toBe(true);
    await pendingEstimate;
    for (const key of [
      'quiz-history',
      'assessment-performance',
      'profile-overview',
      'recommendations',
      'tutor-analytics',
      'learning-roadmap',
      'learning-chat',
    ])
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
    expect(view.client.getQueryState(ownEstimates)?.isInvalidated).toBe(true);
    expect(view.client.getQueryState(otherEstimates)?.isInvalidated).toBe(
      false,
    );
    expect(
      screen.getByRole('link', { name: 'View your quiz history' }),
    ).toHaveAttribute('href', '/learning/assessments');
  });
  it.each(['progress', 'subjects', 'all'] as const)(
    'resets only the affected course and estimate caches after successful %s clear',
    async (scope) => {
      let failure = true;
      mocks.request.mockImplementation(async (path: string) => {
        if (path === '/tags') return [];
        if (path === '/me/overview') return null;
        if (failure) throw new Error('Clear unavailable');
        return { message: 'Learning data cleared.' };
      });
      const view = renderPage(<ProfilePage />);
      const ownEstimates = ['skill-estimates', 'student-1'];
      const otherEstimates = ['skill-estimates', 'student-2'];
      view.client.setQueryData(ownEstimates, { oldEvidence: true });
      view.client.setQueryData(otherEstimates, { otherEvidence: true });
      for (const key of ['learning-progress', 'course-progress'])
        view.client.setQueryData([key, 'student-1'], { oldProgress: true });
      const reset = vi.spyOn(view.client, 'resetQueries');
      await userEvent.click(
        await screen.findByRole('button', {
          name: {
            all: 'Clear all data',
            progress: 'Reset progress',
            subjects: 'Clear subjects',
          }[scope],
        }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await screen.findByText('Clear unavailable');
      expect(reset).not.toHaveBeenCalled();
      expect(
        view.client.getQueryData(['learning-progress', 'student-1']),
      ).toEqual({ oldProgress: true });
      expect(view.client.getQueryData(ownEstimates)).toEqual({
        oldEvidence: true,
      });
      failure = false;
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await screen.findByText('Learning data cleared.');
      for (const key of ['learning-progress', 'course-progress']) {
        expect(view.client.getQueryData([key, 'student-1'])).toEqual(
          scope === 'subjects' ? { oldProgress: true } : undefined,
        );
      }
      expect(view.client.getQueryData(ownEstimates)).toEqual(
        scope === 'all' ? undefined : { oldEvidence: true },
      );
      expect(view.client.getQueryData(otherEstimates)).toEqual({
        otherEvidence: true,
      });
    },
  );
  it.each([false, true])(
    'resets assessment and notification caches only after successful clear (failure=%s)',
    async (failure) => {
      mocks.request.mockImplementation(async (path: string) => {
        if (path === '/tags') return [];
        if (path === '/me/overview') return null;
        if (failure) throw new Error('Deletion unavailable');
        return { message: 'Assessment history cleared.' };
      });
      const view = renderPage(<ProfilePage />);
      const estimations = ['skill-estimates', 'student-1'];
      view.client.setQueryData(estimations, { oldEvidence: true });
      for (const key of [
        'quiz-history',
        'assessment-performance',
        'notifications',
        'notification-count',
        'recommendations',
      ])
        view.client.setQueryData([key, 'student-1'], { oldEvidence: true });
      const reset = vi.spyOn(view.client, 'resetQueries');
      await userEvent.click(
        await screen.findByRole('button', { name: 'Clear assessments' }),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      await waitFor(() =>
        expect(mocks.request).toHaveBeenCalledWith(
          '/me/learning-data/assessments',
          'token',
          { method: 'DELETE' },
        ),
      );
      if (failure) {
        await screen.findByText('Deletion unavailable');
        expect(reset).not.toHaveBeenCalled();
        expect(view.client.getQueryData(['quiz-history', 'student-1'])).toEqual(
          { oldEvidence: true },
        );
        expect(view.client.getQueryData(estimations)).toEqual({
          oldEvidence: true,
        });
      } else {
        await screen.findByText('Assessment history cleared.');
        for (const key of [
          'quiz-history',
          'assessment-performance',
          'notifications',
          'notification-count',
          'recommendations',
        ]) {
          expect(reset).toHaveBeenCalledWith({
            queryKey: key === 'recommendations' ? [key] : [key, 'student-1'],
          });
          expect(view.client.getQueryData([key, 'student-1'])).toBeUndefined();
        }
        expect(view.client.getQueryData(estimations)).toBeUndefined();
      }
    },
  );
});
