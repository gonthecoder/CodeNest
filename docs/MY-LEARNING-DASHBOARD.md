# My Learning: shared learner home

Implemented on `codex/student-my-learning-dashboard`, created from `main` at `abe38120f00a2a0c8d15d8b5ed2685420aafbf9b`. The existing quiz/topic commit `b532a4a` was fast-forwarded onto this feature branch before implementation. `main` has not been merged or changed. Date: 17 October 2026.

## Decisions confirmed with the user

- Consolidate the old recommendation-only Dashboard into My Learning at `/learning`.
- Student, Tutor and Admin accounts all land on My Learning after password or Google sign-in. Tutor Studio and Admin remain in the appropriate role's navigation; their guards are unchanged.
- Keep `/dashboard` as a protected redirect to `/learning`, remove its menu item and page component, and update home, notification and denied-management-route destinations.
- Put one Continue Learning course first: newest `IN_PROGRESS`, then newest `NOT_STARTED`; never a completed course.
- Show four course summary cards, an All/In progress/Not started/Completed course filter, three recent quizzes, canonical assessment count/average, up to three strengths and three development areas, and existing course recommendations.
- Average progress includes all available enrolled courses, including completed and not started courses. No AI placeholder, activity feed, certificate, new recommendation algorithm or AI roadmap is included.
- Include the existing Quiz History/Topic Performance dependency in this branch and PR, without merging it into `main` first. Its implementation and previous decisions are documented in [QUIZ-HISTORY-PERFORMANCE.md](QUIZ-HISTORY-PERFORMANCE.md).

Ponytail full was loaded before the audit and applied to reuse the existing domains, endpoints, UI and dependencies. UI/UX Pro Max was loaded; the existing CodeNest design system takes precedence. Ponytail Review was loaded for the final review of callers, ownership, caches, privacy deletion and the complete diff.

Git CLI fetch stalled in the credential helper. The connected GitHub API verified that remote `main` exactly matched local `main` and that the new branch did not exist. No credential changes, force reset, overwrite, or merge into `main` was used.

## Page and data contract

My Learning composes three presentation responsibilities:

- `LearningCourses`: enrolled progress, one resume action, summary and course filter.
- `LearningAssessments`: independent recent-history and canonical performance panels.
- `RecommendationList`: the existing course suggestion presentation, shared with quiz results.

The page reads existing APIs in parallel. There is no dashboard endpoint, collection, persisted aggregate, or new dependency:

