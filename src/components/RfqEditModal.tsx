import { useEffect, useState } from 'react';
import { Lock, Plus, Trash2, X } from 'lucide-react';
import type { Rfq, Supplier } from '../types.ts';

export interface RfqEditPayload {
  title?: string;
  currency?: 'INR' | 'USD' | 'GBP' | 'EUR';
  incoterms?: string;
  deliveryLocation?: string;
  deadlineDate?: string;
  status?: 'draft' | 'collecting' | 'in_review' | 'closed';
  invitedSupplierIds?: string[];
  items?: Array<{
    skuCode: string;
    description: string;
    quantity: number;
    uom: string;
    targetUnitPrice: number | null;
  }>;
}

interface RfqEditModalProps {
  rfq: Rfq;
  suppliers: Supplier[];
  hasQuotes: boolean;
  hasPendingAward: boolean;
  hasApprovedAward: boolean;
  onClose: () => void;
  onSave: (rfqId: string, patch: RfqEditPayload) => Promise<void>;
}

export function RfqEditModal({
  rfq,
  suppliers,
  hasQuotes,
  hasPendingAward,
  hasApprovedAward,
  onClose,
  onSave,
}: RfqEditModalProps) {
  const [title, setTitle] = useState(rfq.title);
  const [currency, setCurrency] = useState<Rfq['currency']>(rfq.currency);
  const [incoterms, setIncoterms] = useState(rfq.incoterms);
  const [deliveryLocation, setDeliveryLocation] = useState(rfq.deliveryLocation);
  const [deadlineDate, setDeadlineDate] = useState(rfq.deadlineDate);
  const [status, setStatus] = useState<string>(rfq.status);
  const [invitedSupplierIds, setInvitedSupplierIds] = useState<string[]>(
    rfq.invitedSupplierIds || []
  );
  const [items, setItems] = useState(
    rfq.items.map((it) => ({
      skuCode: it.skuCode || '',
      description: it.description,
      quantity: it.quantity,
      uom: it.uom,
      targetUnitPrice: it.targetUnitPrice !== null ? String(it.targetUnitPrice) : '',
    }))
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  const selectableSuppliers = suppliers.filter(
    (s) => s.isActive !== false || invitedSupplierIds.includes(s.id)
  );

  const generalFieldsLocked = hasPendingAward || hasApprovedAward;
  const bomAndCurrencyLocked = hasPendingAward || hasApprovedAward || hasQuotes;
  const canCloseApprovedRfq =
    hasApprovedAward && !hasPendingAward && (rfq.status === 'awarded' || rfq.status === 'closed');

  const toggleSupplier = (id: string) => {
    if (generalFieldsLocked) return;
    setInvitedSupplierIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (hasPendingAward) {
      setError('Withdraw the pending award recommendation before editing this RFQ.');
      return;
    }

    if (hasApprovedAward) {
      if (status !== 'closed') {
        setError(
          'Only closing an awarded RFQ is permitted once an award decision has been approved.'
        );
        return;
      }
      try {
        setSubmitting(true);
        await onSave(rfq.id, { status: 'closed' });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update RFQ.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const validItems = items.filter((it) => it.description.trim().length > 0);
    if (!title.trim()) {
      setError('RFQ title is required.');
      return;
    }
    if (!bomAndCurrencyLocked && validItems.length === 0) {
      setError('At least one BOM line item is required.');
      return;
    }

    const patch: RfqEditPayload = {
      title: title.trim(),
      incoterms: incoterms.trim(),
      deliveryLocation: deliveryLocation.trim(),
      deadlineDate,
      invitedSupplierIds,
    };

    if (
      status === 'draft' ||
      status === 'collecting' ||
      status === 'in_review' ||
      status === 'closed'
    ) {
      patch.status = status;
    }

    if (!bomAndCurrencyLocked) {
      patch.currency = currency;
      patch.items = validItems.map((it) => ({
        skuCode: it.skuCode.trim(),
        description: it.description.trim(),
        quantity: Number(it.quantity) || 1,
        uom: it.uom.trim() || 'pcs',
        targetUnitPrice: it.targetUnitPrice !== '' ? Number(it.targetUnitPrice) : null,
      }));
    }

    try {
      setSubmitting(true);
      await onSave(rfq.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update RFQ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rfq-edit-modal-title"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 id="rfq-edit-modal-title" className="font-display text-lg font-bold text-[#0F172A]">
              Edit RFQ · <span className="font-mono text-[#0F4C81]">{rfq.rfqNumber}</span>
            </h2>
            <p className="text-xs text-[#475569]">
              Update RFQ commercial metadata, invited suppliers, or unlocked BOM items.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close edit RFQ modal"
            className="p-1.5 text-[#475569] hover:bg-[#F8FAFC] rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {hasPendingAward && (
            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-xs rounded-md flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                This RFQ is locked because an award recommendation is pending approval. Withdraw
                the pending recommendation first to edit RFQ details.
              </span>
            </div>
          )}

          {hasApprovedAward && !hasPendingAward && (
            <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] text-xs rounded-md flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0 text-[#0F4C81]" />
              <span>
                This RFQ has an approved award decision. Commercial fields and BOM items are
                preserved for audit; only marking status as Closed is permitted.
              </span>
            </div>
          )}

          {!hasPendingAward && !hasApprovedAward && hasQuotes && (
            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-xs rounded-md flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Currency and Bill of Materials lines are locked because supplier quotations are
                already attached. Delete attached quotations first if you need to change currency or
                BOM lines.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-md"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="rfq-edit-title" className="block text-xs font-medium text-[#475569] mb-1">
                RFQ Title / Project Name
              </label>
              <input
                id="rfq-edit-title"
                type="text"
                required
                disabled={generalFieldsLocked}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md disabled:bg-[#F8FAFC]"
              />
            </div>

            <div>
              <label htmlFor="rfq-edit-currency" className="block text-xs font-medium text-[#475569] mb-1">
                Base Comparison Currency
              </label>
              <select
                id="rfq-edit-currency"
                value={currency}
                disabled={bomAndCurrencyLocked}
                onChange={(e) => setCurrency(e.target.value as Rfq['currency'])}
                className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md bg-white disabled:bg-[#F8FAFC]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="GBP">GBP (£)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>

            <div>
              <label htmlFor="rfq-edit-status" className="block text-xs font-medium text-[#475569] mb-1">
                RFQ Lifecycle Status
              </label>
              {hasApprovedAward ? (
                <select
                  id="rfq-edit-status"
                  value={status}
                  disabled={!canCloseApprovedRfq}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md bg-white disabled:bg-[#F8FAFC]"
                >
                  <option value="awarded">Awarded (Approved)</option>
                  <option value="closed">Closed</option>
                </select>
              ) : (
                <select
                  id="rfq-edit-status"
                  value={status}
                  disabled={hasPendingAward}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md bg-white disabled:bg-[#F8FAFC]"
                >
                  <option value="draft">Draft</option>
                  <option value="collecting">Collecting Quotes</option>
                  <option value="in_review">In Verification</option>
                  <option value="closed">Closed</option>
                </select>
              )}
            </div>

            <div>
              <label htmlFor="rfq-edit-deadline" className="block text-xs font-medium text-[#475569] mb-1">
                Quote Deadline
              </label>
              <input
                id="rfq-edit-deadline"
                type="date"
                disabled={generalFieldsLocked}
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md disabled:bg-[#F8FAFC]"
              />
            </div>

            <div>
              <label htmlFor="rfq-edit-incoterms" className="block text-xs font-medium text-[#475569] mb-1">
                Incoterms / Delivery Basis
              </label>
              <input
                id="rfq-edit-incoterms"
                type="text"
                disabled={generalFieldsLocked}
                value={incoterms}
                onChange={(e) => setIncoterms(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md disabled:bg-[#F8FAFC]"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="rfq-edit-location" className="block text-xs font-medium text-[#475569] mb-1">
                Delivery Location
              </label>
              <input
                id="rfq-edit-location"
                type="text"
                disabled={generalFieldsLocked}
                value={deliveryLocation}
                onChange={(e) => setDeliveryLocation(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E8F0] rounded-md disabled:bg-[#F8FAFC]"
              />
            </div>
          </div>

          {/* Target Suppliers */}
          <div>
            <div className="text-xs font-medium text-[#475569] mb-2">
              Invited Suppliers ({invitedSupplierIds.length} selected)
            </div>
            {selectableSuppliers.length === 0 ? (
              <div className="px-3 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#475569]">
                No active suppliers available.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectableSuppliers.map((s) => (
                  <label
                    key={s.id}
                    className={`flex items-center gap-2.5 px-3 py-2 border border-[#E2E8F0] rounded-md text-xs ${
                      generalFieldsLocked ? 'bg-[#F8FAFC] opacity-75' : 'cursor-pointer hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={generalFieldsLocked}
                      checked={invitedSupplierIds.includes(s.id)}
                      onChange={() => toggleSupplier(s.id)}
                      className="rounded border-[#CBD5E1] text-[#0F4C81]"
                    />
                    <span className="font-medium text-[#0F172A] truncate">
                      {s.name}
                      {s.isActive === false ? ' (Archived)' : ''}
                    </span>
                    <span className="text-[#475569] ml-auto shrink-0">{s.city}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* BOM Line Items */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs font-medium text-[#475569]">
                RFQ Bill of Materials ({items.length} lines)
              </div>
              {!bomAndCurrencyLocked && (
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      { skuCode: '', description: '', quantity: 1, uom: 'pcs', targetUnitPrice: '' },
                    ])
                  }
                  className="px-2.5 py-1 text-xs font-medium text-[#0F172A] border border-[#E2E8F0] rounded-md hover:bg-[#F8FAFC] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Line</span>
                </button>
              )}
            </div>

            <div className="border border-[#E2E8F0] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                    <th className="py-2 px-2 w-8">#</th>
                    <th className="py-2 px-2 w-28">SKU</th>
                    <th className="py-2 px-2">Item Description</th>
                    <th className="py-2 px-2 w-20 text-right">Qty</th>
                    <th className="py-2 px-2 w-20">UOM</th>
                    <th className="py-2 px-2 w-24 text-right">Target Rate</th>
                    {!bomAndCurrencyLocked && <th className="py-2 px-2 w-8"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {items.map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 px-2 font-mono text-[#475569]">{idx + 1}</td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          aria-label={`Line ${idx + 1} SKU`}
                          disabled={bomAndCurrencyLocked}
                          value={row.skuCode}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, skuCode: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono disabled:bg-[#F8FAFC]"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          required
                          aria-label={`Line ${idx + 1} Item Description`}
                          disabled={bomAndCurrencyLocked}
                          value={row.description}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, description: e.target.value } : r
                              )
                            )
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded disabled:bg-[#F8FAFC]"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          aria-label={`Line ${idx + 1} Quantity`}
                          disabled={bomAndCurrencyLocked}
                          value={row.quantity}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, quantity: Number(e.target.value) } : r
                              )
                            )
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded text-right font-mono tabular-nums disabled:bg-[#F8FAFC]"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          aria-label={`Line ${idx + 1} UOM`}
                          disabled={bomAndCurrencyLocked}
                          value={row.uom}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, uom: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded disabled:bg-[#F8FAFC]"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="any"
                          aria-label={`Line ${idx + 1} Target Unit Price`}
                          disabled={bomAndCurrencyLocked}
                          value={row.targetUnitPrice}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, targetUnitPrice: e.target.value } : r
                              )
                            )
                          }
                          placeholder="—"
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded text-right font-mono tabular-nums disabled:bg-[#F8FAFC]"
                        />
                      </td>
                      {!bomAndCurrencyLocked && (
                        <td className="py-1.5 px-2 text-center">
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-[#475569] hover:text-[#DC2626]"
                              aria-label={`Remove line ${idx + 1}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-[#475569] hover:text-[#0F172A]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || hasPendingAward || (hasApprovedAward && status !== 'closed')}
              className="px-5 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0A365C] disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save RFQ Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
