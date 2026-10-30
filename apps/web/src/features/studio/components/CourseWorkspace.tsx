import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Check,
  FileVideo,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { EmptyState, Toast } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import type { Course, CourseStatus, Tag } from '../../../types/models';
import { errorText, formatPrice } from '../../../utils/format';
import { uploadVideoMultipart } from '../../../utils/multipartUpload';

type DraftLesson = {
  key: string;
  _id?: string;
  title: string;
  description: string;
  transcript: string;
  durationSeconds: number;
  storagePath?: string;
};
type DraftModule = {
  key: string;
  _id?: string;
  title: string;
  lessons: DraftLesson[];
};
type CourseDraft = {
  title: string;
  summary: string;
  description: string;
  tagIds: string[];
  difficulty: string;
  priceCents: number;
  modules: DraftModule[];
};
type DraftAction =
  | { type: 'reset'; course: Course }
  | {
      type: 'field';
      field: keyof Omit<CourseDraft, 'modules' | 'tagIds'>;
      value: string | number;
    }
  | { type: 'tags'; value: string[] }
  | { type: 'add-module' }
  | { type: 'remove-module'; moduleKey: string }
  | { type: 'module-title'; moduleKey: string; value: string }
  | { type: 'add-lesson'; moduleKey: string }
  | { type: 'remove-lesson'; moduleKey: string; lessonKey: string }
  | {
      type: 'lesson-field';
      moduleKey: string;
      lessonKey: string;
      field: keyof Omit<DraftLesson, 'key' | '_id'>;
      value: string | number;
    };

const key = () => crypto.randomUUID();
const courseStatusLabel: Record<CourseStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  rejected: 'Changes requested',
  hidden: 'Hidden by admin',
};
const emptyLesson = (): DraftLesson => ({
  key: key(),
  title: 'New lesson',
  description: '',
  transcript: '',
  durationSeconds: 300,
});
const fromCourse = (course: Course): CourseDraft => ({
  title: course.title,
  summary: course.summary,
  description: course.description,
  tagIds: course.tagIds.map((tag) => tag._id),
  difficulty: course.difficulty,
  priceCents: course.priceCents,
  modules: (course.modules || []).map((module) => ({
    key: module._id || key(),
    _id: module._id,
    title: module.title,
    lessons: module.lessons.map((lesson) => ({
      key: lesson._id || key(),
      ...lesson,
    })),
  })),
});

function reducer(state: CourseDraft, action: DraftAction): CourseDraft {
  if (action.type === 'reset') return fromCourse(action.course);
  if (action.type === 'field')
    return { ...state, [action.field]: action.value };
  if (action.type === 'tags') return { ...state, tagIds: action.value };
  if (action.type === 'add-module')
    return {
      ...state,
      modules: [
        ...state.modules,
        {
          key: key(),
          title: `Module ${state.modules.length + 1}`,
          lessons: [],
        },
      ],
    };
  if (action.type === 'remove-module')
    return {
      ...state,
      modules: state.modules.filter(
        (module) => module.key !== action.moduleKey,
      ),
    };
  if (action.type === 'module-title')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? { ...module, title: action.value }
          : module,
      ),
    };
  if (action.type === 'add-lesson')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? { ...module, lessons: [...module.lessons, emptyLesson()] }
          : module,
      ),
    };
  if (action.type === 'remove-lesson')
    return {
      ...state,
      modules: state.modules.map((module) =>
        module.key === action.moduleKey
          ? {
              ...module,
              lessons: module.lessons.filter(
                (lesson) => lesson.key !== action.lessonKey,
              ),
            }
          : module,
      ),
    };
  return {
    ...state,
    modules: state.modules.map((module) =>
      module.key === action.moduleKey
        ? {
            ...module,
            lessons: module.lessons.map((lesson) =>
              lesson.key === action.lessonKey
                ? { ...lesson, [action.field]: action.value }
                : lesson,
            ),
          }
        : module,
    ),
  };
}

