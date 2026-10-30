import { useQueryClient } from '@tanstack/react-query';
import { Check, CircleHelp, ListChecks } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { request } from '../../../api';
import { EmptyState, Toast } from '../../../components/ui/Feedback';
import type { BankItem, Course, Quiz, Tag } from '../../../types/models';
import { errorText } from '../../../utils/format';

export function QuizBuilder({
  items,
  courses,
  tags,
  quizzes,
  token,
}: {
  items: BankItem[];
  courses: Course[];
  tags: Tag[];
  quizzes: Quiz[];
  token: string | null;
}) {
  const queryClient = useQueryClient();
  const approved = items.filter((item) => item.status === 'approved');
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedQuestions = useMemo(
    () => approved.filter((item) => questionIds.includes(item._id)),
    [approved, questionIds],
  );
  const toggleQuestion = (item: BankItem) => {
    setQuestionIds((current) =>
      current.includes(item._id)
        ? current.filter((id) => id !== item._id)
        : [...current, item._id],
    );
    setTagIds((current) =>
      current.includes(item.tagId._id) ? current : [...current, item.tagId._id],
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await request('/quizzes', token, {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          courseId: form.get('courseId') || undefined,
          tagIds,
          questionIds,
        }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['quizzes'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
      ]);
      setQuestionIds([]);
      setTagIds([]);
      formElement.reset();
      setMessage('Quiz published. Students can now take it from Assessments.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="quiz-builder-layout">
      <form
        className="form-card quiz-builder-form"
        onSubmit={submit}
        aria-busy={busy}
      >
        <div className="form-card-heading">
          <span>
            <ListChecks aria-hidden="true" />
          </span>
          <div>
            <h2>Build a deterministic quiz</h2>
            <p>
              Only approved questions are eligible. Scores always use the
              tutor-reviewed answer key.
            </p>
          </div>
        </div>
        <Toast
          message={message}
          tone="success"
          onDismiss={() => setMessage('')}
        />
        <Toast message={error} tone="error" onDismiss={() => setError('')} />
        <label>
          Quiz title
          <input
            name="title"
            disabled={busy}
            required
            minLength={3}
            placeholder="e.g. React state readiness check"
          />
        </label>
        <label>
          Related course (optional)
          <select name="courseId" disabled={busy}>
            <option value="">No specific course</option>
            {courses.map((course) => (
              <option key={course._id} value={course._id}>
                {course.title}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Quiz topics</legend>
          <p className="field-hint">
            Choose the topics this quiz will assess. Selecting a question also
            includes its topic automatically.
          </p>
          <div className="studio-topic-grid">
            {tags.map((tag) => (
              <label
                key={tag._id}
                className={
                  tagIds.includes(tag._id)
                    ? 'studio-topic-option selected'
                    : 'studio-topic-option'
                }
              >
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={tagIds.includes(tag._id)}
                  onChange={() =>
                    setTagIds((current) =>
                      current.includes(tag._id)
                        ? current.filter((id) => id !== tag._id)
                        : [...current, tag._id],
                    )
                  }
                />
                <span>{tag.name}</span>
                <span className="studio-topic-indicator" aria-hidden="true">
                  <Check size={14} strokeWidth={2.5} />
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Approved questions</legend>
          <p className="field-hint">
            Select at least one question. The associated topic is selected
            automatically.
          </p>
          <div className="question-picker">
            {approved.map((item) => (
              <label
                key={item._id}
                className={
                  questionIds.includes(item._id)
                    ? 'question-pick selected'
                    : 'question-pick'
                }
              >
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={questionIds.includes(item._id)}
                  onChange={() => toggleQuestion(item)}
                />
                <span className="question-pick-copy">
                  <strong>{item.stem}</strong>
                  <span className="question-pick-meta">
                    <small>{item.tagId?.name}</small>
                    <small>{item.difficulty}</small>
                  </span>
                </span>
                <span className="question-pick-indicator" aria-hidden="true">
                  <Check size={15} strokeWidth={2.5} />
                </span>
              </label>
            ))}
          </div>
          {!approved.length && (
            <EmptyState icon={<CircleHelp />} title="No approved questions">
              Approve questions in the Question bank before creating a quiz.
            </EmptyState>
          )}
        </fieldset>
        <div className="quiz-selection-summary">
          <strong>{selectedQuestions.length}</strong>
          <span>questions selected</span>
          <strong>{tagIds.length}</strong>
          <span>topics included</span>
        </div>
        <button
          className="button"
          disabled={busy || !questionIds.length || !tagIds.length}
        >
          {busy ? 'Publishing quiz…' : 'Publish quiz'}
        </button>
      </form>
      <aside className="published-quizzes">
        <div>
          <p className="eyebrow">Live assessments</p>
          <h2>Published quizzes</h2>
          <p>
            These assessments are immediately available to signed-in learners.
          </p>
        </div>
        {quizzes.map((quiz) => (
          <article key={quiz._id}>
            <CircleHelp aria-hidden="true" />
            <span>
              <strong>{quiz.title}</strong>
              <small>{quiz.tagIds?.map((tag) => tag.name).join(' · ')}</small>
            </span>
          </article>
        ))}
        {!quizzes.length && (
          <EmptyState icon={<ListChecks />} title="No quizzes yet">
            Build your first assessment from approved items.
          </EmptyState>
        )}
      </aside>
    </section>
  );
}
