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
import { resetAssessmentQueries } from './assessment-queries';
import { ComprehensiveAssessmentCard } from './ComprehensiveAssessmentCard';
import { ComprehensiveAttemptPage } from './ComprehensiveAttemptPage';
import {
  comprehensivePath,
  type ComprehensiveSummary,
  type InProgressAttempt,
  type SubmittedAssessment,
} from './comprehensive-assessment';
import {
  readComprehensiveDraft,
  saveComprehensiveDraft,
} from './comprehensive-draft';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  auth: { user: { id: 'user-1' }, token: 'token-1' },
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const track = { id: 'full-stack-foundations', title: 'Full-Stack Foundations' };
const rules = { overallPercent: 80, topicPercent: 50, intermediatePercent: 75 };
const base = {
  id: 'attempt-1',
  track,
  rules,
  blueprintVersion: 'full-stack-foundations-v1',
  policyVersion: 'overall-provisional-v1',
  startedAt: '2026-11-15T05:00:00.000Z',
  expiresAt: '2026-11-16T05:00:00.000Z',
};
const summary: ComprehensiveSummary = {
  ...base,
  topics: [
    'JavaScript',
    'TypeScript',
    'React',
    'Node.js',
    'REST API',
    'MongoDB',
    'Testing',
  ],
  questionCount: 28,
  readiness: { ready: true, shortages: [] },
  activeAttemptId: null,
  latestResult: null,
  achievement: null,
};
const attempt: InProgressAttempt = {
  ...base,
  status: 'in-progress',
  questions: [
    {
      id: 'q1',
      topic: { slug: 'typescript', name: 'TypeScript' },
      stem: 'Choose the TypeScript result.',
      options: ['First answer', 'Second answer'],
    },
    {
      id: 'q2',
      topic: { slug: 'testing', name: 'Testing' },
      stem: 'Choose the testing result.',
      options: ['Testing one', 'Testing two'],
    },
  ],
};
const passed: SubmittedAssessment = {
  ...base,
  status: 'submitted',
  submittedAt: '2026-11-15T05:08:00.000Z',
  passed: true,
  score: { correct: 23, total: 28 },
  intermediate: { correct: 12, total: 16 },
  topics: [
    { slug: 'testing', name: 'Testing', correct: 2, total: 4, passed: true },
  ],
  conditions: { overall: true, topics: true, intermediate: true },
  achievement: {
    attemptId: base.id,
    achievedAt: '2026-11-15T05:08:00.000Z',
    trackId: track.id,
    policyVersion: base.policyVersion,
  },
};
const attemptUrl = `${comprehensivePath}/attempts/${base.id}`;

function renderAssessment(
  path = '/learning',
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const element = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/learning" element={<ComprehensiveAssessmentCard />} />
          <Route
            path="/learning/comprehensive-assessment/:attemptId"
            element={<ComprehensiveAttemptPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(element()), client, element };
}

const attemptPage = '/learning/comprehensive-assessment/attempt-1';

