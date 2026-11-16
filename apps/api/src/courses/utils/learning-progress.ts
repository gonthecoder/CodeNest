import type { Course } from '../schemas/course.schema';

export function courseLessonIds(course: Pick<Course, 'modules'>) {
  return (course.modules ?? [])
    .flatMap((module) => module.lessons ?? [])
    .flatMap((lesson) => (lesson._id ? [lesson._id.toString()] : []));
}






type ProgressEntry = {
  lessonId: string | { toString(): string };
  completed: boolean;
  completedAt?: Date;
  updatedAt?: Date;
};

type CourseProgressEntry = {
  currentLessonId?: string | { toString(): string };
  startedAt?: Date;
  lastAccessedAt?: Date;
  completedAt?: Date;
};

export type LearningProgressStatus =
  'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export function summarizeLessonProgress<T extends ProgressEntry>(
  lessonIds: string[],
  entries: T[],
  courseProgress?: CourseProgressEntry | null,
) {
  const currentLessonIds = new Set(lessonIds);
  const currentEntries = entries.filter((entry) =>
    currentLessonIds.has(entry.lessonId.toString()),
  );
  const completedByLesson = new Map<string, T>();
  for (const entry of currentEntries) {
    if (!entry.completed) continue;
    const lessonId = entry.lessonId.toString();
    const previous = completedByLesson.get(lessonId);
    if (
      !previous ||
      new Date(entry.completedAt || entry.updatedAt || 0).getTime() >
        new Date(previous.completedAt || previous.updatedAt || 0).getTime()
    )
      completedByLesson.set(lessonId, entry);
  }
  const completedLessons = completedByLesson.size;
  const lessonCount = currentLessonIds.size;
  const status: LearningProgressStatus =
    lessonCount > 0 && completedLessons === lessonCount
      ? 'COMPLETED'
      : courseProgress || currentEntries.length
        ? 'IN_PROGRESS'
        : 'NOT_STARTED';
  const storedCurrentLessonId = courseProgress?.currentLessonId?.toString();
  const currentLessonId =
    storedCurrentLessonId && currentLessonIds.has(storedCurrentLessonId)
      ? storedCurrentLessonId
      : null;
  const derivedCompletedAt =
    status === 'COMPLETED'
      ? courseProgress?.completedAt ||
        [...completedByLesson.values()].reduce<Date | undefined>(
          (latest, entry) => {
            const value = entry.completedAt || entry.updatedAt;
            return value && (!latest || value > latest) ? value : latest;
          },
          undefined,
        )
      : undefined;
  return {
    currentEntries,
    completedLessons,
    completedLessonEntries: [...completedByLesson.values()].map((entry) => ({
      lessonId: entry.lessonId.toString(),
      completedAt: entry.completedAt || entry.updatedAt,
    })),
    lessonCount,
    progressPercent: lessonCount
      ? Math.min(
          100,
          Math.max(0, Math.round((completedLessons / lessonCount) * 100)),
        )
      : 0,
    status,
    currentLessonId,
    completedAt: derivedCompletedAt,
  };
}
