import {
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import {
  CheckCircle2,
  Flag,
  MessageSquare,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import {
  AuthorProfileLink,
  Markdown,
  TagPills,
  VoteBox,
} from '../../components/content/Content';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading, Toast } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import type {
  Answer,
  Comment,
  Question,
  QuestionDetail,
  Tag,
} from '../../types/models';
import { errorText } from '../../utils/format';
import { QuestionTopics } from './QuestionTopics';
import type { QuestionFeedPage } from './question-feed';

type ReportTarget = {
  type: 'questions' | 'answers' | 'comments';
  id: string;
  label: string;
};
type RemovalTarget = ReportTarget & { verb: 'Delete' | 'Hide' };

function updateVoteScore(
  detail: QuestionDetail | undefined,
  targetId: string,
  score: number,
): QuestionDetail | undefined {
  if (!detail) return detail;
  return {
    ...detail,
    question:
      detail.question._id === targetId
        ? { ...detail.question, voteScore: score }
        : detail.question,
    answers: detail.answers.map((answer) =>
      answer._id === targetId ? { ...answer, voteScore: score } : answer,
    ),
  };
}

export function QuestionDetailPage() {
  const { id = '' } = useParams();
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingQuestion, setEditingQuestion] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [removalTarget, setRemovalTarget] = useState<RemovalTarget | null>(
    null,
  );
  const votesQueryKey = ['question-votes', id, user?.id];
  const {
    data: activeVotes = {},
    isPending: votesLoading,
    error: votesError,
  } = useQuery({
    queryKey: votesQueryKey,
    queryFn: ({ signal }) =>
      request<Record<string, number>>(`/questions/${id}/my-votes`, token, {
        signal,
      }),
    enabled: Boolean(user && token),
  });
  const votesUnavailable = Boolean(
    user && token && (votesLoading || votesError),
  );
  const [actionPending, setActionPending] = useState(false);
  const actionInFlight = useRef(false);
  const {
    data,
    isLoading,
    error: loadError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['question', id],
    queryFn: ({ signal }) =>
      request<QuestionDetail>(`/questions/${id}`, null, { signal }),
  });
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['question', id] });
    await queryClient.invalidateQueries({ queryKey: ['questions'] });
  };
  const action = async (work: () => Promise<unknown>, success: string) => {
    if (actionInFlight.current) return false;
    actionInFlight.current = true;
    setActionPending(true);
    setError('');
    setNotice('');
    try {
      await work();
      await refresh();
      setNotice(success);
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      actionInFlight.current = false;
      setActionPending(false);
    }
  };
  const vote = useMutation({
    mutationFn: ({
      targetType,
      targetId,
      value,
    }: {
      targetType: 'questions' | 'answers';
      targetId: string;
      value: 1 | -1;
    }) =>
      request<{ activeVote: number; voteScore: number }>(
        `/${targetType}/${targetId}/vote`,
        token,
        { method: 'POST', body: JSON.stringify({ value }) },
      ),
    onMutate: async ({ targetId, value }) => {
      setError('');
      if (!user || !token) return;
      // Prevent an in-flight detail fetch from replacing the optimistic score.
      await queryClient.cancelQueries({ queryKey: ['question', id] });
      await queryClient.cancelQueries({ queryKey: votesQueryKey });
      const previous = queryClient.getQueryData<QuestionDetail>([
        'question',
        id,
      ]);
      const target =
        previous?.question._id === targetId
          ? previous.question
          : previous?.answers.find((item) => item._id === targetId);
      if (!target) return;
      const previousActiveVote =
        queryClient.getQueryData<Record<string, number>>(votesQueryKey)?.[
          targetId
        ] ?? 0;
      const nextActiveVote = previousActiveVote === value ? 0 : value;
      queryClient.setQueryData<QuestionDetail>(['question', id], (current) =>
        updateVoteScore(
          current,
          targetId,
          target.voteScore + nextActiveVote - previousActiveVote,
        ),
      );
      queryClient.setQueryData<Record<string, number>>(
        votesQueryKey,
        (current) => ({
          ...current,
          [targetId]: nextActiveVote,
        }),
      );
      return {
        previousScore: target.voteScore,
        previousActiveVote,
        votesQueryKey,
        questionId: id,
      };
    },
    onSuccess: (result, variables, context) => {
      queryClient.setQueryData<QuestionDetail>(
        ['question', context?.questionId ?? id],
        (current) =>
          updateVoteScore(current, variables.targetId, result.voteScore),
      );
      if (context)
        queryClient.setQueryData<Record<string, number>>(
          context.votesQueryKey,
          (current) => ({
            ...current,
            [variables.targetId]: result.activeVote,
          }),
        );
      if (variables.targetType === 'questions') {
        queryClient.setQueriesData<InfiniteData<QuestionFeedPage>>(
          { queryKey: ['questions', 'feed'] },
          (current) =>
            current && {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.map((question) =>
                  question._id === variables.targetId
                    ? { ...question, voteScore: result.voteScore }
                    : question,
                ),
              })),
            },
        );
        // Refresh list ordering on the next visit without delaying vote feedback.
        void queryClient.invalidateQueries({
          queryKey: ['questions'],
          refetchType: 'none',
        });
      }
    },
    onError: (caught, variables, context) => {
      if (context) {
        queryClient.setQueryData<QuestionDetail>(
          ['question', context.questionId],
          (current) =>
            updateVoteScore(current, variables.targetId, context.previousScore),
        );
        queryClient.setQueryData<Record<string, number>>(
          context.votesQueryKey,
          (current) => ({
            ...current,
            [variables.targetId]: context.previousActiveVote,
          }),
        );
      }
      setError(
        user ? errorText(caught) : 'Sign in to vote on community content.',
      );
    },
  });

  const submitAnswer = async (event: FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return;
    const ok = await action(
      () =>
        request(`/questions/${id}/answers`, token, {
          method: 'POST',
          body: JSON.stringify({ body: answer }),
        }),
      'Your answer was published.',
    );
    if (ok) setAnswer('');
  };
  const confirmRemoval = (target: RemovalTarget) => {
    setError('');
    setRemovalTarget(target);
  };
  const removeContent = async () => {
    if (!removalTarget) return;
    const target = removalTarget;
    const ok = await action(
      () =>
        request(`/${target.type}/${target.id}`, token, { method: 'DELETE' }),
      `${target.label[0].toUpperCase()}${target.label.slice(1)} hidden.`,
    );
    if (ok) {
      setRemovalTarget(null);
      if (target.type === 'questions') navigate('/questions');
    }
  };

  if (isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (loadError || !data)
    return (
      <Page>
        <Alert>{errorText(loadError)}</Alert>
        <button
          className="button secondary"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Retry question
        </button>
      </Page>
    );
  const canManageQuestion = owns(data.question.authorId?._id, user);

  return (
    <Page>
      {location.state?.fromQuestionFeed === true ? (
        <button
          className="button secondary small back-link"
          onClick={() => navigate(-1)}
        >
          ← Back to community
        </button>
      ) : (
        <Link className="back-link" to="/questions">
          ← Back to community
        </Link>
      )}
      <Toast message={notice} tone="success" onDismiss={() => setNotice('')} />
      <Toast
        message={removalTarget ? '' : error}
        tone="error"
        onDismiss={() => setError('')}
      />
      {votesError && <Alert>{errorText(votesError)}</Alert>}
      <article className="detail-card">
        <div className="detail-grid">
          <VoteBox
            score={data.question.voteScore}
            activeVote={activeVotes[id]}
            disabled={vote.isPending || votesUnavailable}
            onVote={(value) =>
              vote.mutate({ targetType: 'questions', targetId: id, value })
            }
          />
          <div>
            {editingQuestion ? (
              <QuestionEditor
                question={data.question}
                tags={tags}
                pending={actionPending}
                onCancel={() => setEditingQuestion(false)}
                onSave={async (values) => {
                  const ok = await action(
                    () =>
                      request(`/questions/${id}`, token, {
                        method: 'PATCH',
                        body: JSON.stringify(values),
                      }),
                    'Question updated.',
                  );
                  if (ok) setEditingQuestion(false);
                }}
              />
            ) : (
              <>
                <h1>{data.question.title}</h1>
                <TagPills tags={data.question.tagIds} />
                <Markdown>{data.question.body}</Markdown>
                <p className="muted">
                  <AuthorProfileLink
                    author={data.question.authorId}
                    prefix="Asked by "
                  />
                </p>
              </>
            )}
            {!editingQuestion && (
              <ContentActions>
                {canManageQuestion && (
                  <ActionButton
                    icon={<Pencil />}
                    disabled={actionPending}
                    onClick={() => setEditingQuestion(true)}
                  >
                    Edit
                  </ActionButton>
                )}
                {(canManageQuestion || user?.role === 'admin') && (
                  <ActionButton
                    icon={<Trash2 />}
                    tone="danger"
                    disabled={actionPending}
                    onClick={() =>
                      confirmRemoval({
                        type: 'questions',
                        id,
                        label: 'question',
                        verb: canManageQuestion ? 'Delete' : 'Hide',
                      })
                    }
                  >
                    {canManageQuestion ? 'Delete' : 'Hide'}
                  </ActionButton>
                )}
                {user && !canManageQuestion && user.role !== 'admin' && (
                  <ActionButton
                    icon={<Flag />}
                    disabled={actionPending}
                    onClick={() =>
                      setReportTarget({
                        type: 'questions',
                        id,
                        label: 'question',
                      })
                    }
                  >
                    Report
                  </ActionButton>
                )}
              </ContentActions>
            )}
            <CommentThread
              parentType="question"
              parentId={id}
              comments={data.comments}
              user={user}
              token={token}
              action={action}
              pending={actionPending}
              onRemove={confirmRemoval}
              onReport={setReportTarget}
            />
          </div>
        </div>
      </article>

      <section className="answers">
        <h2>
          {data.answers.length} answer{data.answers.length === 1 ? '' : 's'}
        </h2>
        {data.answers.map((answerItem) => (
          <AnswerCard
            key={answerItem._id}
            answer={answerItem}
            question={data.question}
            comments={data.comments}
            user={user}
            token={token}
            activeVote={activeVotes[answerItem._id]}
            votePending={vote.isPending || votesUnavailable}
            onVote={(value) =>
              vote.mutate({
                targetType: 'answers',
                targetId: answerItem._id,
                value,
              })
            }
            action={action}
            pending={actionPending}
            onRemove={confirmRemoval}
            onReport={setReportTarget}
          />
        ))}
      </section>
      {user ? (
        <form
          className="form-card"
          onSubmit={submitAnswer}
          aria-busy={actionPending}
        >
          <h2>Your answer</h2>
          <textarea
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            required
            disabled={actionPending}
            minLength={2}
            rows={8}
            aria-label="Your answer"
            placeholder="Write a helpful explanation. Markdown and code blocks are supported."
          />
          <button className="button" disabled={actionPending}>
            {actionPending ? 'Posting…' : 'Post answer'}
          </button>
        </form>
      ) : (
        <div className="empty-state">
          Please{' '}
          <Link className="inline-link" to="/login">
            sign in
          </Link>{' '}
          to add an answer.
        </div>
      )}
      <ReportDialog
        target={reportTarget}
        token={token}
        onClose={() => setReportTarget(null)}
        onSubmitted={() => {
          setReportTarget(null);
          setNotice('Thank you. Your report is now in the moderation queue.');
        }}
      />
      <Modal
        open={Boolean(removalTarget)}
        title={`${removalTarget?.verb || 'Delete'} this ${removalTarget?.label || 'content'}?`}
        onClose={() => {
          if (!actionPending) {
            setRemovalTarget(null);
            setError('');
          }
        }}
      >
        <p>
          This removes the {removalTarget?.label || 'content'} from the
          community.
        </p>
        {removalTarget && error && <Alert>{error}</Alert>}
        <div className="action-row">
          <button
            className="button secondary"
            disabled={actionPending}
            onClick={() => {
              setRemovalTarget(null);
              setError('');
            }}
          >
            Cancel
          </button>
          <button
            className="button danger"
            disabled={actionPending}
            onClick={() => void removeContent()}
          >
            {actionPending
              ? 'Removing…'
              : `${removalTarget?.verb || 'Delete'} ${removalTarget?.label || 'content'}`}
          </button>
        </div>
      </Modal>
    </Page>
  );
}

