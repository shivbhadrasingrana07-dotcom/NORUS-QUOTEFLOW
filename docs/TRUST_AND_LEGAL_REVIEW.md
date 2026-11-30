# Trust, Legal & Pre-Launch Sign-Off Review (`Task 028`)

**Product:** NORUS QUOTEFLOW  
**Document Status:** Implementation Review Drafts Published (`/privacy`, `/terms`, `/refund-policy`, `/security`)  
**Important:** None of the four trust/legal pages published in Task 028 constitute finalized legal advice or binding commercial policies until confirmed by an authorized adult business operator (18+ or guardian-managed legal entity), qualified legal counsel, and a Chartered Accountant.

---

## 1. Summary of Draft Policies & Honest Guardrails Applied

| Page | Implemented Content Grounded in Code | Explicit Disclaimers & Prohibitions Enforced |
| :--- | :--- | :--- |
| **`/privacy`** | Describes actual data handled (`scrypt` auth, optional Firebase Google Sign-In, PostgreSQL tenant-scoped RFQs/quotes, private object storage signed URLs, Gemini API extraction on user trigger, Resend email when configured, `/contact` form data, essential `nf_session` / `nf_csrf` / `nf_demo_sid` cookies). | Prominently labeled **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**; does **not** invent a legal entity name, physical address, DPO email, or false GDPR/DPDPA compliance certification. |
| **`/terms`** | Defines Pre-PO decision-support scope, mandatory human-in-the-loop verification duty (buyers must reconcile extracted figures, UOMs, taxes, and exclusions prior to PO issuance), RBAC role responsibilities, and demo boundaries. | Prominently labeled **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**; does **not** invent governing courts, liability caps, or corporate registration details. |
| **`/refund-policy`** | Clearly states that self-serve online payments and subscriptions are **not yet active** and pricing figures on `/pricing` are proposed hypotheses. | Prominently labeled **REVIEW DRAFT — NOT FINAL LEGAL ADVICE**; defers exact refund window (e.g., 14-day/30-day) and cancellation tax credit mechanics until adult-owned Merchant of Record onboarding. |
| **`/security`** | Summarizes verified application controls (`PostgreSQL` org scoping, `scrypt`, `HttpOnly` cookies + CSRF, HMAC-signed document URLs, magic-byte file checks, isolated spreadsheet subprocess, multi-key rate limiting, CSP headers, `DEMO_MODE` prod block). | Explicitly states NORUS QUOTEFLOW does **not** hold SOC 2 Type II, ISO/IEC 27001, ISO 27701, or third-party penetration test certifications. |

---

## 2. Mandatory Sign-Off Checklist Before Public Launch or Collecting Payments

1. **Legal Operator & Age Capacity Confirmation (India Contract Act / DPDPA 2023):**
   - Confirm the adult (18+) signatory or parent/guardian-managed incorporated entity (Proprietorship / LLP / Private Limited) that will legally own the domain, Merchant of Record account, and customer agreements.
   - Insert verified legal entity name, registered office address, and PAN/GSTIN (where applicable) into `/privacy` and `/terms`.
2. **Official Domain & Contact Mailboxes:**
   - Provision dedicated official email addresses (e.g., support, privacy/grievance, security disclosure) on the production domain, configure `RESEND_API_KEY` + verified `EMAIL_FROM` + `CONTACT_NOTIFICATION_EMAIL`, and replace the draft contact-form fallback text.
3. **Merchant of Record & Chartered Accountant Review:**
   - Complete adult KYB/KYC onboarding with the selected MoR (e.g., Dodo Payments or Paddle) and align `/refund-policy` with the MoR's exact mandatory refund window and buyer dispute rules.
   - Obtain CA confirmation on domestic GST / export LUT / FEMA treatment prior to issuing paid invoices or enabling online checkout.
4. **Data Retention & Subprocessor Review:**
   - Finalize exact retention durations for deleted organization files (`storage_deletion_outbox`), audit logs, and public `/contact` inquiries, and confirm Gemini API data-processing/paid-tier billing terms so customer quotation files are covered under commercial API terms.
5. **Legal Counsel Sign-Off:**
   - Have qualified counsel finalize governing law, jurisdiction, liability caps, indemnification, and DPDPA/GDPR disclosures before removing the `REVIEW DRAFT` notices.
