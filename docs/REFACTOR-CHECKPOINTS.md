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
