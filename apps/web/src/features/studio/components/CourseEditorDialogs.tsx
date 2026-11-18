import type { Dispatch } from 'react';
import { Modal } from '../../../components/ui/Modal';
import type { DraftAction, DraftLesson } from './course-draft';

/** A module (no lessonKey) or a lesson waiting for removal confirmation. */
export type CurriculumRemoval = {
  moduleKey: string;
  lessonKey?: string;
  title: string;
};

export function CurriculumRemovalDialog({
  curriculumRemoval,
  dispatch,
  onClose,
}: {
  curriculumRemoval: CurriculumRemoval | null;
  dispatch: Dispatch<DraftAction>;
  onClose: () => void;
}) {
  return (
    <Modal
      open={Boolean(curriculumRemoval)}
      title={curriculumRemoval?.lessonKey ? 'Remove lesson?' : 'Remove module?'}
      onClose={() => onClose()}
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
          onClick={() => onClose()}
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
            onClose();
          }}
        >
          Remove {curriculumRemoval?.lessonKey ? 'lesson' : 'module'}
        </button>
      </div>
    </Modal>
  );
}

export function VideoRemovalDialog({
  videoToRemove,
  busy,
  removalError,
  onClose,
  onConfirm,
}: {
  videoToRemove: DraftLesson | null;
  busy: string;
  removalError: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={Boolean(videoToRemove)}
      title="Remove lesson video?"
      onClose={() => !busy && onClose()}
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
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="button danger"
            type="button"
            disabled={Boolean(busy)}
            onClick={onConfirm}
          >
            {busy ? 'Removing…' : 'Remove video'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
