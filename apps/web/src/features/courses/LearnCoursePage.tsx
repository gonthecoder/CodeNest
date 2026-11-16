import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Circle,
  PlayCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import {
  Alert,
  Loading,
  ToastMessage,
  ToastRegion,
} from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { Course, CourseProgress } from '../../types/models';
import { errorText } from '../../utils/format';
import { certificateListQueryKey } from '../certificates/certificates';

type LearningData = {
  course: Course;
  preview: boolean;
};

export function LearnCoursePage() {
  const { id = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { token, user, captureSession } = useAuth();
  const queryClient = useQueryClient();
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [lessonsOpen, setLessonsOpen] = useState(false);
  const lessonToggle = useRef<HTMLButtonElement>(null);
  const [messages, setMessages] = useState<
    { id: number; text: string; tone: 'success' | 'error' }[]
  >([]);
  const nextMessageId = useRef(0);
  const showMessage = useCallback((text: string, tone: 'success' | 'error') => {
    const message = { id: nextMessageId.current++, text, tone };
    setMessages((pending) => [...pending, message]);
  }, []);
  const lastSent = useRef<Record<string, number>>({});
  const lastCurrentSent = useRef('');
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['learn', id],
    queryFn: () => request<LearningData>(`/courses/${id}/learn`, token),
    enabled: Boolean(token),
  });
  const isPreview = Boolean(data?.preview);
  const tracksProgress = Boolean(user && data && !isPreview);
  const {
    data: courseProgress,
    isLoading: progressLoading,
    error: progressError,
    refetch: refetchProgress,
    isFetching: progressFetching,
  } = useQuery({
    queryKey: ['course-progress', id],
    queryFn: () => request<CourseProgress>(`/courses/${id}/progress`, token),
    enabled: Boolean(token && tracksProgress),
    retry: false,
  });
  const lessons = useMemo(
    () => data?.course.modules?.flatMap((module) => module.lessons) || [],
    [data],
  );
  const requestedLessonId = searchParams.get('lesson');

  useEffect(() => {
    if (!lessons.length || (tracksProgress && progressLoading)) return;
    if (lessons.some((lesson) => lesson._id === selectedLessonId)) return;
    const requested = lessons.find(
      (lesson) => lesson._id === requestedLessonId,
    );
    const current =
      courseProgress?.status === 'COMPLETED'
        ? undefined
        : lessons.find(
            (lesson) => lesson._id === courseProgress?.currentLessonId,
          );
    setSelectedLessonId((requested || current || lessons[0])._id);
  }, [
    courseProgress?.currentLessonId,
    courseProgress?.status,
    lessons,
    progressLoading,
    requestedLessonId,
    selectedLessonId,
    tracksProgress,
  ]);

  const selected = lessons.find((lesson) => lesson._id === selectedLessonId);

  useEffect(() => {
    if (
      !token ||
      !tracksProgress ||
      !selected?._id ||
      lastCurrentSent.current === selected._id
    )
      return;
    lastCurrentSent.current = selected._id;
    void request<CourseProgress>(
      `/courses/${id}/progress/current-lesson`,
      token,
      {
        method: 'PATCH',
        body: JSON.stringify({ lessonId: selected._id }),
      },
    )
      .then((progress) => {
        const previous = queryClient.getQueryData<CourseProgress>([
          'course-progress',
          id,
        ]);
        queryClient.setQueryData(['course-progress', id], progress);
        if (previous?.status !== progress.status) {
          void queryClient.invalidateQueries({
            queryKey: ['learning-roadmap'],
          });
          void queryClient.invalidateQueries({ queryKey: ['learning-chat'] });
        }
        void queryClient.invalidateQueries({ queryKey: ['learning-progress'] });
        void queryClient.invalidateQueries({ queryKey: ['profile-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] });
      })
      .catch((caught) => {
        lastCurrentSent.current = '';
        showMessage(errorText(caught), 'error');
      });
  }, [id, queryClient, selected?._id, showMessage, token, tracksProgress]);

  const {
    data: video,
    isLoading: videoLoading,
    error: videoError,
    refetch: refetchVideo,
    isFetching: videoFetching,
  } = useQuery({
    queryKey: ['video-url', id, selected?._id],
    queryFn: () =>
      request<{ videoUrl: string }>(
        `/courses/${id}/lessons/${selected?._id}/video-url`,
        token,
      ),
    enabled: Boolean(token && selected?.storagePath),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const completed = tracksProgress
    ? courseProgress?.completedLessonsCount || 0
    : 0;
  const total = tracksProgress
    ? courseProgress?.totalLessons || 0
    : lessons.length;
  const overall = tracksProgress ? courseProgress?.progressPercentage || 0 : 0;
  const completedLessonIds = new Set(
    tracksProgress
      ? courseProgress?.completedLessons.map((item) => item.lessonId) || []
      : [],
  );

  const completionMutation = useMutation({
    mutationFn: ({ lessonId, value }: { lessonId: string; value: boolean }) =>
      request<CourseProgress>(
        `/courses/${id}/lessons/${lessonId}/progress`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ completed: value }),
        },
      ),
    onMutate: async ({ lessonId, value }) => {
      const sessionCurrent = captureSession();
      const ownerId = user?.id;
      await queryClient.cancelQueries({ queryKey: ['course-progress', id] });
      const previous = queryClient.getQueryData<CourseProgress>([
        'course-progress',
        id,
      ]);
      if (previous) {
        const completedLessons = value
          ? previous.completedLessons.some((item) => item.lessonId === lessonId)
            ? previous.completedLessons
            : [
                ...previous.completedLessons,
                { lessonId, completedAt: new Date().toISOString() },
              ]
          : previous.completedLessons.filter(
              (item) => item.lessonId !== lessonId,
            );
        const completedLessonsCount = completedLessons.length;
        const courseCompleted =
          previous.totalLessons > 0 &&
          completedLessonsCount === previous.totalLessons;
        queryClient.setQueryData<CourseProgress>(['course-progress', id], {
          ...previous,
          completedLessons,
          completedLessonsCount,
          progressPercentage: previous.totalLessons
            ? Math.round((completedLessonsCount / previous.totalLessons) * 100)
            : 0,
          status: courseCompleted ? 'COMPLETED' : 'IN_PROGRESS',
          currentLessonId: lessonId,
          lastAccessedAt: new Date().toISOString(),
          completedAt: courseCompleted ? new Date().toISOString() : null,
        });
      }
      return { previous, sessionCurrent, ownerId };
    },
    onError: (caught, _variables, context) => {
      if (context?.previous)
        queryClient.setQueryData(['course-progress', id], context.previous);
      showMessage(errorText(caught), 'error');
    },
    onSuccess: (progress, variables, context) => {
      queryClient.setQueryData(['course-progress', id], progress);
      if (
        progress.status === 'COMPLETED' &&
        context?.ownerId &&
        context.sessionCurrent()
      )
        void queryClient.invalidateQueries({
          queryKey: certificateListQueryKey(context.ownerId),
        });
      showMessage(
        variables.value
          ? 'Lesson marked as completed.'
          : 'Lesson marked as incompleted.',
        'success',
      );
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['learning-roadmap'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-chat'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-progress'] }),
        queryClient.invalidateQueries({ queryKey: ['enrolments'] }),
        queryClient.invalidateQueries({ queryKey: ['profile-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
      ]);
    },
  });

  const saveProgress = async (
    lessonId: string,
    video: HTMLVideoElement,
    force = false,
  ) => {
    if (!tracksProgress) return;
    const sessionCurrent = captureSession();
    const ownerId = user?.id;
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
    const lastWatched = lastSent.current[lessonId] || 0;
    const threshold = videoDurationSeconds && videoDurationSeconds * 0.8;
    const reachedThreshold =
      threshold && lastWatched < threshold && watchedSeconds >= threshold;
    if (!force && !reachedThreshold && watchedSeconds - lastWatched < 10)
      return;
    lastSent.current[lessonId] = watchedSeconds;
    try {
      const progress = await request<CourseProgress>(
        `/courses/${id}/lessons/${lessonId}/progress`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ watchedSeconds, videoDurationSeconds }),
        },
      );
      const previous = queryClient.getQueryData<CourseProgress>([
        'course-progress',
        id,
      ]);
      queryClient.setQueryData(['course-progress', id], progress);
      if (progress.status === 'COMPLETED' && ownerId && sessionCurrent())
        void queryClient.invalidateQueries({
          queryKey: certificateListQueryKey(ownerId),
        });
      if (
        previous &&
        !previous.completedLessons.some(
          (lesson) => lesson.lessonId === lessonId,
        ) &&
        progress.completedLessons.some((lesson) => lesson.lessonId === lessonId)
      ) {
        showMessage('Lesson marked as completed.', 'success');
      }
      if (
        previous?.status !== progress.status ||
        previous?.completedLessonsCount !== progress.completedLessonsCount
      ) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['learning-roadmap'] }),
          queryClient.invalidateQueries({ queryKey: ['learning-chat'] }),
        ]);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['learning-progress'] }),
        queryClient.invalidateQueries({ queryKey: ['enrolments'] }),
        queryClient.invalidateQueries({ queryKey: ['profile-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
      ]);
    } catch (caught) {
      showMessage(errorText(caught), 'error');
    }
  };

  const chooseLesson = (lessonId: string) => {
    setSelectedLessonId(lessonId);
    setSearchParams({ lesson: lessonId });
    setMessages([]);
    setLessonsOpen(false);
    lessonToggle.current?.focus();
  };

  if (isLoading || (tracksProgress && progressLoading))
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (error || !data || (tracksProgress && progressError))
    return (
      <Page>
        <Alert>{errorText(error || progressError)}</Alert>
        <button
          className="button secondary"
          disabled={isFetching || progressFetching}
          onClick={() => void (error || !data ? refetch() : refetchProgress())}
        >
          Retry learning space
        </button>
        <Link className="button secondary" to={`/courses/${id}`}>
          Back to course
        </Link>
      </Page>
    );
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Learning space</p>
          <h1>{data.course.title}</h1>
          <p>
            {isPreview
              ? 'Tutor preview does not change your learning progress.'
              : 'Lessons complete automatically at 80% watched, or you can update them manually.'}
          </p>
        </div>
        {tracksProgress && (
          <div className="learning-progress">
            <ProgressBar
              value={overall}
              label={`Course progress: ${completed} of ${total} lessons completed`}
            />
          </div>
        )}
      </div>
      {messages.length > 0 && (
        <ToastRegion>
          {messages.map((message) => (
            <ToastMessage
              key={message.id}
              message={message.text}
              tone={message.tone}
              onDismiss={() =>
                setMessages((visible) =>
                  visible.filter((item) => item.id !== message.id),
                )
              }
            />
          ))}
        </ToastRegion>
      )}
      <div className="lesson-layout">
        <aside
          className={lessonsOpen ? 'lesson-nav is-expanded' : 'lesson-nav'}
          aria-label="Course lessons"
        >
          <button
            className="button secondary lesson-nav-toggle"
            ref={lessonToggle}
            type="button"
            aria-expanded={lessonsOpen}
            aria-controls="course-lesson-list"
            aria-label={
              lessonsOpen ? 'Hide course lessons' : 'Show course lessons'
            }
            onClick={() => setLessonsOpen((value) => !value)}
          >
            <span>Lessons · {selected?.title || 'Choose a lesson'}</span>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          <div id="course-lesson-list" className="lesson-nav-list">
            {data.course.modules?.map((module) => (
              <div key={module._id}>
                <h3>{module.title}</h3>
                {module.lessons.map((lesson) => {
                  const lessonCompleted = completedLessonIds.has(lesson._id);
                  const active = selected?._id === lesson._id;
                  return (
                    <button
                      className={active ? 'active' : ''}
                      key={lesson._id}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => chooseLesson(lesson._id)}
                    >
                      {lessonCompleted ? (
                        <CheckCircle2 size={17} aria-hidden="true" />
                      ) : active ? (
                        <PlayCircle size={17} aria-hidden="true" />
                      ) : (
                        <Circle size={17} aria-hidden="true" />
                      )}
                      <span>
                        <strong>{lesson.title}</strong>
                        <small>
                          {lessonCompleted
                            ? active
                              ? 'Completed · Current lesson'
                              : 'Completed'
                            : active
                              ? 'Current lesson'
                              : 'Not completed'}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </aside>
        <section className="lesson-content">
          {selected ? (
            <>
              {videoLoading && (
                <div className="video-placeholder">
                  <Loading />
                </div>
              )}
              {video?.videoUrl && (
                <video
                  className="lesson-video"
                  key={video.videoUrl}
                  controls
                  preload="metadata"
                  onTimeUpdate={(event) =>
                    saveProgress(selected._id, event.currentTarget)
                  }
                  onPause={(event) => {
                    if (!event.currentTarget.ended)
                      void saveProgress(
                        selected._id,
                        event.currentTarget,
                        true,
                      );
                  }}
                  onEnded={(event) =>
                    saveProgress(selected._id, event.currentTarget, true)
                  }
                >
                  <source src={video.videoUrl} />
                  Your browser does not support HTML video.
                </video>
              )}
              {!selected.storagePath && (
                <div className="video-placeholder">
                  <BookOpen size={40} aria-hidden="true" />
                  <strong>Video is being prepared</strong>
                  <span>
                    The transcript remains available while the tutor uploads
                    this lesson.
                  </span>
                </div>
              )}
              {videoError && (
                <div className="video-placeholder">
                  <Alert>{errorText(videoError)}</Alert>
                  <button
                    className="button secondary"
                    disabled={videoFetching}
                    onClick={() => void refetchVideo()}
                  >
                    Retry video
                  </button>
                </div>
              )}
              <article className="transcript-card">
                <p className="eyebrow">Current lesson</p>
                <h2>{selected.title}</h2>
                <p>{selected.description}</p>
                {tracksProgress && (
                  <label className="lesson-completion-control">
                    <input
                      type="checkbox"
                      checked={completedLessonIds.has(selected._id)}
                      disabled={completionMutation.isPending}
                      onChange={(event) =>
                        completionMutation.mutate({
                          lessonId: selected._id,
                          value: event.currentTarget.checked,
                        })
                      }
                    />
                    <span>Lesson completed</span>
                  </label>
                )}
                <details open>
                  <summary>Lesson transcript</summary>
                  <p>
                    {selected.transcript ||
                      'A transcript will be supplied by the tutor.'}
                  </p>
                </details>
              </article>
            </>
          ) : (
            <div className="video-placeholder">
              <BookOpen size={40} aria-hidden="true" />
              <strong>No lessons yet</strong>
              <span>The tutor is preparing this course.</span>
            </div>
          )}
        </section>
      </div>
    </Page>
  );
}
