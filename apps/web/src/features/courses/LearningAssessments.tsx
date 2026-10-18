import { useQuery } from '@tanstack/react-query';
import { Award } from 'lucide-react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import type { AssessmentPerformance, QuizHistory } from '../../types/models';
import { errorText, formatDateTime } from '../../utils/format';

export function LearningAssessments() {
  const { token, user } = useAuth();
  const history = useQuery({
    queryKey: ['quiz-history', user?.id, 'recent', 3],
    queryFn: () =>
      request<QuizHistory>('/me/quiz-history?page=1&limit=3', token),
    enabled: Boolean(token && user),
  });
  const performance = useQuery({
    queryKey: ['assessment-performance', user?.id],
    queryFn: () =>
      request<AssessmentPerformance>('/me/assessment-performance', token),
    enabled: Boolean(token && user),
  });
  const summary = performance.data?.assessmentSummary;

  return (
    <div className="learning-evidence-grid">
      <section
        className="assessment-panel"
        aria-labelledby="recent-quizzes-title"
        aria-busy={history.isFetching}
      >
        <h2 id="recent-quizzes-title">Recent quizzes</h2>
        {history.isPending ? (
          <Loading />
        ) : history.error ? (
          <>
            <Alert>{errorText(history.error)}</Alert>
            <button
              className="button secondary"
              onClick={() => void history.refetch()}
            >
              Retry recent quizzes
            </button>
          </>
        ) : history.data?.items.length ? (
          <ol className="learning-quiz-list">
            {history.data.items.map((attempt) => (
              <li key={attempt.id}>
                <div>
                  <h3>{attempt.quiz.title}</h3>
                  {attempt.course && <p>{attempt.course.title}</p>}
                  <time dateTime={attempt.createdAt}>
                    {formatDateTime(attempt.createdAt)}
                  </time>
                </div>
                <strong
                  aria-label={
                    attempt.score === null
                      ? 'Score unavailable'
                      : `Score ${attempt.score}%`
                  }
                >
                  {attempt.score === null ? '—' : `${attempt.score}%`}
                </strong>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            icon={<Award />}
            title="No quiz attempts yet"
            action={
              <Link className="button secondary" to="/quizzes">
                Take a quiz
              </Link>
            }
          >
            Complete an assessment to start building your history.
          </EmptyState>
        )}
        <Link className="inline-link" to="/learning/assessments">
          View all assessments
        </Link>
      </section>
      <section
        className="assessment-panel"
        aria-labelledby="assessment-summary-title"
        aria-busy={performance.isFetching}
      >
        <h2 id="assessment-summary-title">Assessment summary</h2>
        {performance.isPending ? (
          <Loading />
        ) : performance.error ? (
          <>
            <Alert>{errorText(performance.error)}</Alert>
            <button
              className="button secondary"
              onClick={() => void performance.refetch()}
            >
              Retry assessment summary
            </button>
          </>
        ) : (
          summary && (
            <>
              <dl className="learning-assessment-stats">
                <div>
                  <dt>Quiz attempts</dt>
                  <dd>{summary.attemptCount}</dd>
                </div>
                <div>
                  <dt>Average quiz score</dt>
                  <dd>
                    {summary.averageScore === null
                      ? 'No score yet'
                      : `${summary.averageScore}%`}
                  </dd>
                </div>
              </dl>
              {summary.topicPerformance.length ? (
                <div className="assessment-signal-grid">
                  {[
                    { title: 'Strengths', topics: summary.strengths },
                    {
                      title: 'Development areas',
                      topics: summary.developmentAreas,
                    },
                  ].map(({ title, topics }) => (
                    <section
                      className="assessment-signal"
                      key={title}
                      aria-label={title}
                    >
                      <h3>{title}</h3>
                      {topics.length ? (
                        topics.slice(0, 3).map((topic) => (
                          <div key={topic.tag._id}>
                            <span>{topic.tag.name}</span>
                            <strong>{topic.averageScore}%</strong>
                          </div>
                        ))
                      ) : (
                        <p>More evidence is needed.</p>
                      )}
                    </section>
                  ))}
                </div>
              ) : (
                <p className="learning-note">
                  Complete more assessments to build your topic performance.
                </p>
              )}
            </>
          )
        )}
        <Link className="inline-link" to="/learning/assessments">
          View topic performance
        </Link>
      </section>
    </div>
  );
}
