import {
  learningFingerprint,
  CatalogSources,
} from './utils/learning-roadmap.logic';
import { LearnerContext } from './types/learning-assistant.types';

const context = (): LearnerContext => ({
  goal: 'Build APIs',
  declaredLevel: 'beginner',
  assessment: {
    evidenceWindow: 'ALL_TIME',
    attemptCount: 0,
    averageScore: null,
  },
  topics: [],
  courses: [],
});
const source = {
  metadata: { courseId: 'course-a' },
  metadataHash: 'hash-a',
} as CatalogSources[number];

it('detects new assessments, goal/tag changes, progress and source revisions independently of chat activity', () => {
  const base = context();
  const original = learningFingerprint(base, [source]);
  for (const changed of [
    { ...base, goal: 'React' },
    { ...base, assessment: { ...base.assessment, attemptCount: 1 } },
    {
      ...base,
      topics: [
        {
          tag: { _id: 'tag', name: 'Node', slug: 'node' },
          followed: true,
          performance: null,
        },
      ],
    },
    {
      ...base,
      courses: [
        {
          courseId: 'course-a',
          title: 'Node',
          difficulty: 'beginner' as const,
          status: 'COMPLETED' as const,
          progressPercentage: 100,
          completedLessonsCount: 1,
          totalLessons: 1,
        },
      ],
    },
  ])
    expect(learningFingerprint(changed, [source])).not.toBe(original);
  expect(
    learningFingerprint(base, [{ ...source, metadataHash: 'hash-b' }]),
  ).not.toBe(original);
  expect(learningFingerprint(base, [])).not.toBe(original);
  expect(learningFingerprint({ ...base }, [source])).toBe(original);
});

it('is stable across source ordering and excludes watch-heartbeat percentages', () => {
  const second = {
    metadata: { courseId: 'course-b' },
    metadataHash: 'hash-b',
  } as CatalogSources[number];
  expect(learningFingerprint(context(), [source, second])).toBe(
    learningFingerprint(context(), [second, source]),
  );
  const base = {
    ...context(),
    courses: [
      {
        courseId: 'course-a',
        title: 'Node',
        difficulty: 'beginner' as const,
        status: 'IN_PROGRESS' as const,
        progressPercentage: 20,
        completedLessonsCount: 0,
        totalLessons: 2,
      },
    ],
  };
  expect(learningFingerprint(base, [source])).toBe(
    learningFingerprint(
      { ...base, courses: [{ ...base.courses[0], progressPercentage: 30 }] },
      [source],
    ),
  );
});
