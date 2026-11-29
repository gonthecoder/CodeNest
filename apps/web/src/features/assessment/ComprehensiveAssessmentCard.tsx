import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, Loading } from '../../components/ui/Feedback';
import { errorText, formatDateTime } from '../../utils/format';
import {
  comprehensiveAttemptRoute,
  comprehensiveDisclaimer,
  comprehensiveKey,
  comprehensivePath,
  useComprehensiveSummary,
  type ComprehensiveAttempt,
  type ComprehensiveSummary,
  type SubmittedAssessment,
} from './comprehensive-assessment';

function overallLevel(summary: ComprehensiveSummary) {
  if (summary.achievement) return 'Overall Provisional Intermediate';
  return summary.latestResult ? 'Not passed' : 'Not assessed yet';
}

export function OverallAssessmentStatus() {
  const summary = useComprehensiveSummary();
  return (
    <div>
      <strong>Overall Provisional Level</strong>
      {summary.isPending ? (
        <p role="status">Loading overall assessment…</p>
      ) : summary.isError || !summary.data ? (
        <p role="status">Overall assessment is unavailable.</p>
      ) : (
        <>
          <p>{overallLevel(summary.data)}</p>
          {summary.data.achievement && (
            <p>
              CodeNest Skill Achievement (Provisional) ·{' '}
              <time dateTime={summary.data.achievement.achievedAt}>
                {formatDateTime(summary.data.achievement.achievedAt)}
              </time>
            </p>
          )}
        </>
      )}
      <p className="section-intro">{comprehensiveDisclaimer}</p>
    </div>
  );
}

export function ComprehensiveAssessmentCard() {
  const { user } = useAuth();
  return <AssessmentCard key={user?.id} />;
}

function AssessmentCard() {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const summary = useComprehensiveSummary();
  const start = useMutation({
    mutationFn: () =>
      request<ComprehensiveAttempt>(`${comprehensivePath}/attempts`, token, {
        method: 'POST',
      }),
  });
  const begin = () => {
    start.mutate(undefined, {
      onSuccess(attempt) {
        void client.invalidateQueries({ queryKey: comprehensiveKey(user?.id) });
        navigate(comprehensiveAttemptRoute(attempt.id));
      },
    });
  };

  return (
    <section
      className="assessment-panel"
      aria-labelledby="comprehensive-assessment-title"
    >
      <h2 id="comprehensive-assessment-title">
        Comprehensive Skill Assessment
      </h2>
      <p className="section-intro">{comprehensiveDisclaimer}</p>
      {summary.isPending ? (
        <Loading />
      ) : summary.isError || !summary.data ? (
        <>
          <Alert>{errorText(summary.error)}</Alert>
          <button
            className="button secondary"
            type="button"
            onClick={() => void summary.refetch()}
          >
            Retry assessment overview
          </button>
        </>
      ) : (
        <>
          <p>
            {summary.data.track.title} · {summary.data.topics.length} topics ·{' '}
            {summary.data.questionCount} questions
          </p>
          <p>Target: Overall Provisional Intermediate</p>
          <p>
            MVP pass criteria: {summary.data.rules.overallPercent}% overall,{' '}
            {summary.data.rules.topicPercent}% on every topic, and{' '}
            {summary.data.rules.intermediatePercent}% on Intermediate questions.
          </p>
          <p>
            <strong>Overall Provisional Level</strong> ·{' '}
            <span>{overallLevel(summary.data)}</span>
          </p>
          {summary.data.achievement && (
            <p>
              <span className="status-pill">
                CodeNest Skill Achievement (Provisional)
              </span>{' '}
              <time dateTime={summary.data.achievement.achievedAt}>
                {formatDateTime(summary.data.achievement.achievedAt)}
              </time>
            </p>
          )}
          {!summary.data.activeAttemptId && !summary.data.readiness.ready && (
            <p>A new assessment is currently unavailable.</p>
          )}
          {start.isError && <Alert>{errorText(start.error)}</Alert>}
          <div className="action-row">
            {summary.data.activeAttemptId ? (
              <Link
                className="button"
                to={comprehensiveAttemptRoute(summary.data.activeAttemptId)}
              >
                Continue Assessment
              </Link>
            ) : (
              summary.data.readiness.ready && (
                <button
                  className="button"
                  type="button"
                  onClick={begin}
                  disabled={start.isPending}
                >
                  {start.isPending ? 'Starting…' : 'Start Assessment'}
                </button>
              )
            )}
            {summary.data.latestResult && (
              <Link
                className="button secondary"
                to={comprehensiveAttemptRoute(summary.data.latestResult.id)}
              >
                View latest result
              </Link>
            )}
          </div>
          {summary.data.latestResult && <AssessmentHistory />}
        </>
      )}
    </section>
  );
}

function AssessmentHistory() {
  const { user, token } = useAuth();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: [...comprehensiveKey(user?.id), 'history', page],
    queryFn: ({ signal }) =>
      request<{
        items: SubmittedAssessment[];
        page: number;
        total: number;
        pageCount: number;
      }>(`${comprehensivePath}/history?page=${page}&limit=5`, token, {
        signal,
      }),
    enabled: open && Boolean(user && token),
  });
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Assessment history</summary>
      {open &&
        (history.isPending ? (
          <Loading />
        ) : history.isError ? (
          <>
            <Alert>{errorText(history.error)}</Alert>
            <button
              type="button"
              className="button secondary"
              onClick={() => void history.refetch()}
            >
              Retry history
            </button>
          </>
        ) : history.data?.items.length ? (
          <>
            <ul>
              {history.data.items.map((result) => (
                <li key={result.id}>
                  <Link to={comprehensiveAttemptRoute(result.id)}>
                    {formatDateTime(result.submittedAt)} ·{' '}
                    {result.passed ? 'Passed' : 'Not passed'} ·{' '}
                    {result.score.correct}/{result.score.total} correct
                  </Link>
                </li>
              ))}
            </ul>
            {history.data.pageCount > 1 && (
              <div className="action-row">
                <button
                  type="button"
                  className="button secondary"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous results
                </button>
                <p>
                  Page {page} of {history.data.pageCount}
                </p>
                <button
                  type="button"
                  className="button secondary"
                  disabled={page >= history.data.pageCount}
                  onClick={() => setPage(page + 1)}
                >
                  Next results
                </button>
              </div>
            )}
          </>
        ) : (
          <p>No assessment results yet.</p>
        ))}
    </details>
  );
}
