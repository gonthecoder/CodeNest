# Tutor Dashboard / Analytics

Implemented on `features/tutor-dashboard-analytics`, created from `main` at `dd131cc6468475db3c277e17967d6af241885145`, then fast-forwarded to the approved Rating dependency at `fc1b2de7fc39629890c61a344fd0ccfdc0f81880`. Date: 29 October 2026. `main` is unchanged. The PR includes the six dependency commits from draft Rating PR #7 until that dependency merges.

## Audit and confirmed decisions

The supplied plan was read before implementation. Ponytail full was loaded and applied to the audit, reuse decisions, implementation, tests and review. The audit covered Studio/navigation, Course ownership, Enrolment/payment fulfillment, CourseProgress/LessonProgress and curriculum changes, Quiz/QuizAttempt/topic evidence, Rating/Review, authentication/roles, indexes, migrations and existing tests.

The user completed Q&A and approved option A, changed the branch prefix to `features/`, and accepted every proposed metric and scope decision:

- Add Analytics to `/studio`, with an overview and per-course table. Deep link: `/studio?tab=analytics`.
- All Time and every owned course status: published, hidden, draft, pending review and rejected.
- Count enrolled learners across all account roles, matching existing enrollment behavior.
- Completion includes not-started enrollments, excludes zero-lesson courses from the denominator, and follows the current curriculum.
- Quiz metrics use the latest valid attempt per enrolled learner/quiz, with explicit Tutor/course ownership. Standalone quizzes and non-enrolled attempts are excluded.
- Topic average and selected-attempt count only; use the same selected attempts and active canonical Tags.
- Overall/per-course rating and review counts, plus five anonymous recent review excerpts.
- One Tutor-only aggregate endpoint. No learner drilldown, new analytics collection, AI feature or new package.

Rating existed on `features/rating-review` but was absent from `main`. The dependency was brought into the new feature branch as explicitly approved; no new rating system was built.

## Metric definitions

| Metric                 | Definition                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Total courses          | Count scalar-ObjectId `Course.tutorId` records belonging to `CurrentUser.id`, across every status.                                                                |
| Unique students        | Distinct valid `Enrolment.userId` values across the owned course set. An enrolled Tutor/Admin is also a learner.                                                  |
| Total enrollments      | Count valid enrollment records in that course set; the existing unique user/course index prevents duplicates. No cancellation/refund status exists in this model. |
| Eligible enrollments   | Enrollments in owned courses with at least one current lesson, including NOT_STARTED.                                                                             |
| Completed enrollments  | Enrolled learner/course pairs for which canonical `summarizeLessonProgress` returns COMPLETED using current lesson IDs.                                           |
| Completion rate        | Completed / eligible × 100, rounded to one decimal; `null` when eligible = 0.                                                                                     |
| Average quiz score     | Mean of raw scores from the latest valid attempt for each enrolled learner/quiz; round once to an integer percent.                                                |
| Selected quiz attempts | Number of learner/quiz pairs contributing to that mean; repeated attempts do not inflate the count.                                                               |
| Topic average          | Mean of valid `tagScores[topicId]` in those selected attempts; round once to an integer percent. Each attempt has equal weight within a topic.                    |
| Topic attempt count    | Number of valid scores contributing to that topic, which can differ from the overall selected-attempt count.                                                      |
| Average rating         | Mean of original review ratings across eligible authors; round once to one decimal. No averaging of rounded per-course averages.                                  |
| Review count           | Canonical review count: deactivated authors remain counted; missing/deleted authors are excluded.                                                                 |

Quiz selection filters invalid scores before ordering by `createdAt DESC, _id DESC`. Valid means a finite numeric value in [0,100]; a later malformed attempt does not hide an earlier valid attempt. Both Quiz.tutorId and its explicit courseId must match the owned scope. Only enrollment in that same course qualifies. Stored tag evidence is used without re-grading mutable questions. Renamed tags use their current names; inactive, deleted or missing tags are omitted.

