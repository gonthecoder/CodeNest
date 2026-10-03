# CodeNest Architecture Refactor Report

## Branch

refactor/modular-architecture-cleanup

Source baseline: 2cab7127f4dc6cbb1c889a4c4af5281641984c18. Implementation through Phase 6B: ff2f8f82dcc81b0412aa6dfd68c083bedb6cc622. This report belongs to the subsequent architecture-documentation commit; use git log to obtain that commit's own hash without a self-referential embedded hash. Publication is verified separately against remote HEAD at handoff. No merge, squash, force push or branch deletion is authorized.

## Baseline

| Command | Original source baseline | Repaired gate before production refactor |
| --- | --- | --- |
| lint | Pass | Pass |
| typecheck | Pass | Pass |
| unit tests | API 32 suites/162 tests; web 21 files/80 tests pass | Same counts, pass |
| build | API/web pass | API/web pass |
| e2e | 16 pass, 3 failures, 3 intentional mobile skips | 19 pass, 3 intentional mobile skips |

The baseline failures were stale authenticated-journey locators, reproduced before production edits. The separate test-only repair selects the exact password label and existing course-action states, retaining enrolment/progress assertions. Details: [baseline record](REFACTOR-BASELINE.md). Node 20.19.0 and pnpm 10.34.5; lockfile unchanged. Disposable MongoDB 8.2 loopback replica set, generated Student/Tutor/Admin accounts, isolated API/web; no user/production data used.

## Completed phases

- [x] Course DTO extraction — 1A, 1B, 1C.
- [x] Course schema extraction — 2A–2F; MediaUpload correctly owned by storage.
- [x] Course controller separation — 3A–3D; five existing classes.
- [x] Upload service extraction — lifecycle tests first, then 4A.
- [x] Enrolment service extraction — role/access matrix first, then 4B.
- [x] Payment service extraction — boundary and real rollback tests first, then 4C.
- [x] Course service cleanup — playback boundary and service/utility placement, 4D.
- [x] Auth domain — DTOs, schemas, controllers and tested profile overview extraction; deep authentication unchanged.
- [x] Community domain — DTOs, shared Tag, schemas and file placement; related writes kept together.
- [x] Assessment domain — DTOs, schemas, contract tests and generation boundary; scoring unchanged.
- [x] Notifications domain — contracts/schema, delivery tests and presenter; persistence/gateway retained.
- [x] Recommendations domain — canonical imports; ranking/query/explanation reviewed and unchanged.
- [x] Admin domain — DTOs, characterization, users/tags/moderation providers; AdminCoursesService retained.
- [x] Legacy cleanup — canonical imports and 11 obsolete compatibility files removed.
- [x] Architecture documentation — actual source layout, testing evidence and this report; Phase 7 gate passed.

Every coded checkpoint has its own commit and a recorded five-command gate. No next checkpoint began before the current failure was resolved. The previous stop requests at Phase 1A/Phase 1 and subsequent requests to continue are respected in the history. [Checkpoint evidence](REFACTOR-CHECKPOINTS.md) records both failed attempts and green reruns.

## Tests after refactor

Phase 7 documentation gate passed sequentially on the completed implementation, including all five required commands and three real replica-set transaction checks. A separate post-commit final verification and remote publication check are performed at handoff.

| Command/check | Actual result |
| --- | --- |
| lint | Pass |
| typecheck | Pass |
| unit tests | API: 44 suites/430 tests; web: 21 files/80 tests, pass |
| architecture snapshots | 23 pass, unchanged since characterization |
| build | API/web pass |
| e2e | 19 pass; 3 intentional authenticated mobile skips; no missing-credential skips |
| real MongoDB transaction/replay | 3 pass, outside Jest |
| focused architecture/DTO gate after legacy removal | 4 suites/43 tests/23 unchanged snapshots pass |

Test discovery and limits: [TESTING.md](TESTING.md), [discovery record](REFACTOR-TEST-DISCOVERY.md). No coverage percentage or external integration pass is inferred from these counts.

Actual REST/MongoDB smoke covered register/development verification/login/profile/privacy/refresh/logout; catalogue/detail/create/edit/review/free enrol/learning/progress/resume; question/answer/comment/vote/accept/report; quiz publish/load/submit/score; notification fetch/read; and admin user/tutor/tag/moderation flows. Actual Socket.IO smoke verified JWT private rooms, persisted payload equality, delivery/read ownership and deleted-entity availability. The known partial-tag failure is separately reported below.

Manual browser UI smoke remained unavailable because webview attachment timed out. Authenticated Playwright and actual REST/Socket.IO checks are not represented as manual UI acceptance. Google/SMTP/Stripe/R2/Gemini live checks are unavailable without configured dev/test credentials. Offline Stripe signatures, mocked SDKs, development verification links and expected unavailable responses are not live provider evidence.

## Commits

