import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ArrowRight, MessageCircleQuestion, Plus } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { AuthorProfileLink, TagPills } from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import { ProtectedRoute } from '../../components/routing/ProtectedRoute';
import { Alert, EmptyState, Loading } from '../../components/ui/Feedback';
import { useSearchFilters } from '../../hooks/useSearchFilters';
import type { Question, Tag } from '../../types/models';
import { errorText } from '../../utils/format';
import { QuestionTopics } from './QuestionTopics';
import type { QuestionFeedPage } from './question-feed';
import { useNewQuestions } from './useNewQuestions';

const feedScroll = new Map<string, number>();

export function QuestionsPage() {
  const location = useLocation();
  const navigation = useNavigationType();
  const queryClient = useQueryClient();
  const { params, tags, q, search, setSearch, setFilter } = useSearchFilters();
  const tag = params.get('tag') || '';
  const order = params.get('sort');
  const sort = order === 'votes' || order === 'unanswered' ? order : 'newest';
  const requestedPage = Number(params.get('page'));
  const page =
    Number.isInteger(requestedPage) &&
    requestedPage >= 1 &&
    requestedPage <= 1000
      ? requestedPage
      : 1;
  const filters = new URLSearchParams({
    ...(q ? { q } : {}),
    ...(tag ? { tag } : {}),
    sort,
  });
  const filterKey = filters.toString();
  const queryKey = useMemo(
    () => ['questions', 'feed', filterKey, page] as const,
    [filterKey, page],
  );
  const firstPage = page > 1 ? '&page=' + page : '';
  const endpoint = `/questions/feed?${filterKey}`;
  const feed = useInfiniteQuery({
    queryKey,
    queryFn: ({ signal, pageParam }) =>
      request<QuestionFeedPage>(
        endpoint +
          (pageParam ? '&cursor=' + encodeURIComponent(pageParam) : firstPage),
        undefined,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 30_000,
    refetchOnMount: (query) =>
      query.state.isInvalidated || navigation !== 'POP',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const { available, clearNotice } = useNewQuestions(
    filterKey,
    tag,
    feed.data?.pages[0]?.headCursor,
  );
  const currentQuery = useRef(queryKey);
  useLayoutEffect(() => {
    currentQuery.current = queryKey;
  }, [queryKey]);
  const refresh = useMutation({
    mutationFn: (filters: string) =>
      request<QuestionFeedPage>(`/questions/feed?${filters}`),
    onSuccess: async (head, refreshedFilters) => {
      const key = ['questions', 'feed', refreshedFilters, 1] as const;
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, { pages: [head], pageParams: [null] });
    },
  });
  const loadMore = useRef<HTMLButtonElement>(null);
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = feed;
  const heading = useRef<HTMLHeadingElement>(null);
  const restored = useRef<string | null>(null);
  const items = Array.from(
    new Map(
      feed.data?.pages.flatMap((result) =>
        result.items.map((item) => [item._id, item] as const),
      ),
    ).values(),
  );

  useLayoutEffect(() => {
    if (!feed.data || restored.current === location.key) return;
    restored.current = location.key;
    window.scrollTo(
      0,
      navigation === 'POP' ? feedScroll.get(location.key) || 0 : 0,
    );
  }, [feed.data, location.key, navigation]);

  useLayoutEffect(() => {
    return () => {
      feedScroll.set(location.key, window.scrollY);
      if (feedScroll.size > 30) {
        const oldest = feedScroll.keys().next().value;
        if (oldest) feedScroll.delete(oldest);
      }
    };
  }, [location.key]);

  useEffect(() => {
    if (
      !loadMore.current ||
      !hasNextPage ||
      isFetching ||
      isFetchNextPageError ||
      refresh.isPending ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: '0px 0px 320px' },
    );
    observer.observe(loadMore.current);
    return () => observer.disconnect();
  }, [
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    refresh.isPending,
  ]);

  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Community</p>
          <h1 ref={heading} tabIndex={-1}>
            Programming questions, explained
          </h1>
          <p>Browse discussions from fellow learners and tutors.</p>
        </div>
        <Link className="button" to="/questions/ask">
          <Plus size={18} aria-hidden="true" /> Ask a question
        </Link>
      </div>
      <div className="filter-bar community-filters">
        <input
          type="search"
          value={search}
          maxLength={160}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by question title or topic"
          aria-label="Search questions"
        />
        <select
          value={tag}
          onChange={(event) => setFilter('tag', event.target.value)}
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
          onChange={(event) =>
            setFilter(
              'sort',
              event.target.value === 'newest' ? '' : event.target.value,
            )
          }
          aria-label="Sort questions"
        >
          <option value="newest">Newest</option>
          <option value="votes">Popular</option>
          <option value="unanswered">Unanswered</option>
        </select>
      </div>
      {available && (
        <div className="question-feed-actions">
          <div role="status">New questions available</div>
          <button
            className="button secondary"
            type="button"
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(filterKey, {
                onSuccess: () => {
                  if (
                    currentQuery.current[2] !== filterKey ||
                    currentQuery.current[3] !== page
                  )
                    return;
                  if (page > 1) setFilter('page', '');
                  clearNotice();
                  window.scrollTo(0, 0);
                  heading.current?.focus({ preventScroll: true });
                },
              })
            }
          >
            {refresh.isPending ? 'Refreshing questions…' : 'Show new questions'}
          </button>
          {refresh.error && refresh.variables === filterKey && (
            <Alert>{errorText(refresh.error)}</Alert>
          )}
        </div>
      )}
      {feed.error && !feed.data ? (
        <>
          <Alert>{errorText(feed.error)}</Alert>
          <button
            className="button secondary"
            disabled={feed.isFetching}
            onClick={() => void feed.refetch()}
          >
            Retry questions
          </button>
        </>
      ) : feed.isLoading ? (
        <Loading />
      ) : (
        <>
          {items.length > 0 && (
            <p className="results-meta" aria-live="polite">
              Showing {items.length} questions
            </p>
          )}
          <div className="question-list">
            {items.map((question) => (
              <QuestionCard key={question._id} question={question} fromFeed />
            ))}
            {!items.length && (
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
          <div className="question-feed-actions">
            {feed.isRefetchError && !feed.isFetchNextPageError && (
              <>
                <Alert>{errorText(feed.error)}</Alert>
                <button
                  className="button secondary"
                  disabled={feed.isFetching}
                  onClick={() => void feed.refetch()}
                >
                  Retry questions
                </button>
              </>
            )}
            {feed.isFetchNextPageError && (
              <Alert>{errorText(feed.error)}</Alert>
            )}
            {feed.hasNextPage ? (
              <button
                ref={loadMore}
                type="button"
                className="button secondary"
                disabled={feed.isFetching || refresh.isPending}
                onClick={() =>
                  void feed.fetchNextPage({ cancelRefetch: false })
                }
              >
                {feed.isFetchingNextPage
                  ? 'Loading more questions…'
                  : feed.isFetchNextPageError
                    ? 'Retry loading questions'
                    : 'Load more questions'}
              </button>
            ) : (
              items.length > 0 && (
                <p className="muted" role="status">
                  You’ve reached the end of the feed.
                </p>
              )
            )}
            {page > 1 && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setFilter('page', '')}
              >
                Back to first questions
              </button>
            )}
          </div>
        </>
      )}
    </Page>
  );
}

