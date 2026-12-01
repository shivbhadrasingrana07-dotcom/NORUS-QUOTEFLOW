# NORUS QUOTEFLOW — Design Partner Program (First Assisted 14-Day Pilot)

**Task:** Task 030 — Customer Acquisition & First Design Partner (Phase 6)  
**Cohort Target:** **1 initial manufacturing Design Partner** (first slot of the `1–3` controlled pilot cohort defined in `docs/PILOT_PROGRAM.md`)  
**Duration:** **14 days** (assisted onboarding Week 1 + independent operational check Week 2)  
**Commercial Terms During Pilot:** **Unpaid (`₹0` / `$0`)** — no live payment collection or billing obligations during evaluation.

---

## 1. Hard Pre-Start Gate (Pilot CANNOT Begin Until These Clear)

No real supplier quotations, buyer workspaces, or commercial pilot agreements may begin with Design Partner #1 until **100% of Task 029 staging and governance gates** are verified complete:

1. **Task 029 Staging & CI Gates:**
   - Verified commits pushed to GitHub with green `.github/workflows/ci.yml` (`postgres:16-alpine` applying `0000`–`0003` + rollbacks + all integration & Chromium E2E tests).
   - Isolated staging environment provisioned (`NODE_ENV=production`, `DEMO_MODE=false`): Cloud SQL automated daily backups + 7-day PITR + pre-DDL snapshot, `0001`–`0003` applied, private S3/R2 bucket (`STORAGE_PROVIDER=s3`), verified Resend DNS domain (`RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`), distinct `SESSION_SECRET` & `RATE_LIMIT_HMAC_SECRET`, `APP_URL`, `ERROR_WEBHOOK_URL`, Firebase Console Authorized Domains + Identity Toolkit IAM permission, and `CSP_MODE=enforce`.
   - `GET /api/health/ready` returning `200 OK` across all checks.
2. **Live Gemini Telemetry Calibration:** `RUN_LIVE_GEMINI_TESTS=true` and sample synthetic multi-format quotes verified in staging with `ai_token_usage_logs` recording real token/cost figures.
3. **Adult Legal Signatory Governance (Non-Negotiable):** Because the founder is under 18, the **adult legal business owner / guardian-managed signatory** must review and sign the Pilot Participation & Confidentiality Acknowledgment (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) alongside an authorized signatory of the participating manufacturer.
4. **No Premature Promises:** During discovery/outreach before these gates pass, prospects may only be shown fictional demo walkthroughs (`DEMO_MODE`) and invited to join the *upcoming* pilot waitlist without promising a specific production launch date.

---

## 2. Design Partner Eligibility Criteria

Only select a first partner that meets **all** five operational filters (verified during the 20-minute discovery call):
1. **Sector & Size:** Precision engineering, valves/pumps, industrial machinery, auto components, or industrial fabrication manufacturer in India (`25–250` employees).
2. **Active RFQ Volume:** Processes **at least 3–4 multi-line RFQs per 2 weeks**, collecting **3+ supplier quotes per RFQ** in mixed PDF/Excel/WhatsApp formats.
3. **Real Comparison Friction:** Currently experiences manual Excel comparison time sink or UOM/freight/GST comparison discrepancies—validated via concrete past examples, not vague interest.
4. **Two-Person Commitment:** At least **1 Purchase Manager / Buyer** (daily operator) AND **1 Owner / MD / Approver** willing to run **2+ real RFQs** in Week 1 and participate in feedback calls.
5. **Alignment on Pre-PO Scope:** Understands QUOTEFLOW ends at approved Comparative Statement export (`.xlsx`/`.pdf`) for Tally/ERP PO entry and does not push automated POs into Tally/SAP.

---

## 3. Data Security, Confidentiality & NDA Expectations

Manufacturing supplier rates and BOM specifications are commercially sensitive. Before Day-1 upload:
- **Mutual Confidentiality / Pilot Terms:** Execute an adult-signed simple Pilot Participation & Confidentiality Acknowledgment confirming:
  - All uploaded RFQs, supplier quotes, pricing, and vendor records remain **100% the partner company's property**.
  - NORUS will **not** share, resell, benchmark publicly, or use the partner's confidential pricing data in external demos or marketing without explicit separate written consent.
