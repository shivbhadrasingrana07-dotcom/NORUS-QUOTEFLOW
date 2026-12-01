import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApp } from '../server.ts';
import { DevOutboxEmailProvider } from '../server/emailService.ts';
import { LocalPrivateStorageProvider } from '../server/objectStorage.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';

async function loadChromium() {
  try {
    const pw = await import('playwright');
    if (pw?.chromium) return pw.chromium;
  } catch {
    // Fall back to globally installed Playwright
  }
  const fallbackPaths = [
    process.env.PLAYWRIGHT_MODULE_PATH,
    '/usr/local/share/bun-global/node_modules/playwright/index.mjs',
  ].filter(Boolean);
  for (const candidate of fallbackPaths) {
    try {
      if (fs.existsSync(candidate)) {
        const pw = await import(candidate);
        if (pw?.chromium) return pw.chromium;
      }
    } catch {
      // Try next fallback
    }
  }
  throw new Error('Playwright is required to run tests/browserPublicWebsiteE2E.mjs.');
}

async function startPublicSiteServer(demoMode) {
  const distPath = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distPath, 'index.html'))) {
    throw new Error('dist/index.html is missing. Run `npm run build` first.');
  }

  const emailProvider = new DevOutboxEmailProvider();
  const app = await createApp({
    enableVite: false,
    demoMode,
    db: {},
    storageProvider: new LocalPrivateStorageProvider('/tmp/norus-public-e2e-storage'),
    emailProvider,
    rateLimitStore: new MemoryRateLimitStore(),
  });

  // Mount built static SPA after API routes on a wrapper app
  const hostApp = express();
  hostApp.use(app);
  hostApp.use(express.static(distPath));
  hostApp.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });

  const server = http.createServer(hostApp);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    emailProvider,
    close: async () => {
      await new Promise((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function runPublicWebsiteBrowserE2E() {
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];

  // Part A: Non-demo mode public website navigation, pricing, legal drafts, and contact inquiry
  const prodLikeSrv = await startPublicSiteServer(false);
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    // 1. Public Landing Page at / (desktop horizontal overflow check)
    await page.goto(prodLikeSrv.baseUrl, { waitUntil: 'networkidle' });
    await page.getByText('Stop comparing supplier quotes across spreadsheets and PDFs.').waitFor({ state: 'visible' });
    const desktopHomeOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      desktopHomeOverflow.scrollWidth <= desktopHomeOverflow.innerWidth,
      `Desktop / overflow: ${desktopHomeOverflow.scrollWidth} > ${desktopHomeOverflow.innerWidth}`
    );

    // 2. Product & Features pages
    await page.locator('header nav').getByRole('link', { name: 'Product' }).click();
    await page.getByText('Built around the exact Pre-PO controls manufacturing buyers rely on.').waitFor({ state: 'visible' });

    await page.locator('header nav').getByRole('link', { name: 'Features' }).click();
    await page.getByText('Every capability listed below is implemented in the current NORUS QUOTEFLOW platform.').waitFor({ state: 'visible' });

    // 3. Pricing page
    await page.locator('header nav').getByRole('link', { name: 'Pricing' }).click();
    await page.getByText('Proposed Pricing Hypotheses — Subject to Pilot Validation').waitFor({ state: 'visible' });
    await page.getByText('₹2,999').waitFor({ state: 'visible' });
    await page.getByText('₹7,999').waitFor({ state: 'visible' });
    await page.getByText('₹18,999').waitFor({ state: 'visible' });
    const desktopPricingOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      desktopPricingOverflow.scrollWidth <= desktopPricingOverflow.innerWidth,
      `Desktop /pricing overflow: ${desktopPricingOverflow.scrollWidth} > ${desktopPricingOverflow.innerWidth}`
    );

    // 4. Demo page (non-demo mode shows Request Guided Demo)
    await page.locator('header nav').getByRole('link', { name: 'Demo' }).click();
    await page.getByText('Production-hardened environment: anonymous demo mode is off').waitFor({ state: 'visible' });

    // 5. Contact page validation + honest submission
    await page.locator('header nav').getByRole('link', { name: 'Contact' }).click();
    await page.getByLabel('Full Name *').fill('Ananya Deshmukh');
    await page.getByLabel('Business Email *').fill('ananya@deshmukh-gears.in');
    await page.getByLabel('Company / Plant Name *').fill('Deshmukh Gears Pvt Ltd');
    await page.getByRole('button', { name: 'Submit Inquiry' }).click();
    await page.getByText(/accept the inquiry consent notice/i).waitFor({ state: 'visible' });

    await page.getByLabel(/I agree to submit these inquiry details/i).check();
    await page.getByRole('button', { name: 'Submit Inquiry' }).click();
    await page.getByText('Inquiry Validated (Email Delivery Not Active)').waitFor({ state: 'visible' });
    assert.equal(prodLikeSrv.emailProvider.sent.length, 1);

    // 6. Trust/Legal Draft pages
    for (const [linkText, expectedHeading] of [
      ['Privacy Policy (Draft)', 'Privacy Policy — Review Draft'],
      ['Terms of Service (Draft)', 'Terms of Service — Review Draft'],
      ['Refund Policy (Draft)', 'Refund & Cancellation Policy — Review Draft'],
      ['Security Overview (Draft)', 'Security Architecture & Honest Compliance Status'],
    ]) {
      await page.locator('footer').getByRole('link', { name: linkText }).click();
      await page.getByRole('heading', { name: expectedHeading }).waitFor({ state: 'visible' });
      await page.getByText(/REVIEW DRAFT — NOT FINAL LEGAL ADVICE/i).waitFor({ state: 'visible' });
    }

    // 7. Mobile viewport sanity check (390px width, no horizontal overflow, menu works)
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['/', '/pricing', '/contact']) {
      await page.goto(`${prodLikeSrv.baseUrl}${route}`, { waitUntil: 'networkidle' });
      const mobileOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(
        mobileOverflow.scrollWidth <= mobileOverflow.innerWidth,
        `Mobile ${route} overflow: ${mobileOverflow.scrollWidth} > ${mobileOverflow.innerWidth}`
      );
    }
    await page.goto(`${prodLikeSrv.baseUrl}/`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('link', { name: 'Pricing' }).first().waitFor({ state: 'visible' });
  } finally {
    await prodLikeSrv.close();
  }

  // Part B: Demo mode /demo page launches live interactive demo workspace cleanly
  const demoSrv = await startPublicSiteServer(true);
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    await page.goto(`${demoSrv.baseUrl}/demo`, { waitUntil: 'networkidle' });
    await page.getByText('Interactive Demo Sandbox Available').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Launch Interactive Demo Workspace' }).click();
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });
    await page.getByText('DEMO ENVIRONMENT').waitFor({ state: 'visible' });
  } finally {
    await demoSrv.close();
    await browser.close();
  }

  assert.deepEqual(pageErrors, [], `Unexpected pageerror events: ${pageErrors.join(' | ')}`);
  assert.deepEqual(consoleErrors, [], `Unexpected console.error events: ${consoleErrors.join(' | ')}`);
  console.log('PUBLIC_WEBSITE_BROWSER_E2E_PASSED');
}

runPublicWebsiteBrowserE2E().catch((err) => {
  console.error('PUBLIC_WEBSITE_BROWSER_E2E_FAILED:', err);
  process.exit(1);
});
