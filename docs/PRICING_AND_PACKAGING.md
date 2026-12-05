# Pricing, Packaging & AI Unit Economics Audit (Audit D)

**Audit Date:** 2026-11-30  
**Codebase Reference:** `server/usagePolicy.ts`, `src/db/schema.ts`, `server/geminiExtractor.ts`, `server.ts` (`GET /api/organization/usage`)  
**Important Notice:** The INR tier prices (`₹2,999`, `₹7,999`, `₹18,999/mo`) and quota thresholds in `server/usagePolicy.ts` (`isUnvalidatedHypothesis: true`) are **unvalidated commercial hypotheses**. Do not treat them as proven market prices or verified unit economics.

---

## 1. Current Implementation vs. Commercial Billing Reality

### What Already Exists in Code (`server/usagePolicy.ts` & `server/pgStore.ts`)
- **`organizations.plan_tier`:** `'legacy'` (grandfathered, non-blocking), `'starter'`, `'professional'`, `'business'` (new orgs default to `resolveDefaultNewOrgPlan() -> 'starter'`).
- **Hard Server Enforcement (`429`):
  - `starter`:** `60` AI extractions/UTC month + `5 GiB` private storage.
  - **`professional`:** `250` AI extractions/UTC month + `25 GiB` private storage.
  - **`business`:** `800` AI extractions/UTC month + `100 GiB` private storage.
- **Transactional Concurrency & Telemetry:** Two-phase `ai_extraction_reservations` (`FOR UPDATE` + `Idempotency-Key` + maintenance expiration) and `ai_token_usage_logs` capturing real Gemini `usageMetadata`.

### What Already Exists vs. What Is Missing Before Charging Money
1. **In-App Quota & Plan UI (`IMPLEMENTED — Task 035`):** `GET /api/organization/usage` (`server.ts`) is wired to `src/components/UsageQuotaPanel.tsx` (`OrganizationView`), `DashboardView`, `RfqWorkspace` Upload tab warnings, and `src/lib/apiError.ts` (`429` quota banner).
2. **Seat / Multi-Organization Cap Enforcement (`MISSING`):** `organizationMemberships` and `POST /api/organizations` have **no** plan-based user seat limit or organization-count limit (e.g., if Starter caps at 3 users or Business allows 3 plants, that check is not yet enforced in `server/pgStore.ts`).
3. **Feature-Gate Separation (`PARTIAL`):** Currently, all plans unlock split awards, Item Price Memory, Excel/PDF exports, and audit logs identically—only extraction volume and storage differentiate tiers.
4. **Checkout, Upgrade, Downgrade, Cancellation & Webhook Lifecycle (`MISSING`):** Zero payment provider integration (`0` checkout URLs, webhooks, plan provisioning handlers, or cancellation flows).
5. **Custom Enterprise / Over-Limit Handling (`PARTIAL`):** DB overrides (`monthly_extraction_limit_override`, `storage_limit_bytes_override`) exist in schema and `UsageQuotaPanel` shows plan caps, but there is no self-serve upgrade checkout CTA or overage pack billing flow when a user hits HTTP `429`.

---

## 2. Legitimate Feature Allocation Across Tiers (Code-Aligned)

The following mapping uses **only capabilities that genuinely exist or are simple policy caps on existing code**:

| Capability | **Starter** *(Hypothesis: ₹2,999/mo or ~$49/mo)* | **Professional** *(Hypothesis: ₹7,999/mo or ~$119/mo)* | **Business** *(Hypothesis: ₹18,999/mo or ~$249/mo)* |
| :--- | :--- | :--- | :--- |
| **Target Buyer** | Single-plant small machine shop / engineering unit | Growing SME manufacturer with active MD/approver separation | Multi-plant manufacturing group or procurement consultancy |
| **AI Extracted Quotations / Mo** | `60` / mo *(already enforced in `usagePolicy.ts`)* | `250` / mo *(already enforced)* | `800` / mo *(already enforced)* |
| **Private Document Storage** | `5 GiB` *(already enforced)* | `25 GiB` *(already enforced)* | `100 GiB` *(already enforced)* |
| **Organizations / Workspaces** | `1` organization *(needs backend enforcement before billing)* | `1` organization *(needs backend enforcement)* | Up to `3–5` organizations *(multi-org switcher already built)* |
| **Team Seats / RBAC** | Up to `3` active members + unlimited read-only/approver check? *(or 3–5 total seats; needs backend check)* | Up to `10` active members (full 5-role RBAC: Owner, Admin, Buyer, Approver, Viewer) | Up to `25` active members + priority onboarding |
| **Core Workflow** | RFQs, PDF/XLSX/CSV/image/email extraction, arithmetic gate, GST/VAT landed cost, single-package award, PDF/Excel CS export | Everything in Starter + **Split-Award Simulation** + **Item Price Memory & Price History** *(requires adding lightweight tier gate on split/price-memory if gated)* | Everything in Professional + Multi-plant shared catalog readiness / custom quota overrides (`*_override` columns already exist) |
| **Must Be Built Before Enforcing Tier Differences** | Seat cap check in `invite`, billing checkout/upgrade CTA. | Feature flag / tier enforcement if split-award or price-memory is gated to Pro+, plus upgrade prompt. | Multi-org quota cap enforcement + manual invoice/MoR billing flow. |

> **Recommendation on Feature Gating:** Keep **arithmetic verification**, **PDF/Excel exports**, and **audit logs** available on **all** paid tiers—never cripple procurement safety or core exports on Starter. Differentiate cleanly on **AI extraction volume, storage, team seats, multi-organization count, and advanced analytics/Item Price Memory/split awards**.

---

## 3. Pricing Metric Evaluation: Per-User vs. Organization-Based vs. Usage-Based

