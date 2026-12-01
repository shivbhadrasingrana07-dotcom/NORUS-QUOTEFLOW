# NORUS QUOTEFLOW — Pricing & Willingness-to-Pay Validation Plan

**Task:** Task 030 — Customer Acquisition & First Design Partner (Phase 7)  
**Validation Status:** `HYPOTHESIS ONLY` — Zero paying customers and unmeasured live Gemini COGS (`tokenCostVerified: false`). Treat all price points below as experimental hypotheses to be tested and revised based on empirical buyer evidence and measured staging unit costs.

---

## 1. Pricing Hypotheses Under Test (India SME Manufacturing Baseline)

| Proposed Plan Hypothesis | Monthly Price Hypothesis (Excl. GST) | Hypothesized Capacity Anchor *(Subject to Live Gemini COGS Calibration)* | Intended Customer Profile **[HYPOTHESIS]** |
| :--- | :---: | :--- | :--- |
| **Starter** | **`₹2,999 / month`** | ~`60` AI quote extractions / month, `5 GiB` storage, multi-role basics | Small manufacturing shop (`15–40` staff) comparing `3–5` multi-line RFQs/month with 1 buyer + 1 owner. |
| **Growth / Pro** | **`₹7,999 / month`** | ~`250` AI quote extractions / month, `25 GiB` storage, multi-buyer team | Active SME plant (`40–150` staff) processing `10–25+` multi-quote RFQs/month across mixed BOMs. |
| **Business / Scale** | **`₹18,999 / month`** | ~`800` AI quote extractions / month, `100 GiB` storage, multi-plant/high volume | Multi-plant or high-RFQ engineering/machinery manufacturer requiring high extraction ceiling & archive depth. |

> **Critical Engineering Alignment Note:** Before locking any tier's extraction cap or selling `₹2,999`/`₹7,999`/`₹18,999` live, staging calibration (`ai_token_usage_logs` on real multi-page industrial PDFs) must confirm gross margin per plan (`docs/UNIT_ECONOMICS_VALIDATION.md`), and the UI must surface `GET /api/organization/usage` so customers can see their consumption before hitting a `429` cap.

---

## 2. Why Compliments & Free Trials Are Disqualified as Validation

During discovery calls and the Day-14 pilot review, **never count** the following as proof of willingness to pay:
- *"Great product, looks very clean."* -> Polite encouragement (`0` validation value).
- *"Sure, we'd love a free trial!"* -> Zero-cost curiosity (`0` willingness-to-pay evidence).
- *"We might buy it later this year."* -> Non-committal deferral (`0` urgency).

**Real Willingness-to-Pay (WTP) Evidence Requires:**
1. Quantifiable baseline cost (hours spent + error losses) that clearly exceeds the proposed monthly subscription fee.
2. Verified budget authority (the person who approves `₹3,000–₹19,000/month` software spend engaged in the conversation).
3. A concrete commercial commitment test (signed non-binding **Pilot-to-Paid Letter of Intent**, agreed paid continuation price conditional on pilot success criteria, or explicit budget allocation timeline).

---

## 3. Five Dimensions to Test in Every Discovery & Pilot Closeout Conversation

### A. Problem Severity & Current Workaround Cost (Anchor Before Mentioning Price)
Ask during discovery (`docs/CUSTOMER_DISCOVERY_GUIDE.md`) and quantify with the buyer:
- *"If your team spends `[X]` hours per week compiling Comparative Statements across `[Y]` RFQs/month—what else isn't getting done (e.g., vendor negotiation, delivery follow-up)?"*
- *"Think about the last quoting mistake (missed freight, UOM confusion, wrong GST calculation)—roughly how much money or rework did that single miss cost?"*
- **Rule of Thumb Check:** For `₹7,999/month` to feel obvious rather than expensive, the buyer's self-reported time + error pain should clearly feel worth `>= ₹25,000–₹40,000/month` in operational value.

