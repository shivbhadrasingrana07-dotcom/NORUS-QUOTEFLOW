import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Clock, FileText, Loader2 } from 'lucide-react';
import {
  getQuotationStatusLabel,
  isQuotationLoadingStatus,
  type QuotationDisplayStatus,
} from '../lib/quotationStatus.ts';

interface QuotationStatusBadgeProps {
  status: QuotationDisplayStatus;
  mathErrorCount?: number;
  size?: 'sm' | 'md';
  liveRegion?: boolean;
  className?: string;
}

const STATUS_TONE_CLASS: Record<QuotationDisplayStatus, string> = {
  queued: 'text-[#475569] font-medium',
  parsing: 'text-[#0F4C81] font-medium',
  extracting: 'text-[#0F4C81] font-medium',
  verifying: 'text-[#0F4C81] font-medium',
  needs_review: 'text-[#D97706] font-medium',
  math_mismatch: 'text-[#DC2626] font-semibold',
  verified: 'text-[#059669] font-medium',
  failed: 'text-[#DC2626] font-semibold',
};

export function QuotationStatusIcon({
  status,
  className = 'w-3.5 h-3.5',
  toneClassName,
}: {
  status: QuotationDisplayStatus;
  className?: string;
  toneClassName?: string;
}) {
  const iconTone = toneClassName ?? STATUS_TONE_CLASS[status];

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={status}
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.85 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className={`inline-flex items-center justify-center shrink-0 ${iconTone}`}
      >
        {status === 'verified' ? (
          <CheckCircle2 className={className} aria-hidden="true" />
        ) : status === 'parsing' || status === 'extracting' || status === 'verifying' ? (
          <Loader2 className={`${className} motion-safe:animate-spin`} aria-hidden="true" />
        ) : status === 'queued' ? (
          <Clock className={className} aria-hidden="true" />
        ) : status === 'math_mismatch' || status === 'failed' ? (
          <AlertTriangle className={className} aria-hidden="true" />
        ) : (
          <FileText className={className} aria-hidden="true" />
        )}
      </motion.span>
    </AnimatePresence>
  );
}

export function QuotationStatusBadge({
  status,
  mathErrorCount = 0,
  size = 'md',
  liveRegion = false,
  className = '',
}: QuotationStatusBadgeProps) {
  const label = getQuotationStatusLabel(status, mathErrorCount);
  const loading = isQuotationLoadingStatus(status);
  const iconClass = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  const textClass = size === 'sm' ? 'text-[11px]' : 'text-xs';

  return (
    <span
      className={`inline-flex items-center ${textClass} leading-none whitespace-nowrap ${className}`}
      aria-live={liveRegion ? 'polite' : undefined}
      data-quotation-status={status}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={`${status}:${status === 'math_mismatch' ? mathErrorCount : ''}`}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className={`relative inline-flex items-center gap-1.5 overflow-hidden ${STATUS_TONE_CLASS[status]}`}
        >
          {status === 'verified' ? (
            <motion.span
              initial={{ scale: 0.84, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="inline-flex items-center shrink-0"
            >
              <CheckCircle2 className={iconClass} aria-hidden="true" />
            </motion.span>
          ) : status === 'parsing' || status === 'extracting' || status === 'verifying' ? (
            <Loader2
              className={`${iconClass} shrink-0 motion-safe:animate-spin`}
              aria-hidden="true"
            />
          ) : status === 'queued' ? (
            <Clock className={`${iconClass} shrink-0`} aria-hidden="true" />
          ) : (
            <AlertTriangle className={`${iconClass} shrink-0`} aria-hidden="true" />
          )}

          <span className="relative inline-block">
            {label}
            {loading && (
              <motion.span
                aria-hidden="true"
                initial={{ x: '-110%', opacity: 0 }}
                animate={{ x: '130%', opacity: [0, 0.45, 0] }}
                transition={{
                  duration: 1.5,
                  repeat: Infinity,
                  repeatDelay: 0.25,
                  ease: 'easeInOut',
                }}
                className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/75 to-transparent"
              />
            )}
          </span>
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
