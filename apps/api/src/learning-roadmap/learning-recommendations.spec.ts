import { LearningAssistantAi } from './services/learning-assistant.ai';
import { LearningAssistantService } from './services/learning-assistant.service';
import type { LearnerContext } from './types/learning-assistant.types';
import { RagProviderError } from './providers/rag-provider';

const user = {
  id: '9'.repeat(24),
  email: 'private@example.test',
  role: 'student' as const,
};
const courseId = '1'.repeat(24);
const completed = '2'.repeat(24);
const sourceId = `course:${courseId}:aaaaaaaaaaaa`;
const stage = { courseId, sourceId, metadataHash: 'hash' };
const source = {
  metadataHash: stage.metadataHash,
  metadata: {
    courseId,
    title: 'REST APIs',
    description: 'Build REST APIs with validation.',
    summary: 'Build APIs',
    tags: [],
  },
};
const context: LearnerContext = {
  goal: 'A newer goal',
  declaredLevel: 'beginner',
  assessment: { evidenceWindow: 'ALL_TIME', attemptCount: 1, averageScore: 50 },
  topics: [],
  courses: [],
};

function fixture() {
  const active = {
    id: 'active',
    version: 3,
    goal: 'Build REST APIs',
    stages: [stage],
  };
  const store = {
    read: jest.fn().mockResolvedValue({ active }),
    begin: jest.fn(),
    recent: jest.fn(),
    finish: jest.fn(),
  };
  const generate = jest
    .fn()
    .mockResolvedValue({ courses: [{ courseId, sourceId }] });
  const catalog = { approvedSources: jest.fn().mockResolvedValue([source]) };
  const learner = { forUser: jest.fn().mockResolvedValue(context) };
  const retrieval = { forContext: jest.fn(), ruleBased: jest.fn() };
  const prices = {
    find: jest.fn().mockReturnValue({
      select: () => ({
        lean: async () =>
          [courseId, completed].map((_id) => ({
            _id,
            priceVnd: 0,
            currency: 'VND',
          })),
      }),
    }),
  };
  const service = new LearningAssistantService(
    store as never,
    learner as never,
    catalog as never,
    retrieval as never,
    new LearningAssistantAi({ generate } as never),
    prices as never,
  );
  return { service, active, store, generate, catalog, learner, retrieval };
}

describe('roadmap proposal failure boundaries', () => {
  function proposalFixture() {
    const fixtureState = fixture();
    const { store, active, retrieval } = fixtureState;
    const state = {
      revision: 3,
      conversationId: 'learner-conversation',
      active: { ...active, evidence: context },
    };
    const turn = {
      state,
      userMessage: {
        _id: 'incoming',
        content: 'Create a roadmap',
        role: 'user',
      },
    };
    store.begin.mockResolvedValue(turn);
    store.recent.mockResolvedValue([]);
    store.read.mockResolvedValue(state);
    store.finish.mockImplementation(async (_turn, _goal, reply) => ({
      message: { _id: 'outgoing', role: 'assistant', reply },
    }));
    retrieval.ruleBased.mockResolvedValue([stage]);
    return { ...fixtureState, state, turn };
  }

  it.each(['UNAVAILABLE', 'INVALID_RESPONSE'] as const)(
    'preserves the accepted roadmap when the provider returns %s',
    async (code) => {
      const f = proposalFixture();
      f.retrieval.forContext.mockResolvedValue({
        mode: 'RULE_BASED',
        sources: [
          { ...stage, ...source.metadata, excerpt: 'REST API metadata' },
        ],
      });
      f.generate.mockRejectedValue(new RagProviderError(code));

      const result = await f.service.propose(user, f.state.revision);

      expect(result.active?.id).toBe(f.active.id);
      expect(result.pending).toBeNull();
      expect(f.store.finish).toHaveBeenCalledWith(
        f.turn,
        context.goal,
        expect.objectContaining({
          mode: 'RULE_BASED',
          fallbackReason: `PROVIDER_${code}`,
        }),
        {},
      );
      expect(f.generate).toHaveBeenCalledTimes(1);
    },
  );

  it('preserves the accepted roadmap and skips generation with no matching source', async () => {
    const f = proposalFixture();
    f.retrieval.forContext.mockResolvedValue({
      mode: 'RULE_BASED',
      sources: [],
    });

    const result = await f.service.propose(user, f.state.revision);

    expect(result.active?.id).toBe(f.active.id);
    expect(result.pending).toBeNull();
    expect(f.store.finish).toHaveBeenCalledWith(
      f.turn,
      context.goal,
      expect.objectContaining({ mode: 'SYSTEM', fallbackReason: 'NO_MATCH' }),
      {},
    );
    expect(f.generate).not.toHaveBeenCalled();
  });
});