export function CourseWorkspace({
  courses,
  tags,
  token,
  initialCourseId,
}: {
  courses: Course[];
  tags: Tag[];
  token: string | null;
  initialCourseId?: string;
}) {
  const queryClient = useQueryClient();
  const initialCourseIsAvailable = courses.some(
    (course) => course._id === initialCourseId,
  );
  const [selectedId, setSelectedId] = useState(
    initialCourseIsAvailable ? initialCourseId || '' : courses[0]?._id || '',
  );
  const [creating, setCreating] = useState(courses.length === 0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const selected =
    courses.find((course) => course._id === selectedId) || courses[0];
  const [draft, dispatch] = useReducer(
    reducer,
    selected
      ? fromCourse(selected)
      : {
          title: '',
          summary: '',
          description: '',
          tagIds: [],
          difficulty: 'beginner',
          priceCents: 0,
          modules: [],
        },
  );

  useEffect(() => {
    if (selected) dispatch({ type: 'reset', course: selected });
  }, [selected]);
  useEffect(() => {
    if (!initialCourseId || !initialCourseIsAvailable) return;
    setSelectedId(initialCourseId);
    setCreating(false);
    setMessage('');
    setError('');
  }, [initialCourseId, initialCourseIsAvailable]);
  const reload = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['my-courses'] }),
      queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
    ]);
  const select = (course: Course) => {
    setSelectedId(course._id);
    setCreating(false);
    setMessage('');
    setError('');
  };

  return (
    <section className="studio-workspace">
      <aside className="workspace-list">
        <div className="workspace-list-heading">
          <div>
            <p className="eyebrow">Course library</p>
            <h2>Your courses</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Create course"
            onClick={() => setCreating(true)}
          >
            <Plus aria-hidden="true" />
          </button>
        </div>
        {courses.map((course) => (
          <button
            type="button"
            key={course._id}
            className={
              selected?._id === course._id && !creating
                ? 'workspace-list-item active'
                : 'workspace-list-item'
            }
            onClick={() => select(course)}
          >
            <span>
              <strong>{course.title}</strong>
              <small>
                {courseStatusLabel[course.status || 'draft']} ·{' '}
                {course.modules?.flatMap((module) => module.lessons).length ||
                  0}{' '}
                lessons
              </small>
            </span>
            <span>{formatPrice(course.priceCents)}</span>
          </button>
        ))}
        {!courses.length && (
          <EmptyState icon={<BookOpen />} title="No courses yet">
            Create a structured first course.
          </EmptyState>
        )}
      </aside>
      <div className="workspace-editor">
        <Toast
          message={message}
          tone="success"
          onDismiss={() => setMessage('')}
        />
        <Toast message={error} tone="error" onDismiss={() => setError('')} />
        {creating ? (
          <CreateCourseForm
            tags={tags}
            token={token}
            onCreated={async (course) => {
              await reload();
              setSelectedId(course._id);
              setCreating(false);
              setMessage(
                'Course draft created. Add the remaining curriculum before publishing.',
              );
            }}
            onCancel={courses.length ? () => setCreating(false) : undefined}
            onError={(nextError) => {
              setMessage('');
              setError(nextError);
            }}
          />
        ) : selected ? (
          <CourseEditor
            key={selected._id}
            course={selected}
            draft={draft}
            dispatch={dispatch}
            tags={tags}
            token={token}
            onReload={reload}
            setMessage={setMessage}
            setError={(nextError) => {
              setMessage('');
              setError(nextError);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

function CreateCourseForm({
  tags,
  token,
  onCreated,
  onCancel,
  onError,
}: {
  tags: Tag[];
  token: string | null;
  onCreated: (course: Course) => Promise<void>;
  onCancel?: () => void;
  onError: (value: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    onError('');
    try {
      const course = await request<Course>('/courses', token, {
        method: 'POST',
        body: JSON.stringify({
          title: data.get('title'),
          summary: data.get('summary'),
          description: data.get('description'),
          tagIds: [data.get('tagId')],
          difficulty: data.get('difficulty'),
          priceCents: Number(data.get('priceCents')),
          modules: [
            {
              title: 'Getting started',
              lessons: [
                {
                  title: 'Welcome and learning goals',
                  description:
                    'Introduce the course outcomes and learning path.',
                  transcript: 'Add the accessible lesson transcript here.',
                  durationSeconds: 300,
                },
              ],
            },
          ],
        }),
      });
      await onCreated(course);
    } catch (caught) {
      onError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="form-card" onSubmit={submit} aria-busy={busy}>
      <div className="form-card-heading">
        <span>
          <BookOpen aria-hidden="true" />
        </span>
        <div>
          <h2>Create a course draft</h2>
          <p>
            Start with the course promise. You can edit every module and lesson
            next.
          </p>
        </div>
      </div>
      <label>
        Title
        <input
          name="title"
          required
          minLength={3}
          maxLength={160}
          disabled={busy}
        />
      </label>
      <label>
        Summary
        <input
          name="summary"
          required
          minLength={10}
          maxLength={500}
          disabled={busy}
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          required
          minLength={20}
          maxLength={10000}
          rows={5}
          disabled={busy}
        />
      </label>
      <label>
        Primary topic
        <select name="tagId" required disabled={busy}>
          {tags.map((tag) => (
            <option key={tag._id} value={tag._id}>
              {tag.name}
            </option>
          ))}
        </select>
      </label>
      <div className="form-row">
        <label>
          Level
          <select name="difficulty" disabled={busy}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </label>
        <label>
          Price (USD cents)
          <input
            name="priceCents"
            type="number"
            min="0"
            max="999999"
            defaultValue="0"
            required
            disabled={busy}
          />
        </label>
      </div>
      <div className="action-row">
        <button className="button" disabled={busy || !tags.length}>
          {busy ? 'Creating…' : 'Create draft'}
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

function CourseEditor({
  course,
  draft,
  dispatch,
  tags,
  token,
  onReload,
  setMessage,
  setError,
}: {
  course: Course;
  draft: CourseDraft;
  dispatch: React.Dispatch<DraftAction>;
  tags: Tag[];
  token: string | null;
  onReload: () => Promise<unknown>;
  setMessage: (value: string) => void;
  setError: (value: string) => void;
}) {
  const [busy, setBusy] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const [curriculumRemoval, setCurriculumRemoval] = useState<{
    moduleKey: string;
    lessonKey?: string;
    title: string;
  } | null>(null);
  const queryClient = useQueryClient();
  const [uploadProgress, setUploadProgress] = useState(0);
  const [videoToRemove, setVideoToRemove] = useState<DraftLesson | null>(null);
  const [removalError, setRemovalError] = useState('');
  const payload = () => ({
    ...draft,
    modules: draft.modules.map((module) => ({
      ...(module._id ? { _id: module._id } : {}),
      title: module.title,
      lessons: module.lessons.map((lesson) => ({
        ...(lesson._id ? { _id: lesson._id } : {}),
        title: lesson.title,
        description: lesson.description,
        transcript: lesson.transcript,
        durationSeconds: Number(lesson.durationSeconds),
      })),
    })),
  });
  const persist = () =>
    request(`/courses/${course._id}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload()),
    });
  const save = async () => {
    setBusy('save');
    setError('');
    setMessage('');
    try {
      await persist();
      await onReload();
      setMessage(
        course.status === 'published'
          ? 'Course changes submitted for admin review. The course will return to the catalogue after approval.'
          : 'Course changes saved.',
      );
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy('');
    }
  };
  const publish = async () => {
    if (!formRef.current?.reportValidity()) return;
    setBusy('publish');
    setError('');
    setMessage('');
    try {
      await persist();
      await request(`/courses/${course._id}/publish`, token, {
        method: 'POST',
      });
      await onReload();
      setMessage(
        'Course submitted for admin review. It will appear in the catalogue after approval.',
      );
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy('');
    }
  };
  const upload = async (lesson: DraftLesson, file: File) => {
    if (!lesson._id) {
      setError('Save the course once before uploading media for a new lesson.');
      return;
    }
    if (!['video/mp4', 'video/webm'].includes(file.type)) {
      setError('Choose an MP4 or WebM video.');
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError('Lesson videos must not exceed 200 MB.');
      return;
    }
    setBusy(`upload-${lesson._id}`);
    setUploadProgress(0);
    setError('');
    setMessage('');
    try {
      await persist();
      await uploadVideoMultipart({
        courseId: course._id,
        lessonId: lesson._id,
        file,
        token,
        onProgress: setUploadProgress,
      });
      await onReload();
      setMessage(`Uploaded ${file.name}.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy('');
    }
  };

  const removeVideo = async () => {
    if (!videoToRemove?._id || busy) return;
    setBusy(`remove-video-${videoToRemove._id}`);
    setRemovalError('');
    setError('');
    setMessage('');
    try {
      await persist();
      await request(
        `/courses/${course._id}/lessons/${videoToRemove._id}/video`,
        token,
        { method: 'DELETE' },
      );
      const module = draft.modules.find((item) =>
        item.lessons.some((lesson) => lesson.key === videoToRemove.key),
      );
      if (module)
        dispatch({
          type: 'lesson-field',
          moduleKey: module.key,
          lessonKey: videoToRemove.key,
          field: 'storagePath',
          value: '',
        });
      setVideoToRemove(null);
      setMessage('Lesson video removed. You can upload a new video.');
      queryClient.removeQueries({
        queryKey: ['video-url', course._id, videoToRemove._id],
      });
      await Promise.all([
        onReload(),
        queryClient.invalidateQueries({ queryKey: ['learn', course._id] }),
        queryClient.invalidateQueries({ queryKey: ['course', course._id] }),
      ]);
    } catch (caught) {
      setRemovalError(errorText(caught));
      setError(errorText(caught));
    } finally {
      setBusy('');
    }
  };

  return (
    <form
      className="course-editor"
      ref={formRef}
      aria-busy={Boolean(busy)}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset className="course-editor-content" disabled={Boolean(busy)}>
        <div className="editor-toolbar">
          <div>
            <p className="eyebrow">
              {courseStatusLabel[course.status || 'draft']} course
            </p>
            <h2>{course.title}</h2>
          </div>
          <div className="action-row">
            <Link
              className="button ghost small"
              to={`/courses/${course._id}/learn`}
            >
              Preview <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <button
              className="button secondary small"
              type="submit"
              disabled={Boolean(busy)}
            >
              <Save size={16} aria-hidden="true" />{' '}
              {busy === 'save'
                ? 'Saving…'
                : course.status === 'published'
                  ? 'Submit changes'
                  : 'Save'}
            </button>
            <button
              className="button small"
              type="button"
              disabled={
                Boolean(busy) ||
                course.status === 'pending_review' ||
                course.status === 'published'
              }
              onClick={publish}
            >
              <Send size={16} aria-hidden="true" />{' '}
              {busy === 'publish'
                ? 'Submitting…'
                : course.status === 'pending_review'
                  ? 'Awaiting review'
                  : course.status === 'published'
                    ? 'Published'
                    : 'Submit for review'}
            </button>
          </div>
        </div>
        {course.reviewNote &&
          (course.status === 'rejected' || course.status === 'hidden') && (
            <div className="course-review-note" role="status">
              <strong>
                {course.status === 'rejected'
                  ? 'Admin requested changes:'
                  : 'This course was hidden:'}
              </strong>{' '}
              {course.reviewNote}
            </div>
          )}
        <section className="editor-section">
          <h3>Course details</h3>
          <div className="editor-fields">
            <label>
              Title
              <input
                value={draft.title}
                required
                minLength={3}
                maxLength={160}
                onChange={(event) =>
                  dispatch({
                    type: 'field',
                    field: 'title',
                    value: event.target.value,
                  })
                }
              />
            </label>
            <label>
              Summary
              <input
                value={draft.summary}
                required
                minLength={10}
                maxLength={500}
                onChange={(event) =>
                  dispatch({
                    type: 'field',
                    field: 'summary',
                    value: event.target.value,
                  })
                }
              />
            </label>
            <label className="full-field">
              Description
              <textarea
                rows={5}
                required
                minLength={20}
                maxLength={10000}
                value={draft.description}
                onChange={(event) =>
                  dispatch({
                    type: 'field',
                    field: 'description',
                    value: event.target.value,
                  })
                }
              />
            </label>
            <label>
              Level
              <select
                value={draft.difficulty}
                onChange={(event) =>
                  dispatch({
                    type: 'field',
                    field: 'difficulty',
                    value: event.target.value,
                  })
                }
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </label>
            <label>
              Price (USD cents)
              <input
                type="number"
                required
                step="1"
                min="0"
                max="999999"
                value={draft.priceCents}
                onChange={(event) =>
                  dispatch({
                    type: 'field',
                    field: 'priceCents',
                    value: Number(event.target.value),
                  })
                }
              />
            </label>
          </div>
          <fieldset>
            <legend>Topics</legend>
            <p className="field-hint">
              Choose the subjects that best describe this course.
            </p>
            <div className="studio-topic-grid">
              {tags.map((tag) => (
                <label
                  key={tag._id}
                  className={
                    draft.tagIds.includes(tag._id)
                      ? 'studio-topic-option selected'
                      : 'studio-topic-option'
                  }
                >
                  <input
                    type="checkbox"
                    checked={draft.tagIds.includes(tag._id)}
                    onChange={() =>
                      dispatch({
                        type: 'tags',
                        value: draft.tagIds.includes(tag._id)
                          ? draft.tagIds.filter((id) => id !== tag._id)
                          : [...draft.tagIds, tag._id],
                      })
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
        </section>
        <section className="editor-section">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">Curriculum</p>
              <h3>Modules and lessons</h3>
            </div>
            <button
              className="button secondary small"
              type="button"
              onClick={() => dispatch({ type: 'add-module' })}
            >
              <Plus size={16} aria-hidden="true" /> Add module
            </button>
          </div>
          {draft.modules.map((module, moduleIndex) => (
            <article className="module-editor" key={module.key}>
              <div className="module-heading">
                <label>
                  <span>Module {moduleIndex + 1}</span>
                  <input
                    value={module.title}
                    required
                    maxLength={160}
                    onChange={(event) =>
                      dispatch({
                        type: 'module-title',
                        moduleKey: module.key,
                        value: event.target.value,
                      })
                    }
                  />
                </label>
                <button
                  className="icon-button danger-icon"
                  type="button"
                  aria-label={`Remove module ${module.title}`}
                  onClick={() =>
                    setCurriculumRemoval({
                      moduleKey: module.key,
                      title: module.title,
                    })
                  }
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
              <div className="lesson-editor-list">
                {module.lessons.map((lesson, lessonIndex) => (
                  <article className="lesson-editor" key={lesson.key}>
                    <div className="lesson-editor-heading">
                      <span>
                        <FileVideo aria-hidden="true" />
                        <strong>Lesson {lessonIndex + 1}</strong>
                        {lesson.storagePath && <small>Video ready</small>}
                      </span>
                      <button
                        className="icon-button danger-icon"
                        type="button"
                        aria-label={`Remove lesson ${lesson.title}`}
                        onClick={() =>
                          setCurriculumRemoval({
                            moduleKey: module.key,
                            lessonKey: lesson.key,
                            title: lesson.title,
                          })
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                    <div className="editor-fields">
                      <label>
                        Lesson title
                        <input
                          value={lesson.title}
                          required
                          maxLength={160}
                          onChange={(event) =>
                            dispatch({
                              type: 'lesson-field',
                              moduleKey: module.key,
                              lessonKey: lesson.key,
                              field: 'title',
                              value: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Duration (seconds)
                        <input
                          type="number"
                          min="0"
                          max="86400"
                          step="1"
                          required
                          value={lesson.durationSeconds}
                          onChange={(event) =>
                            dispatch({
                              type: 'lesson-field',
                              moduleKey: module.key,
                              lessonKey: lesson.key,
                              field: 'durationSeconds',
                              value: Number(event.target.value),
                            })
                          }
                        />
                      </label>
                      <label className="full-field">
                        Description
                        <textarea
                          rows={3}
                          maxLength={2000}
                          value={lesson.description}
                          onChange={(event) =>
                            dispatch({
                              type: 'lesson-field',
                              moduleKey: module.key,
                              lessonKey: lesson.key,
                              field: 'description',
                              value: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="full-field">
                        Transcript
                        <textarea
                          rows={6}
                          maxLength={30000}
                          value={lesson.transcript}
                          onChange={(event) =>
                            dispatch({
                              type: 'lesson-field',
                              moduleKey: module.key,
                              lessonKey: lesson.key,
                              field: 'transcript',
                              value: event.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <label className="upload-control">
                      <Upload size={18} aria-hidden="true" />
                      <span>
                        <strong>
                          {busy === `upload-${lesson._id}`
                            ? 'Uploading…'
                            : lesson.storagePath
                              ? 'Replace lesson video'
                              : 'Upload lesson video'}
                        </strong>
                        <small>MP4 or WebM, maximum 200 MB</small>
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        disabled={Boolean(busy) || !lesson._id}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) upload(lesson, file);
                          event.target.value = '';
                        }}
                      />
                      {busy === `upload-${lesson._id}` && (
                        <span
                          className="upload-progress"
                          role="status"
                          aria-live="polite"
                        >
                          <progress
                            value={uploadProgress}
                            max="100"
                            aria-label={`Uploading ${fileLabel(uploadProgress)}`}
                          />
                          <small>{uploadProgress}% uploaded</small>
                        </span>
                      )}
                    </label>
                    {lesson.storagePath && (
                      <div className="action-row lesson-video-actions">
                        <button
                          className="button danger small"
                          type="button"
                          disabled={Boolean(busy) || !lesson._id}
                          aria-label={`Remove video from ${lesson.title}`}
                          onClick={() => {
                            setRemovalError('');
                            setVideoToRemove(lesson);
                          }}
                        >
                          <Trash2 size={17} aria-hidden="true" />
                          {busy === `remove-video-${lesson._id}`
                            ? 'Removing…'
                            : 'Remove lesson video'}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                <button
                  className="add-lesson-button"
                  type="button"
                  onClick={() =>
                    dispatch({ type: 'add-lesson', moduleKey: module.key })
                  }
                >
                  <Plus size={17} aria-hidden="true" /> Add lesson
                </button>
              </div>
            </article>
          ))}
          {!draft.modules.length && (
            <EmptyState icon={<BookOpen />} title="Start the curriculum">
              Add a module, then break it into focused lessons.
            </EmptyState>
          )}
        </section>
      </fieldset>
      <Modal
        open={Boolean(curriculumRemoval)}
        title={
          curriculumRemoval?.lessonKey ? 'Remove lesson?' : 'Remove module?'
        }
        onClose={() => setCurriculumRemoval(null)}
      >
        <p>
          Remove “{curriculumRemoval?.title}”
          {curriculumRemoval?.lessonKey ? '' : ' and all its lessons'} from the
          curriculum? Saving or uploading afterwards permanently removes the
          affected lesson videos and learning progress.
        </p>
        <div className="action-row modal-actions">
          <button
            className="button secondary"
            type="button"
            onClick={() => setCurriculumRemoval(null)}
          >
            Cancel
          </button>
          <button
            className="button danger"
            type="button"
            onClick={() => {
              if (!curriculumRemoval) return;
              dispatch(
                curriculumRemoval.lessonKey
                  ? {
                      type: 'remove-lesson',
                      moduleKey: curriculumRemoval.moduleKey,
                      lessonKey: curriculumRemoval.lessonKey,
                    }
                  : {
                      type: 'remove-module',
                      moduleKey: curriculumRemoval.moduleKey,
                    },
              );
              setCurriculumRemoval(null);
            }}
          >
            Remove {curriculumRemoval?.lessonKey ? 'lesson' : 'module'}
          </button>
        </div>
      </Modal>
      <Modal
        open={Boolean(videoToRemove)}
        title="Remove lesson video?"
        onClose={() => !busy && setVideoToRemove(null)}
      >
        <div className="modal-form" aria-busy={Boolean(busy)}>
          <p>
            The video for “{videoToRemove?.title}” will be permanently deleted
            from storage. The lesson, transcript and learning progress will be
            kept. Your current course edits will be saved before removal.
          </p>
          {removalError && (
            <p className="error-message" role="alert">
              {removalError}
            </p>
          )}
          <div className="action-row">
            <button
              className="button secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => setVideoToRemove(null)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              type="button"
              disabled={Boolean(busy)}
              onClick={removeVideo}
            >
              {busy ? 'Removing…' : 'Remove video'}
            </button>
          </div>
        </div>
      </Modal>
    </form>
  );
}

const fileLabel = (progress: number) => `${progress} percent`;
