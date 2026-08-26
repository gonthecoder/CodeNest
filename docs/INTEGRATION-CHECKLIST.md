# Live integration checklist

For every item record date, tester, environment, result and evidence link in `TRACEABILITY.md`.

- Resend SMTP: verified `mail.<domain>`, registration to two mailbox providers, SPF/DKIM evidence, HTML/text content, correct Vercel link, expired/modified token rejection, temporary delivery failure recovery and resend without account enumeration.
- Google: External/Testing consent, Student creation, pending Tutor creation, existing Student/Tutor auto-link, Admin/password-only rejection, cancelled consent, incorrect state/nonce, callback reuse and deactivated account.
- Stripe test: successful Checkout, cancellation, forged signature, wrong amount/currency/metadata and duplicate event.
- R2: avatar confirm, video resume/retry, invalid MIME, over-limit size, CORS rejection, missing ETag, failed HEAD, replacement cleanup and unenrolled playback denial.
- Gemini: valid 1/10-item output, invalid JSON, duplicate options, invalid answer index, provider outage, fallback seed bank and Tutor approve/reject/edit.

Secrets must be stored in Render/Vercel settings or local ignored `.env`, never screenshots or Git.
