import type { ParseStatus } from '../types.ts';

export type QuotationDisplayStatus =
  | 'queued'
  | 'parsing'
  | 'extracting'
  | 'verifying'
  | 'needs_review'
  | 'math_mismatch'
  | 'verified'
  | 'failed';

export interface ResolveQuotationDisplayStatusParams {
  parseStatus?: ParseStatus;
  isVerified?: boolean;
  mathErrorCount?: number;
  verifying?: boolean;
}

export function resolveQuotationDisplayStatus({
  parseStatus,
  isVerified = false,
  mathErrorCount = 0,
  verifying = false,
}: ResolveQuotationDisplayStatusParams): QuotationDisplayStatus {
  if (verifying) return 'verifying';
  if (parseStatus === 'queued' || parseStatus === 'parsing' || parseStatus === 'extracting') {
    return parseStatus;
  }
  if (parseStatus === 'failed') {
    return 'failed';
  }
  if (isVerified || parseStatus === 'verified') {
    return 'verified';
  }
  if (mathErrorCount > 0) {
    return 'math_mismatch';
  }
  return 'needs_review';
}

export function isQuotationLoadingStatus(status: QuotationDisplayStatus): boolean {
  return (
    status === 'queued' ||
    status === 'parsing' ||
    status === 'extracting' ||
    status === 'verifying'
  );
}

export function getQuotationStatusLabel(
  status: QuotationDisplayStatus,
  mathErrorCount = 0
): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'parsing':
      return 'Parsing Document';
    case 'extracting':
      return 'Extracting Lines';
    case 'verifying':
      return 'Verifying';
    case 'verified':
      return 'Verified';
    case 'math_mismatch':
      return `${mathErrorCount} Math Mismatch`;
    case 'failed':
      return 'Extraction Failed';
    case 'needs_review':
    default:
      return 'Needs Review';
  }
}
