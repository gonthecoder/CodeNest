# Release notes — FYP hardening candidate

- Added production configuration validation, global/request-specific throttling, health/readiness endpoints and JSON production logging.
- Added signed Google state transactions, verified ID-token nonce handling, Student/Tutor onboarding, safe account linking and indexed rotating refresh sessions.
- Added a reusable Resend SMTP email service, dedicated verification-token secret, accessible delivery recovery and enumeration-safe resend responses.
- Admin Google identities are removed by migration and their active refresh sessions are revoked; outstanding verification links signed with the old access secret must be resent.
- Existing refresh cookies are intentionally invalidated by the new indexed cookie format; users sign in once after rollout.
- Restored strict Tutor ownership for course, quiz and question-bank workflows.
- Replaced Firebase with private Cloudflare R2 avatar and resumable video uploads.
- Made Stripe payment/enrolment fulfilment transactional.
- Added security, multipart, RBAC and deployment tests plus Playwright/axe release suites.

This is not yet a final release. Public staging, five live integrations, MCQ evaluation and UAT remain external acceptance gates.
