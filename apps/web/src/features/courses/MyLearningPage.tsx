import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { MyLearningProgress } from '../../types/models';
import { errorText } from '../../utils/format';

export function MyLearningPage() {
  const { token } = useAuth();
  const {
    data: courses = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['learning-progress'],
    queryFn: () =>
      request<MyLearningProgress[]>('/me/learning-progress', token),
    enabled: Boolean(token),
  });
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">My learning</p>
          <h1>Your enrolled courses</h1>
          <p>
            Continue from your real lesson progress. Watch time remains an
            engagement signal only.
          </p>
        </div>
        <div className="action-row">
          <Link className="button secondary" to="/learning/assessments">
            Quiz history
          </Link>
          <Link className="button secondary" to="/courses">
            Browse courses
          </Link>
        </div>
      </div>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <Alert>{errorText(error)}</Alert>
      ) : courses.length ? (
        <div className="learning-grid">
          {courses.map((item) => {
            const learningUrl =
              item.status === 'IN_PROGRESS' && item.currentLessonId
                ? `/courses/${item.courseId}/learn?lesson=${item.currentLessonId}`
                : `/courses/${item.courseId}/learn`;
            const action =
              item.status === 'COMPLETED'
                ? 'Review course'
                : item.status === 'IN_PROGRESS'
                  ? 'Continue learning'
                  : 'Start learning';
            return (
              <article className="learning-card" key={item.courseId}>
                <div>
                  <span className="level-pill">{item.source} enrolment</span>
                  <h2>{item.title}</h2>
                  <p>{item.summary}</p>
                </div>
                <ProgressBar
                  value={item.progressPercentage}
                  label={`${item.completedLessonsCount} of ${item.totalLessons} lessons complete`}
                />
                <Link className="button" to={learningUrl}>
                  {action}
                </Link>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<BookOpenCheck />}
          title="No enrolled courses yet"
          action={
            <Link className="button" to="/courses">
              Explore the catalogue
            </Link>
          }
        >
          Choose any free course or complete a Stripe test checkout to begin
          learning.
        </EmptyState>
      )}
    </Page>
  );
}
