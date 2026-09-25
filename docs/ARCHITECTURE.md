# Architecture

CodeNest is a modular monolith. `apps/web` is a Vite React SPA and `apps/api` is a NestJS REST API. The API owns validation, authorisation, price calculation, fulfilment, and integration secrets; the browser owns only presentation and short-lived access-token state.

## Domain boundaries

- **Auth**: Argon2id local accounts, dedicated EmailModule with Resend SMTP verification, Student/Tutor Google OIDC, opaque refresh sessions, RBAC.
- **Community**: controlled tags, Q&A, voting, accepted answers, comments, reports and moderation.
- **Learning**: tutor courses, private R2 multipart upload/signed playback, free enrolment, transactional Stripe webhook fulfilment, per-lesson watch/completion facts and course-level resume sessions. Student, Tutor and Admin accounts can enrol in other users' courses and track only their own progress; a Tutor's own course uses a read-only preview without progress writes.
- **Assessment**: Gemini JSON drafts plus server validation, tutor review, approved question bank, deterministic quiz scoring.
- **Recommendations**: live calculation from selected tags, recent tag-level quiz results, skill-level fit and related progress; Gemini may phrase evidence but cannot rank courses.

## NestJS module layout

The API uses feature modules. Each domain owns a controller (HTTP contract), service (business rules), and module (dependency boundary). `AppModule` only composes infrastructure and feature modules; it does not contain domain controllers or services.

```text
apps/api/src/
  auth/             auth.controller.ts, auth.service.ts, auth.module.ts
  community/        community.controller.ts, community.service.ts, community.module.ts
  courses/          courses.controller.ts, courses.service.ts, courses.module.ts
  assessment/       assessment.controller.ts, assessment.service.ts, assessment.module.ts
  recommendations/  recommendation.controller.ts, recommendation.service.ts, recommendations.module.ts
  admin/            admin.controller.ts, admin.service.ts, admin.module.ts
  storage/          private R2 adapter and upload lifecycle
  health/           liveness/readiness contract
  database/         database.module.ts
  common.ts         guards, role metadata, ownership helper
  common.module.ts  globally available guards
```

`DatabaseModule` owns Mongoose model registration and exports it to the feature modules. `RecommendationsModule` exports only `RecommendationService`, which is consumed by `AssessmentModule`; no controller is imported across domains.

## Data safety

MongoDB unique indexes enforce one vote per target/user, one enrolment and one course-progress session per course/user, one lesson-progress fact per course/user/lesson, and one Stripe checkout session/event. Progress percentage and status are derived from the current curriculum so tutor lesson changes cannot leave stale completion percentages. Payment and enrolment updates share a MongoDB transaction. `mediaUploads` binds each temporary upload to its owner, course, lesson, expected MIME/size, provider upload ID and TTL. Course videos are never public; the API grants temporary signed URLs only after ownership or enrolment checks.

Refresh cookies use `sessionId.secret`: MongoDB performs an indexed session lookup and Argon2id verifies only that session's secret. Rotation revokes the old session atomically before issuing a replacement.
