import { Model, Types } from 'mongoose';
import { AuthUser } from '../common';
import { auditCourse, sourceText } from './utils/catalog';
import { CourseCatalogService } from './services/course-catalog.service';
import { LearningContextService } from './services/learning-context.service';
import { rankSources } from './utils/learning-sources.logic';
import { LearningSourcesService } from './services/learning-sources.service';
import { RagProvider, RagProviderError } from './providers/rag-provider';
import { CourseKnowledge } from './schemas/course-knowledge.schema';

const id = (n: number) => n.toString(16).padStart(24, '0');
const makeSource = (n: number, title: string, tagId: number, tag: string) => {
  const audit = auditCourse(
    {
      _id: id(n),
      title,
      summary: 'Public summary',
      description: 'Public description',
      difficulty: 'beginner',
      status: 'published',
      tagIds: [id(tagId)],
      modules: [],
    },
    [{ _id: id(tagId), name: tag, slug: tag.toLowerCase(), active: true }],
  );
  return {
    ...audit,
    status: 'APPROVED_METADATA_ONLY',
    text: sourceText(audit),
  };
};
const sources = [
  makeSource(1, 'JavaScript Foundations', 10, 'JavaScript'),
  makeSource(2, 'React Interfaces', 11, 'React'),
];
type Context = Awaited<ReturnType<LearningContextService['forUser']>>;
const emptyContext = (): Context => ({
  goal: null,
  declaredLevel: null,
  assessment: {
    evidenceWindow: 'ALL_TIME',
    attemptCount: 0,
    averageScore: null,
  },
  topics: [],
  courses: [],
});

describe('course relevance and deterministic personalization', () => {
  it.each([
    'Learn Python programming',
    'Learn Java programming',
    'Learn C++ programming',
    'Học nấu ăn',
  ])(
    'abstains for unsupported goals %s instead of returning the nearest course',
    (query) => {
      expect(
        rankSources(
          sources,
          emptyContext(),
          query,
          new Map([
            [id(1), 0.7],
            [id(2), 0.61],
          ]),
        ),
      ).toEqual([]);
      expect(rankSources(sources, emptyContext(), query, null)).toEqual([]);
    },
  );

  it('uses exact tag tokens in fallback and supports Vietnamese requests with named technologies', () => {
    expect(
      rankSources(sources, emptyContext(), 'Tôi muốn học React', null).map(
        (s) => s.courseId,
      ),
    ).toEqual([id(2)]);
    expect(
      rankSources(sources, emptyContext(), 'Learn JavaScript', null).map(
        (s) => s.courseId,
      ),
    ).toEqual([id(1)]);
  });

  it('retains explicit tag matches below the semantic threshold and cross-language semantic matches above it', () => {
    expect(
      rankSources(
        sources,
        emptyContext(),
        'React với JavaScript',
        new Map([
          [id(1), 0.7138],
          [id(2), 0.8458],
        ]),
      ),
    ).toHaveLength(2);
    expect(
      rankSources(
        sources,
        emptyContext(),
        'Giao diện tương tác',
        new Map([
          [id(1), 0.6],
          [id(2), 0.76],
        ]),
      )[0].courseId,
    ).toBe(id(2));
  });

  it('uses zero scores as evidence, keeps missing assessments neutral and preserves completed progress', () => {
    const context = emptyContext();
    context.topics = [
      {
        tag: { _id: id(10), name: 'JavaScript', slug: 'javascript' },
        followed: true,
        performance: {
          averageScore: 0,
          latestScore: 0,
          bestScore: 0,
          attemptCount: 1,
          trend: 'INSUFFICIENT_DATA',
        },
      },
    ];
    const first = rankSources(sources, context, 'React JavaScript', null);
    expect(first[0].courseId).toBe(id(1));
    expect(first[0].rankingEvidence.assessedTopics).toEqual([
      { tagId: id(10), averageScore: 0 },
    ]);
    expect(first[1].rankingEvidence.assessedTopics).toEqual([]);
    context.courses = [
      {
        courseId: id(1),
        title: 'JavaScript Foundations',
        difficulty: 'beginner',
        status: 'COMPLETED',
        progressPercentage: 100,
        completedLessonsCount: 1,
        totalLessons: 1,
      },
    ];
    const completed = rankSources(
      sources,
      context,
      'React JavaScript',
      null,
    ).find((s) => s.courseId === id(1))!;
    expect(completed.rankingEvidence.progress?.status).toBe('COMPLETED');
    expect(completed.rankingScore).toBeCloseTo(first[0].rankingScore - 15, 2);
  });
});

