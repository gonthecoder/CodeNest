import { CheckCircle2, EyeOff, XCircle } from 'lucide-react';
import { type FormEvent } from 'react';
import { Alert } from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import { formatPrice, formatVnd } from '../../../utils/format';

import {
  reviewDate,
  statusLabels,
  type Confirmation,
  type ManagedCourse,
  type ModerationAction,
} from './course-management.shared';

export function CourseRow({
  course,
  busy,
  onApprove,
  onModerate,
  onEditFee,
}: {
  course: ManagedCourse;
  busy: string;
  onApprove: () => void;
  onModerate: (action: ModerationAction, revoke?: boolean) => void;
  onEditFee: () => void;
}) {
  const courseStatus = course.status || 'draft';
  const lessons =
    course.modules?.flatMap((module) => module.lessons).length || 0;
  return (
    <article className="admin-course-card">
      <div className="admin-course-card-heading">
        <div>
          <span className={`status-pill course-${courseStatus}`}>
            {statusLabels[courseStatus]}
          </span>
          {course.accessRevoked && (
            <span className="status-pill course-rejected">
              Learner access revoked
            </span>
          )}
          <h3>{course.title}</h3>
          <p>
            By {course.tutorId.displayName}
            {course.tutorId.email ? ` · ${course.tutorId.email}` : ''}
          </p>
        </div>
        <div className="admin-course-facts">
          <span>
            {lessons} {lessons === 1 ? 'lesson' : 'lessons'}
          </span>
          <span>
            {course.submittedAt
              ? `Submitted ${reviewDate.format(new Date(course.submittedAt))}`
              : 'Not submitted'}
          </span>
        </div>
      </div>

      <dl className="admin-course-financials" aria-label="Course finances">
        <div>
          <dt>Course price</dt>
          <dd>{formatPrice(course.priceVnd)}</dd>
        </div>
        <div>
          <dt>Platform fee rate</dt>
          <dd>{course.platformFeePercent}%</dd>
        </div>
        <div>
          <dt>Fees collected</dt>
          <dd>{formatVnd(course.platformFeeVnd)}</dd>
        </div>
      </dl>

      <p className="admin-course-summary">{course.summary}</p>
      <div className="admin-course-tags">
        {course.tagIds.map((tag) => (
          <span className="tag" key={tag._id}>
            {tag.name}
          </span>
        ))}
      </div>

      {course.reviewNote && (
        <p className="course-review-note">
          <strong>Latest moderation note:</strong> {course.reviewNote}
        </p>
      )}

      <details className="admin-course-details">
        <summary>Review course content</summary>
        <p>{course.description}</p>
        {(course.modules || []).map((module) => (
          <div key={module._id}>
            <strong>{module.title}</strong>
            <ul>
              {module.lessons.map((lesson) => (
                <li key={lesson._id}>{lesson.title}</li>
              ))}
            </ul>
          </div>
        ))}
      </details>

      <div className="user-management-actions">
        <button
          className="button small secondary"
          type="button"
          disabled={Boolean(busy)}
          onClick={onEditFee}
        >
          Edit platform fee
        </button>
        {courseStatus === 'pending_review' && (
          <>
            <button
              className="button small"
              type="button"
              disabled={Boolean(busy)}
              onClick={onApprove}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              {busy === course._id ? 'Working…' : 'Approve'}
            </button>
            <button
              className="button small secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => onModerate('reject')}
            >
              <XCircle size={16} aria-hidden="true" /> Reject
            </button>
          </>
        )}
        {courseStatus === 'published' && (
          <button
            className="button small danger"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => onModerate('hide')}
          >
            <EyeOff size={16} aria-hidden="true" /> Hide course
          </button>
        )}
        {courseStatus === 'hidden' && !course.accessRevoked && (
          <button
            className="button small danger"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => onModerate('hide', true)}
          >
            <XCircle size={16} aria-hidden="true" /> Revoke learner access
          </button>
        )}
      </div>
    </article>
  );
}

export function ModerationDialog({
  confirmation,
  busy,
  note,
  setNote,
  revokeAccess,
  setRevokeAccess,
  actionError,
  onClose,
  onSubmit,
}: {
  confirmation: Confirmation | null;
  busy: string;
  note: string;
  setNote: (value: string) => void;
  revokeAccess: boolean;
  setRevokeAccess: (value: boolean) => void;
  actionError: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal
      open={Boolean(confirmation)}
      title={
        confirmation?.action === 'reject'
          ? 'Reject course?'
          : confirmation?.course.status === 'hidden'
            ? 'Revoke learner access?'
            : 'Hide course?'
      }
      onClose={() => !busy && onClose()}
    >
      {confirmation && (
        <form className="course-moderation-form" onSubmit={onSubmit}>
          <p>
            {confirmation.action === 'reject'
              ? `Return ${confirmation.course.title} to its tutor for changes.`
              : confirmation.course.status === 'hidden'
                ? `Learners who already enrolled in ${confirmation.course.title} will no longer be able to open it.`
                : `Remove ${confirmation.course.title} from the public catalogue.`}
          </p>
          {confirmation.action === 'hide' &&
            confirmation.course.status !== 'hidden' && (
              <label>
                <input
                  type="checkbox"
                  checked={revokeAccess}
                  onChange={(event) => setRevokeAccess(event.target.checked)}
                />{' '}
                Also end access for learners who already enrolled
              </label>
            )}
          {actionError && <Alert>{actionError}</Alert>}
          <label>
            Reason
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              minLength={3}
              maxLength={500}
              rows={4}
              required
            />
          </label>
          <div className="action-row modal-actions">
            <button
              className="button small secondary"
              type="button"
              onClick={onClose}
              disabled={Boolean(busy)}
            >
              Cancel
            </button>
            <button className="button small danger" disabled={Boolean(busy)}>
              {busy
                ? 'Working…'
                : confirmation.action === 'reject'
                  ? 'Reject course'
                  : confirmation.course.status === 'hidden'
                    ? 'Revoke access'
                    : 'Hide course'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function PlatformFeeDialog({
  feeCourse,
  busy,
  feePercent,
  setFeePercent,
  actionError,
  onClose,
  onSubmit,
}: {
  feeCourse: ManagedCourse | null;
  busy: string;
  feePercent: number;
  setFeePercent: (value: number) => void;
  actionError: string;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Modal
      open={Boolean(feeCourse)}
      title="Edit platform fee"
      onClose={() => !busy && onClose()}
    >
      {feeCourse && (
        <form className="course-moderation-form" onSubmit={onSubmit}>
          <p>The new rate applies to new orders for {feeCourse.title}.</p>
          {actionError && <Alert>{actionError}</Alert>}
          <label>
            Platform fee
            <select
              value={feePercent}
              disabled={Boolean(busy)}
              onChange={(event) => setFeePercent(Number(event.target.value))}
            >
              {[5, 6, 7, 8, 9, 10].map((percent) => (
                <option key={percent} value={percent}>
                  {percent}%
                </option>
              ))}
            </select>
          </label>
          <div className="action-row modal-actions">
            <button
              className="button small secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={onClose}
            >
              Cancel
            </button>
            <button className="button small" disabled={Boolean(busy)}>
              {busy ? 'Saving…' : 'Save fee'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
