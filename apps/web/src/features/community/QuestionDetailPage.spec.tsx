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
import type { QuestionDetail } from '../../types/models';
import { QuestionDetailPage } from './QuestionDetailPage';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  signedIn: true,
  userId: 'reader-1',
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: mocks.signedIn ? 'access-token' : null,
    user: mocks.signedIn
      ? { id: mocks.userId, displayName: 'Reader', role: 'student' }
      : null,
  }),
}));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const detail: QuestionDetail = {
  question: {
    _id: 'question-1',
    title: 'How do promises work?',
    body: 'Please explain promise resolution.',
    authorId: { _id: 'author-1', displayName: 'Author', role: 'student' },
    tagIds: [],
    voteScore: 5,
    answerCount: 1,
    createdAt: '2026-09-30T00:00:00.000Z',
  },
  answers: [
    {
      _id: 'answer-1',
      questionId: 'question-1',
      body: 'A promise represents an eventual result.',
      authorId: { _id: 'author-2', displayName: 'Tutor', role: 'tutor' },
      voteScore: 3,
      createdAt: '2026-09-30T00:00:00.000Z',
    },
  ],
  comments: [],
};

type VoteResult = { voteScore: number; activeVote: number };
function deferredVote() {
  let resolve!: (value: VoteResult) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<VoteResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let voteResponse: ReturnType<typeof deferredVote>;
let storedVotes: Record<string, number>;

function renderPage(existingClient?: QueryClient) {
  const client =
    existingClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
  client.setQueryData(['questions', 'feed', 'sort=newest', 1], {
    pages: [{ items: [detail.question] }],
    pageParams: [null],
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/questions/question-1']}>
        <Routes>
          <Route path="/questions/:id" element={<QuestionDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('community vote feedback', () => {
  afterEach(cleanup);

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute('open');
    });
    mocks.signedIn = true;
    mocks.userId = 'reader-1';
    mocks.request.mockReset();
    voteResponse = deferredVote();
    storedVotes = {};
    mocks.request.mockImplementation((path: string) => {
      if (path.endsWith('/vote')) return voteResponse.promise;
      if (path === '/questions/question-1/my-votes')
        return Promise.resolve(storedVotes);
      if (path === '/questions/question-1') return Promise.resolve(detail);
      if (path === '/tags') return Promise.resolve([]);
      throw new Error(`Unexpected request: ${path}`);
    });
  });

  it('edits topic cards with existing selections, keyboard support and saved topic IDs', async () => {
    const tags = [
      {
        _id: 'javascript',
        name: 'JavaScript',
        slug: 'javascript',
        description: 'JavaScript fundamentals.',
      },
      {
        _id: 'react',
        name: 'React',
        slug: 'react',
        description: 'Build component-based interfaces.',
      },
    ];
    mocks.userId = 'author-1';
    mocks.request.mockImplementation(
      (path: string, _token: string, options?: RequestInit) => {
        if (path === '/tags') return Promise.resolve(tags);
        if (path.endsWith('/my-votes')) return Promise.resolve({});
        if (path === '/questions/question-1')
          return Promise.resolve(
            options?.method === 'PATCH'
              ? {}
              : {
                  ...detail,
                  question: { ...detail.question, tagIds: [tags[0]] },
                },
          );
        throw new Error(`Unexpected request: ${path}`);
      },
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    const javascript = screen.getByRole('checkbox', {
      name: /JavaScript fundamentals/,
    });
    const react = screen.getByRole('checkbox', {
      name: /Build component-based interfaces/,
    });
    expect(javascript).toBeChecked();
    expect(javascript.closest('label')).toHaveClass('tag-choice', 'selected');
    expect(react).not.toBeChecked();

    await user.click(javascript.closest('label')!);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.tab();
    expect(react).toHaveFocus();
    await user.keyboard(' ');
    expect(react).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(mocks.request).toHaveBeenCalledWith(
      '/questions/question-1',
      'access-token',
      {
        method: 'PATCH',
        body: JSON.stringify({
          title: detail.question.title,
          body: detail.question.body,
          tagIds: ['react'],
        }),
      },
    );
  });

  it('keeps report failures inside the dialog with the reason preserved for retry', async () => {
    const original = mocks.request.getMockImplementation()!;
    let failed = true;
    mocks.request.mockImplementation((path: string, ...args: unknown[]) =>
      path.endsWith('/report')
        ? failed
          ? Promise.reject(new Error('Report unavailable.'))
          : Promise.resolve({})
        : original(path, ...args),
    );
    renderPage();
    await userEvent.click(
      (await screen.findAllByRole('button', { name: 'Report' }))[0],
    );
    const dialog = screen.getByRole('dialog', { name: 'Report this question' });
    await userEvent.type(
      within(dialog).getByLabelText('Reason'),
      'This content is unsafe.',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Submit report' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Report unavailable.',
    );
    expect(within(dialog).getByLabelText('Reason')).toHaveValue(
      'This content is unsafe.',
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    failed = false;
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Submit report' }),
    );
    expect(
      await screen.findByText(
        'Thank you. Your report is now in the moderation queue.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['question', 'questions', 'question-1', 'author-1'],
    ['answer', 'answers', 'answer-1', 'author-2'],
    ['comment', 'comments', 'comment-1', 'reader-1'],
  ] as const)(
    'confirms %s removal and leaves a failed removal available for retry',
    async (label, type, targetId, owner) => {
      mocks.userId = owner;
      const original = mocks.request.getMockImplementation()!;
      mocks.request.mockImplementation((path: string, ...args: unknown[]) => {
        const options = args[1] as RequestInit | undefined;
        if (options?.method === 'DELETE')
          return Promise.reject(new Error('Removal unavailable.'));
        if (path === '/questions/question-1')
          return Promise.resolve({
            ...detail,
            comments: [
              {
                _id: 'comment-1',
                parentType: 'question',
                parentId: 'question-1',
                body: 'A useful comment.',
                authorId: {
                  _id: 'reader-1',
                  displayName: 'Reader',
                  role: 'student',
                },
                createdAt: '2026-10-01T00:00:00Z',
              },
            ],
          });
        return original(path, ...args);
      });
      renderPage();
      const remove = (
        await screen.findAllByRole('button', { name: /^Delete$/ })
      )[0];
      await userEvent.click(remove);
      expect(
        mocks.request.mock.calls.filter((call) => call[2]?.method === 'DELETE'),
      ).toHaveLength(0);
      let dialog = screen.getByRole('dialog', {
        name: `Delete this ${label}?`,
      });
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Cancel' }),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await userEvent.click(remove);
      dialog = screen.getByRole('dialog', { name: `Delete this ${label}?` });
      await userEvent.click(
        within(dialog).getByRole('button', { name: `Delete ${label}` }),
      );
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Removal unavailable.',
      );
      expect(
        within(dialog).getByRole('button', { name: `Delete ${label}` }),
      ).toBeEnabled();
      expect(mocks.request).toHaveBeenCalledWith(
        `/${type}/${targetId}`,
        'access-token',
        { method: 'DELETE' },
      );
    },
  );

  it('disables a pending comment and preserves its draft when posting fails', async () => {
    const original = mocks.request.getMockImplementation()!;
    const response = deferredVote();
    mocks.request.mockImplementation((path: string, ...args: unknown[]) =>
      path.endsWith('/comments') ? response.promise : original(path, ...args),
    );
    renderPage();
    await userEvent.click(
      (await screen.findAllByRole('button', { name: 'Add comment' }))[0],
    );
    const thread = screen.getByRole('region', { name: 'question comments' });
    const comment = within(thread).getByRole('textbox', { name: 'Comment' });
    await userEvent.type(comment, 'Please clarify this example.');
    await userEvent.click(
      within(thread).getByRole('button', { name: 'Post comment' }),
    );
    expect(
      within(thread).getByRole('button', { name: 'Posting…' }),
    ).toBeDisabled();
    expect(comment).toBeDisabled();
    response.reject(new Error('Comment unavailable.'));
    await waitFor(() => expect(comment).toBeEnabled());
    expect(comment).toHaveValue('Please clarify this example.');
    expect(
      within(thread).getByRole('button', { name: 'Post comment' }),
    ).toBeEnabled();
  });

  it('removes a restored upvote using the persisted selection for the optimistic score', async () => {
    storedVotes = { 'answer-1': 1 };
    renderPage();
    const heading = await screen.findByRole('heading', {
      name: 'How do promises work?',
    });
    expect(heading).toBeVisible();
    const upvote = screen.getAllByRole('button', { name: 'Upvote' })[1];
    await waitFor(() => expect(upvote).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(upvote);
    expect(screen.getByLabelText('2 votes')).toBeInTheDocument();
    expect(upvote).toHaveAttribute('aria-pressed', 'false');
    voteResponse.resolve({ voteScore: 2, activeVote: 0 });
    await waitFor(() => expect(upvote).toBeEnabled());
  });

  it('does not reuse another account selection from the query cache', async () => {
    storedVotes = { 'answer-1': 1 };
    const client = renderPage();
    await screen.findByRole('heading', { name: 'How do promises work?' });
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: 'Upvote' })[1],
      ).toHaveAttribute('aria-pressed', 'true'),
    );
    cleanup();
    mocks.userId = 'reader-2';
    storedVotes = {};
    renderPage(client);
    await screen.findByRole('heading', { name: 'How do promises work?' });
    const upvote = screen.getAllByRole('button', { name: 'Upvote' })[1];
    await waitFor(() => expect(upvote).toBeEnabled());
    expect(upvote).toHaveAttribute('aria-pressed', 'false');
  });

  it('blocks voting while the personal selection is unavailable', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path === '/questions/question-1/my-votes')
        return Promise.reject(new Error('Unable to load your votes.'));
      if (path === '/questions/question-1') return Promise.resolve(detail);
      if (path === '/tags') return Promise.resolve([]);
      throw new Error(`Unexpected request: ${path}`);
    });
    renderPage();
    await screen.findByText('Unable to load your votes.');
    for (const button of screen.getAllByRole('button', {
      name: /^(Upvote|Downvote)$/,
    }))
      expect(button).toBeDisabled();
    expect(
      mocks.request.mock.calls.filter(([path]) => path.endsWith('/vote')),
    ).toHaveLength(0);
  });

  it.each([
    ['question-1', 0, 'Upvote', 1],
    ['question-1', 0, 'Downvote', -1],
    ['answer-1', 1, 'Upvote', 1],
    ['answer-1', 1, 'Downvote', -1],
  ] as const)(
    'restores %s %s selection on a fresh page mount',
    async (targetId, index, direction, value) => {
      storedVotes = { [targetId]: value };
      renderPage();
      await screen.findByRole('heading', { name: 'How do promises work?' });
      await waitFor(() =>
        expect(
          screen.getAllByRole('button', { name: direction })[index],
        ).toHaveAttribute('aria-pressed', 'true'),
      );
      expect(mocks.request).toHaveBeenCalledWith(
        '/questions/question-1/my-votes',
        'access-token',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      cleanup();
      renderPage();
      await screen.findByRole('heading', { name: 'How do promises work?' });
      await waitFor(() =>
        expect(
          screen.getAllByRole('button', { name: direction })[index],
        ).toHaveAttribute('aria-pressed', 'true'),
      );
      expect(
        mocks.request.mock.calls.filter(([path]) => path.endsWith('/vote')),
      ).toHaveLength(0);
    },
  );

  it.each([
    ['question', 0, 'Upvote', 6, 1],
    ['question', 0, 'Downvote', 4, -1],
    ['answer', 1, 'Upvote', 4, 1],
    ['answer', 1, 'Downvote', 2, -1],
  ] as const)(
    'updates %s %s %s before a slow request completes',
    async (_target, index, buttonName, score, activeVote) => {
      renderPage();
      await screen.findByRole('heading', { name: 'How do promises work?' });

      const button = screen.getAllByRole('button', { name: buttonName })[index];
      await userEvent.click(button);

      expect(screen.getByLabelText(`${score} votes`)).toBeInTheDocument();
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(button).toBeDisabled();
      await userEvent.click(button);
      expect(
        mocks.request.mock.calls.filter(([path]) => path.endsWith('/vote')),
      ).toHaveLength(1);

      voteResponse.resolve({ voteScore: score, activeVote });
      await waitFor(() => expect(button).toBeEnabled());
      expect(
        mocks.request.mock.calls.filter(
          ([path]) => path === '/questions/question-1',
        ),
      ).toHaveLength(1);
    },
  );

  it('uses the server score and updates the cached question list', async () => {
    const client = renderPage();
    await screen.findByRole('heading', { name: 'How do promises work?' });
    const button = screen.getAllByRole('button', { name: 'Upvote' })[0];
    await userEvent.click(button);
    expect(screen.getByLabelText('6 votes')).toBeInTheDocument();

    // The server can know about an earlier vote or votes from other readers.
    voteResponse.resolve({ voteScore: 8, activeVote: 0 });

    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.getByLabelText('8 votes')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(
      client.getQueryData(['questions', 'feed', 'sort=newest', 1]),
    ).toEqual({
      pages: [{ items: [{ ...detail.question, voteScore: 8 }] }],
      pageParams: [null],
    });
  });

  it('handles removing and switching votes immediately', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'How do promises work?' });
    const upvote = screen.getAllByRole('button', { name: 'Upvote' })[0];
    const downvote = screen.getAllByRole('button', { name: 'Downvote' })[0];
    await userEvent.click(upvote);
    voteResponse.resolve({ voteScore: 6, activeVote: 1 });
    await waitFor(() => expect(upvote).toBeEnabled());

    voteResponse = deferredVote();
    await userEvent.click(upvote);
    expect(screen.getByLabelText('5 votes')).toBeInTheDocument();
    expect(upvote).toHaveAttribute('aria-pressed', 'false');
    voteResponse.resolve({ voteScore: 5, activeVote: 0 });
    await waitFor(() => expect(upvote).toBeEnabled());

    voteResponse = deferredVote();
    await userEvent.click(downvote);
    voteResponse.resolve({ voteScore: 4, activeVote: -1 });
    await waitFor(() => expect(upvote).toBeEnabled());

    voteResponse = deferredVote();
    await userEvent.click(upvote);
    expect(screen.getByLabelText('6 votes')).toBeInTheDocument();
    expect(downvote).toHaveAttribute('aria-pressed', 'false');
    voteResponse.resolve({ voteScore: 6, activeVote: 1 });
    await waitFor(() => expect(upvote).toBeEnabled());
  });

  it.each([
    [0, 5],
    [1, 3],
  ])(
    'restores target %s after the server rejects its vote',
    async (index, score) => {
      renderPage();
      await screen.findByRole('heading', { name: 'How do promises work?' });
      const button = screen.getAllByRole('button', { name: 'Upvote' })[index];
      await userEvent.click(button);
      expect(screen.getByLabelText(`${score + 1} votes`)).toBeInTheDocument();

      voteResponse.reject(new Error('Vote could not be saved.'));

      await waitFor(() => expect(button).toBeEnabled());
      expect(screen.getByLabelText(`${score} votes`)).toBeInTheDocument();
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByText('Vote could not be saved.')).toBeInTheDocument();
    },
  );

  it('does not change the score for a signed-out visitor', async () => {
    mocks.signedIn = false;
    renderPage();
    await screen.findByRole('heading', { name: 'How do promises work?' });
    expect(
      mocks.request.mock.calls.filter(([path]) => path.endsWith('/my-votes')),
    ).toHaveLength(0);
    const button = screen.getAllByRole('button', { name: 'Upvote' })[0];
    await userEvent.click(button);
    expect(screen.getByLabelText('5 votes')).toBeInTheDocument();

    voteResponse.reject(new Error('Unauthorized'));

    expect(
      await screen.findByText('Sign in to vote on community content.'),
    ).toBeInTheDocument();
  });
});
