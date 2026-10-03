# Architecture refactor checkpoints

Baseline source: `2cab7127f4dc6cbb1c889a4c4af5281641984c18`.
Branch: `refactor/modular-architecture-cleanup`.

Each green row means `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` passed sequentially. The isolated API was restarted from that checkpoint's build before E2E. The three E2E skips are the intentionally excluded authenticated mobile journeys; all authenticated desktop journeys ran. External Stripe/R2/Google/SMTP/Gemini live integrations remain unavailable in this isolated environment.

| Checkpoint | Full gate | API suites/tests | Web files/tests | E2E pass/intentional skips | Evidence label |
|---|---|---|---|---|---|
| 0: repaired baseline | Pass | 32/162 | 21/80 | 19/3 | baseline-repaired |
| 0A: architecture characterization | Pass | 34/182 | 21/80 | 19/3 | phase-0a |
| 1A: course DTO extraction | Pass | 34/182 | 21/80 | 19/3 | phase-1a |
| 1B: course upload DTO extraction | Pass | 34/182 | 21/80 | 19/3 | phase-1b |
| 1C: course progress and query DTO extraction | Pass | 34/182 | 21/80 | 19/3 | phase-1c |
| 2A: shared schema types | Pass | 35/183 | 21/80 | 19/3 | phase-2a |
| 2B: course and nested schemas | Pass | 35/184 | 21/80 | 19/3 | phase-2b |
| 2C: enrolment schema | Pass | 35/185 | 21/80 | 19/3 | phase-2c |
| 2D: learning progress schemas | Pass | 35/187 | 21/80 | 19/3 | phase-2d |
| 2E: course payment schema | Pass | 35/188 | 21/80 | 19/3 | phase-2e |
| 2F: storage media upload schema | Pass | 35/189 | 21/80 | 19/3 | phase-2f |
| 3A: learning controller | Pass | 35/189 | 21/80 | 19/3 | phase-3a |
| 3B: progress controllers | Pass | 35/189 | 21/80 | 19/3 | phase-3b |
| 3C: enrolment controller | Pass | 35/189 | 21/80 | 19/3 | phase-3c |
| 3D: payment controller | Pass | 35/189 | 21/80 | 19/3 | phase-3d |
| 4 resume baseline | Pass | 35/189 | 21/80 | 19/3 | phase-4-resume-baseline |
| 4A-0: upload lifecycle characterization | Pass | 37/225 | 21/80 | 19/3 | phase-4a-0 |
| Existing web test timing repair | Pass | 37/225 | 21/80 | 19/3 | web-current-lesson-timing-repair |
| 4A-1: upload service extraction | Pass | 37/225 | 21/80 | 19/3 | phase-4a-1 |
| 4B-0: enrolment/access characterization | Pass | 38/278 | 21/80 | 19/3 | phase-4b-0 |
| 4B-1: enrolment service extraction | Pass | 38/278 | 21/80 | 19/3 | phase-4b-1 |
| 4C-0: payment boundary characterization | Pass | 39/305 | 21/80 | 19/3 | phase-4c-0 |
| 4C-1: payment service extraction | Pass | 39/305 | 21/80 | 19/3 | phase-4c-1 |

Phase 0A captures 16 controller contracts, 40 DTOs, 20 schemas, 18 registered model tokens and their collection names. It also checks catalogue serialization and representative errors through the real Nest HTTP pipeline. Snapshots normalize timestamps and Nest's randomly generated custom-parameter identifier only; custom-parameter factory behavior remains captured. Two authoring defects (a private class in the DTO registry and the random parameter identifier) were corrected before the checkpoint passed; production code was unchanged.

Detailed command logs and result records are local, ignored artifacts under `test-results/architecture-refactor/`. No credentials are included in this document.

Phase 1A moves `LessonDto`, `CourseModuleDto`, and `CourseDto` into `courses/dto/course.dto.ts` and updates their consumers. Class names and validation decorators are unchanged; all 23 architecture snapshots passed without updates.