- **Technical Isolation:** Partner runs inside a dedicated organization tenant (`org_id`-scoped SQL queries + private encrypted S3/R2 objects served only via short-lived signed URLs). Do **not** grant access to `org-kalyani-hydraulics` or mix test fixtures.
- **Data Deletion Right:** At Day 14, if the partner chooses not to continue, all organization records and uploaded quote files are purged upon written request and cleaned via `storage_deletion_outbox` (`docs/BACKUP_AND_RECOVERY_RUNBOOK.md`).

---

## 4. Onboarding Steps & 14-Day Schedule

*(Executes `docs/PILOT_ONBOARDING_GUIDE.md` & `docs/CUSTOMER_PILOT_RUNBOOK.md`)*

| Day | Milestone | Concrete Activities |
| :---: | :--- | :--- |
| **Day 0** | **Pre-Flight** | Verify staging `/api/health/ready`, adult-signed pilot acknowledgment received, record partner's baseline pre-pilot minutes/RFQ from discovery. |
| **Day 1** | **Kickoff (30 min)** | Partner registers owner account, verifies email, sets `INR` + `INDIA_GST` (creditable ITC), invites Buyer + Approver roles, imports `5–10` suppliers/items, runs optional sample RFQ, and uploads **1st real active RFQ**. |
| **Days 2–6** | **Assisted Real RFQs** | Partner processes **2+ real multi-quote RFQs** (PDF/Excel/WhatsApp) through Extraction Review, Arithmetic Gate, Landed-Cost Matrix, and Approval/CS export. Operator monitors `ERROR_WEBHOOK_URL`, `ai_token_usage_logs`, and extraction friction daily. |
| **Day 7** | **Mid-Pilot Check-in (20 min)** | Structured review: measure manual corrections per quote, identify UOM/freight/PDF layout failures, verify whether Approver actually reviewed/signed off inside QUOTEFLOW. |
| **Days 8–13** | **Independent Operation** | Partner runs additional RFQs independently with minimal support to test whether the workflow sticks without founder hand-holding. |
| **Day 14** | **Closeout & Conversion Call (30 min)** | Review observed metrics against pre-pilot baseline, capture honest friction points, run structured pricing & continuation check (`docs/PRICING_VALIDATION_PLAN.md`), and confirm Keep / Iterate / Exit. |

---

## 5. Weekly Feedback Cadence & Metrics Tracked

- **Touchpoints:** Day 1 Onboarding (`30 min`) -> Day 4 Async WhatsApp/Email pulse (`5 min`) -> Day 7 Mid-Pilot Call (`20 min`) -> Day 14 Closeout & Value Review (`30 min`).
- **Quantitative Metrics Observed (No Guessing):**
  1. Multi-quote RFQs created & completed end-to-end (`Target: >= 3` over 14 days).
  2. Total supplier quotations extracted (`Target: >= 9` across PDF/Excel/image/text).
  3. Manual line corrections required per quotation & extraction failures logged.
  4. Median time from quote upload to Comparative Statement ready vs. Day-0 baseline.
  5. Approval workflow completion rate (`Buyer submit -> Approver approve/reject`) + CS PDF/Excel exports generated.
  6. Actual AI token cost incurred in `ai_token_usage_logs` for that partner's real documents.
- **Qualitative Questions (Day 7 & Day 14):**
  - Which exact step felt slower or riskier than Excel?
  - Did QUOTEFLOW catch any hidden math, UOM, freight, or GST difference you would have missed?
  - If we took QUOTEFLOW away tomorrow, would your team miss it—or happily go back to Excel?

---

## 6. Exit Criteria & Post-Pilot Conversion Path

At Day 14, classify the pilot strictly into one of three outcomes:
- **PASS (Validated Partner):** Partner processed `>= 3` real RFQs, confirmed accuracy/time benefit over Excel, Approver used the sign-off/CS export workflow, and partner expresses concrete commercial continuation intent (written LOI / willingness to pay at a validated monthly tier once billing is live).
- **ITERATE (Product Gap Found):** Partner saw partial value but hit repeatable friction (e.g., complex multi-page scanned PDFs, specific UOM/discount structures, missing Tally format). Log concrete product fixes before onboarding Partner #2.
- **EXIT (No Fit / Low Usage):** Partner reverted to Excel in Week 2 or saw insufficient value over existing spreadsheets. Document honest root cause and purge data cleanly if requested.

**Post-Pilot Continuation Rule:** Even on a **PASS**, paid subscription billing must only begin after adult legal entity/CA setup, finalized non-draft legal pages (`/privacy`, `/terms`, `/refund-policy`), in-app usage visibility UI (`GET /api/organization/usage`), and adult-owned MoR/payment onboarding are complete (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`).