| Model | Fit for SME Manufacturing Procurement | Verdict |
| :--- | :--- | :---: |
| **Pure Per-User Pricing** *(e.g., ₹1,500/seat)* | **Poor primary metric.** In SME factories, only 1–3 buyers run RFQs, while 2–5 MDs, plant heads, and finance controllers only log in occasionally to approve awards or read audits. Charging per approver discourages team adoption and encourages password sharing. | **Reject as primary metric** |
| **Organization-Based Tier + Metered AI Document Quota** *(Current `usagePolicy.ts` design)* | **Strongest fit.** Matches how procurement teams think ("we process ~40 RFQs × 4 quotes = 160 supplier quotes/month"), includes generous/bundled team roles (`owner`/`buyer`/`approver`/`viewer`), aligns revenue directly with Gemini token + S3 storage COGS, and undercuts enterprise per-seat bloat (compare Precoro's flat-rate org tier from $499/mo). | **Recommended** |
| **Pure Pay-As-You-Go Usage** | **Unpredictable MRR** and creates friction before buyers upload quotes during an RFQ. Works better as optional add-on packs (`+100 extractions`) than the core subscription. | **Secondary / Add-on only** |

### International Pricing Hypothesis Note
- Selling solely in INR (`₹2,999`–`₹18,999`, roughly `$35`–`$225/mo` at `~₹84.5/$`) works well as a wedge for Indian SMEs, **but** international US/UK/EU manufacturers evaluate software against Precoro (`$499/mo`) and Zoho Procurement (`$35–$75/user/mo`).
- Consider **regionalized or international USD pricing bands** once validated (e.g., testing `$49`–`$79/mo` Starter / `$149/mo` Pro / `$299–$349/mo` Business for USD/GBP/EUR buyers vs. localized INR pricing for Indian SMEs—**both remain unvalidated until tested with real prospects**).

---

## 4. Gemini API Cost & Margin Impact Analysis (`gemini-4-hydrogen`)

Look closely at `server/geminiExtractor.ts:26`:
- Active model constant: `GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'`.
- Public external pricing benchmark observed (`ai.google.dev` / pricing summaries; **must be verified directly on Google AI pricing page & real `ai_token_usage_logs` before launch**):
  - **Input:** ~$1.50 per 1,000,000 tokens
  - **Output (including thinking/reasoning tokens if enabled):** ~$7.50 per 1,000,000 tokens
- FX assumption in `server/geminiExtractor.ts`: `1 USD ≈ ₹84.50`.

### Sensitivity Model *(Hypothetical Token Scenarios — `tokenCostVerified: false`)*

| Scenario | Est. Input Tokens / Quote | Est. Output Tokens / Quote | Est. AI Cost / Quote | Starter (`60` docs) AI COGS | Pro (`250` docs) AI COGS | Business (`800` docs) AI COGS |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Light** (text email / compact CSV / 1–2p PDF) | 4,000 | 1,500 | **~$0.017** (~₹1.46) | ~$1.04 (~₹87) | ~$4.31 (~₹364) | ~$13.80 (~₹1,166) |
| **Typical** (3–5p scanned industrial PDF / medium XLSX) | 15,000 | 3,500 | **~$0.049** (~₹4.12) | ~$2.93 (~₹247) | ~$12.19 (~₹1,030) | ~$39.00 (~₹3,296) |
| **Heavy** (15–25p multi-page BOM scan + verbose JSON + retries) | 60,000 | 8,000 | **~$0.150** (~₹12.68) | ~$9.00 (~₹761) | ~$37.50 (~₹3,169) | ~$120.00 (~₹10,140) |

### Key Margin Takeaways
1. **Why Unlimited / AppSumo Lifetime Deals Are Dangerous Today:** On **Starter (`₹2,999/mo`)**, if a user hits 60 heavy multi-page PDF scans (`~₹761` AI COGS) + MoR fee (`~5% + ₹35–₹45` ≈ `₹190`) + S3/Cloud SQL/Resend overhead, gross margin drops rapidly—and on a $59–$99 **Lifetime Deal**, heavy AI usage turns cash-flow negative within months.
2. **Existing Safeguards Help:** `PLAN_POLICIES` (`60`/`250`/`800` doc caps), `10 MB` spreadsheet limit / `250` row cap (`spreadsheetWorker.mjs`), and `25 MB` upload cap protect against runaway payloads, **but** multi-page PDF page limits (`pdf` page count isn't capped separately in `server.ts` yet) and `thinking` token overhead need telemetry measurement.
3. **Model Optimization Lever:** Once real `ai_token_usage_logs` data is collected, evaluate whether smaller/faster models (e.g., Flash-tier models where schema accuracy holds) cut COGS 2x–5x without losing extraction reliability.

---

## 5. Exact Metrics That MUST Be Measured Before Finalizing Prices

Run 1–3 assisted manufacturing pilots with `ai_token_usage_logs` active and record:
1. **Median & P95 `promptTokenCount`, `candidatesTokenCount`, and `thoughtsTokenCount`** per supplier quote across real scanned PDFs, native PDFs, `.xlsx`, and WhatsApp text.
2. **Extraction Retry / Failure Rate:** How often buyers re-upload or retry the same quote (`outcome='failed'` logs vs `'succeeded'`).
3. **Monthly Volume per Real SME:** Actual RFQs/month and supplier quotes/RFQ (are `60` / `250` / `800` caps too tight or overly generous?).
4. **Human Audit Time Saved:** Minutes spent reconciling in QUOTEFLOW vs. previous Excel manual workflow.
5. **Actual Seat Ratios:** Count of active `buyer` users vs. `approver`/`viewer` users per plant.
6. **Willingness-to-Pay Discovery:** Direct pilot feedback on monthly/annual budget in India (`₹`) vs. international (`$`).