Completion reuses the same helper as learner progress. Removed lessons are ignored, adding a lesson can make an earlier completion incomplete, and a zero-lesson course is never completed. Stored `CourseProgress.completedAt` is not used as a completion flag. The analytics endpoint does not fetch sessions or recalculate watched-time rules.

All unavailable scores/rates are `null`; genuine zero scores remain zero. Counts remain zero for empty data.

## API, ownership and privacy

`GET /tutor/analytics`

- Uses the existing `JwtAuthGuard`, current database role, `RolesGuard` and `@Roles('tutor')`.
- Anonymous, Student, Admin and unavailable accounts cannot access it. Admin has no implicit override.
- Accepts no scope parameter. Supplying `tutorId` or `courseId` cannot change the authenticated scope.
- Returns `summary`, `courses`, `topics` and `recentReviews`; frontend types are in `apps/web/src/types/models.ts`.
- Learner IDs, names, emails, account fields, answers and private assessment histories are absent from the response. Recent reviews contain only review ID, course ID, rating, a maximum 240-codepoint comment excerpt and creation date.
- Every aggregation is restricted to the server-derived owned course set. Legacy array/string references are excluded using whole-field BSON type checks so Mongo array matching cannot broaden ownership or double-count evidence.

The controller stays thin. `TutorAnalyticsService` owns composition and metrics inside the existing CoursesModule. `CourseStudentReviewsService.analytics()` reuses canonical author filtering and rating fields, including hidden-course feedback, without granting moderation powers.

## Queries, indexes and migration

The endpoint uses a fixed set of batch queries: owned course projection, enrollment facets, grouped completed lessons, owned quiz projection, active tags, selected quiz evidence and rating facets. Progress/attempt results stream through cursors that are closed on success or failure. There is no query loop per course, no learner profile lookup for counting, no fetching quiz answers, and no persisted analytics cache.

Migration `014-tutor-analytics-indexes` is registered after the Rating dependency's `013` and creates only these query-backed indexes:

```text
Enrolment:    { courseId: 1, userId: 1 }
LessonProgress: { courseId: 1, completed: 1, userId: 1 }
Quiz:         { tutorId: 1, courseId: 1 }
QuizAttempt:  { quizId: 1, studentId: 1, createdAt: -1, _id: -1 }
```

The canonical Course.tutorId and Rating indexes already exist. There are no new fields, collections or RBAC changes. Migration reruns are idempotent and do not rewrite learner data. Apply pending migrations with `pnpm migrate` during the reviewed release. Task validation applies migrations only to fresh disposable loopback databases.

Mongo explain checks verify the query prefixes can use the declared indexes, with explicit hints. They demonstrate index availability rather than production load capacity.

## Frontend

The new Analytics panel reuses CodeNest tokens, Feedback components, ProgressBar, Lucide icons and date/error helpers. It contains six definition-list KPIs, a semantic course table, topic percentages with textual counts, and recent anonymous reviews. Course links open the existing course workspace.

Analytics loads independently of other Studio panels; direct entry does not fetch the question bank or public quiz catalogue. Tabs support Arrow Left/Right, Home/End, focus, ARIA selection/panels and URL deep links. The table scrolls inside a focusable labeled region on narrow screens. Topic names, course titles and long review text wrap.

The user-scoped React Query key is `['tutor-analytics', user.id]`. Entry and window focus refresh results; the Refresh button is also available. Relevant course/quiz/enrollment/progress/review/learning-data mutations invalidate Analytics. Other users' activity becomes visible on refocus or refresh. Loading, first-load errors with retry, background errors with retained data, new Tutor, no learners, no attempts/topics and no ratings all have explicit states.

Browser verification caught and corrected two concrete issues: the inherited account-role text needed a stronger existing color token, and a raw `hidden` status class collided with the CSS utility. Status labels now use their own presentation class.

Screenshots: [desktop](screenshots/tutor-analytics-desktop.png), [mobile](screenshots/tutor-analytics-mobile.png).

## Validation

