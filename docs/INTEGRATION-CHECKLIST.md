# Live integration checklist

For every item record date, tester, environment, result and evidence link in `TRACEABILITY.md`.

- Resend SMTP: verified `mail.<domain>`, registration to two mailbox providers, SPF/DKIM evidence, HTML/text content, correct Vercel link, expired/modified token rejection, temporary delivery failure recovery and resend without account enumeration.
- Google: External/Testing consent, Student creation, pending Tutor creation, existing Student/Tutor auto-link, Admin/password-only rejection, cancelled consent, incorrect state/nonce, callback reuse and deactivated account.
- SePay Sandbox: successful checkout, cancellation, invalid IPN secret, wrong amount or currency, duplicate event, one tutor notification, and a VND 100,000 sale splitting into VND 90,000 tutor revenue and VND 10,000 platform fee.
- R2: avatar confirm, video resume/retry, invalid MIME, over-limit size, CORS rejection, missing ETag, failed HEAD, replacement cleanup and unenrolled playback denial.
- Assessment: tutor authors and approves a question, publishes a quiz, duplicates and archives it, and checks that existing attempts and scores remain available. Verify a question used in a quiz cannot be edited or rejected.
- Ollama + Qwen: accept a roadmap, submit a quiz, and request suggestions for unfinished courses in that roadmap. Repeat with Ollama stopped and verify the rule-based list remains available without delaying the quiz score.

Secrets must be stored in Render/Vercel settings or local ignored `.env`, never screenshots or Git.
