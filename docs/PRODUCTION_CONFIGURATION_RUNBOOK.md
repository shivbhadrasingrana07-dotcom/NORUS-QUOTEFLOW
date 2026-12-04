# Production Configuration Runbook — NORUS QUOTEFLOW

> **Purpose:** Authoritative reference for configuring NORUS QUOTEFLOW in `NODE_ENV=production` across **Staging** (`staging.*`) and **Production** (`app.*` / canonical domain).
> **Security Rule:** Store all secrets exclusively in Google Secret Manager (or equivalent encrypted secret store). Never paste live secrets into `.env` files committed to Git, shell history, CI logs, or documentation.

---

## 1. Prerequisites & Responsible Roles

- **Prerequisites:** Provisioned Cloud SQL PostgreSQL 15+ instance (`postgres:16` recommended), private S3/Cloudflare R2 bucket, Resend verified sending domain, Firebase project `favorable-emblem-zxq1s`, and Gemini API key.
- **Responsible Roles:** Infrastructure / DevOps Engineer (provisioning, `npm run staging:preflight`, Secret Manager bindings) + Security Reviewer (secret separation, CORS/CSP/trust-proxy audit).

---

## 2. Fail-Closed Production Startup Behavior & Preflight Command

Before deploying any Cloud Run revision, validate the runtime configuration offline without printing secrets:
```bash
npm run staging:preflight -- --env=staging
# Or before production cutover:
npm run staging:preflight -- --env=production
```
Preflight validates config presence, URL schemes, secret distinction, migration files, and staging-vs-production isolation (reporting `PASS` / `FAIL` / `WARNING` and `connectivityVerified: false` to clarify live services are not probed offline).

When `NODE_ENV="production"`, `server.ts` enforces strict startup validation before accepting traffic (`createApp()` in `server.ts`, `server/security.ts`, `server/rateLimiter.ts`, `server/objectStorage.ts`, `server/emailService.ts`, `server/firebase-admin.ts`, `src/db/index.ts`):

| Component | Fail-Closed Rule in `NODE_ENV=production` |
| :--- | :--- |
| **`DEMO_MODE`** | Must be unset or `"false"`. Setting `"true"` throws at boot. |
| **`SESSION_SECRET`** | Must be non-placeholder, `>= 32` characters. Ephemeral dev key is disabled. |
| **`RATE_LIMIT_HMAC_SECRET`** | Must be non-placeholder, `>= 32` characters, and **strictly distinct** from `SESSION_SECRET`. |
| **`APP_URL`** | Must be a valid `http://` or `https://` URL (HTTPS required in staging/prod cutover) and non-placeholder. |
| **`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`** | All must be non-empty, non-masked (`••••`/`****`), and non-placeholder (`MY_*`, `YOUR_*`, `CHANGEME`, `REPLACE_ME`, `PLACEHOLDER`). |
| **`STORAGE_PROVIDER` & `S3_*`** | `STORAGE_PROVIDER` must be `"s3"`; `local` fallback is rejected. `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` must be valid & non-placeholder. |
| **`RESEND_API_KEY` & `EMAIL_FROM`** | Both must be valid & non-placeholder; `DevOutboxEmailProvider` fallback is rejected. `EMAIL_FROM` must pass `isValidSenderAddress()`. |
| **`FIREBASE_CHECK_REVOKED`** | Defaults to `true` (`verifyIdToken(idToken, true)`). Setting `"false"` throws at boot. |

---

## 3. Environment Separation Matrix (Staging vs. Production)

