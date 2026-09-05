import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { Enrolment } from '../../types/models';
import { errorText } from '../../utils/format';

export function MyLearningPage() {
  const { token } = useAuth();
  const {
    data: enrolments = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['enrolments'],
    queryFn: () => request<Enrolment[]>('/enrolments', token),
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
        <Link className="button secondary" to="/courses">
          Browse courses
        </Link>
      </div>
      {error && <Alert>{errorText(error)}</Alert>}
      {isLoading ? (
        <Loading />
      ) : enrolments.length ? (
        <div className="learning-grid">
          {enrolments.map((item) => (
            <article className="learning-card" key={item.id}>
              <div>
                <span className="level-pill">{item.source} enrolment</span>
                <h2>{item.course.title}</h2>
                <p>{item.course.summary}</p>
              </div>
              <ProgressBar
                value={item.progressPercent}
                label={`${item.completedLessons} of ${item.lessonCount} lessons complete`}
              />
              <Link className="button" to={`/courses/${item.course._id}/learn`}>
                Continue course
              </Link>
            </article>
          ))}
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
