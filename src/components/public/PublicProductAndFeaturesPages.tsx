import { ArrowRight, CheckCircle2, FileText, Layers, Lock, ShieldCheck } from 'lucide-react';
import { ArithmeticGatePreview, ComparisonMatrixPreview } from './GenuineUiPreview.tsx';

interface SubpageNavProps {
  onNavigate: (path: string) => void;
}

const CAPABILITY_GROUPS = [
  {
    category: '01. RFQ & Supplier Directory',
    items: [
      'Create multi-line RFQs (RFQ-YYYY-XXXX) with SKU codes, quantities, UOMs, delivery dates, and Incoterms',
      'Maintain an organization-scoped supplier directory with tax IDs, cities, payment terms, and categories',
      'Generate copy-ready WhatsApp and email RFQ messages for invited suppliers without supplier logins',
      'Load an isolated synthetic sample RFQ inside workspace for immediate training',
    ],
  },
  {
    category: '02. Multi-Format Quote Ingestion',
    items: [
      'Accept PDF documents, .xlsx spreadsheets, .csv/.tsv files, PNG/JPEG/WebP scans, and raw email/WhatsApp text',
      'Validate file magic bytes and enforce a 25 MB upload size boundary on the server',
      'Parse spreadsheets in an isolated worker subprocess with bounded row and dimension safeguards',
      'Store private quotation documents with HMAC-signed short-lived access links',
    ],
  },
  {
    category: '03. Extraction Review & Math Verification Gate',
    items: [
      'Link extracted line values back to document page/bounding-box snippets or spreadsheet cell coordinates',
      'Deterministically verify line arithmetic (quantity × rate − discount) against vendor-printed totals',
      'Block quotation verification (HTTP 422) whenever arithmetic discrepancies remain unresolved',
      'Track human-edited and field-verified flags across every quotation line item',
    ],
  },
  {
    category: '04. Landed-Cost Normalization & Comparison',
    items: [
      'Switch dynamically between Base Ex-Tax, Net Landed Cost, and Gross Cash Outflow comparison views',
      'Convert vendor-quoted units to requested RFQ UOMs using explicit conversion factors and org aliases',
      'Separate recoverable vs. non-recoverable taxes across India GST, UK VAT, US Tax, and tax-exempt settings',
      'Exclude unverified, Freight To-Pay, partial-BOM, or unreviewed alternate-spec quotes from automatic L1',
    ],
  },
  {
    category: '05. Approvals, Price Memory & Exports',
    items: [
      'Simulate single-supplier awards or Kahan-precision item split awards across multiple vendors',
      'Require mandatory written rationale for non-L1 recommendations or commercial exception overrides',
      'Lock awarded quotations against post-approval edits and record immutable audit log events',
      'Export 4-sheet formula-driven Comparative Statement Excel (.xlsx) workbooks and landscape A4 PDFs',
    ],
  },
  {
    category: '06. Multi-Tenant Organizations & Security Controls',
    items: [
      'Support multiple organizations per user with explicit switching and strict tenant-scoped database queries',
      'Enforce 5-tier RBAC permissions across Owner, Admin, Buyer, Approver, and Viewer roles',
      'Track organization monthly AI extraction and private storage quotas atomically on the server',
      'Provide email/password authentication (scrypt + verified email) and optional Firebase Google Sign-In',
    ],
  },
];

export function PublicProductPage({ onNavigate }: SubpageNavProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        <div className="max-w-3xl space-y-4">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Product Architecture & Workflow
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
            Built around the exact Pre-PO controls manufacturing buyers rely on.
          </h1>
          <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
            Instead of forcing suppliers into another bidding portal or replacing your accounting
            software, NORUS QUOTEFLOW structures the quotation normalization and approval step right
            before a Purchase Order is issued.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-4 bg-white border border-[#E2E8F0] rounded-lg p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
              <FileText className="w-4 h-4 text-[#0F4C81]" />
              <span>1. Structured Ingestion + Arithmetic Gate</span>
            </div>
            <p className="text-sm text-[#475569] leading-relaxed">
              Every uploaded PDF, spreadsheet, image, or pasted message is parsed into line-item
              records with source snippets or cell references. The server computes expected pre-tax
              and post-tax totals and blocks verification when supplier math fails.
            </p>
            <ArithmeticGatePreview />
          </div>

          <div className="lg:col-span-6 space-y-4 bg-white border border-[#E2E8F0] rounded-lg p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
              <Layers className="w-4 h-4 text-[#0F4C81]" />
              <span>2. Landed-Cost Matrix + Split-Award Controls</span>
            </div>
            <p className="text-sm text-[#475569] leading-relaxed">
              Verified quotes normalize freight, packing & forwarding, UOM multipliers, and tax
              creditability onto a single comparison table. Approvers inspect L1/L2/L3 rankings,
              commercial exceptions, and Item Price Memory before approving.
            </p>
            <ComparisonMatrixPreview />
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold uppercase text-[#0F4C81]">
              <Lock className="w-3.5 h-3.5" />
              <span>Honest Boundary Statement</span>
            </div>
            <h2 className="font-display text-xl font-bold text-[#0F172A]">
              Pre-PO intelligence today — not a full ERP replacement.
            </h2>
            <p className="text-sm text-[#475569]">
              NORUS QUOTEFLOW does not issue PO documents directly to ERPs, track Goods Receipt
              Notes (GRN), or run 3-way AP invoice matching. Export clean Excel and PDF Comparative
              Statements directly into your existing purchasing workflow.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/features')}
              className="px-4 py-2.5 text-sm font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded-md whitespace-nowrap"
            >
              Browse All Capabilities
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/contact?topic=demo')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md whitespace-nowrap"
            >
              <span>Request Demo</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PublicFeaturesPage({ onNavigate }: SubpageNavProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-3xl space-y-4">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Verified Product Capabilities
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
            Every capability listed below is implemented in the current NORUS QUOTEFLOW platform.
          </h1>
          <p className="text-base text-[#475569] leading-relaxed">
            This feature summary strictly reflects implemented server and client modules without
            unshipped roadmap promises.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {CAPABILITY_GROUPS.map((group) => (
            <div
              key={group.category}
              className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#0F172A]">{group.category}</h2>
              <ul className="space-y-2.5 text-sm text-[#475569]">
                {group.items.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#0F4C81] shrink-0 mt-0.5" />
            <div className="text-sm text-[#475569]">
              Want to inspect technical controls such as tenant isolation, CSRF protection, and
              signed document access? See the{' '}
              <button
                type="button"
                onClick={() => onNavigate('/security')}
                className="font-semibold text-[#0F4C81] underline"
              >
                Security Overview (Review Draft)
              </button>
              .
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/demo')}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md whitespace-nowrap self-start sm:self-auto"
          >
            Evaluate Demo
          </button>
        </div>
      </div>
    </div>
  );
}
