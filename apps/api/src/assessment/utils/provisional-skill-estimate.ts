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

const REQUIREMENTS = {
  beginner: {
    minimumDistinctQuestions: MIN_DISTINCT_QUESTIONS,
    minimumOverallAccuracyPercent: 60,
    targetDifficulty: 'beginner',
    minimumTargetDifficultyQuestions: 1,
    minimumTargetDifficultyAccuracyPercent: 50,
  },
  intermediate: {
    minimumDistinctQuestions: MIN_DISTINCT_QUESTIONS,
    minimumOverallAccuracyPercent: 80,
    targetDifficulty: 'intermediate',
    minimumTargetDifficultyQuestions: 2,
    minimumTargetDifficultyAccuracyPercent: 75,
  },
} as const;

type Requirements = (typeof REQUIREMENTS)[keyof typeof REQUIREMENTS];
type GuidanceReasonCode =
  | 'NOT_ENOUGH_NEW_QUESTIONS'
  | 'INSUFFICIENT_NEW_DIFFICULTY_COVERAGE'
  | 'EVIDENCE_SCAN_LIMIT'
  | 'ADVANCED_NOT_SUPPORTED';

const reaches = (counts: Counts, threshold: number) =>
  counts.correct * 100 >= counts.total * threshold;

function meetsAccuracyAndCoverage(
  requirements: Requirements,
  overall: Counts,
  target: Counts | undefined,
) {
  return (
    target !== undefined &&
    target.total >= requirements.minimumTargetDifficultyQuestions &&
    reaches(overall, requirements.minimumOverallAccuracyPercent) &&
    reaches(target, requirements.minimumTargetDifficultyAccuracyPercent)
  );
}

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
    meetsAccuracyAndCoverage(REQUIREMENTS.intermediate, overall, intermediate)
  ) {
    provisionalLevel = 'intermediate';
  } else if (
    meetsAccuracyAndCoverage(REQUIREMENTS.beginner, overall, beginner)
  ) {
    provisionalLevel = 'beginner';
  } else {
    reasonCodes.push(
      !beginner &&
        (intermediate?.total ?? 0) <
          REQUIREMENTS.intermediate.minimumTargetDifficultyQuestions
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

function newCorrectAnswersNeeded(
  { correct, total }: Counts,
  minimumQuestions: number,
  accuracyPercent: number,
) {
  // Solve (correct + n) * 100 >= (total + n) * accuracyPercent.
  return Math.max(
    0,
    minimumQuestions - total,
    Math.ceil(
      (total * accuracyPercent - correct * 100) / (100 - accuracyPercent),
    ),
  );
}

export function calculateProvisionalProgressGuidance(
  estimate: ReturnType<typeof calculateProvisionalSkillEstimate>,
  unseenByDifficulty: Readonly<Record<Level, number>>,
) {
  const targetLevel =
    estimate.provisionalLevel === 'intermediate'
      ? null
      : estimate.provisionalLevel === 'beginner'
        ? 'intermediate'
        : 'beginner';
  const requirements = targetLevel ? REQUIREMENTS[targetLevel] : null;
  const scanLimited = estimate.reasonCodes.includes('EVIDENCE_SCAN_LIMIT');
  const availableUnseenEligibleQuestions = scanLimited
    ? null
    : unseenByDifficulty.beginner +
      unseenByDifficulty.intermediate +
      unseenByDifficulty.advanced;
  const reasonCodes: GuidanceReasonCode[] = [];
  if (!requirements || availableUnseenEligibleQuestions === null) {
    reasonCodes.push(
      scanLimited ? 'EVIDENCE_SCAN_LIMIT' : 'ADVANCED_NOT_SUPPORTED',
    );
    return {
      targetLevel,
      requirements,
      bestCaseNewCorrectQuestionsNeeded: null,
      bestCaseNewTargetDifficultyQuestionsNeeded: null,
      availableUnseenEligibleQuestions,
      availableUnseenTargetDifficultyQuestions: null,
      canMeetTargetWithCurrentBank: false,
      reasonCodes,
    };
  }

  const { targetDifficulty } = requirements;
  const targetEvidence = estimate.byDifficulty[targetDifficulty] ?? {
    correct: 0,
    total: 0,
  };
  const bestCaseNewTargetDifficultyQuestionsNeeded = newCorrectAnswersNeeded(
    targetEvidence,
    requirements.minimumTargetDifficultyQuestions,
    requirements.minimumTargetDifficultyAccuracyPercent,
  );
  const bestCaseNewCorrectQuestionsNeeded = Math.max(
    bestCaseNewTargetDifficultyQuestionsNeeded,
    newCorrectAnswersNeeded(
      estimate,
      requirements.minimumDistinctQuestions,
      requirements.minimumOverallAccuracyPercent,
    ),
  );
  const availableUnseenTargetDifficultyQuestions =
    unseenByDifficulty[targetDifficulty];

  if (availableUnseenEligibleQuestions < bestCaseNewCorrectQuestionsNeeded) {
    reasonCodes.push('NOT_ENOUGH_NEW_QUESTIONS');
  }
  if (
    availableUnseenTargetDifficultyQuestions <
    bestCaseNewTargetDifficultyQuestionsNeeded
  ) {
    reasonCodes.push('INSUFFICIENT_NEW_DIFFICULTY_COVERAGE');
  }
  return {
    targetLevel,
    requirements,
    bestCaseNewCorrectQuestionsNeeded,
    bestCaseNewTargetDifficultyQuestionsNeeded,
    availableUnseenEligibleQuestions,
    availableUnseenTargetDifficultyQuestions,
    canMeetTargetWithCurrentBank: reasonCodes.length === 0,
    reasonCodes,
  };
}

/** The evidence collected for one topic, as built by AssessmentAnalyticsService. */
export type TopicEvidence = {
  topicName: string;
  practiceQuizzes: [
    string,
    { questions: ReadonlyMap<string, { difficulty: Level }> },
  ][];
  questionDifficulties: ReadonlyMap<string, Level>;
  answers: ReadonlyMap<string, PracticeAnswer>;
  lastEvidenceAt: Date | null;
};

/**
 * Picks the practice quizzes to point the learner at: the one with the most unseen questions,
 * and the one with the most unseen questions that still has some at `targetDifficulty`.
 */
function pickPracticeQuizzes(topic: TopicEvidence, targetDifficulty?: Level) {
  let practiceQuizId: string | null = null;
  let targetPracticeQuizId: string | null = null;
  let mostUnseen = -1;
  let mostMatchingUnseen = 0;
  let mostMatchingAtTarget = 0;
  for (const [quizId, quiz] of topic.practiceQuizzes) {
    let unused = 0;
    let unusedAtTarget = 0;
    for (const [questionId, question] of quiz.questions) {
      if (topic.answers.has(questionId)) continue;
      unused++;
      if (question.difficulty === targetDifficulty) unusedAtTarget++;
    }
    if (unused > mostUnseen) {
      practiceQuizId = quizId;
      mostUnseen = unused;
    }
    if (
      unusedAtTarget > 0 &&
      (unused > mostMatchingUnseen ||
        (unused === mostMatchingUnseen &&
          unusedAtTarget > mostMatchingAtTarget))
    ) {
      targetPracticeQuizId = quizId;
      mostMatchingUnseen = unused;
      mostMatchingAtTarget = unusedAtTarget;
    }
  }
  return { practiceQuizId, targetPracticeQuizId, mostUnseen };
}

/** One topic of the skill-estimates response: estimate, progress guidance and suggested quiz. */
export function presentTopicEstimate(
  topicId: string,
  topic: TopicEvidence,
  scanLimited: boolean,
) {
  const estimate = calculateProvisionalSkillEstimate(
    topic.answers,
    topic.practiceQuizzes.length > 0,
    scanLimited && topic.answers.size < topic.questionDifficulties.size,
  );
  const unseen = { beginner: 0, intermediate: 0, advanced: 0 };
  for (const [questionId, difficulty] of topic.questionDifficulties)
    if (!topic.answers.has(questionId)) unseen[difficulty]++;
  const guidance = calculateProvisionalProgressGuidance(estimate, unseen);
  const targetDifficulty = guidance.requirements?.targetDifficulty;
  const { practiceQuizId, targetPracticeQuizId, mostUnseen } =
    pickPracticeQuizzes(topic, targetDifficulty);
  const needsTargetPractice =
    (guidance.bestCaseNewTargetDifficultyQuestionsNeeded ?? 0) > 0;
  return {
    topicId,
    topicName: topic.topicName,
    practiceQuizId,
    lastEvidenceAt: topic.lastEvidenceAt?.toISOString() ?? null,
    ...estimate,
    progressGuidance: {
      ...guidance,
      suggestedPracticeQuizId:
        targetDifficulty &&
        guidance.availableUnseenEligibleQuestions !== null &&
        mostUnseen > 0
          ? ((needsTargetPractice ? targetPracticeQuizId : null) ??
            practiceQuizId)
          : null,
    },
  };
}
