# Test and acceptance evidence

Run `pnpm lint`, `pnpm test`, `pnpm typecheck`, and `pnpm build` before a release. The current automated suites cover the fixed recommendation formula, five-attempt assessment window, neutral fallback, difficulty-fit rules, engagement cap, author-versus-admin ownership boundary, progress accessibility markup, and shared frontend formatting.

The July 2026 completion pass also verified all three seeded roles against the live API, consistent denormalized answer counts after migration `004`, a 403 response when an admin attempts to edit another author's content, responsive layouts at 375/768/1440 widths, 44px minimum interaction targets, no horizontal overflow, and no browser console warnings or errors on the audited routes.

Manual/integration evidence should cover:

1. Student registration, verification, refresh/logout, private-route denial, and learning-data deletion.
2. Tutor application approval, question/answer ownership, vote uniqueness, author-only accepted-answer permissions, and admin hide/report moderation.
3. Free enrolment idempotency; Stripe signature, amount/currency/metadata mismatch, duplicate event, cancellation, and successful fulfilment.
4. Firebase upload/playback ownership, MIME/200 MB limits, and no unenrolled playback.
5. Gemini malformed/outage behaviour, tutor approval, quiz score/tag breakdown, and recommendation reproducibility.
6. Keyboard navigation, visible focus, contrast, labelled errors, responsive layout and lesson transcript access.

For academic evaluation, sample 50 generated MCQs with tutor rubric, perform UAT with eight external participants, and retain the requirement-to-test traceability matrix with the stated 90%/100%-critical thresholds.
