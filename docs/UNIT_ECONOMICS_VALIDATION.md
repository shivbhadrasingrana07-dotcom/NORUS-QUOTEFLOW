# Unit Economics & AI Cost Validation Plan — NORUS QUOTEFLOW

> **Critical Transparency Rule:** As of Task 029, **real-world AI token cost and gross margins are UNVERIFIED** (`tokenCostVerified: false` in `server/usagePolicy.ts`). All token counts, cloud infrastructure bills, and margin scenarios below are **hypothetical modeling frameworks** until measured across live Gemini staging runs and controlled pilot usage.

---

## 1. What Is Currently Measured vs. What Remains Unmeasured

### Implemented & Verified in Code/Schema (`0002_usage_quotas_and_tokens.sql`)
- **`ai_token_usage_logs` table:** Records every extraction attempt per organization (`outcome`: `'succeeded' | 'failed'`), capturing `model` (`gemini-4-hydrogen`), `usage_available`, `prompt_token_count`, `candidates_token_count`, `total_token_count`, `thoughts_token_count`, and links to `reservation_id`, `document_id`, `quotation_id`.
- **`organization_monthly_usage` table:** Aggregates monthly `committed_extractions`, `total_prompt_tokens`, `total_candidates_tokens`, `total_tokens`, and `unavailable_events_count` per UTC month (`YYYY-MM`).
- **`GET /api/organization/usage` (`server.ts:1732`):** Exposes monthly extraction quota, byte storage usage, and token totals with explicit `tokens.costVerified: false`.

### Currently Unmeasured / Unverified
1. **Real `gemini-4-hydrogen` Token Distribution:** `RUN_LIVE_GEMINI_TESTS=true` has not been executed in the sandbox (`1` live Gemini test skipped), so actual median and P95 prompt, output, and thinking tokens on real Indian/global industrial supplier PDFs and spreadsheets remain **unmeasured**.
2. **Real Failure & Retry Multiplier:** How often multi-page scans trigger transient retries (`callWithTimeoutAndRetry()` retries up to 2x) or user re-uploads (`outcome = 'failed'`), adding token cost without consuming a committed quota unit.
3. **Actual Cloud Vendor Billing Invoices:** Actual monthly GCP Cloud Run, Cloud SQL, Cloudflare R2 / AWS S3, Resend, and payment processor / Merchant-of-Record (MoR) fees at pilot traffic volumes are **not yet billed or observed**.

---

## 2. Gemini Extraction Cost Estimation Methodology

Look at `server/geminiExtractor.ts`:
- Active model: `GEMINI_EXTRACTION_MODEL = 'gemini-4-hydrogen'` (requires verifying exact published per-1M token pricing for `gemini-4-hydrogen` directly on Google AI / Vertex pricing at staging/pilot time).
- **Per-Extraction AI Cost Formula:**

$$\text{Cost}_{\text{extraction}} = \frac{\text{PromptTokens}}{1{,}000{,}000} \times P_{\text{in}} + \frac{\text{CandidatesTokens} + \text{ThoughtsTokens}}{1{,}000{,}000} \times P_{\text{out}}$$

- **Effective Org AI COGS Formula (must include failed/retried calls!):**

$$\text{Monthly AI COGS}_{\text{org}} = \sum_{\text{all logs in period (succeeded + failed)}} \text{Cost}_{\text{log}}$$

> **Important Watchout:** Confirm during live staging testing whether `gemini-4-hydrogen` bills `thoughtsTokenCount` separately or inside `candidatesTokenCount` on the Gemini API billing invoice, so telemetry never double-counts or under-counts thinking tokens.

### Working Sensitivity Benchmarks *(Hypothetical Scenarios Only — Unverified)*

Using the reference pricing benchmark noted in `docs/PRICING_AND_PACKAGING.md` (`~$1.50 / 1M` input tokens, `~$7.50 / 1M` output+thinking tokens — **requires direct Google pricing verification**):

