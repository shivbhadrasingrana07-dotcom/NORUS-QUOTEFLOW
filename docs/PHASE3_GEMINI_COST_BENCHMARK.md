# NORUS QUOTEFLOW — Phase 3 Gemini Extraction Cost, Privacy & Benchmark Plan (Phase 3A Corrected)

**Exact Configured Model ID:** `gemini-4-hydrogen` (`server/geminiExtractor.ts:32`)  
**Exact Configured API Endpoint:** **Gemini Developer API (`generativelanguage.googleapis.com`)** via `new GoogleGenAI({ apiKey })` (`server/geminiExtractor.ts:153-160`; omits `vertexai: true` and `location`)  
**Current Execution Status:** **`UNVERIFIED`** (`costVerified: false` in `server/usagePolicy.ts:795`; zero live Gemini API calls executed)  

> **Strict Rule:** Do **NOT** execute this benchmark against real customer/supplier quotations. Use only synthetic non-customer fixtures (`BM-01`..`BM-10`).

---

## 1. Privacy, Retention, Residency & Pricing Facts (Section C)

| Dimension | Verified Facts for Current Setup (Paid-Tier Developer API) | Required Upgrade for India-Only Residency / ZDR |
| :--- | :--- | :--- |
| **Paid-Tier Data-Use Policy** | Google states Paid-Tier API inputs and outputs are **not used to train or fine-tune foundation models** (unlike Free Tier). | Same non-training guarantee under Google Cloud Enterprise terms. |
| **Data Retention & Abuse Monitoring** | **NOT Zero Data Retention (ZDR).** Paid-tier prompts, uploaded supplier quotation PDFs/images, and outputs are retained for **55 days** for safety/abuse monitoring; flagged items may receive authorized human review. | **Vertex AI** offers formal ZDR / customer-controlled logging exclusions under Enterprise Cloud approval. |
| **Temporary Processing & Storage** | Processed and transiently cached/logged across global Google infrastructure. | Pinned to **`asia-south1` (Mumbai)** when `vertexai: true, location: 'asia-south1'` is configured. |
| **India-Only Residency Guarantee** | **NO.** Paid-tier data protection **does NOT guarantee India-only processing**. | **YES** (Vertex AI `asia-south1` regional processing commitment). |
| **Verified Official Pricing (`gemini-4-hydrogen`)** | Global Standard Paid Tier: **$1.50 / 1M input tokens**, **$0.075 / 1M cached input**, **$7.50 / 1M output tokens** (incl. reasoning/thinking tokens). | Vertex AI regional endpoints may incur slight regional surcharge (**exact `asia-south1` surcharge `UNVERIFIED`**). |
| **Actual Token Usage & Per-Quote Cost** | **`UNVERIFIED`** — zero live extractions executed. Placeholder assumptions (`~$0.01875` / `₹1.58`) are **NOT verified bills**. | **`UNVERIFIED`** until staging benchmark runs. |

---

## 2. Retry, Timeout & Telemetry Accounting Analysis (`E.8`)

