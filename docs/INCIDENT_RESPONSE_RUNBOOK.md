# Incident Response Runbook — NORUS QUOTEFLOW

> **Purpose:** Rapid, repeatable triage, containment, and recovery procedures for availability, AI extraction, storage, email, database, and security incidents during controlled customer pilots and production operation.

---

## 1. Prerequisites & Responsible Roles

| Role | Responsibility |
| :--- | :--- |
| **Incident Commander (IC) / CTO** | Triage severity, authorize containment actions (session revocation, key rotation, maintenance hold), oversee pilot customer communication |
| **Backend / Infra Engineer** | Correlate `X-Request-Id` logs, inspect `/api/health/ready`, review `audit_logs` & `storage_deletion_outbox`, execute Cloud Run rollback or Secret Manager rotation |
| **Pilot Account Lead** | Direct WhatsApp/phone/email communication with affected pilot manufacturing team (within SLA target) |

---

## 2. Severity Classification

| Severity | Definition | Target Initial Response |
| :--- | :--- | :--- |
| **SEV-1 (Critical)** | Suspected cross-tenant data leak, credential/secret exposure, auth bypass, or total outage (`/api/health/ready` `503` across all users) | `< 15 minutes` |
| **SEV-2 (High)** | Gemini extraction outage, Resend email delivery outage (blocking registration/invites/resets), S3 upload/download failures, or elevated `500` errors on `ERROR_WEBHOOK_URL` | `< 1 hour` |
| **SEV-3 (Medium)** | Single-format parser edge case (`422`), `storage_deletion_outbox` `failed_permanent` backlog, or localized UI bug with workaround | `< 4 business hours` |
| **SEV-4 (Low)** | Minor UX issue or non-blocking warning in `report-only` CSP telemetry | Next working day |

---

## 3. Initial Triage Steps (First 10 Minutes)

1. **Check Liveness & Dependency Readiness:**
   - `curl -sS https://<env-domain>/api/health/ready`
   - Identify whether failure is `checks.database.ok: false`, `checks.storage.ok: false`, `checks.email.configured: false`, or `checks.gemini.configured: false`.
2. **Correlate by `X-Request-Id`:**
   - Every `/api/*` response includes `X-Request-Id`, and `ERROR_WEBHOOK_URL` payloads include `requestId`, `method`, `path`, `statusCode`, `organizationId`, `userId`, and redacted `message`.
   - Filter Cloud Logging by `jsonPayload.requestId="<ID>"` or `jsonPayload.level="error"`.
3. **Preserve Evidence:** Do not delete `audit_logs` or overwrite failing Cloud Run logs before capturing incident context.

---

## 4. Scenario-Specific Response Playbooks

### Scenario A — Suspected Credential, API Key, or Session Compromise (SEV-1)

1. **Revoke Active Sessions:**
   - Revoke affected user/org rows in `sessions` (`UPDATE sessions SET revoked_at = NOW() WHERE user_id = '<USER_ID>';` or all sessions if `SESSION_SECRET` leaked).
   - If the user authenticated via Google Sign-In, also revoke Firebase refresh tokens via Firebase Admin SDK / Firebase Console (`revokeRefreshTokens(uid)` — enforced on next token check via `FIREBASE_CHECK_REVOKED=true`).
2. **Rotate Compromised Secrets Immediately in Secret Manager:**
   - `SESSION_SECRET` (invalidates local signed document tokens immediately)
   - `RATE_LIMIT_HMAC_SECRET` (if leaked; safely resets active 15m rate buckets)
   - `GEMINI_API_KEY`, `RESEND_API_KEY`, `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`, or `SQL_PASSWORD` as applicable.
3. **Deploy New Cloud Run Revision** picking up rotated Secret Manager versions.
4. **Audit & Notify:** Inspect `audit_logs` for the affected `organization_id` and `actor_user_id`; notify affected pilot customer owner per DPDPA/contractual obligations.

### Scenario B — Suspected Tenant Isolation Anomaly or Unauthorized Membership (SEV-1)

1. **Immediate Containment:** Temporarily suspend suspected account (`organization_memberships.status = 'suspended'`) and revoke active `sessions` for that user.
2. **Verify DB Integrity:** Run `drizzle/0001_tenant_integrity_preflight.sql` (read-only) to confirm zero cross-organization rows exist in PostgreSQL (`0001` composite FKs enforce tenant boundaries at the DB layer).
3. **Trace Entry Point:** Inspect `audit_logs` (`INVITATION_*`, `MEMBER_*`, `DOCUMENT_*`, `QUOTATION_*`) and HTTP request logs for the user/org.

### Scenario C — Gemini AI Extraction Outage or High Latency (SEV-2)

1. **Verify Cause:** Check logs for `504` (`AI extraction timed out`), `429`/`RESOURCE_EXHAUSTED` (Gemini quota), or `502` (`PERMISSION_DENIED`/`API_KEY_INVALID`).
2. **Confirm Quota Fairness:** Because `ai_extraction_reservations` releases reservations cleanly on failure (and `runScheduledMaintenance()` releases expired reservations past the 10-minute TTL), failed extractions **do not permanently consume** a customer's monthly extraction quota. Verify `ai_extraction_reservations` status in DB if any customer reports stuck count.
3. **Workaround During Upstream Outage:** Guide pilot buyers to enter or upload manual line-item quotes or wait for upstream Gemini recovery; monitor GCP AI quota dashboard.

### Scenario D — S3 / R2 Object Storage Errors or Orphan Cleanup Backlog (SEV-2 / SEV-3)

1. **Check `/api/health/ready` (`checks.storage`):** Confirm whether bucket credentials, endpoint reachability, or CORS rules are failing.
2. **Check `storage_deletion_outbox`:** Look for `storage_deletion_retry_scheduled` or `storage_deletion_permanent_failure` log events and follow Section 6 of `docs/BACKUP_AND_RECOVERY_RUNBOOK.md` after storage recovers.

### Scenario E — Resend Email Delivery Failure (SEV-2)

1. **Impact Assessment:** User account creation (`/api/auth/register`) remains atomic and succeeds even during Resend outages (`verificationEmailSent: false`), and `/api/auth/forgot-password` remains non-enumerating (`200`). However, new email verification, password reset links, invitation emails, and `/api/public/contact` notifications will not deliver until Resend/DNS recovers.
2. **Remediation:** Inspect Resend dashboard for bounce/suppression/domain verification/rate-limit alerts (`401` invalid key vs `429`/`5xx` transient), repair DNS/key, and instruct pending users to click **Resend Verification Email** or admins to re-issue pending invitations.

### Scenario F — Malicious Upload / Spreadsheet Parser Alert (SEV-2 / SEV-3)

- `server/fileSecurity.ts` enforces strict magic-byte validation (`PDF`, `PNG`, `JPEG`, `WEBP`, `XLSX` ZIP signature, `XLS` OLE2, `CSV` UTF-8 checks) and `server/geminiExtractor.ts` runs Excel/CSV parsing inside an isolated memory/timeout-capped child process (`spreadsheetWorker.mjs`) with environment secrets stripped (`env: { NODE_OPTIONS: '' }`).
- **If repeated `413`/`415`/`422` errors occur from one IP/account:** Inspect `rate_limit_buckets` and `audit_logs`; suspend compromised user/org if intentional abuse is observed.

---

## 5. Post-Incident Review

Within 48 hours of any SEV-1 or SEV-2 incident:
1. Document timeline, root cause, `X-Request-Id` evidence, customer impact, and corrective actions.
2. Add an automated regression test in `tests/` before closing the incident ticket.
