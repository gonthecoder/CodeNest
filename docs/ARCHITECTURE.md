# Architecture

CodeNest uses feature-based modular layered architecture. apps/web is a Vite React SPA; apps/api is a NestJS modular monolith. The API owns validation, authorization, price calculation, fulfilment and integration secrets. The browser owns presentation and short-lived access-token state.

```text
React SPA → API client → NestJS REST API
                            Controller → Service → Mongoose Model → MongoDB
```

The notification gateway also delivers persisted notifications over Socket.IO. Controllers retain HTTP contracts and delegate to services; services retain business rules and model access. This is not classic MVC with server-rendered views.

## Source layout

```text
CodeNest/
  apps/web/                     React SPA, feature pages, API client
  apps/api/src/
    auth/
      controllers/              AuthController and three profile controllers
      dto/                      authentication, profile, avatar
      schemas/                  User, RefreshSession
      services/                 ProfileOverviewService
      auth.service.ts           authentication/session and profile facade
      avatar.controller.ts      existing avatar HTTP boundary
      avatar.service.ts         existing avatar lifecycle
      auth.module.ts
    courses/
      controllers/              five existing controller classes
      dto/                      course, upload, progress, course queries
      schemas/                  Course, Enrolment, Payment, two progress models
      services/                 LearningService, upload, enrolment, payment, progress
      types/                    CourseStatus
      utils/                    summarizeLessonProgress
      courses.module.ts
    community/
      controllers/              CommunityController
      dto/                      six existing DTO/query classes
      schemas/                  Question, Answer, Comment, Vote, Report
      services/                 CommunityService
      community.module.ts
    assessment/
      controllers/              AssessmentController
      dto/                      generation, questions, quiz, attempt
      schemas/                  QuestionBankItem, Quiz, QuizAttempt
      services/                 AssessmentService, QuestionGenerationService
      assessment.module.ts
    notifications/
      dto/                      NotificationQueryDto
      schemas/                  Notification
      services/                 NotificationPresenterService
      types/                    notification contracts and stored-record type
      notifications.controller.ts, notifications.service.ts
      notifications.gateway.ts, notifications.module.ts
    recommendations/            existing controller, service, pure ranking logic, module
    admin/
      dto/                      administration and course-moderation DTOs
      services/                 AdminUsersService, AdminTagsService, AdminModerationService
      admin.controller.ts       calls four concrete administration providers
      admin-courses.service.ts  existing course moderation
      admin.module.ts
    database/
      schemas/                  shared Tag taxonomy
      database.module.ts        centralized model registration
      migrations/               existing migrations, unchanged by refactor
    common/types/               Role, Level, DIFFICULTIES
    common.ts, common.module.ts  guards, roles and ownership infrastructure
    storage/                    private R2 adapter; schemas/MediaUpload
    email/                      email delivery infrastructure
    health/                     liveness/readiness
```

Folders exist only where a real responsibility needs them. Existing small controllers and infrastructure services need not move for visual uniformity. Legacy schemas.ts and temporary controller/service compatibility files have been removed; consumers import canonical sources directly.

## Domain boundaries and dependencies

| Feature | Direct module dependencies | Main responsibility |
| --- | --- | --- |
| Auth | Database, Storage, Email, Notifications | Accounts, sessions, profile and avatars |
| Courses | Database, Storage, Notifications | Courses, authoring/review orchestration, learning and enrolment/payment/media |
| Community | Database, Notifications | Q&A, comments, votes and reports |
| Assessment | Database, Recommendations, Notifications | Tutor-authored questions, quiz publication and archive, and deterministic scoring |
| Notifications | Database, Storage | Persistence, recipients, presentation and realtime delivery |
| Recommendations | Database | Rule-based course ranking and evidence explanations |
| Learning Advisor | Database, Courses, Assessment | Roadmap proposals and on-demand course selection with local Qwen via Ollama |
| Admin | Database, Notifications | User/tutor decisions, taxonomy and content/course moderation |
| Storage | Database | Existing object-storage and upload lifecycle |

Common guards use current database user state. Health checks use MongoDB, storage and email infrastructure. AppModule composes these modules. RecommendationsModule exports RecommendationService for assessment; NotificationsModule exports NotificationsService for its consumers. Extracted services do not depend back on their facade or presenter caller.

Source ownership is clearer, but cross-domain model reads intentionally remain. ProfileOverviewService aggregates learning, assessment and community data. Notifications select recipients and present related entities. Admin writes moderation data directly. This refactor does not introduce repository adapters, an event bus or stricter model-access policies.

## Schema ownership and registration

