export type PublicPagePath =
  | '/'
  | '/product'
  | '/features'
  | '/pricing'
  | '/demo'
  | '/contact'
  | '/privacy'
  | '/terms'
  | '/refund-policy'
  | '/security';

export interface RouteMeta {
  title: string;
  description: string;
}

export const EXPLICIT_PUBLIC_SUBPAGES = new Set<string>([
  '/product',
  '/features',
  '/pricing',
  '/demo',
  '/contact',
  '/privacy',
  '/terms',
  '/refund-policy',
  '/security',
  '/home',
]);

export const AUTH_GATEWAY_PATHS = new Set<string>(['/login', '/signup', '/register', '/app']);

export const PUBLIC_ROUTE_META: Record<PublicPagePath, RouteMeta> = {
  '/': {
    title: 'NORUS QUOTEFLOW — Supplier Quotation Intelligence & Landed-Cost Comparison',
    description:
      'Collect supplier PDFs, Excel sheets, emails, and WhatsApp quotes into one RFQ workspace, verify line-item arithmetic, normalize landed costs, and document PO awards.',
  },
  '/product': {
    title: 'Product Overview — NORUS QUOTEFLOW',
    description:
      'Explore the end-to-end Pre-PO quotation workflow: RFQ creation, multi-format extraction, deterministic arithmetic verification, landed-cost normalization, and audit exports.',
  },
  '/features': {
    title: 'Capabilities & Features — NORUS QUOTEFLOW',
    description:
      'Review verified capabilities in NORUS QUOTEFLOW including multi-format ingestion, arithmetic gate, GST/VAT tax normalization, split-award simulation, and Excel/PDF exports.',
  },
  '/pricing': {
    title: 'Proposed Pricing & Plan Quotas — NORUS QUOTEFLOW',
    description:
      'Transparent proposed tier hypotheses for NORUS QUOTEFLOW based on monthly AI quotation extractions and private document storage. Subject to pilot validation.',
  },
  '/demo': {
    title: 'Interactive Demo & Evaluation — NORUS QUOTEFLOW',
    description:
      'Evaluate NORUS QUOTEFLOW using synthetic sample procurement data or request a guided walkthrough for your manufacturing purchasing team.',
  },
  '/contact': {
    title: 'Request a Demo or Pilot Inquiry — NORUS QUOTEFLOW',
    description:
      'Contact the NORUS QUOTEFLOW team to schedule a product walkthrough, evaluate a manufacturing pilot, or discuss pricing and deployment requirements.',
  },
  '/privacy': {
    title: 'Privacy Policy (Review Draft) — NORUS QUOTEFLOW',
    description:
      'Review draft privacy and data handling notice for NORUS QUOTEFLOW covering authentication sessions, uploaded quotation documents, and inquiry submissions.',
  },
  '/terms': {
    title: 'Terms of Service (Review Draft) — NORUS QUOTEFLOW',
    description:
      'Review draft terms of service for NORUS QUOTEFLOW, including Pre-PO human verification responsibilities and open legal-entity confirmation items.',
  },
  '/refund-policy': {
    title: 'Refund & Cancellation Policy (Review Draft) — NORUS QUOTEFLOW',
    description:
      'Review draft refund and cancellation terms for NORUS QUOTEFLOW. Self-serve billing is not currently active on this platform.',
  },
  '/security': {
    title: 'Security & Data Handling Overview (Review Draft) — NORUS QUOTEFLOW',
    description:
      'Technical summary of authentication, tenant isolation, private document storage, and input controls implemented in NORUS QUOTEFLOW.',
  },
};

export function normalizePathname(rawPathname: string): string {
  const pathOnly = (rawPathname || '/').split('?')[0].split('#')[0].trim().toLowerCase();
  if (!pathOnly || pathOnly === '/') return '/';
  return pathOnly.replace(/\/+$/, '') || '/';
}

export function resolvePublicPagePath(pathname: string): PublicPagePath | null {
  const normalized = normalizePathname(pathname);
  if (normalized === '/' || normalized === '/home') return '/';
  if (EXPLICIT_PUBLIC_SUBPAGES.has(normalized)) {
    return normalized as PublicPagePath;
  }
  return null;
}
