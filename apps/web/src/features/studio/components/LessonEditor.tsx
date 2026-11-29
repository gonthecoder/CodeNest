import { FileVideo, Trash2, Upload } from 'lucide-react';
import type { Dispatch } from 'react';
import type { DraftAction, DraftLesson, DraftModule } from './course-draft';

const fileLabel = (progress: number) => `${progress} percent`;

export function LessonEditor({
  module,
  lesson,
  lessonIndex,
  busy,
  uploadProgress,
  dispatch,
  setCurriculumRemoval,
  upload,
  setRemovalError,
  setVideoToRemove,
}: {
  module: DraftModule;
  lesson: DraftLesson;
  lessonIndex: number;
  busy: string;
  uploadProgress: number;
  dispatch: Dispatch<DraftAction>;
  setCurriculumRemoval: (
    target: { moduleKey: string; lessonKey?: string; title: string } | null,
  ) => void;
  upload: (lesson: DraftLesson, file: File) => void;
  setRemovalError: (value: string) => void;
  setVideoToRemove: (lesson: DraftLesson | null) => void;
}) {
  return (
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
          <span className="upload-progress" role="status" aria-live="polite">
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
  );
}
