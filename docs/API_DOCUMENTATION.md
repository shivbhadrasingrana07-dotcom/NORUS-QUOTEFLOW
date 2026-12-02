# API Documentation

All API endpoints are served under `/api/*` by `server.ts`.
Authenticated endpoints require the `nf_session` `HttpOnly` cookie, and all authenticated `POST`/`PATCH`/`DELETE` requests require the matching `X-CSRF-Token` header.
Every response echoes or generates an `X-Request-Id` correlation header, and unhandled `500` responses return `{ "error": "Internal server error.", "requestId": "..." }`.

## Liveness, Readiness & Deprecated Sandbox Routes

### `GET /api/health`
Fast process liveness probe (does not block on external database startup checks or expose credentials).
- **200 OK:** `{ "status": "ok", "database": "postgresql", "storageProvider": "local" | "s3", "emailProvider": "dev_outbox" | "resend", "geminiConfigured": boolean, "googleAuthConfigured": boolean, "timestamp": string, "uptimeSec": number }` *(where `googleAuthConfigured` checks `firebase-applet-config.json` via `isGoogleAuthConfigured()`)*

### `GET /api/health/ready`
Dependency readiness probe executing PostgreSQL `SELECT 1`, private object storage readiness (`checkReadiness()`), email sender configuration status, and AI/OAuth readiness flags (never exposes secrets, stack traces, or connection strings).
- **200 OK / 503 Service Unavailable:** `{ "status": "ready" | "degraded", "timestamp": string, "uptimeSec": number, "checks": { "database": { "ok", "latencyMs", "error?" }, "storage": { "ok", "mode", "latencyMs", "error?" }, "email": { "mode", "configured", "senderValid" }, "gemini": { "configured" }, "googleAuth": { "configured" } } }`

### `ALL /api/demo/switch-persona`
Permanently disabled.
- **410 Gone:** `{ "error": "Demo persona switching has been disabled. Sign in with an authenticated organization account." }`

---

## Authentication & Sessions

### `GET /api/auth/me`
Returns `{ authenticated, user, activeOrganization, organizations, csrfToken, googleAuthEnabled, demoMode }`. Always returns `200` (`authenticated: false` when signed out).

---

## Temporary No-Login Demo Workspace Routes (Non-Production Only)

All routes below operate exclusively on an isolated, in-memory synthetic dataset (`server/demoWorkspace.ts`, `demo-org-synthetic`) with dedicated bounded `MemoryRateLimitStore` rate limiters (`demoReadRateLimiter`, `demoMutationRateLimiter`, `demoExtractRateLimiter`, `demoExportRateLimiter`, `demoDocRateLimiter`), keyed per visitor by `X-Demo-Session` / `nf_demo_sid` (or IP on export/doc routes). They never read or write Cloud SQL PostgreSQL (including `rate_limit_buckets`) or private tenant object storage. In `NODE_ENV=production` (always) or when `DEMO_MODE="false"`, every route returns `410 Gone` (and `DEMO_MODE="true"` in production fails closed on boot).