| Configuration Key | Staging Value Pattern | Production Value Pattern | Notes |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `production` | `production` | Activates fail-closed guards, HSTS, Secure cookies, static `dist/` serving |
| `DEPLOY_ENV` | `staging` | `production` | Enforced by `server/targetGuard.ts` (`staging:preflight`, `db:migrate:schema`, `org:bootstrap-owner`) to prevent cross-environment execution |
| `DEMO_MODE` | `false` *(or unset)* | `false` *(or unset)* | Never `true` |
| `APP_URL` | `https://staging.<domain>` | `https://app.<domain>` *(or canonical origin)* | Used in email verification/reset/invite links and CORS allowlist |
| `ALLOWED_ORIGINS` | `https://staging.<domain>` | `https://app.<domain>,https://<apex-or-www>` | Comma-separated exact HTTPS origins permitted on `/api/*` |
| `COOKIE_SAMESITE` | `lax` *(or `strict`)* | `lax` *(or `strict`)* | Keep `none` only if embedded inside an authorized HTTPS iframe |
| `TRUST_PROXY_HOPS` | `1` *(match LB depth)* | `1` *(or `2` if CDN + LB)* | Controls Express `req.ip` accuracy for rate limiting; verify exact hop depth |
| `CSP_MODE` | `report-only` → `enforce` | `enforce` | Validate zero browser violations in staging before setting `enforce` in prod |
| `SESSION_SECRET` | Secret Manager (`staging-session-secret`, 64+ chars) | Secret Manager (`prod-session-secret`, **different** 64+ chars) | Generate via `openssl rand -hex 32` |
| `RATE_LIMIT_HMAC_SECRET` | Secret Manager (`staging-rl-hmac`, 64+ chars) | Secret Manager (`prod-rl-hmac`, **different** 64+ chars) | Must differ from `SESSION_SECRET`; rotating resets active 15m rate buckets safely |
| `SQL_HOST` | `/cloudsql/<project>:<region>:<staging-db>` *(or private TLS IP)* | `/cloudsql/<project>:<region>:<prod-db>` | Prefer Cloud SQL Auth Proxy Unix socket; if TCP, set `SQL_SSL=true` + `SQL_SSL_CA` |
| `SQL_DB_NAME` / `SQL_USER` / `SQL_PASSWORD` | Separate staging DB (`quoteflow_staging`) & least-privilege role | Separate prod DB (`quoteflow_prod`) & least-privilege role | Never share DBs between staging and prod; never set `SQL_SSL_ALLOW_SELF_SIGNED=true` in prod |
| `STORAGE_PROVIDER` | `s3` | `s3` | Required in `NODE_ENV=production` |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` | Dedicated staging private bucket | Dedicated prod private bucket | Enable versioning/object retention & block 100% public access on prod bucket |
| `RESEND_API_KEY` | Dedicated staging/sandbox or scoped key | Production Resend key | Configure verified SPF, DKIM, and DMARC records on sending domain |
| `EMAIL_FROM` | `NORUS QUOTEFLOW Staging <noreply@staging...>` | `NORUS QUOTEFLOW <noreply@<verified-domain>>` | Validated on startup; avoid `@example.com` / `.local` |
| `CONTACT_NOTIFICATION_EMAIL` | Staging test inbox | Monitored sales/pilot inbox (`pilot@` / `hello@`) | Rejects `@example.com` / `.local` placeholders automatically |
| `GEMINI_API_KEY` | Staging-capped GCP/AI Studio key | Production GCP/AI Studio key (budget alerts enabled) | Server-side only; never `VITE_` prefixed |
| `FIREBASE_CHECK_REVOKED` | unset *(resolves `true`)* | unset *(resolves `true`)* | Requires Cloud Run service account IAM permission for Identity Toolkit |
| `MAINTENANCE_INTERVAL_MINUTES` | `360` *(single container)* or `0` *(Cloud Scheduler)* | `0` *(with Cloud Scheduler calling `npm run ops:maintenance` every 6h)* | Advisory lock protects multi-instance concurrency |
| `ERROR_WEBHOOK_URL` | Staging Slack/alert webhook | Production on-call Slack/PagerDuty webhook | Receives redacted 500 alerts (`requestId`, route, status, org/user ID) |
| `DEFAULT_NEW_ORG_PLAN` | `starter` | `starter` *(or pilot override per org)* | Controls default monthly extraction (`60`) & storage (`5 GiB`) caps |

*(Optional collision check vars: set `PROD_APP_URL`, `PROD_SQL_HOST`, `PROD_SQL_DB_NAME`, and `PROD_S3_BUCKET` when running `npm run staging:preflight -- --env=staging` to verify programmatically that staging never shares production endpoints, databases, or buckets.)*

---

## 4. Safe Verification Steps & Expected Outcomes

1. **Pre-deploy Config & Secret Check (`staging:preflight`):** Run `npm run staging:preflight -- --env=staging` (and confirm Secret Manager secrets are non-empty, have no stray quotes/whitespace, and are bound to the target Cloud Run service account via `roles/secretmanager.secretAccessor`).
2. **Zero-Traffic Revision Check:** Deploy new revision with `--no-traffic` (or to staging URL) and probe:
   - `GET /api/health` → `200 OK`
   - `GET /api/health/ready` → `200 OK` with `status: "ready"`, `database.ok: true`, `storage.ok: true`, `email.mode: "resend"`, `email.configured: true`, `email.senderValid: true`, `gemini.configured: true`, `googleAuth.configured: true`.
3. **Header & Security Check:** Inspect response headers on `/api/health` and `/`:
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: SAMEORIGIN`
   - `Cross-Origin-Opener-Policy: same-origin-allow-popups`
   - `Content-Security-Policy` (when `CSP_MODE=enforce`)
4. **Rate-Limit & Proxy Header Sanity Check:** Confirm `X-Request-Id` is returned and `TRUST_PROXY_HOPS` resolves distinct client IPs accurately (so legitimate users behind the load balancer do not share one `req.ip` bucket).

---

## 5. Failure Handling & Rollback Considerations

- **Startup Crash (`server_startup_failed` in logs):** Structured logs report the exact failing guard (e.g., `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `APP_URL`, `STORAGE_PROVIDER=s3`, `RESEND_API_KEY`, `SQL_PASSWORD`) with secret values redacted. Fix the missing Secret Manager binding or env var and redeploy; do not relax fail-closed checks.
- **Traffic Rollback:** If a newly promoted Cloud Run revision exhibits elevated `5xx` errors or `503` on `/api/health/ready`, immediately route `100%` traffic back to the prior healthy revision before diagnosing.
- **Key Rotation Impact:**
  - Rotating `SESSION_SECRET` invalidates existing HMAC signed local download URLs (not S3 SigV4 URLs) and token signatures; existing DB sessions use SHA-256 `tokenHash` lookup.
  - Rotating `RATE_LIMIT_HMAC_SECRET` resets active 15-minute auth rate-limit buckets cleanly with zero downtime.
