import { ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { LearningAssistantService } from './services/learning-assistant.service';
import type {
  AssistantReply,
  GoalProposal,
  LearnerContext,
  StoredRoadmap,
} from './types/learning-assistant.types';
import { RagProviderError } from './providers/rag-provider';

// Characterizes every branch of LearningAssistantService.send()/propose() before refactoring it.
const user = {
  id: '9'.repeat(24),
  email: 'x@example.test',
  role: 'student' as const,
};
const courseId = '1'.repeat(24);
const source = {
  courseId,
  sourceId: `course:${courseId}:aaaaaaaaaaaa`,
  metadataHash: 'hash',
  title: 'REST APIs',
  summary: 'Build APIs',
  excerpt: 'REST API metadata',
};
const ref = {
  courseId,
  sourceId: source.sourceId,
  metadataHash: source.metadataHash,
};
const baseContext: LearnerContext = {
  goal: 'Build REST APIs',
  declaredLevel: 'beginner',
  assessment: { evidenceWindow: 'ALL_TIME', attemptCount: 0, averageScore: 0 },
  topics: [],
  courses: [],
} as unknown as LearnerContext;

function fixture(context: LearnerContext = baseContext) {
  const state = {
    revision: 4,
    conversationId: 'conversation',
    activeVersion: 2,
  };
  const turn = {
    state,
    userMessage: { _id: 'incoming', role: 'user', content: 'hello' },
  };
  const store = {
    begin: jest.fn().mockResolvedValue(turn),
    recent: jest.fn().mockResolvedValue([]),
    finish: jest.fn(async (_turn, _goal, reply) => ({
      message: { _id: 'outgoing', role: 'assistant', content: '', reply },
    })),
    read: jest.fn().mockResolvedValue(state),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const learner = { forUser: jest.fn().mockResolvedValue(context) };
  const catalog = { approvedSources: jest.fn().mockResolvedValue([]) };
  const retrieval = {
    forContext: jest.fn(),
    ruleBased: jest.fn().mockResolvedValue([source]),
  };
  const ai = { route: jest.fn(), compose: jest.fn() };
  const service = new LearningAssistantService(
    store as never,
    learner as never,
    catalog as never,
    retrieval as never,
    ai as never,
    {} as never,
  );
  const send = (content = 'hello') =>
    service.send(user, { expectedRevision: 4, content });
  const finished = () => {
    expect(store.finish).toHaveBeenCalledTimes(1);
    const [, goal, reply, changes] = store.finish.mock.calls[0] as unknown as [
      unknown,
      string | null,
      AssistantReply,
      { pendingGoal?: GoalProposal; pending?: StoredRoadmap },
    ];
    return { goal, reply, changes };
  };
  return { service, store, learner, retrieval, ai, send, finished, turn };
}

const route = (intent: string, extra: Record<string, unknown> = {}) => ({
  intent,
  query: '',
  goal: null,
  ...extra,
});

describe('LearningAssistantService.send', () => {
  it('declines out-of-scope requests without retrieval', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('OUT_OF_SCOPE'));
    await f.send();
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({
      mode: 'SYSTEM',
      intent: 'OUT_OF_SCOPE',
      sources: [],
    });
    expect(changes).toEqual({});
    expect(f.retrieval.forContext).not.toHaveBeenCalled();
  });

  it.each(['GOAL', 'ADVICE', 'ROADMAP'])(
    'proposes a different goal for confirmation even when the intent is %s',
    async (intent) => {
      const f = fixture();
      f.ai.route.mockResolvedValue(route(intent, { goal: 'Learn Go' }));
      await f.send();
      const { reply, changes } = f.finished();
      expect(changes.pendingGoal).toMatchObject({
        goal: 'Learn Go',
        baseGoal: 'Build REST APIs',
      });
      expect(reply).toMatchObject({
        mode: 'SYSTEM',
        intent: 'GOAL',
        goalProposalId: changes.pendingGoal?.id,
      });
      expect(f.retrieval.forContext).not.toHaveBeenCalled();
    },
  );

  it('treats a goal that matches the saved one (any case) as already confirmed', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('GOAL', { goal: 'build rest APIS' }));
    await f.send();
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({
      mode: 'SYSTEM',
      intent: 'GOAL',
      fallbackReason: null,
    });
    expect(reply.content).toContain('already your confirmed learning goal');
    expect(changes).toEqual({});
  });

  it('asks for a goal before a roadmap when none is saved', async () => {
    const f = fixture({ ...baseContext, goal: null } as LearnerContext);
    f.ai.route.mockResolvedValue(route('ROADMAP'));
    await f.send();
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({
      intent: 'GOAL',
      fallbackReason: 'GOAL_REQUIRED',
    });
    expect(changes).toEqual({});
  });

  it.each(['PROVIDER_UNAVAILABLE', 'INVALID_EMBEDDING'])(
    'falls back to tag matching when retrieval reports %s',
    async (fallbackReason) => {
      const f = fixture();
      f.ai.route.mockResolvedValue(route('ADVICE', { query: 'rest' }));
      f.retrieval.forContext.mockResolvedValue({
        mode: 'RULE_BASED',
        sources: [],
        fallbackReason,
      });
      await f.send('what next?');
      const { reply, changes } = f.finished();
      expect(reply).toMatchObject({
        mode: 'RULE_BASED',
        intent: 'ADVICE',
        fallbackReason,
      });
      expect(reply.sources).toEqual([expect.objectContaining(ref)]);
      expect(f.retrieval.ruleBased).toHaveBeenCalledWith(
        baseContext,
        'what next?',
      );
      expect(changes).toEqual({});
      expect(f.ai.compose).not.toHaveBeenCalled();
    },
  );

  it('refuses to invent a roadmap when no course matches the goal', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('ROADMAP'));
    f.retrieval.forContext.mockResolvedValue({ mode: 'VECTOR', sources: [] });
    await f.send();
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({
      mode: 'SYSTEM',
      intent: 'ROADMAP',
      fallbackReason: 'NO_MATCH',
    });
    expect(changes).toEqual({});
    expect(f.retrieval.forContext).toHaveBeenCalledWith(
      baseContext,
      'Build REST APIs',
    );
  });

  it('answers advice from the AI with cited courses and no saved change', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('ADVICE', { query: 'rest validation' }));
    f.retrieval.forContext.mockResolvedValue({
      mode: 'VECTOR',
      sources: [source],
    });
    f.ai.compose.mockResolvedValue({
      answer: 'Start with REST APIs.',
      courses: [{ courseId, reason: 'Covers validation.' }],
    });
    await f.send('how do I validate?');
    const { reply, changes } = f.finished();
    expect(f.retrieval.forContext).toHaveBeenCalledWith(
      baseContext,
      'rest validation',
    );
    expect(f.ai.compose).toHaveBeenCalledWith(
      baseContext,
      [source],
      [],
      'how do I validate?',
      false,
    );
    expect(reply).toEqual({
      mode: 'AI',
      intent: 'ADVICE',
      content: 'Start with REST APIs.',
      sources: [{ ...ref, reason: 'Covers validation.' }],
      fallbackReason: null,
    });
    expect(changes).toEqual({});
  });

  it('uses the saved goal, then the message, when the route has no query', async () => {
    const f = fixture({ ...baseContext, goal: null } as LearnerContext);
    f.ai.route.mockResolvedValue(route('ADVICE'));
    f.retrieval.forContext.mockResolvedValue({ mode: 'VECTOR', sources: [] });
    f.ai.compose.mockResolvedValue({ answer: 'Hi', courses: [] });
    await f.send('raw question');
    expect(f.retrieval.forContext).toHaveBeenCalledWith(
      expect.anything(),
      'raw question',
    );
  });

  it('stores a pending roadmap proposal built from the chosen courses', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('ROADMAP'));
    f.retrieval.forContext.mockResolvedValue({
      mode: 'VECTOR',
      sources: [source],
    });
    f.ai.compose.mockResolvedValue({
      answer: '',
      courses: [{ courseId, reason: 'First step.' }],
    });
    await f.send();
    const { goal, reply, changes } = f.finished();
    expect(goal).toBe('Build REST APIs');
    expect(changes.pending).toMatchObject({
      version: 0,
      baseActiveVersion: 2,
      goal: 'Build REST APIs',
      evidence: baseContext,
      retrievalMode: 'VECTOR',
      stages: [
        {
          ...ref,
          reason: 'First step.',
          id: `course:${courseId}`,
          title: 'REST APIs',
          objective: 'Build APIs',
          completion: { type: 'COURSE_COMPLETED', courseId },
        },
      ],
    });
    expect(reply).toMatchObject({
      mode: 'AI',
      intent: 'ROADMAP',
      proposalId: changes.pending?.id,
    });
    expect(f.ai.compose.mock.calls[0][4]).toBe(true);
  });

  it.each([
    ['a schema error', new z.ZodError([]), 'INVALID_AI_RESPONSE'],
    [
      'an invalid answer',
      new Error('INVALID_AI_RESPONSE'),
      'INVALID_AI_RESPONSE',
    ],
    [
      'an oversized context',
      new Error('CONTEXT_TOO_LARGE'),
      'INVALID_AI_RESPONSE',
    ],
    ['a provider failure', new RagProviderError('BUSY'), 'PROVIDER_BUSY'],
  ])('falls back and drops changes after %s', async (_name, error, reason) => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('ROADMAP'));
    f.retrieval.forContext.mockResolvedValue({
      mode: 'VECTOR',
      sources: [source],
    });
    f.ai.compose.mockRejectedValue(error);
    await f.send('plan please');
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({ mode: 'RULE_BASED', fallbackReason: reason });
    expect(changes).toEqual({});
    expect(f.retrieval.ruleBased).toHaveBeenCalledWith(
      baseContext,
      'plan please',
    );
  });

  it('rethrows unexpected errors and releases the turn', async () => {
    const f = fixture();
    const failure = new Error('database down');
    f.ai.route.mockRejectedValue(failure);
    await expect(f.send()).rejects.toBe(failure);
    expect(f.store.finish).not.toHaveBeenCalled();
    expect(f.store.release).toHaveBeenCalledWith(f.turn);
  });

  it('discards the reply when the learner data changed meanwhile', async () => {
    const f = fixture();
    f.learner.forUser
      .mockResolvedValueOnce(baseContext)
      .mockResolvedValue({ ...baseContext, goal: 'Something else' });
    f.ai.route.mockResolvedValue(route('ROADMAP'));
    f.retrieval.forContext.mockResolvedValue({
      mode: 'VECTOR',
      sources: [source],
    });
    f.ai.compose.mockResolvedValue({
      answer: '',
      courses: [{ courseId, reason: 'r' }],
    });
    await f.send();
    const { goal, reply, changes } = f.finished();
    expect(reply).toMatchObject({
      mode: 'SYSTEM',
      intent: 'ADVICE',
      fallbackReason: 'CONTEXT_CHANGED',
    });
    expect(changes).toEqual({});
    expect(goal).toBe('Something else');
  });

  it('reports a conflict when the conversation changed after saving', async () => {
    const f = fixture();
    f.ai.route.mockResolvedValue(route('OUT_OF_SCOPE'));
    f.store.read.mockResolvedValue({ revision: 5, conversationId: 'another' });
    await expect(f.send()).rejects.toBeInstanceOf(ConflictException);
    expect(f.store.release).toHaveBeenCalledWith(f.turn);
  });
});

