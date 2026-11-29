# Test and acceptance evidence

## Automated commands

Run these commands sequentially after every refactor checkpoint and stop at the first failure:

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

Lint covers API/web ESLint; typecheck covers both apps; test runs API Jest and web Vitest/RTL; build produces NestJS and Vite production output; E2E runs Playwright desktop/mobile and axe against E2E_BASE_URL. pnpm smoke:staging separately checks health/readiness/capabilities against STAGING_API_URL and is not evidence of provider integration acceptance.

Authenticated Playwright journeys need both email and password for E2E_STUDENT_*, E2E_TUTOR_* and E2E_ADMIN_*. The current config does not start servers: start API/web beforehand and restart the API from the new build before E2E. Missing credentials cause skips, which are not an acceptable refactor gate. The four intentionally excluded authenticated mobile journeys must be reported separately from credential-related skips.

Use disposable data and role accounts for enrolment/progress tests. Transaction checks require a replica set. Never point refactor tests or seed at user/production data. Keep secrets and traces out of commits.

## Ponytail cleanup evidence — 2026-10-10

Baseline was recorded at `aef04e9944c20377aa4b9bd54db6583e913c1c77` before edits: lint, typecheck and production build passed; API had 44 suites / 441 tests / 23 snapshots; web had 21 files / 87 tests; E2E had 20 passes / four intentional authenticated-mobile skips. An initial unconstrained Jest run exceeded the existing five-second HTTP-fixture timeout under parallel load; the sequential baseline rerun passed without changing test timeouts or snapshots.

| Final check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Pass, pnpm 10.34.5 |
| `pnpm lint` / `pnpm typecheck` | Pass, API and web |
| `pnpm test --maxWorkers=2` | API: 44 suites / 441 tests; web: 21 files / 94 tests |
| Architecture snapshots | 23 passed, unchanged |
| `pnpm build` | Pass, production API and web |
| `pnpm test:e2e --workers=1` | 20 passed; four configured authenticated-mobile skips; no missing-credential skips |
| Real replica-set payment checks | Three passed: rollback, commit-before-notification, replay |
| CSS comparisons | 34 desktop/mobile scenes; all computed styles identical |

Notification tests cover 40 → 41 items across three pages with one/two pages initially cached, repeated socket events, unread filtering, reconnect, stable profile edits and failed/successful read actions. Avatar tests render the actual profile page and cover both upload/removal locks, missing avatar, cancellation, retry, session update and public-profile invalidation. The existing service access, payment, upload and cleanup tests now call the owning service. Learning access tests require exactly `{ course, preview }` and assert no lesson-progress read; frontend tests retain completion/resume behavior and ensure tutor previews neither read nor write progress.

All 71 repeated top-level CSS selectors were reviewed. Removed 164 superseded declarations / 210 lines without moving rules; 54 repeated selectors remain to preserve distinct properties and cascade order. Screens cover public catalogue/auth/community pages, profile, studio, admin, learning, notifications, modal, focus, hover and disabled controls at 1280×900 and 393×851. Across 60,393,279 pixels, 50 differ by at most two channel levels at antialiased edges. Native select text briefly rendered differently in one capture; unchanged-CSS control and repeated capture confirmed the baseline rendering.

Production source diff against the baseline is +81 / −533 lines (452 fewer), including CSS and excluding tests, manifests, lockfile and docs. Web drops three direct dependencies (`react-hook-form`, `@hookform/resolvers`, `zod`); the lockfile removes three resolved packages, while API Zod remains for Gemini validation. No dependency versions, schema, indexes or migration files changed.

Evidence is stored outside source in ignored `test-results/ponytail-six/`: baseline/final command logs, `transaction.log`, `css-selector-audit.md`, `visual-summary.json` and `visual/{before,after}/` screenshots/computed styles. Tests use isolated role accounts and a disposable database on the loopback replica set; they do not exercise live Stripe/R2/Google/SMTP/Gemini providers. External clients of `/learn` were not checked: API/web must release together, and any external consumer of the removed raw `progress` field must update.