export function QuestionCard({
  question,
  fromFeed,
}: {
  question: Question;
  fromFeed?: boolean;
}) {
  const navigate = useNavigate();
  const questionPath = `/questions/${question._id}`;
  const state = fromFeed ? { fromQuestionFeed: true } : undefined;

  const openQuestionFromCard = (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (
      event.defaultPrevented ||
      (target instanceof Element &&
        target.closest('a, button, input, select, textarea'))
    ) {
      return;
    }

    navigate(questionPath, { state });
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
          <Link className="question-title-link" to={questionPath} state={state}>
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
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const topics = useQuery({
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
      void queryClient.invalidateQueries({
        queryKey: ['questions'],
        refetchType: 'none',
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
                disabled={submitting}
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
                disabled={submitting}
                minLength={12}
                rows={11}
                placeholder={
                  'Explain the problem\n\n```ts\n// relevant code\n```'
                }
              />
            </label>
            {topics.isPending ? (
              <Loading />
            ) : topics.error ? (
              <>
                <Alert>{errorText(topics.error)}</Alert>
                <button
                  className="button secondary"
                  type="button"
                  disabled={topics.isFetching}
                  onClick={() => void topics.refetch()}
                >
                  Retry topics
                </button>
              </>
            ) : topics.data.length === 0 ? (
              <Alert>
                No topics are available yet. A topic is required to publish a
                question.
              </Alert>
            ) : (
              <QuestionTopics
                tags={topics.data}
                selected={selected}
                onChange={setSelected}
                disabled={submitting}
              />
            )}
            <p className="field-hint">
              Choose at least one topic to publish your question.
            </p>
            <button
              className="button"
              disabled={
                !selected.length ||
                submitting ||
                topics.isPending ||
                Boolean(topics.error)
              }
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