- f751b70 test(e2e): repair existing authenticated journey locators
- 2e9c5b0 docs: record architecture refactor baseline
- 79a923a test(api): characterize architecture contracts
- ba515c6 refactor(api): extract course DTOs
- df815f2 refactor(api): extract course upload DTOs
- a4adebf refactor(api): extract course progress and query DTOs
- 219ca47 refactor(api): extract shared schema types
- 32f8ced refactor(api): extract course schema
- fa98015 refactor(api): extract enrolment schema
- 23eabe0 refactor(api): extract learning progress schemas
- d78bce0 refactor(api): extract course payment schema
- fa3d9cb refactor(api): extract storage media upload schema
- f765d2c refactor(api): separate learning controller
- 0c1da87 refactor(api): separate progress controllers
- 8945ee1 refactor(api): separate enrolment controller
- 266e793 refactor(api): separate payment controller
- bf1e4c7 test(api): characterize course upload lifecycle
- 9785216 test(web): await asynchronous current lesson selection
- f5bc467 refactor(api): extract course upload service
- 5d42cda test(api): characterize enrolment and course access
- afca38f refactor(api): extract enrolment service
- 8cd72ed test(api): characterize Stripe fulfilment boundaries
- b6e6404 refactor(api): extract course payment service
- 5195cfc refactor(api): separate course playback access
- c7d37de refactor(api): organize course service files
- b1dc262 refactor(api): extract auth DTOs
- 134b44a refactor(api): extract auth schemas
- 0375703 refactor(api): separate auth profile controllers
- 7efb160 test(api): characterize profile overview
- 75d2f3c refactor(api): extract profile overview service
- a57d751 refactor(api): extract community DTOs
- d4da5cc refactor(api): extract shared tag schema
- 28af747 refactor(api): extract community schemas
- 208557a refactor(api): reorganize community domain
- 2df7681 refactor(api): extract assessment DTOs
- 95cac00 refactor(api): extract assessment schemas
- 9431cc2 test(api): characterize assessment contracts
- 2c3bddb refactor(api): extract assessment generation service
- 876dcad refactor(api): reorganize assessment domain
- 25c5efb refactor(api): extract notification contracts
- 39ffac3 refactor(api): extract notification schema
- a3fda1e test(api): characterize notification delivery
- 476a076 refactor(api): extract notification presentation
- f43a3b0 refactor(api): align recommendation schema imports
- 4b9fc21 refactor(api): extract admin DTOs
- 330d767 test(api): characterize admin moderation
- 5df1eff refactor(api): extract admin users service
- f96b90c refactor(api): extract admin tags service
- f6dece0 refactor(api): extract admin moderation service
- e81594e refactor(api): replace legacy architecture imports
- ff2f8f8 refactor(api): remove legacy architecture exports

The documentation commit containing this report follows the listed implementation commits with message: docs: update architecture documentation. Commits remain separate for review/revert; history is not squashed.

## Important architecture changes

- React SPA → REST API → NestJS feature controllers → services → Mongoose → MongoDB is retained.
- Feature DTO/controller/schema files have canonical ownership. DatabaseModule centrally registers the same 18 model tokens. Tag is shared taxonomy; MediaUpload belongs to storage. Shared Role/Level/DIFFICULTIES remain common types.
- LearningService retains its public facade and course/curriculum orchestration. Upload, enrolment and payment responsibilities have concrete providers. LearningProgressService and its pure computation are moved without rewriting.
- ProfileOverviewService extracts cross-domain aggregation only. QuestionGenerationService extracts Gemini request/parser/validation only. NotificationPresenterService extracts presentation only.
- AdminController directly calls AdminUsersService, AdminTagsService, AdminModerationService and the existing AdminCoursesService.
- No reverse facade dependencies, root MVC folders, repository layer, event bus, new feature or empty architecture folders were introduced.

Source audit against the original baseline verifies all 40 DTO declarations and 15 non-admin controller declarations exactly after line-ending normalization; AdminController differs only in characterized provider injection/call receivers. Seven whole service/gateway class bodies, progress, all 61 schema/type/index statements, and the moved/retained auth/course/assessment/notification/admin logic are preserved. The original API test assertions remain. All 51 completed gate rows through Phase 6B have actual result JSON and nonempty five-command logs. The 23 contract snapshots are unchanged.

Protected-source audit finds no frontend production, migration, dependency/lockfile, deployment, API bootstrap or configuration changes. The only frontend-source-path change is the separately committed test race repair. Original E2E test locator repairs are also test-only.

## Files moved

Paths below are relative to apps/api/src; original class names remain intact.

