import {
  summarizeAssessments,
  validTagScores,
} from './utils/assessment-analytics';

const tags = [
  { _id: 'js', name: 'JavaScript', slug: 'javascript' },
  { _id: 'db', name: 'Databases', slug: 'databases' },
];
const evidence = (scores: number[]) =>
  scores.map((score) => ({ score, tagScores: { js: score } }));

describe('assessment evidence analytics (newest first)', () => {
  it('returns empty metrics without attempts', async () => {
    expect(await summarizeAssessments([], tags)).toEqual({
      attemptCount: 0,
      averageScore: null,
      topicPerformance: [],
      strengths: [],
      developmentAreas: [],
    });
  });

  it('preserves zero, one attempt and independent overall/topic scores', async () => {
    const summary = await summarizeAssessments(
      [
        {
          score: 50,
          tagScores: new Map([
            ['js', 0],
            ['db', 100],
          ]),
        },
      ],
      tags,
    );
    expect(summary.averageScore).toBe(50);
    expect(summary.topicPerformance).toEqual([
      {
        tag: tags[1],
        averageScore: 100,
        latestScore: 100,
        bestScore: 100,
        attemptCount: 1,
        trend: 'INSUFFICIENT_DATA',
      },
      {
        tag: tags[0],
        averageScore: 0,
        latestScore: 0,
        bestScore: 0,
        attemptCount: 1,
        trend: 'INSUFFICIENT_DATA',
      },
    ]);
    expect(summary.strengths).toHaveLength(1);
    expect(summary.developmentAreas[0].averageScore).toBe(0);
  });

  it('uses all attempts, including evidence older than the Profile history limit', async () => {
    const summary = await summarizeAssessments(
      evidence([...Array<number>(12).fill(100), 0]),
      tags,
    );
    expect(summary.attemptCount).toBe(13);
    expect(summary.averageScore).toBe(92);
    expect(summary.topicPerformance[0]).toMatchObject({
      averageScore: 92,
      latestScore: 100,
      bestScore: 100,
      attemptCount: 13,
    });
  });

  it.each([0, 69, 70, 100])(
    'keeps the rounded-score strength boundary at 70 (score=%s)',
    async (score) => {
      const summary = await summarizeAssessments(evidence([score]), tags);
      expect(summary.strengths.length).toBe(score >= 70 ? 1 : 0);
      expect(summary.developmentAreas.length).toBe(score < 70 ? 1 : 0);
    },
  );

  it('averages each topic separately and orders equal averages deterministically', async () => {
    const summary = await summarizeAssessments(
      [
        { score: 80, tagScores: { js: 90, db: 70 } },
        { score: 60, tagScores: { js: 50 } },
      ],
      tags,
    );
    expect(
      summary.topicPerformance.map((topic) => [
        topic.tag._id,
        topic.averageScore,
        topic.attemptCount,
      ]),
    ).toEqual([
      ['db', 70, 1],
      ['js', 70, 2],
    ]);
    expect(summary.topicPerformance[1].latestScore).toBe(90);
  });

  it('skips deleted/inactive tags and malformed scores rather than coercing them to zero', async () => {
    expect(validTagScores({ js: '90', db: null, missing: undefined })).toEqual(
      [],
    );
    const summary = await summarizeAssessments(
      [
        { score: Number.NaN, tagScores: { js: -1, db: Infinity, deleted: 80 } },
        { score: 101, tagScores: { js: 101, db: Number.NaN } },
        { score: null, tagScores: null },
        { score: undefined, tagScores: [] },
        { score: 60, tagScores: { js: 60 } },
      ],
      tags,
    );
    expect(summary.attemptCount).toBe(5);
    expect(summary.averageScore).toBe(60);
    expect(summary.topicPerformance).toHaveLength(1);
    expect(summary.topicPerformance[0].attemptCount).toBe(1);
  });

  it.each([
    [[80, 80, 80, 75, 75, 75], 'IMPROVING'],
    [[70, 70, 70, 75, 75, 75], 'DECLINING'],
    [[79, 79, 79, 75, 75, 75], 'STABLE'],
    [[80, 80, 80, 75, 75], 'INSUFFICIENT_DATA'],
    [[80, 80, 80, 75, 75, 75, 100, 100], 'IMPROVING'],
    [[80, 80, 79, 75, 75, 75], 'STABLE'],
  ])(
    'calculates trend on only the latest six valid topic scores (%j)',
    async (scores, trend) => {
      const summary = await summarizeAssessments(
        evidence(scores as number[]),
        tags,
      );
      expect(summary.topicPerformance[0].trend).toBe(trend);
    },
  );

  it('consumes an async cursor and propagates query failures', async () => {
    async function* cursor() {
      yield { score: 80, tagScores: { js: 80 } };
      throw new Error('database unavailable');
    }
    await expect(summarizeAssessments(cursor(), tags)).rejects.toThrow(
      'database unavailable',
    );
  });
});