- `GET /api/demo-workspace` *(Rate Limited: `300/15m`)* — Initializes or fetches the caller's isolated synthetic workspace (`demoMode`, `demoSessionId`, `user`, `activeOrganization`, `settings`, `suppliers`, `items`, `rfqs`, `quotations`, `awards`, `auditLogs`).
- `POST /api/demo-workspace/reset` — Restores the caller's demo session to its clean synthetic initial dataset and regenerates sample PDF/Excel preview documents.
- `PATCH /api/demo-workspace/settings` — Updates demo organization defaults (`name`, `defaultCurrency`, `taxRegime`, `defaultTaxCreditable`).
- `POST /api/demo-workspace/rfqs`, `GET /api/demo-workspace/rfqs/:rfqId` *(Rate Limited: `300/15m`)*, `PATCH /api/demo-workspace/rfqs/:rfqId`, `DELETE /api/demo-workspace/rfqs/:rfqId`, & `POST /api/demo-workspace/rfqs/load-sample` — Full demo RFQ lifecycle (capped at 30 per session; `409` on currency/item edits or delete once quotations/awards exist; clears/updates RFQ metadata & BOM lines safely).
- `POST /api/demo-workspace/suppliers`, `PATCH /api/demo-workspace/suppliers/:supplierId`, & `DELETE /api/demo-workspace/suppliers/:supplierId` — Creates, updates, archives/reactivates (`isActive`), or deletes a demo supplier (`409` on duplicate name/Tax ID or quotation/award/active-RFQ `invitedSupplierIds` dependency).
- `POST /api/demo-workspace/items`, `PATCH /api/demo-workspace/items/:itemId`, & `DELETE /api/demo-workspace/items/:itemId` — Creates, edits, or deletes demo catalog items (`409` on duplicate SKU/name or `price_history`/`rfq_items` dependency).
- `GET /api/demo-workspace/audit-logs` *(Rate Limited: `300/15m`)* & `GET /api/demo-workspace/audit-logs/export` *(Rate Limited: `20/15m` per IP)* — Composite `(createdAt DESC, id DESC)` keyset-paginated audit feed (`limit`, `cursor`, `entityType`, `action`, `q`) and streaming formula-safe CSV / JSON export (`Cache-Control: private, no-store`, `500`-row chunks).
- `POST /api/demo-workspace/rfqs/:rfqId/quotes/extract` *(Rate Limited)* — Validates magic bytes (`validateUploadedFile`), enforces per-session quotas (`25` uploads / `30 MB`, `413`), **always runs deterministic offline extraction (`extractDemoQuotationOffline`)** without calling external Gemini APIs even if `GEMINI_API_KEY` is set (only accepting `generateContentOverride` in unit tests), and stores uploaded demo files strictly in session memory.
- `PATCH /api/demo-workspace/quotations/:quoteId`, `PATCH /api/demo-workspace/quotations/:quoteId/lines/:lineId`, `POST /api/demo-workspace/quotations/:quoteId/verify` (`422` math/discount gate), `DELETE /api/demo-workspace/quotations/:quoteId` (`409` guard when referenced by `approved`, `pending`, or `rejected` awards). Header/line edits reject excess discounts (`400`, `line.discountAmount > qty * rate` or `globalDiscount` exceeding `subtotalBase + freight + packaging + insurance + otherCharges`), block (`409`) when referenced by `pending` or `approved` awards, clear `isVerified`/`verifiedBy`/`verifiedAt` (and `verifiedField` when switching `matchStatus` away from `alternate_spec`), and validate non-empty `quoteReference`, integer `leadTimeDays`, and strict 4-value `matchStatus`.
- `POST /api/demo-workspace/rfqs/:rfqId/award`, `POST /api/demo-workspace/awards/:awardId/decide`, & `POST /api/demo-workspace/awards/:awardId/withdraw` — Validates awards via shared `validateAwardSubmission` (`src/lib/awardValidation.ts`: rejects existing `pending` (`409`) or `approved` (`409`) awards while preserving `rejected` award history, enforces 100% BOM coverage, `isLineQuantitySufficient` with `QUANTITY_EPSILON = 1e-4` (`422`), verified quotes, valid math & non-negative unit/total landed costs, full package completeness, cent-accurate `isExceedingL1Total` `nonL1Justification`, `commercialExceptionAccepted` when `missingFreightWarning` is true, and `acceptedAlternateLineIds` when `alternate_spec` lines are selected), supports withdrawing `pending` recommendations (`withdraw`), and updates synthetic demo price memory upon approval.
- `GET /api/demo-workspace/documents/:docId/signed-url` & `GET /api/demo-workspace/documents/:docId/content` — Requires an existing active session (`hasSession`, returning `404` on unknown/missing session IDs without allocating) and serves genuine synthetic sample PDF/XLSX or uploaded demo files using HMAC-signed URLs scoped to `demo:${docId}:${demoSessionId}:${exp}` (`403` on tampered signature, `404` across demo sessions).

