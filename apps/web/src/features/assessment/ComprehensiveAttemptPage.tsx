import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request, type ApiError } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import { errorText, formatDateTime } from '../../utils/format';
import {
  comprehensiveDisclaimer,
  comprehensiveKey,
  comprehensivePath,
  type ComprehensiveAttempt,
  type InProgressAttempt,
  type SubmittedAssessment,
} from './comprehensive-assessment';
import {
  discardComprehensiveDraft,
  readComprehensiveDraft,
  saveComprehensiveDraft,
} from './comprehensive-draft';

export function ComprehensiveAttemptPage() {
  const { attemptId = '' } = useParams();
  const { user, token } = useAuth();
  return (
    <Page>
      {user && token && (
        <Attempt
          key={`${user.id}:${attemptId}`}
          ownerId={user.id}
          token={token}
          attemptId={attemptId}
        />
      )}
    </Page>
  );
}

type AttemptProps = { ownerId: string; token: string; attemptId: string };

function attemptPath(id: string) {
  return `${comprehensivePath}/attempts/${encodeURIComponent(id)}`;
}

function Attempt({ ownerId, token, attemptId }: AttemptProps) {
  const query = useQuery({
    queryKey: [...comprehensiveKey(ownerId), 'attempt', attemptId],
    queryFn: ({ signal }) =>
      request<ComprehensiveAttempt>(attemptPath(attemptId), token, { signal }),
    retry: false,
  });
  const status = query.data?.status;
  const notFound = (query.error as ApiError | null)?.status === 404;
  useEffect(() => {
    if (status === 'submitted' || status === 'expired' || notFound)
      discardComprehensiveDraft(ownerId, attemptId);
  }, [ownerId, attemptId, status, notFound]);

  if (query.isPending) return <Loading />;
  if (notFound || status === 'expired')
    return (
      <EmptyState
        title={notFound ? 'Assessment unavailable' : 'Assessment expired'}
        action={
          <Link className="button" to="/learning">
            Go to My Learning
          </Link>
        }
      >
        Visit My Learning to start or continue an available assessment.
      </EmptyState>
    );
  if (query.isError || !query.data)
    return (
      <>
        <Alert>{errorText(query.error)}</Alert>
        <button
          type="button"
          className="button secondary"
          onClick={() => void query.refetch()}
        >
          Retry assessment
        </button>
      </>
    );
  if (query.data.status === 'submitted')
    return <AssessmentResult result={query.data} />;
  if (query.data.status === 'in-progress')
    return (
      <AssessmentForm ownerId={ownerId} token={token} attempt={query.data} />
    );
  return null;
}

function AssessmentForm({
  ownerId,
  token,
  attempt,
}: Omit<AttemptProps, 'attemptId'> & { attempt: InProgressAttempt }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() =>
    readComprehensiveDraft(ownerId, attempt.id, attempt.questions),
  );
  const [confirm, setConfirm] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const legend = useRef<HTMLLegendElement>(null);
  const question = attempt.questions[draft.position];
  const answered = Object.keys(draft.answers).length;
  const total = attempt.questions.length;
  const submit = useMutation({
    mutationFn: () =>
      request<SubmittedAssessment>(`${attemptPath(attempt.id)}/submit`, token, {
        method: 'POST',
        body: JSON.stringify({
          answers: attempt.questions.map(({ id }) => ({
            questionId: id,
            answerIndex: draft.answers[id],
          })),
        }),
      }),
  });
  useEffect(() => {
    legend.current?.focus();
  }, [draft.position]);

  const updateDraft = (next: typeof draft) => {
    setDraft(next);
    saveComprehensiveDraft({ ownerId, attemptId: attempt.id, ...next });
  };
  const submitAnswers = () => {
    setConfirm(false);
    submit.mutate(undefined, {
      onSuccess() {
        discardComprehensiveDraft(ownerId, attempt.id);
        setSubmitted(true);
        void client.invalidateQueries({ queryKey: comprehensiveKey(ownerId) });
      },
      onError(error) {
        const status = (error as ApiError).status;
        if (status === 409 || status === 404)
          void client.invalidateQueries({
            queryKey: [...comprehensiveKey(ownerId), 'attempt', attempt.id],
          });
      },
    });
  };

  if (!question) return <Alert>Assessment questions are unavailable.</Alert>;
  const busy = submit.isPending || submitted;
  return (
    <div className="narrow">
      <p className="eyebrow">{attempt.track.title}</p>
      <h1>Comprehensive Skill Assessment</h1>
      <p className="section-intro">{comprehensiveDisclaimer}</p>
      <p>
        Available until{' '}
        <time dateTime={attempt.expiresAt}>
          {formatDateTime(attempt.expiresAt)}
        </time>
        .
      </p>
      <p role="status">
        Question {draft.position + 1} of {total} · {question.topic.name} ·{' '}
        {answered} answered
      </p>
      {question.topic.slug === 'typescript' && (
        <p>
          For TypeScript questions, assume compiler strict mode
          (strictNullChecks enabled).
        </p>
      )}
      {submit.isError && <Alert>{errorText(submit.error)}</Alert>}
      <form
        className="quiz-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (answered === total && !busy) setConfirm(true);
        }}
      >
        <fieldset disabled={busy}>
          <legend ref={legend} tabIndex={-1}>
            {question.stem}
          </legend>
          {question.options.map((option, index) => (
            <label
              className={
                draft.answers[question.id] === index
                  ? 'option selected'
                  : 'option'
              }
              key={option}
            >
              <input
                type="radio"
                name={question.id}
                checked={draft.answers[question.id] === index}
                onChange={() =>
                  updateDraft({
                    ...draft,
                    answers: { ...draft.answers, [question.id]: index },
                  })
                }
              />
              {option}
            </label>
          ))}
        </fieldset>
        <div className="action-row">
          <button
            className="button secondary"
            type="button"
            disabled={busy || draft.position === 0}
            onClick={() =>
              updateDraft({ ...draft, position: draft.position - 1 })
            }
          >
            Previous question
          </button>
          <button
            className="button secondary"
            type="button"
            disabled={busy || draft.position === total - 1}
            onClick={() =>
              updateDraft({ ...draft, position: draft.position + 1 })
            }
          >
            Next question
          </button>
          <select
            aria-label="Jump to question"
            disabled={busy}
            value={draft.position}
            onChange={(event) =>
              updateDraft({ ...draft, position: Number(event.target.value) })
            }
          >
            {attempt.questions.map(({ id }, index) => (
              <option key={id} value={index}>
                Question {index + 1}
                {draft.answers[id] !== undefined ? ' · answered' : ''}
              </option>
            ))}
          </select>
        </div>
        <button
          className="button"
          type="submit"
          disabled={busy || answered !== total}
        >
          {submitted
            ? 'Loading result…'
            : submit.isPending
              ? 'Submitting…'
              : 'Submit assessment'}
        </button>
      </form>
      <Modal
        open={confirm}
        title="Submit assessment?"
        onClose={() => setConfirm(false)}
      >
        <p>
          Your answers will be graded and saved. You can review your result
          after submission.
        </p>
        <div className="action-row">
          <button
            type="button"
            className="button secondary"
            onClick={() => setConfirm(false)}
          >
            Keep reviewing
          </button>
          <button type="button" className="button" onClick={submitAnswers}>
            Confirm submission
          </button>
        </div>
      </Modal>
    </div>
  );
}

