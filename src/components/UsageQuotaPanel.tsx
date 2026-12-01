import { AlertTriangle, Cpu, Database, Gauge, RefreshCw } from 'lucide-react';
import type { OrganizationUsageSummary } from '../types.ts';
import { formatBytesDisplay, formatUtcDateTime } from '../lib/format.ts';

export interface UsageThresholdState {
  extractionPct: number | null;
  storagePct: number | null;
  extractionsUsedTotal: number;
  storageUsedTotalBytes: number;
  extractionsExhausted: boolean;
  storageExhausted: boolean;
  extractionsWarning: boolean;
  storageWarning: boolean;
  anyExhausted: boolean;
  anyWarning: boolean;
}

export function computeUsageThresholds(
  usage: OrganizationUsageSummary | null
): UsageThresholdState | null {
  if (!usage || !usage.extractions || !usage.storage) return null;
  const extractionsUsedTotal =
    Math.max(0, usage.extractions.committed) + Math.max(0, usage.extractions.activeReserved);
  const storageUsedTotalBytes =
    Math.max(0, usage.storage.usedBytes) + Math.max(0, usage.storage.activeReservedBytes);

  const extractionPct =
    usage.extractions.limit !== null && usage.extractions.limit > 0
      ? Math.min(100, Math.round((extractionsUsedTotal / usage.extractions.limit) * 100))
      : usage.extractions.limit === 0
      ? 100
      : null;

  const storagePct =
    usage.storage.limitBytes !== null && usage.storage.limitBytes > 0
      ? Math.min(100, Math.round((storageUsedTotalBytes / usage.storage.limitBytes) * 100))
      : usage.storage.limitBytes === 0
      ? 100
      : null;

  const extractionsExhausted =
    usage.extractions.limit !== null && (usage.extractions.remaining ?? 0) <= 0;
  const storageExhausted =
    usage.storage.limitBytes !== null && (usage.storage.remainingBytes ?? 0) <= 0;

  const extractionsWarning =
    !extractionsExhausted && extractionPct !== null && extractionPct >= 80;
  const storageWarning =
    !storageExhausted && storagePct !== null && storagePct >= 80;

  return {
    extractionPct,
    storagePct,
    extractionsUsedTotal,
    storageUsedTotalBytes,
    extractionsExhausted,
    storageExhausted,
    extractionsWarning,
    storageWarning,
    anyExhausted: extractionsExhausted || storageExhausted,
    anyWarning: extractionsWarning || storageWarning,
  };
}

