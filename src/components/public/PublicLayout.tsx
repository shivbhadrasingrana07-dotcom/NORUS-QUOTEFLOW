import { ReactNode, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { PublicPagePath } from '../../lib/publicRoutes.ts';

export interface PublicNavigationProps {
  currentPath: PublicPagePath;
  onNavigate: (path: string) => void;
  demoMode?: boolean;
  authenticated?: boolean;
  onOpenWorkspace?: () => void;
}

interface PublicLayoutProps extends PublicNavigationProps {
  children: ReactNode;
}

const NAV_LINKS: Array<{ path: PublicPagePath; label: string }> = [
  { path: '/product', label: 'Product' },
  { path: '/features', label: 'Features' },
  { path: '/pricing', label: 'Pricing' },
  { path: '/demo', label: 'Demo' },
  { path: '/contact', label: 'Contact' },
];

export function PublicLayout({
  currentPath,
  onNavigate,
  demoMode = false,
  authenticated = false,
  onOpenWorkspace,
  children,
}: PublicLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const homeTarget = demoMode ? '/home' : '/';

  const handleLinkClick = (e: React.MouseEvent, targetPath: string) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigate(targetPath);
  };

  const handlePrimaryAction = () => {
    setMobileMenuOpen(false);
    if (demoMode && onOpenWorkspace) {
      onOpenWorkspace();
      return;
    }
    if (authenticated && onOpenWorkspace) {
      onOpenWorkspace();
      return;
    }
    onNavigate('/login');
  };

  const primaryActionLabel = demoMode
    ? 'Open Demo'
    : authenticated
    ? 'Open Workspace'
    : 'Sign In';

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:bg-[#0F4C81] focus:text-white focus:rounded-md"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E2E8F0]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href={homeTarget}
            onClick={(e) => handleLinkClick(e, homeTarget)}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            NORUS QUOTEFLOW
          </a>

          <nav
            aria-label="Primary public navigation"
            className="hidden md:flex items-center gap-7"
          >
            {NAV_LINKS.map((item) => {
              const active = currentPath === item.path;
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleLinkClick(e, item.path)}
                  className={`text-sm font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'text-[#0F4C81] font-semibold'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md transition-colors whitespace-nowrap"
            >
              {primaryActionLabel}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-md text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E2E8F0] bg-white px-4 py-4 space-y-2">
            <a
              href={homeTarget}
              onClick={(e) => handleLinkClick(e, homeTarget)}
              className={`block px-3 py-2 text-sm font-medium rounded-md ${
                currentPath === '/' ? 'bg-[#0F4C81]/10 text-[#0F4C81]' : 'text-[#334155]'
              }`}
            >
              Overview
            </a>
            {NAV_LINKS.map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => handleLinkClick(e, item.path)}
                className={`block px-3 py-2 text-sm font-medium rounded-md ${
                  currentPath === item.path ? 'bg-[#0F4C81]/10 text-[#0F4C81]' : 'text-[#334155]'
                }`}
              >
                {item.label}
              </a>
            ))}
            <div className="pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md"
              >
                {primaryActionLabel}
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="main-content" className="flex-1">{children}</main>

      <footer className="bg-white border-t border-[#E2E8F0] text-[#475569]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-10">
            <div className="md:col-span-1 space-y-3">
              <div className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                NORUS QUOTEFLOW
              </div>
              <p className="text-sm leading-relaxed text-[#475569]">
                Pre-PO supplier quotation intelligence, arithmetic verification, landed-cost
                normalization, and comparative decision software for manufacturing procurement teams.
              </p>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#0F172A]">
                Product
              </div>
              <ul className="space-y-2 text-sm">
                <li>
                  <a
                    href={homeTarget}
                    onClick={(e) => handleLinkClick(e, homeTarget)}
                    className="hover:text-[#0F172A]"
                  >
                    Home
                  </a>
                </li>
                <li>
                  <a
                    href="/product"
                    onClick={(e) => handleLinkClick(e, '/product')}
                    className="hover:text-[#0F172A]"
                  >
                    Product Workflow
                  </a>
                </li>
                <li>
                  <a
                    href="/features"
                    onClick={(e) => handleLinkClick(e, '/features')}
                    className="hover:text-[#0F172A]"
                  >
                    Verified Capabilities
                  </a>
                </li>
                <li>
                  <a
                    href="/pricing"
                    onClick={(e) => handleLinkClick(e, '/pricing')}
                    className="hover:text-[#0F172A]"
                  >
                    Proposed Pricing
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#0F172A]">
                Evaluation & Access
              </div>
              <ul className="space-y-2 text-sm">
                <li>
                  <a
                    href="/demo"
                    onClick={(e) => handleLinkClick(e, '/demo')}
                    className="hover:text-[#0F172A]"
                  >
                    Interactive Demo
                  </a>
                </li>
                <li>
                  <a
                    href="/contact"
                    onClick={(e) => handleLinkClick(e, '/contact')}
                    className="hover:text-[#0F172A]"
                  >
                    Request Pilot or Demo
                  </a>
                </li>
                <li>
                  <a
                    href="/login"
                    onClick={(e) => handleLinkClick(e, '/login')}
                    className="hover:text-[#0F172A]"
                  >
                    Sign In to Workspace
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#0F172A]">
                Trust & Draft Policies
              </div>
              <ul className="space-y-2 text-sm">
                <li>
                  <a
                    href="/privacy"
                    onClick={(e) => handleLinkClick(e, '/privacy')}
                    className="hover:text-[#0F172A]"
                  >
                    Privacy Policy (Draft)
                  </a>
                </li>
                <li>
                  <a
                    href="/terms"
                    onClick={(e) => handleLinkClick(e, '/terms')}
                    className="hover:text-[#0F172A]"
                  >
                    Terms of Service (Draft)
                  </a>
                </li>
                <li>
                  <a
                    href="/refund-policy"
                    onClick={(e) => handleLinkClick(e, '/refund-policy')}
                    className="hover:text-[#0F172A]"
                  >
                    Refund Policy (Draft)
                  </a>
                </li>
                <li>
                  <a
                    href="/security"
                    onClick={(e) => handleLinkClick(e, '/security')}
                    className="hover:text-[#0F172A]"
                  >
                    Security Overview (Draft)
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#64748B]">
            <div>
              NORUS QUOTEFLOW · Commercial & legal documents on this site are review drafts pending
              legal entity confirmation.
            </div>
            <div>
              Pricing tiers shown are proposed hypotheses; no automated online billing is active.
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
