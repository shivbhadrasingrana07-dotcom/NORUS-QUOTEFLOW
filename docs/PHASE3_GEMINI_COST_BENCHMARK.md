# NORUS QUOTEFLOW — Phase 3 Gemini Extraction Cost & Accuracy Benchmark Plan

**Active Model Pinned in Code:** `gemini-4-hydrogen` (`server/geminiExtractor.ts:32`)  
**Current Execution Status:** **`UNVERIFIED`** (`costVerified: false` in `server/usagePolicy.ts:795`; zero live Gemini API calls executed during Phase 3 read-only audit)  
**Verified Official Model Pricing (2026-12-09):**
- **`gemini-4-hydrogen` (Preview / Configured):** **$1.50 / 1M** input tokens, **$7.50 / 1M** output tokens (including thinking tokens), **$0.075 / 1M** cached input tokens.
- **`gemini-3.8-flash` (Fallback Lower-Cost Comparison Model):** **$0.75 / 1M** input, **$3.75 / 1M** output introductory through Dec 31, 2026 (increasing to **$1.50 / $7.50** Jan 1, 2027).

> **Strict Rule:** Do **NOT** execute this benchmark against real customer or supplier quotations. All 10 documents below must be synthetic fixtures created by internal QA/engineers with zero customer PII/GSTINs/confidential pricing.

---

## 1. Why Benchmarking Before Customer Launch Is Mandatory

1. Multimodal PDF ingestion consumes image/page tokens per PDF page plus JSON schema output (`responseSchema` in `server/geminiExtractor.ts:862-921`) and any internal thinking tokens (`thoughtsTokenCount`).
2. Existing tier quotas (`60` Starter / `250` Professional / `800` Business in `server/usagePolicy.ts:56-79`) are explicitly tagged `isUnvalidatedHypothesis: true`.
3. `AI_MONTHLY_TOKEN_BUDGET` defaults to unlimited (`null`) unless calibrated from empirical token telemetry (`ai_token_usage_logs`).

---

## 2. Synthetic Indian Manufacturing Benchmark Suite (10 Documents)

Every document targets a distinct real-world Indian SME quotation pattern (Valves/Pumps, Precision Engineering, Auto-Components):

| Case ID | Segment & Format | Pages / Size Target | Complexity & Trap Features Tested | Expected Line Count |
| :--- | :--- | :---: | :--- | :---: |
| **BM-01** | Industrial Valve — Clean Digital PDF | 1 page | Single-page GST (`CGST 9% + SGST 9%`), Ex-Works Pune, clear UOM (`Nos`) | 4 |
| **BM-02** | Precision CNC Fasteners — Multi-page PDF | 4 pages | `Box of 50 Nos` pack UOM conversion (`uomConversionFactor: 50`), page-break table | 18 |
| **BM-03** | Centrifugal Pumps — PDF with Intentional Arithmetic Error | 2 pages | Vendor printed qty x rate != printed `lineTotalQuoted` (tests verbatim extract + deterministic math flag) | 6 |
| **BM-04** | Auto-Components — Scanned / Mobile Photo PDF (Skewed, Stamp) | 2 pages | Rotated stamp, handwritten P&F surcharge, `IGST 18%`, freight `"extra at actuals"` (`missingFreightWarning=true`) | 8 |
| **BM-05** | Foundry Casting — Dense Multi-Line PDF Near Limit | 10 pages | 45+ line items, partial items omitted (`not_quoted`), alternate metallurgy spec (`alternate_spec`) | 45 |
| **BM-06** | Fasteners & Seals — Vendor Excel Workbook (`.xlsx`) | 2 sheets | Processed via isolated `spreadsheetWorker.mjs` (0 PDF image tokens; formula values extracted) | 22 |
| **BM-07** | Legacy Supplier Format — `.csv` Export | 1 file | Quoted commas, INR currency prefix, `"per Set"`, discounts per line | 12 |
| **BM-08** | Import Gearboxes — Multi-Currency (`USD`) PDF | 2 pages | `USD` unit rates, `taxIncludedInRates=false`, sea freight + packing charges | 5 |
| **BM-09** | WhatsApp / Plain Email Quote Paste (`rawEmailText`) | Text (~1.8 KB) | Informal Indian SME style: `"SS316 Flange 2 inch @ 1450/- + GST 18% extra, delivery 3 wks"` | 6 |
| **BM-10** | Adversarial / Boundary Rejection Test | 30-page PDF + `.xlsm` | Verifies `AI_MAX_PDF_PAGES=25` rejects with `HTTP 422` & `.xlsm` rejects `HTTP 415` at **$0 Gemini cost** | 0 (Rejected) |

---

## 3. Required Telemetry Schema & Per-Extraction Cost Formula

Record the following metrics directly from `extractQuotationWithTelemetry()` (`server/geminiExtractor.ts:741`) and `ai_token_usage_logs`:

