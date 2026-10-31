import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type {
  LearningProgressStatus,
  MyLearningProgress,
} from '../../types/models';
import { errorText, formatDateTime } from '../../utils/format';

const statusLabels: Record<LearningProgressStatus, string> = {
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
};

export function LearningCourses() {
  const { token, user } = useAuth();
  const [filter, setFilter] = useState<LearningProgressStatus | 'ALL'>('ALL');
  const progress = useQuery({
    queryKey: ['learning-progress', user?.id],
    queryFn: () =>
      request<MyLearningProgress[]>('/me/learning-progress', token),
    enabled: Boolean(token && user),
  });

  if (progress.isPending || progress.error)
    return (
      <section className="assessment-panel" aria-label="Course progress">
        <h2>Your courses</h2>
        {progress.isPending ? (
          <Loading />
        ) : (
          <>
            <Alert>{errorText(progress.error)}</Alert>
            <button
              className="button secondary"
              onClick={() => void progress.refetch()}
            >
              Retry course progress
            </button>
          </>
        )}
      </section>
    );

  const courses = progress.data || [];
  // The API orders courses by last access, falling back to enrolment time.
  const nextCourse =
    courses.find((item) => item.status === 'IN_PROGRESS') ||
    courses.find((item) => item.status === 'NOT_STARTED');
  const average = courses.length
    ? Math.round(
        courses.reduce((sum, item) => sum + item.progressPercentage, 0) /
          courses.length,
      )
    : null;
  const metrics = [
    ['Enrolled courses', courses.length],
    [
      'In progress',
      courses.filter((item) => item.status === 'IN_PROGRESS').length,
    ],
    ['Completed', courses.filter((item) => item.status === 'COMPLETED').length],
    ['Average progress', average === null ? '—' : `${average}%`],
  ] as const;
  const visible =
    filter === 'ALL'
      ? courses
      : courses.filter((item) => item.status === filter);

  return (
    <>
      {nextCourse && (
        <section aria-labelledby="continue-learning-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Your next step</p>
              <h2 id="continue-learning-title">Continue Learning</h2>
            </div>
          </div>
          <CourseProgressCard course={nextCourse} featured />
        </section>
      )}
      <section aria-label="Learning overview">
        <dl className="learning-summary">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="learning-note">
          Progress covers all your available enrolled courses, including
          completed and not started courses.
        </p>
      </section>
      <section
        aria-labelledby="your-courses-title"
        aria-busy={progress.isFetching}
      >
        <div className="section-heading learning-course-heading">
          <h2 id="your-courses-title">Your courses</h2>
          {courses.length > 0 && (
            <div className="learning-filter">
              <label htmlFor="course-status-filter">Course status</label>
              <select
                id="course-status-filter"
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value as typeof filter)
                }
              >
                <option value="ALL">All courses</option>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {courses.length === 0 ? (
          <EmptyState
            icon={<BookOpenCheck />}
            title="No enrolled courses yet"
            action={
              <Link className="button" to="/courses">
                Browse courses
              </Link>
            }
          >
            Choose a course from the catalogue to begin learning.
          </EmptyState>
        ) : (
          <>
            <p className="learning-note" role="status">
              Showing {visible.length} of {courses.length} courses
            </p>
            {visible.length ? (
              <div className="learning-grid">
                {visible.map((item) => (
                  <CourseProgressCard key={item.courseId} course={item} />
                ))}
              </div>
            ) : (
              <p className="empty-state">No courses with this status yet.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}

function CourseProgressCard({
  course,
  featured = false,
}: {
  course: MyLearningProgress;
  featured?: boolean;
}) {
  const learningUrl =
    course.status === 'IN_PROGRESS' && course.currentLessonId
      ? `/courses/${course.courseId}/learn?lesson=${course.currentLessonId}`
      : `/courses/${course.courseId}/learn`;
  const action =
    course.status === 'COMPLETED'
      ? 'Revisit course'
      : course.status === 'IN_PROGRESS'
        ? 'Continue learning'
        : 'Start learning';
  const activityDate =
    course.status === 'COMPLETED' ? course.completedAt : course.lastAccessedAt;

  return (
    <article
      className={`learning-card${featured ? ' learning-continue-card' : ''}`}
    >
      <div>
        <div className="learning-course-meta">
          <span className="level-pill">{course.difficulty}</span>
          <span>{statusLabels[course.status]}</span>
          <span>{course.source} enrolment</span>
        </div>
        <h3>{course.title}</h3>
        <p>{course.summary}</p>
        {featured && course.currentLessonTitle && (
          <p>
            <strong>Current lesson:</strong> {course.currentLessonTitle}
          </p>
        )}
      </div>
      <ProgressBar
        value={course.progressPercentage}
        label={`${course.completedLessonsCount} of ${course.totalLessons} lessons complete`}
      />
      <div className="learning-course-footer">
        <p className="learning-note">
          {activityDate ? (
            <>
              {course.status === 'COMPLETED' ? 'Completed' : 'Last studied'}:{' '}
              <time dateTime={activityDate}>
                {formatDateTime(activityDate)}
              </time>
            </>
          ) : course.status === 'NOT_STARTED' ? (
            'Not studied yet'
          ) : course.status === 'COMPLETED' ? (
            'Completion date unavailable'
          ) : (
            'Last study date unavailable'
          )}
        </p>
        <Link
          className={featured ? 'button' : 'button secondary'}
          to={learningUrl}
        >
          {action}
        </Link>
      </div>
    </article>
  );
}
