# Architecture

CodeNest is a modular monolith. `apps/web` is a Vite React SPA and `apps/api` is a NestJS REST API. The API owns validation, authorisation, price calculation, fulfilment, and integration secrets; the browser owns only presentation and short-lived access-token state.

## Domain boundaries

- **Auth**: Argon2id local accounts, SMTP verification, Google OIDC, opaque refresh sessions, RBAC.
- **Community**: controlled tags, Q&A, voting, accepted answers, comments, reports and moderation.
- **Learning**: tutor courses, secure Firebase signed URLs, free enrolment, Stripe Checkout and webhook fulfilment, progress.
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
  database/         database.module.ts
  common.ts         guards, role metadata, ownership helper
  common.module.ts  globally available guards
```

`DatabaseModule` owns Mongoose model registration and exports it to the feature modules. `RecommendationsModule` exports only `RecommendationService`, which is consumed by `AssessmentModule`; no controller is imported across domains.

## Data safety

MongoDB unique indexes enforce one vote per target/user, one enrolment per course/user, and one Stripe checkout session/event. Payment access is granted only after the verified webhook. Course video objects are never made public; the API grants temporary signed URLs after authorising the requester.
