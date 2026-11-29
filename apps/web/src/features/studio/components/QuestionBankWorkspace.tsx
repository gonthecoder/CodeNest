import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleHelp, Pencil, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from '../../../api';
import { EmptyState, Toast } from '../../../components/ui/Feedback';
import type { BankItem, Tag } from '../../../types/models';
import { errorText } from '../../../utils/format';

export function QuestionBankWorkspace({
  items,
  tags,
  usedQuestionIds,
  token,
}: {
  items: BankItem[];
  tags: Tag[];
  usedQuestionIds: ReadonlySet<string>;
  token: string | null;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | BankItem['status']>('all');
  const [editingId, setEditingId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingStatus, setPendingStatus] = useState('');
  const visible =
    filter === 'all' ? items : items.filter((item) => item.status === filter);
  const reload = () =>
    queryClient.invalidateQueries({ queryKey: ['question-bank'] });

  const reportError = (value: string) => {
    setMessage('');
    setError(value);
  };
  const setStatus = async (item: BankItem, status: 'approved' | 'rejected') => {
    if (pendingStatus) return;
    setPendingStatus(`${item._id}-${status}`);
    setError('');
    setMessage('');
    try {
      await request(`/question-bank/${item._id}/${status}`, token, {
        method: 'POST',
      });
      await reload();
      setMessage(`Question ${status}.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPendingStatus('');
    }
  };

  return (
    <section className="question-bank-workspace">
      <QuestionEditor
        tags={tags}
        token={token}
        onError={reportError}
        onSaved={async () => {
          await reload();
          setFilter('draft');
          setMessage(
            'Question saved as a draft. Approve it before publishing.',
          );
        }}
      />
      <div className="bank-library">
        <div className="library-toolbar">
          <div>
            <p className="eyebrow">Assessment library</p>
            <h2>Review question bank</h2>
          </div>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as typeof filter)}
            aria-label="Filter question bank"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <Toast
          message={message}
          tone="success"
          onDismiss={() => setMessage('')}
        />
        <Toast message={error} tone="error" onDismiss={() => setError('')} />
        <div className="bank-card-list">
          {visible.map((item) => {
            const used = usedQuestionIds.has(item._id);
            const disabled = used || Boolean(pendingStatus);
            return !used && editingId === item._id ? (
              <QuestionEditor
                key={item._id}
                item={item}
                token={token}
                onCancel={() => setEditingId('')}
                onSaved={async () => {
                  await reload();
                  setEditingId('');
                  setError('');
                  setMessage('Question changes saved as a draft.');
                }}
                onError={reportError}
              />
            ) : (
              <article className="bank-card" key={item._id}>
                <div className="bank-card-heading">
                  <span className={`status-pill ${item.status}`}>
                    {item.status}
                  </span>
                  <span>
                    {item.tagId?.name || 'General'} · {item.difficulty} ·{' '}
                    {item.source === 'gemini' ? 'legacy AI' : item.source}
                  </span>
                </div>
                <h3>{item.stem}</h3>
                <ol type="A">
                  {item.options.map((option, index) => (
                    <li
                      className={
                        index === item.answerIndex ? 'correct-option' : ''
                      }
                      key={`${item._id}-${index}`}
                    >
                      {option}
                      {index === item.answerIndex && (
                        <CheckCircle2 size={15} aria-label="Correct answer" />
                      )}
                    </li>
                  ))}
                </ol>
                <div className="explanation-box">
                  <strong>Explanation</strong>
                  <p>{item.explanation}</p>
                </div>
                {used && (
                  <p className="field-hint">
                    Used in a quiz. Create a new question to change the wording
                    or answer.
                  </p>
                )}
                <div className="action-row">
                  <button
                    className="button secondary small"
                    type="button"
                    disabled={disabled}
                    onClick={() => setEditingId(item._id)}
                  >
                    <Pencil size={15} aria-hidden="true" /> Edit
                  </button>
                  <button
                    className="button small"
                    type="button"
                    disabled={disabled || item.status === 'approved'}
                    onClick={() => setStatus(item, 'approved')}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />{' '}
                    {pendingStatus === `${item._id}-approved`
                      ? 'Approving…'
                      : 'Approve'}
                  </button>
                  <button
                    className="button ghost small"
                    type="button"
                    disabled={disabled || item.status === 'rejected'}
                    onClick={() => setStatus(item, 'rejected')}
                  >
                    <XCircle size={15} aria-hidden="true" />{' '}
                    {pendingStatus === `${item._id}-rejected`
                      ? 'Rejecting…'
                      : 'Reject'}
                  </button>
                </div>
              </article>
            );
          })}
          {!visible.length && (
            <EmptyState icon={<CircleHelp />} title="No questions in this view">
              Create a question or select another status.
            </EmptyState>
          )}
        </div>
      </div>
    </section>
  );
}

const emptyOptions = ['', '', '', ''];

function QuestionEditor({
  item,
  tags = [],
  token,
  onCancel,
  onSaved,
  onError,
}: {
  item?: BankItem;
  tags?: Tag[];
  token: string | null;
  onCancel?: () => void;
  onSaved: () => Promise<void>;
  onError: (value: string) => void;
}) {
  const [options, setOptions] = useState(item?.options ?? emptyOptions);
  const [answerIndex, setAnswerIndex] = useState(item?.answerIndex ?? null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || answerIndex === null) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    onError('');
    try {
      await request(
        item ? `/question-bank/${item._id}` : '/question-bank',
        token,
        {
          method: item ? 'PATCH' : 'POST',
          body: JSON.stringify({
            ...(item ? {} : { tagId: data.get('tagId') }),
            learningOutcome: data.get('learningOutcome'),
            difficulty: data.get('difficulty'),
            stem: data.get('stem'),
            options,
            answerIndex,
            explanation: data.get('explanation'),
          }),
        },
      );
      if (!item) {
        form.reset();
        setOptions(emptyOptions);
        setAnswerIndex(null);
      }
      await onSaved();
    } catch (caught) {
      onError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className={item ? 'bank-card bank-editor' : 'form-card bank-editor'}
      onSubmit={submit}
      aria-busy={busy}
    >
      {item ? (
        <div className="bank-card-heading">
          <strong>Edit MCQ</strong>
          <span>Saving returns this item to draft review.</span>
        </div>
      ) : (
        <>
          <div className="form-card-heading">
            <span>
              <Pencil aria-hidden="true" />
            </span>
            <div>
              <h2>Create question</h2>
              <p>Save a draft, then approve it before adding it to a quiz.</p>
            </div>
          </div>
          <label>
            Topic
            <select
              name="tagId"
              defaultValue=""
              required
              disabled={busy || !tags.length}
            >
              <option value="" disabled>
                {tags.length ? 'Choose a topic' : 'No topics available'}
              </option>
              {tags.map((tag) => (
                <option key={tag._id} value={tag._id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        Learning outcome
        <input
          name="learningOutcome"
          defaultValue={item?.learningOutcome}
          disabled={busy}
          required
          minLength={4}
          maxLength={300}
        />
      </label>
      <label>
        Difficulty
        <select
          name="difficulty"
          defaultValue={item?.difficulty ?? 'beginner'}
          disabled={busy}
        >
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
      </label>
      <label>
        Question stem
        <textarea
          name="stem"
          defaultValue={item?.stem}
          disabled={busy}
          required
          minLength={8}
          maxLength={1200}
          rows={4}
        />
      </label>
      <fieldset>
        <legend>Options and answer key</legend>
        <p className="field-hint">Select the correct option before saving.</p>
        <div className="option-editor-list">
          {options.map((option, index) => (
            <div
              key={index}
              className={
                answerIndex === index
                  ? 'option-editor correct'
                  : 'option-editor'
              }
            >
              <input
                type="radio"
                disabled={busy}
                name="answerIndex"
                required
                checked={answerIndex === index}
                onChange={() => setAnswerIndex(index)}
                aria-label={`Mark option ${index + 1} correct`}
              />
              <span>{String.fromCharCode(65 + index)}</span>
              <input
                value={option}
                disabled={busy}
                onChange={(event) =>
                  setOptions((current) =>
                    current.map((value, optionIndex) =>
                      optionIndex === index ? event.target.value : value,
                    ),
                  )
                }
                required
                maxLength={300}
                aria-label={`Option ${index + 1}`}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <label>
        Explanation
        <textarea
          name="explanation"
          defaultValue={item?.explanation}
          disabled={busy}
          required
          minLength={4}
          maxLength={1600}
          rows={5}
        />
      </label>
      <div className="action-row">
        <button className="button" disabled={busy || (!item && !tags.length)}>
          {busy ? 'Saving…' : 'Save draft'}
        </button>
        {onCancel && (
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