### B. Buyer Authority & Purchasing Process
- *"For a `₹3,000–₹8,000/month` procurement software subscription, who signs off? Purchase Manager alone, MD/Proprietor, or Finance/Accountant?"*
- *"Do you prefer monthly GST invoices or quarterly/annual billing?"*

### C. Budget Availability & Software Anchors
- *"What does [Company Name] currently spend annually on Tally AMC, ERP licenses, IndiaMART/TradeIndia, or office tools?"*
- Observing existing spend anchors reveals whether `₹2,999/mo` (`~₹36k/yr`) feels routine or triggers pushback.

### D. Purchase Timeline
- *"Assuming a 14-day pilot solved your quote comparison bottleneck cleanly, when would your team realistically start paid usage—immediately after Day 14, next quarter, or after FY close?"*

### E. Direct Price Reaction & Van Westendorp Probe (At End of Demo or Day-14 Review)
Never start with a menu discount. Test reactions systematically:
1. **Unanchored Value Probe:** *"Before I share any numbers, if this worked reliably on your PDFs and WhatsApp quotes every week, what range per month would feel completely reasonable to your MD?"*
2. **Tiered Reaction Test:** Present the hypothesized bands (`₹2,999` Starter / `₹7,999` Pro / `₹18,999` Business) neutrally and watch exact reaction:
   - **Too Cheap (skepticism):** Do buyers doubt reliability/support at `₹2,999`?
   - **Sweet Spot (comfortable yes):** Which monthly extraction limit (`60` vs `250`) matches their actual RFQ count?
   - **Too Expensive (hard stop):** At what figure (`₹7,999` or `₹18,999`) do they immediately compare it to hiring a junior data-entry operator (`~₹12,000–₹18,000/month`)? *(Key Indian SME comparison anchor!)*

---

## 4. Concrete Willingness-to-Pay Tests (Before Writing Any Billing Code)

| Test Stage | Method | Pass Signal | Fail / Pivot Signal |
| :--- | :--- | :--- | :--- |
| **Test 1 — Pre-Pilot Commitment Filter** *(End of Discovery / Demo)* | Ask: *"Our 14-day pilot is free so you can prove it on real RFQs. If we hit the exact success metrics you set—would ₹[2,999 or 7,999]/month be within your budget to continue afterward?"* | Buyer confirms specific tier fits MD budget and commits Buyer + Approver time for 14 days. | Buyer says *"We only want free software"* or refuses to involve the Approver/MD. |
| **Test 2 — Pilot Pre-Conditioned LOI** *(Before Day-1 Upload)* | Include a **non-binding** checkbox in the adult-signed Pilot Acknowledgment: *"Target post-pilot evaluation tier if Day-14 criteria pass: `₹2,999` / `₹7,999` / `₹18,999` per month."* | Partner selects a real tier before uploading RFQs (tests honesty early). | Partner refuses any future paid expectation. |
| **Test 3 — Day-14 Continuation Ask** *(Closeout Call)* | Present their actual 14-day metrics (RFQs run, hours saved, discrepancies caught) and ask: *"At `₹[Tier]/month` once our billing entity is live, do you want to reserve your workspace on this plan?"* | Written email/LOI confirmation to convert at `₹2,999+` or `₹7,999+` with clear start timeline. | Polite praise followed by *"Let us keep using it free for 6 more months."* |

---

## 5. Pricing Pivot Rules Based on Evidence

- **If `>= 4` of 6 ICP buyers anchor against a junior clerk's salary (`₹12k–₹15k/mo`) and balk at `₹7,999`:** Keep entry accessible (`₹2,999–₹4,999/mo`) and focus on volume-capped automation + high-accuracy extraction rather than `₹18,999` unless multi-plant usage justifies it.
- **If `>= 3` buyers say `60` quotes/month is far too small for `₹2,999`:** Measure exact Gemini token COGS per quote first; never raise included extraction limits blindly without verifying margin (`gross margin >= 70%`).
- **If buyers only pay if Tally/Zoho PO export format is improved:** Prioritize low-effort export templates (e.g., Tally-friendly PO/ledger CSV summary) over unrelated dashboard features.
