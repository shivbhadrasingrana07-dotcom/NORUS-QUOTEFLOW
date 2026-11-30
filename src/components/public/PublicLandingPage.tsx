import { ArrowRight, CheckCircle2, FileSpreadsheet, ShieldCheck, TriangleAlert } from 'lucide-react';
import { ArithmeticGatePreview, ComparisonMatrixPreview } from './GenuineUiPreview.tsx';

interface PublicLandingPageProps {
  onNavigate: (path: string) => void;
  demoMode?: boolean;
  onOpenWorkspace?: () => void;
}

const PAIN_POINTS = [
  {
    title: 'Multi-format supplier chaos',
    detail:
      'Industrial vendors submit quotations as scanned PDFs, multi-tab spreadsheets, inline emails, and WhatsApp messages. Re-keying them manually into Excel consumes engineering and purchasing hours.',
  },
  {
    title: 'Hidden commercial exclusions',
    detail:
      'A supplier quoting the lowest base rate often excludes packing and forwarding, lists freight as To-Pay, quotes a different UOM (box vs. pcs), or omits recoverable GST/VAT details.',
  },
  {
    title: 'Unchecked supplier arithmetic errors',
    detail:
      'Printed subtotals and tax extensions in vendor PDFs frequently disagree with quantity multiplied by unit rate. Spreadsheet copy-paste rarely catches line-level discrepancies before approval.',
  },
  {
    title: 'Fragile approvals and lost price memory',
    detail:
      'Static spreadsheets lack immutable audit trails, allow silent post-approval changes, and lose historical last-awarded landed unit prices across repeat component purchases.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'RFQ creation',
    description:
      'Define requested SKUs, quantities, UOMs, delivery location, currency, and Incoterms in a structured RFQ folder.',
  },
  {
    step: '02',
    title: 'Supplier quotations',
    description:
      'Collect vendor PDFs, .xlsx/.csv spreadsheets, images, or pasted email and WhatsApp quotes without forcing suppliers onto a vendor portal.',
  },
  {
    step: '03',
    title: 'Extraction & human verification',
    description:
      'Extract header terms and line items alongside private source previews, with a deterministic arithmetic gate blocking verification when totals disagree.',
  },
  {
    step: '04',
    title: 'Landed-cost normalization',
    description:
      'Convert quoted UOMs, unwind tax-inclusive vs. exclusive rates, apply recoverable vs. non-recoverable GST/VAT rules, and allocate freight and packing charges.',
  },
  {
    step: '05',
    title: 'Supplier comparison',
    description:
      'Compare verified quotes side-by-side on Ex-Tax Base, Net Landed Cost, or Gross Cash Outflow, flag incomplete or alternate-spec bids, and simulate split awards.',
  },
  {
    step: '06',
    title: 'Approval & audit history',
    description:
      'Record non-L1 justifications, enforce approver sign-off, lock awarded quotes, update Item Price Memory, and export 4-sheet formula Excel and landscape A4 PDFs.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Do our suppliers have to create accounts or log into a portal?',
    a: 'No. Buyers upload the PDFs, Excel workbooks, CSVs, images, or email/WhatsApp text suppliers already send. NORUS QUOTEFLOW generates copy-ready RFQ messages for email and WhatsApp.',
  },
  {
    q: 'Does AI extraction automatically approve or issue purchase orders?',
    a: 'No. AI-assisted extraction is strictly a pre-PO drafting step. A human buyer must review flagged fields and clear the deterministic arithmetic check before a quote enters official L1 comparison.',
  },
  {
    q: 'Which currencies and tax frameworks are supported?',
    a: 'Workspaces support INR, USD, GBP, and EUR, with configurable tax handling for India GST, UK VAT, US Sales Tax, or tax-exempt regimes, including recoverable vs. non-recoverable tax calculation.',
  },
  {
    q: 'Does NORUS QUOTEFLOW integrate with Tally, Zoho Books, SAP, or ERP systems today?',
    a: 'Not directly yet. Today, teams export audit-ready Comparative Statements in multi-sheet formula-driven Excel (.xlsx) and landscape A4 PDF formats to attach to their existing ERP or accounting PO workflow.',
  },
];

