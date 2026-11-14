import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Question } from '../../types/models';
import { AskQuestionPage, QuestionCard, QuestionsPage } from './CommunityPages';
import { SocketContext } from '../../socket';
import type { Socket } from 'socket.io-client';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'token',
    user: { id: 'student-1', role: 'student' },
    loading: false,
  }),
}));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const emptyPage = {
  items: [],
  nextCursor: null,
  hasNextPage: false,
  headCursor: 'head',
};

function renderPage(
  element: React.ReactNode,
  path = '/questions',
  socket: Socket | null = null,
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <SocketContext.Provider value={socket}>
          {element}
        </SocketContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('community feedback states', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.request.mockReset();
  });

  it('keeps a draft while topics fail, then retries the required picker', async () => {
    mocks.request
      .mockRejectedValueOnce(new Error('Topics unavailable.'))
      .mockResolvedValue([
        {
          _id: 'react',
          name: 'React',
          description: 'React components',
          slug: 'react',
        },
      ]);
    renderPage(<AskQuestionPage />);
    await userEvent.type(
      screen.getByLabelText('Question title'),
      'Why does this effect run twice?',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Topics unavailable.',
    );
    expect(
      screen.getByRole('button', { name: 'Publish question' }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Retry topics' }));
    await userEvent.click(
      await screen.findByRole('checkbox', { name: /React components/ }),
    );
    expect(
      screen.getByRole('button', { name: 'Publish question' }),
    ).toBeEnabled();
    expect(screen.getByLabelText('Question title')).toHaveValue(
      'Why does this effect run twice?',
    );
  });

  it('shows a topic loading state and keeps publishing disabled', () => {
    mocks.request.mockReturnValue(new Promise(() => {}));
    renderPage(<AskQuestionPage />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Gathering your learning space',
    );
    expect(
      screen.getByRole('button', { name: 'Publish question' }),
    ).toBeDisabled();
  });

  it('separates failed question loading from a genuine empty result and retries', async () => {
    let failed = true;
    mocks.request.mockImplementation((path: string) =>
      path === '/tags'
        ? Promise.resolve([])
        : failed
          ? Promise.reject(new Error('Questions unavailable.'))
          : Promise.resolve(emptyPage),
    );
    renderPage(<QuestionsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Questions unavailable.',
    );
    expect(screen.queryByText('No matching questions')).not.toBeInTheDocument();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry questions' }),
    );
    expect(
      await screen.findByText('No matching questions'),
    ).toBeInTheDocument();
  });

  it('debounces a single-character search and resets to page one', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags') return Promise.resolve([]);
      return Promise.resolve(emptyPage);
    });
    renderPage(<QuestionsPage />, '/questions?page=2');
    expect(await screen.findByText('No matching questions')).toBeVisible();

    const search = screen.getByRole('searchbox', { name: 'Search questions' });
    fireEvent.change(search, { target: { value: 'C++' } });
    fireEvent.change(search, { target: { value: ' L ' } });
    expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
      '/questions/feed?sort=newest&page=2',
    );
    await waitFor(() =>
      expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
        '/questions/feed?q=L&sort=newest',
      ),
    );
    expect(
      mocks.request.mock.calls
        .map(([path]) => path)
        .filter((path) => path.includes('q=')),
    ).toEqual(['/questions/feed?q=L&sort=newest']);
  });

  it('restores a shared Popular page and resets pagination when the topic or sort changes', async () => {
    const user = userEvent.setup();
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags')
        return Promise.resolve([
          { _id: 'react', name: 'React', slug: 'react' },
        ]);
      return Promise.resolve(emptyPage);
    });
    renderPage(<QuestionsPage />, '/questions?q=state&sort=votes&page=2');
    expect(
      await screen.findByRole('button', { name: 'Back to first questions' }),
    ).toBeVisible();
    expect(
      screen.getByRole('searchbox', { name: 'Search questions' }),
    ).toHaveValue('state');
    const sort = screen.getByRole('combobox', { name: 'Sort questions' });
    expect(sort).toHaveDisplayValue('Popular');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by topic' }),
      'react',
    );
    await user.selectOptions(sort, 'unanswered');
    await waitFor(() =>
      expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
        '/questions/feed?q=state&tag=react&sort=unanswered',
      ),
    );
  });

  it('reconciles reconnects, keeps the banner on refresh failure and removes listeners', async () => {
    const handlers = new Map<string, (event?: unknown) => void>();
    const socket = {
      connected: false,
      on: (event: string, fn: (event?: unknown) => void) =>
        handlers.set(event, fn),
      off: (event: string, fn: (event?: unknown) => void) => {
        if (handlers.get(event) === fn) handlers.delete(event);
      },
    } as unknown as Socket;
    let loads = 0;
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags') return Promise.resolve([]);
      if (path.includes('since='))
        return Promise.resolve({ hasNewQuestions: true });
      if (++loads === 2) return Promise.reject(new Error('Refresh failed.'));
      return Promise.resolve({
        ...emptyPage,
        headCursor: loads === 1 ? 'head' : 'next-head',
      });
    });
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    try {
      const view = renderPage(
        <QuestionsPage />,
        '/questions?q=state&tag=react',
        socket,
      );
      await screen.findByText('No matching questions');
      act(() =>
        handlers.get('question:created')?.({
          questionId: 'q1',
          tagIds: ['other'],
        }),
      );
      expect(
        mocks.request.mock.calls.some(([path]) => path.includes('since=')),
      ).toBe(false);
      act(() => handlers.get('session:ready')?.());
      expect(await screen.findByText('New questions available')).toBeVisible();
      await userEvent.click(
        screen.getByRole('button', { name: 'Show new questions' }),
      );
      expect(await screen.findByText('Refresh failed.')).toBeVisible();
      expect(screen.getByText('No matching questions')).toBeVisible();
      await userEvent.click(
        screen.getByRole('button', { name: 'Show new questions' }),
      );
      await waitFor(() =>
        expect(
          screen.queryByText('New questions available'),
        ).not.toBeInTheDocument(),
      );
      view.unmount();
      expect(handlers.size).toBe(0);
    } finally {
      scroll.mockRestore();
    }
  });

  it('loads the next cursor once and deduplicates the same question across pages', async () => {
    const question = {
      _id: 'q1',
      title: 'First question',
      body: 'Some question body',
      voteScore: 0,
      answerCount: 0,
      tagIds: [],
    };
    let visible: IntersectionObserverCallback | undefined;
    const observer = { observe: vi.fn(), disconnect: vi.fn() };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          visible = callback;
        }
        observe = observer.observe;
        disconnect = observer.disconnect;
      },
    );
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    let resolveMore: ((page: object) => void) | undefined;
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags') return Promise.resolve([]);
      if (path.includes('cursor=next'))
        return new Promise((resolve) => {
          resolveMore = resolve;
        });
      return Promise.resolve({
        ...emptyPage,
        items: [question],
        hasNextPage: true,
        nextCursor: 'next',
      });
    });
    try {
      renderPage(<QuestionsPage />);
      await screen.findByRole('button', { name: 'Load more questions' });
      await waitFor(() => expect(observer.observe).toHaveBeenCalled());
      act(() => {
        visible?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          observer as unknown as IntersectionObserver,
        );
        visible?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          observer as unknown as IntersectionObserver,
        );
      });
      await waitFor(() => expect(resolveMore).toBeDefined());
      expect(
        mocks.request.mock.calls.filter(([path]) =>
          path.includes('cursor=next'),
        ),
      ).toHaveLength(1);
      act(() =>
        resolveMore?.({
          ...emptyPage,
          items: [
            question,
            { ...question, _id: 'q2', title: 'Second question' },
          ],
        }),
      );
      expect(
        await screen.findByText('You’ve reached the end of the feed.'),
      ).toBeVisible();
      expect(screen.getAllByText('First question')).toHaveLength(1);
      expect(screen.getByText('Second question')).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
      scroll.mockRestore();
    }
  });
});

