import { AssessmentAnalyticsService } from './services/assessment-analytics.service';

// Pins AssessmentAnalyticsService.skillEstimates output before its topic mapping is extracted.
type Level = 'beginner' | 'intermediate' | 'advanced';
const levels: Level[] = ['beginner', 'intermediate', 'advanced'];

const quiz = (topicId: string, prefix: string, count: number, offset = 0) => ({
  topicId,
  metadataUpdatedAt: 1,
  questions: new Map(
    Array.from({ length: count }, (_, i) => [
      `${prefix}-q${i}`,
      { difficulty: levels[(i + offset) % 3] },
    ]),
  ),
});

const practiceQuizzes = new Map<string, ReturnType<typeof quiz>>([
  ['quiz-js-a', quiz('js', 'js-a', 9)],
  ['quiz-js-b', quiz('js', 'js-b', 6, 1)],
  ['quiz-react', quiz('react', 'react', 9, 2)],
  ['quiz-node', quiz('node', 'node', 12)],
]);

const tags = [
  { _id: 'js', name: 'JavaScript', slug: 'javascript' },
  { _id: 'react', name: 'React', slug: 'react' },
  { _id: 'html', name: 'HTML', slug: 'html' },
  { _id: 'node', name: 'Node.js', slug: 'node' },
];

type Topic = {
  answers: Map<
    string,
    { difficulty: Level; correct: boolean; attemptId: string }
  >;
  questionDifficulties: Map<string, Level>;
  lastEvidenceAt: Date | null;
};

// Answers per topic: [questionId prefix, how many, correct when index % n !== 0].
const answerPlan: Record<string, [string, number, number][]> = {
  js: [
    ['js-a', 9, 4],
    ['js-b', 2, 2],
  ],
  react: [['react', 3, 2]],
  node: [['node', 7, 3]],
};

function service(skillLevel: string, scanLimited: boolean) {
  const users = {
    findOne: () => ({ select: () => ({ lean: async () => ({ skillLevel }) }) }),
  };
  const analytics = new AssessmentAnalyticsService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    users as never,
  );
  const target = analytics as unknown as Record<string, unknown>;
  target.activeTags = async () => tags;
  target.practiceQuizzes = async () => practiceQuizzes;
  target.scanEvidence = async (
    _userId: string,
    _quizzes: unknown,
    topics: Map<string, Topic>,
  ) => {
    for (const [topicId, plan] of Object.entries(answerPlan)) {
      const topic = topics.get(topicId);
      if (!topic) continue;
      for (const [prefix, count, every] of plan)
        for (let i = 0; i < count; i++) {
          const id = `${prefix}-q${i}`;
          const difficulty = topic.questionDifficulties.get(id);
          if (difficulty)
            topic.answers.set(id, {
              difficulty,
              correct: i % every !== 0,
              attemptId: `attempt-${prefix}`,
            });
        }
      topic.lastEvidenceAt = new Date('2026-01-02T03:04:05.000Z');
    }
    return scanLimited;
  };
  return analytics;
}

describe('AssessmentAnalyticsService.skillEstimates (characterization)', () => {
  it.each([
    ['a declared level, full scan', 'intermediate', false],
    ['an unknown declared level, limited scan', 'expert', true],
  ])('keeps the per-topic estimates for %s', async (_name, level, limited) => {
    const result = await service(level, limited).skillEstimates('user');
    expect(result).toMatchSnapshot();
  });
});
