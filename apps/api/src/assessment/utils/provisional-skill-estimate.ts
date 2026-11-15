import type { Level } from '../../common/types/domain.types';

export const SKILL_ESTIMATE_POLICY_VERSION = 'provisional-mvp-v1';
export const MIN_DISTINCT_QUESTIONS = 5;

export type PracticeAnswer = { difficulty: Level; correct: boolean };
type Counts = { correct: number; total: number };
type ReasonCode =
  | 'NOT_ENOUGH_DISTINCT_QUESTIONS'
  | 'INSUFFICIENT_DIFFICULTY_COVERAGE'
  | 'LOW_SCORE'
  | 'NO_ELIGIBLE_PRACTICE'
  | 'ADVANCED_NOT_SUPPORTED'
  | 'EVIDENCE_SCAN_LIMIT';

const reaches = (counts: Counts, threshold: number) =>
  counts.correct * 100 >= counts.total * threshold;

export function calculateProvisionalSkillEstimate(
  answers: ReadonlyMap<string, PracticeAnswer>,
  hasPractice: boolean,
  scanLimited = false,
) {
  const byDifficulty: Partial<Record<Level, Counts>> = {};
  const overall = { correct: 0, total: answers.size };
  for (const answer of answers.values()) {
    const counts = (byDifficulty[answer.difficulty] ??= {
      correct: 0,
      total: 0,
    });
    counts.total++;
    if (answer.correct) {
      counts.correct++;
      overall.correct++;
    }
  }

  const { beginner, intermediate, advanced } = byDifficulty;
  const reasonCodes: ReasonCode[] = [];
  let provisionalLevel: 'beginner' | 'intermediate' | null = null;
  if (!hasPractice) {
    reasonCodes.push('NO_ELIGIBLE_PRACTICE');
  } else if (scanLimited) {
    reasonCodes.push('EVIDENCE_SCAN_LIMIT');
  } else if (overall.total < MIN_DISTINCT_QUESTIONS) {
    reasonCodes.push('NOT_ENOUGH_DISTINCT_QUESTIONS');
  } else if (
    intermediate &&
    intermediate.total >= 2 &&
    reaches(overall, 80) &&
    reaches(intermediate, 75)
  ) {
    provisionalLevel = 'intermediate';
  } else if (beginner && reaches(overall, 60) && reaches(beginner, 50)) {
    provisionalLevel = 'beginner';
  } else {
    reasonCodes.push(
      !beginner && (intermediate?.total ?? 0) < 2
        ? 'INSUFFICIENT_DIFFICULTY_COVERAGE'
        : 'LOW_SCORE',
    );
  }
  if (advanced) reasonCodes.push('ADVANCED_NOT_SUPPORTED');

  return {
    provisionalLevel,
    confidence: provisionalLevel ? ('low' as const) : null,
    status: provisionalLevel
      ? ('PROVISIONAL' as const)
      : ('INSUFFICIENT_DATA' as const),
    sampleSize: overall.total,
    ...overall,
    byDifficulty,
    reasonCodes,
  };
}
