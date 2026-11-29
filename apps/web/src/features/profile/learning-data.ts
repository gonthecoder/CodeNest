import type { QueryClient } from '@tanstack/react-query';
import { resetAssessmentQueries } from '../assessment/assessment-queries';
import { certificateQueryKey } from '../certificates/certificates';

export type ClearLearningScope =
  'progress' | 'assessments' | 'subjects' | 'all';

/** What each scope erases; mirrors CLEARS in the API's LearningDataService. */
export const LEARNING_DATA_CLEARS: Record<
  ClearLearningScope,
  {
    progress: boolean;
    assessments: boolean;
    subjects: boolean;
    certificates: boolean;
  }
> = {
  progress: {
    progress: true,
    assessments: false,
    subjects: false,
    certificates: false,
  },
  assessments: {
    progress: false,
    assessments: true,
    subjects: false,
    certificates: false,
  },
  subjects: {
    progress: false,
    assessments: false,
    subjects: true,
    certificates: false,
  },
  all: {
    progress: true,
    assessments: true,
    subjects: true,
    certificates: true,
  },
};

/** Recommendations, roadmap and assistant chat all derive from the learner's goal, level and subjects. */
export const refreshLearningGuidance = (client: QueryClient, userId: string) =>
  Promise.all(
    ['recommendations', 'learning-roadmap', 'learning-chat'].map((key) =>
      client.invalidateQueries({ queryKey: [key, userId] }),
    ),
  );

/**
 * Drops the cached data a clear just erased on the server.
 * Owner-scoped resets run even after an account switch; the rest stop when the session changed.
 * Returns false when the session is no longer the one that asked.
 */
export async function resetClearedLearningData(
  client: QueryClient,
  ownerId: string,
  scope: ClearLearningScope,
  sessionCurrent: () => boolean,
) {
  const clears = LEARNING_DATA_CLEARS[scope];
  if (clears.assessments) await resetAssessmentQueries(client, ownerId);
  if (clears.certificates)
    await client.resetQueries({ queryKey: certificateQueryKey(ownerId) });
  if (!sessionCurrent()) return false;
  const reset = (key: string) => client.resetQueries({ queryKey: [key] });
  await Promise.all([
    reset('profile-overview'),
    reset('learning-context'),
    reset('learning-chat'),
    reset('learning-roadmap'),
    ...(clears.progress
      ? [reset('learning-progress'), reset('course-progress')]
      : []),
    client.invalidateQueries({ queryKey: ['enrolments'] }),
    client.invalidateQueries({ queryKey: ['tutor-analytics'] }),
    reset('recommendations'),
  ]);
  return sessionCurrent();
}
