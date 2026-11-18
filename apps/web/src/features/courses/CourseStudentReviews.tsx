import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { Star, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Alert, Toast } from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import type {
  CourseStudentReview,
  MyStudentReview,
  StudentReviewPage,
} from '../../types/models';
import { errorText, formatDateTime } from '../../utils/format';
import { CourseRating } from './CourseRating';

type ReviewInput = { rating: number; comment: string };
type ReviewSort = 'newest' | 'highest' | 'lowest';

export function CourseStudentReviews({ courseId }: { courseId: string }) {
  const { token, user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<ReviewSort>('newest');
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const reviews = useQuery({
    queryKey: ['student-reviews', courseId, sort, page],
    queryFn: () =>
      request<StudentReviewPage>(
        `/courses/${courseId}/student-reviews?page=${page}&limit=10&sort=${sort}`,
      ),
    placeholderData: keepPreviousData,
  });
  const mine = useQuery({
    queryKey: ['my-student-review', courseId, user?.id],
    queryFn: () =>
      request<MyStudentReview>(
        `/courses/${courseId}/student-reviews/me`,
        token,
      ),
    enabled: Boolean(token && user),
  });
  const ownReview = mine.data?.review;
  const refresh = async () => {
    setPage(1);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['student-reviews', courseId],
      }),
      queryClient.invalidateQueries({
        queryKey: ['my-student-review', courseId],
      }),
      queryClient.invalidateQueries({ queryKey: ['course', courseId] }),
      queryClient.invalidateQueries({ queryKey: ['courses'] }),
      queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
    ]);
  };
  const save = useMutation({
    mutationFn: (input: ReviewInput) =>
      request(
        `/courses/${courseId}/student-reviews${ownReview ? '/me' : ''}`,
        token,
        {
          method: ownReview ? 'PATCH' : 'POST',
          body: JSON.stringify(input),
        },
      ),
    onSuccess: async () => {
      await refresh();
      setEditing(false);
      setMessage('Your review was saved.');
      heading.current?.focus();
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      request(`/courses/${courseId}/student-reviews/me`, token, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      await refresh();
      setConfirmDelete(false);
      setEditing(false);
      setMessage('Your review was deleted.');
    },
  });
  useEffect(() => {
    if (remove.isSuccess && !confirmDelete) heading.current?.focus();
  }, [remove.isSuccess, confirmDelete]);

  return (
    <section
      id="student-reviews"
      className="content-section student-reviews"
      aria-labelledby="student-reviews-title"
    >
      <div className="section-heading student-review-heading">
        <div>
          <h2 id="student-reviews-title" tabIndex={-1} ref={heading}>
            Student Ratings &amp; Reviews
          </h2>
          {reviews.data && (
            <CourseRating
              averageRating={reviews.data.averageRating}
              reviewCount={reviews.data.reviewCount}
            />
          )}
        </div>
        <label className="student-review-sort">
          Sort reviews
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as ReviewSort);
              setPage(1);
            }}
          >
            <option value="newest">Newest</option>
            <option value="highest">Highest rating</option>
            <option value="lowest">Lowest rating</option>
          </select>
        </label>
      </div>
      <Toast
        message={message}
        tone="success"
        onDismiss={() => setMessage('')}
      />

      <div className="student-review-own">
        <OwnReviewPanel
          authLoading={authLoading}
          signedIn={Boolean(user)}
          mine={mine}
          editing={editing}
          setEditing={setEditing}
          save={save}
          onDelete={() => {
            remove.reset();
            setConfirmDelete(true);
          }}
        />
      </div>

      <div aria-busy={reviews.isFetching}>
        {reviews.isFetching && <p role="status">Loading reviews…</p>}
        {reviews.error && (
          <>
            <Alert>{errorText(reviews.error)}</Alert>
            <button
              className="button secondary"
              onClick={() => void reviews.refetch()}
            >
              Retry reviews
            </button>
          </>
        )}
        {reviews.data && (
          <>
            {reviews.data.total === 0 ? (
              <p className="empty-state">
                No student ratings yet.
                {mine.data?.eligible && !ownReview
                  ? ' Be the first learner to share feedback.'
                  : ''}
              </p>
            ) : (
              <div className="student-review-list">
                {reviews.data.items.map((review) => (
                  <article className="student-review-card" key={review.id}>
                    <div className="student-review-author">
                      {review.author.avatarUrl ? (
                        <img
                          src={review.author.avatarUrl}
                          alt=""
                          width={44}
                          height={44}
                          loading="lazy"
                        />
                      ) : (
                        <span
                          className="student-review-avatar"
                          aria-hidden="true"
                        >
                          <UserRound size={22} />
                        </span>
                      )}
                      {review.author.id ? (
                        <Link
                          className="inline-link"
                          to={`/users/${review.author.id}`}
                        >
                          {review.author.displayName}
                        </Link>
                      ) : (
                        <strong>{review.author.displayName}</strong>
                      )}
                    </div>
                    <ReviewContent review={review} />
                  </article>
                ))}
                {reviews.data.items.length === 0 && (
                  <p>
                    No reviews on this page. Choose Previous to return to
                    earlier reviews.
                  </p>
                )}
              </div>
            )}
            {reviews.data.pageCount > 1 && (
              <nav className="pagination" aria-label="Student review pages">
                <button
                  className="button secondary"
                  disabled={page <= 1 || reviews.isFetching}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <span aria-live="polite">
                  Page {reviews.data.page} of {reviews.data.pageCount}
                </span>
                <button
                  className="button secondary"
                  disabled={
                    page >= reviews.data.pageCount || reviews.isFetching
                  }
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </div>

      <Modal
        open={confirmDelete}
        title="Delete your review?"
        onClose={() => {
          if (!remove.isPending) setConfirmDelete(false);
        }}
      >
        <p>This will remove your rating and comment from this course.</p>
        {remove.error && <Alert>{errorText(remove.error)}</Alert>}
        <div className="action-row">
          <button
            className="button secondary"
            disabled={remove.isPending}
            onClick={() => setConfirmDelete(false)}
          >
            Cancel
          </button>
          <button
            className="button danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? 'Deleting…' : 'Delete review'}
          </button>
        </div>
      </Modal>
    </section>
  );
}

function ReviewContent({
  review,
}: {
  review: Pick<
    CourseStudentReview,
    'rating' | 'comment' | 'createdAt' | 'updatedAt'
  >;
}) {
  const edited = review.updatedAt !== review.createdAt;
  return (
    <>
      <p className="student-review-stars">
        <span aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <Star
              key={index}
              size={18}
              fill={index < review.rating ? 'currentColor' : 'none'}
            />
          ))}
        </span>
        <span>{review.rating} out of 5 stars</span>
      </p>
      {review.comment && (
        <p className="student-review-comment">{review.comment}</p>
      )}
      <p className="muted student-review-date">
        <time dateTime={review.createdAt}>
          {formatDateTime(review.createdAt)}
        </time>
        {edited && ' · Edited'}
      </p>
    </>
  );
}

