import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useEffect, useReducer, useRef, useState, type Dispatch } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../api';
import { EmptyState, Toast } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import type { Course, Tag } from '../../../types/models';
import { errorText, formatPrice } from '../../../utils/format';
import { uploadVideoMultipart } from '../../../utils/multipartUpload';
import { CourseDetailsSection } from './CourseDetailsSection';
import {
  courseStatusLabel,
  fromCourse,
  reducer,
  toCoursePayload,
  type CourseDraft,
  type DraftAction,
  type DraftLesson,
} from './course-draft';
import { CreateCourseForm } from './CreateCourseForm';
import { LessonEditor } from './LessonEditor';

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
          priceVnd: 0,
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
            <span>{formatPrice(course.priceVnd)}</span>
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
  dispatch: Dispatch<DraftAction>;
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
  const persist = () =>
    request(`/courses/${course._id}`, token, {
      method: 'PATCH',
      body: JSON.stringify(toCoursePayload(draft)),
    });
  // One action at a time: `busy` names it so its button can show progress.
  const run = async (action: string, work: () => Promise<string>) => {
    setBusy(action);
    setError('');
    setMessage('');
    try {
      setMessage(await work());
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy('');
    }
  };
  const save = () =>
    run('save', async () => {
      await persist();
      await onReload();
      return course.status === 'published'
        ? 'Course changes submitted for admin review. The course will return to the catalogue after approval.'
        : 'Course changes saved.';
    });
  const publish = () => {
    if (!formRef.current?.reportValidity()) return;
    void run('publish', async () => {
      await persist();
      await request(`/courses/${course._id}/publish`, token, {
        method: 'POST',
      });
      await onReload();
      return 'Course submitted for admin review. It will appear in the catalogue after approval.';
    });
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
    const lessonId = lesson._id;
    setUploadProgress(0);
    await run(`upload-${lessonId}`, async () => {
      await persist();
      await uploadVideoMultipart({
        courseId: course._id,
        lessonId,
        file,
        token,
        onProgress: setUploadProgress,
      });
      await onReload();
      return `Uploaded ${file.name}.`;
    });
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
        <CourseDetailsSection draft={draft} dispatch={dispatch} tags={tags} />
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
                  <LessonEditor
                    key={lesson.key}
                    module={module}
                    lesson={lesson}
                    lessonIndex={lessonIndex}
                    busy={busy}
                    uploadProgress={uploadProgress}
                    dispatch={dispatch}
                    setCurriculumRemoval={setCurriculumRemoval}
                    upload={upload}
                    setRemovalError={setRemovalError}
                    setVideoToRemove={setVideoToRemove}
                  />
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
