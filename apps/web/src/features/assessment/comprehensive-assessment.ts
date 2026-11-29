import { useQuery } from '@tanstack/react-query';
import { request } from '../../api';
import { useAuth } from '../../auth';

export const comprehensivePath = '/me/comprehensive-assessment';
export const comprehensiveDisclaimer =
  'Practice-based, provisional result — not a verified certification.';
export const comprehensiveKey = (ownerId?: string) =>
  ['comprehensive-assessment', ownerId] as const;
export const comprehensiveAttemptRoute = (id: string) =>
  `/learning/comprehensive-assessment/${encodeURIComponent(id)}`;

type Track = { id: string; title: string };
type Rules = {
  overallPercent: number;
  topicPercent: number;
  intermediatePercent: number;
};
type AttemptBase = {
  id: string;
  track: Track;
  blueprintVersion: string;
  policyVersion: string;
  rules: Rules;
  startedAt: string;
  expiresAt: string;
};
type Counts = { correct: number; total: number };
type Achievement = {
  attemptId: string;
  achievedAt: string;
  trackId: string;
  policyVersion: string;
};

export type InProgressAttempt = AttemptBase & {
  status: 'in-progress';
  questions: {
    id: string;
    topic: { slug: string; name: string };
    stem: string;
    options: string[];
  }[];
};
export type SubmittedAssessment = AttemptBase & {
  status: 'submitted';
  submittedAt: string;
  passed: boolean;
  score: Counts;
  intermediate: Counts;
  topics: (Counts & { slug: string; name: string; passed: boolean })[];
  conditions: { overall: boolean; topics: boolean; intermediate: boolean };
  achievement: Achievement | null;
};
export type ComprehensiveAttempt =
  | InProgressAttempt
  | SubmittedAssessment
  | (AttemptBase & { status: 'expired' });

export type ComprehensiveSummary = {
  track: Track;
  blueprintVersion: string;
  policyVersion: string;
  topics: string[];
  questionCount: number;
  rules: Rules;
  readiness: { ready: boolean; shortages: unknown[] };
  activeAttemptId: string | null;
  latestResult: SubmittedAssessment | null;
  achievement: Achievement | null;
};

export function useComprehensiveSummary() {
  const { user, token } = useAuth();
  return useQuery({
    queryKey: comprehensiveKey(user?.id),
    queryFn: ({ signal }) =>
      request<ComprehensiveSummary>(comprehensivePath, token, { signal }),
    enabled: Boolean(user && token),
  });
}