function conditionLabel(passed: boolean) {
  return passed ? 'Met' : 'Not met';
}

function AssessmentResult({ result }: { result: SubmittedAssessment }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const review = result.topics
    .filter(({ correct, total }) => correct < total)
    .sort(
      (left, right) => left.correct * right.total - right.correct * left.total,
    )
    .slice(0, 3);
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">{result.track.title}</p>
          <h1 ref={heading} tabIndex={-1}>
            {result.passed ? 'Passed' : 'Not passed'}
          </h1>
          <p>{comprehensiveDisclaimer}</p>
          <p>
            <strong>
              {result.score.correct}/{result.score.total} correct
            </strong>{' '}
            · Rubric {result.policyVersion}
          </p>
        </div>
      </header>
      <div className="assessment-workspace">
        {result.passed && (
          <div className="assessment-panel">
            <h2>Overall Provisional Intermediate</h2>
            <p>
              <span className="status-pill">
                CodeNest Skill Achievement (Provisional)
              </span>
            </p>
            {result.achievement && (
              <p>
                Achieved{' '}
                <time dateTime={result.achievement.achievedAt}>
                  {formatDateTime(result.achievement.achievedAt)}
                </time>
              </p>
            )}
          </div>
        )}
        <section
          className="assessment-panel"
          aria-labelledby="comprehensive-rubric-title"
        >
          <h2 id="comprehensive-rubric-title">Assessment requirements</h2>
          <ul>
            <li>
              {conditionLabel(result.conditions.overall)} · At least{' '}
              {result.rules.overallPercent}% correct overall.
            </li>
            <li>
              {conditionLabel(result.conditions.topics)} · At least{' '}
              {result.rules.topicPercent}% in every topic.
            </li>
            <li>
              {conditionLabel(result.conditions.intermediate)} · At least{' '}
              {result.rules.intermediatePercent}% on Intermediate questions.{' '}
              {result.intermediate.correct}/{result.intermediate.total} correct.
            </li>
          </ul>
        </section>
        <section
          className="assessment-panel"
          aria-labelledby="comprehensive-topics-title"
        >
          <h2 id="comprehensive-topics-title">Topic breakdown</h2>
          <ul>
            {result.topics.map((topic) => (
              <li key={topic.slug}>
                {topic.name} · {topic.correct}/{topic.total} correct ·{' '}
                {conditionLabel(topic.passed)}
              </li>
            ))}
          </ul>
        </section>
        {review.length > 0 && (
          <section
            className="assessment-panel"
            aria-labelledby="comprehensive-review-title"
          >
            <h2 id="comprehensive-review-title">Topics to review</h2>
            <p>{review.map(({ name }) => name).join(', ')}</p>
          </section>
        )}
        <div className="action-row">
          <Link className="button" to="/learning#skill-estimates-title">
            View My Skills
          </Link>
          {review.length > 0 && (
            <a className="button secondary" href="#comprehensive-review-title">
              Review Topics
            </a>
          )}
        </div>
      </div>
    </>
  );
}