Baseline: `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` passed before edits: API 579 tests/52 suites; web 144 tests/23 files. Baseline Jest reported an existing worker teardown warning.

Implementation tests cover ownership/role boundaries, response privacy, no courses/activity, distinct enrollment totals, every course status, denominator rules, curriculum changes, zero lessons, latest-valid attempt selection, weighted averages, canonical topics/ratings, cursor cleanup and repeated migrations. Frontend tests cover loading, failure/retry, stale data, empty data, zero versus null, table/topics/reviews, keyboard tabs and independent query loading.

The committed real-Mongo/HTTP self-check additionally uses malformed legacy fixtures and actual Mongo pipelines, JWT guards, author filtering, schema indexes and cleanup. It refuses an existing nonempty database and writes a passed report only after its verified disposable database has been dropped:

```powershell
$env:TUTOR_ANALYTICS_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/codenest_test_tutor_analytics_012345abcdef'
pnpm --filter @codenest/api exec ts-node src/courses/tutor-analytics.integration.ts
```

The deterministic browser tests run without account fixtures:

```powershell
pnpm --filter @codenest/web exec playwright test e2e/tutor-analytics.spec.ts --workers=1
```

They cover populated/empty/zero states, loading/error/retry, tabs and all-time data at desktop, tablet, phone and landscape widths. Full-page axe checks and page-overflow assertions run at 1280, 768, 393, 375 and 851 CSS-pixel widths. Browser fixtures validate presentation; the separate real-Mongo/HTTP check validates calculations and backend security.

| Final check                                      | Result                                                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                                      | Pass                                                                                                                                                                          |
| `pnpm typecheck`                                 | Pass                                                                                                                                                                          |
| `pnpm test`                                      | Pass: API 598 tests in 55 suites; web 155 tests in 24 files. Full API and web suites rerun successfully after the boundary fixes.                                             |
| `pnpm build`                                     | API and web pass                                                                                                                                                              |
| Changed-file Prettier check / `git diff --check` | Pass                                                                                                                                                                          |
| Real MongoDB + HTTP self-check                   | Pass: calculations, malformed legacy references, ownership/privacy, repeated migration and index availability; verified disposable database dropped before recording success. |
| Analytics Playwright                             | 8 pass, zero axe violations at the five verified widths.                                                                                                                      |
| Full Playwright regression                       | 38 pass, 4 existing intentional mobile role-journey skips, 0 failures; all four desktop equivalents pass.                                                                     |

Full browser regression used official migrations 001–014 and the official seed on a verified fresh disposable loopback database. A dedicated API on port 3001 and Vite on 5174 kept existing runtimes separate. It exercised real Student/Tutor/Admin authentication and navigation, enrollment, completion/reload, My Learning, voting and review create/edit/delete/recreate/reset/duplicate protection, alongside the fixture-driven Analytics presentation tests. External providers were disabled. The dedicated servers were stopped and the database was dropped and verified absent. No user application database was migrated or seeded.

Detailed local logs, index explains and cleanup evidence are in ignored `test-results/tutor-analytics/`; the full browser command and intentional skip reasons are in `full-e2e-summary.md` there.

## Manual review steps

1. Sign in as a Tutor and open Studio → Analytics, or `/studio?tab=analytics`. A new Tutor sees the create-course empty state.
2. Create a course without learners: counts and no-data labels must agree. Check a course with no current lessons has no completion denominator.
3. Enroll a learner in two courses: total enrollments rises twice, unique learners once. Refresh the Tutor view.
4. Start/complete current lessons. Verify NOT_STARTED remains in the denominator and completion changes after adding/removing curriculum lessons.
5. Submit a course quiz, then retry with a different score. The latest valid attempt replaces that learner/quiz contribution; standalone or non-enrolled activity does not contribute. Verify topic averages/counts.
6. Create/edit/delete an eligible review through Course Detail. Refresh Analytics: total/per-course rating and review count change; excerpts stay anonymous. Full feedback remains in Course Detail under its existing visibility rules.
7. Use a second Tutor. Their courses, enrollments, attempts and reviews must never appear in the first Tutor's response. Student/Admin/anonymous calls to the Analytics endpoint are rejected.
8. Check keyboard tabs, Refresh/retry, phone/tablet widths, long text and the table's internal horizontal scrolling.

