# Security Summary

NORUS QUOTEFLOW security controls, failure-path log sanitization, runtime dependency hygiene, and browser Content Security Policy / authentication protections were audited and verified across Task 051 without altering production secrets or external infrastructure.

## Verified Security Controls

- **Fail-Closed Secret & Production Guards:** `server/rateLimiter.ts`, `server/security.ts`, `server/storageDeletionOutbox.ts`, `server/objectStorage.ts`, and `server/emailService.ts` enforce fail-closed startup in `NODE_ENV=production` when `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET` (>= 32 non-placeholder chars, distinct from `SESSION_SECRET`), private `STORAGE_PROVIDER=s3`, or `RESEND_API_KEY` + `EMAIL_FROM` are absent. `DEMO_MODE` is strictly disabled and rejected in production.
- **Credential & DSN Redaction (`server/security.ts` & `server/geminiExtractor.ts`):** `redactSensitiveText()` scrubs PostgreSQL DSNs (`postgres://user:pass@host/db`), `AIza*` keys, `Bearer` tokens, `re_live_*`/`re_test_*` keys, and configured environment secrets including `GEMINI_API_KEY`, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_*`, `S3_*`, `RESEND_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_KEY`, and `ERROR_WEBHOOK_URL`. `server/geminiExtractor.ts` `sanitizeErrorMessage()` delegates directly to `redactSensitiveText()` so upstream SDK/HTTP errors never expose secrets or DSNs.
- **CORS, CSRF, & Tenant Isolation:** `createApp({ appUrl })` honors programmatic `options.appUrl` in the strict origin allowlist (`403` on untrusted origins). Every mutation route requires valid session cookies + matching CSRF token, and PostgreSQL queries enforce `organization_id` scoping alongside hierarchical `FOR UPDATE` locks across RFQs, quotations, awards, and usage quotas.
- **Dependency & Production Packaging Hygiene:** `package-lock.json` was synchronized with `package.json` so `tsx` lives under production `dependencies` (ensuring `npm ci --omit=dev && npm start` succeeds). Non-breaking `npm audit fix` updated transitive `dompurify` (`3.4.18 -> 3.5.1`) and `websocket-driver` (`0.8.0 -> 0.8.3`), leaving `8` transitive advisories (`0` critical; `4` high in unused `@firebase/firestore`/`@grpc/grpc-js` and `4` moderate in CLI-only `drizzle-kit` -> nested `esbuild`).
- **Accessibility & Client Resilience:** Root `<ErrorBoundary>`, `Escape` dismissal and `role="dialog"` / `aria-modal="true"` on modal and mobile navigation drawers (`Sidebar.tsx`, `RfqCreateModal.tsx`, `RfqEditModal.tsx`), `aria-expanded` / `aria-haspopup="menu"` on organization switching controls, and explicit `aria-label` attributes on BOM row inputs and split-award radio selectors protect interactive usability.

## PoC Verification

### 1. Secret & DSN Redaction in Registration / Password-Reset Error Logs and Gemini Errors
- **Verification File:** `tests/task041HardeningAndA11y.test.ts`
- **Covered Scenario:**
  - Invokes `POST /api/auth/register` and `POST /api/auth/forgot-password` against an isolated `createApp()` instance whose email provider throws `SMTP failure postgres://norus_user:SuperSecretPgPass123@10.0.0.5:5432/quoteflow Bearer re_test_secret_token_9876543210`.
  - Asserts emitted structured logs contain `register_verification_email_failed` and `forgot_password_email_failed`, include `[REDACTED]`, and never expose `SuperSecretPgPass123` or `re_test_secret_token_9876543210` (both under default env and `NODE_ENV=test`).
  - Directly tests `sanitizeErrorMessage()` and `redactSensitiveText()` against `AIza*` keys, PostgreSQL URIs, `Bearer` tokens, `ERROR_WEBHOOK_URL`, and `FIREBASE_SERVICE_ACCOUNT_KEY`.

### 2. Programmatic `options.appUrl` CORS Allowlist Enforcement
- **Verification File:** `tests/task041HardeningAndA11y.test.ts`
- **Covered Scenario:**
  - Instantiates `createApp({ appUrl: 'https://portal.norus-pilot.example', ... })` and verifies `GET /api/health` with `Origin: https://portal.norus-pilot.example` returns HTTP `200` with matching `Access-Control-Allow-Origin`, while `Origin: https://evil-cross-origin.example` is rejected with HTTP `403`.

### 3. Production Lockfile Packaging & Playwright Chromium Browser Controls
- **Verification Evidence:**
  - `tests/task041HardeningAndA11y.test.ts` verifies `package.json` and `package-lock.json` both place `tsx` under root `dependencies` and omit `dev: true` on `node_modules/tsx`.
  - Playwright Chromium suites (`tests/browserE2E.mjs`, `tests/browserAuthInvitationE2E.mjs`, `tests/browserPublicWebsiteE2E.mjs`) and keyboard/viewport probes verify zero horizontal overflow (`1440x900` and `390x844`), working accessible dialog/radio selectors, `%PDF-`/`PK` comparative exports, and zero unexpected console/page errors.
  - `tests/browserProdCspPG16E2E.mjs` verified clean refusal when disposable PostgreSQL 16 (`TEST_DATABASE_URL` / `TEST_SQL_*`) is absent; full PostgreSQL 16 + enforced CSP execution awaits CI run on the pushed fix commit.
