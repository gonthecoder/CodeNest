import {
  assessmentGapFromAttempts,
  levelFit,
  normaliseEngagement,
  scoreRecommendation,
} from './recommendation.logic';

describe('transparent recommendation scoring', () => {
  it('uses the agreed 45/30/15/10 weighting', () => {
    expect(
      scoreRecommendation({
        assessmentGap: 80,
        tagMatch: 50,
        difficultyFit: 100,
        engagement: 25,
      }),
    ).toBe(69);
  });

  it('treats adjacent levels as a partial fit and distant levels as no fit', () => {
    expect(levelFit('beginner', 'beginner')).toBe(100);
    expect(levelFit('beginner', 'intermediate')).toBe(50);
    expect(levelFit('beginner', 'advanced')).toBe(0);
  });

  it('caps engagement at 120 minutes', () => {
    expect(normaliseEngagement(3600)).toBe(50);
    expect(normaliseEngagement(999999)).toBe(100);
  });

  it('uses only the latest five attempts that contain a matching course tag', () => {
    const attempts = [20, 40, 60, 80, 100, 0].map((score) => ({
      tagScores: { react: score },
    }));
    expect(assessmentGapFromAttempts(attempts, ['react'])).toBe(40);
  });

  it('uses a neutral assessment gap when no attempt matches', () => {
    expect(
      assessmentGapFromAttempts(
        [{ tagScores: new Map([['node', 100]]) }],
        ['react'],
      ),
    ).toBe(50);
  });

  it('never emits NaN or out-of-range scores for corrupt inputs', () => {
    expect(
      scoreRecommendation({
        assessmentGap: Number.NaN,
        tagMatch: 200,
        difficultyFit: -20,
        engagement: Number.POSITIVE_INFINITY,
      }),
    ).toBe(30);
    expect(levelFit('unknown', 'unknown')).toBe(0);
    expect(normaliseEngagement(Number.NaN)).toBe(0);
    expect(
      assessmentGapFromAttempts(
        [{ tagScores: { react: Number.NaN } }],
        ['react'],
      ),
    ).toBe(50);
  });
});
