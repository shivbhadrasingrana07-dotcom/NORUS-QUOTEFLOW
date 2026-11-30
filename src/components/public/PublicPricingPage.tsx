import { AlertCircle, ArrowRight, CheckCircle2 } from 'lucide-react';

interface PublicPricingPageProps {
  onNavigate: (path: string) => void;
}

const PROPOSED_PLANS = [
  {
    name: 'Starter',
    backendTier: 'starter',
    proposedMonthlyInr: '₹2,999',
    billingUnit: 'per organization / month (proposed)',
    intendedFor: 'Single-plant machine shops and engineering buyers running regular monthly RFQs.',
    enforcedQuotaItems: [
      '60 AI quotation extractions / month (enforced server-side)',
      '5 GiB private document storage (enforced server-side)',
    ],
    sharedCapabilities: [
      'RFQ management & supplier directory',
      'Deterministic arithmetic verification gate',
      'GST / VAT / US Tax landed-cost normalization',
      '4-sheet formula Excel & A4 PDF Comparative Statements',
    ],
    plannedPolicyNote:
      'Planned target: single organization, up to 3 active members (seat/org caps are planned policy targets and not yet tier-gated in code).',
  },
  {
    name: 'Pro',
    backendTier: 'professional',
    proposedMonthlyInr: '₹7,999',
    billingUnit: 'per organization / month (proposed)',
    intendedFor:
      'Growing SME manufacturers with active buyer and director/approver separation.',
    enforcedQuotaItems: [
      '250 AI quotation extractions / month (enforced server-side)',
      '25 GiB private document storage (enforced server-side)',
    ],
    sharedCapabilities: [
      'Everything in Starter',
      'Full 5-role RBAC workflow (Owner, Admin, Buyer, Approver, Viewer)',
      'Split-award simulation & non-L1 approval audit trail',
      'Historical Item Price Memory across awarded POs',
    ],
    plannedPolicyNote:
      'Planned target: up to 10 active members (seat and feature-tier gating are not yet differentiated per plan in code).',
  },
  {
    name: 'Business',
    backendTier: 'business',
    proposedMonthlyInr: '₹18,999',
    billingUnit: 'per organization / month (proposed)',
    intendedFor:
      'Multi-plant manufacturing groups and procurement teams managing higher quotation volume.',
    enforcedQuotaItems: [
      '800 AI quotation extractions / month (enforced server-side)',
      '100 GiB private document storage (enforced server-side)',
    ],
    sharedCapabilities: [
      'Everything in Pro',
      'Multi-organization switcher for separate plants or divisions',
      'Custom quota override support via organization policy configuration',
      'Assisted pilot onboarding & schema calibration review',
    ],
    plannedPolicyNote:
      'Planned target: up to 25 active members and multi-plant guidance (custom invoicing handled manually upon agreement).',
  },
];

export function PublicPricingPage({ onNavigate }: PublicPricingPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-3xl space-y-4">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Proposed Pricing & Plan Quotas
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
            Transparent organization-based tiers aligned with AI extraction volume.
          </h1>
          <p className="text-base text-[#475569] leading-relaxed">
            NORUS QUOTEFLOW prices by organization quota rather than per-approver seats, so
            directors, finance controllers, and plant heads can review approvals without creating
            per-user friction.
          </p>
        </div>

        {/* Mandatory Hypothesis & No-Billing Notice */}
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-5 flex items-start gap-3 text-sm text-[#92400E]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[#B45309]" />
          <div className="space-y-1">
            <div className="font-semibold text-[#78350F]">
              Proposed Pricing Hypotheses — Subject to Pilot Validation
            </div>
            <p className="leading-relaxed">
              The monthly INR figures below represent unvalidated commercial hypotheses mapped to
              the organization quota caps currently configured in{' '}
              <span className="font-mono text-xs">server/usagePolicy.ts</span>. Self-serve online
              checkout and automated billing are <strong>not yet active</strong>. Any commercial
              pilot or international USD/GBP/EUR pricing arrangement is agreed directly after
              legal entity confirmation and pilot review.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {PROPOSED_PLANS.map((plan) => (
            <div
              key={plan.name}
              className="bg-white border border-[#E2E8F0] rounded-lg p-7 flex flex-col justify-between space-y-6"
            >
              <div className="space-y-5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-xl font-bold text-[#0F172A]">{plan.name}</h2>
                    <span className="font-mono text-[11px] uppercase text-[#0F4C81]">
                      Proposed Tier
                    </span>
                  </div>
                  <p className="text-sm text-[#475569]">{plan.intendedFor}</p>
                </div>

                <div className="pt-2 pb-4 border-b border-[#E2E8F0]">
                  <div className="font-display text-3xl font-bold text-[#0F172A] tabular-nums">
                    {plan.proposedMonthlyInr}
                    <span className="text-sm font-normal text-[#64748B]"> / month</span>
                  </div>
                  <div className="text-xs text-[#64748B] mt-1">{plan.billingUnit}</div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#0F172A]">
                    Enforced Quota Allowances
                  </div>
                  <ul className="space-y-2 text-sm text-[#0F172A] font-medium">
                    {plan.enforcedQuotaItems.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#475569]">
                    Included Workflow
                  </div>
                  <ul className="space-y-2 text-sm text-[#475569]">
                    {plan.sharedCapabilities.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#0F4C81] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="text-xs text-[#64748B] leading-relaxed border-t border-[#E2E8F0] pt-3">
                  {plan.plannedPolicyNote}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('/contact?topic=pricing')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F4C81] bg-[#F8FAFC] border border-[#CBD5E1] hover:bg-[#0F4C81] hover:text-white hover:border-[#0F4C81] rounded-md transition-colors"
              >
                <span>Contact for Pilot Pricing</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-7 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-8 space-y-2">
            <h3 className="font-display text-lg font-bold text-[#0F172A]">
              Evaluating in USD, GBP, EUR, or custom high-volume RFQ batches?
            </h3>
            <p className="text-sm text-[#475569] leading-relaxed">
              International commercial pricing and custom monthly extraction limits are under active
              pilot calibration. Share your monthly RFQ volume and document types via the inquiry
              form to discuss a structured pilot evaluation.
            </p>
          </div>
          <div className="md:col-span-4 flex md:justify-end">
            <button
              type="button"
              onClick={() => onNavigate('/contact?topic=pricing')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md whitespace-nowrap"
            >
              Contact for Pricing
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
