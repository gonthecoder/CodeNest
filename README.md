# CodeNest

CodeNest is an English-language learning platform for coding Q&A, tutor-led courses, formative MCQs, and explainable course recommendations.

## Run locally

1. Ensure the local MongoDB Windows service is running on `127.0.0.1:27017`.
2. Copy `.env.example` to `.env` and set the required values. Both workspaces read this root file; `VITE_API_URL` configures the browser's API origin and `WEB_ORIGIN` configures the API's allowed browser origin. This workspace already has a development `.env` ignored by Git.
3. Run `pnpm install`.
4. Run `pnpm migrate` to apply pending versioned, idempotent data migrations.
5. Run `pnpm seed` to upsert the development catalogue and demo accounts.
6. Run `pnpm dev`, then open `http://localhost:5173`. Swagger is at `http://localhost:3000/docs`.

Migrations and demo data are separate: `migrate` safely updates existing data and indexes, while `seed` creates reusable local demonstration records. Applied versions are stored in MongoDB's `schema_migrations` collection.

In development, the app remains usable without Gemini, Stripe, Cloudflare R2, Google OAuth, or SMTP. It exposes clear configuration states and uses approved seeded questions as the AI fallback. Staging/production requires complete Resend SMTP and Google OAuth configuration; Stripe payment and private R2 media flows require their respective environment variables.

## Frontend structure

The React app is feature-oriented: route composition stays in `src/App.tsx`, domain screens live under `src/features`, reusable UI/layout/content components live under `src/components`, API models are in `src/types`, and formatting/error helpers are in `src/utils`.

## Security boundaries

- Passwords use Argon2id; refresh sessions are stored only as hashes.
- Google OIDC verifies a signed state transaction, ID-token signature/issuer/audience/expiry, and nonce. Google `email_verified` proves the provider identity but does not bypass CodeNest verification; new or previously unverified accounts receive a CodeNest verification email before any session is created. New Tutor applicants remain pending, and Admin accounts cannot link Google identities.
- Manual registration and first-time Google onboarding both use the dedicated 24-hour CodeNest verification token and Resend SMTP. Delivery failures preserve the pending account for safe resend.
- Password recovery uses a one-hour, password-bound reset token; responses do not reveal registered addresses and successful resets revoke active refresh sessions.
- The browser never supplies a course price or payment success claim; Stripe webhooks are the fulfilment authority.
- Stripe payment state and paid enrolment are committed in one MongoDB transaction.
- Role checks are enforced by API guards and ownership checks, not only by the frontend.
- Tutor content is tutor-owned; admin authority is limited to approval, tags, reports, moderation, and safe Student/Tutor activation controls.
- R2 buckets stay private. Upload and playback access uses short-lived, operation-specific signed URLs.
- Gemini receives only tutor-selected learning metadata and no direct student identifiers.
- `DELETE /me/learning-data` clears recommendation inputs without deleting public community content.

## Deployment

Use `vercel.json` for the web app and `render.yaml` for the API. Configure `WEB_ORIGIN` exactly to the Vercel origin, Google callback, Stripe webhook (`/payments/stripe/webhook`), SMTP, Gemini, Atlas, and private R2 credentials. See `docs/DEPLOYMENT.md`.

Release checks:

- `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
- `STAGING_API_URL=https://... pnpm smoke:staging`
- `E2E_BASE_URL=https://...` plus seeded role credentials, then `pnpm test:e2e`