function AnswerCard({
  answer,
  question,
  comments,
  user,
  token,
  activeVote,
  votePending,
  onVote,
  action,
  pending,
  onRemove,
  onReport,
}: {
  answer: Answer;
  question: Question;
  comments: Comment[];
  user: User | null;
  token: string | null;
  activeVote?: number;
  votePending: boolean;
  onVote: (value: 1 | -1) => void;
  action: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
  pending: boolean;
  onRemove: (target: RemovalTarget) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(answer.body);
  const canManage = owns(answer.authorId?._id, user);
  const canHide = canManage || user?.role === 'admin';
  const canAccept =
    owns(question.authorId?._id, user) &&
    question.acceptedAnswerId !== answer._id;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await action(
      () =>
        request(`/answers/${answer._id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ body }),
        }),
      'Answer updated.',
    );
    if (ok) setEditing(false);
  };
  return (
    <article
      className={
        question.acceptedAnswerId === answer._id
          ? 'answer-card accepted'
          : 'answer-card'
      }
    >
      <div className="detail-grid">
        <VoteBox
          score={answer.voteScore}
          activeVote={activeVote}
          disabled={votePending}
          onVote={onVote}
        />
        <div>
          {question.acceptedAnswerId === answer._id && (
            <p className="accepted-label">
              <CheckCircle2 size={17} aria-hidden="true" /> Accepted answer
            </p>
          )}
          {editing ? (
            <form className="inline-editor" onSubmit={save} aria-busy={pending}>
              <label>
                Edit answer
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  required
                  disabled={pending}
                  minLength={2}
                  rows={6}
                />
              </label>
              <div className="action-row">
                <button className="button small" disabled={pending}>
                  {pending ? 'Saving…' : 'Save answer'}
                </button>
                <button
                  className="button secondary small"
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setEditing(false);
                    setBody(answer.body);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <Markdown>{answer.body}</Markdown>
          )}
          <p className="muted">
            <AuthorProfileLink author={answer.authorId} prefix="Answered by " />
          </p>
          {!editing && (
            <ContentActions>
              {canAccept && (
                <ActionButton
                  icon={<CheckCircle2 />}
                  disabled={pending}
                  onClick={() =>
                    action(
                      () =>
                        request(
                          `/questions/${question._id}/answers/${answer._id}/accept`,
                          token,
                          { method: 'POST' },
                        ),
                      'Accepted answer updated.',
                    )
                  }
                >
                  Accept answer
                </ActionButton>
              )}
              {canManage && (
                <ActionButton
                  icon={<Pencil />}
                  disabled={pending}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </ActionButton>
              )}
              {canHide && (
                <ActionButton
                  icon={<Trash2 />}
                  tone="danger"
                  disabled={pending}
                  onClick={() =>
                    onRemove({
                      type: 'answers',
                      id: answer._id,
                      label: 'answer',
                      verb: canManage ? 'Delete' : 'Hide',
                    })
                  }
                >
                  {canManage ? 'Delete' : 'Hide'}
                </ActionButton>
              )}
              {user && !canManage && user.role !== 'admin' && (
                <ActionButton
                  icon={<Flag />}
                  disabled={pending}
                  onClick={() =>
                    onReport({
                      type: 'answers',
                      id: answer._id,
                      label: 'answer',
                    })
                  }
                >
                  Report
                </ActionButton>
              )}
            </ContentActions>
          )}
          <CommentThread
            parentType="answer"
            parentId={answer._id}
            comments={comments}
            user={user}
            token={token}
            action={action}
            pending={pending}
            onRemove={onRemove}
            onReport={onReport}
          />
        </div>
      </div>
    </article>
  );
}

function CommentThread({
  parentType,
  parentId,
  comments,
  user,
  token,
  action,
  pending,
  onRemove,
  onReport,
}: {
  parentType: 'question' | 'answer';
  parentId: string;
  comments: Comment[];
  user: User | null;
  token: string | null;
  action: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
  pending: boolean;
  onRemove: (target: RemovalTarget) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const [body, setBody] = useState('');
  const [open, setOpen] = useState(false);
  const items = comments.filter(
    (comment) =>
      comment.parentType === parentType && comment.parentId === parentId,
  );
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const path =
      parentType === 'question'
        ? `/questions/${parentId}/comments`
        : `/answers/${parentId}/comments`;
    const ok = await action(
      () =>
        request(path, token, {
          method: 'POST',
          body: JSON.stringify({ body }),
        }),
      'Comment added.',
    );
    if (ok) {
      setBody('');
      setOpen(false);
    }
  };
  return (
    <section className="comment-thread" aria-label={`${parentType} comments`}>
      <div className="comment-heading">
        <span>
          <MessageSquare size={16} aria-hidden="true" /> {items.length} comment
          {items.length === 1 ? '' : 's'}
        </span>
        {user && (
          <button
            className="button ghost small"
            type="button"
            disabled={pending}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? 'Cancel' : 'Add comment'}
          </button>
        )}
      </div>
      {items.map((comment) => (
        <CommentItem
          key={comment._id}
          comment={comment}
          user={user}
          token={token}
          action={action}
          pending={pending}
          onRemove={onRemove}
          onReport={onReport}
        />
      ))}
      {open && (
        <form className="comment-form" onSubmit={submit} aria-busy={pending}>
          <label>
            Comment
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              minLength={1}
              maxLength={1200}
              required
              disabled={pending}
              rows={3}
            />
          </label>
          <button className="button small" disabled={pending}>
            {pending ? 'Posting…' : 'Post comment'}
          </button>
        </form>
      )}
    </section>
  );
}

function CommentItem({
  comment,
  user,
  token,
  action,
  pending,
  onRemove,
  onReport,
}: {
  comment: Comment;
  user: User | null;
  token: string | null;
  action: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
  pending: boolean;
  onRemove: (target: RemovalTarget) => void;
  onReport: (target: ReportTarget) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(comment.body);
  const canManage = owns(comment.authorId?._id, user);
  const canHide = canManage || user?.role === 'admin';
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await action(
      () =>
        request(`/comments/${comment._id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ body }),
        }),
      'Comment updated.',
    );
    if (ok) setEditing(false);
  };
  return (
    <div className="comment-item">
      {editing ? (
        <form className="comment-form" onSubmit={save} aria-busy={pending}>
          <label>
            Edit comment
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              required
              disabled={pending}
              rows={3}
            />
          </label>
          <div className="action-row">
            <button className="button small" disabled={pending}>
              {pending ? 'Saving…' : 'Save'}
            </button>
            <button
              className="button secondary small"
              type="button"
              disabled={pending}
              onClick={() => {
                setEditing(false);
                setBody(comment.body);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>{comment.body}</p>
          <div>
            <AuthorProfileLink author={comment.authorId} />
            <ContentActions>
              {canManage && (
                <ActionButton
                  icon={<Pencil />}
                  disabled={pending}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </ActionButton>
              )}
              {canHide && (
                <ActionButton
                  icon={<Trash2 />}
                  tone="danger"
                  disabled={pending}
                  onClick={() =>
                    onRemove({
                      type: 'comments',
                      id: comment._id,
                      label: 'comment',
                      verb: canManage ? 'Delete' : 'Hide',
                    })
                  }
                >
                  {canManage ? 'Delete' : 'Hide'}
                </ActionButton>
              )}
              {user && !canManage && user.role !== 'admin' && (
                <ActionButton
                  icon={<Flag />}
                  disabled={pending}
                  onClick={() =>
                    onReport({
                      type: 'comments',
                      id: comment._id,
                      label: 'comment',
                    })
                  }
                >
                  Report
                </ActionButton>
              )}
            </ContentActions>
          </div>
        </>
      )}
    </div>
  );
}

function QuestionEditor({
  question,
  tags,
  pending,
  onSave,
  onCancel,
}: {
  question: Question;
  tags: Tag[];
  pending: boolean;
  onSave: (values: {
    title: string;
    body: string;
    tagIds: string[];
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState(
    question.tagIds.map((tag) => tag._id),
  );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onSave({
      title: String(form.get('title')),
      body: String(form.get('body')),
      tagIds: selected,
    });
  };
  return (
    <form className="inline-editor" onSubmit={submit} aria-busy={pending}>
      <label>
        Title
        <input
          name="title"
          defaultValue={question.title}
          required
          disabled={pending}
          minLength={8}
          maxLength={180}
        />
      </label>
      <label>
        Details
        <textarea
          name="body"
          defaultValue={question.body}
          required
          disabled={pending}
          minLength={12}
          rows={9}
        />
      </label>
      <QuestionTopics
        tags={tags}
        selected={selected}
        onChange={setSelected}
        disabled={pending}
      />
      <div className="action-row">
        <button className="button small" disabled={!selected.length || pending}>
          {pending ? 'Saving…' : 'Save changes'}
        </button>
        <button
          className="button secondary small"
          type="button"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function ReportDialog({
  target,
  token,
  onClose,
  onSubmitted,
}: {
  target: ReportTarget | null;
  token: string | null;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const close = () => {
    if (submitting) return;
    setError('');
    onClose();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!target || submitting) return;
    const data = new FormData(event.currentTarget);
    setError('');
    setSubmitting(true);
    try {
      await request(`/${target.type}/${target.id}/report`, token, {
        method: 'POST',
        body: JSON.stringify({ reason: data.get('reason') }),
      });
      onSubmitted();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal
      open={Boolean(target)}
      title={`Report this ${target?.label || 'content'}`}
      onClose={close}
    >
      <form
        key={target ? `${target.type}/${target.id}` : 'closed'}
        className="modal-form"
        onSubmit={submit}
        aria-busy={submitting}
      >
        <p>
          Tell the moderation team what is unsafe, misleading, or inappropriate.
        </p>
        {error && <Alert>{error}</Alert>}
        <label>
          Reason
          <textarea
            name="reason"
            minLength={4}
            maxLength={500}
            required
            disabled={submitting}
            rows={5}
            autoFocus
          />
        </label>
        <div className="action-row">
          <button className="button" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit report'}
          </button>
          <button
            className="button secondary"
            type="button"
            onClick={close}
            disabled={submitting}
          >
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ContentActions({ children }: { children: React.ReactNode }) {
  return <div className="content-actions">{children}</div>;
}
function ActionButton({
  children,
  icon,
  tone,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  icon: React.ReactElement<{ size?: number; 'aria-hidden'?: string }>;
  tone?: 'danger';
  onClick: () => void | Promise<unknown>;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`content-action ${tone || ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      {icon} {children}
    </button>
  );
}
function owns(authorId: string | undefined, user: User | null) {
  return Boolean(user && authorId === user.id);
}