export function PublicLandingPage({
  onNavigate,
  demoMode = false,
  onOpenWorkspace,
}: PublicLandingPageProps) {
  return (
    <div>
      {/* 1. Hero Section */}
      <section className="border-b border-[#E2E8F0] bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-6">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                Pre-PO Supplier Quotation Intelligence
              </div>

              <h1
                className="font-display font-bold tracking-tight text-[#0F172A] leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.25rem)' }}
              >
                Stop comparing supplier quotes across spreadsheets and PDFs.
              </h1>

              <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                NORUS QUOTEFLOW helps manufacturing purchasing teams organize supplier RFQs, extract
                multi-format quotations, verify vendor math against source files, normalize landed
                costs, and preserve audit-ready procurement approvals.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                {demoMode && onOpenWorkspace ? (
                  <button
                    type="button"
                    onClick={onOpenWorkspace}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md transition-colors whitespace-nowrap"
                  >
                    <span>Explore Interactive Demo</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('/contact?topic=demo')}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md transition-colors whitespace-nowrap"
                  >
                    <span>Request a Product Demo</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate(demoMode ? '/contact?topic=demo' : '/demo')}
                  className="text-sm font-semibold text-[#0F4C81] hover:text-[#0B3A63] whitespace-nowrap"
                >
                  {demoMode ? 'Request guided walkthrough' : 'View sample evaluation'}
                </button>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#475569]">
                <div>Built for SME discrete manufacturers, OEMs, and engineering buyers</div>
                <div>Supports INR · USD · GBP · EUR and GST / VAT tax normalization</div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <ComparisonMatrixPreview />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Procurement Pain Points */}
      <section className="py-16 lg:py-20 border-b border-[#E2E8F0]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10 space-y-2">
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
              Why Pre-PO Comparison Breaks
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Purchasing decisions fail in the messy gap before a Purchase Order is created.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {PAIN_POINTS.map((item) => (
              <div
                key={item.title}
                className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-2"
              >
                <h3 className="font-display text-lg font-semibold text-[#0F172A]">{item.title}</h3>
                <p className="text-sm text-[#475569] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Supported 6-Step Workflow */}
      <section className="py-16 lg:py-20 bg-white border-b border-[#E2E8F0]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div className="max-w-2xl space-y-2">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                Supported Workflow
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
                Six controlled steps from RFQ request to approved comparative record.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/product')}
              className="text-sm font-semibold text-[#0F4C81] hover:text-[#0B3A63] whitespace-nowrap self-start md:self-auto"
            >
              Inspect detailed workflow →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="border border-[#E2E8F0] rounded-lg p-6 bg-[#F8FAFC] space-y-2"
              >
                <div className="font-mono text-xs font-semibold text-[#0F4C81]">{item.step}.</div>
                <h3 className="font-display text-base font-semibold text-[#0F172A]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Evidence: Arithmetic Gate & Normalization */}
      <section className="py-16 lg:py-20 border-b border-[#E2E8F0]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
              Deterministic Verification Control
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Catch vendor math mismatches before they enter your L1 comparison.
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Every extracted quotation line is checked on the server against unit price, quantity,
              discounts, and tax extensions. If a vendor PDF prints a total that disagrees with line
              arithmetic, NORUS QUOTEFLOW keeps verification blocked until a human buyer inspects
              and resolves the discrepancy.
            </p>
            <div className="space-y-2 pt-2 text-sm text-[#334155]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                <span>Side-by-side traceability to uploaded PDFs, images, or Excel cells</span>
              </div>
              <div className="flex items-start gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-[#0F4C81] shrink-0 mt-0.5" />
                <span>4-sheet formula-driven Excel & landscape A4 PDF Comparative Statements</span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#0F4C81] shrink-0 mt-0.5" />
                <span>Approved award snapshots lock referenced quotations against silent edits</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <ArithmeticGatePreview />
          </div>
        </div>
      </section>

      {/* 5. Transparent Scope Clarity (Verified vs Demo vs Unavailable) */}
      <section className="py-16 lg:py-20 bg-white border-b border-[#E2E8F0]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10 space-y-2">
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
              Product Scope Transparency
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Clear distinction between verified capabilities, sandbox mode, and future roadmap.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="border border-[#E2E8F0] rounded-lg p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#059669]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Verified in Application</span>
              </div>
              <ul className="space-y-2 text-sm text-[#475569]">
                <li>RFQ creation, supplier directory, and WhatsApp/email RFQ text copy</li>
                <li>PDF, XLSX, CSV, image, and email/WhatsApp quote extraction</li>
                <li>Server-side arithmetic gate & UOM/tax/freight landed-cost engine</li>
                <li>Single-award and split-award comparison + non-L1 justification</li>
                <li>5-role RBAC, Item Price Memory, audit logs, and PDF/XLSX export</li>
              </ul>
            </div>

            <div className="border border-[#E2E8F0] rounded-lg p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F4C81]">
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>Demo Sandbox Only</span>
              </div>
              <ul className="space-y-2 text-sm text-[#475569]">
                <li>Preloaded synthetic RFQ (DEMO-RFQ-2026-101) with sample vendor quotes</li>
                <li>Deterministic offline sample parser (zero external AI quota usage)</li>
                <li>Isolated in-memory session state with one-click reset</li>
                <li>Disabled automatically in production deployments</li>
              </ul>
            </div>

            <div className="border border-[#E2E8F0] rounded-lg p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#D97706]">
                <TriangleAlert className="w-4 h-4 shrink-0" />
                <span>Not Yet Available</span>
              </div>
              <ul className="space-y-2 text-sm text-[#475569]">
                <li>Direct ERP or accounting sync (Tally, Zoho Books, SAP, QuickBooks)</li>
                <li>Post-PO issuance, Goods Receipt Notes (GRN), and 3-way AP matching</li>
                <li>Supplier self-service bidding portal or automated vendor chasing</li>
                <li>Self-serve card checkout, SOC 2 Type II, or ISO 27001 certifications</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 6. FAQ + Final Conversion */}
      <section className="py-16 lg:py-20">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-2">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                Buyer Questions
              </div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
                Frequently asked questions
              </h2>
            </div>

            <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
              {FAQ_ITEMS.map((item) => (
                <div key={item.q} className="py-5 space-y-1.5">
                  <h3 className="text-sm font-semibold text-[#0F172A]">{item.q}</h3>
                  <p className="text-sm text-[#475569] leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-7 space-y-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
                Evaluate With Your Team
              </div>
              <h3 className="font-display text-xl font-bold text-[#0F172A]">
                Ready to test NORUS QUOTEFLOW on a real RFQ?
              </h3>
              <p className="text-sm text-[#475569] leading-relaxed">
                Schedule a walkthrough with your procurement lead or review the proposed tier plans
                to see how landed-cost comparison fits alongside your existing accounting or ERP
                system.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/contact?topic=demo')}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md transition-colors whitespace-nowrap"
                >
                  Request Product Demo
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/pricing')}
                  className="px-4 py-2.5 text-sm font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded-md transition-colors whitespace-nowrap"
                >
                  Review Proposed Pricing
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
