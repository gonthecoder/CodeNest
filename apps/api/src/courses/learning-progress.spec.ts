import { summarizeLessonProgress } from './utils/learning-progress';

describe('course progress summary', () => {
  it('ignores completed progress for lessons removed from the course', () => {
    const summary = summarizeLessonProgress(
      ['current-lesson'],
      [
        { lessonId: 'current-lesson', completed: true },
        { lessonId: 'removed-lesson', completed: true },
      ],
    );

    expect(summary).toMatchObject({
      completedLessons: 1,
      lessonCount: 1,
      progressPercent: 100,
    });
    expect(summary.currentEntries).toHaveLength(1);
  });

  it('counts a lesson at most once when legacy progress is duplicated', () => {
    const summary = summarizeLessonProgress(
      ['lesson'],
      [
        { lessonId: 'lesson', completed: true },
        { lessonId: 'lesson', completed: true },
      ],
    );
    expect(summary.progressPercent).toBe(100);
  });

  it('treats a newly added lesson as in progress instead of retaining completion', () => {
    const summary = summarizeLessonProgress(
      ['lesson-1', 'lesson-2'],
      [{ lessonId: 'lesson-1', completed: true }],
      { currentLessonId: 'lesson-1', completedAt: new Date() },
    );

    expect(summary).toMatchObject({
      status: 'IN_PROGRESS',
      completedLessons: 1,
      lessonCount: 2,
      progressPercent: 50,
      completedAt: undefined,
    });
  });

  it('keeps a course with no lessons at NOT_STARTED and zero percent', () => {
    expect(summarizeLessonProgress([], [], null)).toMatchObject({
      status: 'NOT_STARTED',
      completedLessons: 0,
      lessonCount: 0,
      progressPercent: 0,
    });
  });
});
