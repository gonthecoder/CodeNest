type ProgressEntry = {
  lessonId: string | { toString(): string };
  completed: boolean;
};

export function summarizeLessonProgress<T extends ProgressEntry>(
  lessonIds: string[],
  entries: T[],
) {
  const currentLessonIds = new Set(lessonIds);
  const currentEntries = entries.filter((entry) =>
    currentLessonIds.has(entry.lessonId.toString()),
  );
  const completedLessons = new Set(
    currentEntries
      .filter((entry) => entry.completed)
      .map((entry) => entry.lessonId.toString()),
  ).size;
  return {
    currentEntries,
    completedLessons,
    lessonCount: currentLessonIds.size,
    progressPercent: currentLessonIds.size
      ? Math.round((completedLessons / currentLessonIds.size) * 100)
      : 0,
  };
}
