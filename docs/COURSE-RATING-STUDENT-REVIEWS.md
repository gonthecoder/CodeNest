# Course Rating & Student Reviews

Implemented on `features/rating-review` from `main` at `dd131cc6468475db3c277e17967d6af241885145`. Date: 22 October 2026.

## Audit and decisions confirmed before implementation

The requested plan was read before production changes. Ponytail full was loaded and applied to the repository audit, implementation scope, dependency reuse, validation and review. The user completed Q&A and authorized finishing rating/review before adding permanent account deletion. UI/UX Pro Max was used for radio controls, labels, focus, responsive layout and visual verification; CodeNest's existing components and tokens took precedence.

The audit covered Course, Enrolment, CourseProgress, LessonProgress, public detail/catalogue, My Learning, authentication/RBAC, tutor ownership, admin moderation, pagination/DTO conventions, migrations and existing tests. Existing `Course Review` means tutor submission → admin moderation. The new feature is named `CourseStudentReview` / `StudentReviewsController` / `CourseStudentReviewsService` and does not reuse that moderation workflow.

Confirmed rules:

- An active authenticated account must have a valid enrolment and canonical learning status `IN_PROGRESS` or `COMPLETED` to **create** a review. Opening a lesson can be `IN_PROGRESS` at 0%; percentage alone is not the eligibility rule.
- Student, Tutor and Admin learners follow the same rule, matching existing enrolment/learning access. The course owner cannot self-review.
- One review per user/course. Owners can edit, hard-delete and recreate when still eligible. Admin and tutor course ownership grant no override over another learner's review.
- Rating is a required integer from 1 through 5. Comments are optional, trimmed plain text, empty or 10–2,000 Unicode characters. No rich text, HTML interpretation or new dependency.
- Resetting learning progress preserves existing reviews and does not block the owner's edits/deletion. Creation eligibility is checked again when recreating a deleted review.
- Deactivation preserves review text and its rating. Public identity becomes `CodeNest learner`, with a default icon and no account ID, profile link or avatar URL. Existing JWT guard rejects deactivated accounts for personal reads and writes. Reactivation restores the canonical public identity.
- Missing/deleted users contribute neither public reviews nor ratings. Permanent account deletion and physical cleanup of its related records remain a separate feature.
- Public reads, creation and editing require a published course. The owner can delete their review even while the course is hidden or unavailable.
- Newest is the default. Highest and Lowest were explicitly added during Q&A; ties use newest creation time, then descending review ID.
- Summary and feedback appear on Course Detail; summary also appears on catalogue cards. No new My Learning rating CTA. Its old “Review course” learning action is renamed “Revisit course” to avoid confusion.
- Calculate aggregates on read, round the average once to one decimal, return `null`/0 for no ratings. No distribution, persisted Course aggregate, review moderation, votes, replies, images, recommendation change, analytics, AI roadmap, RAG or certificates.

Git CLI fetch could not authenticate. The connected GitHub tool verified the exact remote `main` commit and that `features/rating-review` did not exist. The local branch was created without resetting or overwriting anything. The working tree was clean beforehand.

## Data and migration

New `coursestudentreviews` collection, registered centrally in `DatabaseModule`:

```text
_id
courseId: ObjectId → Course
userId: ObjectId → User
rating: integer 1–5
comment: trimmed plain text, default ""
createdAt / updatedAt: Mongoose timestamps
```

Names, avatars, course titles and calculated aggregates are not copied into review documents. `CourseSchema` is unchanged.

Indexes match the supported queries:

```text
{ userId: 1, courseId: 1 } unique
{ courseId: 1, createdAt: -1, _id: -1 }
{ courseId: 1, rating: -1, createdAt: -1, _id: -1 }
{ courseId: 1, rating: 1, createdAt: -1, _id: -1 }
```

Migration `013-course-student-reviews` creates only these indexes through the existing registry. It is safe to rerun and does not delete or rewrite data. Apply pending migrations with `pnpm migrate` as part of the reviewed release. Migration/seed checks for this task used only disposable loopback databases; no migration was run against the user's development or production data.

## API and trust boundaries

