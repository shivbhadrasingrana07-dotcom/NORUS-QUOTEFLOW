# Recommended Next Task After Task 028 (`TASK 029`)

**Recommended Next Task:** **Task 029 — Production Deployment, Custom Domain DNS/TLS, Live Outbound Email (`Resend`) & In-App Quota Usage Visibility**

---

## Why This Is the Immediate Next Priority

With Task 028 completed, NORUS QUOTEFLOW now has a commercial public website (`/`, `/product`, `/features`, `/pricing`, `/demo`, `/contact`), rate-limited inquiry endpoint (`/api/public/contact`), and honest draft trust/legal pages (`/privacy`, `/terms`, `/refund-policy`, `/security`).

However, two practical blockers prevent real buyers from discovering and evaluating a live production environment safely:

1. **No Live Production Hosting & Custom Domain Configuration:**
   - The public commercial website and authenticated app need a live production deployment (`NODE_ENV=production`, managed Cloud SQL, private S3/R2 storage, `APP_URL`, `SESSION_SECRET`, `RATE_LIMIT_HMAC_SECRET`, Firebase authorized domain), plus an optional isolated public demo subdomain (`DEMO_MODE=true`, zero production DB/Gemini keys) linked from `/demo`.
2. **Live Outbound Email (`Resend`) & `CONTACT_NOTIFICATION_EMAIL` Not Yet Provisioned:**
   - `/api/public/contact`, registration verification, password reset, and team invitations currently fall back to `DevOutboxEmailProvider` until a verified corporate domain, `RESEND_API_KEY`, `EMAIL_FROM`, and `CONTACT_NOTIFICATION_EMAIL` are configured in environment secrets.
3. **In-App Plan & Quota Visibility (`GET /api/organization/usage` Unused in UI):**
   - `server.ts` already enforces monthly extraction/storage quotas and exposes `GET /api/organization/usage`, but authenticated workspaces (`OrganizationView.tsx` / `SettingsView.tsx`) do not yet display current plan tier, extractions remaining, or storage usage to buyers.

---

## Exact Scope for Task 029 (Before Activating Payments or Marketplace Listings)
1. **Surface In-App Usage & Quota Visibility:** Connect `OrganizationView.tsx` / `SettingsView.tsx` to `GET /api/organization/usage` so pilot users clearly see monthly extractions used, storage used, and reset dates.
2. **Configure Production Secrets & Outbound Email Readiness:** Verify `RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_NOTIFICATION_EMAIL`, `APP_URL`, and Firebase Authorized Domains in the target deployment environment (outside source control).
3. **Adult/Entity Sign-Off on Draft Policies & Pilot Preparation:** Replace the `REVIEW DRAFT` placeholders on `/privacy`, `/terms`, `/refund-policy`, and `/security` once legal entity details and official mailboxes are finalized, preparing the ground for 1–3 assisted manufacturing pilots (`Pilot Intake -> Token COGS Calibration -> MoR Checkout Activation`).
