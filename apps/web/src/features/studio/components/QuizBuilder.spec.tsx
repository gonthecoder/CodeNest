import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../../api';
import type { BankItem, TutorQuiz } from '../../../types/models';
import { QuizBuilder } from './QuizBuilder';

vi.mock('../../../api', () => ({ request: vi.fn() }));

describe('QuizBuilder', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  });
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  const tag = {
    _id: 'react',
    name: 'React',
    slug: 'react',
    description: 'Components, state and accessible interfaces.',
  };
  const approvedQuestion: BankItem = {
    _id: 'question-1',
    stem: 'Which hook stores local component state?',
    options: ['useState', 'useEffect', 'useMemo', 'useRef'],
    answerIndex: 0,
    explanation: 'useState stores local component state.',
    learningOutcome: 'Identify the purpose of common React hooks.',
    status: 'approved',
    difficulty: 'beginner',
    tagId: tag,
    source: 'seed',
  };
  const quiz: TutorQuiz = {
    _id: 'quiz-1',
    title: 'React check-in',
    published: true,
    tagIds: [tag],
    questionIds: [approvedQuestion._id, 'unavailable-question'],
  };

  const renderBuilder = (items: BankItem[] = [], quizzes: TutorQuiz[] = []) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <QuizBuilder
          items={items}
          courses={[]}
          quizzes={quizzes}
          tags={[tag]}
          token="token"
          ownerId="tutor-1"
        />
      </QueryClientProvider>,
    );
    return client;
  };

  it('renders compact topic options and exposes their selected state', async () => {
    renderBuilder();
    const user = userEvent.setup();
    const topic = screen.getByRole('checkbox', { name: /React/ });
    const card = topic.closest('label');

    expect(card).toHaveClass('studio-topic-option');
    expect(
      screen.queryByText('Components, state and accessible interfaces.'),
    ).not.toBeInTheDocument();

    await user.click(topic);

    expect(topic).toBeChecked();
    expect(card).toHaveClass('selected');
  });

  it('renders approved questions as selectable cards with visible metadata', async () => {
    renderBuilder([approvedQuestion]);
    const user = userEvent.setup();
    const question = screen.getByRole('checkbox', {
      name: /Which hook stores local component state\?/,
    });
    const card = question.closest('label');

    expect(card).toHaveClass('question-pick');
    expect(within(card as HTMLElement).getByText('React')).toBeVisible();
    expect(within(card as HTMLElement).getByText('beginner')).toBeVisible();

    await user.click(question);

    expect(question).toBeChecked();
    expect(card).toHaveClass('selected');
  });

  it('copies eligible selections into the builder and only publishes on submit', async () => {
    vi.mocked(request).mockResolvedValueOnce({});
    const client = renderBuilder(
      [approvedQuestion],
      [{ ...quiz, published: false }],
    );
    const estimatesKey = ['skill-estimates', 'tutor-1'];
    client.setQueryData(estimatesKey, []);
    const user = userEvent.setup();
    expect(screen.getByText('Archived')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: `Archive ${quiz.title}` }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: `Duplicate ${quiz.title}` }),
    );
    expect(screen.getByLabelText('Quiz title')).toHaveValue(
      `${quiz.title} (copy)`,
    );
    expect(screen.getByRole('checkbox', { name: /Which hook/ })).toBeChecked();
    expect(
      screen.getByText(
        /Unavailable questions, topics or course links were skipped/,
      ),
    ).toBeVisible();
    expect(request).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Publish quiz' }));
    expect(request).toHaveBeenCalledWith('/quizzes', 'token', {
      method: 'POST',
      body: JSON.stringify({
        title: `${quiz.title} (copy)`,
        tagIds: [tag._id],
        questionIds: [approvedQuestion._id],
      }),
    });
    expect(await screen.findByText(/Quiz published/)).toBeVisible();
    expect(client.getQueryState(estimatesKey)?.isInvalidated).toBe(true);
  });

  it('archives a published quiz only after confirmation', async () => {
    vi.mocked(request).mockResolvedValueOnce({});
    const client = renderBuilder([], [quiz]);
    const estimatesKey = ['skill-estimates', 'tutor-1'];
    const otherOwnerKey = ['skill-estimates', 'student-1'];
    client.setQueryData(estimatesKey, []);
    client.setQueryData(otherOwnerKey, []);
    const user = userEvent.setup();
    const archive = screen.getByRole('button', {
      name: `Archive ${quiz.title}`,
    });
    await user.click(archive);
    let dialog = screen.getByRole('dialog', { name: 'Archive quiz?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(request).not.toHaveBeenCalled();
    await user.click(archive);
    dialog = screen.getByRole('dialog', { name: 'Archive quiz?' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Archive quiz' }),
    );
    expect(request).toHaveBeenCalledWith('/quizzes/quiz-1/archive', 'token', {
      method: 'POST',
    });
    expect(await screen.findByText(/Quiz archived/)).toBeVisible();
    expect(client.getQueryState(estimatesKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherOwnerKey)?.isInvalidated).toBe(false);
  });
});
