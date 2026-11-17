import {
  CheckCircle2,
  Flag,
  MessageSquare,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from '../../api';
import { type User } from '../../auth';
import {
  AuthorProfileLink,
  Markdown,
  VoteBox,
} from '../../components/content/Content';
import type { Answer, Comment, Question } from '../../types/models';
import {
  ActionButton,
  ContentActions,
  owns,
  type RemovalTarget,
  type ReportTarget,
} from './QuestionDetailControls';

export function AnswerCard({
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

export function CommentThread({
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