### `POST /api/auth/register` *(Rate Limited: `12/15m` per IP + `5/15m` per normalized email)*
Creates a password user account (`emailVerified: false`), creates a personal organization (or accepts an `inviteToken`), queues a verification email, and sets `nf_session`.
- **Body:** `{ email, password, fullName, title?, organizationName?, inviteToken? }`
- **Responses:** `201 Created`, `400 Bad Request` (invalid email or weak password), `403 Forbidden` (invite email mismatch), `409 Conflict` (email exists), `429 Too Many Requests` (with `Retry-After`).

### `POST /api/auth/login` *(Rate Limited: `25/15m` per IP + `10/15m` per normalized email)*
Verifies email + `scrypt` password hash and sets `nf_session`.
- **Responses:** `200 OK`, `400 Bad Request`, `401 Unauthorized`, `429 Too Many Requests` (with `Retry-After`; non-enumerating across existing vs. unknown emails).

### `POST /api/auth/google` *(Rate Limited: `25/15m` per IP)*
Verifies Firebase Google `idToken` via `firebase-admin` (`verifyIdToken` validating RS256 signature against Google X.509 certificates, `exp`, `aud`, and `iss`; revocation lookup opt-in via `FIREBASE_CHECK_REVOKED=true`), enforces `email_verified === true` before linking to an existing password account, optionally accepts `inviteToken` for both new and existing users, and sets `nf_session`.
- **Body:** `{ idToken, inviteToken? }`
- **Responses:** `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden` (unverified email link attempt or invite email mismatch), `429 Too Many Requests`.

### `POST /api/auth/logout` *(Rate Limited: `30/15m` per IP + Auth + CSRF)*
Revokes the active PostgreSQL session row and clears `nf_session`.

### `POST /api/auth/verify-email` *(Rate Limited: `15/15m` per IP)*
Validates `{ token }` (`SHA-256` lookup, rejects expired or reused tokens) and marks `emailVerified = true`.

### `POST /api/auth/resend-verification` *(Auth + CSRF + Rate Limited: `12/15m` per IP + `5/15m` per account)*
Re-issues a 24-hour verification link via `EmailProvider`. Returns `200` `{ ok: true, verificationEmailSent: true }` on success, or `502` `{ error, verificationEmailSent: false, requestId }` if the email provider fails (never exposing the verification token).

### `POST /api/auth/forgot-password` & `POST /api/auth/reset-password` *(Rate Limited: forgot `10/15m` IP + `4/15m` email; reset `10/15m` IP)*
Issues a 1-hour reset token (generic `200` and symmetric `429` limits prevent email enumeration) and resets password while revoking all existing sessions for that user.

### `GET /api/auth/sessions` *(Auth + Rate Limited `240/15m`)* & `DELETE /api/auth/sessions/:sessionId` *(Auth + CSRF + Rate Limited `250/15m`)*
Lists active non-revoked sessions and lets the user revoke specific sessions.

---

## Organizations, Memberships & Invitations

### `POST /api/organizations` *(Auth + CSRF + Rate Limited)*
Creates a new organization with the caller as `owner` and switches the active session to it (`201 Created`).

### `POST /api/organizations/switch` *(Auth + CSRF + Rate Limited: `30/15m` per user)*
Switches the active organization for the current session (`403` if the caller is not an active member).

### `GET /api/organizations/current/members` *(Auth + Rate Limited `240/15m` + `workspace:read`)*
Lists active members in the active organization.

