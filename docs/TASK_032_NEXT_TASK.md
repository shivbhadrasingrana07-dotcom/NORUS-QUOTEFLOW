# NORUS QUOTEFLOW — Task 032 Next Recommended Task

**Completed Milestone:** Task 032 — Owned Distribution Channels & Launch Asset Completion  
**Recommended Next Milestone:** **Task 033 — Media Capture, Staging Cutover & Controlled Pilot Activation**

---

## Immediate Sequenced Actions (Do Not Skip Gates)

1. **Owned Media Capture (Safe Before External Launches):**
   - Run `npm run dev` (`DEMO_MODE=true`), capture `3–5` crisp `1440×900` PNG screenshots of `DEMO-RFQ-2026-101` (`Overview & BOM`, `Extraction Review` Arithmetic Gate on `Vanguard_Demo_Commercial_Offer.xlsx`, `Northstar_Demo_Quote_NSQ-401.pdf` `Pack (20 pcs)`, `Compare Matrix`, `Approval & Export`).
   - Record and upload the `90s` walkthrough video using `docs/YOUTUBE_DEMO_PACKAGE.md`.
   - Embed screenshot paths and the live YouTube URL into `README.md` (with user authorization before committing/pushing to GitHub and updating GitHub `About`/Topics).

2. **Staging & Operational Cutover (`docs/STAGING_READINESS_CHECKLIST.md`):**
   - Configure custom domain (`APP_URL`), distinct `SESSION_SECRET` and `RATE_LIMIT_HMAC_SECRET`, S3-compatible private bucket (`STORAGE_PROVIDER=s3`), Resend verified sender + `CONTACT_NOTIFICATION_EMAIL`, and Firebase authorized domain.
   - Apply and verify SQL migrations `0000`–`0003` against staging/managed PostgreSQL, bootstrap initial organization owner (`npm run org:bootstrap-owner`), and verify `GET /api/health/ready` + `npm run ops:maintenance`.

3. **Legal & Governance Sign-Off (`docs/TRUST_AND_LEGAL_REVIEW.md` + `docs/BUSINESS_GOVERNANCE_CHECKLIST.md`):**
   - Finalize legal entity identity, adult signatory details, and support email across `/privacy`, `/terms`, `/refund-policy`, and `/security`, removing `REVIEW DRAFT` banners only after owner legal review.

4. **Controlled Design-Partner Pilots (`docs/CUSTOMER_PILOT_RUNBOOK.md`):**
   - Onboard `1–3` manufacturing design partners from `docs/MANUFACTURING_PROSPECT_LIST.md`, measure real `ai_token_usage_logs` unit economics (`tokenCostVerified: true`), validate willingness to pay (`docs/PRICING_VALIDATION_PLAN.md`), and unblock `Product Hunt` / `SaaSHub` / `AlternativeTo` / `Show HN` only after public demo & domain verification pass.
