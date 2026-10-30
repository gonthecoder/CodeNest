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

describe('QuestionBankWorkspace pending moderation', () => {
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
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <QuestionBankWorkspace items={[question]} tags={[tag]} token="token" />
      </QueryClientProvider>,
    );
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
});
