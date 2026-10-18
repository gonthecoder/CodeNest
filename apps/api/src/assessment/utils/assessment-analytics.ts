export type AssessmentTag = { _id: string; name: string; slug: string };
export type AssessmentEvidence = { score?: unknown; tagScores?: unknown };
export type AssessmentTrend =
  'IMPROVING' | 'STABLE' | 'DECLINING' | 'INSUFFICIENT_DATA';
export type TopicPerformance = {
  tag: AssessmentTag;
  averageScore: number;
  latestScore: number;
  bestScore: number;
  attemptCount: number;
  trend: AssessmentTrend;
};

export const STRENGTH_SCORE = 70;
const TREND_WINDOW = 3;
const TREND_CHANGE = 5;

export const isAssessmentScore = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= 100;

export function validTagScores(value: unknown): [string, number][] {
  const entries: [string, unknown][] =
    value instanceof Map
      ? [...value.entries()]
      : value && typeof value === 'object' && !Array.isArray(value)
        ? Object.entries(value)
        : [];
  return entries.filter((entry): entry is [string, number] =>
    isAssessmentScore(entry[1]),
  );
}

function trendFromScores(scores: number[]): AssessmentTrend {
  if (scores.length < TREND_WINDOW * 2) return 'INSUFFICIENT_DATA';
  const total = (values: number[]) =>
    values.reduce((sum, score) => sum + score, 0);
  const change =
    (total(scores.slice(0, TREND_WINDOW)) - total(scores.slice(TREND_WINDOW))) /
    TREND_WINDOW;
  return change >= TREND_CHANGE
    ? 'IMPROVING'
    : change <= -TREND_CHANGE
      ? 'DECLINING'
      : 'STABLE';
}

// The query supplies newest first, with _id breaking timestamp ties.
export async function summarizeAssessments(
  attempts: Iterable<AssessmentEvidence> | AsyncIterable<AssessmentEvidence>,
  tags: AssessmentTag[],
) {
  const tagById = new Map(tags.map((tag) => [tag._id, tag]));
  const totals = new Map<
    string,
    {
      sum: number;
      count: number;
      latest: number;
      best: number;
      recent: number[];
    }
  >();
  let attemptCount = 0;
  let overallTotal = 0;
  let scoredCount = 0;
  for await (const attempt of attempts) {
    attemptCount++;
    if (isAssessmentScore(attempt.score)) {
      overallTotal += attempt.score;
      scoredCount++;
    }
    for (const [tagId, score] of validTagScores(attempt.tagScores)) {
      if (!tagById.has(tagId)) continue;
      const current = totals.get(tagId) || {
        sum: 0,
        count: 0,
        latest: score,
        best: score,
        recent: [],
      };
      current.sum += score;
      current.count++;
      current.best = Math.max(current.best, score);
      if (current.recent.length < TREND_WINDOW * 2) current.recent.push(score);
      totals.set(tagId, current);
    }
  }
  const topicPerformance: TopicPerformance[] = [...totals]
    .map(([tagId, value]) => ({
      tag: tagById.get(tagId)!,
      averageScore: Math.round(value.sum / value.count),
      latestScore: value.latest,
      bestScore: value.best,
      attemptCount: value.count,
      trend: trendFromScores(value.recent),
    }))
    .sort(
      (left, right) =>
        right.averageScore - left.averageScore ||
        left.tag._id.localeCompare(right.tag._id),
    );
  return {
    attemptCount,
    averageScore: scoredCount ? Math.round(overallTotal / scoredCount) : null,
    topicPerformance,
    strengths: topicPerformance.filter(
      (topic) => topic.averageScore >= STRENGTH_SCORE,
    ),
    developmentAreas: [...topicPerformance]
      .reverse()
      .filter((topic) => topic.averageScore < STRENGTH_SCORE),
  };
}
