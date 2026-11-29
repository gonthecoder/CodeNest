# Security notes

- Passwords and refresh secrets use Argon2id. Refresh cookies are HttpOnly, Secure in production, SameSite=None for cross-origin staging, scoped to `/auth`, and rotated atomically.
- Access tokens expire after 15 minutes and remain in browser memory.
- Google OIDC validates a signed, ten-minute state transaction and a signed ID token, including audience, issuer/expiry through Google's verifier, and the request nonce. Google `email_verified` is required but is not accepted as CodeNest email verification: a new or linked unverified account receives no session until the CodeNest link is completed. Only Student/Tutor identities can link; Admin always requires password authentication.
- Email-verification JWTs use a dedicated production secret and expire after 24 hours. Manual registration and first-time Google onboarding share this one-time CodeNest verification gate. Migration `007-codenest-google-email-verification` resets legacy Google-linked accounts and revokes their refresh sessions so old provider-derived verification state cannot bypass the gate. Resend failures never expose tokens or recipient addresses in logs, and resend responses do not disclose whether an account exists.
- Password-reset JWTs expire after one hour and are bound to the current password hash, so a completed reset invalidates every outstanding link. Reset requests use a generic anti-enumeration response, and a successful reset revokes every active refresh session before changing the password.
- Global throttling is enabled; account and AI endpoints have tighter limits.
- API DTO validation uses whitelist, transform, and `forbidNonWhitelisted`.
- Tutor-owned learning content cannot be edited by Admin. Admin retains approval, catalogue and moderation authority plus limited Student/Tutor lifecycle controls. User management excludes Admin accounts and sensitive identity/session fields; deactivation revokes active refresh sessions.
- SePay Sandbox IPN uses a dedicated secret. CodeNest verifies invoice, amount, currency, and payment status against server-owned state before committing payment and paid access in one transaction. Transaction IDs prevent duplicate recognition.
- R2 is private. Signed URLs are short-lived bearer credentials. Upload records bind owner, target, MIME and expected size; HEAD verification precedes database attachment.
- Markdown raw HTML is ignored by the client renderer.
- Production logs are JSON and must not include passwords, tokens, signed URLs or object credentials.

Known release dependencies: live penetration/security testing, provider credential rotation policy and production monitoring require the staging accounts.
