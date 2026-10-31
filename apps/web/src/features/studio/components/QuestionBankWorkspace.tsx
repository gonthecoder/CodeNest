import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CircleHelp,
  Pencil,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from '../../../api';
import { EmptyState, Toast } from '../../../components/ui/Feedback';
import type { BankItem, Tag } from '../../../types/models';
import { errorText } from '../../../utils/format';

export function QuestionBankWorkspace({
  items,
  tags,
  token,
}: {
  items: BankItem[];
  tags: Tag[];
  token: string | null;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | BankItem['status']>('all');
  const [editingId, setEditingId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [pendingStatus, setPendingStatus] = useState('');
  const visible =
    filter === 'all' ? items : items.filter((item) => item.status === filter);
  const reload = () =>
    queryClient.invalidateQueries({ queryKey: ['question-bank'] });

  const generate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setGenerating(true);
    setError('');
    setMessage('');
    try {
      await request('/question-bank/generate', token, {
        method: 'POST',
        body: JSON.stringify({
          tagId: data.get('tagId'),
          learningOutcome: data.get('learningOutcome'),
          difficulty: data.get('difficulty'),
          count: Number(data.get('count')),
        }),
      });
      await reload();
      setMessage(
        'MCQ drafts generated. Review every option and explanation before approval.',
      );
      form.reset();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setGenerating(false);
    }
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
      <form
        className="form-card generation-panel"
        onSubmit={generate}
        aria-busy={generating}
      >
        <div className="form-card-heading amber">
          <span>
            <Sparkles aria-hidden="true" />
          </span>
          <div>
            <h2>Generate MCQ drafts</h2>
            <p>
              Gemini receives only the learning metadata below. Drafts never
              reach students without approval.
            </p>
          </div>
        </div>
        <label>
          Topic
          <select name="tagId" required disabled={generating}>
            {tags.map((tag) => (
              <option key={tag._id} value={tag._id}>
                {tag.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Learning outcome
          <input
            name="learningOutcome"
            required
            minLength={4}
            disabled={generating}
            placeholder="Explain React component state"
          />
        </label>
        <div className="form-row">
          <label>
            Difficulty
            <select name="difficulty" disabled={generating}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </label>
          <label>
            Questions
            <input
              name="count"
              type="number"
              min="1"
              max="10"
              defaultValue="3"
              required
              disabled={generating}
            />
          </label>
        </div>
        <button className="button" disabled={generating || !tags.length}>
          {generating ? (
            'Generating drafts…'
          ) : (
            <>
              Generate drafts <Sparkles size={17} aria-hidden="true" />
            </>
          )}
        </button>
        <p className="governance-note">
          If Gemini is unavailable, the approved seed bank stays available and
          no unreviewed content is published.
        </p>
      </form>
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
          {visible.map((item) =>
            editingId === item._id ? (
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
                onError={(nextError) => {
                  setMessage('');
                  setError(nextError);
                }}
              />
            ) : (
              <article className="bank-card" key={item._id}>
                <div className="bank-card-heading">
                  <span className={`status-pill ${item.status}`}>
                    {item.status}
                  </span>
                  <span>
                    {item.tagId?.name || 'General'} · {item.difficulty} ·{' '}
                    {item.source}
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
                <div className="action-row">
                  <button
                    className="button secondary small"
                    type="button"
                    disabled={Boolean(pendingStatus)}
                    onClick={() => setEditingId(item._id)}
                  >
                    <Pencil size={15} aria-hidden="true" /> Edit
                  </button>
                  <button
                    className="button small"
                    type="button"
                    disabled={
                      Boolean(pendingStatus) || item.status === 'approved'
                    }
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
                    disabled={
                      Boolean(pendingStatus) || item.status === 'rejected'
                    }
                    onClick={() => setStatus(item, 'rejected')}
                  >
                    <XCircle size={15} aria-hidden="true" />{' '}
                    {pendingStatus === `${item._id}-rejected`
                      ? 'Rejecting…'
                      : 'Reject'}
                  </button>
                </div>
              </article>
            ),
          )}
          {!visible.length && (
            <EmptyState icon={<CircleHelp />} title="No questions in this view">
              Generate a small batch or select another status.
            </EmptyState>
          )}
        </div>
      </div>
    </section>
  );
}

function QuestionEditor({
  item,
  token,
  onCancel,
  onSaved,
  onError,
}: {
  item: BankItem;
  token: string | null;
  onCancel: () => void;
  onSaved: () => Promise<void>;
  onError: (value: string) => void;
}) {
  const [options, setOptions] = useState(item.options);
  const [answerIndex, setAnswerIndex] = useState(item.answerIndex);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    onError('');
    try {
      await request(`/question-bank/${item._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          learningOutcome: data.get('learningOutcome'),
          difficulty: data.get('difficulty'),
          stem: data.get('stem'),
          options,
          answerIndex,
          explanation: data.get('explanation'),
        }),
      });
      await onSaved();
    } catch (caught) {
      onError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="bank-card bank-editor" onSubmit={submit} aria-busy={busy}>
      <div className="bank-card-heading">
        <strong>Edit MCQ</strong>
        <span>Saving returns this item to draft review.</span>
      </div>
      <label>
        Learning outcome
        <input
          name="learningOutcome"
          defaultValue={item.learningOutcome}
          disabled={busy}
          required
          minLength={4}
        />
      </label>
      <label>
        Difficulty
        <select
          name="difficulty"
          defaultValue={item.difficulty}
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
          defaultValue={item.stem}
          disabled={busy}
          required
          minLength={8}
          rows={4}
        />
      </label>
      <fieldset>
        <legend>Options and answer key</legend>
        <div className="option-editor-list">
          {options.map((option, index) => (
            <label
              key={`${item._id}-edit-${index}`}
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
                aria-label={`Option ${index + 1}`}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Explanation
        <textarea
          name="explanation"
          defaultValue={item.explanation}
          disabled={busy}
          required
          minLength={4}
          rows={5}
        />
      </label>
      <div className="action-row">
        <button className="button small" disabled={busy}>
          {busy ? 'Saving…' : 'Save draft'}
        </button>
        <button
          className="button secondary small"
          type="button"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
