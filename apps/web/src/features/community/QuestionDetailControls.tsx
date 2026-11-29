import { useState, type FormEvent } from 'react';
import { request } from '../../api';
import { type User } from '../../auth';
import { Alert } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import type { Question, Tag } from '../../types/models';
import { errorText } from '../../utils/format';
import { QuestionTopics } from './QuestionTopics';

export type ReportTarget = {
  type: 'questions' | 'answers' | 'comments';
  id: string;
  label: string;
};
export type RemovalTarget = ReportTarget & { verb: 'Delete' | 'Hide' };

export function QuestionEditor({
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

export function ReportDialog({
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

export function ContentActions({ children }: { children: React.ReactNode }) {
  return <div className="content-actions">{children}</div>;
}
export function ActionButton({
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
export function owns(authorId: string | undefined, user: User | null) {
  return Boolean(user && authorId === user.id);
}
