import { AlertTriangle, FileText, Lock, ShieldCheck } from 'lucide-react';

interface LegalPageProps {
  onNavigate: (path: string) => void;
}

function ReviewDraftNotice({
  documentTitle,
  openConfirmations,
}: {
  documentTitle: string;
  openConfirmations: string[];
}) {
  return (
    <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-5 space-y-3 text-sm text-[#92400E]">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#B45309]" />
        <div className="space-y-1">
          <div className="font-semibold text-[#78350F]">
            REVIEW DRAFT — NOT FINAL LEGAL ADVICE ({documentTitle})
          </div>
          <p className="leading-relaxed">
            This page is a product-specific draft prepared for internal review and pre-launch
            verification. It must be reviewed, completed, and approved by an authorized adult
            business owner (18+ or guardian-managed legal entity) together with qualified legal
            counsel and a Chartered Accountant before commercial customer contracting or payment
            onboarding.
          </p>
        </div>
      </div>

      <div className="pl-7 space-y-1.5 text-xs">
        <div className="font-semibold uppercase tracking-wider text-[#78350F]">
          Open Items Requiring Business Owner & Legal Sign-Off:
        </div>
        <ul className="list-disc pl-4 space-y-1">
          {openConfirmations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function PublicPrivacyPage({ onNavigate }: LegalPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-3">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Trust & Legal Documentation (Draft)
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Privacy Policy — Review Draft
          </h1>
        </div>

        <ReviewDraftNotice
          documentTitle="Privacy Policy"
          openConfirmations={[
            'Legal operator / Data Fiduciary entity name and registered business address [REQUIRES ADULT OWNER / ENTITY CONFIRMATION]',
            'Designated privacy & grievance officer contact email address [REQUIRES OFFICIAL DOMAIN EMAIL]',
            'Finalized retention schedule for uploaded quotation files, audit logs, and inquiry records',
            'Jurisdiction-specific disclosures (India DPDPA 2023, UK/EU GDPR if serving UK/EEA customers)',
          ]}
        />

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-8 space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              1. Information Processed by NORUS QUOTEFLOW
            </h2>
            <p>
              Based on the current system architecture, NORUS QUOTEFLOW processes the following
              categories of information when deployed in authenticated mode:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Account & Organization Records:</strong> Name, email address, job title,
                password hash (computed with Node.js <span className="font-mono">scrypt</span> +
                salt; plaintext passwords are never stored), optional Google Sign-In identity via
                Firebase Authentication, and organization role memberships.
              </li>
              <li>
                <strong>Procurement & Quotation Data:</strong> Supplier directories, RFQs, uploaded
                quotation documents (PDF, XLSX, CSV, PNG/JPEG/WebP), pasted email/WhatsApp text,
                extracted line items, award decisions, and immutable audit logs scoped to each
                organization.
              </li>
              <li>
                <strong>Public Contact & Demo Inquiries:</strong> Name, business email, company
                name, role, country, inquiry type, and optional message submitted on{' '}
                <span className="font-mono">/contact</span>.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              2. Cookies & Session Management
            </h2>
            <p>
              Authenticated sessions use essential HTTP cookies (<span className="font-mono">nf_session</span>{' '}
              HttpOnly session cookie and <span className="font-mono">nf_csrf</span> CSRF
              protection cookie). Demo mode sessions (disabled in production) use an isolated{' '}
              <span className="font-mono">nf_demo_sid</span> cookie and session storage key. No
              third-party advertising trackers are embedded in this application.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              3. Infrastructure Subprocessors Used in Code
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>PostgreSQL / Cloud SQL:</strong> Stores organization-scoped procurement
                records, user sessions, and audit logs.
              </li>
              <li>
                <strong>Private Object Storage (S3-compatible or local private disk):</strong> Stores
                uploaded supplier quotation files for authenticated access via short-lived signed
                URLs.
              </li>
              <li>
                <strong>Google Gemini API (<span className="font-mono">@google/genai</span>):</strong>{' '}
                When an authenticated user triggers quotation extraction on a document or text
                payload, that quotation content is sent to the configured Gemini extraction API to
                produce structured line items.
              </li>
              <li>
                <strong>Transactional Email (Resend, when configured):</strong> Delivers account
                verification, password reset, team invitations, and inquiry notifications.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              4. Access, Correction & Deletion Requests
            </h2>
            <p>
              [Placeholder awaiting finalized grievance email and retention window] Until commercial
              support mailboxes are published, inquiries regarding this draft policy may be
              submitted via the{' '}
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="font-semibold text-[#0F4C81] underline"
              >
                Contact page
              </button>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export function PublicTermsPage({ onNavigate }: LegalPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-3">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Trust & Legal Documentation (Draft)
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Terms of Service — Review Draft
          </h1>
        </div>

        <ReviewDraftNotice
          documentTitle="Terms of Service"
          openConfirmations={[
            'Legal contracting party name, corporate identity, and adult authorized signatory [REQUIRED UNDER INDIAN CONTRACT ACT, 1872]',
            'Governing law, exclusive court jurisdiction, and dispute resolution clause',
            'Limitation of liability cap, indemnification terms, and SLA commitments (if any)',
            'Commercial subscription & billing schedule once an adult-owned entity / MoR is onboarded',
          ]}
        />

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-8 space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              1. Pre-PO Decision-Support Scope & Human Verification Duty
            </h2>
            <p>
              NORUS QUOTEFLOW provides structured quotation extraction, arithmetic checking,
              landed-cost normalization, and comparative statement reporting. Automated extraction
              outputs can contain errors when vendor documents are ambiguous or poorly scanned. The
              customer organization remains solely responsible for reviewing extracted prices, tax
              rates, unit conversions, freight exclusions, and alternate-specification flags against
              source supplier quotations before approving awards or issuing Purchase Orders.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              2. Account Eligibility & Authorized Business Use
            </h2>
            <p>
              [Requires legal review] Commercial customer accounts must be established by an
              authorized business representative possessing legal capacity to contract under
              applicable law. Organizations are responsible for managing role assignments (Owner,
              Admin, Buyer, Approver, Viewer) and revoking access when personnel change.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              3. Acceptable Use & Platform Boundaries
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Do not upload malicious files, attempt cross-tenant access, or bypass server rate
                limits and extraction quota controls.
              </li>
              <li>
                Do not treat sandbox demo outputs (<span className="font-mono">DEMO-RFQ-2026-101</span>)
                as production procurement records.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              4. Commercial Terms & Contact
            </h2>
            <p>
              No automated online billing or payment terms are active on this site. Questions on
              pilot agreements can be raised via{' '}
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="font-semibold text-[#0F4C81] underline"
              >
                the inquiry form
              </button>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export function PublicRefundPolicyPage({ onNavigate }: LegalPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-3">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Trust & Legal Documentation (Draft)
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Refund & Cancellation Policy — Review Draft
          </h1>
        </div>

        <ReviewDraftNotice
          documentTitle="Refund & Cancellation Policy"
          openConfirmations={[
            'Selection and approval of legal Merchant of Record (e.g., Paddle, Dodo Payments, Polar) under an adult-owned entity',
            'Exact refund eligibility window (e.g., 14-day or 30-day policy required by the chosen MoR)',
            'Pro-rata vs. end-of-billing-cycle cancellation handling and GST credit note procedure (with CA sign-off)',
          ]}
        />

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-8 space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              1. Current Billing Status
            </h2>
            <p>
              Self-serve online payments, subscriptions, and credit-card checkout are{' '}
              <strong>not yet active</strong> in NORUS QUOTEFLOW. Plan figures displayed on{' '}
              <button
                type="button"
                onClick={() => onNavigate('/pricing')}
                className="font-semibold text-[#0F4C81] underline"
              >
                /pricing
              </button>{' '}
              are proposed tier hypotheses awaiting pilot validation.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              2. Draft Cancellation & Refund Framework (Pending Confirmation)
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Pilot Arrangements:</strong> Any paid pilot prior to self-serve billing
                requires a written commercial agreement approved by the adult business signatory,
                specifying pilot duration, scope, and cancellation terms.
              </li>
              <li>
                <strong>Future Self-Serve Subscriptions:</strong> Once Merchant of Record billing is
                activated, cancellation and refund eligibility timelines (for example, 14-day or
                30-day first-charge refunds and end-of-cycle renewal cancellation) will be published
                explicitly here before accepting online payments.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

export function PublicSecurityPage({ onNavigate }: LegalPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="space-y-3">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Security & Data Handling Overview (Draft)
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
            Security Architecture & Honest Compliance Status
          </h1>
        </div>

        <ReviewDraftNotice
          documentTitle="Security Overview"
          openConfirmations={[
            'Dedicated security contact / vulnerability disclosure email address',
            'Production backup, disaster-recovery RPO/RTO targets, and incident response SLA once hosted in final production environment',
          ]}
        />

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-8 space-y-6 text-sm text-[#334155] leading-relaxed">
          <section className="space-y-3">
            <div className="flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
              <ShieldCheck className="w-5 h-5 text-[#059669]" />
              <span>1. Implemented Application Security Controls</span>
            </div>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Tenant Isolation:</strong> Every workspace query, supplier record, RFQ,
                quotation, award, and document lookup scopes strictly to the caller&apos;s verified{' '}
                <span className="font-mono">activeOrganization</span> in PostgreSQL.
              </li>
              <li>
                <strong>Authentication & Session Security:</strong> Passwords are hashed using
                salted <span className="font-mono">scrypt</span>; active sessions use{' '}
                <span className="font-mono">HttpOnly</span> cookies paired with timing-safe{' '}
                <span className="font-mono">X-CSRF-Token</span> verification on state-changing
                requests. Email verification and password-reset tokens are consumed atomically.
              </li>
              <li>
                <strong>Role-Based Access Control (RBAC):</strong> Server endpoints enforce
                permissions across Owner, Admin, Buyer, Approver, and Viewer roles.
              </li>
              <li>
                <strong>Private Document Handling:</strong> Uploaded files undergo magic-byte
                signature checks and size limits (25 MB). Spreadsheets parse inside an isolated
                subprocess. Stored documents are served only through short-lived HMAC-signed URLs
                or authorized org checks.
              </li>
              <li>
                <strong>Abuse & Environment Protections:</strong> Multi-key rate limiting (IP +
                HMAC-scoped identity), CORS origin allowlisting, Content Security Policy headers, and
                fail-closed production checks that block <span className="font-mono">DEMO_MODE</span>{' '}
                when <span className="font-mono">NODE_ENV=production</span>.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-t border-[#E2E8F0] pt-5">
            <div className="flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
              <Lock className="w-5 h-5 text-[#D97706]" />
              <span>2. Certifications & Audits NOT Currently Held</span>
            </div>
            <p>
              To remain transparent with procurement and IT security teams: NORUS QUOTEFLOW does{' '}
              <strong>not</strong> currently hold SOC 2 Type II, ISO/IEC 27001, ISO 27701, or
              external third-party penetration test certifications. Formal third-party audits are
              planned only after production stabilization and initial commercial pilots.
            </p>
          </section>

          <section className="space-y-2 border-t border-[#E2E8F0] pt-5">
            <div className="flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
              <FileText className="w-5 h-5 text-[#0F4C81]" />
              <span>3. Security Review Inquiries</span>
            </div>
            <p>
              IT and procurement leads evaluating NORUS QUOTEFLOW can request an architecture
              walkthrough via{' '}
              <button
                type="button"
                onClick={() => onNavigate('/contact?topic=security')}
                className="font-semibold text-[#0F4C81] underline"
              >
                /contact?topic=security
              </button>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
