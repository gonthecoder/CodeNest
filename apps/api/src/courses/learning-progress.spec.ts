import { summarizeLessonProgress } from './learning-progress';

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
});
