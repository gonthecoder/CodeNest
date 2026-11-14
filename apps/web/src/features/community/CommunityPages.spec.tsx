import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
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

function renderPage(element: React.ReactNode, path = '/questions') {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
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
          : Promise.resolve({ items: [], total: 0, page: 1, pageCount: 1 }),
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
      const params = new URLSearchParams(path.split('?')[1]);
      return Promise.resolve({
        items: [],
        total: 13,
        page: Number(params.get('page')),
        pageCount: 2,
      });
    });
    renderPage(<QuestionsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page 2 of 2')).toBeVisible();

    const search = screen.getByRole('searchbox', { name: 'Search questions' });
    fireEvent.change(search, { target: { value: 'C++' } });
    fireEvent.change(search, { target: { value: ' L ' } });
    expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
      '/questions?sort=newest&page=2',
    );
    await waitFor(() =>
      expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
        '/questions?q=L&sort=newest&page=1',
      ),
    );
    expect(
      mocks.request.mock.calls
        .map(([path]) => path)
        .filter((path) => path.includes('q=')),
    ).toEqual(['/questions?q=L&sort=newest&page=1']);
  });

  it('restores a shared Popular page and resets pagination when the topic or sort changes', async () => {
    const user = userEvent.setup();
    mocks.request.mockImplementation((path: string) => {
      if (path === '/tags')
        return Promise.resolve([
          { _id: 'react', name: 'React', slug: 'react' },
        ]);
      const params = new URLSearchParams(path.split('?')[1]);
      return Promise.resolve({
        items: [],
        total: 13,
        page: Number(params.get('page')),
        pageCount: 2,
      });
    });
    renderPage(<QuestionsPage />, '/questions?q=state&sort=votes&page=2');
    expect(await screen.findByText('Page 2 of 2')).toBeVisible();
    expect(
      screen.getByRole('searchbox', { name: 'Search questions' }),
    ).toHaveValue('state');
    const sort = screen.getByRole('combobox', { name: 'Sort questions' });
    expect(sort).toHaveDisplayValue('Popular');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by topic' }),
      'react',
    );
    expect(await screen.findByText('Page 1 of 2')).toBeVisible();
    await user.selectOptions(sort, 'unanswered');
    await waitFor(() =>
      expect(mocks.request.mock.calls.at(-1)?.[0]).toBe(
        '/questions?q=state&tag=react&sort=unanswered&page=1',
      ),
    );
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
