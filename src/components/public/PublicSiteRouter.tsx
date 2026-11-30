import type { PublicPagePath } from '../../lib/publicRoutes.ts';
import { PublicContactPage } from './PublicContactPage.tsx';
import { PublicDemoPage } from './PublicDemoPage.tsx';
import { PublicLandingPage } from './PublicLandingPage.tsx';
import { PublicLayout } from './PublicLayout.tsx';
import { PublicPricingPage } from './PublicPricingPage.tsx';
import { PublicFeaturesPage, PublicProductPage } from './PublicProductAndFeaturesPages.tsx';
import {
  PublicPrivacyPage,
  PublicRefundPolicyPage,
  PublicSecurityPage,
  PublicTermsPage,
} from './PublicTrustLegalPages.tsx';

export interface PublicSiteRouterProps {
  pagePath: PublicPagePath;
  queryTopic?: string | null;
  demoModeEnabled: boolean;
  contactEmailConfigured: boolean;
  authenticated: boolean;
  onNavigate: (path: string) => void;
  onOpenWorkspace?: () => void;
}

export function PublicSiteRouter({
  pagePath,
  queryTopic,
  demoModeEnabled,
  contactEmailConfigured,
  authenticated,
  onNavigate,
  onOpenWorkspace,
}: PublicSiteRouterProps) {
  let content = (
    <PublicLandingPage
      onNavigate={onNavigate}
      demoMode={demoModeEnabled}
      onOpenWorkspace={onOpenWorkspace}
    />
  );

  if (pagePath === '/product') {
    content = <PublicProductPage onNavigate={onNavigate} />;
  } else if (pagePath === '/features') {
    content = <PublicFeaturesPage onNavigate={onNavigate} />;
  } else if (pagePath === '/pricing') {
    content = <PublicPricingPage onNavigate={onNavigate} />;
  } else if (pagePath === '/demo') {
    content = (
      <PublicDemoPage
        demoModeEnabled={demoModeEnabled}
        onOpenInteractiveDemo={demoModeEnabled ? onOpenWorkspace : undefined}
        onNavigate={onNavigate}
      />
    );
  } else if (pagePath === '/contact') {
    content = (
      <PublicContactPage
        initialTopic={queryTopic}
        contactEmailConfigured={contactEmailConfigured}
        onNavigate={onNavigate}
      />
    );
  } else if (pagePath === '/privacy') {
    content = <PublicPrivacyPage onNavigate={onNavigate} />;
  } else if (pagePath === '/terms') {
    content = <PublicTermsPage onNavigate={onNavigate} />;
  } else if (pagePath === '/refund-policy') {
    content = <PublicRefundPolicyPage onNavigate={onNavigate} />;
  } else if (pagePath === '/security') {
    content = <PublicSecurityPage onNavigate={onNavigate} />;
  }

  return (
    <PublicLayout
      currentPath={pagePath}
      onNavigate={onNavigate}
      demoMode={demoModeEnabled}
      authenticated={authenticated}
      onOpenWorkspace={onOpenWorkspace}
    >
      {content}
    </PublicLayout>
  );
}