### `PATCH /api/organizations/current/members/:userId` & `DELETE /api/organizations/current/members/:userId` *(Auth + CSRF + `org:members:manage`)*
Updates role or removes member. Enforces `canAssignRole` hierarchy (`admin` cannot promote to or modify `owner`) and rejects demoting/removing the last remaining `owner` (`409 Conflict`).

### `GET /api/organizations/current/invitations`, `POST /api/organizations/current/invitations`, `POST /api/organizations/current/invitations/:invitationId/retry`, & `DELETE /api/organizations/current/invitations/:invitationId` *(Auth + CSRF + `org:members:invite`)*
Creates 7-day email-bound invitations (`POST` creates in `'sending'` state, requires `emailVerified === true` [`403` `EMAIL_VERIFICATION_REQUIRED`], transitions to `'pending'` when delivered, or marks `'delivery_failed'` and returns `502` `{ error, emailSent: false, invitation, requestId }` without orphaned `'pending'` tokens if email dispatch fails), lists invitations (`240/15m` read limiter), retries failed/pending invitations with a fresh token (`POST .../retry`, returning `200` on delivery, `502` if delivery fails again, or `409` on already-accepted/revoked invitations), or revokes pending/failed invitations.

### `POST /api/invitations/accept` *(Auth + CSRF + Rate Limited: `20/15m` per IP + `20/15m` per user)*
Accepts a `'pending'` invitation `{ token }` for an already signed-in user whose account email matches the invitation email (`403` on mismatch).

---

## Tenant-Scoped Procurement Routes

All endpoints below require an authenticated session (`401`), valid `X-CSRF-Token` on mutations (`403`), active organization membership (`403`), and the indicated RBAC permission (`403`). Every read/write is strictly scoped to `activeOrganization.id`.

### `GET /api/workspace` *(`workspace:read` + Rate Limited `240/15m` per `org:user`)*
Returns the active organization's `WorkspaceState` (`settings`, `suppliers`, `items`, `rfqs`, `quotations`, `awards`, `auditLogs`).

### `PATCH /api/settings` *(`org:settings:write` — `owner`, `admin`)*
Updates organization commercial defaults (`name`, `defaultCurrency`, `taxRegime`, `defaultTaxCreditable`). Does **not** accept client-side role, `planTier`, or quota limit overrides.

### `GET /api/organization/usage` *(`workspace:read` + Rate Limited `240/15m` — All Organization Members)*
Returns read-only organization plan policy (`planTier`, `planLabel`, `isUnvalidatedHypothesis`), UTC calendar month bounds (`periodMonth`, `periodStart`, `resetAt`), monthly AI extraction counts (`limit`, `committed`, `activeReserved`, `remaining`), storage usage in bytes (`limitBytes`, `usedBytes`, `activeReservedBytes`, `remainingBytes`), and observed Gemini token totals (`promptTokens`, `candidatesTokens`, `totalTokens`, `unavailableEventsCount`, `costVerified: false`).

### `POST /api/rfqs`, `GET /api/rfqs/:rfqId`, `PATCH /api/rfqs/:rfqId`, `DELETE /api/rfqs/:rfqId` & `POST /api/rfqs/load-sample`
- `GET /api/rfqs/:rfqId` *(`workspace:read` + Rate Limited `240/15m` — all roles)* fetches a single org-scoped RFQ (`404` across organizations).
- `POST /api/rfqs` & `POST /api/rfqs/load-sample` *(`rfq:write` — `owner`, `admin`, `buyer`)* create sequential `RFQ-YYYY-XXXX` RFQs or load a sample RFQ + 3 vendor quotes.
- `PATCH /api/rfqs/:rfqId` *(`rfq:write` + CSRF + `mutationRateLimiter`)* updates RFQ metadata, invited suppliers, BOM lines, or status transitions; blocks (`409 Conflict`) currency edits, item edits/removals, or invalid status changes once quotations or non-rejected awards exist, and records `RFQ_UPDATED`.
- `DELETE /api/rfqs/:rfqId` *(`rfq:write` + CSRF + `mutationRateLimiter`)* deletes an RFQ only when zero quotations and zero awards reference it (`409 Conflict` otherwise, preserving storage-deletion outbox and audit trails), recording `RFQ_DELETED`.

