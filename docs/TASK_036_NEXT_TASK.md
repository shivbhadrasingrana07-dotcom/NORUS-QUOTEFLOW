# NORUS QUOTEFLOW — Task 036 Recommended Next Task (`TASK 037`)

**Selected Single Next Task:** **Task 037 — Pre-Pilot Engineering Hardening, Migration Runner Consolidation & Real-PG Production-Mode CI Smoke**  
**Priority:** **`P0 / P1` Release Blocker Closure (Final Repo Code Gate Before Staging Cutover)**  
**Predecessor Baseline:** Remote `main` @ `54914d59` (`Task 035`)  
**Rationale:** Task 036 confirmed that `Task 035` completed the core P1 UI/CRUD/audit features, **but left `6` concrete engineering/security defects (`MCR-01`, `MCR-05`–`MCR-10`, `MCR-14`) inside the codebase plus doc contradictions in `API_DOCUMENTATION.md`**. Fixing these inside Task 037 finishes the application codebase cleanly so the immediately following **Operator Staging Cutover & Live Verification Gate** deploys hardened, contradiction-free code.

---

## 1. Exact Scope for Task 037 (Repo Engineering Only)

1. **Bound / Stream Audit Export & Resolve Doc Drift (`MCR-06`):**
   - Enforce an explicit safety cap (e.g., `MAX_AUDIT_EXPORT_ROWS`, returning clear truncation header/metadata or `413`/limit notice) OR stream chunked NDJSON/CSV responses in `GET /api/audit-logs/export` (`server.ts:2192-2228`, `server/pgStore.ts:5899-5958`, `server/demoWorkspace.ts:2511-2517`) so large org histories cannot exhaust container RAM, matching `docs/API_DOCUMENTATION.md:130`.
2. **Enforce Active-RFQ Guard on `deleteSupplier` & Align Docs (`MCR-05`):**
   - Update `PgDataStore.deleteSupplier` (`server/pgStore.ts:2823-2836`) and `DemoWorkspaceStore.deleteSupplier` (`server/demoWorkspace.ts:2258-2262`) to **reject (`409 Conflict`) supplier deletion when referenced in any RFQ's `invitedSupplierIds`** (matching `docs/API_DOCUMENTATION.md:38,121` and directing users to Archive instead) rather than silently stripping historical/active RFQ invitation lists.
3. **Wrap `resend-verification` & `invitations` Email Dispatch Cleanly (`MCR-08`):**
   - Wrap `emailProvider.send(...)` in `POST /api/auth/resend-verification` (`server.ts:1589`) and `POST /api/organizations/current/invitations` (`server.ts:1811`) with structured `try/catch` handling: return actionable non-500 status/payload (`emailSent: false` / clean rollback or retryable state on invitation failure) without crashing with `500` or silently abandoning orphaned pending DB rows.
4. **Add PG-Backed Rate Limiters to Unthrottled Read/Switch/Document Routes (`MCR-07`):**
   - Apply `PostgresRateLimitStore` rate limiters (`mutationRateLimiter` / dedicated read-heavy / export / signed-url limiters) to `POST /api/organizations/switch`, `POST /api/invitations/accept`, `GET /api/workspace`, `GET /api/organization/usage`, `GET /api/audit-logs`, `GET /api/audit-logs/export`, `GET /api/documents/:docId/signed-url`, and `GET /api/documents/:docId/content`.
5. **Clamp Line-Level `normalizedUnitLanded >= 0` (`MCR-01`):**
   - Floor `normalizedUnitLanded` (and `normalizedUnitGross`) at `0` in `server/normalization.ts:194-195` when `globalDiscount` exceeds a line's base + tax, maintaining strict consistency with quote-level `totalLandedCost >= 0` (line `223`) and `exporters.ts` formulas.
6. **Consolidate Migration Runner, Optional Audit Trigger & Production-CSP Real-PG CI Smoke (`MCR-09`, `MCR-10`, `MCR-14`):**
   - Create an idempotent `scripts/apply-pg-migrations.ts` runner tracking `0000`–`0004` identically across CI and Cloud SQL deployment (`_journal.json` drift mitigation).
   - Add an `audit_logs` PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger (supporting safe org deletion cascade or test teardown cleanly) if compatible with PG16 integration tests.
   - Add a real `postgres:16-alpine` + `NODE_ENV=production` + `CSP_MODE=enforce` Playwright smoke test into `.github/workflows/ci.yml` verifying login, org switch, RFQ/usage load, and `0` CSP violations end-to-end against real PostgreSQL.

---

## 2. Strictly Out of Scope for Task 037

- Provisioning live Cloud SQL / S3 / R2 / Resend DNS / custom domains or mutating production databases.
- Activating MoR checkout/billing, changing `REVIEW DRAFT` legal notices without adult owner/counsel sign-off, or submitting marketplace listings.
- Unauthorized `git commit` or `git push` commands.

---

## 3. Acceptance Criteria for Task 037

1. `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) pass with `0` errors.
2. Automated tests verify: (a) capped/bounded `GET /api/audit-logs/export`, (b) `409` on deleting suppliers present in `rfqs.invitedSupplierIds`, (c) graceful non-`500` handling on simulated `emailProvider.send` failures for `/resend-verification` and `/invitations`, (d) `429` throttling on newly protected routes, and (e) `normalizedUnitLanded >= 0` when `globalDiscount` exceeds base costs.
3. `.github/workflows/ci.yml` passes `verify` (`postgres:16-alpine`, `0` skipped DB tests) and `browser-e2e` (including the real-PG + `CSP_MODE=enforce` smoke test) cleanly after authorized push.

---

## 4. Immediate Follow-On Gate After Task 037

Once Task 037 is pushed and green on GitHub Actions, execute the **Operator Staging Cutover & Adult Governance Gate**: provision Cloud SQL `0001`–`0004` + PITR restore drill, `org:bootstrap-owner`, private S3/R2, Resend DNS, Firebase Authorized Domains, `RUN_LIVE_GEMINI_TESTS=true` unit-economics calibration, and adult (`18+`) legal entity sign-off prior to Pilot Customer #1.