## Previous refactor evidence — 2026-10-04

| Check | Completed implementation/documentation gate, Phase 7 |
| --- | --- |
| Lint | Pass |
| Typecheck | Pass |
| API Jest | 44 suites / 430 tests passed |
| Web Vitest/RTL | 21 files / 80 tests passed |
| Architecture snapshots | 23 passed, unchanged |
| Production build | API and web passed |
| Playwright/axe | 19 passed / 3 intentional mobile role skips |
| Real replica-set payment checks | 3 passed separately from Jest |

All authenticated desktop journeys executed. Public accessibility covers eight routes on desktop and mobile. This evidence uses Node 20.19.0, pnpm 10.34.5, a dedicated MongoDB 8.2 replica set on loopback port 27018, isolated API port 3100 and web port 5273. Existing migrations 001–011 and seed were used only for disposable baseline setup; schema moves did not run migrations or sync indexes.

Phase 7 and final verification results are recorded in [checkpoint history](REFACTOR-CHECKPOINTS.md) and the [refactor report](ARCHITECTURE-REFACTOR-REPORT.md). Full command logs/results are local ignored artifacts under test-results/architecture-refactor/. Counts describe actual executed tests, not coverage percentages or proof of all external systems.

## Covered refactor risks

- Contracts: 16 controllers, 40 DTOs, 20 schemas, 18 registered model tokens/collections, guards/roles/routes/status/parameters/throttle/Swagger and validation metadata; real Nest HTTP serialization/error fixtures. Swagger alone is not the contract oracle.
- Real Nest provider compilation; canonical schema identity, embedded schemas, defaults/refs/indexes and decorator definitions. The 20 ownership cases no longer depend on a compatibility barrel.
- Course review/curriculum/progress, retained embedded IDs/media paths, upload lifecycle and cleanup/rollback failures, concurrent replacement, access/enrolment matrix across roles and course states, tutor preview isolation, completion/resume and notification failures.
- SePay checkout signing and ownership, fee snapshots, IPN key/body/amount/currency checks, return outcomes, replay, transaction rollback and deduplicated notifications.
- Authentication/security/OAuth/email/reset/privacy/session behavior; overview aggregation across domains, missing records, score-map representations and public-field privacy.
- Community votes/comments/answers/reports; assessment generation request/parser/errors, safe quiz payload, scoring/tagScores and submit side effects.
- Notification dedupe/bulk emit-only-new, recipients, entity availability, avatar-signing failures, read ownership and private Socket.IO transport.
- Admin users/tutor decisions/session revocation, tag CRUD/duplicate mapping and moderation counters/accepted-answer cleanup; existing recommendation formula and deterministic ordering.

Most API unit tests still instantiate services using mocked models. They are supplemented, not replaced, by Nest wiring, real HTTP fixtures, actual REST/Socket.IO smoke and real MongoDB transaction checks. They do not prove every database/provider behavior.

## All real MongoDB checks at once

Start the one-node replica set from the "Public course security check" section below, then run all four checks (course security, payment transaction, student reviews, tutor analytics) with one URI:

```bash
INTEGRATION_TEST_MONGODB_URI='mongodb://127.0.0.1:27117/?replicaSet=rs0' pnpm --filter @codenest/api test:integration
```

The runner derives the disposable database name each check requires, so every check's own guard still applies. It runs them in order and exits non-zero if any fails.

Without Docker, a locally installed MongoDB server works too. Start a separate throwaway `mongod`, on another port than the installed service and with its own empty data folder, then initiate it once (`rs.initiate(...)` as below, or the equivalent `replSetInitiate` admin command):

```bash
mongod --replSet rs0 --port 27117 --bind_ip 127.0.0.1 --dbpath <empty-temp-folder>
```

Stop it with the `shutdown` admin command and delete the folder afterwards.

## Real MongoDB payment checks

```text
pnpm --filter @codenest/api exec ts-node src/courses/courses.payment-transaction.integration.ts
```

