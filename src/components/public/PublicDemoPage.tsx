import { ArrowRight, CheckCircle2, Info, PlayCircle } from 'lucide-react';
import { ComparisonMatrixPreview } from './GenuineUiPreview.tsx';

interface PublicDemoPageProps {
  demoModeEnabled: boolean;
  onOpenInteractiveDemo?: () => void;
  onNavigate: (path: string) => void;
}

export function PublicDemoPage({
  demoModeEnabled,
  onOpenInteractiveDemo,
  onNavigate,
}: PublicDemoPageProps) {
  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-6 space-y-5">
            <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
              Product Evaluation Experience
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
              Inspect how NORUS QUOTEFLOW resolves messy supplier quotes before approval.
            </h1>
            <p className="text-base text-[#475569] leading-relaxed">
              The evaluation dataset (<span className="font-mono text-sm">DEMO-RFQ-2026-101</span>)
              demonstrates a multi-line industrial valve and flange RFQ across three competing
              suppliers—highlighting a line arithmetic mismatch, Freight To-Pay exclusion, and an
              unreviewed alternate specification.
            </p>

            {demoModeEnabled && onOpenInteractiveDemo ? (
              <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg p-5 space-y-3">
                <div className="text-sm font-semibold text-[#065F46]">
                  Interactive Demo Sandbox Available
                </div>
                <p className="text-sm text-[#047857]">
                  This environment has the isolated in-memory sandbox enabled. You can edit line
                  items, clear the arithmetic gate, toggle Ex-Tax vs. Net Landed Cost, simulate
                  approvals, and download sample PDF and Excel Comparative Statements without
                  signing in or touching production data.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onOpenInteractiveDemo}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md whitespace-nowrap"
                  >
                    <PlayCircle className="w-4 h-4" />
                    <span>Launch Interactive Demo Workspace</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/contact?topic=demo')}
                    className="text-sm font-semibold text-[#0F4C81] hover:text-[#0B3A63]"
                  >
                    Or request a guided team walkthrough
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
                <div className="flex items-start gap-2.5 text-sm font-semibold text-[#0F172A]">
                  <Info className="w-4 h-4 text-[#0F4C81] shrink-0 mt-0.5" />
                  <span>Production-hardened environment: anonymous demo mode is off</span>
                </div>
                <p className="text-sm text-[#475569] leading-relaxed">
                  For tenant isolation and security, anonymous sandbox execution is disabled when
                  running in production mode. Request a guided evaluation session or sign in with an
                  authorized organization account.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('/contact?topic=demo')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md whitespace-nowrap"
                  >
                    <span>Request Guided Demo</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2.5 text-sm font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded-md whitespace-nowrap"
                  >
                    Sign In
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#0F172A]">
                What you can verify in a walkthrough
              </div>
              <ul className="space-y-2 text-sm text-[#475569]">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                  <span>
                    How the Arithmetic Verification Gate prevents unverified vendor totals from
                    entering L1 comparisons
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                  <span>
                    How Input Tax Credit (GST/VAT) and freight/packing exclusions shift the true
                    lowest-cost vendor
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                  <span>
                    How split awards, non-L1 approvals, and formula-driven Excel exports work end to
                    end
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <ComparisonMatrixPreview />
          </div>
        </div>
      </div>
    </div>
  );
}