| Workload Profile | Hypothetical Input Tokens | Hypothetical Output + Thinking Tokens | Hypothetical Cost / Call | `60` Calls (Starter Cap) | `250` Calls (Pro Cap) | `800` Calls (Business Cap) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Light** (email text / 1–2p PDF / small CSV) | ~4,000 | ~1,500 | ~$0.017 *(~₹1.46)* | ~$1.04 | ~$4.31 | ~$13.80 |
| **Typical** (3–5p scanned PDF / medium XLSX) | ~15,000 | ~3,500 | ~$0.049 *(~₹4.12)* | ~$2.93 | ~$12.19 | ~$39.00 |
| **Heavy** (15–25p multi-page BOM PDF + reasoning) | ~60,000 | ~8,000 | ~$0.150 *(~₹12.68)* | ~$9.00 | ~$37.50 | ~$120.00 |

*(Note: At 1 USD ≈ ₹84.50 FX assumption in `server/geminiExtractor.ts`. Real costs may be materially higher if 20+ page PDFs or heavy thinking tokens dominate.)*

---

## 3. Non-AI Infrastructure Cost Categories

All fixed & variable non-AI COGS categories that must be tracked during pilot validation:

| Cost Category | Billing Driver | Expected Pilot Behavior *(Verify Against Actual Invoices)* |
| :--- | :--- | :--- |
| **Private Object Storage (Cloudflare R2 or AWS S3)** | `GB-month` stored + Class A (`PUT`) / Class B (`GET` signed URL) operations + egress (if AWS S3) | R2 has zero egress fee; `Starter` (`5 GiB`) to `Business` (`100 GiB`) storage limits bound max GB/org |
| **Transactional Email (Resend)** | Emails sent/month (`verify`, `reset`, `invite`, `/api/public/contact`) | Free/low-cost base tier at pilot volume (`< 3,000` emails/mo); verify overage tier cost |
| **Cloud Run (Compute)** | vCPU-seconds, memory-GB-seconds, min instances (`0` in pilot vs `1` warm in prod) | Scale-to-zero keeps idle staging cost minimal; watch cold-start latency vs `min-instances=1` fixed cost |
| **Cloud SQL (PostgreSQL 16)** | Instance vCPU/RAM tier (`db-f1-micro` / `db-custom`), SSD storage, automated backups + PITR | **Primary fixed floor cost** even with 1–3 customers; amortizes across more tenants later |
| **Payment / MoR Fees** *(Post-Pilot Only)* | Domestic PG (~2%–3% + GST) or International MoR (~5% + fixed fee per transaction) | **Zero during pilot**; must be deducted in gross-margin math before paid launch |

---

## 4. Gross-Margin Calculation Framework

Once live pilot telemetry (`ai_token_usage_logs`) and actual cloud invoices exist for Month 1, compute per-tenant and cohort gross margin strictly as:

$$\text{Monthly Gross Margin \%} = \frac{\text{Net Revenue} - (\text{AI COGS}_{\text{succeeded+failed}} + \text{Storage Cost} + \text{Email Cost} + \text{Allocated Compute/DB} + \text{Payment/MoR Fee})}{\text{Net Revenue}} \times 100$$

### Concrete Validation Steps During Staging & Pilot

1. **Before Pilot Customer #1 (Staging Calibration):**
   - Run 5 representative **fictional** supplier documents (1-page text, 3-page scanned PDF, 15-page PDF, 200-row XLSX, email text) through staging `/api/rfqs/:id/quotes/extract`.
   - Query `ai_token_usage_logs` and record exact observed `prompt_token_count`, `candidates_token_count`, `thoughts_token_count`, and latency (`durationMs`).
   - Compare calculated token cost against Google Cloud Billing / AI Studio usage export to verify pricing alignment.
2. **End of Day 14 (Cohort Analysis):**
   - Pull aggregate anonymized P50 and P95 token counts and failure/retry ratios across Pilot Customers #1–#3.
   - Check whether **multi-page PDF page caps** (`maxPages`) or an alternate model routing rule (e.g., lighter model for plain email/CSV vs. full model for complex scanned PDFs) are warranted if heavy PDFs push COGS above **15%–20% of target Starter revenue**.
   - Update `server/usagePolicy.ts` tier caps and commercial pricing hypotheses (`docs/PRICING_AND_PACKAGING.md`) using **verified** observed COGS before enabling paid billing.
