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

/** Reads a Mongoose ref that may be populated (`{ _id }`) or a bare id. */
export function refId(value: unknown) {
  if (value && typeof value === 'object' && '_id' in value)
    return String((value as { _id: unknown })._id);
  return String(value);
}

export function tagScoreEntries(value: unknown): [string, number][] {
  if (value instanceof Map)
    return [...value.entries()].map(([key, score]) => [key, Number(score)]);
  if (value && typeof value === 'object')
    return Object.entries(value as Record<string, number>).map(
      ([key, score]) => [key, Number(score)],
    );
  return [];
}

export type RecommendationSignals = {
  skillLevel: string;
  followed: Set<string>;
  attempts: { tagScores: AttemptTagScores }[];
  progress: { courseId: { toString(): string }; watchedSeconds?: unknown }[];
  /** Tags of the courses the learner has watched, by course id. */
  watchedTagByCourse: Map<string, Set<string>>;
};

/** The score breakdown and the human-readable evidence for one candidate course. */
export function scoreCandidate(
  course: { tagIds: unknown[]; difficulty: string },
  signals: RecommendationSignals,
) {
  const courseTagIds = course.tagIds.map((tag) => refId(tag));
  const hasAssessmentEvidence = signals.attempts.some((attempt) =>
    tagScoreEntries(attempt.tagScores).some(([tag]) =>
      courseTagIds.includes(tag),
    ),
  );
  const assessmentGap = assessmentGapFromAttempts(
    signals.attempts,
    courseTagIds,
  );
  const matchedTags = courseTagIds.filter((tag) => signals.followed.has(tag));
  const tagMatch = courseTagIds.length
    ? Math.round((matchedTags.length / courseTagIds.length) * 100)
    : 0;
  const difficultyFit = levelFit(signals.skillLevel, course.difficulty);
  const watchedSeconds = signals.progress
    .filter((item) =>
      [
        ...(signals.watchedTagByCourse.get(item.courseId.toString()) || []),
      ].some((tag) => courseTagIds.includes(tag)),
    )
    .reduce((total, item) => {
      const watched = Number(item.watchedSeconds);
      return total + (Number.isFinite(watched) ? watched : 0);
    }, 0);
  const engagement = normaliseEngagement(watchedSeconds);
  const total = scoreRecommendation({
    assessmentGap,
    tagMatch,
    difficultyFit,
    engagement,
  });
  const evidence: string[] = [];
  if (hasAssessmentEvidence && assessmentGap >= 50)
    evidence.push(
      `Recent assessment evidence suggests you could strengthen this topic.`,
    );
  if (matchedTags.length)
    evidence.push(
      `It matches ${matchedTags.length} topic${matchedTags.length === 1 ? '' : 's'} you follow.`,
    );
  if (difficultyFit === 100)
    evidence.push(
      `Its ${course.difficulty} level matches your selected level.`,
    );
  if (engagement > 0)
    evidence.push(`You have already engaged with related learning material.`);
  return {
    breakdown: {
      assessmentGap,
      tagMatch,
      difficultyFit,
      engagement,
      total,
    },
    evidence,
  };
}
