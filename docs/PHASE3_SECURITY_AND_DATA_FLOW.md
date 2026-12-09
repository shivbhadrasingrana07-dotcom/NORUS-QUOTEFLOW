# NORUS QUOTEFLOW — Phase 3 Security Architecture & Data Flow

**Scope:** Threat boundaries, sensitive B2B manufacturing procurement data inventory, end-to-end data flows, cross-border / DPDP Act 2023 privacy flags, and enforceable Staging Security Gates.  

---

## 1. Sensitive Data Classification Inventory

| Data Category | Concrete Examples in NORUS QUOTEFLOW | Sensitivity | Storage & Protection Mechanism |
| :--- | :--- | :---: | :--- |
| **Tenant Commercial & Pricing Data** | BOM specs, item SKUs, supplier unit rates, discounts, freight, packing & forwarding (`P&F`), payment terms, split-award allocations, historical price trends | **Confidential (High Commercial Value)** | PostgreSQL 16 (`quotations`, `quotation_lines`, `awards`, `award_allocations`, `price_history`) protected by composite `organization_id` FKs (`0001`), RBAC (`server/rbac.ts`), and `audit_logs`. |
| **Supplier Tax & Identity Records** | Indian **GSTIN** (`tax_id`), supplier legal names, phone/email contacts, active/archival metadata | **Business PII / Regulated** | PostgreSQL (`suppliers`) with org-scoped unique indexes (`suppliers_org_norm_name_uidx`, `suppliers_org_norm_tax_id_uidx`). |
| **Quotation Source Documents** | Uploaded vendor PDFs, scanned quotation images (`.png/.jpg/.webp`), spreadsheets (`.xlsx/.xls/.csv`), raw email quote text | **Confidential** | Private object bucket (`orgs/<org>/docs/<doc>/<file>`); validated via magic bytes (`server/fileSecurity.ts`); accessible only via `300s` (clamped `30..3600s`) AWS SigV4 presigned URLs after tenant auth check. |
| **User Accounts & Sessions** | User emails, full names, titles, bcrypt/scrypt password hashes, reset/verification token hashes, Firebase UIDs, opaque session IDs, CSRF tokens | **Restricted / Auth** | PostgreSQL (`users`, `sessions`, `invitations`); session token stored in `HttpOnly; Secure; SameSite=Lax` cookie; IP/email rate-limit keys HMAC-hashed via dedicated `RATE_LIMIT_HMAC_SECRET`. |
| **Runtime Cryptographic Secrets** | `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `SQL_PASSWORD`, `S3_SECRET_ACCESS_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`, `MAINTENANCE_WEBHOOK_TOKEN` | **Critical** | Google Cloud Secret Manager (`STG_*` / `PROD_*`), injected into Cloud Run environment only; stripped from `spreadsheetWorker.mjs` child env (`{ NODE_OPTIONS: '' }`) and scrubbed by `logEvent()` / `redactSensitiveText()`. |

---

## 2. End-to-End Data Flow Diagram

```
[1] Browser (React 19 SPA)
     |-- HTTPS (TLS 1.3), SameSite=Lax cookie + X-CSRF-Token + Firebase ID token
     v
[2] Cloud Run (Express API, asia-south1 Mumbai)
     |-- Auth & RBAC Guard + Postgres Rate Limiter + Multer (25 MB) + Magic-Byte Check
     |
     +---> [2a] PostgreSQL 16 (Cloud SQL asia-south1 OR Neon Singapore)
     |           Stores tenant rows, session tokens, reservations, deletion outbox, audit_logs
     |
     +---> [2b] Private Object Storage (Cloudflare R2 Global/APAC OR GCS asia-south1)
     |           PUT private raw bytes <- Server; GET direct presigned URL -> Browser (300s TTL)
     |
     +---> [2c] Google Gemini API (gemini-4-hydrogen)
     |           Sends base64 PDF/Image OR sanitized spreadsheet text + RFQ item summary
     |           (NO passwords, NO other tenants, NO session secrets)
     |
     +---> [2d] Transactional Email (Resend HTTPS API)
     |           Sends verification, password reset, org invitations, /contact lead alerts
     |
     +---> [2e] Firebase Authentication (Google Identity Toolkit)
                 Verifies OAuth ID tokens with checkRevoked=true
