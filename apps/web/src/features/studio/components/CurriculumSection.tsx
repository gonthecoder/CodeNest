import { BookOpen, Plus, Trash2 } from 'lucide-react';
import type { Dispatch } from 'react';
import { EmptyState } from '../../../components/ui/Feedback';
import type { CourseDraft, DraftAction, DraftLesson } from './course-draft';
import type { CurriculumRemoval } from './CourseEditorDialogs';
import { LessonEditor } from './LessonEditor';

export function CurriculumSection({
  draft,
  dispatch,
  busy,
  uploadProgress,
  upload,
  setCurriculumRemoval,
  setRemovalError,
  setVideoToRemove,
}: {
  draft: CourseDraft;
  dispatch: Dispatch<DraftAction>;
  busy: string;
  uploadProgress: number;
  upload: (lesson: DraftLesson, file: File) => void;
  setCurriculumRemoval: (target: CurriculumRemoval | null) => void;
  setRemovalError: (value: string) => void;
  setVideoToRemove: (lesson: DraftLesson | null) => void;
}) {
  return (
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
  );
}