| Source grouping | Canonical destination |
| --- | --- |
| Eleven inline course DTOs | courses/dto/{course,upload,progress,course-query}.dto.ts |
| Five course controllers | courses/controllers/{learning,learning-progress,my-learning-progress,enrolment,payment}.controller.ts |
| LearningService / LearningProgressService / progress utility | courses/services/{courses,learning-progress}.service.ts; courses/utils/learning-progress.ts |
| Course upload/enrolment/payment methods | courses/services/{course-upload,enrolment,course-payment}.service.ts |
| Course and embedded Lesson/CourseModule, enrolment/progress/payment schemas | courses/schemas/{course,enrolment,course-progress,lesson-progress,payment}.schema.ts |
| MediaUpload | storage/schemas/media-upload.schema.ts |
| Shared Role/Level/DIFFICULTIES; CourseStatus | common/types/domain.types.ts; courses/types/course-status.ts |
| Nine auth DTOs and four controllers | auth/dto/{authentication,profile,avatar}.dto.ts; auth/controllers/ |
| User / RefreshSession; profile aggregation | auth/schemas/{user,refresh-session}.schema.ts; auth/services/profile-overview.service.ts |
| Shared Tag | database/schemas/tag.schema.ts |
| Community DTOs/controller/service/five schemas | community/dto/community.dto.ts; community/controllers/; community/services/; community/schemas/ |
| Assessment DTOs/controller/service/three schemas/generation | assessment/dto/; assessment/controllers/; assessment/services/; assessment/schemas/ |
| Notification DTO/types/schema/presentation | notifications/dto/; notifications/types/; notifications/schemas/; notifications/services/notification-presenter.service.ts |
| Eight admin DTOs and users/tags/moderation methods | admin/dto/; admin/services/{admin-users,admin-tags,admin-moderation}.service.ts |

Imports in consumers, tests, Common, DatabaseModule and seed now reference canonical sources. Seed logic is unchanged. Recommendations and retained small/infrastructure files are reviewed unchanged apart from necessary imports, rather than forcibly reorganized.

## Files deleted

Exactly these 11 export-only compatibility files were removed in Phase 6B, after verifying zero source references:

```text
apps/api/src/schemas.ts
apps/api/src/courses/courses.controller.ts
apps/api/src/courses/courses.service.ts
apps/api/src/courses/learning-progress.service.ts
apps/api/src/courses/learning-progress.ts
apps/api/src/auth/auth.controller.ts
apps/api/src/community/community.controller.ts
apps/api/src/community/community.service.ts
apps/api/src/assessment/assessment.controller.ts
apps/api/src/assessment/assessment.service.ts
apps/api/src/admin/admin.service.ts
```

The actual LearningService facade still exists under courses/services/. The previous generated API output was preserved in ignored test artifacts before a fresh build; none of the removed compatibility modules remains in fresh output. All 536 relative TypeScript imports resolve.

## API contract changes

None.

Names, routes/methods/status, request/response, validation, guards/RBAC, errors and Swagger contracts remain protected by unchanged characterization snapshots and source comparison.

## Business logic changes

None.

Course save → progress → cleanup → notification ordering, distinct access policies, payment single-session transaction/post-transaction notifications, upload rollback semantics, profile filters/privacy, scoring, ranking and related moderation writes remain unchanged. No new migration/index synchronization or provider capability was introduced.

## Existing issues discovered

- Partial PATCH /admin/tags/:id omitting slug/description returns HTTP 500. Original transformed UpdateTagDto owns undefined fields; Object.assign clears required fields. Reproduced using baseline AdminService/UpdateTagDto, original ValidationPipe settings and unchanged compiled schema in a separate disposable database. Production behavior is intentionally unchanged. Full-field updates pass; mock partial-update tests do not cover this real boundary.
- Three stale authenticated E2E locators failed before refactoring; narrow test-only baseline repair committed separately.
- Existing Current lesson web test race blocked refactoring; its unchanged assertion is now awaited, in a separate test-only commit.
- Standalone DTO tests relied implicitly on Nest's reflect-metadata bootstrap. Test-only explicit initialization was added when imports became direct.
- Transient HTTP fixture timeout and the earlier web test race passed standalone/full rerun without changing expectations or timeouts; extraction/wiring authoring failures were repaired within their checkpoint before progressing. Failed logs remain recorded.
- Large frontend ProfilePage, CourseWorkspace and QuestionDetailPage remain follow-up candidates; no production frontend refactor occurred.

## Potential risks

- Live Stripe/R2/Google/SMTP/Gemini and manual UI/staging acceptance remain unverified in this environment.
- Many unit tests use model mocks; real Mongo transaction checks and REST smoke do not establish exhaustive concurrency/database/provider coverage.
- Central registration still permits cross-domain model reads/writes; schema source ownership does not enforce strict data-access boundaries.
- Deep authentication, media adapters, progress/scoring/ranking, migrations and frontend deliberately retain their existing complexity and any pre-existing bugs.
- Dropping import compatibility affects hypothetical external consumers of internal TypeScript paths; all repository consumers were resolved and compiled.
- The known tag partial-update bug remains and requires a separate production fix.

## Recommended follow-up

- Human review of each checkpoint and unchanged contracts before merging.
- Run manual UI, staging and live dev/test provider checks with suitable credentials; record genuine evidence in TRACEABILITY.md.
- Fix partial tag update in a separate change, with real ValidationPipe and MongoDB integration coverage.
- Consider frontend decomposition separately with behavior tests; keep this backend refactor's scope intact.
- Consider tighter model-access ownership only as a separate architectural decision with additional contracts/tests.
- On regression, stop; revert the specific refactor commit on this branch, then rerun gates. Do not reset valid work or alter data/migrations for this source-only refactor.

## Final status

READY FOR HUMAN REVIEW

All implementation/documentation checkpoints are green. Human review and live/manual acceptance remain separate; remote publication still requires an authenticated push and a matching remote HEAD; see the final handoff for its outcome.