describe('comprehensive assessment', () => {
  beforeEach(() => {
    mocks.auth.user.id = 'user-1';
    mocks.auth.token = 'token-1';
    mocks.request.mockReset();
    sessionStorage.clear();
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  });
  afterEach(cleanup);

  it('offers retry and starts only after the assessment is ready', async () => {
    let ready = false;
    mocks.request.mockRejectedValueOnce(
      new Error('Assessment overview unavailable'),
    );
    mocks.request.mockImplementation(async (path: string) => {
      if (path === comprehensivePath)
        return { ...summary, readiness: { ready, shortages: [] } };
      if (path === `${comprehensivePath}/attempts` || path === attemptUrl)
        return attempt;
      throw new Error(`Unexpected path ${path}`);
    });
    const { client } = renderAssessment();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Assessment overview unavailable',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry assessment overview' }),
    );
    expect(
      await screen.findByText('A new assessment is currently unavailable.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Start Assessment' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Not assessed yet')).toBeInTheDocument();
    ready = true;
    await client.invalidateQueries({
      queryKey: ['comprehensive-assessment', 'user-1'],
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Start Assessment' }),
    );
    expect(
      await screen.findByRole('radio', { name: 'First answer' }),
    ).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      `${comprehensivePath}/attempts`,
      'token-1',
      { method: 'POST' },
    );
  });

  it('continues an existing attempt and restores choices and cursor after refresh', async () => {
    mocks.request.mockImplementation(async (path: string) =>
      path === comprehensivePath
        ? { ...summary, activeAttemptId: attempt.id }
        : attempt,
    );
    const first = renderAssessment();
    const resume = await screen.findByRole('link', {
      name: 'Continue Assessment',
    });
    expect(resume).toHaveAttribute('href', attemptPage);
    await userEvent.click(resume);
    expect(
      await screen.findByText(
        'For TypeScript questions, assume compiler strict mode (strictNullChecks enabled).',
      ),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: 'Second answer' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Next question' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Question 2 of 2 · Testing · 1 answered',
    );
    first.unmount();
    renderAssessment(attemptPage);
    expect(
      await screen.findByRole('radio', { name: 'Testing one' }),
    ).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Jump to question' }),
      '0',
    );
    expect(screen.getByRole('radio', { name: 'Second answer' })).toBeChecked();
  });

  it('confirms submission, preserves choices on failure, then renders the canonical result', async () => {
    let submissionCalls = 0;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === `${attemptUrl}/submit`) {
        submissionCalls += 1;
        if (submissionCalls === 1) throw new Error('Connection lost');
        return passed;
      }
      return submissionCalls === 2 ? passed : attempt;
    });
    const { client } = renderAssessment(attemptPage);
    client.setQueryData(['skill-estimates', 'user-1'], { retained: true });
    await userEvent.click(
      await screen.findByRole('radio', { name: 'First answer' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Next question' }),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Testing two' }));
    async function confirm() {
      await userEvent.click(
        screen.getByRole('button', { name: 'Submit assessment' }),
      );
      const dialog = within(
        screen.getByRole('dialog', { name: 'Submit assessment?' }),
      );
      await userEvent.click(
        dialog.getByRole('button', { name: 'Confirm submission' }),
      );
    }
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Connection lost',
    );
    expect(screen.getByRole('radio', { name: 'Testing two' })).toBeChecked();
    await confirm();
    const heading = await screen.findByRole('heading', { name: 'Passed' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(
      screen.getByText('CodeNest Skill Achievement (Provisional)'),
    ).toBeInTheDocument();
    expect(screen.getByText('23/28 correct')).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      `${attemptUrl}/submit`,
      'token-1',
      {
        method: 'POST',
        body: JSON.stringify({
          answers: [
            { questionId: 'q1', answerIndex: 0 },
            { questionId: 'q2', answerIndex: 1 },
          ],
        }),
      },
    );
    expect(
      readComprehensiveDraft('user-1', base.id, attempt.questions).answers,
    ).toEqual({});
    expect(
      client.getQueryState(['skill-estimates', 'user-1'])?.isInvalidated,
    ).toBe(false);
  });

  it('shows the failing server rule and recommends review without presenting an achievement', async () => {
    mocks.request.mockResolvedValue({
      ...passed,
      passed: false,
      conditions: { overall: true, topics: true, intermediate: false },
      achievement: null,
    });
    renderAssessment(attemptPage);
    expect(
      await screen.findByRole('heading', { name: 'Not passed' }),
    ).toBeVisible();
    expect(
      screen.getByText(/Not met · At least 75% on Intermediate questions/),
    ).toBeVisible();
    expect(screen.getByText('Testing · 2/4 correct · Met')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Topics to review' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Review Topics' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('CodeNest Skill Achievement (Provisional)'),
    ).not.toBeInTheDocument();
  });

  it('does not reuse an authenticated attempt or draft after the account changes', async () => {
    mocks.request.mockImplementation(async (_path: string, token: string) => {
      if (token === 'token-1') return attempt;
      throw Object.assign(new Error('Unavailable'), { status: 404 });
    });
    saveComprehensiveDraft({
      ownerId: 'user-1',
      attemptId: base.id,
      position: 0,
      answers: { q1: 1 },
    });
    const view = renderAssessment(attemptPage);
    expect(
      await screen.findByRole('radio', { name: 'Second answer' }),
    ).toBeChecked();
    mocks.auth.user.id = 'user-2';
    mocks.auth.token = 'token-2';
    view.rerender(view.element());
    expect(
      await screen.findByRole('heading', { name: 'Assessment unavailable' }),
    ).toBeVisible();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(
      readComprehensiveDraft('user-2', base.id, attempt.questions).answers,
    ).toEqual({});
  });

  it('reloads an expired attempt after a submit conflict and offers a new start', async () => {
    let expired = false;
    mocks.request.mockImplementation(async (path: string) => {
      if (path.endsWith('/submit')) {
        expired = true;
        throw Object.assign(new Error('This assessment attempt has expired.'), {
          status: 409,
        });
      }
      return expired ? { ...base, status: 'expired' } : attempt;
    });
    saveComprehensiveDraft({
      ownerId: 'user-1',
      attemptId: base.id,
      position: 0,
      answers: { q1: 0, q2: 1 },
    });
    renderAssessment(attemptPage);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Submit assessment' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm submission' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Assessment expired' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Go to My Learning' }),
    ).toHaveAttribute('href', '/learning');
    expect(
      readComprehensiveDraft('user-1', base.id, attempt.questions).answers,
    ).toEqual({});
  });

  it('clears comprehensive caches and draft for the affected account only', async () => {
    const client = new QueryClient();
    client.setQueryData(
      ['comprehensive-assessment', 'user-1', 'attempt', base.id],
      passed,
    );
    client.setQueryData(['comprehensive-assessment', 'user-2'], summary);
    saveComprehensiveDraft({
      ownerId: 'user-1',
      attemptId: base.id,
      position: 0,
      answers: { q1: 1 },
    });
    await resetAssessmentQueries(client, 'user-1');
    expect(
      client.getQueryData([
        'comprehensive-assessment',
        'user-1',
        'attempt',
        base.id,
      ]),
    ).toBeUndefined();
    expect(
      readComprehensiveDraft('user-1', base.id, attempt.questions).answers,
    ).toEqual({});
    expect(client.getQueryData(['comprehensive-assessment', 'user-2'])).toEqual(
      summary,
    );
  });
});
