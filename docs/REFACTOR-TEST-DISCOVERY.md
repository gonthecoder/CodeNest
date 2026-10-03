# Refactor test discovery

Phase 0A records 34 API suites, 21 web suites, and 2 Playwright specifications. Every checkpoint must retain these tests and assertions, apart from documented import or file moves; new characterization tests extend this list. Suite counts and discovered test counts must be checked in the complete gate output. Do not use --passWithNoTests as checkpoint evidence.

## API

```text
apps/api/src\admin\admin.courses.spec.ts
apps/api/src\admin\admin.users.spec.ts
apps/api/src\architecture\architecture-contracts.spec.ts
apps/api/src\architecture\module-wiring.spec.ts
apps/api/src\assessment\assessment.dto.spec.ts
apps/api/src\assessment\assessment.gemini.spec.ts
apps/api/src\assessment\rbac.contract.spec.ts
apps/api/src\auth\auth.email.spec.ts
apps/api/src\auth\auth.profile.spec.ts
apps/api/src\auth\auth.security.spec.ts
apps/api/src\auth\avatar.service.spec.ts
apps/api/src\common.spec.ts
apps/api/src\common\exceptions\app.exception.spec.ts
apps/api/src\common\filters\global-exception.filter.spec.ts
apps/api/src\community\community.dto.spec.ts
apps/api/src\community\community.service.spec.ts
apps/api/src\config.spec.ts
apps/api/src\courses\courses.cleanup.spec.ts
apps/api/src\courses\courses.dto.spec.ts
apps/api/src\courses\courses.enrolment.spec.ts
apps/api/src\courses\courses.payment.spec.ts
apps/api/src\courses\courses.review.spec.ts
apps/api/src\courses\courses.video-removal.spec.ts
apps/api/src\courses\learning-progress.rbac.spec.ts
apps/api/src\courses\learning-progress.service.spec.ts
apps/api/src\courses\learning-progress.spec.ts
apps/api/src\database\migrations\007-codenest-google-email-verification.spec.ts
apps/api/src\database\migrations\010-course-review-workflow.spec.ts
apps/api/src\database\migrations\011-learning-progress-tracking.spec.ts
apps/api/src\email\email.service.spec.ts
apps/api/src\notifications\notifications.gateway.spec.ts
apps/api/src\notifications\notifications.service.spec.ts
apps/api/src\recommendations\recommendation.logic.spec.ts
apps/api/src\storage\object-storage.service.spec.ts
```

## Web

```text
apps/web/src\api.spec.ts
apps/web/src\auth.spec.tsx
apps/web/src\components\errors\AppErrorBoundary.spec.tsx
apps/web/src\components\layout\AppShell.spec.tsx
apps/web/src\components\routing\ProtectedRoute.spec.tsx
apps/web/src\components\ui\Feedback.spec.tsx
apps/web/src\components\ui\ProgressBar.spec.tsx
apps/web/src\features\admin\components\CourseManagement.spec.tsx
apps/web/src\features\admin\components\UserManagement.spec.tsx
apps/web/src\features\auth\AuthPages.spec.tsx
apps/web/src\features\community\CommunityPages.spec.tsx
apps/web/src\features\community\QuestionDetailPage.spec.tsx
apps/web/src\features\courses\CoursePages.spec.tsx
apps/web/src\features\courses\LearnCoursePage.spec.tsx
apps/web/src\features\courses\MyLearningPage.spec.tsx
apps/web/src\features\notifications\NotificationBell.spec.tsx
apps/web/src\features\profile\ProfileAvatarRemoval.spec.tsx
apps/web/src\features\studio\components\CourseWorkspace.spec.tsx
apps/web/src\features\studio\components\QuizBuilder.spec.tsx
apps/web/src\utils\format.spec.ts
apps/web/src\utils\multipartUpload.spec.ts
```

## Playwright

```text
apps/web/e2e\public-accessibility.spec.ts
apps/web/e2e\roles-and-learning.spec.ts
```

## Additional Phase 2 characterization

`apps/api/src/architecture/schema-ownership.spec.ts` checks that canonical sources and the compatibility barrel export the same runtime instances. The existing module-wiring suite additionally verifies that all 18 registered models use those exact schema instances. This adds one API suite; existing suites and snapshots remain in place.

