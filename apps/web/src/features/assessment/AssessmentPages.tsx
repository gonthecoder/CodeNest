import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CircleHelp, Compass } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { TagPills } from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import type { Quiz, Recommendation, Tag } from '../../types/models';
import { errorText } from '../../utils/format';

export function QuizzesPage() {
  const {
    data: quizzes = [],
    isLoading,
    error,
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
      {error && <Alert>{errorText(error)}</Alert>}
      {isLoading ? (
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
  const { token } = useAuth();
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
  const {
    data: quiz,
    isLoading,
    error: loadError,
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
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['quiz-history'] }),
        queryClient.invalidateQueries({ queryKey: ['assessment-performance'] }),
        queryClient.invalidateQueries({ queryKey: ['profile-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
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
          <h1>Here is your next-study evidence</h1>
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
        <RecommendationList items={result.recommendations} />
      </Page>
    );
  return (
    <Page>
      <div className="narrow">
        <p className="eyebrow">Assessment</p>
        <h1>{quiz.title}</h1>
        <TagPills tags={quiz.tags} />
        {error && <Alert>{error}</Alert>}
        <form className="quiz-form" onSubmit={submit}>
          {quiz.questions.map((question, index) => (
            <fieldset key={question.id}>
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

export function DashboardPage() {
  const { user, token } = useAuth();
  const {
    data: recommendations = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['recommendations'],
    queryFn: () => request<Recommendation[]>('/recommendations', token),
    enabled: Boolean(token),
  });
  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your dashboard</p>
          <h1>Welcome back, {user?.displayName.split(' ')[0]}</h1>
          <p>
            Use your latest assessment, selected topics and learning engagement
            as a transparent starting point.
          </p>
        </div>
        <Link className="button secondary" to="/quizzes">
          Take an assessment
        </Link>
      </div>
      {error && <Alert>{errorText(error)}</Alert>}
      {isLoading ? <Loading /> : <RecommendationList items={recommendations} />}
    </Page>
  );
}
export function RecommendationList({ items }: { items: Recommendation[] }) {
  return (
    <section className="recommendations">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Explainable suggestions</p>
          <h2>Recommended courses</h2>
        </div>
      </div>
      {items.length ? (
        <div className="recommendation-grid">
          {items.map((item) => (
            <article key={item.course.id} className="recommendation-card">
              <div className="recommendation-score">
                <strong>{item.breakdown.total}</strong>
                <span>/100 suitability</span>
              </div>
              <div>
                <span className="level-pill">{item.course.difficulty}</span>
                <h3>{item.course.title}</h3>
                <p>{item.explanation}</p>
                <ul>
                  {item.evidence.map((evidence) => (
                    <li key={evidence}>{evidence}</li>
                  ))}
                </ul>
                <details>
                  <summary>See score breakdown</summary>
                  <dl>
                    <dt>Assessment gap</dt>
                    <dd>{item.breakdown.assessmentGap} × 45%</dd>
                    <dt>Followed tags</dt>
                    <dd>{item.breakdown.tagMatch} × 30%</dd>
                    <dt>Difficulty fit</dt>
                    <dd>{item.breakdown.difficultyFit} × 15%</dd>
                    <dt>Related engagement</dt>
                    <dd>{item.breakdown.engagement} × 10%</dd>
                  </dl>
                </details>
                <p className="disclaimer">{item.disclaimer}</p>
                <Link to={`/courses/${item.course.id}`}>
                  View course <ArrowRight size={16} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Compass size={32} />
          <h2>Set your study signals</h2>
          <p>
            Follow a few tags in your profile or complete a quiz to receive a
            transparent recommendation.
          </p>
          <Link className="button" to="/profile">
            Update my profile
          </Link>
        </div>
      )}
    </section>
  );
}