function StudentReviewForm({
  review,
  pending,
  error,
  onSave,
  onCancel,
}: {
  review?: CourseStudentReview;
  pending: boolean;
  error: unknown;
  onSave: (input: ReviewInput) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [rating, setRating] = useState(review?.rating || 0);
  const [comment, setComment] = useState(review?.comment || '');
  const [validation, setValidation] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = comment.trim();
    if (!rating) {
      setValidation('Choose a rating from 1 to 5 stars.');
      return;
    }
    if (text && ([...text].length < 10 || [...text].length > 2000)) {
      setValidation(
        'Your review must be empty or between 10 and 2,000 characters.',
      );
      return;
    }
    setValidation('');
    onSave({ rating, comment: text });
  };
  return (
    <form
      className="student-review-form"
      noValidate
      onSubmit={submit}
      aria-busy={pending}
    >
      <h3>{review ? 'Edit your review' : 'Rate this course'}</h3>
      <fieldset
        disabled={pending}
        className="student-rating-input"
        aria-describedby={`${id}-help`}
      >
        <legend>Your rating</legend>
        <div>
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={value <= rating ? 'selected' : ''}>
              <input
                className="visually-hidden"
                type="radio"
                name={`${id}-rating`}
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
              />
              <Star
                aria-hidden="true"
                size={26}
                fill={value <= rating ? 'currentColor' : 'none'}
              />
              <span className="visually-hidden">
                {value} {value === 1 ? 'star' : 'stars'}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label htmlFor={`${id}-comment`}>Your review (optional)</label>
      <textarea
        id={`${id}-comment`}
        rows={4}
        value={comment}
        disabled={pending}
        onChange={(event) => setComment(event.target.value)}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="muted">
        Choose 1–5 stars. If you add a comment, use 10–2,000 characters.{' '}
        {[...comment.trim()].length}/2,000
      </p>
      {validation && <Alert>{validation}</Alert>}
      {Boolean(error) && <Alert>{errorText(error)}</Alert>}
      <div className="action-row">
        <button className="button" disabled={pending}>
          {pending ? 'Saving…' : review ? 'Save review' : 'Submit review'}
        </button>
        {onCancel && (
          <button
            className="button secondary"
            type="button"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** The signed-in learner's own review: sign-in prompt, loading, error, review, form or reason. */
function OwnReviewPanel({
  authLoading,
  signedIn,
  mine,
  editing,
  setEditing,
  save,
  onDelete,
}: {
  authLoading: boolean;
  signedIn: boolean;
  mine: UseQueryResult<MyStudentReview>;
  editing: boolean;
  setEditing: (value: boolean) => void;
  save: UseMutationResult<unknown, Error, ReviewInput>;
  onDelete: () => void;
}) {
  const ownReview = mine.data?.review;
  if (authLoading) return <p role="status">Checking your account…</p>;
  if (!signedIn)
    return (
      <p>
        <Link className="inline-link" to="/login">
          Sign in
        </Link>{' '}
        to check your review eligibility. Enrol and start learning to rate this
        course.
      </p>
    );
  if (mine.isPending) return <p role="status">Checking your review…</p>;
  if (mine.error)
    return (
      <>
        <Alert>{errorText(mine.error)}</Alert>
        <button
          className="button secondary"
          onClick={() => void mine.refetch()}
        >
          Retry your review
        </button>
      </>
    );
  if (ownReview && !editing)
    return (
      <>
        <h3>Your review</h3>
        <ReviewContent review={ownReview} />
        <div className="action-row">
          <button
            className="button secondary"
            onClick={() => {
              save.reset();
              setEditing(true);
            }}
          >
            Edit your review
          </button>
          <button className="button danger" onClick={onDelete}>
            Delete your review
          </button>
        </div>
      </>
    );
  if (mine.data?.eligible || ownReview)
    return (
      <StudentReviewForm
        key={ownReview?.id || 'new'}
        review={ownReview || undefined}
        pending={save.isPending}
        error={save.error}
        onSave={(input) => save.mutate(input)}
        onCancel={
          ownReview
            ? () => {
                setEditing(false);
                save.reset();
              }
            : undefined
        }
      />
    );
  return <p className="muted">{mine.data?.reason}</p>;
}
