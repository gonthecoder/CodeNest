import type { QueryClient } from '@tanstack/react-query';
import { discardComprehensiveDraft } from './comprehensive-draft';

export function resetAssessmentQueries(client: QueryClient, ownerId: string) {
  discardComprehensiveDraft(ownerId);
  return Promise.all(
    [
      'skill-estimates',
      'comprehensive-assessment',
      'quiz-history',
      'assessment-performance',
      'notifications',
      'notification-count',
    ].map((key) => client.resetQueries({ queryKey: [key, ownerId] })),
  );
}
