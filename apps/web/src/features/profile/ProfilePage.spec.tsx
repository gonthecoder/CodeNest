import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePage } from './ProfilePage';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  setSession: vi.fn(),
  updateProfile: vi.fn(),
  clearLearningData: vi.fn(),
}));
const tag = {
  _id: 'subject-1',
  name: 'TypeScript',
  description: 'Typed JavaScript',
};
const user = {
  id: 'student-1',
  displayName: 'Audit Learner',
  email: 'learner@example.test',
  emailVerified: true,
  role: 'student',
  followedTags: [tag._id],
  skillLevel: 'beginner',
  learningGoal: 'Build Node.js APIs',
  avatarUrl: 'https://example.test/avatar.png',
};
const overview = {
  summary: {
    enrolledCourses: 4,
    completedLessons: 8,
    averageProgress: 25,
    followedSubjects: 1,
  },
  currentStudies: [],
  followedSubjects: [tag],
  suggestedSubjects: [],
  assessments: {
    attempts: [],
    topicScores: [],
    strengths: [],
    developmentAreas: [],
  },
  contributions: {
    questionCount: 0,
    answerCount: 0,
    acceptedAnswers: 0,
    recent: [],
  },
};

vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    user,
    token: 'token',
    setSession: mocks.setSession,
    updateProfile: mocks.updateProfile,
    clearLearningData: mocks.clearLearningData,
  }),
}));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('../../components/ui/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));

function renderProfile() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('profile feedback and recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.request.mockImplementation(async (path: string) =>
      path === '/tags' ? [tag] : overview,
    );
    mocks.updateProfile.mockImplementation((fields) =>
      mocks.request('/me', 'token', {
        method: 'PATCH',
        body: JSON.stringify(fields),
      }),
    );
    mocks.clearLearningData.mockImplementation(async (scope: string) => ({
      ...(await mocks.request(`/me/learning-data/${scope}`, 'token', {
        method: 'DELETE',
      })),
      sessionCurrent: () => true,
    }));
  });
  afterEach(cleanup);

  it('displays a retained overall achievement separately from the self-reported level', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/tags') return [tag];
      if (path === '/me/comprehensive-assessment')
        return {
          achievement: { achievedAt: '2026-11-15T05:00:00.000Z' },
          latestResult: { passed: false },
        };
      return overview;
    });
    renderProfile();
    expect(
      await screen.findByText('Overall Provisional Intermediate'),
    ).toBeVisible();
    expect(screen.getByLabelText('Self-reported programming level')).toHaveValue(
      'beginner',
    );
  });

  it('does not present unavailable learning evidence as zero or empty and can retry', async () => {
    let failed = true;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/tags') return [tag];
      if (failed) throw new Error('Overview unavailable');
      return overview;
    });
    renderProfile();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Overview unavailable',
    );
    expect(
      screen.queryByRole('region', { name: 'Learning overview' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('No current studies')).not.toBeInTheDocument();
    expect(
      screen.queryByText('No assessment evidence yet'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toBeEnabled();
    failed = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry learning overview' }),
    );
    expect(
      await screen.findByRole('region', { name: 'Learning overview' }),
    ).toHaveTextContent('4');
  });

  it('disables subject saving during loading and failure, then restores saved selection on retry', async () => {
    let rejectTags!: (error: Error) => void;
    const pending = new Promise((_, reject) => {
      rejectTags = reject;
    });
    mocks.request.mockImplementation((path: string) =>
      path === '/tags' ? pending : Promise.resolve(overview),
    );
    renderProfile();
    const save = await screen.findByRole('button', {
      name: 'Save learning interests',
    });
    expect(save).toBeDisabled();
    expect(screen.getByText('Loading subjects…')).toBeInTheDocument();
    rejectTags(new Error('Subjects unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your saved interests have not changed',
    );
    expect(save).toBeDisabled();
    expect(mocks.request).not.toHaveBeenCalledWith(
      '/me',
      expect.anything(),
      expect.anything(),
    );
    mocks.request.mockImplementation(async (path: string) =>
      path === '/tags' ? [tag] : overview,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry subjects' }),
    );
    expect(
      await screen.findByRole('checkbox', { name: /TypeScript/ }),
    ).toBeChecked();
    expect(save).toBeEnabled();
  });

  it('keeps clear-data failure inside the dialog and preserves cached progress and form input until retry succeeds', async () => {
    let failClear = true;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/tags') return [tag];
      if (path === '/me/learning-data/progress') {
        if (failClear) throw new Error('Clear unavailable');
        return { message: 'Progress reset.' };
      }
      return overview;
    });
    const client = renderProfile();
    client.setQueryData(['learning-progress', user.id], { completed: 8 });
    client.setQueryData(['learning-context', user.id], {
      goal: user.learningGoal,
    });
    client.setQueryData(['learning-chat', user.id], {
      messages: ['Private history'],
    });
    client.setQueryData(['learning-chat', user.id, 'conversation-1'], {
      pages: [{ items: ['Private paginated history'] }],
    });
    client.setQueryData(['learning-roadmap', user.id], {
      active: 'Private plan',
    });
    const institution = await screen.findByLabelText(
      'Institution or organisation',
    );
    await userEvent.type(institution, 'Unsaved institution');
    await userEvent.click(
      screen.getByRole('button', { name: 'Reset progress' }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Confirm',
      }),
    );
    expect(
      await within(screen.getByRole('dialog')).findByRole('alert'),
    ).toHaveTextContent('Clear unavailable');
    expect(document.querySelector('.feedback-toast.error')).toBeNull();
    expect(client.getQueryData(['learning-progress', user.id])).toEqual({
      completed: 8,
    });
    expect(institution).toHaveValue('Unsaved institution');
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(client.getQueryData(['learning-context', user.id])).toEqual({
      goal: user.learningGoal,
    });
    expect(client.getQueryData(['learning-chat', user.id])).toEqual({
      messages: ['Private history'],
    });
    expect(
      client.getQueryData(['learning-chat', user.id, 'conversation-1']),
    ).toEqual({
      pages: [{ items: ['Private paginated history'] }],
    });
    expect(client.getQueryData(['learning-roadmap', user.id])).toEqual({
      active: 'Private plan',
    });
    failClear = false;
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Confirm',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(client.getQueryData(['learning-progress', user.id])).toBeUndefined();
    expect(client.getQueryData(['learning-context', user.id])).toBeUndefined();
    expect(client.getQueryData(['learning-chat', user.id])).toBeUndefined();
    expect(
      client.getQueryData(['learning-chat', user.id, 'conversation-1']),
    ).toBeUndefined();
    expect(client.getQueryData(['learning-roadmap', user.id])).toBeUndefined();
    expect(mocks.clearLearningData).toHaveBeenCalledWith('progress');
    expect(institution).toHaveValue('Unsaved institution');
  });

  it.each(['level', 'subjects'] as const)(
    'refreshes roadmap and chat evidence after a %s change without replacing the accepted plan',
    async (change) => {
      mocks.request.mockImplementation(
        async (path: string, _token: string, init?: RequestInit) => {
          if (path === '/tags') return [tag];
          if (path === '/me' && init?.method === 'PATCH')
            return {
              ...user,
              ...(change === 'level'
                ? { skillLevel: 'intermediate' }
                : { followedTags: [] }),
            };
          return overview;
        },
      );
      const client = renderProfile();
      const recommendationKey = ['recommendations', user.id];
      const otherRecommendationKey = ['recommendations', 'other-user'];
      const roadmapKey = ['learning-roadmap', user.id];
      const historyKey = ['learning-chat', user.id, 'conversation-1'];
      const progressKey = ['learning-progress', user.id];
      const active = { active: { id: 'accepted-plan', version: 1 } };
      client.setQueryData(recommendationKey, []);
      client.setQueryData(otherRecommendationKey, []);
      client.setQueryData(roadmapKey, active);
      client.setQueryData(historyKey, { pages: [] });
      client.setQueryData(progressKey, { completed: 8 });
      if (change === 'level') {
        const level = await screen.findByRole('combobox', {
          name: 'Self-reported programming level',
        });
        expect(level).toHaveValue('beginner');
        expect(screen.getByText('Overall Provisional Level')).toBeVisible();
        expect(await screen.findByText('Not assessed yet')).toBeVisible();
        await userEvent.selectOptions(level, 'intermediate');
        await userEvent.click(
          screen.getByRole('button', { name: 'Save academic profile' }),
        );
      } else {
        await userEvent.click(
          await screen.findByRole('checkbox', { name: /TypeScript/ }),
        );
        await userEvent.click(
          screen.getByRole('button', { name: 'Save learning interests' }),
        );
      }
      await waitFor(() =>
        expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(true),
      );
      expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true);
      expect(client.getQueryState(recommendationKey)?.isInvalidated).toBe(true);
      if (change === 'level') {
        expect(
          client.getQueryState(otherRecommendationKey)?.isInvalidated,
        ).toBe(false);
        expect(client.getQueryState(progressKey)?.isInvalidated).toBe(false);
        expect(
          await screen.findByText('Academic profile updated.'),
        ).toBeVisible();
      }
      expect(client.getQueryData(roadmapKey)).toEqual(active);
      expect(
        mocks.request.mock.calls.some(
          ([path]) =>
            path === '/me/learning-roadmap/proposals' ||
            path === '/me/learning-chat/messages',
        ),
      ).toBe(false);
      const profileWrite = mocks.request.mock.calls.find(
        ([path, , init]) => path === '/me' && init?.method === 'PATCH',
      );
      expect(JSON.parse(profileWrite![2].body)).toEqual(
        expect.objectContaining(
          change === 'level'
            ? { skillLevel: 'intermediate' }
            : { followedTagIds: [] },
        ),
      );
    },
  );

  it('preserves the saved level and relevant caches when the academic update fails', async () => {
    mocks.updateProfile.mockRejectedValueOnce(new Error('Save unavailable'));
    const client = renderProfile();
    const recommendationKey = ['recommendations', user.id];
    const roadmapKey = ['learning-roadmap', user.id];
    client.setQueryData(recommendationKey, []);
    client.setQueryData(roadmapKey, { active: 'Existing plan' });

    await userEvent.selectOptions(
      await screen.findByRole('combobox', {
        name: 'Self-reported programming level',
      }),
      'advanced',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Save academic profile' }),
    );
    expect(await screen.findByText('Save unavailable')).toBeVisible();
    expect(
      screen.queryByText('Academic profile updated.'),
    ).not.toBeInTheDocument();
    expect(client.getQueryState(recommendationKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(roadmapKey)?.isInvalidated).toBe(false);
    expect(mocks.setSession).not.toHaveBeenCalled();
  });

  it.each([
    ['assessments', 'Clear assessments'],
    ['subjects', 'Clear subjects'],
    ['all', 'Clear all data'],
  ] as const)(
    'clears private advisor caches for %s reset and preserves unrelated learning categories',
    async (scope, button) => {
      mocks.request.mockImplementation(async (path: string) => {
        if (path === '/tags') return [tag];
        if (path === `/me/learning-data/${scope}`)
          return { message: 'Learning data cleared.' };
        return overview;
      });
      const client = renderProfile();
      const roadmapKey = ['learning-roadmap', user.id];
      const historyKey = ['learning-chat', user.id, 'conversation-1'];
      const progressKey = ['learning-progress', user.id];
      const assessmentKey = ['quiz-history', user.id];
      const certificateListKey = ['certificates', user.id, 'list'];
      const certificateDetailKey = ['certificates', user.id, 'detail', 'id-1'];
      const otherCertificateKey = ['certificates', 'other-user', 'list'];
      client.setQueryData(roadmapKey, { active: 'Private plan' });
      client.setQueryData(historyKey, { pages: [{ items: ['Private chat'] }] });
      client.setQueryData(progressKey, { completed: 8 });
      client.setQueryData(assessmentKey, { attempts: 3 });
      client.setQueryData(certificateListKey, ['id-1']);
      client.setQueryData(certificateDetailKey, { id: 'id-1' });
      client.setQueryData(otherCertificateKey, ['id-2']);
      await userEvent.click(
        await screen.findByRole('button', { name: button }),
      );
      expect(screen.getByRole('dialog')).toHaveTextContent('chat history');
      if (scope === 'all')
        expect(screen.getByRole('dialog')).toHaveTextContent(
          'Your course certificates will be permanently deleted.',
        );
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Confirm',
        }),
      );
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
      );
      expect(client.getQueryData(roadmapKey)).toBeUndefined();
      expect(client.getQueryData(historyKey)).toBeUndefined();
      expect(client.getQueryData(progressKey)).toEqual(
        scope === 'all' ? undefined : { completed: 8 },
      );
      expect(client.getQueryData(assessmentKey)).toEqual(
        scope === 'subjects' ? { attempts: 3 } : undefined,
      );
      expect(client.getQueryData(certificateListKey)).toEqual(
        scope === 'all' ? undefined : ['id-1'],
      );
      expect(client.getQueryData(certificateDetailKey)).toEqual(
        scope === 'all' ? undefined : { id: 'id-1' },
      );
      expect(client.getQueryData(otherCertificateKey)).toEqual(['id-2']);
      expect(mocks.clearLearningData).toHaveBeenCalledWith(scope);
      expect(mocks.request).toHaveBeenCalledWith(
        `/me/learning-data/${scope}`,
        'token',
        { method: 'DELETE' },
      );
      expect(
        mocks.request.mock.calls.some(
          ([path]) =>
            path === '/me/learning-roadmap/proposals' ||
            path === '/me/learning-chat/messages',
        ),
      ).toBe(false);
    },
  );

  it('resets the original estimate cache when a successful clear arrives after an account switch', async () => {
    mocks.clearLearningData.mockResolvedValueOnce({
      message: 'Cleared',
      sessionCurrent: () => false,
    });
    const client = renderProfile();
    const ownerKey = ['skill-estimates', user.id];
    const newOwnerKey = ['skill-estimates', 'other-user'];
    const otherHistory = ['quiz-history', 'other-user'];
    client.setQueryData(ownerKey, { private: true });
    client.setQueryData(newOwnerKey, { forOtherUser: true });
    client.setQueryData(otherHistory, { total: 3 });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Clear assessments' }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Confirm',
      }),
    );
    await waitFor(() => expect(client.getQueryData(ownerKey)).toBeUndefined());
    expect(client.getQueryData(newOwnerKey)).toEqual({ forOtherUser: true });
    expect(client.getQueryData(otherHistory)).toEqual({ total: 3 });
    expect(screen.queryByText('Cleared')).not.toBeInTheDocument();
  });

  it('explains public fields for learners and falls back to initials when an avatar fails', async () => {
    renderProfile();
    const avatar = screen.getByRole('img', { name: 'Audit Learner profile' });
    fireEvent.error(avatar);
    expect(
      screen.queryByRole('img', { name: 'Audit Learner profile' }),
    ).not.toBeInTheDocument();
    expect(document.querySelector('.profile-avatar')).toHaveTextContent('A');
    expect(
      await screen.findByText(/Your name, role, photo, biography, institution/),
    ).toHaveTextContent('learning interests remain private');
  });
});
