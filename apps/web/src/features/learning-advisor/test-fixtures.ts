import type { AdvisorCourse, AssistantState, LearningRoadmap } from './types';

export const advisorCourse: AdvisorCourse = {
  courseId: '111111111111111111111111',
  sourceId: 'course:111111111111111111111111:aaaaaaaaaaaa',
  metadataHash: 'a'.repeat(64),
  reason: 'The public description covers REST APIs for your backend goal.',
  title: 'Node.js REST APIs',
  summary: 'Build maintainable APIs.',
  available: true,
  unavailableReason: null,
  url: '/courses/111111111111111111111111',
  price: { priceVnd: 374_750, currency: 'VND' },
  access: 'ENROLMENT_REQUIRED',
  progress: null,
};

export const initialState: AssistantState = {
  revision: 0,
  conversationId: null,
  processing: false,
  goal: null,
  pendingGoal: null,
  active: null,
  pending: null,
  updateAvailable: false,
  learnerContext: {
    goal: null,
    declaredLevel: 'beginner',
    assessment: {
      evidenceWindow: 'ALL_TIME',
      attemptCount: 1,
      averageScore: 0,
    },
    topics: [
      {
        tag: { _id: 'js', name: 'JavaScript', slug: 'javascript' },
        followed: true,
        performance: {
          averageScore: 0,
          latestScore: 0,
          bestScore: 0,
          attemptCount: 1,
          trend: 'INSUFFICIENT_DATA',
        },
      },
      {
        tag: { _id: 'react', name: 'React', slug: 'react' },
        followed: true,
        performance: null,
      },
    ],
    courses: [],
  },
  limitations: ['PUBLIC_METADATA_ONLY'],
};

export const roadmap: LearningRoadmap = {
  id: '222222222222222222222222',
  version: 0,
  goal: 'Build Node.js APIs',
  createdAt: '2026-11-05T07:00:00.000Z',
  evidenceAsOf: '2026-11-05T07:00:00.000Z',
  evidence: initialState.learnerContext,
  retrievalMode: 'VECTOR',
  stale: false,
  limitations: ['PUBLIC_METADATA_ONLY'],
  evidenceStatus: 'ASSESSMENT_AVAILABLE',
  stages: [
    {
      id: `course:${advisorCourse.courseId}`,
      courseId: advisorCourse.courseId,
      sourceId: advisorCourse.sourceId,
      metadataHash: advisorCourse.metadataHash,
      title: advisorCourse.title!,
      objective: advisorCourse.summary!,
      reason: advisorCourse.reason,
      completion: {
        type: 'COURSE_COMPLETED',
        courseId: advisorCourse.courseId,
      },
      course: advisorCourse,
      status: 'NOT_STARTED',
      completionSatisfied: false,
    },
  ],
};
