import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearningAdvisorPage } from './LearningAdvisorPage';
import { LearningRoadmapSummary } from './LearningRoadmapSummary';
import { advisorCourse, initialState, roadmap } from './test-fixtures';
import type { AssistantMessage, AssistantState } from './types';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  auth: { token: 'token', user: { id: 'learner-a' }, refresh: vi.fn() },
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('../../components/ui/Modal', () => ({
  Modal: ({
    open,
    title,
    children,
  }: {
    open: boolean;
    title: string;
    children: React.ReactNode;
  }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
}));

let state: AssistantState;
let items: AssistantMessage[];
const conversationId = '333333333333333333333333';
const goalId = '444444444444444444444444';
const message = (
  content: string,
  role: 'user' | 'assistant' = 'assistant',
): AssistantMessage => ({
  id: String(items.length + 1),
  role,
  content,
  createdAt: '2026-11-05T07:00:00.000Z',
  reply: null,
});
function mount(element?: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{element ?? <LearningAdvisorPage />}</MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(tree()), client, tree };
}
const region = (name: string) => within(screen.getByRole('region', { name }));
const writes = () =>
  mocks.request.mock.calls.filter(
    ([, , options]) => options?.method && options.method !== 'GET',
  );

describe('Learning Advisor', () => {
  afterEach(cleanup);
  beforeEach(() => {
    mocks.auth.token = 'token';
    mocks.auth.user.id = 'learner-a';
    mocks.auth.refresh.mockReset().mockResolvedValue('renewed-token');
    state = structuredClone(initialState);
    items = [];
    mocks.request
      .mockReset()
      .mockImplementation(
        async (path: string, _token: string, options?: RequestInit) => {
          if (!options?.method) {
            if (path === '/me/learning-roadmap' || path === '/me/learning-chat')
              return structuredClone(state);
            if (path.startsWith('/me/learning-chat/messages?'))
              return {
                revision: state.revision,
                conversationId: state.conversationId,
                items: structuredClone(items),
                nextCursor: null,
              };
          }
          throw new Error('Unexpected request: ' + path);
        },
      );
  });

  it('loads without generating, keeps genuine zero scores and unassessed topics distinct, and only fills a quick prompt', async () => {
    mount();
    await screen.findByText('No confirmed goal yet.');
    expect(writes()).toHaveLength(0);
    await userEvent.click(screen.getByText('Your learning evidence'));
    expect(screen.getByText('0%')).toBeVisible();
    expect(screen.getByText('Not assessed')).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Review my assessments' }),
    );
    expect(screen.getByLabelText('Message the learning advisor')).toHaveValue(
      'Based on my assessments, which skills should I focus on?',
    );
    expect(writes()).toHaveLength(0);
  });

  it('proposes and confirms a goal, creates a draft, then explicitly accepts using each latest revision', async () => {
    const read = mocks.request.getMockImplementation()!;
    const revisions: number[] = [];
    mocks.request.mockImplementation(
      async (path: string, token: string, options?: RequestInit) => {
        if (!options?.method) return read(path, token, options);
        const body = JSON.parse(String(options.body));
        expect(body.expectedRevision).toBe(state.revision);
        revisions.push(body.expectedRevision);
        if (path.endsWith('/messages')) {
          expect(body.content).toBe(
            'My new learning goal is: Build Node.js APIs',
          );
          state = {
            ...state,
            revision: 2,
            conversationId,
            pendingGoal: {
              id: goalId,
              goal: roadmap.goal,
              baseGoal: null,
              createdAt: roadmap.createdAt,
              stale: false,
            },
          };
          items = [message('Please confirm the proposed learning goal.')];
        } else if (path.endsWith('/confirm')) {
          state = {
            ...state,
            revision: 3,
            goal: roadmap.goal,
            pendingGoal: null,
          };
        } else if (path.endsWith('/proposals')) {
          state = { ...state, revision: 5, pending: roadmap };
        } else if (path.endsWith('/accept')) {
          state = {
            ...state,
            revision: 6,
            active: { ...roadmap, version: 1 },
            pending: null,
          };
        }
        return structuredClone(state);
      },
    );
    mount();
    await screen.findByText('No confirmed goal yet.');
    await userEvent.click(screen.getByText('Set a learning goal'));
    await userEvent.type(
      screen.getByLabelText('What do you want to learn?'),
      roadmap.goal,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Propose goal' }));
    await screen.findByText('Confirm this goal?');
    expect(screen.getByText('No confirmed goal yet.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Create roadmap proposal' }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm goal' }));
    await waitFor(() =>
      expect(screen.queryByText('Confirm this goal?')).not.toBeInTheDocument(),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Create roadmap proposal' }),
    );
    await screen.findByRole('region', { name: 'Roadmap proposal' });
    expect(
      region('Accepted roadmap').getByText(/No roadmap accepted yet/),
    ).toBeInTheDocument();
    expect(region('Roadmap proposal').getByText('374.750 ₫')).toBeInTheDocument();
    expect(
      region('Roadmap proposal').getByText('Enrolment required'),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Accept roadmap' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'Roadmap proposal' }),
      ).not.toBeInTheDocument(),
    );
    expect(
      region('Accepted roadmap').getByText('Version 1'),
    ).toBeInTheDocument();
    expect(revisions).toEqual([0, 2, 3, 5]);
    expect(
      writes().every(
        ([, , options]) => !String(options.body).includes('score'),
      ),
    ).toBe(true);
  });

  it('preserves the typed message and refreshes after a conflict without replaying the write', async () => {
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path: string, token: string, options?: RequestInit) => {
        if (!options?.method) return read(path, token, options);
        state = { ...state, revision: 9, goal: 'A goal saved in another tab' };
        throw Object.assign(new Error('Conflict'), { status: 409 });
      },
    );
    mount();
    const input = await screen.findByLabelText('Message the learning advisor');
    await userEvent.type(input, 'Please review my assessments.');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your learning state changed',
    );
    expect(input).toHaveValue('Please review my assessments.');
    expect(
      await screen.findByText('A goal saved in another tab'),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('shows rule-based fallback with the accepted plan intact and never creates a fallback roadmap', async () => {
    state = {
      ...state,
      revision: 8,
      conversationId,
      goal: roadmap.goal,
      active: { ...roadmap, version: 1 },
    };
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path: string, token: string, options?: RequestInit) => {
        if (!options?.method) return read(path, token, options);
        state.revision += 2;
        items = [
          {
            ...message(
              'The AI advisor is temporarily unavailable. Your current roadmap is unchanged.',
            ),
            reply: {
              mode: 'RULE_BASED',
              intent: 'ADVICE',
              fallbackReason: 'PROVIDER_UNAVAILABLE',
              courses: [advisorCourse],
              limitations: [],
              goalProposalId: null,
              proposalId: null,
              proposalStatus: null,
            },
          },
        ];
        return structuredClone(state);
      },
    );
    mount();
    await screen.findByText('Version 1');
    await userEvent.click(
      screen.getByRole('button', { name: 'Request roadmap update' }),
    );
    expect(
      await screen.findByText(
        'AI unavailable · Course suggestions use tag matching.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Roadmap proposal' }),
    ).not.toBeInTheDocument();
  });

  it('blocks stale proposals, shows changes and removed stages, and discards without replacing the active roadmap', async () => {
    const oldStage = {
      ...roadmap.stages[0],
      id: 'old-stage',
      title: 'Completed JavaScript',
      completionSatisfied: true,
      status: 'COMPLETED' as const,
    };
    state = {
      ...state,
      revision: 7,
      conversationId,
      goal: roadmap.goal,
      active: { ...roadmap, version: 1, stages: [oldStage] },
      pending: { ...roadmap, stale: true },
    };
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path: string, token: string, options?: RequestInit) => {
        if (!options?.method) return read(path, token, options);
        expect(path).toBe(`/me/learning-roadmap/proposals/${roadmap.id}`);
        expect(options.method).toBe('DELETE');
        state = { ...state, revision: 8, pending: null };
        return structuredClone(state);
      },
    );
    mount();
    await screen.findByRole('button', { name: 'Accept roadmap' });
    expect(
      screen.getByRole('button', { name: 'Accept roadmap' }),
    ).toBeDisabled();
    expect(region('Roadmap proposal').getByText('Added')).toBeInTheDocument();
    expect(
      region('Roadmap proposal').getByText('Removed from this proposal'),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Discard proposal' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'Roadmap proposal' }),
      ).not.toBeInTheDocument(),
    );
    expect(
      region('Accepted roadmap').getByText('Completed JavaScript'),
    ).toBeInTheDocument();
  });

  it('loads older messages in chronological order and removes links to unavailable sources', async () => {
    state = { ...state, conversationId };
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      async (path: string, token: string, options?: RequestInit) => {
        if (!path.startsWith('/me/learning-chat/messages?'))
          return read(path, token, options);
        const older = path.includes('before=older-cursor');
        return {
          revision: 0,
          conversationId,
          nextCursor: older ? null : 'older-cursor',
          items: [
            older
              ? { ...message('Older advice'), id: 'old' }
              : {
                  ...message('Newer advice'),
                  id: 'new',
                  reply: {
                    mode: 'AI',
                    intent: 'ADVICE',
                    fallbackReason: null,
                    courses: [
                      { ...advisorCourse, available: false, url: null },
                    ],
                    limitations: [],
                    goalProposalId: null,
                    proposalId: null,
                    proposalStatus: null,
                  },
                },
          ],
        };
      },
    );
    mount();
    await screen.findByText('Newer advice');
    expect(
      screen.queryByRole('link', { name: 'View course and source' }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Load older messages' }),
    );
    await screen.findByText('Older advice');
    const texts = within(screen.getByRole('log')).getAllByText(
      /Older advice|Newer advice/,
    );
    expect(texts.map((node) => node.textContent)).toEqual([
      'Older advice',
      'Newer advice',
    ]);
  });

  it.each(['message', 'goal'])(
    'deletes chat during a pending %s and preserves new input when the old response arrives',
    async (kind) => {
      state = {
        ...state,
        revision: 8,
        conversationId,
        goal: roadmap.goal,
        active: { ...roadmap, version: 1 },
      };
      items = [message('Old private conversation')];
      let finish!: (value: AssistantState) => void;
      const pending = new Promise<AssistantState>((resolve) => {
        finish = resolve;
      });
      const read = mocks.request.getMockImplementation()!;
      mocks.request.mockImplementation(
        async (path: string, token: string, options?: RequestInit) => {
          if (!options?.method) return read(path, token, options);
          if (options.method === 'DELETE') {
            expect(JSON.parse(String(options.body)).expectedRevision).toBe(9);
            state = {
              ...state,
              revision: 10,
              conversationId: '555555555555555555555555',
              processing: false,
              pending: null,
            };
            items = [];
            return structuredClone(state);
          }
          state = { ...state, revision: 9, processing: true };
          return pending;
        },
      );
      const view = mount();
      await screen.findByText('Old private conversation');
      if (kind === 'message') {
        await userEvent.type(
          screen.getByLabelText('Message the learning advisor'),
          'Review my plan',
        );
        await userEvent.click(
          screen.getByRole('button', { name: 'Send message' }),
        );
      } else {
        await userEvent.click(screen.getByText('Change learning goal'));
        await userEvent.type(
          screen.getByLabelText('What do you want to learn?'),
          'Original goal input',
        );
        await userEvent.click(
          screen.getByRole('button', { name: 'Propose goal' }),
        );
      }
      const lateResponse = { ...state, processing: false, revision: 11 };
      await userEvent.click(
        screen.getByRole('button', { name: 'Delete chat' }),
      );
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Delete conversation',
        }),
      );
      await screen.findByText(
        'Conversation deleted. Your confirmed goal and accepted roadmap are kept.',
      );
      await userEvent.type(
        screen.getByLabelText('Message the learning advisor'),
        'New conversation input',
      );
      const goalInput = screen.getByLabelText('What do you want to learn?');
      if (!goalInput.closest('details')?.open)
        await userEvent.click(screen.getByText('Change learning goal'));
      await userEvent.type(goalInput, 'New goal input');
      await act(async () => {
        finish(lateResponse);
        await pending;
      });
      await waitFor(() =>
        expect(
          view.client.getQueryData<AssistantState>([
            'learning-roadmap',
            'learner-a',
          ])?.revision,
        ).toBe(10),
      );
      expect(
        screen.queryByText('Old private conversation'),
      ).not.toBeInTheDocument();
      expect(screen.getByText('Version 1')).toBeInTheDocument();
      expect(screen.getByLabelText('Message the learning advisor')).toHaveValue(
        'New conversation input',
      );
      expect(goalInput).toHaveValue('New goal input');
    },
  );

  it('renews an expired token once and then reads with the renewed token', async () => {
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      (path: string, token: string, options?: RequestInit) => {
        if (token === 'token')
          return Promise.reject(
            Object.assign(new Error('Expired'), { status: 401 }),
          );
        expect(token).toBe('renewed-token');
        return read(path, token, options);
      },
    );
    mount();
    await screen.findByText('No confirmed goal yet.');
    expect(mocks.auth.refresh).toHaveBeenCalledTimes(1);
  });

  it('loads the completed reply after reopening a conversation while processing was in progress', async () => {
    state = { ...state, conversationId, revision: 1, processing: true };
    items = [message('A request saved before the page reopened', 'user')];
    mount();
    await screen.findByText('A request saved before the page reopened');
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    state = { ...state, revision: 2, processing: false };
    items = [...items, message('The reply finished after the page reopened')];
    await waitFor(
      () =>
        expect(
          screen.getByText('The reply finished after the page reopened'),
        ).toBeInTheDocument(),
      { timeout: 3500 },
    );
    expect(writes()).toHaveLength(0);
    expect(
      mocks.request.mock.calls.filter(([path]) =>
        path.startsWith('/me/learning-chat/messages?'),
      ).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it.each(['different account', 'same account after sign-out'])(
    'does not replay a late 401 into %s',
    async (transition) => {
      let rejectWrite!: (error: Error) => void;
      const pending = new Promise((_, reject) => {
        rejectWrite = reject;
      });
      const read = mocks.request.getMockImplementation()!;
      mocks.request.mockImplementation(
        (path: string, token: string, options?: RequestInit) =>
          options?.method === 'POST' ? pending : read(path, token, options),
      );
      const view = mount();
      const input = await screen.findByLabelText(
        'Message the learning advisor',
      );
      await userEvent.type(input, 'Private input from the previous session');
      await userEvent.click(
        screen.getByRole('button', { name: 'Send message' }),
      );
      await waitFor(() => expect(writes()).toHaveLength(1));
      if (transition === 'different account') {
        mocks.auth.user.id = 'learner-b';
        mocks.auth.token = 'learner-b-token';
        view.rerender(view.tree());
      } else {
        view.unmount();
        mocks.auth.token = 'new-session-token';
        render(view.tree());
      }
      await screen.findByLabelText('Message the learning advisor');
      await act(async () => {
        rejectWrite(Object.assign(new Error('Expired'), { status: 401 }));
      });
      await waitFor(() =>
        expect(view.client.getMutationCache().getAll()[0].state.status).toBe(
          'error',
        ),
      );
      expect(mocks.auth.refresh).not.toHaveBeenCalled();
      expect(writes()).toHaveLength(1);
      expect(screen.getByLabelText('Message the learning advisor')).toHaveValue(
        '',
      );
    },
  );

  it('does not replay when the account changes while token renewal is pending', async () => {
    let finishRefresh!: (token: string) => void;
    const pendingRefresh = new Promise<string>((resolve) => {
      finishRefresh = resolve;
    });
    mocks.auth.refresh.mockReturnValue(pendingRefresh);
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      (path: string, token: string, options?: RequestInit) => {
        if (options?.method === 'POST')
          return Promise.reject(
            Object.assign(new Error('Expired'), { status: 401 }),
          );
        return read(path, token, options);
      },
    );
    const view = mount();
    const input = await screen.findByLabelText('Message the learning advisor');
    await userEvent.type(input, 'Private input from learner A');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(mocks.auth.refresh).toHaveBeenCalledTimes(1));
    mocks.auth.user.id = 'learner-b';
    mocks.auth.token = 'learner-b-token';
    view.rerender(view.tree());
    await screen.findByLabelText('Message the learning advisor');
    await act(async () => {
      finishRefresh('learner-b-renewed-token');
      await pendingRefresh;
    });
    await waitFor(() =>
      expect(view.client.getMutationCache().getAll()[0].state.status).toBe(
        'error',
      ),
    );
    expect(writes()).toHaveLength(1);
    expect(screen.getByLabelText('Message the learning advisor')).toHaveValue(
      '',
    );
  });

  it('clears local input and never displays the previous account state after identity changes', async () => {
    state = { ...state, conversationId, goal: 'PRIVATE learner A goal' };
    items = [message('PRIVATE learner A message')];
    const view = mount();
    await screen.findByText('PRIVATE learner A message');
    await userEvent.type(
      screen.getByLabelText('Message the learning advisor'),
      'PRIVATE unsent input',
    );
    mocks.auth.user.id = 'learner-b';
    state = structuredClone(initialState);
    items = [];
    view.rerender(view.tree());
    await screen.findByText('No confirmed goal yet.');
    expect(
      screen.queryByText('PRIVATE learner A message'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('PRIVATE learner A goal'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Message the learning advisor')).toHaveValue(
      '',
    );
  });

  it('shows active stage progress and an update notice on My Learning without generating', async () => {
    state = {
      ...state,
      goal: roadmap.goal,
      active: {
        ...roadmap,
        version: 1,
        stages: [
          {
            ...roadmap.stages[0],
            status: 'COMPLETED',
            completionSatisfied: true,
          },
        ],
      },
      updateAvailable: true,
    };
    mount(<LearningRoadmapSummary />);
    await screen.findByText('Build Node.js APIs');
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    expect(
      screen.getByText(/New learning data or course changes/),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('keeps a cached roadmap visible after refresh failure and explicitly retries the learning state without generating', async () => {
    state = {
      ...state,
      conversationId,
      goal: roadmap.goal,
      active: { ...roadmap, version: 1 },
    };
    let failed = false;
    const read = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(
      (path: string, token: string, options?: RequestInit) => {
        if (path === '/me/learning-roadmap' && failed)
          return Promise.reject(new Error('Learning state unavailable'));
        return read(path, token, options);
      },
    );
    const view = mount();
    await screen.findByText('Version 1');
    await userEvent.type(
      screen.getByLabelText('Message the learning advisor'),
      'Review my assessment evidence.',
    );
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
    failed = true;
    await act(async () => {
      await view.client.invalidateQueries({
        queryKey: ['learning-roadmap', 'learner-a'],
      });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not refresh your learning state. Learning state unavailable',
    );
    expect(
      region('Accepted roadmap').getByText('Version 1'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Request roadmap update' }),
    ).toBeDisabled();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry learning state' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Request roadmap update' }),
    ).toBeEnabled();
    expect(writes()).toHaveLength(0);
  });
});
