import {
  getOverallReadiness,
  gradeOverallAssessment,
  OVERALL_RULES,
  OVERALL_TOPICS,
  selectOverallQuestions,
  type SnapshotQuestion,
} from './utils/comprehensive-assessment';

function questionsFor(
  topic: SnapshotQuestion['topic'],
  beginner: number,
  intermediate: number,
): SnapshotQuestion[] {
  return Array.from({ length: beginner + intermediate }, (_, index) => ({
    id: `${topic.slug}-${index}`,
    topic,
    stem: `Question ${index + 1} about ${topic.name}.`,
    options: ['First choice', 'Second choice', 'Third choice', 'Fourth choice'],
    answerIndex: index % 4,
    difficulty: index < beginner ? 'beginner' : 'intermediate',
  }));
}

function completeBlueprint(
  overrides: Record<string, [beginner: number, intermediate: number]> = {},
) {
  return OVERALL_TOPICS.flatMap((topic) =>
    questionsFor(
      topic,
      ...(overrides[topic.slug] ??
        (topic.slug === 'react' || topic.slug === 'rest-api'
          ? [1, 3]
          : [2, 2])),
    ),
  );
}

function answersFor(questions: readonly SnapshotQuestion[], misses: string[]) {
  return new Map(
    questions.map(({ id, answerIndex }) => [
      id,
      misses.includes(id) ? (answerIndex + 1) % 4 : answerIndex,
    ]),
  );
}

