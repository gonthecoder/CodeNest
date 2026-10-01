# Architecture refactor baseline

## Revision and environment

- Branch: `refactor/modular-architecture-cleanup`.
- Source baseline: `2cab7127f4dc6cbb1c889a4c4af5281641984c18` (`main`, fast-forward pull already up to date).
- Recorded on 2026-10-01, Asia/Saigon.
- Node: 20.19.0; pnpm: 10.34.5; dependency lockfile unchanged.
- Dedicated MongoDB 8.2 single-member replica set on `127.0.0.1:27018`, database `codenest_refactor_test_20261001`.
- Existing migrations 001–011 and seed ran only against that disposable database.
- Separate API/web instances: `http://localhost:3100` and `http://localhost:5273`.
- Generated test-only Student/Tutor/Admin credentials; no existing account passwords or production data used.
- Google, SMTP, Stripe, R2 and Gemini disabled in the isolated environment. No live integration acceptance claimed.

## Original baseline, before production code changes

| Check | Result |
| --- | --- |
| `pnpm lint` | Pass |
| `pnpm typecheck` | Pass |
| `pnpm test` API | 32 suites, 162 tests passed |
| `pnpm test` web | 21 files, 80 tests passed |
| `pnpm build` | Pass for API/web |
| `pnpm test:e2e` | 16 passed, 3 failed, 3 intentional mobile role skips |

The three authenticated desktop journeys failed before signing in: `getByLabel('Password')` matched both the password input and the existing **Show password** button. After disambiguating that locator, Tutor/Admin passed; Student exposed a second stale locator expecting only **Continue learning**, whereas the existing course action can be **Start learning**, **Continue learning**, or **Review course**.

These failures belong to the unchanged source baseline. They are not regressions from architecture changes. The narrow test-only repair selects the exact password label, recognizes the existing course-action states, and adds an assertion for the learning URL. No application UI, business rule, API, assertion for enrolment, or progress-persistence assertion was changed.

## Repaired gate, before architecture refactoring

All five required commands passed again after the test-only repair:

- Lint: pass.
- Typecheck: pass.
- API: 32 suites, 162 tests passed.
- Web: 21 files, 80 tests passed.
- Build: API/web pass.
- E2E: **19 passed; 3 intentional mobile role skips; no credential-related skips**. All three authenticated desktop journeys executed.

## Reproduction and safety

Use a separate replica set and disposable database, set `MONGODB_URI`, `PORT`, `WEB_ORIGIN`, `VITE_API_URL`, and `E2E_BASE_URL` consistently, and provide all `E2E_STUDENT_*`, `E2E_TUTOR_*`, and `E2E_ADMIN_*` values. Start API/web before Playwright; the current config does not start servers. Build with the normal production build environment.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` after every checkpoint. Restart the isolated API from the newly built code before E2E. Record test discovery counts and inspect the diff before committing. Stop on failure; never hide failures by skipping tests or accepting changed contracts.

Local helper, server logs, failure traces, and credentials are ignored under `test-results/architecture-refactor/`; credentials must not be committed. The existing MongoDB service and root `.env` remain unchanged. Do not rerun migrations or synchronize indexes as a schema-movement check.
