# Must-Have traceability matrix

Status meanings: **Automated** has local regression coverage; **Prepared** needs configured staging; **Pending evidence** needs a human/external run.

| Requirement | Implementation | Evidence | Status |
|---|---|---|---|
| Email/password and refresh | Auth module, Argon2id, indexed rotating session cookie | Auth/security Jest suites | Automated |
| Resend email verification | EmailModule, dedicated 24-hour secret, generic resend and recovery UI for manual and Google onboarding | Email/Auth Jest and auth-page RTL; live SPF/DKIM/inbox checklist | Prepared |
| Google OIDC state/nonce | Signed transaction, Google ID-token verifier, Student/Tutor linking, Admin denial, separate CodeNest verification gate and legacy-account migration | Google security/migration Jest and auth-page RTL; live OAuth checklist | Prepared |
| Tutor approval and RBAC | Admin approval; Tutor-only learning-content routes | RBAC metadata and ownership tests | Automated |
| Admin user lifecycle | Filtered Student/Tutor directory; safe account projection; deactivate/reactivate with refresh-session revocation | Admin service Jest and user-directory RTL suites | Automated |
| Q&A/moderation | Community controller/service and unique vote index | Existing ownership tests; Playwright journey still needed | Prepared |
| Free enrolment/progress | Learning service and progress index | Existing logic; authenticated E2E | Prepared |
| Paid enrolment | Stripe signed webhook and Mongo transaction | Transaction/mismatch Jest tests; live Stripe checklist | Prepared |
| Private video | R2 multipart API, media upload TTL and signed GET | Multipart retry/abort tests; live R2 checklist | Prepared |
| Gemini tutor review | Structured schema, Zod/business validation, draft workflow | Outage/malformed suite and 50-item rubric | Pending evidence |
| Deterministic quiz/recommendation | Assessment and recommendation services | Formula unit tests | Automated |
| Learning-data deletion | Scoped profile deletion | Profile data tests | Automated |
| WCAG/responsive | Semantic components, focus route handling, reduced motion | Axe desktop/mobile suite and manual checklist | Prepared |
| Deployment | Vercel, Render, Atlas descriptors and health endpoints | Staging smoke script | Pending evidence |
| UAT/SUS | UAT protocol | Eight participants and results | Pending evidence |
