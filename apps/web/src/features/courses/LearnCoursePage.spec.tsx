import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { certificateListQueryKey } from '../certificates/certificates';
import { LearnCoursePage } from './LearnCoursePage';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  completionFails: false,
  progressFails: false,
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
    captureSession: () => {
      const ownerId = mocks.userId;
      return () => ownerId === mocks.userId;
    },
    user: {
      id: mocks.userId,
      role: mocks.role,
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
  priceVnd: 0,
  currency: 'VND',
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

function renderPage(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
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
    mocks.progressFails = false;
    mocks.role = 'student';
    mocks.userId = 'student-1';
    mocks.request.mockReset();
    mocks.request.mockImplementation(
      (path: string, _token: string, init?: RequestInit) => {
        if (path === '/courses/course-1/learn')
          return Promise.resolve({
            course,
            preview: mocks.role === 'tutor' && mocks.userId === 'tutor-1',
          });
        if (path === '/courses/course-1/progress')
          return mocks.progressFails
            ? Promise.reject(new Error('Course progress unavailable.'))
            : Promise.resolve(initialProgress);
        if (path === '/courses/course-1/progress/current-lesson')
          return Promise.resolve(initialProgress);
        if (
          path === '/courses/course-1/lessons/lesson-2/progress' &&
          init?.method === 'PATCH'
        ) {
          if (mocks.completionFails)
            return Promise.reject(new Error('Progress update failed.'));
          if (init.body === JSON.stringify({ completed: false }))
            return Promise.resolve(initialProgress);
          return Promise.resolve({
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
        }
        return Promise.resolve(initialProgress);
      },
    );
  });

  it('shows completed, current and incomplete states without relying on color', async () => {
    renderPage();

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByText('Current lesson')).toHaveLength(2),
    );
    expect(
      screen.getByRole('progressbar', {
        name: 'Course progress: 1 of 2 lessons completed',
      }),
    ).toHaveAttribute('aria-valuenow', '50');
  });

  it('expands the lesson chooser and closes it after selecting a lesson', async () => {
    renderPage();
    const toggle = await screen.findByRole('button', {
      name: 'Show course lessons',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'course-lesson-list');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(
      screen.getByRole('button', { name: /Types.*Completed/ }),
    );
    expect(screen.getByRole('heading', { name: 'Types' })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('retries progress failure while preserving the existing fatal loading behavior', async () => {
    mocks.progressFails = true;
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Course progress unavailable.',
    );
    expect(
      screen.queryByRole('checkbox', { name: 'Lesson completed' }),
    ).not.toBeInTheDocument();
    mocks.progressFails = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry learning space' }),
    );
    expect(
      await screen.findByRole('checkbox', {
        name: 'Lesson completed',
      }),
    ).toBeEnabled();
  });

  it('refreshes the learning home when the learner opens a lesson', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderPage(client);
    await screen.findByRole('checkbox', { name: 'Lesson completed' });
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: ['learning-progress'],
      }),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['profile-overview'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['tutor-analytics'] });
  });

  it('checks and unchecks lesson completion without reloading', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const roadmapKey = ['learning-roadmap', 'student-1'];
    const historyKey = ['learning-chat', 'student-1', 'conversation-1'];
    const active = { active: { id: 'accepted-plan', version: 1 } };
    const certificateKey = certificateListQueryKey('student-1');
    const otherCertificateKey = certificateListQueryKey('student-2');
    client.setQueryData(roadmapKey, active);
    client.setQueryData(historyKey, { pages: [] });
    client.setQueryData(certificateKey, []);
    client.setQueryData(otherCertificateKey, []);
    renderPage(client);

    const completion = await screen.findByRole('checkbox', {
      name: 'Lesson completed',
    });
    expect(completion).not.toBeChecked();
    await user.click(completion);

    const completedToast = await screen.findByRole('status');
    expect(completedToast).toHaveTextContent('Lesson marked as completed.');
    expect(completion).toBeChecked();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/lessons/lesson-2/progress',
      'access-token',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ completed: true }),
      }),
    );
    await waitFor(() =>
      expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(certificateKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherCertificateKey)?.isInvalidated).toBe(false);
    expect(client.getQueryData(roadmapKey)).toEqual(active);
    await waitFor(() => expect(completion).toBeEnabled());
    await user.click(completion);
    await waitFor(() => expect(completion).toBeEnabled());
    expect(completion).not.toBeChecked();
    expect(completedToast).toBeVisible();
    const toasts = await screen.findAllByRole('status');
    expect(toasts).toHaveLength(2);
    expect(toasts[0]).toBe(completedToast);
    expect(toasts[1]).toHaveTextContent('Lesson marked as incompleted.');
    expect(toasts[1]).toBeVisible();
    await user.click(
      within(toasts[1]).getByRole('button', {
        name: 'Dismiss success message',
      }),
    );
    expect(toasts[1]).not.toBeInTheDocument();
    expect(completedToast).toBeVisible();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/lessons/lesson-2/progress',
      'access-token',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ completed: false }),
      }),
    );
    expect(
      mocks.request.mock.calls.some(
        ([path]) =>
          path === '/me/learning-roadmap/proposals' ||
          path === '/me/learning-chat/messages',
      ),
    ).toBe(false);
  });

  it('refreshes roadmap evidence only when a watch update changes canonical progress, without generating a proposal', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const roadmapKey = ['learning-roadmap', 'student-1'];
    const historyKey = ['learning-chat', 'student-1', 'conversation-1'];
    const active = { active: { id: 'accepted-plan', version: 1 } };
    const certificateKey = certificateListQueryKey('student-1');
    client.setQueryData(roadmapKey, active);
    client.setQueryData(historyKey, { pages: [] });
    client.setQueryData(certificateKey, []);
    let watchResponse = initialProgress;
    const original = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      (path: string, token: string, init?: RequestInit) => {
        if (path === '/courses/course-1/learn')
          return Promise.resolve({
            course: {
              ...course,
              modules: course.modules.map((module) => ({
                ...module,
                lessons: module.lessons.map((lesson) => ({
                  ...lesson,
                  storagePath: 'fixture-video',
                })),
              })),
            },
            preview: false,
          });
        if (path.endsWith('/video-url'))
          return Promise.resolve({
            videoUrl: 'https://media.example.test/lesson.mp4',
          });
        if (
          path === '/courses/course-1/lessons/lesson-2/progress' &&
          init?.method === 'POST'
        )
          return Promise.resolve(watchResponse);
        return original(path, token, init);
      },
    );
    renderPage(client);
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
    const video = document.querySelector('video')!;
    Object.defineProperty(video, 'duration', { value: 40 });
    video.currentTime = 30;
    fireEvent.timeUpdate(video);
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/courses/course-1/lessons/lesson-2/progress',
        'access-token',
        {
          method: 'POST',
          body: JSON.stringify({
            watchedSeconds: 30,
            videoDurationSeconds: 40,
          }),
        },
      ),
    );
    await waitFor(() =>
      expect(client.getQueryData(['course-progress', 'course-1'])).toEqual(
        initialProgress,
      ),
    );
    expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(historyKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(certificateKey)?.isInvalidated).toBe(false);
    watchResponse = {
      ...initialProgress,
      status: 'COMPLETED',
      progressPercentage: 100,
      completedLessonsCount: 2,
      completedLessons: [
        ...initialProgress.completedLessons,
        { lessonId: 'lesson-2', completedAt: '2026-09-19T00:01:00.000Z' },
      ],
    };
    video.currentTime = 32;
    fireEvent.timeUpdate(video);
    expect(
      await screen.findByText('Lesson marked as completed.'),
    ).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: 'Lesson completed' }),
    ).toBeChecked();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/lessons/lesson-2/progress',
      'access-token',
      {
        method: 'POST',
        body: JSON.stringify({ watchedSeconds: 32, videoDurationSeconds: 40 }),
      },
    );
    await waitFor(() =>
      expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(certificateKey)?.isInvalidated).toBe(true);
    expect(client.getQueryData(roadmapKey)).toEqual(active);
    expect(
      mocks.request.mock.calls.some(
        ([path]) =>
          path === '/me/learning-roadmap/proposals' ||
          path === '/me/learning-chat/messages',
      ),
    ).toBe(false);
  });

  it('rolls an optimistic completion back when the server rejects it', async () => {
    mocks.completionFails = true;
    const user = userEvent.setup();
    const client = new QueryClient();
    const certificateKey = certificateListQueryKey('student-1');
    client.setQueryData(certificateKey, []);
    renderPage(client);

    await user.click(
      await screen.findByRole('checkbox', { name: 'Lesson completed' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Progress update failed.',
    );
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Lesson completed' }),
      ).not.toBeChecked(),
    );
    expect(client.getQueryState(certificateKey)?.isInvalidated).toBe(false);
  });

  it.each([
    ['tutor', 'tutor-2'],
    ['admin', 'admin-1'],
  ] as const)(
    '%s can complete lessons in an enrolled course',
    async (role, id) => {
      mocks.role = role;
      mocks.userId = id;
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('checkbox', { name: 'Lesson completed' }),
      );

      expect(mocks.request).toHaveBeenCalledWith(
        '/courses/course-1/lessons/lesson-2/progress',
        'access-token',
        expect.objectContaining({ method: 'PATCH' }),
      );
    },
  );

  it('does not request or write progress when the owner tutors previews a course', async () => {
    mocks.role = 'tutor';
    mocks.userId = 'tutor-1';
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText(
        'Tutor preview does not change your learning progress.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Functions/ }));

    expect(
      screen.queryByRole('checkbox', { name: 'Lesson completed' }),
    ).not.toBeInTheDocument();
    expect(
      mocks.request.mock.calls.some(([path]) => path.includes('/progress')),
    ).toBe(false);
  });
});