Inspected from `server/geminiExtractor.ts:667-720, 926-939`, `server.ts:2835-2938`, and `server/pgStore.ts:4256-4323, 4632-4663`:
- **What Works:** Valid extractions and malformed-JSON responses (`HTTP 502`, line `936`) attach `usageMetadata` and persist `promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, and `totalTokenCount` into `ai_token_usage_logs`.
- **Confirmed Accounting Gap (`E.8` — Status: OPEN):**
  1. `callWithTimeoutAndRetry()` retries `429`/`503`/`ECONNRESET` up to `AI_MAX_RETRIES=2` (`3` total attempts) and aborts on `45s` timeout (`504`). When upstream throws or times out after `45s`, `usageMetadata` is absent, so `server.ts:2917-2924` logs `usageAvailable: false` (`null` tokens, incrementing `unavailableEventsCount`) — even if Google's upstream endpoint already billed input/thinking tokens before timing out!
  2. Live telemetry during the benchmark must explicitly inspect whether `usageMetadata.totalTokenCount` already includes `thoughtsTokenCount` or whether `candidatesTokenCount` excludes it, preventing double-counting or under-counting in COGS math.

---

## 3. Synthetic Indian Manufacturing Benchmark Suite (10 Documents)

| Case ID | Segment & Format | Pages / Size | Features & Accounting Scenarios Tested | Expected Lines |
| :--- | :--- | :---: | :--- | :---: |
| **BM-01** | Industrial Valve — Clean Digital PDF | 1 page | Single-page GST (`CGST 9% + SGST 9%`), Ex-Works Pune, `Nos` | 4 |
| **BM-02** | CNC Fasteners — Multi-page PDF | 4 pages | Pack conversion (`Box of 50 Nos` -> `uomConversionFactor: 50`), page breaks | 18 |
| **BM-03** | Centrifugal Pumps — Intentional Math Error PDF | 2 pages | Vendor printed rate x qty != line total (tests verbatim extract + math flag) | 6 |
| **BM-04** | Auto-Components — Scanned / Mobile PDF | 2 pages | Skewed scan, stamp, handwritten P&F, `IGST 18%`, freight `"at actuals"` | 8 |
| **BM-05** | Foundry Casting — Dense Multi-Page PDF | 10 pages | 45+ lines, omitted items (`not_quoted`), `alternate_spec` | 45 |
| **BM-06** | Fasteners & Seals — Vendor `.xlsx` Workbook | 2 sheets | Isolated `spreadsheetWorker.mjs` row extraction (no PDF image tokens) | 22 |
| **BM-07** | Legacy Supplier — `.csv` Export | 1 file | Quoted commas, INR symbols, per-line discounts | 12 |
| **BM-08** | Import Gearboxes — Multi-Currency (`USD`) PDF | 2 pages | `USD` rates, sea freight + packing charges | 5 |
| **BM-09** | WhatsApp / Plain Email Quote (`rawEmailText`) | ~1.8 KB | Informal SME text (`"SS316 Flange 2 inch @ 1450/- + GST 18% extra"`) | 6 |
| **BM-10** | Boundary & Security Rejection Test | 30-pg PDF + `.xlsm` | Verifies `AI_MAX_PDF_PAGES=25` (`422`) & `.xlsm` (`415`) reject at **$0 AI cost** | 0 |

---

## 4. Per-Extraction Cost Equation & Execution Protocol

```text
-- Verify during live benchmark whether SDK output tokens = candidatesTokenCount + thoughtsTokenCount
-- (Use totalTokenCount - promptTokenCount as conservative cross-check!)
input_cost_usd  = (promptTokenCount / 1_000_000) * 1.50
billed_out_toks = GREATEST(COALESCE(candidatesTokenCount,0) + COALESCE(thoughtsTokenCount,0),
                           COALESCE(totalTokenCount,0) - COALESCE(promptTokenCount,0))
output_cost_usd = (billed_out_toks / 1_000_000) * 7.50
cost_per_quote_usd = input_cost_usd + output_cost_usd
```

**Execution Commands (Staging Only — After Gates `GATE-01`..`GATE-12` Pass):**
```bash
npm run staging:verify -- --mode=live-staging --confirm-live-staging --operator-authorized --target=staging --enable-live-gemini
RUN_LIVE_GEMINI_TESTS=true npm test
```
Then upload `BM-01..10` into a synthetic staging org, inspect `ai_token_usage_logs` (including `unavailable_events_count`), and purge synthetic docs via standard delete flow.

**Pass Criteria (`GATE-13`):**
- `100%` of `BM-01..09` emit `usageAvailable = true` (`unavailableEventsCount = 0`).
- `>= 95%` rate/qty/tax accuracy on digital PDFs/spreadsheets (`BM-01,02,06,07`), `>= 85%` on scanned quotes (`BM-04`), and **`0%` silent price fabrication**.
- `P95` latency `<= 30s`, `AI_MONTHLY_TOKEN_BUDGET` calibrated at `Math.ceil(p90_tokens * tier_limit * 1.25)`.