describe('grounded course retrieval orchestration', () => {
  const user: AuthUser = {
    id: id(100),
    role: 'student',
    email: 'private@example.test',
  };
  const context = { forUser: jest.fn() };
  const catalog = { approvedSources: jest.fn() };
  const provider = { embed: jest.fn() };
  const knowledge = { find: jest.fn(), aggregate: jest.fn() };
  let service: LearningSourcesService;
  beforeEach(() => {
    jest.resetAllMocks();
    context.forUser.mockResolvedValue(emptyContext());
    catalog.approvedSources.mockResolvedValue(sources);
    provider.embed.mockResolvedValue({
      space: { key: 'test/space', dimensions: 2 },
      vectors: [[1, 0]],
    });
    knowledge.find.mockReturnValue({
      lean: async () =>
        sources.map((s) => ({
          courseId: new Types.ObjectId(s.metadata.courseId),
          metadataHash: s.metadataHash,
          text: s.text,
        })),
    });
    knowledge.aggregate.mockReturnValue({
      option: async () =>
        sources.map((s, i) => ({
          courseId: new Types.ObjectId(s.metadata.courseId),
          metadataHash: s.metadataHash,
          score: i ? 0.85 : 0.6,
        })),
    });
    service = new LearningSourcesService(
      context as unknown as LearningContextService,
      catalog as unknown as CourseCatalogService,
      provider as unknown as RagProvider,
      knowledge as unknown as Model<CourseKnowledge>,
    );
  });

  it('uses only owner evidence and returns citation hashes, never a client score or model content', async () => {
    const result = await service.forUser(user, 'React');
    expect(context.forUser).toHaveBeenCalledWith(user);
    expect(result).toMatchObject({
      mode: 'VECTOR',
      fallbackReason: null,
      coverage: 'PARTIAL_METADATA_ONLY',
    });
    expect(result.sources[0]).toMatchObject({
      courseId: id(2),
      metadataHash: sources[1].metadataHash,
      limitations: expect.arrayContaining(['PUBLIC_METADATA_ONLY']),
    });
    expect(JSON.stringify(result)).not.toMatch(
      /private@example|embedding|transcript/,
    );
    expect(knowledge.find.mock.calls[0][0]).toMatchObject({
      spaceKey: 'test/space',
      dimensions: 2,
    });
    expect(knowledge.aggregate.mock.calls[0][0][0]).toHaveProperty(
      '$vectorSearch.filter',
    );
    expect(
      knowledge.aggregate.mock.calls[0][0][0].$vectorSearch.filter.$and,
    ).toContainEqual({
      metadataHash: { $in: sources.map((s) => s.metadataHash) },
    });
  });

  it.each([
    ['UNAVAILABLE', 'PROVIDER_UNAVAILABLE'],
    ['BUSY', 'PROVIDER_BUSY'],
    ['INVALID_RESPONSE', 'INVALID_EMBEDDING'],
  ] as const)('falls back safely on %s', async (code, reason) => {
    provider.embed.mockRejectedValueOnce(new RagProviderError(code));
    const result = await service.forUser(user, 'React');
    expect(result).toMatchObject({
      mode: 'RULE_BASED',
      fallbackReason: reason,
    });
    expect(result.sources.map((s) => s.courseId)).toEqual([id(2)]);
    expect(knowledge.aggregate).not.toHaveBeenCalled();
  });

  it('uses saved goal or followed tags when a query is omitted, but an explicit unsupported goal wins', async () => {
    context.forUser.mockResolvedValue({ ...emptyContext(), goal: 'React' });
    expect((await service.forUser(user)).sources[0].courseId).toBe(id(2));
    // Force realistic low similarities for an unsupported topic.
    knowledge.aggregate.mockReturnValue({
      option: async () =>
        sources.map((s) => ({
          courseId: s.metadata.courseId,
          metadataHash: s.metadataHash,
          score: 0.6,
        })),
    });
    expect(
      (await service.forUser(user, 'Learn Python programming')).coverage,
    ).toBe('NO_MATCH');
    expect(provider.embed.mock.calls[1][0][0]).toContain('Query: Learn Python');
  });

  it('returns NO_MATCH without calling AI for an empty context/catalog', async () => {
    expect((await service.forUser(user)).fallbackReason).toBe('NO_QUERY');
    catalog.approvedSources.mockResolvedValue([]);
    expect((await service.forUser(user, 'React')).fallbackReason).toBe(
      'NO_APPROVED_SOURCES',
    );
    expect(provider.embed).not.toHaveBeenCalled();
  });

  it('falls back for missing/incompatible vectors, unavailable search or incomplete asynchronous ingestion', async () => {
    knowledge.find.mockReturnValueOnce({ lean: async () => [] });
    expect((await service.forUser(user, 'React')).fallbackReason).toBe(
      'INDEX_NOT_READY',
    );
    knowledge.aggregate.mockReturnValueOnce({
      option: async () => {
        throw new Error('search unavailable');
      },
    });
    expect((await service.forUser(user, 'React')).fallbackReason).toBe(
      'VECTOR_SEARCH_UNAVAILABLE',
    );
    knowledge.aggregate.mockReturnValueOnce({ option: async () => [] });
    expect((await service.forUser(user, 'React')).fallbackReason).toBe(
      'INDEX_NOT_READY',
    );
  });

  it('rechecks approval after inference and never exposes a withdrawn or changed source', async () => {
    catalog.approvedSources
      .mockResolvedValueOnce(sources)
      .mockResolvedValueOnce([
        sources[0],
        { ...sources[1], metadataHash: 'b'.repeat(64) },
      ]);
    expect((await service.forUser(user, 'React')).sources).toEqual([]);
  });

  it('propagates catalog/database failures instead of pretending there are no relevant courses', async () => {
    knowledge.find.mockImplementationOnce(() => {
      throw new Error('DB unavailable');
    });
    await expect(service.forUser(user, 'React')).rejects.toThrow(
      'DB unavailable',
    );
    catalog.approvedSources.mockRejectedValueOnce(
      new Error('Catalog unavailable'),
    );
    await expect(service.forUser(user, 'React')).rejects.toThrow(
      'Catalog unavailable',
    );
  });
});
