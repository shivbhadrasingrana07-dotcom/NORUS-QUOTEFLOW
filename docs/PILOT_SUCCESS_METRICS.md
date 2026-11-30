# NORUS QUOTEFLOW — Pilot Success Metrics & Evaluation Framework

> **Purpose:** Objective criteria to evaluate whether the 14-day controlled pilot proved genuine operational value, reliable extraction quality, and credible commercial demand across **1–3 manufacturing companies**.

---

## 1. Mandatory 10 Pilot Metrics (Tracked Per Company & Cohort)

| # | Required Metric | Measurement Definition & Data Source | Pilot Target Signal *(Working Benchmark)* | Failure / Red-Flag Signal |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Number of RFQs processed** | Count of non-sample `rfqs` created and populated with real line items during the 14 days (`rfqs` table) | `>= 3` real RFQs per plant over 14 days | `0–1` real RFQ created after Day 7 |
| **2** | **Number of supplier quotations received** | Count of non-sample `quotations` uploaded via PDF/XLSX/CSV/image/email (`quotations` + `organization_monthly_usage`) | `>= 8` real supplier quotes per plant (`~3+` quotes/RFQ) | `< 3` quotes uploaded despite kickoff |
| **3** | **Frequency of manual data corrections** | Ratio of `quotation_lines` with `human_edited = true` vs. total extracted lines (`quotation_lines` table + Day-7/14 feedback) | Trending `< 20–25%` minor edits; `0` silent unflagged math errors | `> 50%` of extracted lines require manual re-typing |
| **4** | **Time required to complete quotation comparison** | Self-reported minutes from quote receipt to verified Comparison Matrix vs. Day-1 Excel baseline (`PILOT_FEEDBACK_TEMPLATE.md`) | `>= 40%` time reduction vs. customer's prior Excel workflow | Takes same or longer than manual Excel |
| **5** | **Frequency of successful landed-cost comparison** | % of active pilot RFQs reaching `>= 2` verified (`is_verified = true`) quotes compared side-by-side with landed totals & exports | `>= 75%` of pilot RFQs reach verified landed comparison | Buyers abandon quotes in `needs_review` state |
| **6** | **Approval workflow usage** | Count of `awards` submitted (`pending` -> `approved`/`rejected`) and Comparative Statement PDF/Excel exports (`awards` + `audit_logs`) | `>= 1` real award workflow completed (`buyer` submit + `approver` decision) per plant | Approvers refuse to log in or skip digital workflow completely |
| **7** | **Operational problems reported by users** | Categorized log of `422`/`500` parser errors, UI blockers, auth/email issues, or calculation disputes (`ERROR_WEBHOOK_URL` + support log) | `0` unresolved SEV-1/SEV-2 bugs; `0` tenant/math correctness defects | Repeated extraction crashes or untrusted landed-cost math |
| **8** | **Weekly active usage** | Distinct active team members performing RFQ/quote/comparison/approval actions in **Week 1** and **Week 2** (`audit_logs` + `sessions`) | `>= 2` active users per plant in both Week 1 and Week 2 | Usage collapses in Week 2 after guided kickoff |
| **9** | **Willingness to pay** | Explicit buyer/owner response on target monthly/annual budget & acceptable tier (`Starter` / `Professional` / `Business`) | Explicit budget fit confirmed with no "free-only" rejection | Customer explicitly states they would pay `₹0` / `$0` |
| **10** | **Renewal / continued-use intent** | Day-14 score (`1–5`) + concrete next step (LOI / request for paid invoice / extended plant rollout after legal/billing readiness) | Score `>= 4/5` from `>= 1`–`2` of 3 pilot plants | All pilot plants score `<= 2/5` and decline continuation |

---

## 2. How Each Metric Is Captured Without Invasive Tracking

- **No hidden analytics trackers:** NORUS QUOTEFLOW respects customer confidentiality; metrics #1, #2, #3, #5, #6, and #8 come directly from tenant-scoped PostgreSQL counts (`rfqs`, `quotations`, `quotation_lines`, `awards`, `audit_logs`, `organization_monthly_usage`) inspected only with customer pilot consent.
- **Metrics #4, #7, #9, #10** come from structured Day-7 and Day-14 interview notes (`docs/PILOT_FEEDBACK_TEMPLATE.md`) and redacted server error logs.

---

## 3. Pilot Cohort Exit Decision Rubric (Day 14)

| Outcome | Criteria | Immediate Next Action |
| :--- | :--- | :--- |
| **PASS — Advance to Paid Launch Prep** | `>= 2` plants complete real landed comparisons + approvals (`>= 4/5` intent), manual correction rate is manageable, and unit economics stay healthy | Prioritize top P1 parser/UX fixes, wire UI usage meter + billing, and finalize legal/CA/MoR setup (`docs/BUSINESS_GOVERNANCE_CHECKLIST.md`) |
| **ITERATE — Targeted Product Refinement** | Strong problem resonance (`>= 4/5` pain), **but** specific parser/tax/UOM gaps blocked smooth independent completion in Week 2 | Fix the 2–3 exact workflow gaps and re-run a focused 14-day extension with willing pilot partner |
| **PIVOT / PAUSE — Low Adoption or Weak WTP** | Active usage drops to zero in Week 2 or customers find no meaningful value over existing Excel workflows (`<= 2/5` intent / zero WTP) | Halt infrastructure scaling, analyze root cause (ICP mismatch vs. product value), and avoid premature commercial marketing spend |
