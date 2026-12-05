# NORUS QUOTEFLOW — Security Release Audit

**Reviewed Baseline:** Remote `main` `deb4ee5499946985378a6252766b7aa18af27da3` (CI **Run `#43`**) + Final Readiness Hardening  
**Application Code Security Status:** **`PASS` (`0` Unresolved P0/P1 Code Defects)**  
**Infrastructure Runtime Security Status:** **`PARTIAL` (`15/22` controls verified in code + CI; `7` external runtime controls require cloud provisioning)**

---

## 1. Verified Application Security Controls

| Control Domain | Verified Implementation | Verification Evidence |
| :--- | :--- | :--- |
| **Password & Token Cryptography** | `scrypt` (`N=16384, r=8, p=1, keyLen=64`) with random 16-byte salt; constant-time `crypto.timingSafeEqual`; SHA-256 hashed session/verify/reset/invite tokens at rest; `>=32`-char non-placeholder `SESSION_SECRET` fail-closed in prod. | `server/security.ts`, `tests/authSecurityTask023.test.ts`, CI Run `#43` |
| **Session & OAuth Hardening** | `HttpOnly` cookie sessions (`nf_session`) capped at `10` active sessions/user; password reset revokes all active sessions; Firebase `verifyIdToken(..., checkRevoked=true)` forced fail-closed in prod; `409` OAuth pre-hijack protection against unverified accounts. | `server/firebase-admin.ts`, `server/pgStore.ts`, `tests/task025PrePilotBlockers.test.ts` |
| **Tenant Isolation & RBAC** | Server-derived `req.auth.activeOrganization.id` across every endpoint; composite `(organization_id, id)` SQL constraints (`0001`); 5-role RBAC (`owner`/`admin`/`buyer`/`approver`/`viewer`); atomic last-owner `409` guard; redacted owner bootstrap CLI. | `drizzle/0001_tenant_integrity.sql`, `server/rbac.ts`, `tests/authAndMultiTenancy.test.ts` |
| **CSRF, CORS & HTTP Headers** | Constant-time double-submit `X-CSRF-Token` validation; strict `APP_URL`/`ALLOWED_ORIGINS` CORS allowlist; enforcing `Content-Security-Policy` (`CSP_MODE=enforce`); `HSTS` (`max-age=31536000; includeSubDomains`); `X-Content-Type-Options: nosniff`; `Cross-Origin-Opener-Policy`. | `server.ts`, CI Run `#43` `prod-csp-pg-e2e` (`tests/browserProdCspPG16E2E.mjs`) |
| **Abuse & Rate Limiting** | Dual `MemoryRateLimitStore` / `PostgresRateLimitStore` (`rate_limit_buckets`) using distinct `>=32`-char `RATE_LIMIT_HMAC_SECRET`; IPv4 `/24` & IPv6 `/64` prefix bucketing respecting `TRUST_PROXY_HOPS`. | `server/rateLimiter.ts`, `tests/task037Hardening.test.ts` |
| **File Upload & Worker Isolation** | `25 MB` max upload; magic-byte validation; ZIP-bomb, traversal, encrypted-ZIP, & macro rejection (`415`/`422`); binary OLE2 `.xls` `415` guidance; `128 MB / 5s` isolated `spreadsheetWorker.mjs` subprocess stripped of parent env secrets. | `server/fileSecurity.ts`, `server/spreadsheetWorker.mjs`, `tests/extractionValidation.test.ts` |
| **AI Spend & Prompt Safety** | Server-only `GEMINI_API_KEY`; transactional quota/storage reservation & release; `AI_EXTRACTION_ENABLED` kill-switch (`503`); `AI_MAX_TEXT_CHARS` input limit (`413`); bounded `AI_EXTRACTION_TIMEOUT_MS`; optional `AI_MONTHLY_TOKEN_BUDGET` (`429`); strict JSX rendering & CSV/XLSX formula escaping (`=`, `+`, `-`, `@`). | `server/usagePolicy.ts`, `server/geminiExtractor.ts`, `src/lib/exporters.ts`, `tests/usageQuotas.test.ts` |
| **Secret Redaction & Audit** | Unified `redactSensitiveText()` scrubs Postgres URIs (`postgres://user:pass@`), Bearer/Resend/Google tokens, and env secrets across structured JSON logs, webhooks, and API errors. | `server/security.ts`, `tests/task041HardeningAndA11y.test.ts` |

---

## 2. Supply-Chain & Dependency Hygiene

- **`xlsx@0.18.5` Permanently Removed:** Replaced with `read-excel-file@9.3.20` and `write-excel-file@4.1.1` (`0` advisories).
- **Lockfile Parity Guarded:** `package-lock.json` and `bun.lock` both pin `dompurify@3.5.1` and `websocket-driver@0.8.3` with `tsx` in runtime `dependencies`, enforced by automated tests in `tests/task041HardeningAndA11y.test.ts`.
- **Audit Summary (`0` Critical):** Remaining advisories reside only in unimported `@firebase/firestore -> @grpc/grpc-js` subtrees (`src/lib/firebase.ts` loads `firebase/app` + `firebase/auth` only) and dev/CLI-only `drizzle-kit -> esbuild`.

---

## 3. External Controls Required Prior to Go-Live (`7` Remaining Infra Controls)

1. Dedicated staging and production Google Secret Manager isolation (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, DB, S3, Resend, Gemini).
2. `CSP_MODE=enforce` verified on live HTTPS staging and production services.
3. Cloud SQL IAM Auth Proxy socket (`/cloudsql/...`) or verified CA TLS (`SQL_SSL=true`, `SQL_SSL_CA`) + private networking.
4. S3/R2 bucket `Block All Public Access` + bucket versioning + least-privilege IAM keys verified live.
5. Firebase Console Authorized Domains updated + Cloud Run service account granted Identity Toolkit read permission (`checkRevoked=true`).
6. Live `ERROR_WEBHOOK_URL` and Cloud Monitoring `/api/health/ready` alerting validated.
7. Live runtime verification (`staging:verify --mode=live-staging --strict-gate`) passing with `0` uncleaned probes or secret leaks.