Phase 1B moves `UploadDto`, `PartNumbersDto`, `CompletedPartDto`, and `CompleteUploadDto` into `courses/dto/upload.dto.ts`. Import updates are the only consumer changes. All 23 architecture snapshots passed without updates; the two service class bodies and all 11 course DTO class bodies still match the original baseline after line-ending normalization.

Phase 1C moves `ProgressDto`, `CurrentLessonDto`, and `LessonCompletionDto` into `courses/dto/progress.dto.ts`, and `ListCoursesQueryDto` into `courses/dto/course-query.dto.ts`. Both course services now contain no inline DTO declarations or validation-decorator imports. Static discovery confirms exactly 11 DTO declarations across the four DTO files. All 23 architecture snapshots passed without updates; direct source comparison confirms unchanged class bodies for both services and every DTO, normalizing line endings only.

Phase 1 is complete, with one tested commit per checkpoint. API contract changes: **None**. Business logic changes: **None**. Frontend application code, schemas, database registration, and migrations were unchanged by Phase 1. Phase 1 was pushed at `a4adebf` following the user's subsequent request; no merge was performed.

Phase 2 starts from `a4adebf`. Checkpoint 2A moves `Role`, `Level`, and `DIFFICULTIES` into `common/types/domain.types.ts`, and `CourseStatus` into `courses/types/course-status.ts`, retaining compatibility exports. Runtime ownership checks are added, and all 18 registered model schemas are checked by identity. The 61 schema/type/index declarations and central DatabaseModule registration match the Phase 1 source exactly, normalizing line endings only.

The first 2A gate stopped at the existing HTTP fixture's 5-second timeout. The unchanged HTTP assertions passed standalone, and the full gate passed on rerun. No timeout, expected result, or snapshot was changed. Checkpoint 2B was not started until that full gate was green.

Checkpoint 2B moves `Course`, `Lesson`, `CourseModule`, and their schema instances into `courses/schemas/course.schema.ts`. Nested IDs, defaults, refs, timestamps, validators, and declared indexes are unchanged. The compatibility barrel re-exports the canonical instances; all 23 snapshots and central model registration identity checks passed.

Checkpoint 2C moves `Enrolment` and `EnrolmentSchema` into `courses/schemas/enrolment.schema.ts`, including its unique `(userId, courseId)` index. Required fields, refs, source enum, timestamps, registration, and compatibility identity are unchanged.

Checkpoint 2D moves `LessonProgress` and `CourseProgress` to separate files under `courses/schemas/`, preserving both unique compound indexes and the course-progress access-time index. Progress algorithms, service code, access predicates, data, and migrations are unchanged.

Checkpoint 2E moves `Payment` and `PaymentSchema` into `courses/schemas/payment.schema.ts`. Required fields, statuses, unique session ID, sparse unique event ID, timestamps, and schema identity are unchanged. Stripe SDK usage, checkout, validation, webhook semantics, and transaction boundaries were not edited.

Checkpoint 2F moves `MediaUpload` and `MediaUploadSchema` into `storage/schemas/media-upload.schema.ts`, since both avatars and course videos use it. Object fields, statuses, refs, unique/sparse upload ID, owner index, and expiry TTL index are unchanged. Storage adapters, multipart lifecycle, cleanup behavior, path formats, and TTL configuration code were not edited.

Phase 2 is complete with six independent tested commits and eight canonical source files. Completion audit confirms correct ownership and compatibility exports for every moved declaration, all six five-command gates, 23 unchanged snapshots, 35 discovered API suites, and the original web/E2E suite counts. All 61 schema/type/index declarations and the DatabaseModule source remain identical to the Phase 1 baseline, normalizing line endings only. Canonical sources do not import the legacy barrel; barrel and registered model schemas use the exact canonical instances. No schema/data migration or index synchronization was introduced or run for this phase.

API contract changes: **None**. Business logic changes: **None**. Service/controller/DTO code, database registration/migrations/seed, and frontend code remain unchanged. The compatibility barrel stays until the later legacy-cleanup phase. Execution stops before Phase 3; Phase 2 has not been pushed or merged. External Stripe/R2/Google/SMTP/Gemini live verification remains unavailable, as in the isolated baseline.

