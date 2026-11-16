import { useQueryClient } from '@tanstack/react-query';
import { Check, CircleHelp, ListChecks } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { request } from '../../../api';
import { Alert, EmptyState, Toast } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import type { BankItem, Course, Tag, TutorQuiz } from '../../../types/models';
import { errorText } from '../../../utils/format';

export function QuizBuilder({
  items,
  courses,
  tags,
  quizzes,
  token,
  ownerId,
}: {
  items: BankItem[];
  courses: Course[];
  tags: Tag[];
  quizzes: TutorQuiz[];
  token: string | null;
  ownerId: string | undefined;
}) {
  const queryClient = useQueryClient();
  const activeTags = tags.filter((tag) => tag.active !== false);
  const activeTagIds = new Set(activeTags.map((tag) => tag._id));
  const approved = items.filter(
    (item) => item.status === 'approved' && activeTagIds.has(item.tagId?._id),
  );
  const approvedIds = new Set(approved.map((item) => item._id));
  const titleInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState('');
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    action: 'archive' | 'duplicate';
    quiz: TutorQuiz;
  } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const selectedQuestions = questionIds.filter((id) => approvedIds.has(id));
  const selectedTags = tagIds.filter((id) => activeTagIds.has(id));
  const requiredTags = new Set(
    approved
      .filter((item) => selectedQuestions.includes(item._id))
      .map((item) => item.tagId._id),
  );
  const refreshQuizzes = async () => {
    if (ownerId) {
      const estimates = { queryKey: ['skill-estimates', ownerId], exact: true };
      await queryClient.cancelQueries(estimates);
      void queryClient.invalidateQueries(estimates);
    }
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tutor-quizzes'] }),
      queryClient.invalidateQueries({ queryKey: ['quizzes'] }),
      queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
    ]);
  };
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
    if (busy || archiving || !selectedQuestions.length || !selectedTags.length)
      return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await request('/quizzes', token, {
        method: 'POST',
        body: JSON.stringify({
          title,
          courseId: courseId || undefined,
          tagIds: selectedTags,
          questionIds: selectedQuestions,
        }),
      });
      await refreshQuizzes();
      setTitle('');
      setCourseId('');
      setQuestionIds([]);
      setTagIds([]);
      setCopyNotice('');
      setMessage('Quiz published. Students can now take it from Assessments.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  const duplicate = (quiz: TutorQuiz) => {
    const questions = quiz.questionIds.filter((id) => approvedIds.has(id));
    const sourceTags = quiz.tagIds.map((tag) => tag._id);
    const availableTags = sourceTags.filter((id) => activeTagIds.has(id));
    const availableCourse = courses.some(
      (course) => course._id === quiz.courseId,
    )
      ? quiz.courseId || ''
      : '';
    const skipped =
      questions.length !== quiz.questionIds.length ||
      availableTags.length !== sourceTags.length ||
      Boolean(quiz.courseId && !availableCourse);
    setTitle(`${quiz.title.slice(0, 133)} (copy)`);
    setCourseId(availableCourse);
    setQuestionIds(questions);
    setTagIds([
      ...new Set([
        ...availableTags,
        ...approved
          .filter((item) => questions.includes(item._id))
          .map((item) => item.tagId._id),
      ]),
    ]);
    setMessage('');
    setError('');
    setCopyNotice(
      skipped
        ? 'Unavailable questions, topics or course links were skipped. Review the selections before publishing.'
        : 'Quiz copied to the builder. Review it before publishing a new quiz.',
    );
    setConfirmation(null);
    window.requestAnimationFrame(() => titleInput.current?.focus());
  };
  const archive = async (quiz: TutorQuiz) => {
    if (archiving) return;
    setArchiving(true);
    setArchiveError('');
    setError('');
    setMessage('');
    try {
      await request(`/quizzes/${quiz._id}/archive`, token, { method: 'POST' });
      await refreshQuizzes();
      setConfirmation(null);
      setMessage('Quiz archived. Previous results are still available.');
    } catch (caught) {
      setArchiveError(errorText(caught));
    } finally {
      setArchiving(false);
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
        {copyNotice && <p role="status">{copyNotice}</p>}
        {(selectedQuestions.length !== questionIds.length ||
          selectedTags.length !== tagIds.length) && (
          <Alert>
            Some selections are no longer available. Review the quiz before
            publishing.
          </Alert>
        )}
        <label>
          Quiz title
          <input
            ref={titleInput}
            name="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={busy}
            required
            minLength={3}
            maxLength={140}
            placeholder="e.g. React state readiness check"
          />
        </label>
        <label>
          Related course (optional)
          <select
            name="courseId"
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
            disabled={busy}
          >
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
            {activeTags.map((tag) => (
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
                  disabled={busy || requiredTags.has(tag._id)}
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
          <strong>{selectedTags.length}</strong>
          <span>topics included</span>
        </div>
        <button
          className="button"
          disabled={busy || !selectedQuestions.length || !selectedTags.length}
        >
          {busy ? 'Publishing quiz…' : 'Publish quiz'}
        </button>
      </form>
      <aside className="published-quizzes">
        <div>
          <p className="eyebrow">Assessments</p>
          <h2>Your quizzes</h2>
          <p>
            Duplicate a quiz to revise it. Archive a quiz to stop new attempts
            and keep existing results.
          </p>
        </div>
        {quizzes.map((quiz) => (
          <article key={quiz._id}>
            <CircleHelp aria-hidden="true" />
            <div>
              <span>
                <strong>{quiz.title}</strong>
                <small>{quiz.tagIds.map((tag) => tag.name).join(' · ')}</small>
                <small>{quiz.published ? 'Published' : 'Archived'}</small>
              </span>
              <div className="action-row">
                <button
                  className="button secondary small"
                  type="button"
                  aria-label={`Duplicate ${quiz.title}`}
                  disabled={busy || archiving}
                  onClick={() => {
                    if (
                      title ||
                      courseId ||
                      questionIds.length ||
                      tagIds.length
                    )
                      setConfirmation({ action: 'duplicate', quiz });
                    else duplicate(quiz);
                  }}
                >
                  Duplicate
                </button>
                {quiz.published && (
                  <button
                    className="button ghost small"
                    type="button"
                    aria-label={`Archive ${quiz.title}`}
                    disabled={busy || archiving}
                    onClick={() => {
                      setArchiveError('');
                      setConfirmation({ action: 'archive', quiz });
                    }}
                  >
                    Archive
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
        {!quizzes.length && (
          <EmptyState icon={<ListChecks />} title="No quizzes yet">
            Build your first assessment from approved items.
          </EmptyState>
        )}
      </aside>
      <Modal
        open={Boolean(confirmation)}
        title={
          confirmation?.action === 'duplicate'
            ? 'Replace the current draft?'
            : 'Archive quiz?'
        }
        onClose={() => !archiving && setConfirmation(null)}
      >
        {confirmation && (
          <div className="modal-form">
            <p>
              {confirmation.action === 'archive'
                ? `Students can no longer take ${confirmation.quiz.title}. Previous attempts and scores are kept.`
                : 'Duplicating this quiz replaces your unsaved selections in the builder.'}
            </p>
            {confirmation.action === 'archive' && archiveError && (
              <Alert>{archiveError}</Alert>
            )}
            <div className="action-row">
              <button
                className="button secondary"
                type="button"
                disabled={archiving}
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button
                className="button"
                type="button"
                disabled={archiving}
                onClick={() =>
                  confirmation.action === 'archive'
                    ? void archive(confirmation.quiz)
                    : duplicate(confirmation.quiz)
                }
              >
                {confirmation.action === 'archive'
                  ? archiving
                    ? 'Archiving…'
                    : 'Archive quiz'
                  : 'Replace draft'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
