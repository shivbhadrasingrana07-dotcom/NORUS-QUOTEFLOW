# NORUS QUOTEFLOW — Product Hunt Launch Package

**Task:** Task 031 (Prepared) · Updated in Task 032 — Launch Asset Completion  
**Current Status:** **PREPARE NEXT (DO NOT LAUNCH TODAY)** — Blocked until custom domain (`APP_URL`), isolated public `DEMO_MODE` interactive sandbox URL (or frictionless signup), finalized `/privacy`, `/terms`, `/refund-policy` (removing `REVIEW DRAFT` banners), working Resend `/contact`, and gallery/YouTube video assets (`docs/YOUTUBE_DEMO_PACKAGE.md`) are live.

---

## 1. Product Hunt Eligibility & Policy Gate Checklist

Before scheduling a `12:01 AM PT` launch in the Product Hunt Maker dashboard:
- [ ] **Custom Domain + Instant Access Live:** Destination URL resolves on custom domain (no preview URLs, no waitlist-only dead ends) and lets visitors either launch the isolated public `DEMO_MODE` sandbox immediately or request/start a working evaluation smoothly.
- [ ] **Personal Maker Profile Ready:** Real founder/maker account (real name, photo, bio, prior authentic community comments/activity; never a brand/bot account).
- [ ] **Visual Assets Complete:** `240×240`+ square icon, `3–5` high-resolution `1270×760` gallery screenshots (`docs/MARKETPLACE_LISTING_PACKAGE.md`), and `90s` YouTube walkthrough video recorded per `docs/YOUTUBE_DEMO_PACKAGE.md` embedded.
- [ ] **Anti-Solicitation Rule Verified:** All launch announcements strictly invite readers to **check out the product and share honest feedback**—**never** ask for upvotes, run upvote groups, or offer upvote incentives.
- [ ] **24-Hour Launch Day Availability:** Maker (with adult business oversight for commercial inquiries) available to reply quickly to comments throughout the `12:01 AM PT` – `11:59 PM PT` launch day.

---

## 2. Copy-Ready Product Hunt Listing Fields

- **Product Name:** `NORUS QUOTEFLOW`
- **Tagline (`58` chars / max `60`):**  
  `Supplier quotation intelligence for manufacturing buyers`
- **Launch Link:** `https://<custom-domain>/` *(paired with direct interactive demo link `/demo` once isolated sandbox is live)*
- **Topics / Tags (Select `3–4`):** `SaaS`, `Productivity`, `Artificial Intelligence`, `B2B` *(or `Operations` / `Manufacturing` if available in tag picker)*
- **Pricing Field:** `Paid` / `Free Pilot` *(link directly to `/pricing` clearly flagging `[UNVALIDATED HYPOTHESIS]` early-access tiers `₹2,999` / `₹7,999` / `₹18,999` — `tokenCostVerified: false` — plus free 14-day pilot availability; no active online checkout)*

### Gallery Summary Description (`<= 260` chars)
> Turn messy supplier PDFs, Excel files, emails, and WhatsApp quotes into audit-verified landed-cost comparisons. Built for manufacturing buyers: mandatory arithmetic checks, UOM/freight/GST normalization, split-award simulation, and Excel/PDF Comparative Statements.

---

## 3. Maker Introduction & First Comment (Copy-Ready)

> *Post immediately at 12:01 AM PT when launch goes live:*

```text
Hi Product Hunt! 👋

I built NORUS QUOTEFLOW to fix a messy, unglamorous problem I kept seeing in small and medium manufacturing teams: what happens *before* a Purchase Order is ever typed into Tally or an ERP.

When a plant sends an RFQ for 5–20 parts, local suppliers don't log into an enterprise vendor portal. They reply with a PDF letterhead, an Excel sheet, a WhatsApp photo, or plain text in an email body. One vendor includes GST in the rate, another quotes "GST extra + Freight To-Pay," and a third quotes per "Pack of 20" instead of per piece.

Buyers end up spending hours copying numbers into fragile Excel Comparative Statements—and one bad formula or missed freight line costs real money.

What NORUS QUOTEFLOW actually does today (no magic claims):
1. Accepts PDFs, .xlsx/.csv, images, or pasted email/WhatsApp quotes without making suppliers create accounts.
2. Uses structured AI extraction paired with a hard server-side Arithmetic Verification Gate—if Qty × Rate - Discount doesn't match the vendor's printed total, QUOTEFLOW blocks verification until a human checks it against the source PDF or exact Excel cell.
3. Normalizes units (e.g., pack vs. piece), GST/VAT tax creditability, pro-rata freight/packing, and currencies into Base Ex-Tax, Landed Cost, and Gross Payable side-by-side.
4. Enforces written justifications for non-L1, missing-freight, or alternate-grade awards, logs every change in an audit trail, and exports a 4-sheet formula-backed Excel + A4 PDF Comparative Statement for PO entry in your existing ERP.

What it intentionally does NOT do yet:
- It does not replace procurement judgment (human verification is mandatory).
- It does not push automated POs into SAP, Tally, or Zoho today—it stops cleanly at the approved Comparative Statement.

We're still early and validating workflows and pricing with manufacturing teams (especially in India and global SME shops). You can explore the interactive sample workspace right now using fictional valve & flange data—no real supplier documents required.

I'd love honest feedback from anyone working in manufacturing operations, supply chain, or B2B workflow tools:
- Where do manual quote comparisons break down most often in your team?
- What is the #1 accounting/ERP export format you'd expect after approval?

Thanks for taking a look!
```

---

## 4. Launch-Day Q&A Honesty Templates

- **Q: *"What is your AI extraction accuracy percentage?"***  
  **A:** *"We intentionally don't publish an unverified `% accuracy` headline because real-world supplier PDFs vary wildly from clean digital exports to crooked WhatsApp photos. That's exactly why QUOTEFLOW displays the source PDF/Excel cell side-by-side and runs a hard deterministic `Qty × Rate` check that blocks approval whenever numbers disagree."*
- **Q: *"Does it integrate with Tally, QuickBooks, or SAP?"***  
  **A:** *"Not via live API yet. Right now QUOTEFLOW exports a formula-backed 4-sheet Excel Comparative Statement and Landscape A4 PDF ready for your buyer or finance team to raise the final PO in Tally or ERP. Native export templates and integrations will follow real customer demand."*
- **Q: *"Do you have SOC 2 or enterprise compliance?"***  
  **A:** *"Not yet—we disclose that transparently on our `/security` page. Today we isolate data per organization in PostgreSQL, store files in private S3-compatible buckets with short-lived signed URLs, and protect sessions with `scrypt`/Google auth and CSRF checks."*
