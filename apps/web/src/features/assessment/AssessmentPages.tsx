import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CircleHelp } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { TagPills } from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import type { Quiz, Recommendation, Tag } from '../../types/models';
import { errorText } from '../../utils/format';
import { QuizRecommendations } from './QuizRecommendations';

export function QuizzesPage() {
  const {
    data: quizzes = [],
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['quizzes'],
    queryFn: () => request<Quiz[]>('/quizzes'),
  });
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Formative assessment</p>
          <h1>Check what you know</h1>
          <p>
            Quiz results are scored deterministically and help explain optional
            course suggestions.
          </p>
        </div>
      </div>
      {error ? (
        <>
          <Alert>{errorText(error)}</Alert>
          <button
            className="button secondary"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            Retry assessments
          </button>
        </>
      ) : isLoading ? (
        <Loading />
      ) : (
        <div className="quiz-grid">
          {quizzes.map((quiz) => (
            <Link
              key={quiz._id}
              className="quiz-card"
              to={`/quizzes/${quiz._id}`}
            >
              <CircleHelp aria-hidden="true" />
              <h2>{quiz.title}</h2>
              <TagPills tags={quiz.tagIds} />
              <span>
                Start assessment <ArrowRight size={17} />
              </span>
            </Link>
          ))}
          {quizzes.length === 0 && (
            <EmptyState
              icon={<CircleHelp />}
              title="Assessments are being prepared"
              action={
                <Link className="button secondary" to="/courses">
                  Explore courses
                </Link>
              }
            >
              Approved tutor questions will appear here as soon as a quiz is
              published.
            </EmptyState>
          )}
        </div>
      )}
    </Page>
  );
}
export function QuizAttemptPage() {
  const { id = '' } = useParams();
  const { token, user } = useAuth();
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{
    attempt: { score: number };
    feedback: {
      questionId: string;
      correctIndex: number;
      explanation: string;
      correct: boolean;
    }[];
    recommendations: Recommendation[];
  } | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);
  const {
    data: quiz,
    isLoading,
    error: loadError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['quiz', id],
    queryFn: () =>
      request<{
        id: string;
        title: string;
        tags: Tag[];
        questions: {
          id: string;
          stem: string;
          options: string[];
          difficulty: string;
        }[];
      }>(`/quizzes/${id}`, token),
    enabled: Boolean(token),
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!quiz) return;
    const ownerId = user?.id;
    setError('');
    setSubmitting(true);
    try {
      const next = await request<typeof result>(
        `/quizzes/${id}/attempts`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            answers: quiz.questions.map((question) => ({
              questionId: question.id,
              answerIndex: answers[question.id],
            })),
          }),
        },
      );
      setResult(next);
      if (ownerId) {
        const query = { queryKey: ['skill-estimates', ownerId] };
        await queryClient.cancelQueries(query);
        void queryClient.invalidateQueries(query);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['quiz-history'] }),
        queryClient.invalidateQueries({ queryKey: ['assessment-performance'] }),
        queryClient.invalidateQueries({ queryKey: ['profile-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-roadmap'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-chat'] }),
      ]);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSubmitting(false);
    }
  };
  if (isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (loadError || !quiz)
    return (
      <Page>
        <Alert>{errorText(loadError)}</Alert>
        <button
          className="button secondary"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Retry assessment
        </button>
      </Page>
    );
  if (result)
    return (
      <Page>
        <div className="results">
          <p className="eyebrow">Assessment complete</p>
          <div className="result-score">
            {result.attempt.score}
            <small>%</small>
          </div>
          <h1 ref={resultHeading} tabIndex={-1}>
            Here is your next-study evidence
          </h1>
          <Link className="inline-link" to="/learning/assessments">
            View your quiz history <ArrowRight size={16} />
          </Link>
          <p>
            Review each explanation, then decide whether any suggested course is
            useful for you.
          </p>
          {result.feedback.map((item, index) => (
            <article
              key={item.questionId}
              className={item.correct ? 'feedback good' : 'feedback'}
            >
              <strong>
                Question {index + 1}: {item.correct ? 'Correct' : 'Review this'}
              </strong>
              <p>{item.explanation}</p>
            </article>
          ))}
        </div>
        <QuizRecommendations items={result.recommendations} />
      </Page>
    );
  return (
    <Page>
      <div className="narrow">
        <p className="eyebrow">Assessment</p>
        <h1>{quiz.title}</h1>
        <TagPills tags={quiz.tags} />
        {error && <Alert>{error}</Alert>}
        <p className="muted" role="status">
          {Object.keys(answers).length} of {quiz.questions.length} questions
          answered
        </p>
        <form className="quiz-form" onSubmit={submit} aria-busy={submitting}>
          {quiz.questions.map((question, index) => (
            <fieldset key={question.id} disabled={submitting}>
              <legend>
                {index + 1}. {question.stem}
              </legend>
              {question.options.map((option, optionIndex) => (
                <label
                  key={option}
                  className={
                    answers[question.id] === optionIndex
                      ? 'option selected'
                      : 'option'
                  }
                >
                  <input
                    type="radio"
                    name={question.id}
                    checked={answers[question.id] === optionIndex}
                    onChange={() =>
                      setAnswers((current) => ({
                        ...current,
                        [question.id]: optionIndex,
                      }))
                    }
                  />
                  {option}
                </label>
              ))}
            </fieldset>
          ))}
          <button
            className="button"
            disabled={
              submitting ||
              Object.keys(answers).length !== quiz.questions.length
            }
          >
            {submitting ? 'Submitting…' : 'Submit assessment'}{' '}
            <ArrowRight size={18} />
          </button>
        </form>
      </div>
    </Page>
  );
}