| Existing API                          | Use                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /me/learning-progress`           | Available enrolled courses, completion and resume information                                       |
| `GET /me/quiz-history?page=1&limit=3` | Three newest assessment attempts, using the existing validated pagination and projected batch reads |
| `GET /me/assessment-performance`      | Canonical all-time assessment count, average, strengths and development areas                       |
| `GET /recommendations`                | Existing top-three ranked suggestions and deterministic explanations                                |

Learning progress adds the nullable `currentLessonTitle` field to its existing course-list projection. It derives the title from the already loaded curriculum and validated current lesson ID; it adds no database read or stored field. Other course progress responses remain unchanged. Equal activity dates are ordered by descending course ID to make resume selection reproducible.

The recommendation controller explicitly requests the existing rule-based fallback explanation. GET recommendations therefore makes no Gemini request even if a provider key is configured. Ranking, evidence windows, weights, ownership and course exclusions are unchanged. Existing quiz submission retains its previous optional explanation behavior; this task adds no AI provider call.

## Course behavior and calculations

The progress API remains authoritative for completion, current curriculum, publication/access filtering and course ordering. Its order is `lastAccessedAt` descending, falling back to `enrolledAt`, with course ID breaking equal timestamps. The UI selects the first in-progress item, otherwise the first not-started item from that order.

Continue uses `currentLessonId` in the existing `?lesson=` route when available. Missing current lessons use the normal course learning route. Start and Review use the normal route; completed courses never appear in Continue Learning. Cards show status as text, difficulty, lesson counts, progress and available activity/completion dates. Missing legacy activity dates remain unavailable rather than claiming a completed/in-progress course was never studied.

Summary counts use the same returned course list. Average progress is `round(sum(progressPercentage) / courseCount)`: an arithmetic average per available enrolled course, not a lesson-weighted average. Completed courses contribute 100 and not-started courses contribute 0. An empty list has zero counts and an unavailable average. The filter changes only the displayed course list, not the summary or selected resume action.

Assessment averages and topic classifications are never recomputed in the UI. It displays the canonical server groups, limited to three items each. A recorded zero stays `0%`; a missing quiz score is unavailable, and no assessment evidence produces “No score yet”. Full history and topic details remain at `/learning/assessments`.

## Authorization, caches and privacy

- Existing JWT/current-account checks and `CurrentUser` determine whose data is read. No client-supplied user ID or new permission is introduced. All three authenticated roles retain personal learning access.
- Personal course, history, performance and recommendation query keys include the user identity. Course detail and My Learning share the same progress key. Existing authentication cache clearing on account changes/sign-out remains in force.
- Opening a lesson refreshes learning progress and Profile. Completing lessons keeps the existing progress/enrolment/Profile refresh. Watch-progress writes also refresh Profile and recommendations.
- Quiz submission continues to refresh history, performance, Profile and recommendation keys; these prefixes include the new home queries.
- Successful progress/all-data clear resets both course-list and individual-course caches. Existing assessment/all-data clear resets assessment and notification evidence. Recommendation/Profile caches reset after successful clear. Failed clears preserve the cache and show an error.
- Enrolments and public contributions remain intact. No additional personal data is stored or sent to a provider.

Four independent queries have section-specific loading, errors and retry actions. A failed quiz or recommendation request does not block course actions. Empty-state messages only appear after successful empty responses.

## UI and accessibility

The page reuses CodeNest cards, feedback, buttons, progress bars, tokens and native select controls. Desktop course cards use two columns; assessment panels collapse on tablet/phone widths; summary cards collapse to two columns. Course titles wrap, status is text, progress exposes its numeric value to assistive technology, and the filter has a visible label. No charts or decorative animation were added.

Browser accessibility testing found a low-contrast disclaimer in the reused recommendation card. The shared disclaimer style now uses readable body color and size. The same fix applies to quiz-result recommendations.

## Validation

Baseline before production edits: `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` passed on the dependency commit; API had 480 tests and web had 103 tests.

Evidence uses only a disposable loopback MongoDB database with external providers disabled, never the user's development or production database. Diagnostic logs and additional viewport screenshots are kept under ignored `test-results/my-learning/`.

| Check                                     | Result                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                               | Pass; web lint repeated after the E2E helper change                                                                                                         |
| `pnpm typecheck`                          | Pass; all four E2E TypeScript files also checked explicitly                                                                                                 |
| `pnpm test` / final full workspace suites | API: 484 tests in 48 suites; web: 125 tests in 22 files                                                                                                     |
| API resource cleanup                      | Full API suite repeated with `--runInBand --detectOpenHandles`: pass, no open-handle warning                                                                |
| Architecture contracts                    | All 23 snapshots pass, including the inherited quiz/history contracts                                                                                       |
| `pnpm build`                              | API and web pass                                                                                                                                            |
| Full Playwright/axe suite                 | 26 pass, four pre-existing authenticated-mobile skips; no missing-credential skips                                                                          |
| Real HTTP/Mongo/browser smoke             | Empty account, enrol/start/complete/resume, all course states, filters, quiz submit, shared topics, partial failure/retry and all three privacy scopes pass |
| Responsive/accessibility                  | Zero main-content axe violations and no horizontal overflow at 1280×900, 768×1024, 393×851, 375×812 and 851×393; reduced motion and enlarged text checked   |
| Keyboard/resume regression                | Tab/End/Home filter controls, Enter into the exact second current lesson, and final completion → Review/100% pass through the real browser/API              |

The first browser run found the recommendation disclaimer contrast issue; it was fixed in the shared style. Rapid role logins also reached the existing five-per-minute limit. The shared E2E login helper now honors the server's `Retry-After` once and asserts success; no application rate limit was relaxed. The complete 30-case suite then passed in one invocation, with only its four existing skips. A legacy-date review case was also fixed and covered: missing dates no longer imply that an in-progress or completed course was never studied.

New coverage includes deterministic/no-provider recommendation reads, stable course ordering/current titles, resume precedence/fallbacks, summaries and filters, independent loading/error/retry, genuine zero/missing scores, topic summaries, account cache isolation, progress/all-data clear success/failure, password/Google landing destinations, menu and notification routes. Existing Profile, assessment, progress, authorization, course-learning and architecture tests remain green.

Screenshots: [desktop](screenshots/my-learning-desktop.png), [mobile](screenshots/my-learning-mobile.png). Both use disposable test accounts and course fixtures. Tablet and landscape images remain in the local evidence folder.

## Manual verification

Use a disposable account because privacy actions delete its learning evidence.

1. Sign in as each role. Verify the destination is `/learning`, its menu has no Dashboard item, and Tutor/Admin still have their management link. Open `/dashboard` directly and verify the redirect. Try a management route without its required role and verify the safe My Learning destination.
2. With no enrolments, verify the course empty state and Browse courses action. With no attempts, verify no invented score or topic evidence.
3. Enrol in an available course. Verify Start, open a lesson, complete one lesson in a course with multiple lessons, and return through the menu. Verify the updated percentage, current lesson title and exact Continue destination.
4. Complete a whole course. Verify Review, 100% progress and completion date; it must not become the Continue choice.
5. Keep one course in each state. Verify counts, average across all three, filter results and the resume preference for an in-progress course even when a not-started enrolment is newer.
6. Submit quizzes and return to My Learning. Verify newest-three results and identical averages/topic groups on the detailed history page. Check a genuine zero and accounts with insufficient evidence.
7. In Profile, reset progress, clear assessments, and clear all learning data. Return using SPA navigation after each action. Verify the relevant summaries reset, no stale evidence remains, and enrolments/public contributions survive. A failed delete must not erase cached evidence.
8. Test keyboard navigation, narrow phone/tablet/landscape widths and reduced motion. Fail one data source and retry it while course actions remain available.

## Release and limits

The My Learning consolidation introduces no schema change or migration. The included quiz/history dependency contains migration `012-quiz-history`, which creates the owner/history-order index. Apply pending migrations through the normal reviewed release process; no migration was run against a user database in this task.

Existing assessment analytics scans the user's evidence with bounded memory. Existing learning progress returns the enrolled list without pagination. This change reuses those contracts and does not introduce a new cache or event system. History continues to show current entity names/fallbacks because historical title/question snapshots were not stored by the existing model.

The structured progress, recent history and canonical performance APIs are ready as input for a future AI roadmap. No roadmap, RAG, embeddings, provider integration, certificate or new rating/review system was implemented. Live Google/SMTP/Stripe/R2/Gemini integration acceptance and production deployment are outside this change. The PR must remain unmerged until review.

## Changed files

Created by the consolidation (9):

- `apps/api/src/recommendations/recommendation.service.spec.ts`
- `apps/web/e2e/auth.ts`
- `apps/web/e2e/my-learning.spec.ts`
- `apps/web/src/features/assessment/RecommendationList.tsx`
- `apps/web/src/features/courses/LearningAssessments.tsx`
- `apps/web/src/features/courses/LearningCourses.tsx`
- `docs/MY-LEARNING-DASHBOARD.md`
- `docs/screenshots/my-learning-desktop.png`
- `docs/screenshots/my-learning-mobile.png`

Updated by the consolidation (27):

- `apps/api/src/courses/learning-progress.service.spec.ts`
- `apps/api/src/courses/services/learning-progress.service.ts`
- `apps/api/src/recommendations/recommendation.controller.ts`
- `apps/api/src/recommendations/recommendation.service.ts`
- `apps/web/e2e/roles-and-learning.spec.ts`
- `apps/web/src/App.tsx`
- `apps/web/src/components/layout/AppShell.spec.tsx`
- `apps/web/src/components/layout/AppShell.tsx`
- `apps/web/src/components/routing/ProtectedRoute.spec.tsx`
- `apps/web/src/components/routing/ProtectedRoute.tsx`
- `apps/web/src/features/assessment/AssessmentHistoryPage.spec.tsx`
- `apps/web/src/features/assessment/AssessmentPages.tsx`
- `apps/web/src/features/auth/AuthPages.spec.tsx`
- `apps/web/src/features/auth/AuthPages.tsx`
- `apps/web/src/features/courses/CoursePages.tsx`
- `apps/web/src/features/courses/LearnCoursePage.spec.tsx`
- `apps/web/src/features/courses/LearnCoursePage.tsx`
- `apps/web/src/features/courses/MyLearningPage.spec.tsx`
- `apps/web/src/features/courses/MyLearningPage.tsx`
- `apps/web/src/features/home/HomePage.tsx`
- `apps/web/src/features/notifications/NotificationBell.spec.tsx`
- `apps/web/src/features/notifications/NotificationBell.tsx`
- `apps/web/src/features/profile/ProfilePage.tsx`
- `apps/web/src/styles.css`
- `apps/web/src/types/models.ts`
- `apps/web/src/utils/format.spec.ts`
- `apps/web/src/utils/format.ts`

The existing quiz/history dependency contributes its original 32-file commit. Its file inventory, migration and canonical analytics are documented in QUIZ-HISTORY-PERFORMANCE.md; this feature reuses that work.

## Self-review

What this change does: My Learning becomes the shared learner home and retains the old recommendation capability. It consumes existing canonical APIs, keeps management access separate, and refreshes personal data after learning and privacy actions.

Looks good. Ship.

Checked the full diff, every changed function caller, current-user ownership, published-course access, zero/missing evidence, deterministic ordering, bounded recent history, shared assessment calculations, cache invalidation/reset, route compatibility, keyboard use, responsive layout and the complete regression results. No unrelated configuration, dependency, generated build, secret or production-data change is included. The two screenshot files are intentional review artifacts.

Not checked: live external providers or production deployment. Ready for PR review; main remains unmerged.
