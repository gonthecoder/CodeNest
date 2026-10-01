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

Phase 0A captures 16 controller contracts, 40 DTOs, 20 schemas, 18 registered model tokens and their collection names. It also checks catalogue serialization and representative errors through the real Nest HTTP pipeline. Snapshots normalize timestamps and Nest's randomly generated custom-parameter identifier only; custom-parameter factory behavior remains captured. Two authoring defects (a private class in the DTO registry and the random parameter identifier) were corrected before the checkpoint passed; production code was unchanged.

Detailed command logs and result records are local, ignored artifacts under `test-results/architecture-refactor/`. No credentials are included in this document.

Phase 1A moves `LessonDto`, `CourseModuleDto`, and `CourseDto` into `courses/dto/course.dto.ts` and updates their consumers. Class names and validation decorators are unchanged; all 23 architecture snapshots passed without updates.

Phase 1B moves `UploadDto`, `PartNumbersDto`, `CompletedPartDto`, and `CompleteUploadDto` into `courses/dto/upload.dto.ts`. Import updates are the only consumer changes. All 23 architecture snapshots passed without updates; the two service class bodies and all 11 course DTO class bodies still match the original baseline after line-ending normalization.

Phase 1C moves `ProgressDto`, `CurrentLessonDto`, and `LessonCompletionDto` into `courses/dto/progress.dto.ts`, and `ListCoursesQueryDto` into `courses/dto/course-query.dto.ts`. Both course services now contain no inline DTO declarations or validation-decorator imports. Static discovery confirms exactly 11 DTO declarations across the four DTO files. All 23 architecture snapshots passed without updates; direct source comparison confirms unchanged class bodies for both services and every DTO, normalizing line endings only.

Phase 1 is complete, with one tested commit per checkpoint. API contract changes: **None**. Business logic changes: **None**. Frontend application code, schemas, database registration, and migrations were unchanged by Phase 1. Execution stops before Phase 2 as requested; no push or merge has been performed.
