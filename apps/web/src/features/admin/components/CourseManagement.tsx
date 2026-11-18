import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, ReceiptText, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { request } from '../../../api';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../../components/ui/Feedback';
import type { Course } from '../../../types/models';
import { errorText, formatVnd } from '../../../utils/format';
import {
  moderationMessage,
  type Confirmation,
  type CourseStatusFilter,
  type ManagedCourse,
  type ManagedCoursesResponse,
  type ModerationAction,
} from './course-management.shared';
import {
  CourseRow,
  ModerationDialog,
  PlatformFeeDialog,
} from './CourseManagementParts';
import { useSearchPaging } from './use-search-paging';

export function CourseManagement({ token }: { token: string | null }) {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedCourseId = searchParams.get('course') || '';
  const [status, setStatus] = useState<CourseStatusFilter>(
    linkedCourseId ? '' : 'pending_review',
  );
  const {
    searchDraft,
    setSearchDraft,
    search,
    page,
    setPage,
    submitSearch,
    clearSearch,
  } = useSearchPaging();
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
  }, [linkedCourseId, setPage]);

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
      setMessage(moderationMessage(course.title, action, revoke));
      setConfirmation(null);
      setNote('');
    } catch (caught) {
      setActionError(errorText(caught));
    } finally {
      setBusy('');
    }
  };

  const openModeration = (
    course: Course,
    action: ModerationAction,
    revoke = false,
  ) => {
    setActionError('');
    setNote('');
    setRevokeAccess(revoke);
    setConfirmation({ course, action });
  };
  const openFeeDialog = (course: ManagedCourse) => {
    setActionError('');
    setFeePercent(course.platformFeePercent);
    setFeeCourse(course);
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
                clearSearch();
                setSearchParams({}, { replace: true });
                setStatus('pending_review');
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
            {courses.map((course) => (
              <CourseRow
                key={course._id}
                course={course}
                busy={busy}
                onApprove={() => void moderate(course, 'approve')}
                onModerate={(action, revoke) =>
                  openModeration(course, action, revoke)
                }
                onEditFee={() => openFeeDialog(course)}
              />
            ))}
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

      <ModerationDialog
        confirmation={confirmation}
        busy={busy}
        note={note}
        setNote={setNote}
        revokeAccess={revokeAccess}
        setRevokeAccess={setRevokeAccess}
        actionError={actionError}
        onClose={() => setConfirmation(null)}
        onSubmit={submitConfirmation}
      />

      <PlatformFeeDialog
        feeCourse={feeCourse}
        busy={busy}
        feePercent={feePercent}
        setFeePercent={setFeePercent}
        actionError={actionError}
        onClose={() => setFeeCourse(null)}
        onSubmit={(event) => void savePlatformFee(event)}
      />
    </section>
  );
}
