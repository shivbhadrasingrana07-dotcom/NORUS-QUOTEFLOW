# NORUS QUOTEFLOW — Environment Variables Reference

**Source of Truth:** `.env.example`, `server.ts`, `src/db/index.ts`, `server/security.ts`, `server/usagePolicy.ts`, `server/objectStorage.ts`, `server/emailService.ts`, `server/firebase-admin.ts`, `server/stagingPreflight.ts`, and `server/targetGuard.ts`.

> **Security Rules:**
> - Never prefix secrets with `VITE_` (only `firebase-applet-config.json` public Firebase Web SDK config is sent to browsers; `VITE_GEMINI_API_KEY` must **never** exist).
> - Never commit `.env` or secret values to Git.
> - Production (`NODE_ENV=production`) validates mandatory variables fail-closed at startup.

---

## 1. Runtime & Networking

| Variable | Required in Prod | Default | Allowed / Expected Values | Behavior & Fail-Closed Guard |
| :--- | :---: | :--- | :--- | :--- |
| `PORT` | No | `3000` | Integer port (`3000`) | Express HTTP server bind port (`0.0.0.0`). |
| `NODE_ENV` | **Yes** | `development` | `development` \| `test` \| `production` | Enables fail-closed prod secret/storage/email checks, HSTS, `Secure` cookies, static `dist/`. |
| `DEPLOY_ENV` / `TARGET_ENV` | Recommended | *(unset)* | `staging` \| `production` | Used by `server/targetGuard.ts` and `staging:preflight` to classify target & block mix-ups. |
| `APP_URL` | **Yes** | *(unset)* | `https://<domain>` (no trailing slash) | Canonical CORS origin allowlist & email verification/reset/invite base URL. |
| `ALLOWED_ORIGINS` | No | *(unset)* | Comma-separated HTTPS origins | Extra browser origins permitted for `/api/*`. |
| `TRUST_PROXY_HOPS` | No | `1` | Non-negative integer (`1`, `2`, etc.) | Configures Express `trust proxy` depth for `req.ip` and `/24`/`/64` rate limiting. |
| `DEMO_MODE` | **Must be `false`/unset** | `true` in dev/test; `false` in prod | `false` (prod) \| `true` (dev/test only) | **`NODE_ENV=production` + `DEMO_MODE=true` fails server startup closed.** |

---

## 2. Authentication, Secrets & HTTP Security

| Variable | Required in Prod | Default | Allowed / Expected Values | Behavior & Fail-Closed Guard |
| :--- | :---: | :--- | :--- | :--- |
| `SESSION_SECRET` | **Yes** | Ephemeral random in dev | `>= 32` random non-placeholder chars | HMAC-signing secret; startup fails closed in prod if unset, placeholder, or `< 32` chars. |
| `RATE_LIMIT_HMAC_SECRET` | **Yes** | Ephemeral random in dev | `>= 32` random chars, **distinct** from `SESSION_SECRET` | Keys PostgreSQL IP-prefix & email rate-limit buckets; fails closed in prod if shared or weak. |
| `CSP_MODE` | Default `enforce` in prod | `enforce` (in prod); `off` (dev/test) | `enforce` \| `report-only` | Production enforces strict `Content-Security-Policy` by default even if unset; use `report-only` only when explicitly staged. |
| `COOKIE_SAMESITE` | Default `lax` | `Lax` (even over HTTPS) | `lax` \| `strict` \| `none` | Defaults to `SameSite=Lax` (`+ Secure` in prod/HTTPS); set `none` only when intentionally embedded inside an HTTPS iframe. |
| `FIREBASE_CHECK_REVOKED` | Recommended default (`true`) | `true` (prod); `false` (dev/test) | `true` (prod) \| `false` (dev/test only) | Enforces `verifyIdToken(idToken, true)` in prod (fails closed if set `'false'` in prod). Requires Identity Toolkit permission on runtime service account. |

---

## 3. PostgreSQL / Cloud SQL (`SQL_*` Object Method)

*Do not use `DATABASE_URL` in production runtime; connection uses structured `SQL_*` fields.*