Phase 3 starts from `fa3d9cb`. Checkpoint 3A moves `LearningController` to `courses/controllers/learning.controller.ts` and updates all consumers, including assessment RBAC and video-removal tests. Controller class bodies, decorators, method order, names, and the complete CoursesModule registration remain identical to Phase 2 after line-ending normalization. All 23 snapshots passed without updates.

Checkpoint 3B moves `LearningProgressController` and `MyLearningProgressController` into separate files in `courses/controllers/`. Module and test imports use their canonical sources. All five commands passed, with all 23 snapshots unchanged and every authenticated desktop journey executed. Direct source comparison confirms unchanged class bodies, decorators, method order, and controller registration.

Checkpoint 3C moves `EnrolmentController` into `courses/controllers/enrolment.controller.ts`. The first gate stopped at the existing mocked web test for the `Current lesson` label; no frontend file changed. That test passed independently with unchanged assertions, followed by a green rerun of the full five-command gate. No expected value, snapshot, timeout, or test skip was changed. Checkpoint 3D did not begin until this gate passed. Controller bodies and module registration still match Phase 2 exactly after line-ending normalization.

Checkpoint 3D moves `PaymentController` into `courses/controllers/payment.controller.ts`. Checkout-status authentication, route metadata, default HTTP statuses, webhook raw body/signature forwarding, and the service calls are unchanged. All known consumers now import canonical controller files. `courses.controller.ts` retains only five compatibility re-exports of the same classes; its removal belongs to Phase 6.

Phase 3 is complete with four independent tested checkpoints and five canonical controller files. Final audit verifies all five exact class bodies, names, decorators, method order, and the complete CoursesModule registration against `fa3d9cb`, normalizing line endings only. All four full gates passed with unchanged API/web/E2E discovery and 23 unchanged snapshots. Services, DTOs, schemas, DatabaseModule, migrations, seed, dependencies, and frontend code were unchanged by Phase 3. No files were deleted. API contract changes: **None**. Business logic changes: **None**.

Execution stops before Phase 4. Phase 3 is ready for human review locally. A user-requested push was attempted, but Git Credential Manager had no usable GitHub credential and the noninteractive retry failed with `could not read Username`. No push succeeded in this run; no merge, force push, squash, or branch deletion was performed. Push can resume after GitHub authentication is available. External live integration verification remains unavailable, as in the isolated baseline.

The user subsequently authorized the remaining phases. Phase 4 resumes from `266e793` with a clean worktree and the local tracking branch at that same revision. The isolated database and API/web instances were restarted; an initial readiness observation timed out while the API was still starting, and the same process was subsequently confirmed ready. The full five-command resume baseline passed before test or production changes.

Checkpoint 4A-0 adds 23 course upload lifecycle tests, 12 storage multipart boundary tests, and one concurrent video-replacement rollback test. These characterize ownership and missing entities, filename/path generation, distinct parts, storage error propagation, response values, cleanup ordering and failures, expiry and owner scoping, provider completion ordering, and uploaded-object verification. Existing video-removal assertions remain intact. A Jest table-shape authoring error was corrected before the tests passed; no production file, assertion from an existing test, snapshot, or timeout was changed. All five gate commands passed with 37 API suites/225 tests, 23 unchanged snapshots, and unchanged web/E2E counts. Storage tests use mocked SDK calls and do not constitute live R2 verification.

The first 4A-1 gate stopped at the same pre-existing mocked `Current lesson` web test race observed in Phase 3C. Course/progress data render before the lesson-selection effect, so waiting for `Completed` does not guarantee that the two current-lesson labels are ready. The extraction was saved separately in Git stash and removed from the worktree before repairing this test. The only change wraps the unchanged `getAllByText('Current lesson')` / `toHaveLength(2)` assertion in the already imported `waitFor`. Production UI, mocks, expected values, snapshots, and timeouts remain unchanged. This is the plan's explicit exception for a pre-existing failing test blocking refactor. The full gate passed on the committed pre-extraction API before restoring the upload extraction; the failed gate log is retained separately.

