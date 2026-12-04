import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Building2,
  Download,
  FilePlus2,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  AuditLogEntry,
  AuditLogPageResponse,
  AwardDecision,
  CatalogItem,
  OrganizationSettings,
  Quotation,
  Rfq,
  Supplier,
  TaxRegime,
  UserRole,
} from '../types.ts';
import { formatDateShort, formatMoney, formatUtcDateTime, rfqStatusLabel } from '../lib/format.ts';
import { rankQuotations } from '../lib/ranking.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

export function RfqsListView({
  rfqs,
  quotations,
  onOpenRfq,
  onNewRfq,
}: {
  rfqs: Rfq[];
  quotations: Quotation[];
  onOpenRfq: (id: string) => void;
  onNewRfq: () => void;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = rfqs.filter((r) => {
    const matchesQ =
      r.rfqNumber.toLowerCase().includes(query.toLowerCase()) ||
      r.title.toLowerCase().includes(query.toLowerCase());
    const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
    return matchesQ && matchesStatus;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <div className="text-xs text-[#475569]">Workspace / RFQs</div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A] mt-1">
            RFQs & Quotation Folders
          </h1>
        </div>
        <button
          onClick={onNewRfq}
          className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0A365C] flex items-center gap-2 self-start sm:self-auto"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>Create RFQ</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search RFQ # or title..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-lg overflow-x-auto">
          {[
            { id: 'all', label: 'All' },
            { id: 'collecting', label: 'Collecting' },
            { id: 'in_review', label: 'In Review' },
            { id: 'pending_approval', label: 'Pending Approval' },
            { id: 'awarded', label: 'Awarded' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === f.id
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-medium text-[#475569]">
                <th className="py-2.5 px-4">RFQ #</th>
                <th className="py-2.5 px-4">Title</th>
                <th className="py-2.5 px-4">Delivery Location</th>
                <th className="py-2.5 px-4 text-right">Lines</th>
                <th className="py-2.5 px-4 text-right">Quotes</th>
                <th className="py-2.5 px-4 text-right">Best Landed</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#475569]">
                    {rfqs.length === 0
                      ? 'No RFQs created yet. Click Create RFQ above to start your first Pre-PO quotation comparison.'
                      : 'No RFQs match the current search or status filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((rfq) => {
                  const rq = quotations.filter((q) => q.rfqId === rfq.id);
                  const l1 = rankQuotations(rq, 'landed', rfq).find((r) => r.rankIndex === 1);
                  const best = l1 ? l1.totalForBasis : null;
                  return (
                    <tr
                      key={rfq.id}
                      tabIndex={0}
                      onClick={() => onOpenRfq(rfq.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenRfq(rfq.id);
                        }
                      }}
                      className="hover:bg-[#F8FAFC] focus:outline-none focus-visible:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F4C81] cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0F4C81]">
                        {rfq.rfqNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#0F172A]">{rfq.title}</td>
                      <td className="py-3 px-4 text-xs text-[#475569]">{rfq.deliveryLocation}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {rfq.items.length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{rq.length}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {best !== null
                          ? formatMoney(best, rfq.currency)
                          : rq.length > 0
                          ? 'Pending Audit'
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-[#0F172A]">
                        {rfqStatusLabel(rfq.status)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export interface SupplierPayload {
  name: string;
  taxId: string;
  city: string;
  contactName: string;
  email: string;
  phoneWhatsapp: string;
  defaultPaymentTerms: string;
  categories: string[];
}

export function SuppliersView({
  suppliers,
  quotations,
  awards,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  userRole,
  demoMode = false,
}: {
  suppliers: Supplier[];
  quotations: Quotation[];
  awards: AwardDecision[];
  onAddSupplier: (payload: SupplierPayload) => Promise<void>;
  onUpdateSupplier?: (
    supplierId: string,
    patch: Partial<SupplierPayload> & { isActive?: boolean }
  ) => Promise<void>;
  onDeleteSupplier?: (supplierId: string) => Promise<void>;
  userRole?: UserRole;
  demoMode?: boolean;
}) {
  const canMutate = demoMode || !userRole || ['owner', 'admin', 'buyer'].includes(userRole);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [adding, setAdding] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    taxId: '',
    city: '',
    contactName: '',
    email: '',
    phoneWhatsapp: '',
    defaultPaymentTerms: 'Net 30 Days',
    categoriesText: '',
  });
  const [editForm, setEditForm] = useState({
    name: '',
    taxId: '',
    city: '',
    contactName: '',
    email: '',
    phoneWhatsapp: '',
    defaultPaymentTerms: 'Net 30 Days',
    categoriesText: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const activeCount = suppliers.filter((s) => s.isActive !== false).length;
  const archivedCount = suppliers.filter((s) => s.isActive === false).length;

  const filtered = suppliers.filter((s) => {
    const isSupActive = s.isActive !== false;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && isSupActive) ||
      (statusFilter === 'archived' && !isSupActive);
    const matchesQ =
      s.name.toLowerCase().includes(query.toLowerCase()) ||
      s.taxId.toLowerCase().includes(query.toLowerCase()) ||
      s.city.toLowerCase().includes(query.toLowerCase());
    return matchesStatus && matchesQ;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !canMutate) return;
    setError(null);
    try {
      setSubmitting(true);
      await onAddSupplier({
        name: form.name,
        taxId: form.taxId,
        city: form.city,
        contactName: form.contactName,
        email: form.email,
        phoneWhatsapp: form.phoneWhatsapp,
        defaultPaymentTerms: form.defaultPaymentTerms,
        categories: form.categoriesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      });
      setForm({
        name: '',
        taxId: '',
        city: '',
        contactName: '',
        email: '',
        phoneWhatsapp: '',
        defaultPaymentTerms: 'Net 30 Days',
        categoriesText: '',
      });
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add supplier');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (s: Supplier) => {
    setAdding(false);
    setEditError(null);
    setActionError(null);
    setEditingSupplierId(s.id);
    setEditForm({
      name: s.name,
      taxId: s.taxId || '',
      city: s.city || '',
      contactName: s.contactName || '',
      email: s.email || '',
      phoneWhatsapp: s.phoneWhatsapp || '',
      defaultPaymentTerms: s.defaultPaymentTerms || 'Net 30 Days',
      categoriesText: (s.categories || []).join(', '),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSupplier || !editingSupplierId || savingEdit) return;
    setEditError(null);
    try {
      setSavingEdit(true);
      await onUpdateSupplier(editingSupplierId, {
        name: editForm.name.trim(),
        taxId: editForm.taxId.trim(),
        city: editForm.city.trim(),
        contactName: editForm.contactName.trim(),
        email: editForm.email.trim(),
        phoneWhatsapp: editForm.phoneWhatsapp.trim(),
        defaultPaymentTerms: editForm.defaultPaymentTerms.trim(),
        categories: editForm.categoriesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      });
      setEditingSupplierId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update supplier.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (s: Supplier) => {
    if (!onUpdateSupplier || togglingId) return;
    setActionError(null);
    try {
      setTogglingId(s.id);
      await onUpdateSupplier(s.id, { isActive: s.isActive === false });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update supplier status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteSupplier || !deleteTarget || deleting) return;
    setDeleteError(null);
    try {
      setDeleting(true);
      await onDeleteSupplier(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete supplier.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <div className="text-xs text-[#475569]">Workspace / Suppliers</div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A] mt-1">
            Supplier Directory & Performance
          </h1>
        </div>
        {canMutate && (
          <button
            type="button"
            onClick={() => {
              setEditingSupplierId(null);
              setAdding((v) => !v);
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0A365C] flex items-center gap-2 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add Supplier</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-lg">
          {actionError}
        </div>
      )}

      {adding && canMutate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-[#0F172A]">New Supplier Profile</div>
          {error && (
            <div
              role="alert"
              className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded"
            >
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              required
              placeholder="Legal Company Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="GSTIN / VAT / Tax ID"
              value={form.taxId}
              onChange={(e) => setForm({ ...form, taxId: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              placeholder="City / State"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="Contact Name"
              value={form.contactName}
              onChange={(e) => setForm({ ...form, contactName: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              type="email"
              placeholder="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="WhatsApp / Phone"
              value={form.phoneWhatsapp}
              onChange={(e) => setForm({ ...form, phoneWhatsapp: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              placeholder="Default Payment Terms"
              value={form.defaultPaymentTerms}
              onChange={(e) => setForm({ ...form, defaultPaymentTerms: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="Categories (comma separated)"
              value={form.categoriesText}
              onChange={(e) => setForm({ ...form, categoriesText: e.target.value })}
              className="sm:col-span-2 px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-3 py-1.5 text-xs text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Supplier'}
            </button>
          </div>
        </form>
      )}

      {editingSupplierId && canMutate && onUpdateSupplier && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-[#0F172A]">Edit Supplier Profile</div>
          {editError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded">
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              required
              aria-label="Edit supplier legal name"
              placeholder="Legal Company Name *"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              aria-label="Edit supplier Tax ID"
              placeholder="GSTIN / VAT / Tax ID"
              value={editForm.taxId}
              onChange={(e) => setEditForm({ ...editForm, taxId: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              aria-label="Edit supplier city"
              placeholder="City / State"
              value={editForm.city}
              onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              aria-label="Edit supplier contact name"
              placeholder="Contact Name"
              value={editForm.contactName}
              onChange={(e) => setEditForm({ ...editForm, contactName: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              type="email"
              aria-label="Edit supplier email"
              placeholder="Email"
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              aria-label="Edit supplier phone or WhatsApp"
              placeholder="WhatsApp / Phone"
              value={editForm.phoneWhatsapp}
              onChange={(e) => setEditForm({ ...editForm, phoneWhatsapp: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              aria-label="Edit supplier payment terms"
              placeholder="Default Payment Terms"
              value={editForm.defaultPaymentTerms}
              onChange={(e) =>
                setEditForm({ ...editForm, defaultPaymentTerms: e.target.value })
              }
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              aria-label="Edit supplier categories"
              placeholder="Categories (comma separated)"
              value={editForm.categoriesText}
              onChange={(e) => setEditForm({ ...editForm, categoriesText: e.target.value })}
              className="sm:col-span-2 px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingSupplierId(null)}
              className="px-3 py-1.5 text-xs text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md disabled:opacity-50"
            >
              {savingEdit ? 'Saving...' : 'Update Supplier'}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, GSTIN, city..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-lg self-start sm:self-auto">
          {[
            { id: 'active' as const, label: `Active (${activeCount})` },
            { id: 'archived' as const, label: `Archived (${archivedCount})` },
            { id: 'all' as const, label: `All (${suppliers.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[#0F4C81] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                <th className="py-2.5 px-4">Supplier</th>
                <th className="py-2.5 px-4">GSTIN / Tax ID</th>
                <th className="py-2.5 px-4">Contact & WhatsApp</th>
                <th className="py-2.5 px-4">Default Terms</th>
                <th className="py-2.5 px-4 text-right">Quotes</th>
                <th className="py-2.5 px-4 text-right">Awards Won</th>
                {canMutate && (onUpdateSupplier || onDeleteSupplier) && (
                  <th className="py-2.5 px-4 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={canMutate && (onUpdateSupplier || onDeleteSupplier) ? 7 : 6}
                    className="py-8 px-4 text-center text-xs text-[#475569]"
                  >
                    {suppliers.length === 0
                      ? 'No suppliers added yet. Click Add Supplier to register vendors for RFQ comparisons.'
                      : statusFilter === 'archived'
                      ? 'No archived suppliers.'
                      : 'No suppliers match your search query.'}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const isArchived = s.isActive === false;
                  const quoteCount = quotations.filter((q) => q.supplierId === s.id).length;
                  const wonCount = awards.filter(
                    (a) =>
                      a.approvalStatus === 'approved' &&
                      a.allocations.some((al) => al.supplierId === s.id)
                  ).length;
                  return (
                    <tr key={s.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-sm text-[#0F172A] flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-[#475569]" />
                          <span className={isArchived ? 'text-[#475569]' : ''}>{s.name}</span>
                          {isArchived && (
                            <span className="text-xs font-medium text-[#D97706]">Archived</span>
                          )}
                        </div>
                        <div className="text-[#475569] mt-0.5">
                          {s.city}
                          {s.categories.length > 0 && ` · ${s.categories.join(', ')}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#0F172A]">{s.taxId || '—'}</td>
                      <td className="py-3 px-4 text-[#475569]">
                        <div>{s.contactName || '—'}</div>
                        <div className="font-mono">{s.phoneWhatsapp || s.email}</div>
                      </td>
                      <td className="py-3 px-4 text-[#0F172A]">{s.defaultPaymentTerms}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{quoteCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#059669]">
                        {wonCount}
                      </td>
                      {canMutate && (onUpdateSupplier || onDeleteSupplier) && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onUpdateSupplier && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditing(s)}
                                  className="px-2 py-1 text-xs font-medium text-[#0F4C81] border border-[#E2E8F0] rounded hover:bg-white inline-flex items-center gap-1"
                                  aria-label={`Edit ${s.name}`}
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={togglingId === s.id}
                                  onClick={() => void handleToggleActive(s)}
                                  className="px-2 py-1 text-xs font-medium text-[#475569] border border-[#E2E8F0] rounded hover:bg-white inline-flex items-center gap-1 disabled:opacity-50"
                                  aria-label={`${isArchived ? 'Reactivate' : 'Archive'} ${s.name}`}
                                >
                                  {isArchived ? (
                                    <>
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Reactivate</span>
                                    </>
                                  ) : (
                                    <>
                                      <Archive className="w-3 h-3" />
                                      <span>Archive</span>
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                            {onDeleteSupplier && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(s);
                                }}
                                className="px-2 py-1 text-xs font-medium text-[#DC2626] border border-[#FECACA] rounded hover:bg-[#FEF2F2] inline-flex items-center gap-1"
                                aria-label={`Delete ${s.name}`}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name || 'Supplier'}?`}
        description="Permanently deletes this supplier record. Suppliers referenced by RFQs, quotations, awards, or catalog price history cannot be deleted and must be archived instead."
        confirmLabel="Delete Supplier"
        tone="danger"
        busy={deleting}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      />
    </div>
  );
}

export interface CatalogItemPayload {
  skuCode: string;
  name: string;
  defaultUom: string;
  hsnSacCode: string;
}

export function ItemsView({
  items,
  suppliers,
  onCreateItem,
  onUpdateItem,
  onDeleteItem,
  userRole,
  demoMode = false,
}: {
  items: CatalogItem[];
  suppliers: Supplier[];
  onCreateItem?: (payload: CatalogItemPayload) => Promise<void>;
  onUpdateItem?: (itemId: string, patch: Partial<CatalogItemPayload>) => Promise<void>;
  onDeleteItem?: (itemId: string) => Promise<void>;
  userRole?: UserRole;
  demoMode?: boolean;
}) {
  const canMutate = demoMode || !userRole || ['owner', 'admin', 'buyer'].includes(userRole);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [form, setForm] = useState({
    skuCode: '',
    name: '',
    defaultUom: 'pcs',
    hsnSacCode: '',
  });
  const [editForm, setEditForm] = useState({
    skuCode: '',
    name: '',
    defaultUom: 'pcs',
    hsnSacCode: '',
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CatalogItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const filtered = items.filter(
    (it) =>
      it.name.toLowerCase().includes(query.toLowerCase()) ||
      it.skuCode.toLowerCase().includes(query.toLowerCase()) ||
      it.hsnSacCode.toLowerCase().includes(query.toLowerCase())
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateItem || submitting || !canMutate) return;
    setCreateError(null);
    try {
      setSubmitting(true);
      await onCreateItem({
        skuCode: form.skuCode.trim(),
        name: form.name.trim(),
        defaultUom: form.defaultUom.trim() || 'pcs',
        hsnSacCode: form.hsnSacCode.trim(),
      });
      setForm({ skuCode: '', name: '', defaultUom: 'pcs', hsnSacCode: '' });
      setCreating(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create catalog item.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (it: CatalogItem) => {
    setCreating(false);
    setEditError(null);
    setEditingItemId(it.id);
    setEditForm({
      skuCode: it.skuCode || '',
      name: it.name,
      defaultUom: it.defaultUom || 'pcs',
      hsnSacCode: it.hsnSacCode || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateItem || !editingItemId || savingEdit) return;
    setEditError(null);
    try {
      setSavingEdit(true);
      await onUpdateItem(editingItemId, {
        skuCode: editForm.skuCode.trim(),
        name: editForm.name.trim(),
        defaultUom: editForm.defaultUom.trim() || 'pcs',
        hsnSacCode: editForm.hsnSacCode.trim(),
      });
      setEditingItemId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update catalog item.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteItem || !deleteTarget || deleting) return;
    setDeleteError(null);
    try {
      setDeleting(true);
      await onDeleteItem(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete catalog item.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <div className="text-xs text-[#475569]">Workspace / Item Price Memory</div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A] mt-1">
            Item Master & Historical Price Intelligence
          </h1>
        </div>
        {canMutate && onCreateItem && (
          <button
            type="button"
            onClick={() => {
              setEditingItemId(null);
              setCreateError(null);
              setCreating((v) => !v);
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0A365C] flex items-center gap-2 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add Item</span>
          </button>
        )}
      </div>

      {creating && canMutate && onCreateItem && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-[#0F172A]">New Catalog Item</div>
          {createError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input
              placeholder="SKU Code"
              aria-label="New item SKU code"
              value={form.skuCode}
              onChange={(e) => setForm({ ...form, skuCode: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              required
              placeholder="Item Description *"
              aria-label="New item description"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="sm:col-span-2 px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              required
              placeholder="Default UOM (e.g. pcs, kg) *"
              aria-label="New item UOM"
              value={form.defaultUom}
              onChange={(e) => setForm({ ...form, defaultUom: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="HSN / SAC Code"
              aria-label="New item HSN or SAC code"
              value={form.hsnSacCode}
              onChange={(e) => setForm({ ...form, hsnSacCode: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-3 py-1.5 text-xs text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      )}

      {editingItemId && canMutate && onUpdateItem && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
        >
          <div className="text-sm font-semibold text-[#0F172A]">Edit Catalog Item</div>
          {editError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded">
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input
              placeholder="SKU Code"
              aria-label="Edit item SKU code"
              value={editForm.skuCode}
              onChange={(e) => setEditForm({ ...editForm, skuCode: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
            <input
              required
              placeholder="Item Description *"
              aria-label="Edit item description"
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className="sm:col-span-2 px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              required
              placeholder="Default UOM *"
              aria-label="Edit item UOM"
              value={editForm.defaultUom}
              onChange={(e) => setEditForm({ ...editForm, defaultUom: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md"
            />
            <input
              placeholder="HSN / SAC Code"
              aria-label="Edit item HSN or SAC code"
              value={editForm.hsnSacCode}
              onChange={(e) => setEditForm({ ...editForm, hsnSacCode: e.target.value })}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingItemId(null)}
              className="px-3 py-1.5 text-xs text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md disabled:opacity-50"
            >
              {savingEdit ? 'Saving...' : 'Update Item'}
            </button>
          </div>
        </form>
      )}

      <div className="relative w-full sm:w-80">
        <Search className="w-4 h-4 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search SKU, item name, HSN..."
          className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg"
        />
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                <th className="py-2.5 px-4">SKU</th>
                <th className="py-2.5 px-4">Item Description</th>
                <th className="py-2.5 px-4">HSN / SAC</th>
                <th className="py-2.5 px-4">Last Supplier</th>
                <th className="py-2.5 px-4 text-right">Last Awarded Landed</th>
                <th className="py-2.5 px-4">Last Awarded Date</th>
                <th className="py-2.5 px-4 text-right">Trend</th>
                {canMutate && (onUpdateItem || onDeleteItem) && (
                  <th className="py-2.5 px-4 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={canMutate && (onUpdateItem || onDeleteItem) ? 8 : 7}
                    className="py-8 px-4 text-center text-xs text-[#475569]"
                  >
                    {items.length === 0
                      ? 'No item price history yet. Click Add Item or approve an RFQ award to populate Item Price Memory.'
                      : 'No catalog items match your search query.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const supName =
                    suppliers.find((s) => s.id === item.lastSupplierId)?.name || '—';
                  const prev = item.priceHistory[1]?.unitLandedPrice;
                  const curr = item.lastAwardedUnitPrice;
                  const deltaPct = prev && curr ? ((curr - prev) / prev) * 100 : null;
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F4C81]">
                        {item.skuCode || '—'}
                      </td>
                      <td className="py-3 px-4 font-medium text-sm text-[#0F172A]">
                        {item.name}
                        <span className="text-xs font-normal text-[#475569] ml-2">
                          ({item.defaultUom})
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#475569]">
                        {item.hsnSacCode || '—'}
                      </td>
                      <td className="py-3 px-4 text-[#0F172A]">{supName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A]">
                        {curr !== null
                          ? formatMoney(curr, item.lastAwardedCurrency || 'INR')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#475569]">
                        {formatDateShort(item.lastAwardedAt)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {deltaPct === null ? (
                          <span className="text-[#475569]">Baseline</span>
                        ) : deltaPct > 0 ? (
                          <span className="text-[#DC2626] inline-flex items-center gap-1">
                            <TrendingUp className="w-3.5 h-3.5" />+{deltaPct.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-[#059669] inline-flex items-center gap-1">
                            <TrendingDown className="w-3.5 h-3.5" />
                            {deltaPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      {canMutate && (onUpdateItem || onDeleteItem) && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onUpdateItem && (
                              <button
                                type="button"
                                onClick={() => startEditing(item)}
                                className="px-2 py-1 text-xs font-medium text-[#0F4C81] border border-[#E2E8F0] rounded hover:bg-white inline-flex items-center gap-1"
                                aria-label={`Edit ${item.name}`}
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                            {onDeleteItem && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(item);
                                }}
                                className="px-2 py-1 text-xs font-medium text-[#DC2626] border border-[#FECACA] rounded hover:bg-[#FEF2F2] inline-flex items-center gap-1"
                                aria-label={`Delete ${item.name}`}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name || 'Catalog Item'}?`}
        description="Permanently removes this item from the catalog. Items linked to RFQ lines or historical award prices cannot be deleted."
        confirmLabel="Delete Item"
        tone="danger"
        busy={deleting}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      />
    </div>
  );
}

const AUDIT_ENTITY_TYPES: Array<{ value: string; label: string }> = [
  { value: '', label: 'All Entity Types' },
  { value: 'rfq', label: 'RFQ' },
  { value: 'quotation', label: 'Quotation' },
  { value: 'quotation_line', label: 'Quotation Line' },
  { value: 'award', label: 'Award' },
  { value: 'supplier', label: 'Supplier' },
  { value: 'catalog_item', label: 'Catalog Item' },
  { value: 'settings', label: 'Settings' },
  { value: 'auth', label: 'Auth' },
  { value: 'membership', label: 'Membership' },
  { value: 'document', label: 'Document' },
];

export function ReportsView({
  awards,
  rfqs,
  auditLogs,
  onOpenRfq,
  demoMode = false,
  demoSessionId = null,
  onApiJson,
  refreshKey = '',
}: {
  awards: AwardDecision[];
  rfqs: Rfq[];
  auditLogs: AuditLogEntry[];
  onOpenRfq: (rfqId: string) => void;
  demoMode?: boolean;
  demoSessionId?: string | null;
  onApiJson?: <T>(url: string, options?: RequestInit) => Promise<T>;
  refreshKey?: string;
}) {
  const PAGE_SIZE = 25;
  const [entries, setEntries] = useState<AuditLogEntry[]>(auditLogs);
  const [totalMatching, setTotalMatching] = useState<number>(auditLogs.length);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [entityType, setEntityType] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [loadingAudit, setLoadingAudit] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== searchInput.trim()) {
          setCursorStack([]);
          setCurrentCursor(null);
        }
        return searchInput.trim();
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!onApiJson) {
      setEntries(auditLogs);
      setTotalMatching(auditLogs.length);
      setNextCursor(null);
      setHasMore(false);
    }
  }, [auditLogs, onApiJson]);

  const apiBase = demoMode ? '/api/demo-workspace' : '/api';

  const fetchAuditPage = useCallback(async () => {
    if (!onApiJson) return;
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_SIZE));
      if (currentCursor) params.set('cursor', currentCursor);
      if (entityType) params.set('entityType', entityType);
      if (debouncedQuery) params.set('q', debouncedQuery);
      const data = await onApiJson<AuditLogPageResponse>(
        `${apiBase}/audit-logs?${params.toString()}`
      );
      setEntries(data.entries);
      setNextCursor(data.nextCursor);
      setHasMore(data.hasMore);
      setTotalMatching(data.totalMatching);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to load audit log.');
    } finally {
      setLoadingAudit(false);
    }
  }, [apiBase, currentCursor, debouncedQuery, entityType, onApiJson]);

  useEffect(() => {
    void fetchAuditPage();
  }, [fetchAuditPage, refreshKey]);

  const handleNextPage = () => {
    if (!hasMore || !nextCursor || loadingAudit) return;
    setCursorStack((prev) => [...prev, currentCursor ?? '']);
    setCurrentCursor(nextCursor);
  };

  const handlePrevPage = () => {
    if (cursorStack.length === 0 || loadingAudit) return;
    const prevStack = cursorStack.slice(0, -1);
    const prevCursor = cursorStack[cursorStack.length - 1] || null;
    setCursorStack(prevStack);
    setCurrentCursor(prevCursor);
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (exportingFormat) return;
    setExportError(null);
    try {
      setExportingFormat(format);
      const params = new URLSearchParams();
      params.set('format', format);
      if (entityType) params.set('entityType', entityType);
      if (debouncedQuery) params.set('q', debouncedQuery);
      const headers = new Headers();
      if (demoMode && demoSessionId) {
        headers.set('X-Demo-Session', demoSessionId);
      }
      const res = await fetch(`${apiBase}/audit-logs/export?${params.toString()}`, {
        credentials: 'include',
        headers,
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `norus-audit-log.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export audit log.');
    } finally {
      setExportingFormat(null);
    }
  };

  const pageOffset = cursorStack.length * PAGE_SIZE;
  const rangeStart = entries.length === 0 ? 0 : pageOffset + 1;
  const rangeEnd = pageOffset + entries.length;

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-[#E2E8F0]">
        <div className="text-xs text-[#475569]">Workspace / CS Archive & Audit</div>
        <h1 className="font-display text-2xl font-bold text-[#0F172A] mt-1">
          Comparative Statements & Audit Trail
        </h1>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0]">
          <h2 className="font-display text-sm font-semibold text-[#0F172A]">
            Award Decisions ({awards.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569]">
                <th className="py-2.5 px-4">RFQ #</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Recommended By</th>
                <th className="py-2.5 px-4">Approved By</th>
                <th className="py-2.5 px-4 text-right">Total Landed</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {awards.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-xs text-[#475569]">
                    No award decisions submitted yet. Verify supplier quotes and submit an award recommendation from an RFQ&apos;s Compare Matrix.
                  </td>
                </tr>
              ) : (
                awards.map((a) => {
                  const rfq = rfqs.find((r) => r.id === a.rfqId);
                  return (
                    <tr
                      key={a.id}
                      tabIndex={0}
                      onClick={() => onOpenRfq(a.rfqId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenRfq(a.rfqId);
                        }
                      }}
                      className="hover:bg-[#F8FAFC] focus:outline-none focus-visible:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F4C81] cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F4C81]">
                        {rfq?.rfqNumber || a.rfqId}
                      </td>
                      <td className="py-3 px-4">{a.isSplitAward ? 'Split Award' : 'Full Package'}</td>
                      <td className="py-3 px-4">{a.recommendedBy}</td>
                      <td className="py-3 px-4">{a.approvedBy || 'Pending'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatMoney(a.totalAwardedLanded, rfq?.currency || 'INR')}
                      </td>
                      <td className="py-3 px-4 font-semibold uppercase">{a.approvalStatus}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#475569]" />
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              Immutable Extraction & Approval Audit Log
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by entity type"
              value={entityType}
              onChange={(e) => {
                setCursorStack([]);
                setCurrentCursor(null);
                setEntityType(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md"
            >
              {AUDIT_ENTITY_TYPES.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#475569] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search audit log"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search action, actor, detail..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md w-56"
              />
            </div>

            {onApiJson && (
              <>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('csv')}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-md hover:bg-[#F8FAFC] disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-[#0F4C81]" />
                  <span>{exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('json')}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-md hover:bg-[#F8FAFC] disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-[#0F4C81]" />
                  <span>{exportingFormat === 'json' ? 'Exporting...' : 'Export JSON'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {exportError && (
          <div
            role="alert"
            className="px-5 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] text-[#DC2626] text-xs"
          >
            {exportError}
          </div>
        )}

        {auditError ? (
          <div
            role="alert"
            className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#DC2626] bg-[#FEF2F2]"
          >
            <span>{auditError}</span>
            <button
              type="button"
              onClick={() => void fetchAuditPage()}
              className="px-3 py-1.5 bg-white border border-[#FECACA] rounded-md font-medium inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : loadingAudit && entries.length === 0 ? (
          <div className="p-5 space-y-2" data-testid="audit-log-loading">
            <div className="h-4 bg-slate-100 rounded animate-pulse" />
            <div className="h-4 bg-slate-100 rounded animate-pulse" />
            <div className="h-4 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : entries.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#475569]">
            {entityType || debouncedQuery
              ? 'No audit events match the active filters.'
              : 'No extraction or approval events logged yet.'}
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {entries.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-[#0F4C81] mr-2">{log.action}</span>
                  <span className="font-mono text-[11px] text-[#475569] mr-2 uppercase">
                    [{log.entityType}]
                  </span>
                  <span className="text-[#0F172A] break-words">{log.detail}</span>
                </div>
                <div className="text-[#475569] font-mono shrink-0">
                  {log.actorName} ({log.actorRole}) · {formatUtcDateTime(log.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="px-5 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#475569]">
          <div className="font-mono tabular-nums">
            Showing {rangeStart}–{rangeEnd} of {totalMatching} events
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cursorStack.length === 0 || loadingAudit}
              onClick={handlePrevPage}
              className="px-3 py-1 bg-white border border-[#E2E8F0] rounded text-[#0F172A] font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!hasMore || !nextCursor || loadingAudit}
              onClick={handleNextPage}
              className="px-3 py-1 bg-white border border-[#E2E8F0] rounded text-[#0F172A] font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  onSaveSettings,
  demoMode = false,
}: {
  settings: OrganizationSettings;
  onSaveSettings: (patch: Partial<OrganizationSettings>) => Promise<void>;
  demoMode?: boolean;
}) {
  const [name, setName] = useState(settings.name);
  const [currency, setCurrency] = useState(settings.defaultCurrency);
  const [taxRegime, setTaxRegime] = useState<TaxRegime>(settings.taxRegime);
  const [itc, setItc] = useState(settings.defaultTaxCreditable);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(settings.name);
    setCurrency(settings.defaultCurrency);
    setTaxRegime(settings.taxRegime);
    setItc(settings.defaultTaxCreditable);
  }, [settings]);

  const canEditSettings =
    settings.activeUserRole === 'owner' || settings.activeUserRole === 'admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !canEditSettings) return;
    setError(null);
    try {
      setSaving(true);
      await onSaveSettings({
        name,
        defaultCurrency: currency,
        taxRegime,
        defaultTaxCreditable: itc,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="pb-4 border-b border-[#E2E8F0]">
        <div className="text-xs text-[#475569]">Workspace / Settings</div>
        <h1 className="font-display text-2xl font-bold text-[#0F172A] mt-1">
          Organization & Normalization Defaults
        </h1>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4 text-sm"
      >
        <div>
          <label className="block text-xs font-medium text-[#475569] mb-1">
            Organization Name
          </label>
          <input
            type="text"
            disabled={!canEditSettings}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md disabled:bg-[#F8FAFC]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">
              Default Currency
            </label>
            <select
              disabled={!canEditSettings}
              value={currency}
              onChange={(e) =>
                setCurrency(e.target.value as OrganizationSettings['defaultCurrency'])
              }
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md bg-white disabled:bg-[#F8FAFC]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="GBP">GBP (£)</option>
              <option value="EUR">EUR (€)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">
              Tax Regime
            </label>
            <select
              disabled={!canEditSettings}
              value={taxRegime}
              onChange={(e) => setTaxRegime(e.target.value as TaxRegime)}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md bg-white disabled:bg-[#F8FAFC]"
            >
              <option value="INDIA_GST">India GST (CGST+SGST / IGST)</option>
              <option value="UK_VAT">UK / EU VAT</option>
              <option value="US_TAX">US Sales Tax</option>
              <option value="NONE">Tax Exempt</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-[#0F172A] cursor-pointer">
          <input
            type="checkbox"
            disabled={!canEditSettings}
            checked={itc}
            onChange={(e) => setItc(e.target.checked)}
            className="rounded border-[#CBD5E1]"
          />
          <span>
            Input Tax Credit (ITC) / VAT Reclaim Eligible by default (excludes creditable GST/VAT from Net Landed Cost)
          </span>
        </label>

        <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#475569]">
          {demoMode ? (
            <>
              <strong>Demo Workspace Mode:</strong> Changes apply only to your isolated synthetic sample session and do not affect any real organization records.
            </>
          ) : (
            <>
              <strong>Authenticated Membership Role:</strong>{' '}
              <span className="font-mono font-semibold text-[#0F4C81]">
                {settings.activeUserRole.toUpperCase()}
              </span>
              . Only Organization Owners and Admins can modify organization normalization defaults or manage team roles under Team & Organizations.
            </>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-md"
          >
            {error}
          </div>
        )}

        <div className="pt-2 flex items-center gap-3">
          <button
            type="submit"
            disabled={saving || !canEditSettings}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-lg hover:bg-[#0A365C] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          {saved && <span className="text-xs font-medium text-[#059669]">Saved</span>}
        </div>
      </form>
    </div>
  );
}