| Variable | Required in Prod | Default | Allowed / Expected Values | Behavior & Notes |
| :--- | :---: | :--- | :--- | :--- |
| `SQL_HOST` | **Yes** | *(unset)* | `/cloudsql/<project>:<region>:<instance>` or TLS host | Unix socket path bypasses TCP SSL; TCP remote hosts require TLS. |
| `SQL_PORT` | No | `5432` | TCP port (`5432`) | Used for TCP PostgreSQL connections. |
| `SQL_DB_NAME` | **Yes** | *(unset)* | e.g. `quoteflow_staging`, `quoteflow_prod` | Target PostgreSQL database name. |
| `SQL_USER` | **Yes** | *(unset)* | Application DB role | Least-privilege app DB user (`SELECT`/`INSERT`/`UPDATE`/`DELETE`). |
| `SQL_PASSWORD` | **Yes** | *(unset)* | Non-placeholder secret | Rejects empty, masked (`••••`), `MY_*`, `YOUR_*`, `CHANGEME` in prod. |
| `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` | Migration-only | *(unset)* | Optional privileged migration role | Optional override for DDL schema apply (`scripts/apply-pg-migrations.ts`). |
| `SQL_SSL` | Required on remote TCP | `false` | `true` \| `false` | Enforces TLS with `rejectUnauthorized: true` by default. |
| `SQL_SSL_CA` | Recommended on remote TCP | *(unset)* | Inline PEM or file path | Custom CA bundle passed to `pg.Pool` SSL config. |
| `SQL_SSL_ALLOW_SELF_SIGNED` | No (avoid in prod) | `false` | `false` \| `true` | Only for non-CA private dev/test TCP endpoints. |
| `SQL_POOL_MAX` / `SQL_POOL_IDLE_TIMEOUT_MS` / `SQL_POOL_CONNECTION_TIMEOUT_MS` | No | `10` / `30000` / `15000` | `1..50` (values `> 50` clamp to `50`) / `1000..300000` / `1000..60000` | Bounds `pg.Pool` size and idle connection eviction for Cloud Run & serverless Postgres. |
| `SQL_QUERY_TIMEOUT_MS` / `SQL_STATEMENT_TIMEOUT_MS` / `SQL_PG_BOUNCER` | No | `30000` / `30000` / auto | `1000..120000` (`0` disables startup `statement_timeout`) | Bounds hung SQL queries client- and server-side; auto-omits startup `statement_timeout` on `-pooler` PgBouncer hosts. |

---

## 4. Object Storage (`STORAGE_PROVIDER`)

| Variable | Required in Prod | Default | Allowed / Expected Values | Behavior & Fail-Closed Guard |
| :--- | :---: | :--- | :--- | :--- |
| `STORAGE_PROVIDER` | **Yes (`s3`)** | `local` (dev/test only) | `s3` (prod) \| `local` (dev/test) | **`NODE_ENV=production` fails closed** unless set to `s3`. |
| `LOCAL_STORAGE_DIR` | No (dev/test only) | `data/private-storage` | Local directory path | Never used in production. |
| `S3_ENDPOINT` | **Yes** | *(unset)* | `https://...` | R2 / S3 / MinIO HTTPS endpoint. |
| `S3_REGION` | No | `auto` | Region slug (`auto`, `ap-south-1`, `us-east-1`) | SigV4 signing region. |
| `S3_BUCKET` | **Yes** | *(unset)* | Private bucket name | Separate bucket per environment; Block Public Access ON. |
| `S3_ACCESS_KEY_ID` | **Yes** | *(unset)* | S3 credential ID | Scoped to target bucket only. |
| `S3_SECRET_ACCESS_KEY` | **Yes** | *(unset)* | S3 secret key | Stored in Secret Manager; never logged. |

---

## 5. Transactional Email (`Resend`)

| Variable | Required in Prod | Default | Allowed / Expected Values | Behavior & Fail-Closed Guard |
| :--- | :---: | :--- | :--- | :--- |
| `RESEND_API_KEY` | **Yes** | `DevOutbox` (dev/test) | Valid Resend key (`re_...`) | **`NODE_ENV=production` fails closed** without valid key. |
| `EMAIL_FROM` | **Yes** | `NORUS QUOTEFLOW <noreply@norus.local>` | Verified domain sender (`Name <addr@domain>`) | Must match verified Resend DNS domain (`SPF`/`DKIM`/`DMARC`). |
| `CONTACT_NOTIFICATION_EMAIL` | Recommended | *(unset)* | Monitored team inbox | Receives `/contact` inquiries (rejects `@example.com`/`.local`). |

