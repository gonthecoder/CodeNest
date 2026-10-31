import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CourseStudentReview,
  StudentReviewPage,
} from '../../types/models';
import { CourseStudentReviews } from './CourseStudentReviews';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  userId: 'student-1',
  signedIn: true,
}));
vi.mock('../../api', () => ({ request: mocks.request }));
vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: mocks.signedIn ? 'token' : null,
    user: mocks.signedIn ? { id: mocks.userId, role: 'student' } : null,
    loading: false,
  }),
}));

const sample: CourseStudentReview = {
  id: 'review-1',
  rating: 5,
  comment: 'The examples helped me learn.',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};
let own: CourseStudentReview | null;
let eligible: boolean;
let reason: string | null;
let publicReviews: StudentReviewPage;
let failList: boolean;
let failMine: boolean;
let failSave: boolean;
let failDelete: boolean;
let pendingSave: Promise<unknown> | undefined;

function mount(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CourseStudentReviews courseId="course-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

describe('CourseStudentReviews', () => {
  beforeEach(() => {
    own = null;
    eligible = true;
    reason = null;
    mocks.signedIn = true;
    mocks.userId = 'student-1';
    failList = failMine = failSave = failDelete = false;
    pendingSave = undefined;
    publicReviews = {
      items: [],
      averageRating: null,
      reviewCount: 0,
      page: 1,
      limit: 10,
      total: 0,
      pageCount: 1,
    };
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.removeAttribute('open');
    });
    mocks.request.mockReset();
    mocks.request.mockImplementation(
      async (path: string, _token?: string, options?: RequestInit) => {
        if (options?.method === 'POST' || options?.method === 'PATCH') {
          if (failSave) throw new Error('Save failed. Try again.');
          if (pendingSave) return pendingSave;
          own = { ...sample, ...JSON.parse(String(options.body)) };
          publicReviews = {
            ...publicReviews,
            averageRating: own!.rating,
            reviewCount: 1,
            total: 1,
            items: [
              { ...own!, author: { id: mocks.userId, displayName: 'Learner' } },
            ],
          };
          return { ...own };
        }
        if (options?.method === 'DELETE') {
          if (failDelete) throw new Error('Delete failed. Try again.');
          own = null;
          publicReviews = {
            ...publicReviews,
            items: [],
            averageRating: null,
            reviewCount: 0,
            total: 0,
          };
          return { message: 'Your review was deleted.' };
        }
        if (path.endsWith('/me')) {
          if (failMine) throw new Error('Eligibility unavailable.');
          return { review: own ? { ...own } : null, eligible, reason };
        }
        if (failList) throw new Error('Reviews unavailable.');
        const page = Number(
          new URL(path, 'https://example.test').searchParams.get('page'),
        );
        return { ...publicReviews, page };
      },
    );
  });
  afterEach(cleanup);

  it('shows loading before server reviews arrive', async () => {
    mocks.request.mockImplementation(() => new Promise(() => {}));
    mount();
    expect(screen.getByText('Loading reviews…')).toBeInTheDocument();
    expect(screen.getByText('Checking your review…')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit review' }),
    ).not.toBeInTheDocument();
  });
  it('shows a meaningful empty state and the eligible form', async () => {
    mount();
    expect(
      await screen.findByRole('button', { name: 'Submit review' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Be the first learner/)).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByLabelText('Your review (optional)')).toBeInTheDocument();
  });
  it('allows public reading without making a personal request or showing a create form', async () => {
    mocks.signedIn = false;
    mount();
    expect(
      await screen.findByText('No student ratings yet.', {
        selector: '.course-rating',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(
      mocks.request.mock.calls.some(([path]) => String(path).endsWith('/me')),
    ).toBe(false);
    expect(
      screen.queryByRole('button', { name: 'Submit review' }),
    ).not.toBeInTheDocument();
  });
  it.each([
    'Enrol and start learning this course before sharing a review.',
    'Start learning this course before sharing a review.',
    'You cannot review your own course.',
  ])('shows the canonical ineligible state: %s', async (restriction) => {
    eligible = false;
    reason = restriction;
    mount();
    expect(await screen.findByText(restriction)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit review' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Be the first learner/)).not.toBeInTheDocument();
  });
  it('renders server aggregates and review text safely, with author fallback and edited indicator', async () => {
    publicReviews = {
      ...publicReviews,
      averageRating: 4.3,
      reviewCount: 21,
      total: 21,
      pageCount: 3,
      items: [
        {
          ...sample,
          comment: '<img src=x onerror=alert(1)>',
          updatedAt: '2026-10-02T00:00:00.000Z',
          author: { displayName: 'CodeNest learner' },
        },
      ],
    };
    mount();
    expect(await screen.findByText('4.3 / 5 · 21 ratings')).toBeInTheDocument();
    expect(
      screen.getByText('<img src=x onerror=alert(1)>'),
    ).toBeInTheDocument();
    expect(screen.getByText('CodeNest learner')).toBeInTheDocument();
    expect(screen.getByText(/Edited/)).toBeInTheDocument();
    expect(document.querySelector('.student-review-comment img')).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'CodeNest learner' }),
    ).not.toBeInTheDocument();
  });
  it('submits trimmed text and refreshes review, own-review, detail and all catalogue queries', async () => {
    const user = userEvent.setup();
    const { client } = mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await user.click(await screen.findByRole('radio', { name: '5 stars' }));
    await user.type(
      screen.getByLabelText('Your review (optional)'),
      '  The examples helped me learn.  ',
    );
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      await screen.findByRole('button', { name: 'Edit your review' }),
    ).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/student-reviews',
      'token',
      {
        method: 'POST',
        body: JSON.stringify({
          rating: 5,
          comment: 'The examples helped me learn.',
        }),
      },
    );
    for (const queryKey of [
      ['student-reviews', 'course-1'],
      ['my-student-review', 'course-1'],
      ['course', 'course-1'],
      ['courses'],
      ['tutor-analytics'],
    ])
      expect(invalidate).toHaveBeenCalledWith({ queryKey });
    expect(screen.getByText('5.0 / 5 · 1 rating')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit review' }),
    ).not.toBeInTheDocument();
  });
  it('validates a missing rating and short/long comments before sending', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: 'Submit review' }),
    );
    expect(
      await screen.findByText('Choose a rating from 1 to 5 stars.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: '3 stars' }));
    await user.type(screen.getByLabelText('Your review (optional)'), 'short');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      await screen.findByText(
        'Your review must be empty or between 10 and 2,000 characters.',
      ),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your review (optional)'), {
      target: { value: 'x'.repeat(2001) },
    });
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      screen.getByText(
        'Your review must be empty or between 10 and 2,000 characters.',
      ),
    ).toBeInTheDocument();
    expect(
      mocks.request.mock.calls.some(
        ([, , options]) => options?.method === 'POST',
      ),
    ).toBe(false);
  });
  it('allows rating-only submission', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('radio', { name: '4 stars' }));
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      await screen.findByRole('button', { name: 'Edit your review' }),
    ).toBeInTheDocument();
    expect(own?.comment).toBe('');
  });
  it('keeps an existing review editable after progress reset and updates rather than recreating', async () => {
    own = { ...sample };
    eligible = false;
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: 'Edit your review' }),
    );
    expect(screen.getByRole('radio', { name: '5 stars' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '3 stars' }));
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(
      await screen.findByRole('button', { name: 'Edit your review' }),
    ).toBeInTheDocument();
    expect(mocks.request).toHaveBeenCalledWith(
      '/courses/course-1/student-reviews/me',
      'token',
      expect.objectContaining({ method: 'PATCH' }),
    );
    expect(screen.getByText('3.0 / 5 · 1 rating')).toBeInTheDocument();
  });
  it('cancels editing without saving and preserves the previous review', async () => {
    own = { ...sample };
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: 'Edit your review' }),
    );
    await user.clear(screen.getByLabelText('Your review (optional)'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText(sample.comment)).toBeInTheDocument();
    expect(
      mocks.request.mock.calls.some(
        ([, , options]) => options?.method === 'PATCH',
      ),
    ).toBe(false);
  });
  it('requires confirmation before deletion, updates the aggregate and allows recreation', async () => {
    own = { ...sample };
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: 'Delete your review' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Delete your review?' });
    expect(
      within(dialog).getByText(
        'This will remove your rating and comment from this course.',
      ),
    ).toBeInTheDocument();
    expect(
      mocks.request.mock.calls.some(
        ([, , options]) => options?.method === 'DELETE',
      ),
    ).toBe(false);
    await user.click(
      within(dialog).getByRole('button', {
        name: 'Delete review',
      }),
    );
    expect(
      await screen.findByRole('button', { name: 'Submit review' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No student ratings yet.', {
        selector: '.course-rating',
      }),
    ).toBeInTheDocument();
  });
  it('preserves a failed delete for retry', async () => {
    own = { ...sample };
    failDelete = true;
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: 'Delete your review' }),
    );
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Delete review',
      }),
    );
    expect(
      await screen.findByText('Delete failed. Try again.'),
    ).toBeInTheDocument();
    expect(own).not.toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
  it('shows a save failure without discarding input', async () => {
    failSave = true;
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('radio', { name: '5 stars' }));
    await user.type(
      screen.getByLabelText('Your review (optional)'),
      sample.comment,
    );
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      await screen.findByText('Save failed. Try again.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Your review (optional)')).toHaveValue(
      sample.comment,
    );
  });
  it('disables the form and prevents duplicate submits while saving', async () => {
    pendingSave = new Promise(() => {});
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('radio', { name: '5 stars' }));
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(
      await screen.findByRole('button', { name: 'Saving…' }),
    ).toBeDisabled();
    expect(screen.getByRole('radio', { name: '5 stars' })).toBeDisabled();
    expect(screen.getByLabelText('Your review (optional)')).toBeDisabled();
  });
  it('retries public-list and eligibility failures independently', async () => {
    failList = failMine = true;
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText('Reviews unavailable.')).toBeInTheDocument();
    expect(
      await screen.findByText('Eligibility unavailable.'),
    ).toBeInTheDocument();
    failList = failMine = false;
    await user.click(screen.getByRole('button', { name: 'Retry reviews' }));
    await user.click(screen.getByRole('button', { name: 'Retry your review' }));
    expect(
      await screen.findByRole('button', { name: 'Submit review' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByText('Reviews unavailable.'),
      ).not.toBeInTheDocument(),
    );
  });
  it('paginates and resets to page one for highest/lowest sorting', async () => {
    publicReviews = {
      ...publicReviews,
      reviewCount: 21,
      total: 21,
      pageCount: 3,
    };
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Sort reviews'), 'highest');
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/courses/course-1/student-reviews?page=1&limit=10&sort=highest',
      ),
    );
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Sort reviews'), 'lowest');
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/courses/course-1/student-reviews?page=1&limit=10&sort=lowest',
      ),
    );
  });
});
