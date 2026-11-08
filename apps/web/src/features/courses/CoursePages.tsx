import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Markdown, TagPills } from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../components/ui/Feedback';
import type { Course, MyLearningProgress, Tag } from '../../types/models';
import { errorText, formatPrice } from '../../utils/format';
import { CourseRating } from './CourseRating';
import { CourseStudentReviews } from './CourseStudentReviews';

export function CoursesPage() {
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
  });
  const params = new URLSearchParams({
    ...(search ? { q: search } : {}),
    ...(tag ? { tag } : {}),
  });
  const {
    data: courses = [],
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['courses', search, tag],
    queryFn: () =>
      request<Course[]>(`/courses${params.size ? `?${params}` : ''}`),
  });
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Course catalogue</p>
          <h1>Advance your study of computing</h1>
          <p>
            Structured, tutor-led courses organised around the subjects you are
            studying.
          </p>
        </div>
      </div>
      <div className="filter-bar">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by skill or course title"
          aria-label="Search courses"
        />
        <select
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          aria-label="Filter courses by topic"
        >
          <option value="">All topics</option>
          {tags.map((item) => (
            <option key={item._id} value={item._id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      {error ? (
        <>
          <Alert>{errorText(error)}</Alert>
          <button
            className="button secondary"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            Retry courses
          </button>
        </>
      ) : isLoading ? (
        <Loading />
      ) : (
        <>
          {courses.length > 0 && (
            <p className="results-meta" aria-live="polite">
              {courses.length} course{courses.length === 1 ? '' : 's'} ready to
              explore
            </p>
          )}
          <div className="course-grid">
            {courses.map((course) => (
              <CourseCard key={course._id} course={course} />
            ))}
            {courses.length === 0 && (
              <EmptyState
                icon={<BookOpen />}
                title="No matching courses"
                action={
                  search || tag ? (
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setTag('');
                      }}
                    >
                      Clear filters
                    </button>
                  ) : undefined
                }
              >
                Try another search term or browse the full catalogue.
              </EmptyState>
            )}
          </div>
        </>
      )}
    </Page>
  );
}

export function CourseCard({
  course,
  progress,
}: {
  course: Course;
  progress?: number;
}) {
  return (
    <Link className="course-card" to={`/courses/${course._id}`}>
      <div className="course-top">
        <span className="level-pill">{course.difficulty}</span>
        <strong>{formatPrice(course.priceVnd)}</strong>
      </div>
      <h2>{course.title}</h2>
      <p>{course.summary}</p>
      <TagPills tags={course.tagIds} />
      <CourseRating
        averageRating={course.averageRating}
        reviewCount={course.reviewCount}
      />
      {typeof progress === 'number' && (
        <div className="card-progress">
          <span style={{ width: `${progress}%` }} />
          <small>{progress}% complete</small>
        </div>
      )}
      <div className="course-by">
        By {course.tutorId?.displayName || 'Approved tutor'}{' '}
        <ArrowRight size={17} aria-hidden="true" />
      </div>
    </Link>
  );
}