### `POST /api/suppliers`, `PATCH /api/suppliers/:supplierId`, `DELETE /api/suppliers/:supplierId` *(`supplier:write` — `owner`, `admin`, `buyer`)*
- `POST` creates a supplier with per-org duplicate name/Tax ID protection (`409`).
- `PATCH` edits profile fields or archives/reactivates (`isActive` / `archivedAt`), re-validating case-insensitive name and GSTIN/VAT uniqueness (`409`) and recording `SUPPLIER_UPDATED` / `SUPPLIER_ARCHIVED` / `SUPPLIER_REACTIVATED`.
- `DELETE` acquires an organization RFQ lock (`FOR UPDATE`) and blocks (`409 Conflict`) removal when referenced by any quotation, award allocation, or active RFQ `invitedSupplierIds` (directing users to Archive instead) and records `SUPPLIER_DELETED` on clean deletion.

### `POST /api/items`, `PATCH /api/items/:itemId`, `DELETE /api/items/:itemId` *(`item:write` — `owner`, `admin`, `buyer`)*
- `POST` adds a catalog item with duplicate SKU/normalized-name protection (`409`) and records `CATALOG_ITEM_CREATED`.
- `PATCH` edits SKU, name (recomputing `normalizedName`), default UOM, or HSN/SAC code with duplicate conflict protection (`409`) and records `CATALOG_ITEM_UPDATED`.
- `DELETE` blocks (`409 Conflict`) deletion if the item has `price_history` snapshots or linked `rfq_items`, and records `CATALOG_ITEM_DELETED` otherwise.

