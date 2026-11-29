import { describe, expect, it } from 'vitest';
import type { CourseProgress } from '../../types/models';
import {
  lessonJustCompleted,
  progressReport,
  progressStatusChanged,
} from './lesson-progress';

const video = (currentTime: number, duration = 100, ended = false) => ({
  currentTime,
  duration,
  ended,
});

describe('progressReport', () => {
  it('waits for 10 more seconds of watching', () => {
    expect(progressReport(video(29.9), 20)).toBeNull();
    expect(progressReport(video(30), 20)).toEqual({
      watchedSeconds: 30,
      videoDurationSeconds: 100,
    });
  });

  it('reports at once when the 80% threshold is first crossed', () => {
    expect(progressReport(video(81), 75)).toEqual({
      watchedSeconds: 81,
      videoDurationSeconds: 100,
    });
    // Already past the threshold: back to the 10-second rule.
    expect(progressReport(video(85), 81)).toBeNull();
  });

  it('counts an ended video as fully watched, rounding the duration up', () => {
    expect(progressReport(video(99.2, 99.2, true), 60)).toEqual({
      watchedSeconds: 100,
      videoDurationSeconds: 100,
    });
  });

  it('works without a known duration', () => {
    expect(progressReport(video(15, Number.NaN), 0)).toEqual({
      watchedSeconds: 15,
      videoDurationSeconds: undefined,
    });
    expect(progressReport(video(5, Number.NaN), 0)).toBeNull();
  });

  it('always reports when forced, and never reports a negative position', () => {
    expect(progressReport(video(-3), 0, true)).toEqual({
      watchedSeconds: 0,
      videoDurationSeconds: 100,
    });
  });
});

const progress = (
  completed: string[],
  status: CourseProgress['status'] = 'IN_PROGRESS',
) =>
  ({
    status,
    completedLessonsCount: completed.length,
    completedLessons: completed.map((lessonId) => ({ lessonId })),
  }) as unknown as CourseProgress;

describe('lessonJustCompleted', () => {
  it('is true only for a lesson that was not complete before', () => {
    expect(lessonJustCompleted(progress([]), progress(['l1']), 'l1')).toBe(
      true,
    );
    expect(lessonJustCompleted(progress(['l1']), progress(['l1']), 'l1')).toBe(
      false,
    );
    expect(lessonJustCompleted(undefined, progress(['l1']), 'l1')).toBe(false);
  });
});

describe('progressStatusChanged', () => {
  it('detects a status or completed-count change', () => {
    expect(progressStatusChanged(progress(['l1']), progress(['l1']))).toBe(
      false,
    );
    expect(progressStatusChanged(progress([]), progress(['l1']))).toBe(true);
    expect(
      progressStatusChanged(progress(['l1']), progress(['l1'], 'COMPLETED')),
    ).toBe(true);
    expect(progressStatusChanged(undefined, progress([]))).toBe(true);
  });
});
