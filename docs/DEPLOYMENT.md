# Staging deployment

## 1. Accounts and secrets

Create MongoDB Atlas, Vercel, Render, Cloudflare R2, Google OAuth and Resend projects. Copy `.env.example` names into provider secret stores and keep their values private. Use different 32+ character values for `JWT_ACCESS_SECRET` and `EMAIL_VERIFICATION_SECRET`.

Quiz publication and SePay fulfilment use MongoDB transactions. Atlas provides this support. Allow Render's network access and create a staging-only database user.

## 2. Cloudflare R2

1. Create one private bucket and an object read/write API token scoped to that bucket.
2. Apply `deploy/r2-cors.example.json`, replacing the Vercel placeholder with the exact staging origin.
3. Keep `ETag` exposed: multipart completion requires each part ETag.
4. Configure lifecycle cleanup for incomplete multipart uploads; application upload records expire through Mongo TTL.
5. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET` on Render.

Do not enable a public bucket or custom public domain. Playback uses short-lived signed GET URLs.

## 3. API and database

Create the Render service from `render.yaml`, fill every `sync: false` value, then run:

```powershell
pnpm migrate
```

Use `pnpm seed` only for a disposable demo database. Existing quizzes, including archived ones, and their attempts should remain in place when releasing this change.

Production startup rejects missing/placeholder core secrets. Confirm `/health` returns liveness and `/ready` reports Mongo plus integration configuration without revealing values.

Ollama is optional for deployment and must be on the API host to provide Qwen. Running Ollama on a development laptop does not enable a hosted Render API to reach it. Without Ollama, quizzes and rule-based suggestions remain available. Use the local API and Ollama together for an AI demo.

## 4. Resend SMTP

1. Add `mail.<your-domain>` to Resend and publish the exact SPF/DKIM records shown by its dashboard.
2. Wait for the domain status to become `verified` before UAT; `resend.dev` can only send sandbox messages to the Resend account owner.
3. Create separate API keys for local development and staging.
4. Configure `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465`, `SMTP_USER=resend`, `SMTP_PASS=<API key>`, and `SMTP_FROM=CodeNest <no-reply@mail.<your-domain>>`.
5. Register a real pending account, receive the message, open the Vercel verification URL, then sign in. Preserve a redacted message header as SPF/DKIM evidence.

## 5. Web and callbacks

Deploy the repository to Vercel using `vercel.json`. Set `VITE_API_URL` to the HTTPS Render origin and set Render `WEB_ORIGIN` to the exact Vercel origin.

- Google callback: `https://API_HOST/auth/google/callback`
- Optional SePay Sandbox IPN at `https://API_HOST/payments/sepay/ipn`
- R2 CORS origin: exact Vercel origin

Create one Google OAuth Web application in `External / Testing` mode. Add the UAT accounts as test users and register both callback URIs exactly:

- `http://localhost:3000/auth/google/callback`
- `https://API_HOST/auth/google/callback`

Register `http://localhost:5173` and the exact Vercel origin as authorized origins. Google registration creates Student accounts or pending Tutor applications; Admin must continue using email/password.

## 6. SePay Sandbox demo

1. Back up Atlas before converting an existing catalogue. Stop the old Stripe API, then run `pnpm --filter @codenest/api migrate 017-course-price-vnd` against the intended database. This applies only the VND migration and keeps the original `priceCents` on migrated courses. Verify course counts and prices before starting the new API.
2. Enable the Payment Gateway Sandbox in SePay. Put `SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY`, and a separate random `SEPAY_IPN_SECRET_KEY` in the local `.env`. Keep `WEB_ORIGIN` pointed to the browser's CodeNest URL. [SePay Sandbox](https://developer.sepay.vn/vi/cong-thanh-toan/sandbox)
3. In a separate terminal run `node --env-file=.env scripts/sepay-demo-relay.mjs`. Run `cloudflared tunnel --url http://127.0.0.1:8787` and set `SEPAY_CALLBACK_ORIGIN` to the HTTPS origin printed by the tunnel. Start or restart the API. The relay forwards only the IPN and checkout return routes. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
4. In the SePay Sandbox IPN settings, use `<SEPAY_CALLBACK_ORIGIN>/payments/sepay/ipn`, select **Secret Key**, and enter the same `SEPAY_IPN_SECRET_KEY`. Save and send a test. If the tunnel is restarted, update the origin in both places and restart the API. [SePay IPN](https://developer.sepay.vn/vi/cong-thanh-toan/IPN)
5. Buy a VND 100,000 course with an unenrolled learner and the default 10% fee. Verify one tutor purchase notification, VND 90,000 in Tutor Analytics, and VND 10,000 in Admin's simulated platform fee. Use a fresh checkout to verify cancellation leaves the lesson locked.

## 7. Release checks

Run local CI commands, `pnpm smoke:staging`, then Playwright using all three seeded role credentials. Save dated output or CI links in the traceability matrix.