---

## 6. AI Extraction (`Gemini`) & Operational Cost Safeguards

| Variable | Required | Default | Bounded Range / Format | Purpose |
| :--- | :---: | :--- | :--- | :--- |
| `GEMINI_API_KEY` | For live extraction | *(unset)* | Server-side Google AI API key | Passed solely to server `@google/genai` (`gemini-4-hydrogen`); missing/placeholder returns HTTP `503` cleanly without consuming quota. |
| `AI_EXTRACTION_ENABLED` | No | `"true"` | `"true"` \| `"false"` \| `"0"` \| `"off"` | **Kill-switch:** Setting `"false"` halts live `/api/rfqs/:rfqId/quotes/extract` with HTTP `503` before quota reservation or Gemini calls while leaving `/api/health/ready` and offline demo active. |
| `AI_MAX_TEXT_CHARS` | No | `"120000"` | `1000`–`1000000` | Caps pasted `rawEmailText` character length before quota reservation (`413`). |
| `AI_EXTRACTION_TIMEOUT_MS` | No | `"45000"` | `5000`–`120000` ms | Bounds default Gemini request timeout in `extractQuotationWithTelemetry()`. |
| `AI_MAX_OUTPUT_TOKENS` | No | `"8192"` | `1024`–`32768` | Caps worst-case Gemini completion output tokens per extraction call. |
| `AI_MAX_PDF_PAGES` | No | `"25"` | `1`–`200` | Rejects oversized multi-page PDF catalogs before quota reservation (`HTTP 422`). |
| `AI_MAX_RETRIES` | No | `"2"` | `0`–`3` | Bounds transient `429`/`503`/`ECONNRESET` retry multiplier per extraction call. |
| `AI_MONTHLY_TOKEN_BUDGET` | No | *(unset / unlimited)* | Positive integer (`> 0`) | Enforces hard per-org UTC-month total token limit (`MONTHLY_TOKEN_BUDGET_EXCEEDED`, HTTP `429`) inside quota reservation. |

---

## 7. Operations, Plan Defaults, Isolation Guards & Testing

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DEFAULT_NEW_ORG_PLAN` | `"starter"` | Default tier for newly created orgs (`starter` \| `professional` \| `business` \| `legacy`). |
| `MAINTENANCE_INTERVAL_MINUTES` | `"360"` | In-process advisory-locked cleanup cadence (`0` disables timer for Cloud Scheduler / Cloud Run Job). |
| `MAINTENANCE_WEBHOOK_TOKEN` | *(unset / disabled)* | Optional `>= 32`-char Bearer secret enabling `POST /api/ops/maintenance` for Cloud Scheduler HTTP invocation (returns `404` when unset). |
| `ERROR_WEBHOOK_URL` | *(unset)* | HTTPS webhook notified asynchronously on unhandled `500` errors (payloads redacted). |
| `QUOTEFLOW_DB_PATH` | `data/quoteflow-db.json` | Optional legacy JSON source path for `npm run db:migrate`. |
| `PROD_APP_URL`, `PROD_SQL_HOST`, `PROD_SQL_DB_NAME`, `PROD_S3_BUCKET` | *(unset)* | Non-secret production identifiers checked by `staging:preflight -- --env=staging` to prove zero resource overlap. |
| `STAGING_LIVE_VERIFY_AUTHORIZED` | `"false"` | Required `"true"` alongside `--confirm-live-staging` for `npm run staging:verify -- --mode=live-staging`. |
| `APPROVED_TEST_EMAILS` | *(unset)* | Comma-separated internal test mailboxes permitted for `--send-test-email` probes. |
| `ENABLE_LIVE_GEMINI_VERIFICATION` | `"false"` | Cost guard for live Gemini probe in `npm run staging:verify`. |
| `RUN_LIVE_GEMINI_TESTS` | `"false"` | Opt-in gate for live Gemini test in `tests/extractionValidation.test.ts`. |
| `TEST_DATABASE_URL` / `TEST_SQL_*` | *(unset)* | Strictly isolated disposable PostgreSQL test DB (`tests/_helpers.ts` blocks staging/prod/Cloud SQL targets). |