Set `REFACTOR_TEST_MONGODB_URI` to a loopback `codenest_refactor_test_*` replica-set database. The check creates and drops its own fixture database. A MongoDB validator rejects the enrolment insert to verify rollback. A second attempt verifies that both writes commit before notifications and that the fee split remains 90,000 ₫ for the tutor and 10,000 ₫ for CodeNest. Replaying the SePay IPN fixture leaves one enrolment and one persisted notification per recipient. Provider delivery is covered separately through SePay Sandbox.

## Public course security check

`pnpm --filter @codenest/api test:course-security` starts the real Nest app against a disposable MongoDB replica set and checks that public, profile, enrolment and learning responses never contain transcripts, storage keys or moderation fields, and that revoked courses are closed to enrolled learners.

Start a one-node replica set (needs Docker), run the check, then remove it:

```bash
docker run -d --name codenest-rs -p 27117:27117 mongo:7 mongod --replSet rs0 --port 27117 --bind_ip_all
docker exec codenest-rs mongosh --port 27117 --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27117'}]})"
COURSE_SECURITY_TEST_MONGODB_URI='mongodb://127.0.0.1:27117/codenest_test_course_security?replicaSet=rs0' pnpm --filter @codenest/api test:course-security
docker rm -f codenest-rs
```

The script refuses any other URI shape, creates its own random database and drops it at the end. It prints `PASS ...` on success.

## Local smoke and existing issues

Actual REST API/MongoDB smoke exercised registration/development verification/login/profile/privacy/refresh/logout; catalogue/detail/tutor authoring/review/free enrolment/learning/progress/resume; Q&A/comment/vote/accept/report; quiz publish/load/submit/score; and admin taxonomy/users/tutor decisions/moderation. Actual Socket.IO smoke checked JWT-selected private rooms, delivery matching the stored REST payload, read ownership/read state and unavailable deleted entities.

Manual browser UI smoke was unavailable because browser webview attachment timed out. REST/Socket.IO smoke and authenticated Playwright are reported as their actual modes of verification, not as manual UI acceptance.

The original baseline's three authenticated E2E locator failures were repaired before production refactoring. An existing web test race was separately repaired by awaiting its unchanged Current lesson assertion. Standalone DTO fixtures now explicitly initialize reflect-metadata instead of relying on indirect Nest imports. Failure logs and reruns remain recorded; no golden contract snapshot was accepted anew to hide a behavior change.

A real partial PATCH /admin/tags/:id omitting slug/description still returns HTTP 500: transformed DTO instances own those undefined fields, and Object.assign clears required fields before save. This was reproduced with baseline AdminService/UpdateTagDto and original ValidationPipe options in a disposable database. Full-field updates pass. The production bug is intentionally unchanged; mock-based partial-update tests are insufficient evidence of the real HTTP boundary. Fix it separately with ValidationPipe/Mongo integration coverage.

## Evidence still requiring external systems

- Google redirects and verified ID tokens with a real OAuth client on localhost/staging.
- SMTP/Resend domain SPF/DKIM, verification/password-reset delivery and completion at real mailbox providers.
- SePay Sandbox checkout, callback outcomes and IPN delivery from SePay.
- R2 multipart/CORS/ETag/HEAD/replacement and enrolled playback.
- Local Ollama and Qwen live evaluation for Learning Advisor and accepted-roadmap suggestions, plus the rule-based fallback check.
- Manual UI smoke, staging acceptance, eight-participant UAT, SUS/task completion and recommendation relevance.

Google, SMTP, Stripe, R2 and Gemini credentials were disabled in the isolated refactor environment. Mock/offline tests, unavailable responses and development verification links are not live provider passes. Record later live results in docs/TRACEABILITY.md. See [baseline](REFACTOR-BASELINE.md), [test discovery](REFACTOR-TEST-DISCOVERY.md) and [checkpoint history](REFACTOR-CHECKPOINTS.md) for reproducible evidence and limitations.
