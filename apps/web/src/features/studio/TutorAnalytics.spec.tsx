import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TutorAnalyticsResponse } from '../../types/models';
import { TutorStudioPage } from './TutorStudioPage';
import { TutorAnalytics } from './components/TutorAnalytics';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  auth: { token: 'token', user: { id: 'tutor-1', role: 'tutor' } },
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('./components/CourseWorkspace', () => ({
  CourseWorkspace: ({ initialCourseId }: { initialCourseId?: string }) => (
    <div>Course workspace: {initialCourseId || 'all'}</div>
  ),
}));
vi.mock('./components/QuestionBankWorkspace', () => ({
  QuestionBankWorkspace: () => <div>Question workspace</div>,
}));
vi.mock('./components/QuizBuilder', () => ({
  QuizBuilder: () => <div>Quiz workspace</div>,
}));

const response: TutorAnalyticsResponse = {
  summary: {
    totalCourses: 2,
    uniqueStudents: 2,
    totalEnrollments: 3,
    eligibleEnrollments: 3,
    completedEnrollments: 1,
    completionRate: 33,
    averageQuizScore: 80,
    quizAttemptCount: 2,
    averageRating: 4.5,
    reviewCount: 2,
    tutorRevenueVnd: 90000,
  },
  courses: [
    {
      courseId: 'course-1',
      title: 'JavaScript foundations',
      status: 'published',
      enrollments: 2,
      eligibleEnrollments: 2,
      completedEnrollments: 1,
      completionRate: 50,
      averageQuizScore: 80,
      quizAttemptCount: 2,
      averageRating: 4.5,
      reviewCount: 2,
      tutorRevenueVnd: 90000,
    },
    {
      courseId: 'course-2',
      title: 'Database practice',
      status: 'draft',
      enrollments: 1,
      eligibleEnrollments: 1,
      completedEnrollments: 0,
      completionRate: 0,
      averageQuizScore: null,
      quizAttemptCount: 0,
      averageRating: null,
      reviewCount: 0,
      tutorRevenueVnd: 0,
    },
  ],
  topics: [
    { topicId: 'js', name: 'JavaScript', averageScore: 80, attemptCount: 2 },
  ],
  recentReviews: [
    {
      id: 'review-1',
      courseId: 'course-1',
      rating: 5,
      comment: 'Useful examples <img src=x onerror=alert(1)>',
      createdAt: '2026-10-29T01:00:00Z',
    },
  ],
};
const empty: TutorAnalyticsResponse = {
  summary: {
    totalCourses: 0,
    uniqueStudents: 0,
    totalEnrollments: 0,
    eligibleEnrollments: 0,
    completedEnrollments: 0,
    completionRate: null,
    averageQuizScore: null,
    quizAttemptCount: 0,
    averageRating: null,
    reviewCount: 0,
    tutorRevenueVnd: 0,
  },
  courses: [],
  topics: [],
  recentReviews: [],
};