DatabaseModule still registers all **18 model tokens** and exports MongooseModule. Relocation changes source ownership, not collection names, model tokens, indexes or database permissions.

| Owner | Registered models |
| --- | --- |
| Auth | User, RefreshSession |
| Courses | Course, CourseProgress, Enrolment, Payment, LessonProgress |
| Community | Question, Answer, Comment, Vote, Report |
| Assessment | QuestionBankItem, Quiz, QuizAttempt |
| Notifications | Notification |
| Storage | MediaUpload, shared by avatars and course videos |
| Database/shared taxonomy | Tag |

Lesson and CourseModule are embedded course schemas, not separately registered models. Role, Level and DIFFICULTIES live in common/types/domain.types.ts; CourseStatus belongs to courses; notification types belong to notifications. Canonical schemas import other canonical contracts directly.

Defaults, validation, refs, embedded IDs, timestamps, unique/partial/sparse/TTL/text/compound indexes and decorator metadata are preserved. The migration-managed googleId_1 index remains migration-owned. No new data migration or index synchronization accompanies this refactor.

## Service boundaries and behavior invariants

LearningService owns course CRUD/list/detail/mine/publish, learning-space access and curriculum orchestration. Controllers call CourseUploadService for uploads/playback, EnrolmentService for free enrolment/listing, CoursePaymentService for checkout/webhooks and LearningProgressService for progress directly. LearningService uses EnrolmentService for its learning-space access check. Course edits keep the original order: save course → reconcile progress → clean media → notify.

Access checks retain their distinct purposes. General course access permits the owner or an enrolled user. Progress requires a published course and enrolment; tutor preview of an owned course does not read or write progress. Student, Tutor and Admin accounts can learn another tutor's course. These predicates are not merged into a new universal policy.

`GET /courses/:id/learn` returns only `{ course, preview }`, without querying lesson progress. Learners fetch completion and resume data from `GET /courses/:id/progress`; owner tutor previews do not fetch progress. API and web must ship together: clients using the removed raw `progress` field must switch to the progress endpoint.

CoursePaymentService signs SePay Sandbox checkout using the server-owned VND price and records the fee split on the pending Payment. An authenticated IPN verifies the invoice, payment status, amount and currency before updating Payment and Enrolment in one MongoDB transaction. Tutor and learner notifications are deduplicated after commit.

CourseUploadService retains await/catch ordering, ownership checks, conditional video replacement/removal, rollback and cleanup. Avatar and video cleanup intentionally retain different failure semantics. R2 algorithms, path formats and URL TTL are unchanged.

AuthService retains authentication, Google OAuth, cookie/session, email verification, password-reset and existing profile behavior. ProfileOverviewService only extracts overview/contribution aggregation; AuthService keeps its overview facade. AvatarService still depends on AuthService, with no reverse dependency.

AssessmentService owns tutor-authored drafts, approval, publication, archival and scoring. Published quizzes retain their question references and prior attempts. A question referenced by any quiz cannot be edited or change status. Quiz submission persists the attempt, then sends the result notification and returns rule-based recommendations using the existing ranking formula.

Learning Advisor uses the shared Ollama provider for roadmap proposals and optional post-quiz course selection. The latter is a separate read-only request, limited to unfinished and available courses in the accepted roadmap. The quiz result is already available by the time the learner requests it. If Qwen is unavailable or returns invalid references, the original rule-based suggestions remain available.

NotificationPresenterService owns response presentation and entity availability. NotificationsService retains persistence, dedupe, recipients, read state and gateway emission. The gateway retains JWT authentication, private room naming and notification:new. AdminController uses AdminUsersService, AdminTagsService, AdminModerationService and the existing AdminCoursesService directly; related moderation writes remain together. CommunityService retains vote/counter/accepted-answer/report operations together.

## Data safety and retained scope

MongoDB indexes enforce one vote per target/user, one enrolment/course-progress session per course/user, one lesson-progress fact per course/user/lesson, and unique payment invoice and transaction identifiers. Progress is derived from the current curriculum. Temporary MediaUpload records retain owner/context/MIME/size/provider ID and TTL. Private course videos use signed URLs after existing access checks.

Refresh cookies retain sessionId.secret, indexed session lookup, Argon2id verification and rotation semantics. No frontend routing/state/UI, dependency versions, deployment configuration, seed behavior, migrations, progress computation, quiz scoring or recommendation formula changed. Existing bugs are recorded separately instead of silently changing rules.

See [testing evidence](TESTING.md), [checkpoint history](REFACTOR-CHECKPOINTS.md), and the [refactor report](ARCHITECTURE-REFACTOR-REPORT.md) for validation, known issues and limits of external verification.
