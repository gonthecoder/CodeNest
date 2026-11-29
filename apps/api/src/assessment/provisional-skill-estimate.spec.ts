import {
  calculateProvisionalProgressGuidance,
  calculateProvisionalSkillEstimate,
  PracticeAnswer,
  SKILL_ESTIMATE_POLICY_VERSION,
} from './utils/provisional-skill-estimate';

const evidence = (...answers: PracticeAnswer[]) =>
  new Map(answers.map((answer, index) => [String(index), answer]));
const beginnerRight = { difficulty: 'beginner', correct: true } as const;
const beginnerWrong = { difficulty: 'beginner', correct: false } as const;
const intermediateRight = {
  difficulty: 'intermediate',
  correct: true,
} as const;
const intermediateWrong = {
  difficulty: 'intermediate',
  correct: false,
} as const;
const advancedRight = { difficulty: 'advanced', correct: true } as const;

describe('provisional skill estimate v1', () => {
  it('reports policy version and rejects fewer than five distinct questions', () => {
    expect(SKILL_ESTIMATE_POLICY_VERSION).toBe('provisional-mvp-v1');
    expect(
      calculateProvisionalSkillEstimate(
        evidence(...Array(4).fill(beginnerRight)),
        true,
      ),
    ).toMatchObject({
      status: 'INSUFFICIENT_DATA',
      provisionalLevel: null,
      confidence: null,
      sampleSize: 4,
      correct: 4,
      total: 4,
      reasonCodes: ['NOT_ENOUGH_DISTINCT_QUESTIONS'],
    });
  });

  it.each([
    [
      evidence(
        beginnerRight,
        beginnerRight,
        beginnerWrong,
        intermediateRight,
        intermediateWrong,
      ),
      'beginner',
    ],
    [
      evidence(
        beginnerRight,
        beginnerRight,
        beginnerWrong,
        intermediateRight,
        intermediateRight,
      ),
      'intermediate',
    ],
    [
      evidence(
        beginnerRight,
        beginnerRight,
        beginnerRight,
        intermediateRight,
        intermediateWrong,
      ),
      'beginner',
    ],
    [
      evidence(
        beginnerRight,
        beginnerRight,
        beginnerRight,
        beginnerRight,
        intermediateRight,
      ),
      'beginner',
    ],
    [
      evidence(
        beginnerRight,
        beginnerWrong,
        ...Array<PracticeAnswer>(4).fill(intermediateRight),
        ...Array<PracticeAnswer>(2).fill(intermediateWrong),
      ),
      'beginner',
    ],
    [
      evidence(
        intermediateRight,
        intermediateRight,
        intermediateRight,
        intermediateWrong,
        advancedRight,
      ),
      'intermediate',
    ],
  ])(
    'applies total and difficulty thresholds to the unique sample',
    (answers, provisionalLevel) => {
      expect(calculateProvisionalSkillEstimate(answers, true)).toMatchObject({
        status: 'PROVISIONAL',
        provisionalLevel,
        confidence: 'low',
        total: answers.size,
      });
    },
  );

  it('rejects 149/187 even though the display percentage rounds to 80', () => {
    expect(Math.round((149 / 187) * 100)).toBe(80);
    const answers = evidence(
      ...Array(149).fill(intermediateRight),
      ...Array(38).fill(intermediateWrong),
    );
    expect(calculateProvisionalSkillEstimate(answers, true)).toMatchObject({
      provisionalLevel: null,
      correct: 149,
      total: 187,
      reasonCodes: ['LOW_SCORE'],
    });
  });

  it('reports difficulty gaps without assigning Advanced', () => {
    const answers = evidence(
      intermediateRight,
      ...Array(4).fill(advancedRight),
    );
    expect(calculateProvisionalSkillEstimate(answers, true)).toMatchObject({
      provisionalLevel: null,
      confidence: null,
      byDifficulty: {
        advanced: { correct: 4, total: 4 },
        intermediate: { correct: 1, total: 1 },
      },
      reasonCodes: [
        'INSUFFICIENT_DIFFICULTY_COVERAGE',
        'ADVANCED_NOT_SUPPORTED',
      ],
    });
  });

  it('distinguishes a real zero from no attempt or no eligible quiz', () => {
    expect(
      calculateProvisionalSkillEstimate(
        evidence(...Array(5).fill(beginnerWrong)),
        true,
      ),
    ).toMatchObject({ correct: 0, total: 5, reasonCodes: ['LOW_SCORE'] });
    expect(calculateProvisionalSkillEstimate(evidence(), true)).toMatchObject({
      correct: 0,
      total: 0,
      byDifficulty: {},
      reasonCodes: ['NOT_ENOUGH_DISTINCT_QUESTIONS'],
    });
    expect(calculateProvisionalSkillEstimate(evidence(), false)).toMatchObject({
      correct: 0,
      total: 0,
      reasonCodes: ['NO_ELIGIBLE_PRACTICE'],
    });
  });

  it('withholds an estimate when the bounded scan cannot resolve the sample', () => {
    expect(
      calculateProvisionalSkillEstimate(
        evidence(...Array(5).fill(beginnerRight)),
        true,
        true,
      ),
    ).toMatchObject({
      provisionalLevel: null,
      correct: 5,
      total: 5,
      reasonCodes: ['EVIDENCE_SCAN_LIMIT'],
    });
  });
});