| Field Logged | Source in Codebase | Unit |
| :--- | :--- | :--- |
| `promptTokenCount` | `tokenUsage.promptTokenCount` | tokens |
| `candidatesTokenCount` | `tokenUsage.candidatesTokenCount` | tokens |
| `thoughtsTokenCount` | `tokenUsage.thoughtsTokenCount` | tokens |
| `totalTokenCount` | `tokenUsage.totalTokenCount` | tokens |
| `durationMs` | End-to-end wall latency (`extractQuotationWithTelemetry`) | ms |
| `retryCount` | Transient `429`/`503` retries (`AI_MAX_RETRIES=2`) | integer |
| `fieldAccuracyPct` | Field exact/tolerant match vs synthetic ground truth | `%` |
| `humanEditFieldsCount` | Fields an engineer must manually correct in Review UI | count |
| `costUsd` | Computed per formula below (`costVerified: true`) | USD |

**Exact Cost Formula (`gemini-4-hydrogen`):**
```text
input_cost_usd  = (promptTokenCount / 1,000,000) * 1.50
output_tokens   = candidatesTokenCount + COALESCE(thoughtsTokenCount, 0)
output_cost_usd = (output_tokens / 1,000,000) * 7.50
cost_per_quote_usd = input_cost_usd + output_cost_usd
cost_per_quote_inr = cost_per_quote_usd * 84.50   -- reference rate in server/geminiExtractor.ts:36
```
*(Verify in `usageMetadata` telemetry during BM-01..09 whether Gemini SDK already folds `thoughtsTokenCount` into `totalTokenCount` / `candidatesTokenCount` or reports it disjointly; use the conservative higher billing figure if ambiguous.)*

---

## 4. Execution Procedure in Staging (Post-Provisioning Only)

1. Confirm staging secrets (`GEMINI_API_KEY` from Paid Tier billing project, `AI_EXTRACTION_ENABLED=true`, `AI_MAX_PDF_PAGES=25`, `AI_MAX_OUTPUT_TOKENS=8192`, `AI_MAX_RETRIES=2`).
2. First run the built-in automated CI calibration check:
   ```bash
   RUN_LIVE_GEMINI_TESTS=true npm run test
   # OR as part of staging verification gate:
   npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized --target=staging --enable-live-gemini
   ```
3. Next upload synthetic fixtures `BM-01` through `BM-10` inside a dedicated `staging-benchmark-org` organization.
4. Export summary SQL telemetry from staging DB (`ai_token_usage_logs`):
   ```sql
   SELECT model, outcome,
          COUNT(*) AS runs,
          ROUND(AVG(prompt_token_count)) AS avg_prompt_tokens,
          ROUND(AVG(candidates_token_count)) AS avg_candidate_tokens,
          ROUND(AVG(thoughts_token_count)) AS avg_thought_tokens,
          ROUND(AVG(total_token_count)) AS avg_total_tokens,
          MAX(total_token_count) AS p100_total_tokens
   FROM public.ai_token_usage_logs
   WHERE organization_id = '<staging-benchmark-org-id>'
   GROUP BY model, outcome;
   ```
5. Purge synthetic benchmark documents afterward via standard delete flow to also verify `storage_deletion_outbox`.

---

## 5. Acceptance Thresholds & Budget Calibration

| Acceptance Gate | Threshold for Pilot Launch Sign-Off | Action If Failed |
| :--- | :--- | :--- |
| **Token Data Completeness** | `100%` of `BM-01..09` emit `usageAvailable = true` (`unavailableEventsCount = 0`) | Fix metadata parser before metering customer orgs |
| **Critical Price/Qty Accuracy** | `>= 95%` accuracy on `quotedUnitRate`, `quotedQty`, `taxRatePct` on clean PDFs/XLSX (`BM-01,02,06,07`) | Tune system prompt / deterministic validation |
| **Scanned Quote Quality (`BM-04`)** | `>= 85%` field capture + confidence `< 0.70` flagged on ambiguous stamps/rates for human review | Document human-review SOP & adjust confidence warning |
| **Silent Fabrication Rate** | **0%** hallucinated prices (unprinted rates remain `null`) | Hard blocker — inspect prompt & `parseAndValidateAiJson` |
| **Latency (P95)** | `<= 30s` (`< 45s` `AI_EXTRACTION_TIMEOUT_MS`) across 1–10 page quotes | Increase timeout or tune `thinking` budget if needed |
| **Unit Economics Guard** | Mean extraction cost must preserve `> 75%` gross margin against planned SaaS tier price (`PHASE3_COST_MODEL.md`) | Lower `AI_MAX_PDF_PAGES` (`15`), cap retries, or switch model |

**Calibrating `AI_MONTHLY_TOKEN_BUDGET`:**
Set org/tier monthly token ceiling via `Math.ceil(p90_total_tokens_per_quote * tier_monthly_extraction_limit * 1.25)`. For example, if staging benchmarks measure `8,000` P90 tokens/quote:
- **Starter (`60` extractions/mo)** soft target ceiling = `60 * 8,000 * 1.25 = 600,000 tokens/mo` (`~$0.90–$1.80` worst-case AI COGS/org).
- **Professional (`250` extractions/mo)** = `2,500,000 tokens/mo`.
