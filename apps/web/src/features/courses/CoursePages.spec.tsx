import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyLearningProgress } from '../../types/models';
import { CourseDetailPage, CoursesPage } from './CoursePages';
import { LearningCourses } from './LearningCourses';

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
    captureSession: () => {
      const owner = mocks.userId;
      const role = mocks.role;
      return () => mocks.userId === owner && mocks.role === role;
    },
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
  const page = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/courses/course-1']}>
        <Routes>
          <Route path="/courses/:id" element={<CourseDetailPage />} />
          <Route path="/learning" element={<LearningCourses />} />
          <Route path="/checkout/success" element={<CheckoutRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page());
  return { refresh: () => view.rerender(page()) };
}

function CatalogueHistory() {
  const navigate = useNavigate();
  const { search } = useLocation();
  return (
    <>
      <output aria-label="Current URL filters">{search}</output>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
    </>
  );
}

function renderCatalogue(path = '/courses') {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <CoursesPage />
        <CatalogueHistory />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Course pages', () => {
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

  it('shows a successful free enrolment on the course and in My Learning', async () => {
    const progress: MyLearningProgress = {
      courseId: course._id,
      title: course.title,
      summary: course.summary,
      difficulty: course.difficulty,
      source: 'free',
      status: 'NOT_STARTED',
      progressPercentage: 0,
      totalLessons: 1,
      completedLessons: [],
      completedLessonsCount: 0,
      currentLessonId: null,
      currentLessonTitle: null,
      lastAccessedAt: null,
      startedAt: null,
      completedAt: null,
      enrolledAt: null,
      thumbnail: null,
    };
    let enrolled = false;
    const fallback = mocks.request.getMockImplementation();
    mocks.request.mockImplementation((path: string, ...args: unknown[]) => {
      if (path === '/me/learning-progress')
        return Promise.resolve(enrolled ? [progress] : []);
      if (path === '/courses/course-1/enrol') enrolled = true;
      return fallback?.(path, ...args);
    });
    const user = userEvent.setup();
    renderCourse();

    await user.click(
      await screen.findByRole('button', { name: /enrol free/i }),
    );

    const toast = await screen.findByRole('status');
    expect(toast).toHaveClass('feedback-toast', 'success');
    expect(toast).toHaveTextContent('You are enrolled in this free course.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enrol free/i })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Start learning' }),
    ).toHaveAttribute('href', '/courses/course-1/learn');
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/enrol',
      'access-token',
      { method: 'POST' },
    );

    await user.click(screen.getByRole('link', { name: 'My learning' }));
    const courses = await screen.findByRole('region', { name: 'Your courses' });
    expect(
      within(courses).getByRole('heading', { name: course.title }),
    ).toBeVisible();
    expect(within(courses).getByText('free enrolment')).toBeVisible();
  });

  it.each(['pending', 'settled'] as const)(
    'hides the previous learner’s %s free enrolment after an account switch',
    async (state) => {
      const result = { message: 'You are enrolled in this free course.' };
      let resolve!: (value: typeof result) => void;
      const enrolment = new Promise<typeof result>((finish) => {
        resolve = finish;
      });
      const fallback = mocks.request.getMockImplementation();
      mocks.request.mockImplementation((path: string, ...args: unknown[]) =>
        path === '/courses/course-1/enrol'
          ? enrolment
          : fallback?.(path, ...args),
      );
      const view = renderCourse();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Enrol free' }),
      );
      if (state === 'settled') {
        resolve(result);
        expect(await screen.findByRole('status')).toHaveTextContent(
          result.message,
        );
      }

      mocks.userId = 'student-2';
      view.refresh();
      expect(
        await screen.findByRole('button', { name: 'Enrol free' }),
      ).toBeEnabled();
      if (state === 'pending') await act(async () => resolve(result));
      expect(screen.queryByText(result.message)).not.toBeInTheDocument();
    },
  );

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
    renderCatalogue();
    expect(screen.getByText('Gathering your learning space')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Catalogue unavailable.',
    );
    expect(
      screen.queryByText('No courses are available yet'),
    ).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry courses' }),
    );
    expect(
      await screen.findByText('No courses are available yet'),
    ).toBeInTheDocument();
  });

  it('waits for typing to settle and searches a single character with the selected topic', async () => {
    const topic = { _id: 'topic-1', name: 'Programming' };
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags') return Promise.resolve([topic]);
      if (path === '/courses?q=L&tag=topic-1') return Promise.resolve([course]);
      return Promise.resolve([]);
    });
    renderCatalogue();
    await screen.findByRole('option', { name: 'Programming' });
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filter courses by topic' }),
      topic._id,
    );
    const search = screen.getByRole('searchbox', { name: 'Search courses' });
    fireEvent.change(search, { target: { value: 'C++' } });
    fireEvent.change(search, { target: { value: ' L ' } });
    expect(mocks.request.mock.calls.some(([path]) => path.includes('q='))).toBe(
      false,
    );

    expect(
      await screen.findByRole('heading', { name: course.title }),
    ).toBeVisible();
    expect(
      mocks.request.mock.calls
        .map(([path]) => path)
        .filter((path) => path.includes('q=')),
    ).toEqual(['/courses?q=L&tag=topic-1']);
  });

  it('restores linked filters, combines select changes immediately and clears all filters', async () => {
    const user = userEvent.setup();
    const initial =
      'q=React&tag=react&language=javascript&price=free&difficulty=beginner&minRating=4';
    const paid = initial.replace('price=free', 'price=paid');
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags')
        return Promise.resolve([
          { _id: 'react', name: 'React', slug: 'react' },
          {
            _id: 'javascript',
            name: 'JavaScript',
            slug: 'javascript',
            isProgrammingLanguage: true,
          },
        ]);
      return Promise.resolve(path === '/courses?' + paid ? [] : [course]);
    });
    renderCatalogue('/courses?' + initial);
    const price = screen.getByRole('combobox', {
      name: 'Filter courses by price',
    });
    const language = screen.getByRole('combobox', {
      name: 'Filter courses by programming language',
    });
    const search = screen.getByRole('searchbox', { name: 'Search courses' });
    expect(
      await screen.findByRole('heading', { name: course.title }),
    ).toBeVisible();
    expect(search).toHaveValue('React');
    expect(price).toHaveValue('free');
    expect(language).toHaveValue('javascript');
    expect(
      screen.getByRole('combobox', { name: 'Filter courses by difficulty' }),
    ).toHaveValue('beginner');
    expect(
      screen.getByRole('combobox', {
        name: 'Filter courses by minimum rating',
      }),
    ).toHaveValue('4');
    await user.selectOptions(price, 'paid');
    expect(
      await screen.findByText('No courses match these filters'),
    ).toBeVisible();
    expect(mocks.request).toHaveBeenCalledWith('/courses?' + paid, undefined, {
      signal: expect.any(AbortSignal),
    });

    fireEvent.change(search, { target: { value: 'Pending keyword' } });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(price).toHaveValue('free');
    expect(search).toHaveValue('React');
    await user.click(screen.getByRole('button', { name: 'Forward' }));
    expect(price).toHaveValue('paid');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(search).toHaveValue('');
    for (const select of screen.getAllByRole('combobox'))
      expect(select).toHaveValue('');
    expect(screen.getByLabelText('Current URL filters')).toBeEmptyDOMElement();
    expect(
      await screen.findByRole('heading', { name: course.title }),
    ).toBeVisible();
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