describe('accepted-roadmap recommendations', () => {
  it('ignores pending plans and avoids model work without eligible courses', async () => {
    const f = fixture();
    f.store.read.mockResolvedValueOnce({ pending: f.active });
    await expect(f.service.recommend(user)).resolves.toMatchObject({
      mode: 'RULE_BASED',
      reason: 'NO_ACTIVE_ROADMAP',
    });
    f.catalog.approvedSources.mockResolvedValueOnce([]);
    await expect(f.service.recommend(user)).resolves.toMatchObject({
      mode: 'RULE_BASED',
      reason: 'NO_ELIGIBLE_COURSES',
    });
    expect(f.generate).not.toHaveBeenCalled();
  });

  it('limits the model to available unfinished stages, presents verified facts, and does not save', async () => {
    const f = fixture();
    f.active.stages = [
      stage,
      {
        ...stage,
        courseId: completed,
        sourceId: `course:${completed}:aaaaaaaaaaaa`,
      },
      { ...stage, courseId: '3'.repeat(24) },
    ];
    f.catalog.approvedSources.mockResolvedValue([
      source,
      { ...source, metadata: { ...source.metadata, courseId: completed } },
    ]);
    f.learner.forUser.mockResolvedValue({
      ...context,
      courses: [{ courseId: completed, status: 'COMPLETED' }],
    });
    await expect(f.service.recommend(user)).resolves.toMatchObject({
      mode: 'AI',
      roadmapId: 'active',
      roadmapVersion: 3,
      courses: [
        {
          courseId,
          reason: source.metadata.description,
          url: `/courses/${courseId}`,
        },
      ],
    });
    const [[messages, format, signal]] = f.generate.mock.calls;
    expect(JSON.parse(messages[1].content)).toMatchObject({
      goal: 'Build REST APIs',
      courses: [{ courseId, sourceId }],
    });
    expect(JSON.stringify(messages)).not.toContain(user.email);
    expect(format.properties.courses.items.properties.courseId.enum).toEqual([
      courseId,
    ]);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(f.store.read.mock.calls).toEqual([[user.id], [user.id]]);
    expect(f.store.finish).not.toHaveBeenCalled();
  });

  it.each([
    [{ courses: [{ courseId, sourceId: 'wrong-source' }] }],
    [{ courses: [{ courseId: '2'.repeat(24), sourceId }] }],
    [
      {
        courses: [
          { courseId, sourceId },
          { courseId, sourceId },
        ],
      },
    ],
    [{ courses: [] }],
  ])('falls back on an invalid selection', async (response) => {
    const f = fixture();
    f.generate.mockResolvedValue(response);
    await expect(f.service.recommend(user)).resolves.toEqual({
      mode: 'RULE_BASED',
      reason: 'INVALID_AI_RESPONSE',
      courses: [],
    });
    expect(f.generate).toHaveBeenCalledTimes(1);
  });

  it.each(['UNAVAILABLE', 'BUSY'] as const)(
    'falls back without retry when Ollama is %s',
    async (code) => {
      const f = fixture();
      f.generate.mockRejectedValue(new RagProviderError(code));
      await expect(f.service.recommend(user)).resolves.toMatchObject({
        mode: 'RULE_BASED',
        reason: `PROVIDER_${code}`,
      });
      expect(f.generate).toHaveBeenCalledTimes(1);
    },
  );

  it('discards a response when the roadmap is replaced or a selected source is withdrawn', async () => {
    const f = fixture();
    f.store.read
      .mockResolvedValueOnce({ active: f.active })
      .mockResolvedValueOnce({ active: { ...f.active, version: 4 } });
    await expect(f.service.recommend(user)).resolves.toMatchObject({
      mode: 'RULE_BASED',
      reason: 'ROADMAP_CHANGED',
    });
    f.catalog.approvedSources
      .mockResolvedValueOnce([source])
      .mockResolvedValueOnce([]);
    await expect(f.service.recommend(user)).resolves.toMatchObject({
      mode: 'RULE_BASED',
      reason: 'COURSE_CHANGED',
    });
  });
});
