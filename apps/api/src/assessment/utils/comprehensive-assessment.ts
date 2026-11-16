import { randomInt } from 'node:crypto';

export const OVERALL_TRACK = {
  id: 'full-stack-foundations',
  title: 'Full-Stack Foundations',
};
export const OVERALL_BLUEPRINT_VERSION = 'full-stack-foundations-v1';
export const OVERALL_POLICY_VERSION = 'overall-provisional-v1';
export const OVERALL_QUESTIONS_PER_TOPIC = 4;
export const OVERALL_TOPICS = [
  { slug: 'javascript', name: 'JavaScript' },
  { slug: 'typescript', name: 'TypeScript' },
  { slug: 'react', name: 'React' },
  { slug: 'nodejs', name: 'Node.js' },
  { slug: 'rest-api', name: 'REST API' },
  { slug: 'mongodb', name: 'MongoDB' },
  { slug: 'testing', name: 'Testing' },
] as const;
export const OVERALL_TOPIC_SLUGS = OVERALL_TOPICS.map(({ slug }) => slug);
export const OVERALL_RULES = {
  overallPercent: 80,
  topicPercent: 50,
  intermediatePercent: 75,
};

export type OverallRules = typeof OVERALL_RULES;
export type SnapshotQuestion = {
  id: string;
  topic: { slug: string; name: string };
  stem: string;
  options: string[];
  answerIndex: number;
  difficulty: 'beginner' | 'intermediate';
};

const minimumBeginner = 1;
const minimumIntermediate = 2;

function normalized(text: string) {
  return typeof text === 'string'
    ? text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
    : '';
}

function eligibleQuestionPools(questions: readonly SnapshotQuestion[]) {
  const pools = new Map<
    string,
    Record<SnapshotQuestion['difficulty'], SnapshotQuestion[]>
  >(
    OVERALL_TOPICS.map(({ slug }) => [
      slug,
      { beginner: [], intermediate: [] },
    ]),
  );
  const ids = new Set<string>();
  const stems = new Set<string>();
  for (const question of questions) {
    const pool = pools.get(question.topic.slug);
    const stem = normalized(question.stem);
    if (
      !pool ||
      (question.difficulty !== 'beginner' &&
        question.difficulty !== 'intermediate') ||
      !question.id.trim() ||
      ids.has(question.id) ||
      stem.length < 8 ||
      question.stem.trim().length > 1200 ||
      stems.has(stem) ||
      !Array.isArray(question.options) ||
      question.options.length !== 4 ||
      !Number.isInteger(question.answerIndex) ||
      question.answerIndex < 0 ||
      question.answerIndex >= question.options.length
    )
      continue;

    const options = question.options.map(normalized);
    if (
      options.some((option) => !option) ||
      question.options.some((option) => option.length > 300) ||
      new Set(options).size !== options.length
    )
      continue;

    ids.add(question.id);
    stems.add(stem);
    pool[question.difficulty].push(question);
  }
  return pools;
}

function readiness(pools: ReturnType<typeof eligibleQuestionPools>) {
  const topics = OVERALL_TOPICS.map((topic) => {
    const pool = pools.get(topic.slug)!;
    const beginner = pool.beginner.length;
    const intermediate = pool.intermediate.length;
    return {
      ...topic,
      beginner,
      intermediate,
      missingBeginner: Math.max(0, minimumBeginner - beginner),
      missingIntermediate: Math.max(0, minimumIntermediate - intermediate),
      missingTotal: Math.max(
        0,
        OVERALL_QUESTIONS_PER_TOPIC - beginner - intermediate,
      ),
    };
  });
  return {
    ready: topics.every(
      ({ missingBeginner, missingIntermediate, missingTotal }) =>
        !missingBeginner && !missingIntermediate && !missingTotal,
    ),
    topics,
  };
}

export function getOverallReadiness(questions: readonly SnapshotQuestion[]) {
  return readiness(eligibleQuestionPools(questions));
}

function shuffled<T>(items: readonly T[]) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function selectOverallQuestions(questions: readonly SnapshotQuestion[]) {
  const pools = eligibleQuestionPools(questions);
  if (!readiness(pools).ready) return null;

  const selected: SnapshotQuestion[] = [];
  for (const pool of pools.values()) {
    const beginner = shuffled(pool.beginner);
    const intermediate = shuffled(pool.intermediate);
    const remaining = [
      ...beginner.slice(minimumBeginner),
      ...intermediate.slice(minimumIntermediate),
    ];
    selected.push(
      ...beginner.slice(0, minimumBeginner),
      ...intermediate.slice(0, minimumIntermediate),
      remaining[randomInt(remaining.length)],
    );
  }
  return shuffled(selected);
}

type Counts = { correct: number; total: number };
const meetsPercent = (counts: Counts, percent: number) =>
  counts.total > 0 && counts.correct * 100 >= counts.total * percent;

export function gradeOverallAssessment(
  questions: readonly SnapshotQuestion[],
  answers: ReadonlyMap<string, number>,
  rules: OverallRules = OVERALL_RULES,
) {
  const score = { correct: 0, total: 0 };
  const intermediate = { correct: 0, total: 0 };
  const topicsBySlug = new Map<string, SnapshotQuestion['topic'] & Counts>(
    OVERALL_TOPICS.map((topic) => [
      topic.slug,
      { ...topic, correct: 0, total: 0 },
    ]),
  );
  for (const question of questions) {
    const topic = topicsBySlug.get(question.topic.slug);
    if (!topic) continue;
    const correct = Number(answers.get(question.id) === question.answerIndex);
    topic.name = question.topic.name;
    topic.correct += correct;
    topic.total++;
    score.correct += correct;
    score.total++;
    if (question.difficulty === 'intermediate') {
      intermediate.correct += correct;
      intermediate.total++;
    }
  }

  const topics = [...topicsBySlug.values()].map((topic) => ({
    ...topic,
    passed:
      topic.total === OVERALL_QUESTIONS_PER_TOPIC &&
      meetsPercent(topic, rules.topicPercent),
  }));
  const conditions = {
    overall: meetsPercent(score, rules.overallPercent),
    topics: topics.every((topic) => topic.passed),
    intermediate: meetsPercent(intermediate, rules.intermediatePercent),
  };
  return {
    score,
    intermediate,
    topics,
    passed: conditions.overall && conditions.topics && conditions.intermediate,
    conditions,
  };
}
