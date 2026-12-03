# NORUS QUOTEFLOW — Task 038 Remaining Blockers Before Staging Pilot & Public Launch

**Date:** 2026-12-03  
**Repo Engineering Status:** **`0` Open Application-Code `P0`/`P1` Blockers** *(Commit `1977956c` / CI Run `#35`)*

This register separates **completed application engineering** from the remaining **external infrastructure, live AI calibration, legal/commercial governance, and post-pilot feature items** that cannot be completed from code edits alone.

---

## 1. P0 External Prerequisites (Mandatory Before Live Staging / Pilot Customer #1)

| ID | Blocker | Category | Owner | Required Action & Acceptance Gate |
|---|---|---|---|---|
| **BLK-01** | Managed Cloud SQL `0001`–`0004` Cutover, Backups & PITR Restore Drill | Infrastructure / DB Ops | Operator / Infra | Enable daily Cloud SQL backups + `7`-day PITR, take on-demand snapshot, run `npm run db:migrate:schema -- --status` (`--baseline=0000` if needed), run `--apply`, claim `org-kalyani-hydraulics` (`npm run org:bootstrap-owner`), and complete a timed PITR clone restore drill (`docs/BACKUP_AND_RECOVERY_RUNBOOK.md`). |
| **BLK-02** | Production Hosting, Storage, Email, Firebase & Secrets Provisioning | Infrastructure / Secrets | Operator / Infra | Provision `APP_URL` + TLS + `ALLOWED_ORIGINS`, private S3/R2 bucket (`STORAGE_PROVIDER=s3` + `S3_*`), verified Resend DNS (`SPF`/`DKIM`/`DMARC` + `RESEND_API_KEY` + `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL`), Secret Manager secrets (`SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `GEMINI_API_KEY`), Firebase Authorized Domains + Identity Toolkit IAM (`FIREBASE_CHECK_REVOKED=true`), `ERROR_WEBHOOK_URL`, `CSP_MODE=enforce`, and Cloud Scheduler `npm run ops:maintenance`. Verify `GET /api/health/ready` returns `200`. |
| **BLK-03** | Live `gemini-4-hydrogen` Calibration (`costVerified: false`) | External AI / Economics | Operator / Product | Execute `RUN_LIVE_GEMINI_TESTS=true` with a live `GEMINI_API_KEY` in staging against representative sample quotes (`1p PDF`, `multi-page scan`, `XLSX`, email text); measure `ai_token_usage_logs` COGS vs. Google Cloud billing and update `docs/UNIT_ECONOMICS_VALIDATION.md` (`costVerified: true`). |
| **BLK-04** | Adult (`18+`) Business Governance & Final Legal Policies | Legal / Compliance | Founder / Counsel / CA | Establish an adult (`18+`) legal operator/entity, obtain qualified legal + CA GST/LUT sign-off, and replace all `REVIEW DRAFT — NOT FINAL LEGAL ADVICE` banners and bracketed placeholders on `/privacy`, `/terms`, `/refund-policy`, and `/security` (`Indian Contract Act 1872 s.11`, `DPDPA 2023`). |

---

## 2. Commercial & Go-To-Market Prerequisites (Mandatory Before Paid Self-Serve GA / Public Directories)

| ID | Blocker | Category | Timing | Required Action & Acceptance Gate |
|---|---|---|---|---|
| **BLK-05** | Assisted Manufacturing Pilots (`1–3` Design Partners) & Pricing Validation | GTM / Pilot | Staging -> Pilot | Conduct buyer discovery (`docs/CUSTOMER_PILOT_RUNBOOK.md`), onboard `1–3` assisted SME manufacturing teams, validate workflow ROI and willingness to pay on `/pricing` (`[UNVALIDATED]`), and gather `>= 5` real customer reviews before `G2`/`Capterra` submission. |
| **BLK-06** | MoR Billing, Checkout, Webhooks, Invoices & Seat Caps (`3`/`10`/`25`) | Commercial Engineering | Post-Pilot / Pre-GA | Dependent on **BLK-03** & **BLK-04** (adult entity/bank/MoR KYB): build checkout session, customer portal, subscription webhooks updating `organizations.plan_tier`, and server enforcement of `maxUsers` (`3`/`10`/`25`) in `server/usagePolicy.ts` & `server/pgStore.ts`. |
| **BLK-07** | Isolated Public `DEMO_MODE` Sandbox Host & Recorded Media | GTM / Marketing | Pre-Directory Launch | Deploy isolated `demo.<domain>` (`NODE_ENV=development` or dedicated non-prod sandbox with zero customer DB access), capture clean `DEMO-RFQ-2026-101` screenshots (`docs/assets/`), and record the 90s walkthrough (`docs/YOUTUBE_DEMO_PACKAGE.md`). |

---

## 3. Deferred Post-Pilot Product Polish (`P2` / `P3` — Non-Blocking)

1. **Self-Serve Account Profile Edit, Password Change & DPDPA Export/Delete (`MCR-13`, `P2`):** Add `PATCH /api/auth/me`, `POST /api/auth/change-password` (revoking other active sessions), and self-serve org data export/deletion endpoints ahead of open self-serve GA.
2. **Organization-Level Editable FX Rate Table (`MCR-01` partial, `P2`):** Allow workspace-wide default FX rates beyond per-quotation `exchangeRateToRfq` edits.
3. **Vite Code-Splitting (`MCR-02` / `OPS-14`, `P3`):** Lazy-load heavy export libraries (`jspdf`, `write-excel-file`, `html2canvas`) and split public marketing routes from authenticated workspace bundles to shrink the `1,491.84 kB` main JS chunk; migrate `vite.config.ts:22` `__dirname` to `import.meta.dirname`.
4. **Transitive Advisory Tracking (`MCR-12`, `P2`):** Upgrade `firebase` / `drizzle-kit` when non-breaking upstream patches resolve the `9` unreachable/CLI-only transitive advisories (`5` high via `firebase` Firestore/RTDB, `4` moderate via `drizzle-kit` nested `esbuild`).
5. **Cascade-Aware `audit_logs` DB Immutability Trigger (Optional Post-Pilot `P3`):** Keep application-enforced `INSERT`-only policy cleanly compatible with tenant `ON DELETE CASCADE`, or add a cascade-aware SQL trigger if enterprise audit compliance explicitly requires DB-level enforcement.
