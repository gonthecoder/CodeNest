import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, PlayCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading, Toast } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { Course } from '../../types/models';
import { errorText } from '../../utils/format';

type LearningData = {
  course: Course;
  progress: { lessonId: string; watchedSeconds: number; completed: boolean }[];
};

export function LearnCoursePage() {
  const { id = '' } = useParams();
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [message, setMessage] = useState('');
  const lastSent = useRef<Record<string, number>>({});
  const { data, isLoading, error } = useQuery({
    queryKey: ['learn', id],
    queryFn: () => request<LearningData>(`/courses/${id}/learn`, token),
    enabled: Boolean(token),
  });
  const lessons =
    data?.course.modules?.flatMap((module) => module.lessons) || [];
  const selected =
    lessons.find((lesson) => lesson._id === selectedLessonId) || lessons[0];
  const {
    data: video,
    isLoading: videoLoading,
    error: videoError,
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
  const completed = data?.progress.filter((item) => item.completed).length || 0;
  const total = lessons.length;
  const overall = total ? Math.round((completed / total) * 100) : 0;

  const saveProgress = async (
    lessonId: string,
    seconds: number,
    force = false,
  ) => {
    const watchedSeconds = Math.max(0, Math.floor(seconds));
    if (!force && watchedSeconds - (lastSent.current[lessonId] || 0) < 10)
      return;
    lastSent.current[lessonId] = watchedSeconds;
    try {
      await request(`/courses/${id}/lessons/${lessonId}/progress`, token, {
        method: 'POST',
        body: JSON.stringify({ watchedSeconds }),
      });
      await queryClient.invalidateQueries({ queryKey: ['learn', id] });
      await queryClient.invalidateQueries({ queryKey: ['enrolments'] });
    } catch (caught) {
      setMessage(errorText(caught));
    }
  };

  if (isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (error || !data)
    return (
      <Page>
        <Alert>{errorText(error)}</Alert>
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
            Completion starts at 80% viewed time. Watch time is engagement
            evidence, not proof of mastery.
          </p>
        </div>
        <div className="learning-progress">
          <ProgressBar value={overall} label="Course progress" />
        </div>
      </div>
      <Toast message={message} tone="error" onDismiss={() => setMessage('')} />
      <div className="lesson-layout">
        <aside className="lesson-nav" aria-label="Course lessons">
          {data.course.modules?.map((module) => (
            <div key={module._id}>
              <h3>{module.title}</h3>
              {module.lessons.map((lesson) => {
                const progress = data.progress.find(
                  (item) => item.lessonId === lesson._id,
                );
                const active = selected?._id === lesson._id;
                return (
                  <button
                    className={active ? 'active' : ''}
                    key={lesson._id}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setSelectedLessonId(lesson._id);
                      setMessage('');
                    }}
                  >
                    {progress?.completed ? (
                      <CheckCircle2 size={17} aria-hidden="true" />
                    ) : (
                      <PlayCircle size={17} aria-hidden="true" />
                    )}
                    <span>{lesson.title}</span>
                  </button>
                );
              })}
            </div>
          ))}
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
                    saveProgress(selected._id, event.currentTarget.currentTime)
                  }
                  onPause={(event) =>
                    saveProgress(
                      selected._id,
                      event.currentTarget.currentTime,
                      true,
                    )
                  }
                  onEnded={(event) =>
                    saveProgress(
                      selected._id,
                      event.currentTarget.duration || selected.durationSeconds,
                      true,
                    )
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
                </div>
              )}
              <article className="transcript-card">
                <p className="eyebrow">Current lesson</p>
                <h2>{selected.title}</h2>
                <p>{selected.description}</p>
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