interface UsageQuotaPanelProps {
  usage: OrganizationUsageSummary | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function UsageQuotaPanel({
  usage,
  loading,
  error,
  onRetry,
}: UsageQuotaPanelProps) {
  const thresholds = computeUsageThresholds(usage);

  return (
    <section
      aria-label="Organization Usage & Quota"
      className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="w-4 h-4 text-[#0F4C81]" />
          <h2 className="font-display text-sm font-semibold text-[#0F172A]">
            Plan Usage, Quotas & AI Telemetry
          </h2>
        </div>
        {usage && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569]">
            <span className="font-mono font-semibold text-[#0F4C81]">
              {usage.planLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Period {usage.periodMonth} UTC
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Resets {formatUtcDateTime(usage.resetAt)}
            </span>
          </div>
        )}
      </div>

      <div className="p-5 space-y-4">
        {loading && !usage ? (
          <div className="space-y-3" data-testid="usage-quota-loading">
            <div className="h-4 w-56 bg-slate-200 rounded animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-24 bg-slate-100 rounded border border-[#E2E8F0] animate-pulse" />
              <div className="h-24 bg-slate-100 rounded border border-[#E2E8F0] animate-pulse" />
            </div>
          </div>
        ) : error && !usage ? (
          <div
            data-testid="usage-quota-error"
            className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#DC2626]"
          >
            <div>
              <div className="font-semibold">Unable to load organization usage summary</div>
              <div className="mt-0.5 text-[#991B1B]">{error}</div>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 bg-white border border-[#FECACA] text-[#DC2626] font-medium rounded-md hover:bg-red-50 flex items-center gap-1.5 self-start sm:self-center shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : usage && thresholds ? (
          <>
            {error && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md flex items-center justify-between gap-2 text-xs text-[#DC2626]">
                <span>Refresh failed: {error}</span>
                <button
                  type="button"
                  onClick={onRetry}
                  className="font-medium underline shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {usage.isUnvalidatedHypothesis && (
              <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#475569]">
                <span className="font-semibold text-[#0F172A]">Pilot Tier Disclosure:</span>{' '}
                Current plan tier (<span className="font-mono">{usage.planTier}</span>) limits are
                initial pilot capacity thresholds under validation and do not represent live automated
                billing commitments.
              </div>
            )}

            {thresholds.anyExhausted && (
              <div
                data-testid="usage-limit-banner"
                className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#DC2626] flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">Quota limit reached (0 remaining)</div>
                  <div className="text-[#991B1B]">
                    {thresholds.extractionsExhausted && (
                      <span>
                        Monthly AI extraction allowance is exhausted until{' '}
                        <span className="font-mono">{formatUtcDateTime(usage.resetAt)}</span>.{' '}
                      </span>
                    )}
                    {thresholds.storageExhausted && (
                      <span>
                        Document storage allowance is full. Delete unused quotations or contact
                        NORUS pilot support before uploading new documents.
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {!thresholds.anyExhausted && thresholds.anyWarning && (
              <div
                data-testid="usage-warning-banner"
                className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-md text-xs text-[#92400E] flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <span className="font-semibold">Approaching workspace quota (&ge;80% used):</span>{' '}
                  {thresholds.extractionsWarning && (
                    <span>
                      {thresholds.extractionPct}% of monthly extractions used (
                      <span className="font-mono tabular-nums">{usage.extractions.remaining}</span>{' '}
                      remaining).{' '}
                    </span>
                  )}
                  {thresholds.storageWarning && (
                    <span>
                      {thresholds.storagePct}% of document storage used (
                      <span className="font-mono tabular-nums">
                        {formatBytesDisplay(usage.storage.remainingBytes)}
                      </span>{' '}
                      remaining).
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Monthly AI Extractions Meter */}
              <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#0F4C81]" />
                    <span>Monthly AI Extractions</span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-[#0F172A]">
                    {usage.extractions.limit === null
                      ? `${usage.extractions.committed.toLocaleString()} used · Unlimited`
                      : `${thresholds.extractionsUsedTotal.toLocaleString()} / ${usage.extractions.limit.toLocaleString()}`}
                  </span>
                </div>

                <div className="w-full h-2 bg-white border border-[#E2E8F0] rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      thresholds.extractionsExhausted
                        ? 'bg-[#DC2626]'
                        : thresholds.extractionsWarning
                        ? 'bg-[#D97706]'
                        : 'bg-[#0F4C81]'
                    }`}
                    style={{
                      width: `${
                        thresholds.extractionPct !== null
                          ? Math.max(0, Math.min(100, thresholds.extractionPct))
                          : usage.extractions.committed > 0
                          ? 15
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] font-mono tabular-nums">
                  <span>
                    Committed: {usage.extractions.committed}
                    {usage.extractions.activeReserved > 0
                      ? ` · In-flight: ${usage.extractions.activeReserved}`
                      : ''}
                  </span>
                  <span>
                    {usage.extractions.limit === null
                      ? 'Legacy plan (no monthly cap)'
                      : `${usage.extractions.remaining ?? 0} remaining`}
                    {usage.extractions.isCustomOverride ? ' · Custom limit' : ''}
                  </span>
                </div>
              </div>

              {/* Storage Quota Meter */}
              <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-[#0F4C81]" />
                    <span>Document Storage Used</span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-[#0F172A]">
                    {usage.storage.limitBytes === null
                      ? `${formatBytesDisplay(thresholds.storageUsedTotalBytes)} · Unlimited`
                      : `${formatBytesDisplay(thresholds.storageUsedTotalBytes)} / ${formatBytesDisplay(
                          usage.storage.limitBytes
                        )}`}
                  </span>
                </div>

                <div className="w-full h-2 bg-white border border-[#E2E8F0] rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      thresholds.storageExhausted
                        ? 'bg-[#DC2626]'
                        : thresholds.storageWarning
                        ? 'bg-[#D97706]'
                        : 'bg-[#0F4C81]'
                    }`}
                    style={{
                      width: `${
                        thresholds.storagePct !== null
                          ? Math.max(0, Math.min(100, thresholds.storagePct))
                          : usage.storage.usedBytes > 0
                          ? 15
                          : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] font-mono tabular-nums">
                  <span>
                    Stored: {formatBytesDisplay(usage.storage.usedBytes)}
                    {usage.storage.activeReservedBytes > 0
                      ? ` · Reserved: ${formatBytesDisplay(usage.storage.activeReservedBytes)}`
                      : ''}
                  </span>
                  <span>
                    {usage.storage.limitBytes === null
                      ? 'Legacy plan (no storage cap)'
                      : `${formatBytesDisplay(usage.storage.remainingBytes)} remaining`}
                    {usage.storage.isCustomOverride ? ' · Custom limit' : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Token Telemetry */}
            <div className="border border-[#E2E8F0] rounded-lg p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="text-xs font-semibold text-[#0F172A]">
                  Gemini Extraction Token Telemetry ({usage.tokens.periodMonth} UTC)
                </div>
                <div className="text-[11px] text-[#475569]">
                  Observability telemetry only · unverified cost (
                  <span className="font-mono">costVerified: false</span>)
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                  <div className="text-[11px] text-[#475569]">Prompt Tokens</div>
                  <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] mt-0.5">
                    {usage.tokens.promptTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                  <div className="text-[11px] text-[#475569]">Candidate Tokens</div>
                  <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] mt-0.5">
                    {usage.tokens.candidatesTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                  <div className="text-[11px] text-[#475569]">Total Tokens</div>
                  <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] mt-0.5">
                    {usage.tokens.totalTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                  <div className="text-[11px] text-[#475569]">Metadata Unavailable</div>
                  <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] mt-0.5">
                    {usage.tokens.unavailableEventsCount.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="text-xs text-[#475569]">
            Select an active organization workspace to inspect plan usage and quota status.
          </div>
        )}
      </div>
    </section>
  );
}
