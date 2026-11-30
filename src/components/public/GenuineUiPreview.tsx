import { AlertTriangle, CheckCircle2, Lock } from 'lucide-react';

export function ComparisonMatrixPreview() {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[11px] font-semibold text-[#0F4C81] uppercase tracking-wider">
            DEMO-RFQ-2026-101 · Comparative Statement View
          </div>
          <div className="text-sm font-semibold text-[#0F172A]">
            SS316L Process Valves & Flange Hardware (INR · India GST Creditable)
          </div>
        </div>
        <div className="text-xs font-mono text-[#475569]">
          Basis: <span className="font-semibold text-[#0F172A]">Net Landed Cost</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-white text-[#475569]">
              <th className="py-2.5 px-4 font-semibold">Line Item</th>
              <th className="py-2.5 px-4 font-semibold text-right">Qty</th>
              <th className="py-2.5 px-4 font-semibold text-right">
                Northstar Fluid
                <div className="font-mono text-[10px] font-normal text-[#059669]">
                  Verified · L1 Eligible
                </div>
              </th>
              <th className="py-2.5 px-4 font-semibold text-right">
                Vanguard Industrial
                <div className="font-mono text-[10px] font-normal text-[#D97706]">
                  Math Mismatch Gate
                </div>
              </th>
              <th className="py-2.5 px-4 font-semibold text-right">
                Meridian Flow
                <div className="font-mono text-[10px] font-normal text-[#D97706]">
                  Freight To-Pay
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            <tr>
              <td className="py-3 px-4">
                <div className="font-medium text-[#0F172A]">SS316L Ball Valve 25mm Flanged</div>
                <div className="font-mono text-[11px] text-[#64748B]">SKU: VLV-SS316-25</div>
              </td>
              <td className="py-3 px-4 text-right font-mono tabular-nums text-[#334155]">20 pcs</td>
              <td className="py-3 px-4 text-right bg-[#ECFDF5]/60">
                <div className="font-mono font-semibold tabular-nums text-[#059669]">
                  ₹4,125.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#475569]">L1 · Excl. ITC GST</div>
              </td>
              <td className="py-3 px-4 text-right">
                <div className="font-mono font-medium tabular-nums text-[#334155]">
                  ₹4,290.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#D97706]">Review Required</div>
              </td>
              <td className="py-3 px-4 text-right">
                <div className="font-mono font-medium tabular-nums text-[#334155]">
                  ₹3,980.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#D97706]">Freight Excluded</div>
              </td>
            </tr>
            <tr>
              <td className="py-3 px-4">
                <div className="font-medium text-[#0F172A]">PTFE Spiral Wound Gasket DN25</div>
                <div className="font-mono text-[11px] text-[#64748B]">SKU: GSK-PTFE-25</div>
              </td>
              <td className="py-3 px-4 text-right font-mono tabular-nums text-[#334155]">50 pcs</td>
              <td className="py-3 px-4 text-right bg-[#ECFDF5]/60">
                <div className="font-mono font-semibold tabular-nums text-[#059669]">
                  ₹195.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#475569]">L1 · Exact Spec</div>
              </td>
              <td className="py-3 px-4 text-right">
                <div className="font-mono font-medium tabular-nums text-[#334155]">
                  ₹184.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#D97706]">Alt Spec Unreviewed</div>
              </td>
              <td className="py-3 px-4 text-right">
                <div className="font-mono font-medium tabular-nums text-[#334155]">
                  ₹210.00 / pc
                </div>
                <div className="font-mono text-[11px] text-[#475569]">L2</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
          <span>
            Unverified, Freight To-Pay, and unreviewed alternate-spec quotes are excluded from
            automatic L1 selection.
          </span>
        </div>
        <span className="font-mono text-[#64748B]">Illustrative sample data</span>
      </div>
    </div>
  );
}

export function ArithmeticGatePreview() {
  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-3">
        <div className="text-xs font-semibold text-[#0F172A]">
          Extraction Review · Deterministic Arithmetic Verification Gate
        </div>
        <div className="font-mono text-[11px] text-[#D97706] font-semibold">
          VERIFICATION BLOCKED
        </div>
      </div>

      <div className="p-4 space-y-3 text-xs">
        <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] flex items-start gap-2.5 text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Line 2 arithmetic mismatch detected</div>
            <div className="mt-0.5 text-[#78350F]">
              Extracted <span className="font-mono">10 pcs × ₹920.00 = ₹9,200.00</span>, while the
              vendor PDF printed <span className="font-mono">₹9,800.00</span>. Reconcile against
              the signed source document before approval.
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 p-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] font-mono">
          <div>
            <div className="text-[10px] uppercase text-[#64748B]">Calculated Subtotal</div>
            <div className="text-sm font-semibold text-[#0F172A] tabular-nums">₹9,200.00</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#64748B]">Printed Vendor Total</div>
            <div className="text-sm font-semibold text-[#DC2626] tabular-nums">₹9,800.00</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#64748B]">Approval State</div>
            <div className="text-xs font-semibold text-[#475569] flex items-center gap-1 mt-0.5">
              <Lock className="w-3 h-3" />
              <span>Locked (422)</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
