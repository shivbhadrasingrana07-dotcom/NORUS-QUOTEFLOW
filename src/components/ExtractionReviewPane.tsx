import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mail,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Quotation, QuotationLine, Rfq, Supplier } from '../types.ts';
import { formatMoney } from '../lib/format.ts';
import {
  getConvertedQuotedQuantity,
  getQuantityTolerance,
  isLineQuantitySufficient,
} from '../lib/ranking.ts';
import { resolveQuotationDisplayStatus } from '../lib/quotationStatus.ts';
import { QuotationStatusBadge, QuotationStatusIcon } from './QuotationStatusBadge.tsx';

interface ExtractionReviewPaneProps {
  rfq: Rfq;
  quotes: Quotation[];
  suppliers: Supplier[];
  selectedQuoteId: string | null;
  lockedQuoteIds?: Set<string>;
  onSelectQuote: (id: string) => void;
  onUpdateHeader: (quoteId: string, patch: Partial<Quotation>) => Promise<void>;
  onUpdateLine: (quoteId: string, lineId: string, patch: Partial<QuotationLine>) => Promise<void>;
  onVerifyQuote: (quoteId: string) => Promise<void>;
  onGoToCompare: () => void;
  demoMode?: boolean;
  demoSessionId?: string | null;
}

function colIndexToLetter(index: number): string {
  let letter = '';
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

interface LineDraft {
  quotedQty: string;
  quotedUnitRate: string;
  uomConversionFactor: string;
  taxRatePct: string;
  lineTotalQuoted: string;
}

export function ExtractionReviewPane({
  rfq,
  quotes,
  suppliers,
  selectedQuoteId,
  lockedQuoteIds,
  onSelectQuote,
  onUpdateHeader,
  onUpdateLine,
  onVerifyQuote,
  onGoToCompare,
  demoMode = false,
  demoSessionId = null,
}: ExtractionReviewPaneProps) {
  const activeQuote = quotes.find((q) => q.id === selectedQuoteId) || quotes[0] || null;
  const isQuoteLocked = Boolean(activeQuote && lockedQuoteIds?.has(activeQuote.id));
  const [focusedLineId, setFocusedLineId] = useState<string | null>(null);
  const [focusedHeaderField, setFocusedHeaderField] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [signedDocUrl, setSignedDocUrl] = useState<string | null>(null);
  const [downloadingDoc, setDownloadingDoc] = useState(false);

  // Buffered header state to prevent per-keystroke API races
  const [headerDraft, setHeaderDraft] = useState({
    freightCharges: '0',
    packingForwarding: '0',
    globalDiscount: '0',
    leadTimeDays: '',
    paymentTerms: '',
    exchangeRateToRfq: '1',
  });

  // Buffered line drafts keyed by lineId
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraft>>({});

  useEffect(() => {
    if (!activeQuote) return;
    setHeaderDraft({
      freightCharges: String(activeQuote.freightCharges),
      packingForwarding: String(activeQuote.packingForwarding),
      globalDiscount: String(activeQuote.globalDiscount),
      leadTimeDays: activeQuote.leadTimeDays !== null ? String(activeQuote.leadTimeDays) : '',
      paymentTerms: activeQuote.paymentTerms ?? '',
      exchangeRateToRfq: String(activeQuote.exchangeRateToRfq),
    });

    const nextLines: Record<string, LineDraft> = {};
    for (const l of activeQuote.lines) {
      nextLines[l.id] = {
        quotedQty: l.quotedQty !== null ? String(l.quotedQty) : '',
        quotedUnitRate: l.quotedUnitRate !== null ? String(l.quotedUnitRate) : '',
        uomConversionFactor: String(l.uomConversionFactor),
        taxRatePct: String(l.taxRatePct),
        lineTotalQuoted: l.lineTotalQuoted !== null ? String(l.lineTotalQuoted) : '',
      };
    }
    setLineDrafts(nextLines);
    setErrorMsg(null);
  }, [activeQuote]);

  useEffect(() => {
    setSignedDocUrl(null);
    if (!activeQuote?.documentId || activeQuote.fileDataUrl) return;
    let active = true;
    const base = demoMode ? '/api/demo-workspace/documents' : '/api/documents';
    const headers: Record<string, string> = {};
    if (demoMode && demoSessionId) {
      headers['X-Demo-Session'] = demoSessionId;
    }
    fetch(`${base}/${encodeURIComponent(activeQuote.documentId)}/signed-url`, {
      credentials: 'include',
      headers,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { url?: string };
      })
      .then((data) => {
        if (active && data?.url) {
          setSignedDocUrl(data.url);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeQuote?.id, activeQuote?.documentId, activeQuote?.fileDataUrl, demoMode, demoSessionId]);

  if (!activeQuote) {
    return (
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-10 text-center">
        <p className="text-sm text-[#475569]">
          No quotations uploaded yet for {rfq.rfqNumber}. Upload a supplier PDF, Excel, or WhatsApp image first.
        </p>
      </div>
    );
  }

  const resolvedDocumentUrl = activeQuote.fileDataUrl || signedDocUrl;

  const handleDownloadDocument = async () => {
    if (!activeQuote) return;
    const triggerAnchorDownload = (targetUrl: string) => {
      const a = document.createElement('a');
      a.href = targetUrl;
      a.download = activeQuote.documentName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    };

    if (activeQuote.fileDataUrl) {
      triggerAnchorDownload(activeQuote.fileDataUrl);
      return;
    }

    if (!activeQuote.documentId) {
      if (signedDocUrl) {
        triggerAnchorDownload(signedDocUrl);
      }
      return;
    }

    setDownloadingDoc(true);
    setErrorMsg(null);
    try {
      const base = demoMode ? '/api/demo-workspace/documents' : '/api/documents';
      const headers: Record<string, string> = {};
      if (demoMode && demoSessionId) {
        headers['X-Demo-Session'] = demoSessionId;
      }
      const res = await fetch(
        `${base}/${encodeURIComponent(activeQuote.documentId)}/signed-url?disposition=attachment`,
        {
          credentials: 'include',
          headers,
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { url?: string };
        if (data?.url) {
          triggerAnchorDownload(data.url);
          return;
        }
      }
      if (signedDocUrl) {
        triggerAnchorDownload(signedDocUrl);
      } else {
        setErrorMsg('Unable to generate a signed download link for this document.');
      }
    } catch {
      if (signedDocUrl) {
        triggerAnchorDownload(signedDocUrl);
      } else {
        setErrorMsg('Unable to download source quotation document.');
      }
    } finally {
      setDownloadingDoc(false);
    }
  };

  const supplier = suppliers.find((s) => s.id === activeQuote.supplierId);
  const unresolvedMathCount = activeQuote.lines.filter((l) => !l.mathValid).length;
  const focusedLine = activeQuote.lines.find((l) => l.id === focusedLineId) || null;

  const isCellHighlighted = (sheetName: string, rowIdx: number, colIdx: number) => {
    const coord = `${colIndexToLetter(colIdx)}${rowIdx + 1}`;
    if (focusedLine?.sourceTrace.sheet === sheetName && focusedLine.sourceTrace.cell) {
      const ref = focusedLine.sourceTrace.cell;
      if (ref.includes(':')) {
        const [start, end] = ref.split(':');
        const startRow = parseInt(start.replace(/[^0-9]/g, ''), 10);
        const endRow = parseInt(end.replace(/[^0-9]/g, ''), 10);
        const startCol = start.replace(/[0-9]/g, '');
        const endCol = end.replace(/[0-9]/g, '');
        const curCol = colIndexToLetter(colIdx);
        return (
          rowIdx + 1 >= startRow &&
          rowIdx + 1 <= endRow &&
          curCol >= startCol &&
          curCol <= endCol
        );
      }
      return ref === coord;
    }
    if (focusedHeaderField && activeQuote.headerTraces[focusedHeaderField]) {
      const tr = activeQuote.headerTraces[focusedHeaderField];
      return tr.sheet === sheetName && tr.cell === coord;
    }
    return false;
  };

  const handleVerify = async () => {
    setErrorMsg(null);
    try {
      setSavingId('verify');
      await onVerifyQuote(activeQuote.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveLinePatch = async (lineId: string, patch: Partial<QuotationLine>) => {
    setErrorMsg(null);
    try {
      setSavingId(lineId);
      await onUpdateLine(activeQuote.id, lineId, patch);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update line');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveHeaderPatch = async (patch: Partial<Quotation>) => {
    setErrorMsg(null);
    try {
      setSavingId('header');
      await onUpdateHeader(activeQuote.id, patch);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update header');
    } finally {
      setSavingId(null);
    }
  };

  const commitHeaderBlur = () => {
    const freight = Number(headerDraft.freightCharges);
    const pf = Number(headerDraft.packingForwarding);
    const disc = Number(headerDraft.globalDiscount);
    const fx = Number(headerDraft.exchangeRateToRfq);
    const lead = headerDraft.leadTimeDays.trim() === '' ? null : Number(headerDraft.leadTimeDays);

    if (
      !Number.isFinite(freight) ||
      freight < 0 ||
      !Number.isFinite(pf) ||
      pf < 0 ||
      !Number.isFinite(disc) ||
      disc < 0 ||
      !Number.isFinite(fx) ||
      fx <= 0
    ) {
      setErrorMsg('Commercial overheads must be >= 0 and exchange rate must be > 0.');
      return;
    }

    const changed =
      freight !== activeQuote.freightCharges ||
      pf !== activeQuote.packingForwarding ||
      disc !== activeQuote.globalDiscount ||
      fx !== activeQuote.exchangeRateToRfq ||
      lead !== activeQuote.leadTimeDays ||
      headerDraft.paymentTerms !== (activeQuote.paymentTerms ?? '');

    if (!changed) return;

    handleSaveHeaderPatch({
      freightCharges: freight,
      packingForwarding: pf,
      globalDiscount: disc,
      exchangeRateToRfq: fx,
      leadTimeDays: lead,
      paymentTerms: headerDraft.paymentTerms,
      missingFreightWarning: freight > 0 ? false : activeQuote.missingFreightWarning,
    });
  };

  const commitLineNumericBlur = (line: QuotationLine) => {
    const draft = lineDrafts[line.id];
    if (!draft) return;

    const quotedQty = draft.quotedQty.trim() === '' ? null : Number(draft.quotedQty);
    const quotedUnitRate = draft.quotedUnitRate.trim() === '' ? null : Number(draft.quotedUnitRate);
    const uomConversionFactor = Number(draft.uomConversionFactor);
    const taxRatePct = Number(draft.taxRatePct);
    const lineTotalQuoted = draft.lineTotalQuoted.trim() === '' ? null : Number(draft.lineTotalQuoted);

    if (
      (quotedQty !== null && (!Number.isFinite(quotedQty) || quotedQty <= 0)) ||
      (quotedUnitRate !== null && (!Number.isFinite(quotedUnitRate) || quotedUnitRate < 0)) ||
      !Number.isFinite(uomConversionFactor) ||
      uomConversionFactor <= 0 ||
      !Number.isFinite(taxRatePct) ||
      taxRatePct < 0 ||
      taxRatePct > 100
    ) {
      setErrorMsg('Check line numeric fields: Qty > 0, Rate >= 0, UOM Factor > 0, Tax 0-100%.');
      return;
    }

    const changed =
      quotedQty !== line.quotedQty ||
      quotedUnitRate !== line.quotedUnitRate ||
      uomConversionFactor !== line.uomConversionFactor ||
      taxRatePct !== line.taxRatePct ||
      lineTotalQuoted !== line.lineTotalQuoted;

    if (!changed) return;

    handleSaveLinePatch(line.id, {
      quotedQty,
      quotedUnitRate,
      uomConversionFactor,
      taxRatePct,
      lineTotalQuoted,
    });
  };

  const commitOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  const isHeaderDirty =
    Number(headerDraft.freightCharges) !== activeQuote.freightCharges ||
    Number(headerDraft.packingForwarding) !== activeQuote.packingForwarding ||
    Number(headerDraft.globalDiscount) !== activeQuote.globalDiscount ||
    Number(headerDraft.exchangeRateToRfq) !== activeQuote.exchangeRateToRfq ||
    (headerDraft.leadTimeDays.trim() === '' ? null : Number(headerDraft.leadTimeDays)) !==
      activeQuote.leadTimeDays ||
    headerDraft.paymentTerms !== (activeQuote.paymentTerms ?? '');

  const isLineDraftDirty = (line: QuotationLine) => {
    const draft = lineDrafts[line.id];
    if (!draft) return false;
    const quotedQty = draft.quotedQty.trim() === '' ? null : Number(draft.quotedQty);
    const quotedUnitRate =
      draft.quotedUnitRate.trim() === '' ? null : Number(draft.quotedUnitRate);
    const uomConversionFactor = Number(draft.uomConversionFactor);
    const taxRatePct = Number(draft.taxRatePct);
    const lineTotalQuoted =
      draft.lineTotalQuoted.trim() === '' ? null : Number(draft.lineTotalQuoted);
    return (
      quotedQty !== line.quotedQty ||
      quotedUnitRate !== line.quotedUnitRate ||
      uomConversionFactor !== line.uomConversionFactor ||
      taxRatePct !== line.taxRatePct ||
      lineTotalQuoted !== line.lineTotalQuoted
    );
  };

  const handleJumpToFirstMismatch = () => {
    const firstBad = activeQuote.lines.find((l) => !l.mathValid);
    if (!firstBad) return;
    setFocusedLineId(firstBad.id);
    setFocusedHeaderField(null);
    document.getElementById(`review-line-${firstBad.id}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  };

  return (
    <div className="space-y-4">
      {/* Quote Selector & Verification Header */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {quotes.map((q) => {
            const sup = suppliers.find((s) => s.id === q.supplierId);
            const hasErr = q.lines.some((l) => !l.mathValid);
            const active = q.id === activeQuote.id;
            return (
              <button
                key={q.id}
                onClick={() => {
                  onSelectQuote(q.id);
                  setFocusedLineId(null);
                  setFocusedHeaderField(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                    : 'bg-[#F8FAFC] text-[#0F172A] border-[#E2E8F0] hover:bg-slate-100'
                }`}
              >
                <QuotationStatusIcon
                  status={resolveQuotationDisplayStatus({
                    parseStatus: q.parseStatus,
                    isVerified: q.isVerified,
                    mathErrorCount: hasErr ? 1 : 0,
                    verifying: savingId === 'verify' && q.id === activeQuote.id,
                  })}
                  toneClassName={
                    active
                      ? q.isVerified
                        ? 'text-emerald-200'
                        : hasErr
                        ? 'text-red-200'
                        : 'text-white/85'
                      : undefined
                  }
                />
                <span>{sup?.name.split(' ').slice(0, 2).join(' ') || 'Supplier'}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-xs text-[#475569] font-mono tabular-nums">
            Landed: <span className="font-semibold text-[#0F172A]">{formatMoney(activeQuote.totalLandedCost, rfq.currency)}</span>
          </div>
          <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
          <QuotationStatusBadge
            status={resolveQuotationDisplayStatus({
              parseStatus: activeQuote.parseStatus,
              isVerified: activeQuote.isVerified,
              mathErrorCount: unresolvedMathCount,
              verifying: savingId === 'verify',
            })}
            mathErrorCount={unresolvedMathCount}
            liveRegion
          />
          {activeQuote.isVerified ? (
            <button
              onClick={onGoToCompare}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#059669] rounded-md hover:bg-emerald-700 whitespace-nowrap flex items-center gap-1.5 transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Verified — Open Matrix</span>
            </button>
          ) : (
            <button
              onClick={handleVerify}
              disabled={savingId === 'verify' || unresolvedMathCount > 0 || isQuoteLocked}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0A365C] disabled:opacity-50 whitespace-nowrap flex items-center gap-1.5 transition-colors"
              title={
                isQuoteLocked
                  ? 'Withdraw pending award or use an unlocked quote before re-verifying'
                  : unresolvedMathCount > 0
                  ? 'Resolve arithmetic mismatch before verifying'
                  : 'Confirm extracted figures and mark verified'
              }
            >
              {savingId === 'verify' ? (
                <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{savingId === 'verify' ? 'Verifying...' : 'Mark Quote Verified'}</span>
            </button>
          )}
        </div>
      </div>

      {isQuoteLocked && (
        <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-xs rounded-md flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
          <span>
            This quotation is locked because it is referenced by a pending or approved award decision. Withdraw any pending recommendation in the Approval &amp; Export tab before modifying extracted figures.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-md flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {unresolvedMathCount > 0 && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs rounded-md flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Arithmetic Verification Gate:</strong> {unresolvedMathCount} line item(s) have a mismatch between printed total and <span className="font-mono">Qty × Rate</span>. Review and correct before verifying.
            </span>
          </div>
          <button
            type="button"
            onClick={handleJumpToFirstMismatch}
            className="px-2.5 py-1 text-xs font-medium bg-white border border-[#FECACA] text-[#DC2626] rounded hover:bg-red-50 shrink-0"
          >
            Jump to Mismatch
          </button>
        </div>
      )}

      {/* Split Pane: Left 60% Source Viewer / Right 40% Structured Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE */}
        <div className="xl:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A] min-w-0">
              {activeQuote.documentKind === 'excel' ? (
                <FileSpreadsheet className="w-4 h-4 text-[#059669] shrink-0" />
              ) : activeQuote.documentKind === 'image' ? (
                <ImageIcon className="w-4 h-4 text-[#0F4C81] shrink-0" />
              ) : activeQuote.documentKind === 'email' ? (
                <Mail className="w-4 h-4 text-[#0F4C81] shrink-0" />
              ) : (
                <FileText className="w-4 h-4 text-[#0F4C81] shrink-0" />
              )}
              <span className="truncate font-mono">{activeQuote.documentName}</span>
              <span className="text-[#475569] shrink-0">· {activeQuote.quoteReference}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {resolvedDocumentUrl && (
                <button
                  type="button"
                  onClick={() => void handleDownloadDocument()}
                  disabled={downloadingDoc}
                  className="px-2 py-1 text-[11px] font-medium text-[#0F4C81] hover:bg-white rounded border border-transparent hover:border-[#E2E8F0] inline-flex items-center gap-1 mr-1 disabled:opacity-50"
                  title="Download source quotation document"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingDoc ? 'Preparing...' : 'Download'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(75, z - 15))}
                className="p-1 text-[#475569] hover:bg-white rounded border border-transparent hover:border-[#E2E8F0]"
                title="Zoom out"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] text-[#475569] w-10 text-center">{zoom}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(145, z + 15))}
                className="p-1 text-[#475569] hover:bg-white rounded border border-transparent hover:border-[#E2E8F0]"
                title="Zoom in"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-4 bg-slate-100 min-h-[540px] max-h-[720px] overflow-auto">
            {activeQuote.sheetPreview && activeQuote.sheetPreview.length > 0 ? (
              <div
                style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top left' }}
                className="space-y-4"
              >
                {activeQuote.sheetPreview.map((sheet) => (
                  <div key={sheet.sheetName} className="bg-white border border-[#CBD5E1] rounded overflow-hidden">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-[#E2E8F0] text-xs font-mono font-semibold text-[#0F172A]">
                      Sheet: {sheet.sheetName}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs font-mono">
                        <thead>
                          <tr className="bg-slate-100 text-[#475569]">
                            <th className="w-8 py-1 px-2 border border-[#E2E8F0] text-center">#</th>
                            {(sheet.rows[0] || []).map((_, cIdx) => (
                              <th key={cIdx} className="py-1 px-2 border border-[#E2E8F0] text-center">
                                {colIndexToLetter(cIdx)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sheet.rows.map((row, rIdx) => (
                            <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-50 font-semibold' : ''}>
                              <td className="py-1.5 px-2 border border-[#E2E8F0] bg-slate-50 text-[#475569] text-center">
                                {rIdx + 1}
                              </td>
                              {row.map((cell, cIdx) => {
                                const highlighted = isCellHighlighted(sheet.sheetName, rIdx, cIdx);
                                return (
                                  <td
                                    key={cIdx}
                                    className={`py-1.5 px-2 border border-[#E2E8F0] whitespace-nowrap ${
                                      highlighted
                                        ? 'bg-[#FFFBEB] ring-2 ring-inset ring-[#D97706] font-semibold text-[#0F172A]'
                                        : 'text-[#0F172A]'
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            ) : resolvedDocumentUrl && activeQuote.documentKind === 'image' ? (
              <div
                className="relative inline-block bg-white shadow-sm border border-[#CBD5E1]"
                style={{ width: `${zoom}%` }}
              >
                <img
                  src={resolvedDocumentUrl}
                  alt={activeQuote.documentName}
                  className="w-full h-auto block"
                />
                {activeQuote.lines.map((line) => {
                  const bbox = line.sourceTrace.bbox;
                  if (!bbox) return null;
                  const isFocused = line.id === focusedLineId;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => setFocusedLineId(line.id)}
                      style={{
                        left: `${bbox[0]}%`,
                        top: `${bbox[1]}%`,
                        width: `${Math.max(5, bbox[2] - bbox[0])}%`,
                        height: `${Math.max(3, bbox[3] - bbox[1])}%`,
                      }}
                      className={`absolute transition-all border-2 rounded-sm ${
                        isFocused
                          ? 'border-[#0F4C81] bg-[#0F4C81]/20 z-20'
                          : !line.mathValid
                          ? 'border-[#DC2626] bg-[#DC2626]/10'
                          : 'border-[#D97706]/60 bg-[#D97706]/5 hover:bg-[#0F4C81]/15'
                      }`}
                      title={line.sourceTrace.snippet}
                    />
                  );
                })}
              </div>
            ) : resolvedDocumentUrl && activeQuote.documentKind === 'pdf' ? (
              <div className="space-y-2">
                <iframe
                  src={resolvedDocumentUrl}
                  title={activeQuote.documentName}
                  className="w-full h-[640px] bg-white border border-[#CBD5E1] rounded"
                />
                <div className="flex items-center justify-between text-[11px] text-[#475569] px-1">
                  <span>Source PDF signed preview ({activeQuote.documentName})</span>
                  <button
                    type="button"
                    onClick={() => void handleDownloadDocument()}
                    disabled={downloadingDoc}
                    className="inline-flex items-center gap-1 font-medium text-[#0F4C81] hover:underline disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    <span>{downloadingDoc ? 'Preparing PDF...' : 'Download PDF directly'}</span>
                  </button>
                </div>
              </div>
            ) : activeQuote.rawEmailText ? (
              <div className="bg-white border border-[#CBD5E1] rounded p-5 font-mono text-xs leading-relaxed text-[#0F172A] whitespace-pre-wrap">
                {activeQuote.rawEmailText}
              </div>
            ) : (
              <div
                style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'top left' }}
                className={`relative bg-white border border-[#CBD5E1] shadow-sm p-6 mx-auto max-w-[680px] ${
                  activeQuote.documentKind === 'image' ? 'rotate-[-0.6deg] bg-[#FFFDF9]' : ''
                }`}
              >
                <div className="flex items-start justify-between border-b-2 border-[#0F172A] pb-3 mb-4">
                  <div>
                    <div className="font-display text-base font-bold text-[#0F172A]">
                      {supplier?.name}
                    </div>
                    <div className="text-[11px] text-[#475569] font-mono">
                      GSTIN: {supplier?.taxId} · {supplier?.city}
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono">
                    <div className="font-bold text-[#0F172A]">QUOTATION</div>
                    <div>Ref: {activeQuote.quoteReference}</div>
                    <div>Date: {activeQuote.quoteDate}</div>
                  </div>
                </div>

                <div className="text-[11px] text-[#475569] mb-3">
                  To: {rfq.deliveryLocation} · Ref: {rfq.rfqNumber} ({rfq.title})
                </div>

                <table className="w-full border-collapse text-[11px] font-mono mb-4">
                  <thead>
                    <tr className="bg-slate-100 border-y border-[#CBD5E1] text-[#0F172A]">
                      <th className="py-1.5 px-1.5 text-left">#</th>
                      <th className="py-1.5 px-1.5 text-left">Description</th>
                      <th className="py-1.5 px-1.5 text-right">Qty / UOM</th>
                      <th className="py-1.5 px-1.5 text-right">Rate</th>
                      <th className="py-1.5 px-1.5 text-right">GST</th>
                      <th className="py-1.5 px-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeQuote.lines.map((line) => {
                      const isFocused = line.id === focusedLineId;
                      return (
                        <tr
                          key={line.id}
                          onClick={() => setFocusedLineId(line.id)}
                          className={`cursor-pointer border-b border-slate-200 transition-colors ${
                            isFocused
                              ? 'bg-[#0F4C81]/15 ring-2 ring-[#0F4C81]'
                              : !line.mathValid
                              ? 'bg-[#FEF2F2] ring-1 ring-[#DC2626]'
                              : line.confidenceScore < 0.85
                              ? 'bg-[#FFFBEB]'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-1.5">{line.vendorLineNo}</td>
                          <td className="py-2 px-1.5 font-sans text-[#0F172A]">
                            {line.rawDescription}
                          </td>
                          <td className="py-2 px-1.5 text-right whitespace-nowrap">
                            {line.quotedQty ?? '—'} {line.quotedUom ?? ''}
                          </td>
                          <td className="py-2 px-1.5 text-right">
                            {line.quotedUnitRate !== null ? line.quotedUnitRate.toFixed(2) : '—'}
                          </td>
                          <td className="py-2 px-1.5 text-right">{line.taxRatePct}%</td>
                          <td className="py-2 px-1.5 text-right font-semibold">
                            {line.lineTotalQuoted !== null ? line.lineTotalQuoted.toFixed(2) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[#CBD5E1] text-[11px] font-mono">
                  <div
                    onClick={() => setFocusedHeaderField('paymentTerms')}
                    className={`p-2 rounded cursor-pointer ${
                      focusedHeaderField === 'paymentTerms'
                        ? 'bg-[#0F4C81]/15 ring-2 ring-[#0F4C81]'
                        : 'bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold text-[#0F172A]">Commercial Terms</div>
                    <div className="text-[#475569] mt-0.5">
                      Payment: {activeQuote.paymentTerms || 'Not stated'}
                    </div>
                    <div className="text-[#475569]">
                      Delivery: {activeQuote.leadTimeDays !== null ? `${activeQuote.leadTimeDays} days` : '—'}
                    </div>
                  </div>

                  <div
                    onClick={() => setFocusedHeaderField('freightCharges')}
                    className={`p-2 rounded cursor-pointer text-right ${
                      focusedHeaderField === 'freightCharges'
                        ? 'bg-[#0F4C81]/15 ring-2 ring-[#0F4C81]'
                        : 'bg-slate-50'
                    }`}
                  >
                    <div>
                      Freight:{' '}
                      {activeQuote.missingFreightWarning
                        ? 'Extra at Actuals'
                        : formatMoney(activeQuote.freightCharges, activeQuote.currency)}
                    </div>
                    <div>
                      P&F: {formatMoney(activeQuote.packingForwarding, activeQuote.currency)}
                    </div>
                    <div className="font-bold text-[#0F172A] mt-1">
                      Tax Mode: {activeQuote.taxIncludedInRates ? 'Incl. in Rates' : 'Extra as Applicable'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {focusedLine && (
              <div className="mt-3 p-2.5 bg-white border border-[#E2E8F0] rounded text-xs flex items-center justify-between gap-2">
                <div className="font-mono text-[#0F172A] truncate">
                  Source Trace: {focusedLine.sourceTrace.snippet}
                </div>
                <span className="font-mono text-[11px] text-[#475569] shrink-0">
                  {focusedLine.sourceTrace.sheet
                    ? `${focusedLine.sourceTrace.sheet}!${focusedLine.sourceTrace.cell}`
                    : `Page ${focusedLine.sourceTrace.page ?? 1}`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANE: Buffered Structured Header + Line Editor */}
        <fieldset
          disabled={isQuoteLocked}
          className="xl:col-span-5 space-y-4 disabled:opacity-75"
        >
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Commercial Header & Overheads
              </h3>
              <div className="flex items-center gap-2">
                {savingId === 'header' ? (
                  <span className="text-xs font-medium text-[#0F4C81]">Saving...</span>
                ) : (
                  isHeaderDirty &&
                  !isQuoteLocked && (
                    <button
                      type="button"
                      onClick={commitHeaderBlur}
                      className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#0F4C81] rounded hover:bg-[#0A365C]"
                    >
                      Save Header
                    </button>
                  )
                )}
                <span className="text-xs text-[#475569]">
                  Completeness:{' '}
                  <strong className="font-mono">{Math.round(activeQuote.completenessRatio * 100)}%</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div onClick={() => setFocusedHeaderField('freightCharges')}>
                <label className="block text-[#475569] mb-1">
                  Freight Charges ({activeQuote.currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={headerDraft.freightCharges}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, freightCharges: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[#475569] mb-1">
                  Packing & Forwarding ({activeQuote.currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={headerDraft.packingForwarding}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, packingForwarding: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[#475569] mb-1">Global Discount</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={headerDraft.globalDiscount}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, globalDiscount: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[#475569] mb-1">Lead Time (Days)</label>
                <input
                  type="number"
                  min="0"
                  value={headerDraft.leadTimeDays}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, leadTimeDays: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded font-mono tabular-nums"
                />
              </div>

              <div onClick={() => setFocusedHeaderField('paymentTerms')}>
                <label className="block text-[#475569] mb-1">Payment Terms</label>
                <input
                  type="text"
                  value={headerDraft.paymentTerms}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, paymentTerms: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded"
                />
              </div>

              <div>
                <label className="block text-[#475569] mb-1">
                  FX Rate ({activeQuote.currency} → {rfq.currency})
                </label>
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={headerDraft.exchangeRateToRfq}
                  onChange={(e) =>
                    setHeaderDraft((d) => ({ ...d, exchangeRateToRfq: e.target.value }))
                  }
                  onKeyDown={commitOnEnter}
                  onBlur={commitHeaderBlur}
                  className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0] text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={activeQuote.taxIncludedInRates}
                    onChange={(e) => handleSaveHeaderPatch({ taxIncludedInRates: e.target.checked })}
                    className="rounded border-[#CBD5E1]"
                  />
                  <span>Unit rates are GST/VAT inclusive</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={!activeQuote.missingFreightWarning}
                    onChange={(e) =>
                      handleSaveHeaderPatch({ missingFreightWarning: !e.target.checked })
                    }
                    className="rounded border-[#CBD5E1]"
                  />
                  <span>Freight &amp; commercial terms confirmed</span>
                </label>
              </div>

              {activeQuote.missingFreightWarning && (
                <span className="text-[#D97706] font-medium flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Freight To-Pay / Omitted
                </span>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Extracted Line Items ({activeQuote.lines.length})
              </h3>
              <span className="text-xs text-[#475569]">Press Enter or blur to save</span>
            </div>

            <div className="divide-y divide-[#E2E8F0] max-h-[480px] overflow-y-auto">
              {activeQuote.lines.map((line) => {
                const isFocused = line.id === focusedLineId;
                const draft = lineDrafts[line.id] || {
                  quotedQty: '',
                  quotedUnitRate: '',
                  uomConversionFactor: '1',
                  taxRatePct: '0',
                  lineTotalQuoted: '',
                };
                const mappedRfqItem = rfq.items.find((it) => it.id === line.rfqItemId);
                const convertedQty = getConvertedQuotedQuantity(line);
                const activeMappedLine =
                  Boolean(mappedRfqItem) &&
                  line.matchStatus !== 'not_quoted' &&
                  line.matchStatus !== 'unmapped';
                const qtyCheck = mappedRfqItem
                  ? isLineQuantitySufficient(line, mappedRfqItem)
                  : null;
                const isShortQty = Boolean(
                  activeMappedLine && qtyCheck && !qtyCheck.ok && convertedQty !== null
                );
                const isExcessQty = Boolean(
                  activeMappedLine &&
                    mappedRfqItem &&
                    qtyCheck?.ok &&
                    convertedQty !== null &&
                    convertedQty - mappedRfqItem.quantity >
                      getQuantityTolerance(mappedRfqItem.quantity)
                );

                return (
                  <div
                    key={line.id}
                    id={`review-line-${line.id}`}
                    onClick={() => {
                      setFocusedLineId(line.id);
                      setFocusedHeaderField(null);
                    }}
                    className={`p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                      isFocused
                        ? 'bg-[#0F4C81]/5'
                        : !line.mathValid
                        ? 'bg-[#FEF2F2]/60'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0F172A] truncate">
                          {line.vendorLineNo}. {line.rawDescription}
                        </div>
                        <div className="text-[11px] text-[#475569] mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span className="font-mono">
                            Conf: {Math.round(line.confidenceScore * 100)}%
                          </span>
                          <span aria-hidden="true">·</span>
                          {!line.mathValid ? (
                            <span className="text-[#DC2626] font-semibold">Math Mismatch</span>
                          ) : line.matchStatus === 'not_quoted' ? (
                            <span className="text-[#D97706] font-medium">Not Quoted</span>
                          ) : line.matchStatus === 'alternate_spec' ? (
                            <span className="text-[#D97706] font-medium">Alternate Spec</span>
                          ) : (
                            <span className="text-[#059669] font-medium">Math Valid</span>
                          )}
                          {(isShortQty || isExcessQty) && mappedRfqItem && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  isShortQty
                                    ? 'text-[#DC2626] font-semibold'
                                    : 'text-[#D97706] font-medium'
                                }
                              >
                                {isShortQty ? 'Short Qty' : 'Excess Qty'}: {convertedQty} vs RFQ{' '}
                                {mappedRfqItem.quantity} {mappedRfqItem.uom}
                              </span>
                            </>
                          )}
                          {line.humanEdited && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#0F4C81]">Edited</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-[#475569]">Norm. Landed / Unit</div>
                        <div className="font-mono tabular-nums text-xs font-bold text-[#0F172A]">
                          {formatMoney(line.normalizedUnitLanded, rfq.currency)}
                        </div>
                      </div>
                    </div>

                    {!line.mathValid && line.mathErrorDetail && (
                      <div className="p-2 bg-[#FEF2F2] border border-[#FECACA] rounded text-[11px] text-[#DC2626] font-mono flex items-center justify-between gap-2">
                        <span>{line.mathErrorDetail}</span>
                        {line.expectedLineTotal !== null && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSaveLinePatch(line.id, {
                                lineTotalQuoted: line.expectedLineTotal,
                              });
                            }}
                            className="px-2 py-0.5 bg-[#DC2626] text-white rounded text-[11px] font-sans font-medium shrink-0"
                          >
                            Accept {line.expectedLineTotal}
                          </button>
                        )}
                      </div>
                    )}

                    <div
                      className="grid grid-cols-4 gap-2 text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="col-span-2">
                        <label className="block text-[#475569] mb-0.5">Mapped RFQ Item</label>
                        <select
                          value={line.rfqItemId || ''}
                          onChange={(e) =>
                            handleSaveLinePatch(line.id, {
                              rfqItemId: e.target.value || null,
                              matchStatus: e.target.value
                                ? line.matchStatus === 'unmapped'
                                  ? 'matched'
                                  : line.matchStatus
                                : 'unmapped',
                            })
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded bg-white"
                        >
                          <option value="">Unmapped</option>
                          {rfq.items.map((it) => (
                            <option key={it.id} value={it.id}>
                              #{it.lineNo} {it.description.slice(0, 32)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">Match Status</label>
                        <select
                          value={line.matchStatus}
                          onChange={(e) =>
                            handleSaveLinePatch(line.id, {
                              matchStatus: e.target.value as QuotationLine['matchStatus'],
                            })
                          }
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded bg-white"
                        >
                          <option value="matched">Matched</option>
                          <option value="alternate_spec">Alt Spec</option>
                          <option value="not_quoted">Not Quoted</option>
                          <option value="unmapped">Unmapped</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">UOM Factor</label>
                        <input
                          type="number"
                          min="0.0001"
                          step="any"
                          value={draft.uomConversionFactor}
                          onChange={(e) =>
                            setLineDrafts((prev) => ({
                              ...prev,
                              [line.id]: { ...draft, uomConversionFactor: e.target.value },
                            }))
                          }
                          onKeyDown={commitOnEnter}
                          onBlur={() => commitLineNumericBlur(line)}
                          title="Number of RFQ units per quoted UOM (e.g. 10 for Box of 10)"
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono tabular-nums text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">Quoted Qty</label>
                        <input
                          type="number"
                          min="0.0001"
                          step="any"
                          value={draft.quotedQty}
                          onChange={(e) =>
                            setLineDrafts((prev) => ({
                              ...prev,
                              [line.id]: { ...draft, quotedQty: e.target.value },
                            }))
                          }
                          onKeyDown={commitOnEnter}
                          onBlur={() => commitLineNumericBlur(line)}
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono tabular-nums text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">Unit Rate</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={draft.quotedUnitRate}
                          onChange={(e) =>
                            setLineDrafts((prev) => ({
                              ...prev,
                              [line.id]: { ...draft, quotedUnitRate: e.target.value },
                            }))
                          }
                          onKeyDown={commitOnEnter}
                          onBlur={() => commitLineNumericBlur(line)}
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono tabular-nums text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">Tax %</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={draft.taxRatePct}
                          onChange={(e) =>
                            setLineDrafts((prev) => ({
                              ...prev,
                              [line.id]: { ...draft, taxRatePct: e.target.value },
                            }))
                          }
                          onKeyDown={commitOnEnter}
                          onBlur={() => commitLineNumericBlur(line)}
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono tabular-nums text-right"
                        />
                      </div>

                      <div>
                        <label className="block text-[#475569] mb-0.5">Printed Total</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={draft.lineTotalQuoted}
                          onChange={(e) =>
                            setLineDrafts((prev) => ({
                              ...prev,
                              [line.id]: { ...draft, lineTotalQuoted: e.target.value },
                            }))
                          }
                          onKeyDown={commitOnEnter}
                          onBlur={() => commitLineNumericBlur(line)}
                          className="w-full px-2 py-1 border border-[#E2E8F0] rounded font-mono tabular-nums text-right"
                        />
                      </div>

                      <div className="col-span-4 pt-1 flex items-center justify-between gap-2 text-[11px] text-[#475569]">
                        <label className="flex items-center gap-1.5 cursor-pointer text-[#0F172A]">
                          <input
                            type="checkbox"
                            checked={line.taxCreditable}
                            onChange={(e) =>
                              handleSaveLinePatch(line.id, { taxCreditable: e.target.checked })
                            }
                            className="rounded border-[#CBD5E1]"
                          />
                          <span>ITC / VAT Creditable (excluded from Net Landed)</span>
                        </label>
                        {savingId === line.id ? (
                          <span className="text-[#0F4C81] font-medium">Saving...</span>
                        ) : (
                          isLineDraftDirty(line) &&
                          !isQuoteLocked && (
                            <button
                              type="button"
                              onClick={() => commitLineNumericBlur(line)}
                              className="px-2 py-0.5 text-[11px] font-medium text-white bg-[#0F4C81] rounded hover:bg-[#0A365C]"
                            >
                              Save Line
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  );
}