| Endpoint                                       | Access and behavior                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /courses/:courseId/student-reviews`       | Public; published courses; bounded page, limit and sort DTO.                           |
| `GET /courses/:courseId/student-reviews/me`    | JWT; own review plus canonical creation eligibility/reason.                            |
| `POST /courses/:courseId/student-reviews`      | JWT; server checks published state, owner restriction, enrolment and started learning. |
| `PATCH /courses/:courseId/student-reviews/me`  | JWT; own rating/comment only; partial updates; empty patch rejected.                   |
| `DELETE /courses/:courseId/student-reviews/me` | JWT; hard-delete current user's review; missing review returns 404.                    |

Parameters use `ParseMongoIdPipe`. The global ValidationPipe rejects undeclared fields, including forged user IDs. Writes use only `CurrentUser.id`. No account role bypasses the owner selector. Simultaneous duplicate inserts return a readable 409 instead of exposing a Mongo error. Unhandled database failures use the existing safe error envelope.

List query:

```text
page: integer 1–1,000,000, default 1
limit: integer 1–50, default 10
sort: newest | highest | lowest, default newest
```

List response:

```text
items[]: id, rating, comment, createdAt, updatedAt,
         author: displayName, optional public id and signed avatarUrl
averageRating: number | null
reviewCount: number
page, limit, total, pageCount
```

Personal response is `{ review, eligible, reason }`. Own review objects contain only review ID, rating, comment and timestamps.

## Aggregation and performance

Review documents remain the source of truth. A projected user lookup removes missing authors from both the list and aggregate; deactivated authors remain counted and are anonymized in the public response. A list facet computes the page and total/average over the same eligible author set. Public author responses never expose email, private profile fields, storage paths or authentication fields. Avatar signing failure uses the default icon.

Catalogue uses one batch aggregation for all returned course IDs; it does not perform one aggregation per card. Detail and review lists use the same rounding and missing-user rules. There are no per-review user queries or aggregate writes to race with create/update/delete. Real Mongo explain checks confirmed index scans without a blocking sort for all three review orders.

Calculate-on-read scans the matching reviews and their author references; it is intentionally not a persisted aggregate cache. Page-based pagination can shift when other users insert/delete reviews between page requests. The timestamp/ID tie-breakers keep unchanged data deterministic.

## Frontend

`CourseStudentReviews` supplies the summary, public cards, eligibility message, own review, form, editing and deletion confirmation. It reuses Modal, Alert, Toast, buttons, pagination styles and Lucide icons. `CourseRating` is reused on detail/catalogue and in the review section.

The star input is a native radio group with a visible legend, “1 star” through “5 stars” labels, keyboard arrow behavior, focus rings and 44×44px targets. Numeric rating text supplements the icons. Comments render as React text; long unbroken text wraps. Loading, empty, personal/list errors with independent retry, validation, saving, deleting and pagination fetching are handled. Pending saves disable controls. Deletion returns focus to the section heading.

After successful CRUD, React Query invalidates course reviews, the current user's review, course detail and all catalogue variants. Personal keys include the user ID. Editing and deletion remain available for existing reviews after progress reset.

The shared Modal received an accessible name from its existing title. Browser checks also found a pre-existing low-contrast lesson count on the touched detail page; it now uses the existing muted text token. No unrelated layout or theme was redesigned.

Screenshots: [desktop](screenshots/course-student-reviews-desktop.png), [mobile](screenshots/course-student-reviews-mobile.png).

## Validation evidence

Baseline before implementation: lint, typecheck, test and build passed; API 484 tests, web 125 tests.

| Check                        | Result                                                                                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                  | Pass                                                                                                                                                                                     |
| `pnpm typecheck`             | Pass                                                                                                                                                                                     |
| `pnpm test`                  | API: 579 tests in 52 suites; web: 143 tests in 23 files                                                                                                                                  |
| `pnpm build`                 | API and web pass                                                                                                                                                                         |
| Playwright suite, one worker | 30 pass; 4 existing authenticated-role mobile skips; all four new review cases pass                                                                                                      |
| Real Mongo integration       | Unique concurrent creation, update/delete/recreate, aggregates, ownership, ties/sorting, pagination, deactivation and deleted users pass                                                 |
| Real REST acceptance         | Guard/DTO boundaries, enrol/start at 0%, concurrent create/update/delete, reset, hidden course deletion, projected authors and catalogue/detail summaries pass                           |
| Existing moderation          | Real tutor create → submit → admin approve → hide passes; existing moderation tests pass                                                                                                 |
| Migration                    | Normal registry run and repeated migration calls pass on disposable Mongo                                                                                                                |
| Responsive/accessibility     | Full-page axe has zero violations at 1280×900, 768×1024, 393×851, 375×812 and 851×393; no horizontal overflow; reduced motion and 125% text scaling tested with a 2,000-character review |
| Existing contracts           | Semantic comparison proves all 16 existing controller contracts, 20 schemas and 40 DTO contracts unchanged                                                                               |

The four new API spec files cover 93 cases. Two additional architecture cases cover the registered schema and controller. Eighteen new RTL cases cover loading, public/eligible/ineligible states, safe text, server summary, validation, create/edit/delete, pending/failure states, retries, pagination, sorting and cache invalidation. Existing caller fixtures and the two intentional architecture snapshots were updated.

The committed Mongo integration can be rerun with a fresh empty loopback database. It refuses an unrelated or nonempty database and drops only its verified disposable database afterward:

```powershell
$env:STUDENT_REVIEW_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/codenest_test_student_reviews_012345abcdef'
pnpm --filter @codenest/api exec ts-node src/courses/student-reviews.integration.ts
```

For the new browser cases, set `E2E_REVIEW_COURSE_ID` to a disposable published course with at least 11 other learner reviews and set the normal student credentials. The student must be enrolled without an existing review. Use a disposable account because the scenario resets that account's course progress. Run with one worker, as the shared role fixtures are mutable. The scenario cleans up its own review even on failure. Test commands, raw results, Mongo explain output and five full-page screenshots are saved in ignored `test-results/rating-review/`.

## Manual review steps

1. Open a published course anonymously. Read its average/count and feedback; test Newest/Highest/Lowest and Previous/Next.
2. Sign in without enrolment: review form is unavailable. Enrol without starting: it remains unavailable. Open a lesson, then return; a form is available even if progress is 0%.
3. Select stars with keyboard arrows or touch. Submit optional empty text or 10–2,000 characters. Verify the review, detail summary and catalogue summary update. Invalid ratings, short text and duplicate creates must be rejected.
4. Edit stars/text, cancel an edit, then save. Reset progress in Profile, return and edit the existing review again. A different user, course tutor or admin cannot edit/delete this review.
5. Open Delete, cancel, reopen and confirm. Verify removal and updated count/average. Recreate only when creation eligibility is satisfied.
6. As admin, deactivate a disposable author. Their identity becomes generic, the rating remains and their account cannot write. Reactivate: their public identity returns. In disposable test data, remove an author and verify their review/count contribution disappears.
7. Hide the course: public review APIs become unavailable. The authenticated owner can still call the own-review DELETE endpoint. Re-publishing retains other reviews.
8. Check narrow phone/tablet/landscape widths, long text, keyboard focus and failed requests/retry. Tutor submission and admin approval must remain separate from student feedback.

## Files

Created:

- `apps/api/src/courses/controllers/student-reviews.controller.ts`
- `apps/api/src/courses/dto/student-review.dto.ts`
- `apps/api/src/courses/schemas/course-student-review.schema.ts`
- `apps/api/src/courses/services/course-student-reviews.service.ts`
- `apps/api/src/courses/student-reviews.dto-schema.spec.ts`
- `apps/api/src/courses/student-reviews.http.spec.ts`
- `apps/api/src/courses/student-reviews.service.spec.ts`
- `apps/api/src/courses/student-reviews.integration.ts`
- `apps/api/src/database/migrations/013-course-student-reviews.ts`
- `apps/api/src/database/migrations/013-course-student-reviews.spec.ts`
- `apps/web/src/features/courses/CourseRating.tsx`
- `apps/web/src/features/courses/CourseStudentReviews.tsx`
- `apps/web/src/features/courses/CourseStudentReviews.spec.tsx`
- `apps/web/e2e/student-reviews.spec.ts`
- This report and the two review screenshots.

Updated:

- Course module/service, central model registration and migration registry.
- Four existing LearningService constructor fixtures.
- Architecture contracts, schema ownership, module wiring and their two affected snapshots.
- CoursePages, its test fixtures and shared API models.
- LearningCourses, MyLearningPage tests and role E2E fixture labels.
- Shared Modal accessible name and course/review styles.

## Ponytail review and limits

What this change does: Learners rate published enrolled courses after starting learning, manage their own review and read canonical public feedback. Existing course moderation and recommendation behavior stay intact.

Looks good. Ship.

Self-review traced request → JWT/current user → validation/eligibility → indexed writes → projected public aggregation → UI/cache/focus, plus all changed callers, fixtures and regression results. No new dependency, persisted aggregate, unrelated refactor, debug output, secret or user-database mutation is included.

Not checked: live Stripe/R2/Google/SMTP/Gemini acceptance or production deployment. The anonymous avatar fallback was tested with unavailable storage; live provider integration remains outside this feature. Physical deletion of orphan review records belongs to the future permanent-account-deletion workflow. Missing users are already excluded from all public review reads and rating summaries.

Ready for PR review. Keep `main` unmerged until review is complete.
