import type { CourseProgress } from '../../types/models';

type VideoPosition = Pick<
  HTMLVideoElement,
  'duration' | 'currentTime' | 'ended'
>;

/**
 * What to report for the current video position, or null when it is too soon to report again.
 * Reports every 10 seconds of new watching, at once when the 80% completion threshold is first
 * crossed, and always when `force` is set (pause, end, leaving the lesson).
 */
export function progressReport(
  video: VideoPosition,
  lastWatched: number,
  force = false,
) {
  const videoDurationSeconds =
    Number.isFinite(video.duration) && video.duration > 0
      ? Math.ceil(video.duration)
      : undefined;
  const watchedSeconds = Math.max(
    0,
    video.ended && videoDurationSeconds
      ? videoDurationSeconds
      : Math.floor(video.currentTime),
  );
  const threshold = videoDurationSeconds && videoDurationSeconds * 0.8;
  const reachedThreshold =
    threshold && lastWatched < threshold && watchedSeconds >= threshold;
  if (!force && !reachedThreshold && watchedSeconds - lastWatched < 10)
    return null;
  return { watchedSeconds, videoDurationSeconds };
}

const completed = (progress: CourseProgress, lessonId: string) =>
  progress.completedLessons.some((lesson) => lesson.lessonId === lessonId);

/** The lesson became complete with this update (not before it). */
export const lessonJustCompleted = (
  previous: CourseProgress | undefined,
  progress: CourseProgress,
  lessonId: string,
) =>
  Boolean(previous) &&
  !completed(previous as CourseProgress, lessonId) &&
  completed(progress, lessonId);

/** The course status or completed count moved, so roadmap and chat evidence changed. */
export const progressStatusChanged = (
  previous: CourseProgress | undefined,
  progress: CourseProgress,
) =>
  previous?.status !== progress.status ||
  previous?.completedLessonsCount !== progress.completedLessonsCount;
