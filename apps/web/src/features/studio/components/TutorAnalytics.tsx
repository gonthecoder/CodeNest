import { useQuery } from '@tanstack/react-query';
import { BarChart3, BookOpen, RefreshCw, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { useAuth } from '../../../auth';
import { Alert, EmptyState, Loading } from '../../../components/ui/Feedback';
import { ProgressBar } from '../../../components/ui/ProgressBar';
import type { TutorAnalyticsResponse } from '../../../types/models';
import { errorText, formatDateTime, formatVnd } from '../../../utils/format';

const percent = (value: number | null) =>
  value === null ? 'No data' : `${value}%`;

export function TutorAnalytics({
  onManageCourses,
}: {
  onManageCourses: () => void;
}) {
  const { token, user } = useAuth();
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['tutor-analytics', user?.id],
    queryFn: () => request<TutorAnalyticsResponse>('/tutor/analytics', token),
    enabled: Boolean(token && user?.role === 'tutor'),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  const summary = data?.summary;

  return (
    <div className="tutor-analytics">
      <div className="analytics-heading">
        <div>
          <p className="eyebrow">All time · All course statuses</p>
          <h2>Tutor analytics</h2>
          <p>See how learners engage with the courses you own.</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw size={17} aria-hidden="true" />
          {error && !data ? 'Retry analytics' : 'Refresh analytics'}
        </button>
      </div>
      {error && (
        <Alert>
          {errorText(error)}
          {data && ' Showing the last loaded analytics. Refresh to try again.'}
        </Alert>
      )}
      {isLoading && <Loading />}
      {isFetching && data && (
        <p className="assessment-note" role="status">
          Updating analytics…
        </p>
      )}
      {data && summary && (
        <>
          {summary.totalCourses === 0 ? (
            <EmptyState
              icon={<BookOpen />}
              title="No courses yet"
              action={
                <button
                  type="button"
                  className="button"
                  onClick={onManageCourses}
                >
                  Create your first course
                </button>
              }
            >
              Create your first course to begin seeing analytics.
            </EmptyState>
          ) : (
            <>
              <section
                className="revenue-summary"
                aria-labelledby="tutor-net-revenue-title"
              >
                <Wallet aria-hidden="true" />
                <div>
                  <h3 id="tutor-net-revenue-title">Net revenue</h3>
                  <p>
                    Your share of confirmed course sales after platform fees.
                  </p>
                </div>
                <strong>{formatVnd(summary.tutorRevenueVnd)}</strong>
              </section>
              <dl className="analytics-metrics" aria-label="Analytics overview">
                {[
                  {
                    label: 'Total courses',
                    value: summary.totalCourses.toLocaleString(),
                    detail: 'Every course you own, across all statuses.',
                  },
                  {
                    label: 'Unique students',
                    value: summary.uniqueStudents.toLocaleString(),
                    detail:
                      'Each enrolled learner counted once across your courses.',
                  },
                  {
                    label: 'Total enrollments',
                    value: summary.totalEnrollments.toLocaleString(),
                    detail: 'One enrollment for each learner and course.',
                  },
                  {
                    label: 'Completion rate',
                    value: percent(summary.completionRate),
                    detail: `${summary.completedEnrollments} of ${summary.eligibleEnrollments} eligible enrollments completed.`,
                  },
                  {
                    label: 'Average quiz score',
                    value: percent(summary.averageQuizScore),
                    detail: `${summary.quizAttemptCount} latest valid attempts, one per enrolled learner and quiz.`,
                  },
                  {
                    label: 'Average rating',
                    value:
                      summary.averageRating === null
                        ? 'No ratings'
                        : `${summary.averageRating.toFixed(1)} / 5`,
                    detail: `${summary.reviewCount} ${summary.reviewCount === 1 ? 'review' : 'reviews'} across your courses.`,
                  },
                ].map((metric) => (
                  <div className="analytics-metric" key={metric.label}>
                    <dt>{metric.label}</dt>
                    <dd>
                      {metric.value}
                      <p>{metric.detail}</p>
                    </dd>
                  </div>
                ))}
              </dl>
              {summary.totalEnrollments === 0 && (
                <p className="assessment-note">No learner activity yet.</p>
              )}
              <section
                className="assessment-panel"
                aria-labelledby="course-performance-title"
              >
                <h2 id="course-performance-title">Course performance</h2>
                <p className="assessment-note" id="analytics-completion-note">
                  Completion follows the current curriculum and includes
                  learners who have not started. Courses without lessons are
                  excluded from the completion rate.
                </p>
                <div
                  className="analytics-table-scroll"
                  role="region"
                  aria-label="Course performance table"
                  tabIndex={0}
                >
                  <table
                    className="analytics-table"
                    aria-describedby="analytics-completion-note"
                  >
                    <caption>All courses you own</caption>
                    <thead>
                      <tr>
                        <th scope="col">Course</th>
                        <th scope="col">Status</th>
                        <th scope="col">Enrollments</th>
                        <th scope="col">Completed</th>
                        <th scope="col">Completion rate</th>
                        <th scope="col">Quiz average</th>
                        <th scope="col">Rating</th>
                        <th scope="col" className="analytics-revenue">
                          Net revenue
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.courses.map((course) => (
                        <tr key={course.courseId}>
                          <th scope="row">
                            <Link
                              to={`/studio?course=${encodeURIComponent(course.courseId)}`}
                            >
                              {course.title}
                            </Link>
                          </th>
                          <td>
                            <span
                              className={`status-pill analytics-course-status course-${course.status}`}
                            >
                              {course.status.replaceAll('_', ' ')}
                            </span>
                          </td>
                          <td>{course.enrollments}</td>
                          <td>
                            {course.completedEnrollments} /{' '}
                            {course.eligibleEnrollments} eligible
                          </td>
                          <td>{percent(course.completionRate)}</td>
                          <td>
                            {percent(course.averageQuizScore)}
                            <small>
                              {course.quizAttemptCount} selected attempts
                            </small>
                          </td>
                          <td>
                            {course.averageRating === null
                              ? 'No ratings'
                              : `${course.averageRating.toFixed(1)} / 5`}
                            <small>{course.reviewCount} reviews</small>
                          </td>
                          <td className="analytics-revenue">
                            {formatVnd(course.tutorRevenueVnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section
                className="assessment-panel"
                aria-labelledby="topic-performance-title"
              >
                <h2 id="topic-performance-title">Topic performance</h2>
                <p className="assessment-note">
                  Average topic scores from the same latest valid quiz attempts.
                  Each selected attempt contributes once to each topic it
                  assessed.
                </p>
                {data.topics.length ? (
                  <div className="topic-performance-grid">
                    {data.topics.map((topic) => (
                      <article
                        className="topic-performance-card"
                        key={topic.topicId}
                      >
                        <ProgressBar
                          value={topic.averageScore}
                          label={topic.name}
                        />
                        <p className="assessment-note">
                          {topic.attemptCount} selected attempts
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<BarChart3 />}
                    title={
                      summary.quizAttemptCount
                        ? 'No active topic results yet'
                        : 'No quiz performance data yet'
                    }
                  >
                    {summary.quizAttemptCount
                      ? 'Completed quizzes do not currently have results for active topics.'
                      : 'Topic results appear after enrolled learners complete course quizzes.'}
                  </EmptyState>
                )}
              </section>
              <section
                className="assessment-panel"
                aria-labelledby="recent-reviews-title"
              >
                <h2 id="recent-reviews-title">Recent reviews</h2>
                <p className="assessment-note">
                  The five most recent reviews. Learner identities are private.
                </p>
                {data.recentReviews.length ? (
                  <ul className="analytics-reviews">
                    {data.recentReviews.map((review) => (
                      <li key={review.id}>
                        <div>
                          <h3>
                            {data.courses.find(
                              (course) => course.courseId === review.courseId,
                            )?.title || 'Course'}
                          </h3>
                          <strong>{review.rating.toFixed(1)} / 5</strong>
                        </div>
                        <p>
                          {review.comment || 'Rating without a written review.'}
                        </p>
                        <time dateTime={review.createdAt}>
                          {formatDateTime(review.createdAt)}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="assessment-note">No ratings yet.</p>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