## Additional Phase 4A characterization

`apps/api/src/courses/courses.upload-lifecycle.spec.ts` adds 23 lifecycle tests through the existing LearningService interface. `apps/api/src/storage/object-storage.multipart.spec.ts` adds 12 storage boundary tests. One concurrent replacement/rollback case is added to the existing video-removal suite. API discovery is now 37 suites and 225 tests; all prior suites and 23 snapshots remain in place. Web remains 21 files/80 tests; Playwright remains 19 passed/3 intentional mobile role skips.

## Additional Phase 4B characterization

`apps/api/src/courses/courses.enrolment-access.spec.ts` adds 53 tests: 48 access/enrolment/learning matrix cases, three list/progress fixtures, and two persistence/notification failures. API discovery is now 38 suites and 278 tests; prior suites, snapshots, and web/E2E discovery remain in place.

## Additional Phase 4C characterization

`apps/api/src/courses/courses.payment-boundaries.spec.ts` adds 27 tests; API discovery is now 39 suites/305 tests. Three additional real transaction/replay checks run outside Jest in `apps/api/src/courses/courses.payment-transaction.integration.ts`. With `REFACTOR_TEST_MONGODB_URI` set explicitly to a loopback disposable `codenest_refactor_test_*` replica-set database, run `pnpm --filter @codenest/api exec ts-node src/courses/courses.payment-transaction.integration.ts`. This command fails when prerequisites are missing. It creates and drops its own uniquely named transaction-fixture database, never the supplied base database. No live Stripe service is contacted. Existing snapshots and web/E2E discovery remain intact.

## Additional Phase 5A characterization

Two auth schema ownership cases preserve User/RefreshSession identity. `apps/api/src/auth/auth.profile-overview.spec.ts` adds ten tests protecting cross-domain profile aggregation, queries, response/privacy, fallbacks and community contribution presentation before extraction. API discovery is now 40 suites/317 tests; all prior tests and 23 snapshots remain in place. Web and Playwright discovery are unchanged.

## Additional Phase 5B characterization

Six ownership cases protect shared Tag and the five community schema instances, increasing API tests to 323 across the same 40 suites. The standalone community DTO fixture explicitly initializes reflect-metadata after its service import becomes a direct DTO import; its assertions and expected values remain intact. No prior test or snapshot was removed or updated. Web/Playwright discovery remains unchanged.

## Additional Phase 5C characterization

Three assessment schema ownership cases and 33 tests in `apps/api/src/assessment/assessment.contracts.spec.ts` increase discovery to 41 API suites/359 tests. The new tests protect Gemini boundaries, quiz publishing/loading, scoring and submit side effects. The standalone DTO fixture explicitly initializes reflect-metadata; all prior assertions and 23 snapshots remain intact. Web/Playwright discovery is unchanged.

## Additional Phase 5D characterization

Notification enum/schema ownership adds two cases. `apps/api/src/notifications/notifications.delivery.spec.ts` adds 33 tests protecting dedupe, recipients, persistence/delivery failures, presentation and entity availability. API discovery is now 42 suites/394 tests. Existing assertions, 23 snapshots and web/Playwright discovery remain intact; gateway authentication and private-room/event tests remain in their original suite.

## Additional Phase 5F characterization

`apps/api/src/admin/admin.tags.spec.ts` adds 12 cases and `admin.moderation.spec.ts` adds 21 cases. Three additional cases in the existing user suite protect session revocation ordering and failures. API discovery is now 44 suites/430 tests, with all original assertions, 23 snapshots and web/Playwright discovery retained. Production code was unchanged at this characterization checkpoint.

## Phase 6B canonical ownership checks

The 20 cases in `architecture/schema-ownership.spec.ts` replace the temporary compatibility-barrel identity assertion with checks of DatabaseModule's actual model-provider factories on an unconnected Mongoose connection. They preserve all ownership cases while checking the 18 registered schema instances, two embedded schemas, class decorator definitions and runtime enums. No database is contacted by this suite. Discovery remains 44 API suites/430 tests, 21 web files/80 tests, and two Playwright specifications (19 passed/3 intentional mobile role skips); all 23 contract snapshots are unchanged.
