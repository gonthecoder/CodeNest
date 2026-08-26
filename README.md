# CodeNest

CodeNest is an English-language learning platform for coding Q&A, tutor-led courses, formative MCQs, and explainable course recommendations.

## Run locally

1. Ensure the local MongoDB Windows service is running on `127.0.0.1:27017`.
2. Copy `.env.example` to `.env` and set the required values. This workspace already has a development `.env` ignored by Git.
3. Run `pnpm install`.
4. Run `pnpm migrate` to apply pending versioned, idempotent data migrations.
5. Run `pnpm seed` to upsert the development catalogue and demo accounts.
6. Run `pnpm dev`, then open `http://localhost:5173`. Swagger is at `http://localhost:3000/docs`.

Migrations and demo data are separate: `migrate` safely updates existing data and indexes, while `seed` creates reusable local demonstration records. Applied versions are stored in MongoDB's `schema_migrations` collection.

The app remains usable without Gemini, Stripe, Firebase, Google OAuth, or SMTP. It exposes clear configuration states and uses approved seeded questions as the AI fallback. Stripe payment and Firebase video flows require their respective environment variables.

## Frontend structure

The React app is feature-oriented: route composition stays in `src/App.tsx`, domain screens live under `src/features`, reusable UI/layout/content components live under `src/components`, API models are in `src/types`, and formatting/error helpers are in `src/utils`.

## Security boundaries

- Passwords use Argon2id; refresh sessions are stored only as hashes.
- The browser never supplies a course price or payment success claim; Stripe webhooks are the fulfilment authority.
- Role checks are enforced by API guards and ownership checks, not only by the frontend.
- Gemini receives only tutor-selected learning metadata and no direct student identifiers.
- `DELETE /me/learning-data` clears recommendation inputs without deleting public community content.

## Deployment

Deploy `apps/web` to Vercel and `apps/api` to Render. Configure the API's `WEB_ORIGIN` exactly to the Vercel origin, set HTTPS secrets in each host, configure the Google redirect URL, Stripe webhook URL (`/payments/stripe/webhook`), and Firebase service account variables.