### `GET /api/audit-logs` & `GET /api/audit-logs/export` *(`workspace:read` — All Organization Members)*
- `GET /api/audit-logs` *(Rate Limited `240/15m` per `org:user`)* queries full organization audit history beyond the 300-row workspace preload using deterministic `(createdAt DESC, id DESC)` keyset cursor pagination (`limit` clamped `1..100`, `cursor` base64url `{ createdAt, id }` returning `400` if malformed, optional `entityType`, `action`, and case-insensitive search `q`). Sets `Cache-Control: private, no-store`.
- `GET /api/audit-logs/export` *(Rate Limited `20/15m` per `org:user`)* streams filtered audit records across full org history in `500`-row `(createdAt DESC, id DESC)` keyset batches without buffering entire datasets in RAM, emitting formula-injection-neutralized CSV (`format=csv`, default) or JSON (`format=json`, `{ exportedAt, entries, count }`) with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`; aborts batch iteration on client disconnect and returns `400` pre-header on invalid format.

### `POST /api/rfqs/:rfqId/quotes/extract` *(`quotation:extract` + Verified Email + `extractRateLimiter`)*
Requires `emailVerified === true` (`403` `code: "EMAIL_VERIFICATION_REQUIRED"` before consuming rate limit, storage, quota, or Gemini API calls), accepts `multipart/form-data` (`supplierId`, optional `file`, optional `rawEmailText`, optional `Idempotency-Key` header/field `[A-Za-z0-9._-]{8,128}`), validates file magic bytes (`PDF`, `XLSX`, `XLS` [UTF-8 delimited text tables accepted; legacy binary OLE2 `.xls` rejected with structured `415` save-as-`.xlsx`/`.csv` guidance], `CSV`, `PNG`, `JPG`, `WEBP`; max 25 MB), pre-parses spreadsheets in the isolated worker before reserving quota, atomically reserves monthly extraction + actual byte storage quota under an `organizations FOR UPDATE` lock (`429` `MONTHLY_EXTRACTION_QUOTA_EXCEEDED` / `STORAGE_QUOTA_EXCEEDED` when exhausted; `200` replay on committed `Idempotency-Key`; `409` on in-flight duplicate key), extracts fields + Gemini `usageMetadata` telemetry via `geminiExtractor.ts`, uploads any binary file to private object storage (`stored_documents` + `documentId`), commits the reservation and `ai_token_usage_logs` entry atomically, and releases the reservation on any failure so failed extractions do not consume monthly document quota.

### `PATCH /api/quotations/:quoteId`, `PATCH /api/quotations/:quoteId/lines/:lineId`, `POST /api/quotations/:quoteId/verify`, `DELETE /api/quotations/:quoteId`
- Edit requires `quotation:edit` and rejects (`409 Conflict`) quotes referenced by a `pending` or `approved` award and (`400 Bad Request`) excess line/global discounts (`line.discountAmount > qty * rate` or `globalDiscount > subtotalBase + overheads`); header/line edits clear `isVerified` / `verifiedBy` / `verifiedAt` (and `verifiedField` when changing `matchStatus` away from `alternate_spec`) and validate non-empty `quoteReference`, integer `leadTimeDays`, and strict 4-value `matchStatus` (`400`).
- Verify requires `quotation:verify` (blocked with `409` if locked by a `pending`/`approved` award and `422` if any line has `mathValid === false` or invalid discounts).
- Delete requires `quotation:delete` (blocked with `409` if referenced by an `approved`, `pending`, or `rejected` award, and deletes the private object storage file + `stored_documents` row so storage bytes are immediately reclaimed).

### `POST /api/rfqs/:rfqId/award` *(`award:recommend` — `owner`, `admin`, `buyer`)*
Runs inside a transaction holding an RFQ row lock (`FOR UPDATE`) and validates allocations via `validateAwardSubmission` (`src/lib/awardValidation.ts`): rejects existing `pending` (`409`) or `approved` (`409`) awards while preserving `rejected` award history, enforces unique 100% BOM line coverage (`400`), enforces `isLineQuantitySufficient` (`QUANTITY_EPSILON = 1e-4`) on every allocation (`422`), requires `isVerified === true`, valid math, and package completeness (`422`), requires explicit `commercialExceptionAccepted` + written justification for `missingFreightWarning` (`422`), requires explicit `acceptedAlternateLineIds` + written justification for `alternate_spec` lines (`422`), and enforces cent-accurate `isExceedingL1Total` `nonL1Justification` against verified `L1` (`400`).

### `POST /api/awards/:awardId/decide` *(`award:decide` — `owner`, `admin`, `approver`)*
Locks award/RFQ rows (`FOR UPDATE`) and executes an atomic conditional `UPDATE ... WHERE approval_status = 'pending'` (`409` if already finalized). Approval updates RFQ status to `'awarded'` and records `price_history` + `catalog_items.last_awarded_unit_price`.

### `POST /api/awards/:awardId/withdraw` *(`award:recommend` — `owner`, `admin`, `buyer`)*
Locks award/RFQ rows (`FOR UPDATE`), verifies `approval_status = 'pending'` (`409` otherwise), withdraws/removes the pending recommendation while reverting the RFQ back to `'evaluated'`, and records an `AWARD_WITHDRAWN` audit entry so buyers can revise and resubmit cleanly.

---

## Private Document Access

### `GET /api/documents/:docId/signed-url` *(Auth + Rate Limited `120/15m` + `document:download`)*
Verifies document belongs to `activeOrganization.id` (`404` otherwise) and returns `{ url, expiresAt, mimeType, originalFilename }` (300s TTL).

### `GET /api/documents/:docId/content` *(Rate Limited `120/15m`)*
Serves the private document binary (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`) using either a valid unexpired HMAC-signed token (`?org=...&exp=...&sig=...`) OR an authenticated org session with `document:download` (`403`/`404` on invalid signature or cross-tenant access).