function mount({ studio = false, path = '/studio' } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onManageCourses = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {studio ? (
          <TutorStudioPage />
        ) : (
          <TutorAnalytics onManageCourses={onManageCourses} />
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client, onManageCourses };
}

const metric = (label: string) =>
  within(screen.getByText(label, { selector: 'dt' }).parentElement!);

describe('Tutor analytics', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.request.mockImplementation(async (path: string) =>
      path === '/tutor/analytics' ? structuredClone(response) : [],
    );
  });
  afterEach(() => {
    cleanup();
    focusManager.setFocused(undefined);
  });

  it('shows net revenue overall and per course', async () => {
    mount();
    const course = await screen.findByRole('row', {
      name: /JavaScript foundations/,
    });
    expect(
      screen.getByRole('region', { name: 'Net revenue' }),
    ).toHaveTextContent(/90\.000\s₫/);
    expect(
      screen.getByRole('columnheader', { name: 'Net revenue' }),
    ).toBeInTheDocument();
    expect(
      within(course).getByRole('cell', { name: /90\.000\s₫/ }),
    ).toBeVisible();
    expect(
      screen.getByRole('row', { name: /Database practice/ }),
    ).toHaveTextContent(/0\s₫/);
  });

  it('shows loading feedback and uses the authenticated tutor cache key', async () => {
    mocks.request.mockReturnValue(new Promise(() => {}));
    const view = mount();
    expect(screen.getByRole('status')).toHaveTextContent('Gathering');
    expect(
      screen.getByRole('button', { name: 'Refresh analytics' }),
    ).toBeDisabled();
    expect(mocks.request).toHaveBeenCalledWith('/tutor/analytics', 'token');
    expect(
      view.client.getQueryState(['tutor-analytics', 'tutor-1']),
    ).toBeDefined();
  });

  it('shows a request error and retries successfully', async () => {
    mocks.request.mockRejectedValueOnce(new Error('Analytics unavailable'));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Analytics unavailable',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry analytics' }),
    );
    expect(await screen.findByText('Total courses')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers course creation when the tutor has no courses', async () => {
    mocks.request.mockResolvedValue(empty);
    const view = mount();
    expect(
      await screen.findByRole('heading', { name: 'No courses yet' }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Create your first course' }),
    );
    expect(view.onManageCourses).toHaveBeenCalledOnce();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows real zero counts separately from missing scores and ratings', async () => {
    mocks.request.mockResolvedValue({
      ...empty,
      summary: { ...empty.summary, totalCourses: 1 },
      courses: [
        {
          ...response.courses[0],
          enrollments: 0,
          eligibleEnrollments: 0,
          completedEnrollments: 0,
          completionRate: null,
          averageQuizScore: null,
          quizAttemptCount: 0,
          averageRating: null,
          reviewCount: 0,
        },
      ],
    });
    mount();
    await screen.findByText('Total courses');
    expect(metric('Unique students').getByText('0')).toBeInTheDocument();
    expect(metric('Total enrollments').getByText('0')).toBeInTheDocument();
    expect(metric('Completion rate').getByText('No data')).toBeInTheDocument();
    expect(
      metric('Average quiz score').getByText('No data'),
    ).toBeInTheDocument();
    expect(
      metric('Average rating').getByText('No ratings'),
    ).toBeInTheDocument();
    expect(screen.getByText('No learner activity yet.')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'No quiz performance data yet' }),
    ).toBeInTheDocument();
    expect(screen.getByText('No ratings yet.')).toBeInTheDocument();
  });

  it('presents overview, per-course results, topic evidence and anonymous review text', async () => {
    mocks.request.mockResolvedValue({
      ...response,
      recentReviews: [
        {
          ...response.recentReviews[0],
          author: {
            email: 'private@example.com',
            displayName: 'Private learner',
          },
        },
      ],
    });
    mount();
    await screen.findByText('Total courses');
    expect(metric('Total courses').getByText('2')).toBeInTheDocument();
    expect(metric('Unique students').getByText('2')).toBeInTheDocument();
    expect(metric('Total enrollments').getByText('3')).toBeInTheDocument();
    expect(metric('Completion rate').getByText('33%')).toBeInTheDocument();
    expect(metric('Average quiz score').getByText('80%')).toBeInTheDocument();
    expect(metric('Average rating').getByText('4.5 / 5')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    const second = within(table).getByRole('row', {
      name: /Database practice/,
    });
    expect(within(second).getByText('0%')).toBeInTheDocument();
    expect(within(second).getByText('No data')).toBeInTheDocument();
    expect(within(second).getByText('No ratings')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'JavaScript' }),
    ).toHaveAttribute('aria-valuenow', '80');
    expect(
      screen.getByText(response.recentReviews[0].comment),
    ).toBeInTheDocument();
    expect(screen.getByText('5.0 / 5')).toBeInTheDocument();
    expect(document.querySelector('.analytics-reviews time')).toHaveAttribute(
      'datetime',
      response.recentReviews[0].createdAt,
    );
    expect(document.querySelector('.analytics-reviews img')).toBeNull();
    expect(
      screen.queryByText(/Private learner|private@example.com/),
    ).not.toBeInTheDocument();
  });

  it('preserves zero quiz and completion scores', async () => {
    mocks.request.mockResolvedValue({
      ...response,
      summary: {
        ...response.summary,
        completionRate: 0,
        averageQuizScore: 0,
      },
      topics: [{ ...response.topics[0], averageScore: 0 }],
    });
    mount();
    await screen.findByText('Total courses');
    expect(metric('Average quiz score').getByText('0%')).toBeInTheDocument();
    expect(metric('Completion rate').getByText('0%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'JavaScript' }),
    ).toHaveAttribute('aria-valuenow', '0');
  });

  it('distinguishes completed quiz evidence without active topic results', async () => {
    mocks.request.mockResolvedValue({ ...response, topics: [] });
    mount();
    expect(
      await screen.findByRole('heading', {
        name: 'No active topic results yet',
      }),
    ).toBeInTheDocument();
    expect(metric('Average quiz score').getByText('80%')).toBeInTheDocument();
    expect(
      screen.queryByText('No quiz performance data yet'),
    ).not.toBeInTheDocument();
  });

  it('refreshes on focus and preserves the last results if refreshing fails', async () => {
    mount();
    await screen.findByText('Total courses');
    mocks.request.mockRejectedValueOnce(new Error('Refresh unavailable'));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Showing the last loaded analytics',
    );
    expect(metric('Total courses').getByText('2')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh analytics' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    );
  });

  it('keeps Analytics accessible while unrelated studio queries are loading', async () => {
    mocks.request.mockImplementation((path: string) =>
      path === '/tutor/analytics'
        ? Promise.resolve(response)
        : new Promise(() => {}),
    );
    mount({ studio: true });
    expect(screen.getByRole('status')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Analytics' }));
    await screen.findByText('Total courses');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: 'Analytics' })).toBeVisible();
  });

  it('supports a direct link, ignores unrelated errors and opens the selected course', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/tutor/analytics') return response;
      if (path === '/tags' || path === '/courses/mine') return [];
      throw new Error('Question bank unavailable');
    });
    mount({ studio: true, path: '/studio?tab=analytics' });
    await screen.findByText('Total courses');
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.request).toHaveBeenCalledWith('/tutor/analytics', 'token');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('link', { name: 'JavaScript foundations' }),
    );
    expect(
      await screen.findByText('Course workspace: course-1'),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Courses' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not turn missing required workspace data into an empty editable collection', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/courses/mine') throw new Error('Courses unavailable');
      return [];
    });
    mount({ studio: true });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Courses unavailable',
    );
    expect(screen.queryByText('Course workspace: all')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Retry workspace' }),
    ).toBeEnabled();
  });

  it('supports roving keyboard tabs and refetches when reentering Analytics', async () => {
    mount({ studio: true });
    await screen.findByText('Course workspace: all');
    const user = userEvent.setup();
    screen.getByRole('tab', { name: 'Courses' }).focus();
    await user.keyboard('{End}');
    const analytics = screen.getByRole('tab', { name: 'Analytics' });
    expect(analytics).toHaveFocus();
    expect(analytics).toHaveAttribute('aria-selected', 'true');
    expect(analytics).toHaveAttribute(
      'aria-controls',
      'studio-panel-analytics',
    );
    await screen.findByText('Total courses');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Courses' })).toHaveFocus();
    expect(analytics).toHaveAttribute('tabindex', '-1');
    await user.keyboard('{ArrowLeft}');
    await screen.findByText('Total courses');
    await waitFor(() =>
      expect(
        mocks.request.mock.calls.filter(
          ([path]) => path === '/tutor/analytics',
        ),
      ).toHaveLength(2),
    );
  });
});
