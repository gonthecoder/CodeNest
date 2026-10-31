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

function renderPage(element: React.ReactNode) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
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
    let reject!: (reason: Error) => void;
    let response = new Promise((_, rejectResponse) => {
      reject = rejectResponse;
    });
    mocks.request.mockImplementation((path: string) =>
      path.endsWith('/attempts') ? response : Promise.resolve(quiz),
    );
    renderPage(<QuizAttemptPage />);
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
    expect(mocks.request).toHaveBeenLastCalledWith(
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
});
