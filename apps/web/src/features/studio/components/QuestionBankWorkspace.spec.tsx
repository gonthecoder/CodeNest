import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../../api';
import type { BankItem } from '../../../types/models';
import { QuestionBankWorkspace } from './QuestionBankWorkspace';

vi.mock('../../../api', () => ({ request: vi.fn() }));
const tag = {
  _id: 'react',
  name: 'React',
  slug: 'react',
  description: 'React basics',
};
const question: BankItem = {
  _id: 'q1',
  stem: 'Which hook stores local state?',
  options: ['useState', 'useEffect'],
  answerIndex: 0,
  explanation: 'useState stores local state.',
  learningOutcome: 'Understand state',
  status: 'draft',
  difficulty: 'beginner',
  tagId: tag,
  source: 'seed',
};

function renderBank(usedQuestionIds = new Set<string>()) {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <QuestionBankWorkspace
        items={[question]}
        tags={[tag]}
        usedQuestionIds={usedQuestionIds}
        token="token"
      />
    </QueryClientProvider>,
  );
}

describe('QuestionBankWorkspace', () => {
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  it('blocks duplicate or conflicting moderation and allows retry after failure', async () => {
    let reject!: (error: Error) => void;
    vi.mocked(request).mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    renderBank();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.getByRole('button', { name: 'Approving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(request).toHaveBeenCalledTimes(1);
    reject(new Error('Approval unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Approval unavailable',
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('requires an explicit answer and saves a manually entered draft', async () => {
    vi.mocked(request).mockResolvedValueOnce({});
    renderBank();
    const user = userEvent.setup();
    const options = ['useEffect', 'useState', 'useMemo', 'useRef'];
    await user.selectOptions(screen.getByLabelText('Topic'), tag._id);
    await user.type(screen.getByLabelText('Learning outcome'), 'Explain state');
    await user.type(screen.getByLabelText('Question stem'), question.stem);
    for (const [index, option] of options.entries()) {
      await user.type(screen.getByLabelText(`Option ${index + 1}`), option);
    }
    await user.type(
      screen.getByLabelText('Explanation', { selector: 'textarea' }),
      question.explanation,
    );
    const save = screen.getByRole('button', { name: 'Save draft' });
    await user.click(save);
    expect(request).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('radio', { name: 'Mark option 2 correct' }),
    );
    await user.click(save);
    expect(request).toHaveBeenCalledWith('/question-bank', 'token', {
      method: 'POST',
      body: JSON.stringify({
        tagId: tag._id,
        learningOutcome: 'Explain state',
        difficulty: 'beginner',
        stem: question.stem,
        options,
        answerIndex: 1,
        explanation: question.explanation,
      }),
    });
    expect(await screen.findByText(/Question saved as a draft/)).toBeVisible();
    expect(
      screen.getByRole('radio', { name: 'Mark option 2 correct' }),
    ).not.toBeChecked();
  });

  it('keeps quiz questions visible while preventing changes to them', async () => {
    renderBank(new Set([question._id]));
    expect(screen.getByText(/Used in a quiz/)).toBeVisible();
    const user = userEvent.setup();
    for (const name of ['Edit', 'Approve', 'Reject']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      await user.click(button);
    }
    expect(request).not.toHaveBeenCalled();
  });
});
