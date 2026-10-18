import { useQuery } from '@tanstack/react-query';
import { Award, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type {
  AssessmentPerformance,
  QuizHistory,
  TopicPerformance,
} from '../../types/models';
import { errorText } from '../../utils/format';

const trendLabels: Record<TopicPerformance['trend'], string> = {
  IMPROVING: 'Improving',
  STABLE: 'Stable',
  DECLINING: 'Declining',
  INSUFFICIENT_DATA: 'Insufficient data',
};
const formatDate = (value?: string) =>
  value && Number.isFinite(new Date(value).getTime())
    ? new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : 'Date unavailable';

export function AssessmentHistoryPage() {
  const { token, user } = useAuth();
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: ['quiz-history', user?.id, page],
    queryFn: () =>
      request<QuizHistory>(`/me/quiz-history?page=${page}&limit=10`, token),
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
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">My learning</p>
          <h1>Quiz history & topic performance</h1>
          <p>Your assessment evidence across all completed attempts.</p>
        </div>
        <Link className="button" to="/quizzes">
          Take a quiz <ArrowRight size={17} />
        </Link>
      </div>
      <div className="assessment-workspace">
        <section
          className="assessment-panel"
          aria-labelledby="topic-performance-title"
        >
          <h2 id="topic-performance-title">Topic Performance</h2>
          {performance.isPending ? (
            <Loading />
          ) : performance.error ? (
            <>
              <Alert>{errorText(performance.error)}</Alert>
              <button
                className="button secondary"
                onClick={() => void performance.refetch()}
              >
                Retry topic performance
              </button>
            </>
          ) : (
            summary && (
              <>
                <p>
                  {summary.attemptCount} completed attempts · Overall average:{' '}
                  {summary.averageScore === null
                    ? 'No score available'
                    : `${summary.averageScore}%`}
                </p>
                <p className="assessment-note">
                  Topic averages use all valid results. Trend compares your
                  latest three results with the previous three; a change of at
                  least 5 percentage points indicates improvement or decline.
                </p>
                {summary.topicPerformance.length ? (
                  <>
                    <div className="assessment-signal-grid">
                      {[
                        { title: 'Your Strengths', items: summary.strengths },
                        {
                          title: 'Development Areas',
                          items: summary.developmentAreas,
                        },
                      ].map((group) => (
                        <div className="assessment-signal" key={group.title}>
                          <h3>{group.title}</h3>
                          {group.items.length ? (
                            group.items.map((item) => (
                              <div key={item.tag._id}>
                                <span>{item.tag.name}</span>
                                <strong>{item.averageScore}%</strong>
                              </div>
                            ))
                          ) : (
                            <p>More evidence is needed.</p>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="topic-performance-grid">
                      {summary.topicPerformance.map((topic) => (
                        <article
                          className="topic-performance-card"
                          key={topic.tag._id}
                        >
                          <h3>{topic.tag.name}</h3>
                          <ProgressBar
                            value={topic.averageScore}
                            label={`${topic.tag.name} average`}
                          />
                          <dl className="topic-metrics">
                            <div>
                              <dt>Latest</dt>
                              <dd>{topic.latestScore}%</dd>
                            </div>
                            <div>
                              <dt>Best</dt>
                              <dd>{topic.bestScore}%</dd>
                            </div>
                            <div>
                              <dt>Attempts</dt>
                              <dd>{topic.attemptCount}</dd>
                            </div>
                          </dl>
                          <p className="assessment-trend">
                            Trend: <strong>{trendLabels[topic.trend]}</strong>
                          </p>
                          {topic.trend === 'INSUFFICIENT_DATA' && (
                            <small>
                              Complete 6 attempts in this topic to see a trend.
                            </small>
                          )}
                        </article>
                      ))}
                    </div>
                  </>
                ) : (
                  <EmptyState icon={<Award />} title="No topic evidence yet">
                    Complete a tagged quiz to see your topic performance.
                    Unavailable topics are omitted.
                  </EmptyState>
                )}
              </>
            )
          )}
        </section>
        <section
          className="assessment-panel"
          aria-labelledby="quiz-history-title"
          aria-busy={history.isFetching}
        >
          <h2 id="quiz-history-title">Quiz History</h2>
          {history.isPending ? (
            <Loading />
          ) : history.error ? (
            <>
              <Alert>{errorText(history.error)}</Alert>
              <button
                className="button secondary"
                onClick={() => void history.refetch()}
              >
                Retry quiz history
              </button>
            </>
          ) : (
            history.data &&
            (history.data.total === 0 ? (
              <EmptyState
                icon={<Award />}
                title="No completed quizzes yet"
                action={
                  <Link className="button secondary" to="/quizzes">
                    Take your first quiz
                  </Link>
                }
              >
                Complete a quiz to begin building your assessment history.
              </EmptyState>
            ) : (
              <>
                <p>{history.data.total} completed attempts · Newest first</p>
                <div className="assessment-history">
                  {history.data.items.map((attempt) => (
                    <article key={attempt.id}>
                      <div>
                        <strong>{attempt.quiz.title}</strong>
                        {attempt.course && <span>{attempt.course.title}</span>}
                        <small>{formatDate(attempt.createdAt)}</small>
                      </div>
                      <div className="attempt-topics">
                        {attempt.tagScores.length ? (
                          attempt.tagScores.map((item) => (
                            <span key={item.tag._id}>
                              {item.tag.name} · {item.score}%
                            </span>
                          ))
                        ) : (
                          <span>No topic breakdown available</span>
                        )}
                      </div>
                      <strong className="attempt-score">
                        {attempt.score === null ? '—' : `${attempt.score}%`}
                      </strong>
                    </article>
                  ))}
                  {history.data.items.length === 0 && (
                    <p>
                      No attempts on this page. Return to the previous page.
                    </p>
                  )}
                </div>
                <nav className="pagination" aria-label="Quiz history pages">
                  <button
                    className="button secondary"
                    disabled={page <= 1 || history.isFetching}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    Previous
                  </button>
                  <span aria-live="polite">
                    Page {page} of {history.data.pageCount}
                  </span>
                  <button
                    className="button secondary"
                    disabled={
                      page >= history.data.pageCount || history.isFetching
                    }
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </button>
                </nav>
              </>
            ))
          )}
        </section>
      </div>
    </Page>
  );
}
