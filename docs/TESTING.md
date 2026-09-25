# Test and acceptance evidence

## Automated commands

- `pnpm lint`: ESLint for API and web.
- `pnpm typecheck`: strict TypeScript checks for both apps.
- `pnpm test`: Jest and Vitest unit/component suites.
- `pnpm build`: NestJS and route-split Vite production builds.
- `pnpm test:e2e`: Playwright desktop/mobile and axe checks against `E2E_BASE_URL`.
- `pnpm smoke:staging`: `/health`, `/ready`, and capability checks against `STAGING_API_URL`.

Authenticated Playwright journeys require `E2E_STUDENT_*`, `E2E_TUTOR_*`, and `E2E_ADMIN_*`. Missing credentials intentionally skip authenticated journeys; a skipped release-gate run is not acceptance evidence.

## Covered regression risks

- Recommendation weights, five-attempt window, neutral fallback, difficulty fit, engagement cap, and deterministic tie order.
- Author/admin moderation boundary and tutor-only course/question-bank route metadata.
- Production Resend/Google secret-group validation, dedicated verification secret, SMTP delivery failure, indexed refresh-session lookup/rotation, signed Google transaction and nonce rejection.
- Google Student/pending-Tutor creation, verified-account linking, separate CodeNest verification before session creation, delivery-failure recovery, Admin/deactivated denial, safe callback errors and role-aware frontend registration.
- Verification-token URL cleanup, valid/expired/wrong-type handling, idempotent completion and resend anti-enumeration.
- Password-reset anti-enumeration, one-hour token purpose/version checks, refresh-session revocation, URL cleanup, confirmation validation and accessible recovery routes.
- Stripe amount/metadata validation and shared Mongo transaction for payment/enrolment.
- Multipart part completion, retry, abort, and accessible upload progress.
- Profile privacy/data-deletion behaviour, formatting, and semantic progress markup.
- Learning progress first access, manual/automatic completion, idempotency, curriculum changes, per-user access for Student/Tutor/Admin, Tutor-owned course preview isolation, resume destinations and optimistic UI rollback.
- Admin Student/Tutor grouping, escaped search/filter queries, account-status confirmation, Tutor approval and refresh-session revocation.

## Evidence still requiring external systems

- Google redirect and verified ID token against the External/Testing OAuth client on localhost and staging.
- Resend domain SPF/DKIM, delivery to two mailbox providers and verification-link completion.
- Resend password-reset delivery and completion against a real staging mailbox.
- Stripe CLI/test Checkout success, forged signature, cancellation, and replay.
- R2 multipart upload, CORS/ETag exposure, HEAD confirmation, replacement, and enrolled playback.
- Gemini valid/malformed/outage checks plus the 50-item tutor evaluation.
- Eight-participant UAT, SUS, task completion, and recommendation relevance.

Record live results in `docs/TRACEABILITY.md`; never mark a fallback demo as a passed integration.

## Latest local evidence — 2026-08-28

- `pnpm lint`, `pnpm typecheck`, and `pnpm build`: passed.
- API Jest: 12 suites, 53 tests passed.
- Web Vitest/RTL: 6 files, 19 tests passed, including progressive resend disclosure plus accessible Quiz Builder topic and approved-question selection.
- Playwright/axe: 12 desktop/mobile public-page checks passed, including Login and Register; no serious/critical violations or horizontal overflow.
- Mongo migrations through `007-codenest-google-email-verification`: applied successfully to the local database. Migration `007` is unit-tested and must also be applied to each deployed environment before live acceptance.
- Local `/ready` and `/auth/capabilities`: Mongo ready; SMTP and Google remain `false` because real credentials are not present. This is not live integration evidence.
