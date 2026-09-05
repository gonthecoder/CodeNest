import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MessageCircleQuestion,
  Plus,
} from 'lucide-react';
import { useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { AuthorProfileLink, TagPills } from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import { ProtectedRoute } from '../../components/routing/ProtectedRoute';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import type { Question, Tag } from '../../types/models';
import { errorText } from '../../utils/format';

type QuestionPage = {
  items: Question[];
  total: number;
  page: number;
  pageCount: number;
};

export function QuestionsPage() {
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<'newest' | 'votes' | 'unanswered'>('newest');
  const [page, setPage] = useState(1);
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
  });
  const params = new URLSearchParams({
    ...(search ? { q: search } : {}),
    ...(tag ? { tag } : {}),
    sort,
    page: String(page),
  });
  const { data, isLoading, error } = useQuery({
    queryKey: ['questions', search, tag, sort, page],
    queryFn: () => request<QuestionPage>(`/questions?${params}`),
  });

  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Community</p>
          <h1>Programming questions, explained</h1>
          <p>
            Search focused questions and answers from fellow learners and
            tutors.
          </p>
        </div>
        <Link className="button" to="/questions/ask">
          <Plus size={18} aria-hidden="true" /> Ask a question
        </Link>
      </div>
      <div className="filter-bar community-filters">
        <input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search by title or detail"
          aria-label="Search questions"
        />
        <select
          value={tag}
          onChange={(event) => {
            setTag(event.target.value);
            setPage(1);
          }}
          aria-label="Filter by topic"
        >
          <option value="">All topics</option>
          {tags.map((item) => (
            <option key={item._id} value={item._id}>
              {item.name}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as typeof sort);
            setPage(1);
          }}
          aria-label="Sort questions"
        >
          <option value="newest">Newest</option>
          <option value="votes">Top voted</option>
          <option value="unanswered">Unanswered</option>
        </select>
      </div>
      {error && <Alert>{errorText(error)}</Alert>}
      {isLoading ? (
        <Loading />
      ) : (
        <>
          {Boolean(data?.items.length) && (
            <p className="results-meta" aria-live="polite">
              Showing {data?.items.length} of {data?.total ?? 0} questions
            </p>
          )}
          <div className="question-list">
            {data?.items.map((question) => (
              <QuestionCard key={question._id} question={question} />
            ))}
            {!data?.items.length && (
              <EmptyState
                icon={<MessageCircleQuestion />}
                title="No matching questions"
                action={
                  <Link className="button secondary" to="/questions/ask">
                    Ask a question
                  </Link>
                }
              >
                Try a broader search, choose another topic, or start a helpful
                new conversation.
              </EmptyState>
            )}
          </div>
          {(data?.pageCount || 1) > 1 && (
            <nav className="pagination" aria-label="Question pages">
              <button
                className="button secondary small"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                <ArrowLeft size={16} aria-hidden="true" /> Previous
              </button>
              <span>
                Page {data?.page} of {data?.pageCount}
              </span>
              <button
                className="button secondary small"
                disabled={page >= (data?.pageCount || 1)}
                onClick={() => setPage((value) => value + 1)}
              >
                Next <ArrowRight size={16} aria-hidden="true" />
              </button>
            </nav>
          )}
        </>
      )}
    </Page>
  );
}

export function QuestionCard({ question }: { question: Question }) {
  const navigate = useNavigate();
  const questionPath = `/questions/${question._id}`;

  const openQuestionFromCard = (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (
      event.defaultPrevented ||
      (target instanceof Element &&
        target.closest('a, button, input, select, textarea'))
    ) {
      return;
    }

    navigate(questionPath);
  };

  return (
    <article className="question-card" onClick={openQuestionFromCard}>
      <div className="question-stats">
        <strong>{question.voteScore}</strong>
        <span>votes</span>
        <strong>{question.answerCount}</strong>
        <span>answers</span>
      </div>
      <div>
        <h2>
          <Link className="question-title-link" to={questionPath}>
            {question.title}
          </Link>
        </h2>
        <p>
          {question.body.slice(0, 190)}
          {question.body.length > 190 ? '…' : ''}
        </p>
        <div className="card-footer">
          <TagPills tags={question.tagIds} />
          <AuthorProfileLink author={question.authorId} />
        </div>
      </div>
    </article>
  );
}

export function AskQuestionPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
  });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setSubmitting(true);
    try {
      const result = await request<{ _id: string }>('/questions', token, {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          body: form.get('body'),
          tagIds: selected,
        }),
      });
      navigate(`/questions/${result._id}`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ProtectedRoute>
      <Page>
        <div className="narrow">
          <p className="eyebrow">Community</p>
          <h1>Ask a coding question</h1>
          <p className="muted">
            Describe what you expected, what happened, and include a small
            reproducible code snippet where useful.
          </p>
          {error && <Alert>{error}</Alert>}
          <form className="form-card" onSubmit={submit} aria-busy={submitting}>
            <label>
              Question title
              <input
                name="title"
                required
                minLength={8}
                maxLength={180}
                placeholder="e.g. Why does this effect run twice in development?"
              />
            </label>
            <label>
              Details (Markdown supported)
              <textarea
                name="body"
                required
                minLength={12}
                rows={11}
                placeholder={
                  'Explain the problem\n\n```ts\n// relevant code\n```'
                }
              />
            </label>
            <fieldset>
              <legend>Topics</legend>
              <p className="field-hint">
                Choose the topics that best describe the problem.
              </p>
              <div className="tag-choice-grid">
                {tags.map((tag) => (
                  <label
                    key={tag._id}
                    className={
                      selected.includes(tag._id)
                        ? 'tag-choice selected'
                        : 'tag-choice'
                    }
                    title={tag.description}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(tag._id)}
                      onChange={() =>
                        setSelected((current) =>
                          current.includes(tag._id)
                            ? current.filter((id) => id !== tag._id)
                            : [...current, tag._id],
                        )
                      }
                    />
                    <span className="tag-choice-copy">
                      <strong>{tag.name}</strong>
                      <small>{tag.description}</small>
                    </span>
                    <span className="tag-choice-indicator" aria-hidden="true">
                      <Check size={15} strokeWidth={2.5} />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              className="button"
              disabled={!selected.length || submitting}
            >
              {submitting ? 'Publishing…' : 'Publish question'}{' '}
              {!submitting && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
        </div>
      </Page>
    </ProtectedRoute>
  );
}