describe('comprehensive assessment blueprint', () => {
  it('samples 28 unrelated question IDs with four questions per topic and sufficient coverage', () => {
    const bank = completeBlueprint({ testing: [2, 3] });
    expect(getOverallReadiness(bank).ready).toBe(true);
    const selected = selectOverallQuestions(bank);
    expect(selected).not.toBeNull();
    expect(selected).toHaveLength(28);
    expect(new Set(selected?.map(({ id }) => id)).size).toBe(28);
    for (const { slug } of OVERALL_TOPICS) {
      const topicQuestions = selected?.filter(
        ({ topic }) => topic.slug === slug,
      );
      expect(topicQuestions).toHaveLength(4);
      expect(
        topicQuestions?.filter(({ difficulty }) => difficulty === 'beginner')
          .length,
      ).toBeGreaterThanOrEqual(1);
      expect(
        topicQuestions?.filter(
          ({ difficulty }) => difficulty === 'intermediate',
        ).length,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(selected?.every((question) => bank.includes(question))).toBe(true);
  });

  it('reports shortages by topic and difficulty, even when aggregate counts are met', () => {
    const bank = completeBlueprint({
      javascript: [0, 4],
      typescript: [3, 1],
      testing: [1, 2],
    });
    expect(getOverallReadiness(bank)).toMatchObject({
      ready: false,
      topics: expect.arrayContaining([
        expect.objectContaining({
          slug: 'javascript',
          missingBeginner: 1,
          missingIntermediate: 0,
          missingTotal: 0,
        }),
        expect.objectContaining({
          slug: 'typescript',
          missingBeginner: 0,
          missingIntermediate: 1,
          missingTotal: 0,
        }),
        expect.objectContaining({
          slug: 'testing',
          missingBeginner: 0,
          missingIntermediate: 0,
          missingTotal: 1,
        }),
      ]),
    });
    expect(selectOverallQuestions(bank)).toBeNull();
  });

  it('excludes duplicate IDs and stems, invalid options, and Advanced questions', () => {
    const bank = completeBlueprint({ javascript: [1, 2] });
    const source = bank[0];
    bank.push(
      { ...source, stem: 'A distinct stem with an already counted ID.' },
      {
        ...source,
        id: 'duplicate-stem',
        stem: ` ${source.stem.toUpperCase()} `,
      },
      {
        ...source,
        id: 'invalid-options',
        stem: 'A question with duplicate answer choices.',
        options: ['Same', 'same', 'Third choice', 'Fourth choice'],
      },
      {
        ...source,
        id: 'advanced-question',
        stem: 'An advanced question used only for practice.',
        difficulty: 'advanced' as SnapshotQuestion['difficulty'],
      },
      {
        ...source,
        id: 'invalid-answer-index',
        stem: 'A question without a valid stored answer index.',
        answerIndex: 1.5,
      },
    );
    expect(getOverallReadiness(bank)).toMatchObject({
      ready: false,
      topics: expect.arrayContaining([
        expect.objectContaining({
          slug: 'javascript',
          beginner: 1,
          intermediate: 2,
          missingTotal: 1,
        }),
      ]),
    });
  });
});

describe('overall-provisional-v1 grading', () => {
  const questions = completeBlueprint();

  it('fails with 22 of 28 answers despite passing topic and Intermediate requirements', () => {
    const answers = answersFor(questions, [
      'javascript-0',
      'typescript-0',
      'react-0',
      'nodejs-0',
      'rest-api-0',
      'mongodb-0',
    ]);
    expect(gradeOverallAssessment(questions, answers)).toMatchObject({
      score: { correct: 22, total: 28 },
      conditions: { overall: false, topics: true, intermediate: true },
      passed: false,
    });
  });

  it('passes with 23 overall, two JavaScript answers, and exactly 75% Intermediate', () => {
    const answers = answersFor(questions, [
      'javascript-0',
      'javascript-2',
      'typescript-2',
      'react-1',
      'nodejs-2',
    ]);
    expect(gradeOverallAssessment(questions, answers)).toMatchObject({
      score: { correct: 23, total: 28 },
      intermediate: { correct: 12, total: 16 },
      topics: expect.arrayContaining([
        {
          slug: 'javascript',
          name: 'JavaScript',
          correct: 2,
          total: 4,
          passed: true,
        },
      ]),
      conditions: { overall: true, topics: true, intermediate: true },
      passed: true,
    });
  });

  it('fails if an individual topic has only one correct answer', () => {
    const answers = answersFor(questions, [
      'javascript-0',
      'javascript-1',
      'javascript-2',
    ]);
    expect(gradeOverallAssessment(questions, answers)).toMatchObject({
      score: { correct: 25, total: 28 },
      conditions: { overall: true, topics: false, intermediate: true },
      passed: false,
    });
  });

  it('fails if Intermediate evidence is below 75% despite passing the other conditions', () => {
    const answers = answersFor(questions, [
      'javascript-2',
      'typescript-2',
      'react-1',
      'nodejs-2',
      'rest-api-1',
    ]);
    expect(gradeOverallAssessment(questions, answers)).toMatchObject({
      score: { correct: 23, total: 28 },
      intermediate: { correct: 11, total: 16 },
      conditions: { overall: true, topics: true, intermediate: false },
      passed: false,
    });
  });

  it('uses the actual Intermediate count when the randomized form has 17', () => {
    const harderForm = completeBlueprint({ testing: [1, 3] });
    const misses = [
      'javascript-2',
      'typescript-2',
      'react-1',
      'nodejs-2',
      'rest-api-1',
    ];
    const below = gradeOverallAssessment(
      harderForm,
      answersFor(harderForm, misses),
    );
    expect(below).toMatchObject({
      intermediate: { correct: 12, total: 17 },
      conditions: { overall: true, topics: true, intermediate: false },
      passed: false,
    });
    const above = gradeOverallAssessment(
      harderForm,
      answersFor(harderForm, misses.slice(1)),
    );
    expect(above).toMatchObject({
      intermediate: { correct: 13, total: 17 },
      passed: true,
    });
  });

  it('uses the captured rules and topic names from the attempt', () => {
    const snapshots = questions.map((question) => ({
      ...question,
      topic: { ...question.topic, name: `${question.topic.name} at start` },
    }));
    const answers = answersFor(snapshots, ['javascript-0']);
    expect(
      gradeOverallAssessment(snapshots, answers, {
        ...OVERALL_RULES,
        overallPercent: 100,
      }),
    ).toMatchObject({
      score: { correct: 27, total: 28 },
      topics: expect.arrayContaining([
        expect.objectContaining({ name: 'JavaScript at start' }),
      ]),
      conditions: { overall: false, topics: true, intermediate: true },
      passed: false,
    });
  });

  it('does not pass an empty or incomplete blueprint', () => {
    expect(gradeOverallAssessment([], new Map()).passed).toBe(false);
    const incomplete = questions.slice(1);
    expect(
      gradeOverallAssessment(incomplete, answersFor(incomplete, [])).passed,
    ).toBe(false);
  });
});
