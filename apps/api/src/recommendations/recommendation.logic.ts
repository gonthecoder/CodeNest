export type RecommendationInputs = {
  assessmentGap: number;
  tagMatch: number;
  difficultyFit: number;
  engagement: number;
};
export type AttemptTagScores =
  Map<string, number> | Record<string, number> | null | undefined;

const boundedScore = (value: number, fallback = 0) =>
  Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback;

export function scoreRecommendation(input: RecommendationInputs) {
  return Math.round(
    boundedScore(input.assessmentGap) * 0.45 +
      boundedScore(input.tagMatch) * 0.3 +
      boundedScore(input.difficultyFit) * 0.15 +
      boundedScore(input.engagement) * 0.1,
  );
}

export function levelFit(learner: string, course: string) {
  const levels = ['beginner', 'intermediate', 'advanced'];
  if (!levels.includes(learner) || !levels.includes(course)) return 0;
  const gap = Math.abs(levels.indexOf(learner) - levels.indexOf(course));
  return gap === 0 ? 100 : gap === 1 ? 50 : 0;
}

export function normaliseEngagement(watchedSeconds: number) {
  if (!Number.isFinite(watchedSeconds)) return 0;
  return Math.min(100, Math.max(0, Math.round((watchedSeconds / 7200) * 100)));
}

export function assessmentGapFromAttempts(
  attempts: { tagScores: AttemptTagScores }[],
  courseTagIds: string[],
) {
  const scores = attempts
    .flatMap((attempt) => {
      const entries =
        attempt.tagScores instanceof Map
          ? [...attempt.tagScores.entries()]
          : attempt.tagScores && typeof attempt.tagScores === 'object'
            ? Object.entries(attempt.tagScores)
            : [];
      const matching = entries
        .filter(([tag]) => courseTagIds.includes(tag))
        .map(([, score]) => Number(score))
        .filter(Number.isFinite)
        .map((score) => boundedScore(score));
      return matching.length
        ? [
            matching.reduce((total, score) => total + score, 0) /
              matching.length,
          ]
        : [];
    })
    .slice(0, 5);
  return scores.length
    ? Math.round(
        100 - scores.reduce((total, score) => total + score, 0) / scores.length,
      )
    : 50;
}