describe('QuestionCard', () => {
  afterEach(cleanup);

  const question: Question = {
    _id: 'question-1',
    title: 'How does React preserve component state?',
    body: 'I want to understand how state is associated with a component.',
    tagIds: [
      {
        _id: 'react',
        name: 'React',
        slug: 'react',
        description: 'React components and state.',
      },
    ],
    voteScore: 4,
    answerCount: 2,
    authorId: {
      _id: 'author-1',
      displayName: 'Ada Tutor',
      role: 'tutor',
    },
    createdAt: '2026-08-28T00:00:00.000Z',
  };

  const renderCard = () =>
    render(
      <MemoryRouter initialEntries={['/questions']}>
        <Routes>
          <Route
            path="/questions"
            element={<QuestionCard question={question} />}
          />
          <Route path="/questions/:id" element={<p>Question detail</p>} />
          <Route path="/users/:id" element={<p>Author profile</p>} />
        </Routes>
      </MemoryRouter>,
    );

  it('opens the question when the card body is clicked', async () => {
    renderCard();

    await userEvent.click(screen.getByText(/I want to understand/));

    expect(screen.getByText('Question detail')).toBeInTheDocument();
  });

  it('preserves navigation for links inside the card', async () => {
    renderCard();

    await userEvent.click(screen.getByRole('link', { name: 'by Ada Tutor' }));

    expect(screen.getByText('Author profile')).toBeInTheDocument();
  });
});