describe('LearningAssistantService.propose', () => {
  it('builds a roadmap for the saved goal without routing the message', async () => {
    const f = fixture();
    f.retrieval.forContext.mockResolvedValue({
      mode: 'VECTOR',
      sources: [source],
    });
    f.ai.compose.mockResolvedValue({
      answer: '',
      courses: [{ courseId, reason: 'r' }],
    });
    await f.service.propose(user, 4);
    expect(f.ai.route).not.toHaveBeenCalled();
    expect(f.store.begin).toHaveBeenCalledWith(
      user.id,
      4,
      'Create a learning roadmap for my confirmed learning goal.',
    );
    expect(f.retrieval.forContext).toHaveBeenCalledWith(
      baseContext,
      'Build REST APIs',
    );
    const { reply, changes } = f.finished();
    expect(reply).toMatchObject({
      intent: 'ROADMAP',
      proposalId: changes.pending?.id,
    });
  });

  it('uses the saved goal as the tag-matching query when it falls back', async () => {
    const f = fixture();
    f.retrieval.forContext.mockResolvedValue({
      mode: 'RULE_BASED',
      sources: [],
      fallbackReason: 'PROVIDER_UNAVAILABLE',
    });
    await f.service.propose(user, 4);
    expect(f.retrieval.ruleBased).toHaveBeenCalledWith(
      baseContext,
      'Build REST APIs',
    );
  });
});
