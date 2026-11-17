import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpenCheck,
  CheckCircle2,
  EyeOff,
  ReceiptText,
  Search,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { request } from '../../../api';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../../components/ui/Feedback';
import { Modal } from '../../../components/ui/Modal';
import type { Course, CourseStatus } from '../../../types/models';
import { errorText, formatPrice, formatVnd } from '../../../utils/format';

type CourseStatusFilter = '' | CourseStatus;
type ModerationAction = 'reject' | 'hide';
type ManagedCourse = Course & {
  platformFeePercent: number;
  platformFeeVnd: number;
  accessRevoked?: boolean;
};
type ManagedCoursesResponse = {
  items: ManagedCourse[];
  totalPlatformFeeVnd: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};
type Confirmation = { course: Course; action: ModerationAction };

const statusLabels: Record<CourseStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  rejected: 'Rejected',
  hidden: 'Hidden',
};
const reviewDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function CourseManagement({ token }: { token: string | null }) {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedCourseId = searchParams.get('course') || '';
  const [status, setStatus] = useState<CourseStatusFilter>(
    linkedCourseId ? '' : 'pending_review',
  );
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [note, setNote] = useState('');
  const [revokeAccess, setRevokeAccess] = useState(false);
  const [feeCourse, setFeeCourse] = useState<ManagedCourse | null>(null);
  const [feePercent, setFeePercent] = useState(10);

  useEffect(() => {
    if (linkedCourseId) {
      setStatus('');
      setPage(1);
    }
  }, [linkedCourseId]);

  const coursesQuery = useQuery({
    queryKey: ['admin-courses', status, search, page, linkedCourseId],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '8',
      });
      if (status) params.set('status', status);
      if (search) params.set('q', search);
      if (linkedCourseId) params.set('courseId', linkedCourseId);
      return request<ManagedCoursesResponse>(`/admin/courses?${params}`, token);
    },
    enabled: Boolean(token),
  });

  const moderate = async (
    course: Course,
    action: 'approve' | ModerationAction,
    reason?: string,
    revoke = false,
  ) => {
    setBusy(course._id);
    setMessage('');
    setActionError('');
    try {
      await request(`/admin/courses/${course._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          note: reason,
          ...(action === 'hide' ? { revokeAccess: revoke } : {}),
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      setMessage(
        action === 'approve'
          ? `${course.title} is now available in the catalogue.`
          : action === 'reject'
            ? `${course.title} was returned to the tutor.`
            : revoke
              ? `${course.title} was hidden and enrolled learners lost access.`
              : `${course.title} was hidden from the catalogue.`,
      );
      setConfirmation(null);
      setNote('');
    } catch (caught) {
      setActionError(errorText(caught));
    } finally {
      setBusy('');
    }
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearch(searchDraft.trim());
    setPage(1);
  };
  const submitConfirmation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (confirmation)
      void moderate(
        confirmation.course,
        confirmation.action,
        note,
        revokeAccess,
      );
  };

  const savePlatformFee = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!feeCourse) return;
    setBusy(feeCourse._id);
    setMessage('');
    setActionError('');
    try {
      await request(`/admin/courses/${feeCourse._id}/platform-fee`, token, {
        method: 'PATCH',
        body: JSON.stringify({ platformFeePercent: feePercent }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-courses'] });
      setFeeCourse(null);
      setMessage(`Platform fee updated for ${feeCourse.title}.`);
    } catch (caught) {
      setActionError(errorText(caught));
    } finally {
      setBusy('');
    }
  };

  const data = coursesQuery.data;
  const courses = data?.items ?? [];
  const pagination = data?.pagination;

  return (
    <section className="content-section course-management">
      <Toast
        message={message}
        tone="success"
        onDismiss={() => setMessage('')}
      />
      <Toast
        message={confirmation || feeCourse ? '' : actionError}
        tone="error"
        onDismiss={() => setActionError('')}
      />

      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Catalogue governance</p>
          <h2>Course management</h2>
          <p>
            Review tutor submissions before publication and remove courses that
            should no longer appear in the catalogue.
          </p>
        </div>
        {pagination && (
          <span className="directory-count" aria-live="polite">
            {pagination.total} {pagination.total === 1 ? 'course' : 'courses'}
          </span>
        )}
      </div>

      {data && (
        <section
          className="revenue-summary"
          aria-labelledby="admin-platform-fees-title"
        >
          <ReceiptText aria-hidden="true" />
          <div>
            <h3 id="admin-platform-fees-title">Total platform fees</h3>
            <p>Fees from confirmed sales across all courses.</p>
          </div>
          <strong>{formatVnd(data.totalPlatformFeeVnd)}</strong>
        </section>
      )}

      <div className="admin-course-filters">
        <form
          className="user-search-form"
          role="search"
          onSubmit={submitSearch}
        >
          <label htmlFor="admin-course-search">Search courses or tutors</label>
          <div>
            <Search size={18} aria-hidden="true" />
            <input
              id="admin-course-search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Course, tutor name or email"
              maxLength={160}
              disabled={Boolean(linkedCourseId)}
            />
          </div>
          <button
            className="button small secondary"
            type="submit"
            disabled={Boolean(linkedCourseId)}
          >
            Search
          </button>
          {(search || linkedCourseId) && (
            <button
              className="button small ghost"
              type="button"
              onClick={() => {
                setSearchDraft('');
                setSearch('');
                setSearchParams({}, { replace: true });
                setStatus('pending_review');
                setPage(1);
              }}
            >
              Show queue
            </button>
          )}
        </form>

        <label>
          Review status
          <select
            value={status}
            disabled={Boolean(linkedCourseId)}
            onChange={(event) => {
              setStatus(event.target.value as CourseStatusFilter);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="pending_review">Pending review</option>
            <option value="published">Published</option>
            <option value="rejected">Rejected</option>
            <option value="hidden">Hidden</option>
            <option value="draft">Draft</option>
          </select>
        </label>
      </div>

      {coursesQuery.error && <Alert>{errorText(coursesQuery.error)}</Alert>}
      {coursesQuery.error ? null : coursesQuery.isLoading ? (
        <Loading />
      ) : courses.length ? (
        <>
          <div
            className="admin-course-list"
            aria-busy={coursesQuery.isFetching}
          >
            {courses.map((course) => {
              const courseStatus = course.status || 'draft';
              const lessons =
                course.modules?.flatMap((module) => module.lessons).length || 0;
              return (
                <article className="admin-course-card" key={course._id}>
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
                        {course.tutorId.email
                          ? ` · ${course.tutorId.email}`
                          : ''}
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

                  <dl
                    className="admin-course-financials"
                    aria-label="Course finances"
                  >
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
                      <strong>Latest moderation note:</strong>{' '}
                      {course.reviewNote}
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
                      onClick={() => {
                        setActionError('');
                        setFeePercent(course.platformFeePercent);
                        setFeeCourse(course);
                      }}
                    >
                      Edit platform fee
                    </button>
                    {courseStatus === 'pending_review' && (
                      <>
                        <button
                          className="button small"
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => void moderate(course, 'approve')}
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                          {busy === course._id ? 'Working…' : 'Approve'}
                        </button>
                        <button
                          className="button small secondary"
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => {
                            setActionError('');
                            setNote('');
                            setConfirmation({ course, action: 'reject' });
                          }}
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
                        onClick={() => {
                          setActionError('');
                          setNote('');
                          setRevokeAccess(false);
                          setConfirmation({ course, action: 'hide' });
                        }}
                      >
                        <EyeOff size={16} aria-hidden="true" /> Hide course
                      </button>
                    )}
                    {courseStatus === 'hidden' && !course.accessRevoked && (
                      <button
                        className="button small danger"
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          setActionError('');
                          setNote('');
                          setRevokeAccess(true);
                          setConfirmation({ course, action: 'hide' });
                        }}
                      >
                        <XCircle size={16} aria-hidden="true" /> Revoke learner
                        access
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <nav className="pagination" aria-label="Course management pages">
              <button
                className="button small secondary"
                type="button"
                disabled={page <= 1 || coursesQuery.isFetching}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                className="button small secondary"
                type="button"
                disabled={
                  page >= pagination.totalPages || coursesQuery.isFetching
                }
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      ) : (
        <EmptyState icon={<BookOpenCheck />} title="No courses found">
          {status === 'pending_review'
            ? 'There are no courses waiting for review.'
            : 'Try changing the course filters.'}
        </EmptyState>
      )}

      <Modal
        open={Boolean(confirmation)}
        title={
          confirmation?.action === 'reject'
            ? 'Reject course?'
            : confirmation?.course.status === 'hidden'
              ? 'Revoke learner access?'
              : 'Hide course?'
        }
        onClose={() => !busy && setConfirmation(null)}
      >
        {confirmation && (
          <form
            className="course-moderation-form"
            onSubmit={submitConfirmation}
          >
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
                onClick={() => setConfirmation(null)}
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

      <Modal
        open={Boolean(feeCourse)}
        title="Edit platform fee"
        onClose={() => !busy && setFeeCourse(null)}
      >
        {feeCourse && (
          <form
            className="course-moderation-form"
            onSubmit={(event) => void savePlatformFee(event)}
          >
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
                onClick={() => setFeeCourse(null)}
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
    </section>
  );
}
