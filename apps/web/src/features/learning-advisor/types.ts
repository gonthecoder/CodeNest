import type {
  AssessmentTag,
  LearningProgressStatus,
  TopicPerformance,
} from '../../types/models';

export type LearnerContext = {
  goal: string | null;
  declaredLevel: string | null;
  assessment: {
    evidenceWindow: 'ALL_TIME';
    attemptCount: number;
    averageScore: number | null;
  };
  topics: {
    tag: AssessmentTag;
    followed: boolean;
    performance: Omit<TopicPerformance, 'tag'> | null;
  }[];
  courses: {
    courseId: string;
    title: string;
    difficulty: string;
    status: LearningProgressStatus;
    progressPercentage: number;
    completedLessonsCount: number;
    totalLessons: number;
  }[];
};

export type AdvisorCourse = {
  courseId: string;
  sourceId: string;
  metadataHash: string;
  reason: string;
  title: string | null;
  summary: string | null;
  available: boolean;
  unavailableReason: string | null;
  url: string | null;
  price: { priceVnd: number; currency: string } | null;
  access: 'ENROLLED' | 'ENROLMENT_REQUIRED' | 'UNAVAILABLE';
  progress: {
    status: LearningProgressStatus;
    progressPercentage: number;
  } | null;
};

export type RoadmapRecommendations =
  | {
      mode: 'AI';
      roadmapId: string;
      roadmapVersion: number;
      courses: AdvisorCourse[];
    }
  | { mode: 'RULE_BASED'; reason: string; courses: [] };

export type RoadmapStage = {
  id: string;
  courseId: string;
  sourceId: string;
  metadataHash: string;
  title: string;
  objective: string;
  reason: string;
  completion: { type: 'COURSE_COMPLETED'; courseId: string };
  course: AdvisorCourse;
  status: LearningProgressStatus | 'UNAVAILABLE';
  completionSatisfied: boolean | null;
};

export type LearningRoadmap = {
  id: string;
  version: number;
  goal: string;
  createdAt: string;
  evidenceAsOf: string;
  evidence: LearnerContext;
  retrievalMode: 'VECTOR' | 'RULE_BASED';
  stale: boolean;
  limitations: string[];
  evidenceStatus: 'ASSESSMENT_AVAILABLE' | 'NO_ASSESSMENT';
  stages: RoadmapStage[];
};

export type AssistantState = {
  revision: number;
  conversationId: string | null;
  processing: boolean;
  goal: string | null;
  pendingGoal: {
    id: string;
    goal: string;
    baseGoal: string | null;
    createdAt: string;
    stale: boolean;
  } | null;
  active: LearningRoadmap | null;
  pending: LearningRoadmap | null;
  updateAvailable: boolean;
  learnerContext: LearnerContext;
  limitations: string[];
};

export type AssistantMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  reply: {
    mode: 'AI' | 'RULE_BASED' | 'SYSTEM';
    intent: 'ADVICE' | 'ROADMAP' | 'GOAL' | 'OUT_OF_SCOPE';
    fallbackReason: string | null;
    courses: AdvisorCourse[];
    limitations: string[];
    goalProposalId: string | null;
    proposalId: string | null;
    proposalStatus: 'ACTIVE' | 'PENDING' | 'RESOLVED' | null;
  } | null;
};

export type MessagePage = {
  revision: number;
  conversationId: string | null;
  items: AssistantMessage[];
  nextCursor: string | null;
};