## Files and review

Created: TutorAnalytics controller/service, backend unit and HTTP tests, real-Mongo integration self-check, migration 014 and its test, frontend Analytics panel and tests, browser tests, this report and dashboard screenshots.

Updated: CoursesModule, four canonical schema index declarations, migration registry, architecture wiring/contracts and the intentional snapshot; shared Rating aggregation and tests; Studio composition/API models/styles; relevant mutation invalidations and their caller tests.

Created files:

- `apps/api/src/courses/controllers/tutor-analytics.controller.ts`
- `apps/api/src/courses/services/tutor-analytics.service.ts`
- `apps/api/src/courses/tutor-analytics.spec.ts`
- `apps/api/src/courses/tutor-analytics.http.spec.ts`
- `apps/api/src/courses/tutor-analytics.integration.ts`
- `apps/api/src/database/migrations/014-tutor-analytics-indexes.ts`
- `apps/api/src/database/migrations/014-tutor-analytics-indexes.spec.ts`
- `apps/web/src/features/studio/components/TutorAnalytics.tsx`
- `apps/web/src/features/studio/TutorAnalytics.spec.tsx`
- `apps/web/e2e/tutor-analytics.spec.ts`
- `docs/TUTOR-DASHBOARD-ANALYTICS.md`
- `docs/screenshots/tutor-analytics-desktop.png`
- `docs/screenshots/tutor-analytics-mobile.png`

Updated files:

- `apps/api/src/courses/courses.module.ts`
- `apps/api/src/courses/services/course-student-reviews.service.ts`
- `apps/api/src/courses/student-reviews.service.spec.ts`
- `apps/api/src/courses/schemas/enrolment.schema.ts`
- `apps/api/src/courses/schemas/lesson-progress.schema.ts`
- `apps/api/src/assessment/schemas/quiz.schema.ts`
- `apps/api/src/assessment/schemas/quiz-attempt.schema.ts`
- `apps/api/src/database/migrate.ts`
- `apps/api/src/architecture/architecture-contracts.spec.ts`
- `apps/api/src/architecture/__snapshots__/architecture-contracts.spec.ts.snap`
- `apps/api/src/architecture/module-wiring.spec.ts`
- `apps/web/src/features/studio/TutorStudioPage.tsx`
- `apps/web/src/features/studio/components/CourseWorkspace.tsx`
- `apps/web/src/features/studio/components/QuizBuilder.tsx`
- `apps/web/src/features/courses/CoursePages.tsx`
- `apps/web/src/features/courses/CourseStudentReviews.tsx`
- `apps/web/src/features/courses/CourseStudentReviews.spec.tsx`
- `apps/web/src/features/courses/LearnCoursePage.tsx`
- `apps/web/src/features/courses/LearnCoursePage.spec.tsx`
- `apps/web/src/features/assessment/AssessmentPages.tsx`
- `apps/web/src/features/assessment/AssessmentHistoryPage.spec.tsx`
- `apps/web/src/features/profile/ProfilePage.tsx`
- `apps/web/src/types/models.ts`
- `apps/web/src/styles.css`

Ponytail Review traced connected code and identified malformed Mongo array references; those were fixed and re-tested. Review also checked formulas, privacy, query count, dependency reuse and scope. No new package, analytics collection, AI feature, learner surveillance or unrelated refactor was added.

Known limits: All Time only; current-curriculum completion rather than historical completion snapshots; current active topic names; deleted quiz/course links contribute no quiz evidence; calculate-on-read without a transactional snapshot or production load benchmark. Concurrent writes can cause transient differences between metrics until the next refresh. External Stripe/R2/Google/SMTP/Gemini provider acceptance and production deployment are outside this change. Keep `main` unmerged until review.
