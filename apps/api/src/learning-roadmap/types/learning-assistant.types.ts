import type { LearningContextService } from '../services/learning-context.service';
import type { LearningSourcesService } from '../services/learning-sources.service';

export type LearnerContext = Awaited<
  ReturnType<LearningContextService['forUser']>
>;
export type LearningSource = Awaited<
  ReturnType<LearningSourcesService['forUser']>
>['sources'][number];
export type SourceRef = {
  courseId: string;
  sourceId: string;
  metadataHash: string;
};
export type GoalProposal = {
  id: string;
  goal: string;
  baseGoal: string | null;
  createdAt: string;
};
export type RoadmapStage = SourceRef & {
  id: string;
  title: string;
  objective: string;
  reason: string;
  completion: { type: 'COURSE_COMPLETED'; courseId: string };
};
export type StoredRoadmap = {
  id: string;
  version: number;
  baseActiveVersion: number;
  goal: string;
  fingerprint: string;
  evidence: LearnerContext;
  createdAt: string;
  stages: RoadmapStage[];
  retrievalMode: 'VECTOR' | 'RULE_BASED';
};
export type AssistantReply = {
  mode: 'AI' | 'RULE_BASED' | 'SYSTEM';
  intent: 'ADVICE' | 'ROADMAP' | 'GOAL' | 'OUT_OF_SCOPE';
  content: string;
  sources: (SourceRef & { reason: string })[];
  fallbackReason: string | null;
  goalProposalId?: string;
  proposalId?: string;
};

export const LEARNING_LIMITATIONS = [
  'PUBLIC_METADATA_ONLY',
  'SUGGESTED_ORDER_NOT_VERIFIED_PREREQUISITES',
  'FULL_LEARNING_COVERAGE_NOT_VERIFIED',
  'ASSESSMENT_SCORES_ARE_NOT_MASTERY',
] as const;