describe('provisional skill progress guidance', () => {
  const javascript = [
    beginnerRight,
    beginnerRight,
    beginnerWrong,
    intermediateRight,
    intermediateWrong,
  ];

  it('solves the overall and difficulty thresholds together for JavaScript 3/5', () => {
    const estimate = calculateProvisionalSkillEstimate(
      evidence(...javascript),
      true,
    );

    expect(estimate.provisionalLevel).toBe('beginner');
    expect(
      calculateProvisionalProgressGuidance(estimate, {
        beginner: 3,
        intermediate: 2,
        advanced: 0,
      }),
    ).toMatchObject({
      targetLevel: 'intermediate',
      requirements: {
        minimumDistinctQuestions: 5,
        minimumOverallAccuracyPercent: 80,
        targetDifficulty: 'intermediate',
        minimumTargetDifficultyQuestions: 2,
        minimumTargetDifficultyAccuracyPercent: 75,
      },
      bestCaseNewCorrectQuestionsNeeded: 5,
      bestCaseNewTargetDifficultyQuestionsNeeded: 2,
      availableUnseenEligibleQuestions: 5,
      availableUnseenTargetDifficultyQuestions: 2,
      canMeetTargetWithCurrentBank: true,
      reasonCodes: [],
    });

    const withNew = (...answers: PracticeAnswer[]) =>
      calculateProvisionalSkillEstimate(
        evidence(...javascript, ...answers),
        true,
      );
    expect(
      withNew(
        beginnerRight,
        beginnerRight,
        beginnerRight,
        intermediateRight,
        intermediateRight,
      ),
    ).toMatchObject({
      provisionalLevel: 'intermediate',
      correct: 8,
      total: 10,
      byDifficulty: { intermediate: { correct: 3, total: 4 } },
    });
    expect(
      withNew(
        beginnerRight,
        beginnerRight,
        intermediateRight,
        intermediateRight,
      ),
    ).toMatchObject({ provisionalLevel: 'beginner', correct: 7, total: 9 });
    expect(
      withNew(
        beginnerRight,
        beginnerRight,
        beginnerRight,
        beginnerRight,
        intermediateRight,
      ),
    ).toMatchObject({
      provisionalLevel: 'beginner',
      correct: 8,
      total: 10,
      byDifficulty: { intermediate: { correct: 2, total: 3 } },
    });
    expect(
      calculateProvisionalProgressGuidance(withNew(intermediateWrong), {
        beginner: 4,
        intermediate: 5,
        advanced: 0,
      }),
    ).toMatchObject({
      targetLevel: 'beginner',
      bestCaseNewCorrectQuestionsNeeded: 2,
      bestCaseNewTargetDifficultyQuestionsNeeded: 0,
      canMeetTargetWithCurrentBank: true,
    });
  });

  it.each([
    [2, 2, ['NOT_ENOUGH_NEW_QUESTIONS']],
    [4, 1, ['INSUFFICIENT_NEW_DIFFICULTY_COVERAGE']],
    [
      0,
      0,
      ['NOT_ENOUGH_NEW_QUESTIONS', 'INSUFFICIENT_NEW_DIFFICULTY_COVERAGE'],
    ],
  ])(
    'requires both total and difficulty availability (beginner=%i, intermediate=%i)',
    (beginner, intermediate, reasonCodes) => {
      expect(
        calculateProvisionalProgressGuidance(
          calculateProvisionalSkillEstimate(evidence(...javascript), true),
          { beginner, intermediate, advanced: 0 },
        ),
      ).toMatchObject({
        availableUnseenEligibleQuestions: beginner + intermediate,
        availableUnseenTargetDifficultyQuestions: intermediate,
        canMeetTargetWithCurrentBank: false,
        reasonCodes,
      });
    },
  );

  it('uses the target difficulty deficit when it exceeds the overall deficit', () => {
    const answers = [
      beginnerRight,
      beginnerRight,
      beginnerRight,
      beginnerRight,
      intermediateWrong,
    ];
    const estimate = calculateProvisionalSkillEstimate(
      evidence(...answers),
      true,
    );
    expect(
      calculateProvisionalProgressGuidance(estimate, {
        beginner: 0,
        intermediate: 3,
        advanced: 0,
      }),
    ).toMatchObject({
      bestCaseNewCorrectQuestionsNeeded: 3,
      bestCaseNewTargetDifficultyQuestionsNeeded: 3,
      canMeetTargetWithCurrentBank: true,
    });
    expect(
      calculateProvisionalProgressGuidance(
        calculateProvisionalSkillEstimate(
          evidence(...answers, intermediateWrong),
          true,
        ),
        { beginner: 0, intermediate: 6, advanced: 0 },
      ),
    ).toMatchObject({
      targetLevel: 'intermediate',
      bestCaseNewCorrectQuestionsNeeded: 6,
      bestCaseNewTargetDifficultyQuestionsNeeded: 6,
      canMeetTargetWithCurrentBank: true,
    });
  });

  it('withholds incomplete evidence and does not offer a target above Intermediate', () => {
    const unseen = { beginner: 5, intermediate: 5, advanced: 0 };
    expect(
      calculateProvisionalProgressGuidance(
        calculateProvisionalSkillEstimate(evidence(...javascript), true, true),
        unseen,
      ),
    ).toMatchObject({
      targetLevel: 'beginner',
      availableUnseenEligibleQuestions: null,
      availableUnseenTargetDifficultyQuestions: null,
      bestCaseNewCorrectQuestionsNeeded: null,
      bestCaseNewTargetDifficultyQuestionsNeeded: null,
      canMeetTargetWithCurrentBank: false,
      reasonCodes: ['EVIDENCE_SCAN_LIMIT'],
    });
    expect(
      calculateProvisionalProgressGuidance(
        calculateProvisionalSkillEstimate(
          evidence(...javascript, ...Array(5).fill(intermediateRight)),
          true,
        ),
        unseen,
      ),
    ).toMatchObject({
      targetLevel: null,
      requirements: null,
      availableUnseenEligibleQuestions: 10,
      availableUnseenTargetDifficultyQuestions: null,
      bestCaseNewCorrectQuestionsNeeded: null,
      bestCaseNewTargetDifficultyQuestionsNeeded: null,
      canMeetTargetWithCurrentBank: false,
      reasonCodes: ['ADVANCED_NOT_SUPPORTED'],
    });
  });
});