```

---

## 3. Flow-by-Flow Security & Compliance Matrix

| Flow ID | Path & Protocol | Data Transmitted | Retention & Deletion | Access Control | Subprocessor & Jurisdiction |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DF-01** | **Browser <-> Cloud Run** (`HTTPS`) | Session cookies, CSRF header, RFQ/Quote JSON, multipart quotation uploads (`<=25 MB`), CSV/PDF/XLSX exports (`sanitizeCsvCell` anti-formula injection) | Active session lifetime (`sessions`); CSV streamed with `Cache-Control: private, no-store` | Enforced CSP (`default-src 'self'`), CORS exact origin check (`APP_URL`/`ALLOWED_ORIGINS`), 5-role/14-perm RBAC (`owner`, `admin`, `buyer`, `approver`, `viewer`) | Google Cloud Run (`asia-south1`, Mumbai, India) |
| **DF-02** | **Cloud Run <-> PostgreSQL 16** (`/cloudsql/...` or TLS `rejectUnauthorized=true`) | Structured quotation lines, supplier GSTINs, normalized INR/USD landed costs, audit trails | Persistent until tenant/record deletion; revoked sessions pruned `>7d`, terminal invites `>30d`, completed outbox `>30d` | Least-privilege SQL user (`SELECT/INSERT/UPDATE/DELETE` only); composite `(organization_id, id)` FK enforcement (`0001`) | Google Cloud SQL (`asia-south1`, India) **or** Neon (`aws-ap-southeast-1`, Singapore) |
| **DF-03** | **Cloud Run <-> Object Storage** (`HTTPS` + SigV4) | Uploaded quotation PDFs, scans, spreadsheets (`stored_documents`) | Retained until quotation deletion -> queued to `storage_deletion_outbox` -> deleted with DB ref check + orphan GC (`>1h`) | Block Public Access ON; zero anonymous `GET`; org-scoped key `orgs/<org>/docs/<doc>/<file>`; signed `GET` TTL `30..3600s` | Cloudflare R2 (Global/APAC hint; no strict Mumbai lock) **or** GCP GCS (`asia-south1`, Mumbai, India) |
| **DF-04** | **Cloud Run -> Gemini API** (`HTTPS`, `@google/genai`) | Supplier PDF/image base64 or parsed spreadsheet text + RFQ item descriptions/UOM aliases | Transmitted per extraction (`AI_EXTRACTION_TIMEOUT_MS=45000`); token counts stored in `ai_token_usage_logs` | Server-side `GEMINI_API_KEY` only (never `VITE_*`); `AI_EXTRACTION_ENABLED` kill-switch; paid-tier non-training policy required | Google Gemini Developer API (Global Google endpoints; **not pinned to `asia-south1`**) |
| **DF-05** | **Cloud Run -> Resend** (`HTTPS`) | Recipient email, invite/reset/verify links (`APP_URL`), `/contact` inquiry text | Resend delivery logs per vendor retention; verification/reset tokens hashed in DB & cleared on expiry | Verified domain (`SPF`, `DKIM`, `DMARC`); staging `APPROVED_TEST_EMAILS` gate | Resend (US/EU/Global AWS SES-backed infrastructure) |
| **DF-06** | **Browser & Cloud Run <-> Firebase Auth** (`HTTPS`) | Google Sign-In OAuth ID token & user email/UID verification | Auth account link in `users` | `FIREBASE_CHECK_REVOKED=true` in prod; runtime SA requires Identity Toolkit read IAM; project `aud`/`iss` pinned | Google Firebase / Identity Platform (Global) |

---

## 4. Data Residency, Cross-Border & Legal Review Flags

> **Legal Disclaimer:** The items below identify engineering data locations and transfer boundaries only. They do **not** constitute legal advice. Obtain formal sign-off from qualified Indian legal counsel prior to commercial onboarding.

1. **India Digital Personal Data Protection (DPDP) Act 2023 Readiness Review:**
   - **Personal Data Scope:** Buyer names/emails (`users`), supplier contact persons (`suppliers`), and any human PII inside uploaded quotation PDFs.
   - **Cross-Border Transfers:** Even when Cloud Run and Cloud SQL run inside **`asia-south1` (Mumbai)**, using:
     - **Gemini Developer API (`ai.google.dev`)** sends quotation PDFs/spreadsheets to Google global inference endpoints (outside guaranteed India-only residency unless migrated to **Vertex AI `asia-south1` / regional endpoint** with Google Cloud DPA).
     - **Cloudflare R2** defaults to global/APAC region hints (`auto`) without strict Indian jurisdictional pinning (**GCP GCS `asia-south1` or AWS S3 `ap-south-1`** resolves object storage residency to Mumbai for ~`$0.01/GB` storage delta + egress).
     - **Neon Free (`aws-ap-southeast-1`)** hosts staging PostgreSQL in Singapore (acceptable for synthetic non-customer staging data only; **never load real customer data into Singapore staging**).
     - **Resend** routes transactional email through US/global mail servers.
2. **Gemini API Data Usage / Zero-Training Terms:**
   - **CRITICAL:** Free-tier Google AI Studio API keys may be subject to human review / model improvement terms under standard Google terms. **Staging and Production MUST use a Paid-Tier Billing-Linked Gemini API Key** (or Vertex AI under Cloud DPA) where prompts and uploaded supplier PDFs are excluded from model training.
3. **Enterprise Indian Manufacturing Buyer Clauses:**
   - Precision engineering / defense-adjacent / auto OEM customers frequently prohibit third-party AI training on engineering BOMs and supplier pricing, and may require India-only data residency (`Cloud SQL Mumbai + GCS Mumbai + Vertex AI`) and customer Data Processing Agreements (DPAs).
4. **Staging Rule (Strict):**
   - **Zero real customer/supplier PDFs, GSTINs, or live emails may ever be uploaded to staging.** Staging testing must exclusively use synthetic manufacturing test fixtures and `@internal` / `APPROVED_TEST_EMAILS` mailboxes.

---

## 5. Enforceable Staging Security Gates (Pre-Launch Checklist)

Staging cutover cannot be signed off until all 13 security gates pass with recorded evidence:

| Gate | Control Verification | Exact Verification Method / Pre-Staging Action |
| :---: | :--- | :--- |
| **SEC-01** | `DEMO_MODE` strictly disabled (`false`) | `GET /api/public/config` returns `{"demoModeEnabled":false}` |
| **SEC-02** | Strict HTTPS + HSTS + `SameSite=Lax; Secure; HttpOnly` cookies | Inspect `Set-Cookie` & `Strict-Transport-Security` response headers on staging HTTPS |
| **SEC-03** | Enforced CSP (`Content-Security-Policy`, zero `unsafe-eval`, zero `*` wildcards) | Inspect root `GET /` headers; verify browser console has zero CSP violations |
| **SEC-04** | **CSP `frame-src` + Bucket CORS for Signed PDF Preview** *(Code/Config Watch Item)* | Verify browser quotation PDF/image preview + download against real R2/GCS presigned URLs (`buildProductionCspPolicy()` adds `s3Origin` to `connect-src`/`img-src`, not `frame-src`; test `blob:` fetch vs `frame-src` and set bucket CORS `GET` for `APP_URL`) |
| **SEC-05** | **Object Storage `/api/health/ready` Least-Privilege IAM** *(Config Watch Item)* | Verify `GET /api/health/ready` returns HTTP `200 ready` with scoped S3/R2 key (if `ListBucket` is omitted and missing `.healthcheck` returns `403`, seed empty `.healthcheck` object or permit `GetObject` 404 behavior) |
| **SEC-06** | Anonymous unsigned bucket access denied (`403`/`401`) | Run `curl -I https://<endpoint>/<bucket>/orgs/...` without signature -> confirm `403` |
| **SEC-07** | CSRF & CORS cross-origin enforcement | `POST /api/suppliers` without `X-CSRF-Token` -> `403`; evil `Origin` header -> `403` |
| **SEC-08** | Tenant isolation & RBAC role bounds | Viewer `POST /api/suppliers` or `award:decide` -> `403`; Org B lookup of Org A ID -> `404` |
| **SEC-09** | PostgreSQL-backed rate limits & distinct `RATE_LIMIT_HMAC_SECRET` | Trigger auth login threshold -> `429` with `Retry-After` & persisted `rate_limit_buckets` row |
| **SEC-10** | Firebase `checkRevoked=true` enforcement | Sign in via Google on staging `APP_URL`, confirm Cloud Run SA has Identity Toolkit read permission (`staging:verify`) |
| **SEC-11** | Client bundle zero-secret leak scan | Inspect `dist/assets/*.js` for `AIza` (expected Firebase Web key only) and zero `GEMINI_API_KEY` / `RESEND_API_KEY` / `SQL_PASSWORD` |
| **SEC-12** | Log & `ERROR_WEBHOOK_URL` secret redaction | Confirm Cloud Logging output & webhook payload mask passwords, tokens, and `postgres://` URIs |
| **SEC-13** | Isolated staging vs production resource separation | `npm run staging:preflight -- --env=staging` returns `failed: 0` with `PROD_*` variables supplied |