export function CourseDetailPage() {
  const { id = '' } = useParams();
  const { token, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const {
    data: course,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['course', id],
    queryFn: () => request<Course>(`/courses/${id}`),
  });
  const { data: learningProgress = [], isLoading: progressLoading } = useQuery({
    queryKey: ['learning-progress', user?.id],
    queryFn: () =>
      request<MyLearningProgress[]>('/me/learning-progress', token),
    enabled: Boolean(token && user),
  });
  const enrolment = learningProgress.find((item) => item.courseId === id);
  const ownsCourse = Boolean(user && course?.tutorId?._id === user.id);

  const enrol = async () => {
    if (!token) {
      navigate('/login');
      return;
    }
    if (!course) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (course.priceVnd === 0) {
        const result = await request<{ message: string }>(
          `/courses/${id}/enrol`,
          token,
          { method: 'POST' },
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['learning-progress'] }),
          queryClient.invalidateQueries({ queryKey: ['learning-roadmap'] }),
          queryClient.invalidateQueries({ queryKey: ['learning-chat'] }),
          queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
        ]);
        setFeedback({ message: result.message, tone: 'success' });
      } else {
        const result = await request<{
          checkoutUrl?: string;
          fields?: Record<string, string>;
          message?: string;
        }>(`/courses/${id}/checkout`, token, { method: 'POST' });
        if (result.checkoutUrl && result.fields) {
          const form = document.createElement('form');
          form.method = 'POST';
          form.action = result.checkoutUrl;
          form.hidden = true;
          for (const [name, value] of Object.entries(result.fields)) {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = name;
            input.value = value;
            form.append(input);
          }
          document.body.append(form);
          try {
            form.submit();
          } finally {
            form.remove();
          }
        } else if (result.message) {
          setFeedback({
            message: result.message,
            tone: 'success',
          });
        } else {
          throw new Error('The payment gateway could not start checkout.');
        }
      }
    } catch (caught) {
      setFeedback({ message: errorText(caught), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (error || !course)
    return (
      <Page>
        <Alert>{errorText(error)}</Alert>
        <button
          className="button secondary"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Retry course
        </button>
      </Page>
    );
  return (
    <Page>
      <Link className="back-link" to="/courses">
        ← All courses
      </Link>
      <section className="course-hero">
        <div>
          <div className="course-top">
            <span className="level-pill">{course.difficulty}</span>
            <strong>{formatPrice(course.priceVnd)}</strong>
          </div>
          <h1>{course.title}</h1>
          <p>{course.summary}</p>
          <TagPills tags={course.tagIds} />
          <CourseRating
            averageRating={course.averageRating}
            reviewCount={course.reviewCount}
          />
          <p className="muted course-author">
            Created by{' '}
            {course.tutorId?._id ? (
              <Link
                className="inline-link tutor-profile-link"
                to={`/users/${course.tutorId._id}`}
              >
                {course.tutorId.displayName}
              </Link>
            ) : (
              'Approved tutor'
            )}
          </p>
          <Toast
            message={feedback?.message || ''}
            tone={feedback?.tone || 'success'}
            onDismiss={() => setFeedback(null)}
          />
          {authLoading || (user && progressLoading) ? (
            <button className="button" type="button" disabled>
              Checking your enrolment…
            </button>
          ) : !user ? (
            <Link className="button" to="/login">
              Sign in to enrol <ArrowRight size={18} aria-hidden="true" />
            </Link>
          ) : enrolment || ownsCourse ? (
            <Link
              className="button"
              to={
                enrolment?.status === 'IN_PROGRESS' && enrolment.currentLessonId
                  ? `/courses/${course._id}/learn?lesson=${enrolment.currentLessonId}`
                  : `/courses/${course._id}/learn`
              }
            >
              <CheckCircle2 size={18} aria-hidden="true" />{' '}
              {ownsCourse
                ? 'Preview learning space'
                : enrolment?.status === 'COMPLETED'
                  ? 'Revisit course'
                  : enrolment?.status === 'IN_PROGRESS'
                    ? `Continue learning · ${enrolment.progressPercentage}%`
                    : 'Start learning'}
            </Link>
          ) : (
            <button className="button" disabled={busy} onClick={enrol}>
              {busy
                ? 'Preparing…'
                : course.priceVnd === 0
                  ? 'Enrol free'
                  : `Checkout · ${formatPrice(course.priceVnd)}`}{' '}
              {!busy && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          )}
        </div>
        <aside className="course-outcomes">
          <h2>What you will study</h2>
          {course.modules?.length ? (
            course.modules.map((module) => (
              <div key={module._id}>
                <strong>{module.title}</strong>
                <span>
                  {module.lessons.length} lesson
                  {module.lessons.length === 1 ? '' : 's'}
                </span>
              </div>
            ))
          ) : (
            <p className="muted">The tutor is preparing the course outline.</p>
          )}
        </aside>
      </section>
      <section className="content-section">
        <h2>About this course</h2>
        <Markdown>{course.description}</Markdown>
      </section>
      <CourseStudentReviews key={id} courseId={id} />
    </Page>
  );
}