Checkpoint 4A-1 moves `ownedLesson`, `createUpload`, `uploadPartUrls`, `completeUpload`, `abortUpload`, `removeVideo`, and the filename helper to `courses/services/course-upload.service.ts`. LearningService preserves the public methods as delegates. The provider is registered locally and resolved by the real Nest wiring test; direct-construction tests inject the real extracted service with their existing model/storage mocks. Canonical TypeScript comparison confirms unchanged moved method syntax and every retained course method, including payment and progress. All existing assertions remain present. Logger context stays `LearningService`, with identical messages and cleanup/rollback behavior. Playback and curriculum cleanup remain in the facade for their later checkpoints. The rerun passed all five commands with unchanged discovery, 23 unchanged snapshots, and all authenticated desktop journeys executed.

Checkpoint 4B-0 adds 53 tests before enrolment extraction. The 48-case role/ownership/status/price/enrolment matrix checks `hasCourseAccess`, free enrolment, and learning-mode/preview behavior, including their deliberately different access predicates. Three list-enrolment fixtures preserve existing course-status inclusion, populated fields, ordering, missing-course omission, current-curriculum filtering, and duplicate-progress counting. Two failure cases preserve write-before-notification behavior and the existing propagation of notification failure after persistence. No production code changed. All five gate commands passed with 38 API suites/278 tests, unchanged snapshots, and unchanged web/E2E discovery.

Checkpoint 4B-1 moves `enrolFree`, `listEnrolments`, `hasCourseAccess`, and the unchanged tutor-enrolment notification helper to `courses/services/enrolment.service.ts`. The helper becomes callable by other services for the later paid flow; its body and all other moved methods retain the same canonical TypeScript syntax. LearningService retains its public facade and a temporary private notification delegate for the still-inline payment implementation. No reverse dependency to the facade was introduced. LearningProgressService and its separate access checks are unchanged. Nest wiring resolves the real provider, and direct-construction tests use the real service with their existing mocks. All prior assertions remain intact; all five gate commands passed with unchanged counts and snapshots.

Checkpoint 4C-0 adds 27 payment boundary tests covering currency/metadata mismatches, missing payment/body/signature/secret, replay semantics, lost conditional writes, expired/unrelated events, checkout/status ownership and server-selected checkout data, and transaction/notification order and failures. API discovery is 39 suites/305 tests with all prior assertions and snapshots intact. The standalone `courses.payment-transaction.integration.ts` check additionally compiles the real Nest graph against a new disposable loopback replica-set database. It uses an offline SDK-generated webhook signature and a temporary server-side enrolment validator to induce a real MongoDB insert failure: the payment remains pending with no event ID, no enrolment persists, and no notification is requested. Removing that validator then proves both writes commit before notifications; replay preserves one enrolment and the existing learner-notification retry. The temporary database is dropped in cleanup, with automatic index creation disabled and no index synchronization or migration. These three checks passed separately and after the full five-command gate. The standalone check never silently skips when its explicit environment is missing. Initial test-authoring defects in the assert import and const declarations were corrected before this checkpoint passed; production code was unchanged. Offline Stripe signature verification is not live Checkout/webhook integration evidence.

Checkpoint 4C-1 moves `stripe`, `checkout`, `paymentStatus`, and `fulfilStripeWebhook` into `courses/services/course-payment.service.ts`. Payment and Enrolment remain direct model dependencies within one unchanged Mongo transaction; notification stays after that transaction and the tutor helper is called on EnrolmentService. LearningService keeps its public delegates and removes the now-unused private Stripe/notification helpers and direct payment/enrolment/connection injections. Unit fixtures inject the real extracted provider; private SDK spies now target that provider. One chained spy in the new boundary suite was initially missed and corrected before proceeding; assertions, expected outputs, and production payment behavior were unchanged. Canonical TypeScript comparison proves all retained and extracted method syntax unchanged except the helper's internal receiver, and the original assertions remain intact. All five commands and the three real replica-set checks passed, including rollback and post-commit notifications. No paid persistence is routed through free enrolment or a nested transaction. Logger context and messages remain unchanged.
