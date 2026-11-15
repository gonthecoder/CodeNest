import {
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
