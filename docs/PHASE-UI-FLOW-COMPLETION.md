# Hardening status — August 2026

CodeNest has entered hardening. Must-Have feature slices exist, but the release gate remains open until staging integrations and UAT evidence are complete.

## Completed in this pass

- pnpm/CI version alignment, lint gate, production secret validation and health endpoints.
- Global throttling plus stricter auth/Gemini limits.
- Google ID-token and nonce validation; indexed refresh cookie rotation.
- Strict Tutor ownership for course, quiz and question bank.
- Firebase removal; private R2 avatar upload and resumable multipart course-video flow.
- Mongo-backed media upload lifecycle and Stripe transactional fulfilment.
- Playwright/axe scaffolding, security regression tests, deployment descriptors and FYP evidence templates.

## Open external gates

- Credentials and live smoke results for SMTP, Google, Stripe, R2 and Gemini.
- Public Vercel/Render/Atlas staging environment.
- Tutor review of 50 generated MCQs.
- Eight-participant UAT and SUS evidence.
