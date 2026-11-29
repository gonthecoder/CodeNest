import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizAttemptPage, QuizzesPage } from './AssessmentPages';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({ token: 'token', user: { id: 'student-1' } }),
}));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const quiz = {
  id: 'quiz-1',
  title: 'TypeScript assessment',
  tags: [],
  questions: [{ id: 'q1', stem: 'Pick an option', options: ['One', 'Two'] }],
};

function renderPage(
  element: React.ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/quizzes/quiz-1']}>
        <Routes>
          <Route path="/quizzes/:id" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('assessment feedback', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.request.mockReset();
  });

  it('does not show an empty assessment catalogue when loading failed and can retry', async () => {
    mocks.request
      .mockRejectedValueOnce(new Error('Assessments unavailable.'))
      .mockResolvedValue([]);
    renderPage(<QuizzesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessments unavailable.',
    );
    expect(
      screen.queryByText('Assessments are being prepared'),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry assessments' }),
    );
    expect(
      await screen.findByText('Assessments are being prepared'),
    ).toBeInTheDocument();
  });

  it('locks the submitted choices, preserves answers on failure and focuses the successful result', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const roadmapKey = ['learning-roadmap', 'student-1'];
    const historyKey = ['learning-chat', 'student-1', 'conversation-1'];
    const active = { active: { id: 'accepted-plan', version: 1 } };
    const history = { pages: [{ items: ['Saved conversation'] }] };
    client.setQueryData(roadmapKey, active);
    client.setQueryData(historyKey, history);
    let reject!: (reason: Error) => void;
    let response = new Promise((_, rejectResponse) => {
      reject = rejectResponse;
    });
    mocks.request.mockImplementation((path: string) =>
      path.endsWith('/attempts')
        ? response
        : Promise.resolve(path === '/me/learning-roadmap' ? active : quiz),
    );
    renderPage(<QuizAttemptPage />, client);
    const one = await screen.findByRole('radio', { name: 'One' });
    expect(screen.getByRole('status')).toHaveTextContent(
      '0 of 1 questions answered',
    );
    await userEvent.click(one);
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit assessment' }),
    );
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    expect(one).toBeDisabled();
    reject(new Error('Submission unavailable.'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Submission unavailable.',
    );
    expect(one).toBeChecked();
    expect(one).toBeEnabled();
    expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(historyKey)?.isInvalidated).toBe(false);
    response = Promise.resolve({
      attempt: { score: 100 },
      feedback: [],
      recommendations: [],
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit assessment' }),
    );
    const heading = await screen.findByRole('heading', {
      name: 'Here is your next-study evidence',
    });
    await waitFor(() => expect(heading).toHaveFocus());
    await screen.findByRole('button', { name: 'Get roadmap suggestions' });
    expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true);
    expect(client.getQueryData(roadmapKey)).toEqual(active);
    expect(client.getQueryData(historyKey)).toEqual(history);
    expect(
      mocks.request.mock.calls.some(
        ([path]) =>
          path === '/me/learning-roadmap/proposals' ||
          path === '/me/learning-roadmap/recommendations' ||
          path === '/me/learning-chat/messages',
      ),
    ).toBe(false);
    expect(mocks.request).toHaveBeenCalledWith(
      '/quizzes/quiz-1/attempts',
      'token',
      {
        method: 'POST',
        body: JSON.stringify({
          answers: [{ questionId: 'q1', answerIndex: 0 }],
        }),
      },
    );
  });

  it.each([true, false])(
    'keeps the quiz result independent of roadmap suggestions (accepted=%s)',
    async (accepted) => {
      const rule = {
        course: { id: 'rule', title: 'Standard course' },
        breakdown: { total: 50 },
        evidence: [],
        explanation: 'Rule reason',
      };
      let answer = {
        mode: 'AI',
        roadmapId: 'accepted-plan',
        roadmapVersion: 1,
        courses: [
          {
            courseId: 'roadmap',
            title: 'Roadmap course',
            reason: 'Reviewed course description',
            available: true,
          },
        ],
      } as unknown;
      mocks.request.mockImplementation(async (path: string) => {
        if (path.endsWith('/attempts'))
          return {
            attempt: { score: 80 },
            feedback: [],
            recommendations: [rule],
          };
        if (path === '/me/learning-roadmap')
          return {
            active: accepted ? { id: 'accepted-plan', version: 1 } : null,
          };
        if (path === '/me/learning-roadmap/recommendations') return answer;
        return quiz;
      });
      renderPage(<QuizAttemptPage />);
      await userEvent.click(await screen.findByRole('radio', { name: 'One' }));
      await userEvent.click(
        screen.getByRole('button', { name: 'Submit assessment' }),
      );
      expect(await screen.findByText('Standard course')).toBeVisible();
      expect(
        mocks.request.mock.calls.filter(
          ([path]) => path === '/me/learning-roadmap/recommendations',
        ),
      ).toHaveLength(0);
      if (!accepted) {
        await waitFor(() =>
          expect(
            mocks.request.mock.calls.some(
              ([path]) => path === '/me/learning-roadmap',
            ),
          ).toBe(true),
        );
        expect(
          screen.queryByRole('button', { name: 'Get roadmap suggestions' }),
        ).not.toBeInTheDocument();
        return;
      }
      await userEvent.click(
        await screen.findByRole('button', { name: 'Get roadmap suggestions' }),
      );
      expect(await screen.findByText('Roadmap course')).toBeVisible();
      expect(screen.queryByText('/100 suitability')).not.toBeInTheDocument();
      answer = {
        mode: 'RULE_BASED',
        reason: 'PROVIDER_UNAVAILABLE',
        courses: [],
      };
      await userEvent.click(
        screen.getByRole('button', { name: 'Get roadmap suggestions' }),
      );
      expect(await screen.findByText('Standard course')).toBeVisible();
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Showing standard suggestions',
      );
    },
  );
});
