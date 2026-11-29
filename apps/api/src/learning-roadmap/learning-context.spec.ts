import { Types } from 'mongoose';
import { AccountUnavailableException } from '../common/exceptions';
import { LearningContextService } from './services/learning-context.service';

const id = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const query = (value: unknown) => ({
  select: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(value),
});

function fixture() {
  const auth = {
    id: String(id(1)),
    role: 'student' as const,
    email: 'private@example.test',
  };
  const users = {
    findById: jest
      .fn()
      .mockReturnValue(query({ skillLevel: 'beginner', followedTags: [] })),
  };
  const tags = { find: jest.fn().mockReturnValue(query([])) };
  const analytics = {
    performance: jest.fn().mockResolvedValue({
      assessmentSummary: {
        attemptCount: 0,
        averageScore: null,
        topicPerformance: [],
      },
    }),
  };
  const progress = { listMyLearningProgress: jest.fn().mockResolvedValue([]) };
  const service = new LearningContextService(
    users as never,
    tags as never,
    analytics as never,
    progress as never,
  );
  return { auth, users, tags, analytics, progress, service };
}

describe('learner context', () => {
  it('keeps missing goal and assessment unknown for a legacy/new user', async () => {
    const f = fixture();
    await expect(f.service.forUser(f.auth)).resolves.toEqual({
      goal: null,
      declaredLevel: 'beginner',
      assessment: {
        evidenceWindow: 'ALL_TIME',
        attemptCount: 0,
        averageScore: null,
      },
      topics: [],
      courses: [],
    });
    expect(f.users.findById).toHaveBeenCalledWith(f.auth.id);
    expect(f.tags.find).not.toHaveBeenCalled();
    expect(f.analytics.performance).toHaveBeenCalledWith(f.auth.id);
    expect(f.progress.listMyLearningProgress).toHaveBeenCalledWith(f.auth);
  });

  it('preserves zero scores, counts and trends; followed but unassessed tags stay null', async () => {
    const f = fixture();
    const tag = (n: number) => ({
      _id: String(id(n)),
      name: `Topic ${n}`,
      slug: `topic-${n}`,
    });
    f.users.findById.mockReturnValue(
      query({
        learningGoal: '  Build APIs  ',
        skillLevel: 'intermediate',
        followedTags: [id(10), id(11), id(99)],
        email: 'private@example.test',
        passwordHash: 'secret',
        displayName: 'Private name',
      }),
    );
    f.tags.find.mockReturnValue(query([tag(10), tag(11)]));
    const evidence = {
      averageScore: 0,
      latestScore: 0,
      bestScore: 0,
      attemptCount: 1,
      trend: 'INSUFFICIENT_DATA',
    };
    f.analytics.performance.mockResolvedValue({
      assessmentSummary: {
        attemptCount: 2,
        averageScore: 0,
        topicPerformance: [
          { tag: tag(10), ...evidence },
          {
            tag: tag(12),
            ...evidence,
            averageScore: 80,
            latestScore: 80,
            bestScore: 80,
          },
        ],
      },
    });
    const result = await f.service.forUser(f.auth);
    expect(result.goal).toBe('Build APIs');
    expect(result.assessment.averageScore).toBe(0);
    expect(result.topics).toEqual([
      { tag: tag(10), followed: true, performance: evidence },
      { tag: tag(11), followed: true, performance: null },
      {
        tag: tag(12),
        followed: false,
        performance: {
          ...evidence,
          averageScore: 80,
          latestScore: 80,
          bestScore: 80,
        },
      },
    ]);
    expect(f.tags.find).toHaveBeenCalledWith({
      _id: { $in: [id(10), id(11), id(99)] },
      active: true,
    });
    for (const field of [
      'id',
      'email',
      'displayName',
      'passwordHash',
      'answers',
    ])
      expect(result).not.toHaveProperty(field);
  });

  it('uses canonical progress statuses and stable ordering without exposing private fields', async () => {
    const f = fixture();
    f.progress.listMyLearningProgress.mockResolvedValue(
      [
        {
          courseId: String(id(20)),
          title: 'APIs',
          difficulty: 'beginner',
          status: 'IN_PROGRESS',
          progressPercentage: 50,
          completedLessonsCount: 1,
          totalLessons: 2,
          completedAt: new Date(),
          storagePath: 'private',
          source: 'stripe',
        },
        {
          courseId: String(id(21)),
          title: 'Testing',
          difficulty: 'intermediate',
          status: 'COMPLETED',
          progressPercentage: 100,
          completedLessonsCount: 2,
          totalLessons: 2,
        },
      ].reverse(),
    );
    const result = await f.service.forUser(f.auth);
    expect(result.courses).toEqual([
      {
        courseId: String(id(20)),
        title: 'APIs',
        difficulty: 'beginner',
        status: 'IN_PROGRESS',
        progressPercentage: 50,
        completedLessonsCount: 1,
        totalLessons: 2,
      },
      {
        courseId: String(id(21)),
        title: 'Testing',
        difficulty: 'intermediate',
        status: 'COMPLETED',
        progressPercentage: 100,
        completedLessonsCount: 2,
        totalLessons: 2,
      },
    ]);
  });

  it('rejects a missing user before querying learning data', async () => {
    const f = fixture();
    f.users.findById.mockReturnValue(query(null));
    await expect(f.service.forUser(f.auth)).rejects.toBeInstanceOf(
      AccountUnavailableException,
    );
    expect(f.analytics.performance).not.toHaveBeenCalled();
    expect(f.progress.listMyLearningProgress).not.toHaveBeenCalled();
  });

  it('propagates evidence failures instead of reporting an unassessed user', async () => {
    const f = fixture();
    f.analytics.performance.mockRejectedValue(
      new Error('Evidence unavailable'),
    );
    await expect(f.service.forUser(f.auth)).rejects.toThrow(
      'Evidence unavailable',
    );
  });
});
