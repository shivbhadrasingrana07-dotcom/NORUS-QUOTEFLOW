import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '../src/db/schema.ts';
import {
  auditLogs,
  organizationMemberships,
  organizations,
  rfqItems,
  rfqs,
  sessions,
  suppliers,
  users,
} from '../src/db/schema.ts';
import { createApp } from '../server.ts';
import { DevOutboxEmailProvider } from '../server/emailService.ts';
import { getSafeTestDbConfig } from './_helpers.ts';

async function loadChromium() {
  try {
    const pw = await import('playwright');
    if (pw?.chromium) return pw.chromium;
  } catch {
    // Fall back to globally installed Playwright when running locally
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
      // Try next candidate
    }
  }
  throw new Error('Playwright is required to run tests/browserProdCspPG16E2E.mjs.');
}

async function startMockS3Server() {
  const objects = new Map();
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && urlPath.endsWith('/.healthcheck')) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        objects.set(urlPath, {
          buffer: Buffer.concat(chunks),
          contentType: req.headers['content-type'] || 'application/octet-stream',
        });
        res.statusCode = 200;
        res.end('OK');
      });
      return;
    }
    if (req.method === 'GET') {
      const entry = objects.get(urlPath);
      if (!entry) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', entry.contentType);
      res.end(entry.buffer);
      return;
    }
    if (req.method === 'DELETE') {
      objects.delete(urlPath);
      res.statusCode = 204;
      res.end();
      return;
    }
    res.statusCode = 405;
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    endpoint: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function runProdCspPg16E2E() {
  const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    throw new Error('dist/index.html is missing. Run `npm run build` before tests/browserProdCspPG16E2E.mjs.');
  }

  // Validate safe disposable PG16 test database BEFORE setting NODE_ENV=production
  const dbCfg = getSafeTestDbConfig({ ...process.env, NODE_ENV: 'test' });
  if (!dbCfg) {
    throw new Error(
      'Disposable local/CI PostgreSQL test database (TEST_SQL_* or TEST_DATABASE_URL) is required for tests/browserProdCspPG16E2E.mjs.'
    );
  }

  const pool = new Pool(dbCfg);
  const db = drizzle(pool, { schema });
  const mockS3 = await startMockS3Server();
  const emailProvider = new DevOutboxEmailProvider();

  // Configure strict production mode + enforced CSP
  process.env.NODE_ENV = 'production';
  process.env.CSP_MODE = 'enforce';
  process.env.DEMO_MODE = 'false';
  process.env.FIREBASE_CHECK_REVOKED = 'true';
  process.env.STORAGE_PROVIDER = 's3';
  process.env.S3_ENDPOINT = mockS3.endpoint;
  process.env.S3_REGION = 'auto';
  process.env.S3_BUCKET = 'norus-ci-csp-smoke';
  process.env.S3_ACCESS_KEY_ID = 'ci-smoke-access-key-01';
  process.env.S3_SECRET_ACCESS_KEY = 'ci-smoke-secret-key-0123456789abcdef';
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  }
  if (!process.env.RATE_LIMIT_HMAC_SECRET) {
    let generatedHmacSecret = crypto.randomBytes(32).toString('hex');
    while (generatedHmacSecret === process.env.SESSION_SECRET) {
      generatedHmacSecret = crypto.randomBytes(32).toString('hex');
    }
    process.env.RATE_LIMIT_HMAC_SECRET = generatedHmacSecret;
  }
  if (!process.env.APP_URL) {
    process.env.APP_URL = 'http://127.0.0.1:3000';
  }

  const uniqueSuffix = Date.now().toString(36);
  const testEmail = `csp-pg16-${uniqueSuffix}@example.test`;
  const testPassword = 'ProdCspUser123!';
  const testOrgName = `CSP PG16 Valve Corp ${uniqueSuffix}`;
  const testSupplierName = `CSP PG16 Precision Castings ${uniqueSuffix}`;
  const testRfqTitle = `PG16 Enforced CSP Flanges ${uniqueSuffix}`;

  let httpServer = null;
  let browser = null;

  try {
    // Bind server first or pick port 3000 if available, fallback to ephemeral if local 3000 is busy
    const preferredPort = Number(process.env.PORT || '3000');
    const preServer = http.createServer();
    let listenPort = preferredPort;
    try {
      await new Promise((resolve, reject) => {
        preServer.once('error', reject);
        preServer.listen(preferredPort, '127.0.0.1', resolve);
      });
    } catch {
      await new Promise((resolve) => preServer.listen(0, '127.0.0.1', resolve));
      listenPort = preServer.address().port;
    }
    await new Promise((resolve) => preServer.close(resolve));

    const baseUrl = `http://127.0.0.1:${listenPort}`;
    process.env.APP_URL = baseUrl;

    const app = await createApp({
      enableVite: true,
      db,
      emailProvider,
      appUrl: baseUrl,
      demoMode: false,
    });

    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(listenPort, '127.0.0.1', resolve));

    // 1. Verify production CSP enforcement headers and readiness on PG16 + S3
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const cspHeader = homeRes.headers.get('content-security-policy');
    const reportOnlyHeader = homeRes.headers.get('content-security-policy-report-only');
    assert.ok(cspHeader, 'Expected Content-Security-Policy header in CSP_MODE=enforce');
    assert.equal(
      reportOnlyHeader,
      null,
      'Content-Security-Policy-Report-Only must not be sent when CSP_MODE=enforce'
    );
    const scriptSrcDirective =
      cspHeader
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('script-src ')) || '';
    assert.ok(scriptSrcDirective.length > 0, 'Expected script-src directive in CSP');
    assert.equal(
      scriptSrcDirective.includes("'unsafe-inline'"),
      false,
      `script-src must not permit 'unsafe-inline': ${scriptSrcDirective}`
    );
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(homeRes.headers.get('strict-transport-security'), 'Expected HSTS header in production');

    const readyRes = await fetch(`${baseUrl}/api/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = await readyRes.json();
    assert.equal(readyBody.status, 'ready');
    assert.equal(readyBody.checks.database.ok, true);
    assert.equal(readyBody.checks.storage.ok, true);
    assert.equal(readyBody.checks.storage.mode, 's3');

    const meRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.demoMode, false);
    assert.equal(meBody.authenticated, false);

    // 2. Chromium verification under strict enforced CSP
    const chromium = await loadChromium();
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        window.__cspViolations.push({
          violatedDirective: ev.violatedDirective,
          effectiveDirective: ev.effectiveDirective,
          blockedURI: ev.blockedURI,
          disposition: ev.disposition,
        });
      });
    });

    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore the deliberate inline script probe rejection during the negative control probe
        const isInlineProbeCspMsg =
          text.includes('Refused to execute inline script') ||
          text.includes('Executing inline script violates the following Content Security Policy directive');
        if (isInlineProbeCspMsg && windowIsProbingCsp) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    let windowIsProbingCsp = false;

    // 2a. Public routes under enforced CSP
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page
      .getByText('Stop comparing supplier quotes across spreadsheets and PDFs.')
      .waitFor({ state: 'visible' });

    await page.locator('header nav').getByRole('link', { name: 'Pricing' }).click();
    await page
      .getByText('Proposed Pricing Hypotheses — Subject to Pilot Validation')
      .waitFor({ state: 'visible' });

    await page.locator('header nav').getByRole('link', { name: 'Contact' }).click();
    await page
      .getByText('Schedule a product demonstration or manufacturing pilot discussion.')
      .waitFor({ state: 'visible' });

    const publicViolations = await page.evaluate(() => window.__cspViolations || []);
    assert.deepEqual(
      publicViolations,
      [],
      `Unexpected CSP violations on public pages: ${JSON.stringify(publicViolations)}`
    );

    // 2b. Negative CSP control: inline script injection MUST be blocked & report securitypolicyviolation
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    windowIsProbingCsp = true;
    await page.evaluate(() => {
      window.__cspViolations = [];
      const s = document.createElement('script');
      s.textContent = 'window.__inlineCspBypassExecuted = true;';
      document.body.appendChild(s);
    });
    await page.waitForTimeout(100);
    const probeAfter = await page.evaluate(() => ({
      executed: Boolean(window.__inlineCspBypassExecuted),
      violations: window.__cspViolations,
    }));
    windowIsProbingCsp = false;
    assert.equal(probeAfter.executed, false, 'Enforced CSP must block inline script execution');
    assert.ok(
      probeAfter.violations.some(
        (v) =>
          v.disposition === 'enforce' &&
          (String(v.effectiveDirective || '').startsWith('script-src') ||
            String(v.violatedDirective || '').startsWith('script-src'))
      ),
      `Expected enforced script-src securitypolicyviolation, got: ${JSON.stringify(probeAfter.violations)}`
    );
    await page.evaluate(() => {
      window.__cspViolations = [];
    });

    // 3. Real PG16 registration -> email verification -> login -> supplier & RFQ persistence under CSP
    await page.getByRole('button', { name: 'Sign In' }).first().click();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.getByPlaceholder('Priya Sharma').fill('CSP PG16 Buyer');
    await page.getByPlaceholder('Kalyani Fluid Systems Pvt. Ltd.').fill(testOrgName);
    await page.getByPlaceholder('priya@company.com').fill(testEmail);
    await page.locator('input[type="password"]').fill(testPassword);
    await page.getByRole('button', { name: 'Create Account & Organization' }).click();

    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });
    await page.getByText(/Verify your email address:/i).waitFor({ state: 'visible' });

    assert.ok(emailProvider.sent.length >= 1, 'Expected verification email in captured provider');
    const sentEmail = emailProvider.sent.find((m) => m.to === testEmail);
    assert.ok(sentEmail, 'Expected verification email sent to newly registered user');
    const linkMatch = sentEmail.text.match(/https?:\/\/[^\s]+\/\?verify=[^\s]+/);
    assert.ok(linkMatch, 'Expected ?verify= token link inside verification email');

    await page.goto(linkMatch[0], { waitUntil: 'networkidle' });
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });
    assert.equal(
      await page.getByRole('button', { name: 'Resend Verification Email' }).count(),
      0,
      'Verified user should no longer see Resend Verification Email banner'
    );

    // Sign out and sign back in via PG16 credentials + production Secure cookie
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page
      .locator('form')
      .getByRole('button', { name: 'Sign In', exact: true })
      .waitFor({ state: 'visible' });
    await page.getByPlaceholder('priya@company.com').fill(testEmail);
    await page.locator('input[type="password"]').fill(testPassword);
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });

    // Create supplier in PG16
    await page.getByRole('button', { name: 'Suppliers', exact: true }).click();
    await page.getByRole('button', { name: 'Add Supplier' }).click();
    await page.getByPlaceholder('Legal Company Name *').fill(testSupplierName);
    await page.getByPlaceholder('City / State').fill('Pune');
    await page.getByRole('button', { name: 'Save Supplier' }).click();
    await page.getByText(testSupplierName).waitFor({ state: 'visible' });

    // Create RFQ in PG16
    await page.getByRole('button', { name: /RFQs & Quotes/i }).click();
    await page.getByRole('button', { name: 'Create RFQ' }).click();
    await page
      .getByPlaceholder('e.g., Q1 Sheet Metal Enclosure & Hardware Batch')
      .fill(testRfqTitle);
    await page.getByPlaceholder('Exact specification / grade / size').first().fill('SS316L Flange DN50');
    await page.locator('form').getByRole('button', { name: 'Create RFQ' }).click();
    await page.getByText(testRfqTitle).waitFor({ state: 'visible' });

    // Reload browser page to verify PG16 persistence & CSP compliance across full reload
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /RFQs & Quotes/i }).click();
    await page.getByText(testRfqTitle).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Suppliers', exact: true }).click();
    await page.getByText(testSupplierName).waitFor({ state: 'visible' });

    const finalCspViolations = await page.evaluate(() => window.__cspViolations || []);
    assert.deepEqual(
      finalCspViolations,
      [],
      `Unexpected CSP violations during authenticated PG16 flow: ${JSON.stringify(finalCspViolations)}`
    );
    assert.deepEqual(pageErrors, [], `Unexpected pageerror events: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error messages: ${consoleErrors.join(' | ')}`);

    console.log('PROD_CSP_PG16_BROWSER_E2E_PASSED', {
      cspHeaderPresent: true,
      unsafeInlineAbsentFromScriptSrc: true,
      inlineScriptNegativeControlBlocked: true,
      readyStorageMode: readyBody.checks.storage.mode,
      checks: [
        'enforced_csp_headers',
        'pg16_s3_health_ready',
        'public_routes_csp_clean',
        'inline_script_negative_control_blocked',
        'register_verify_login_pg16',
        'supplier_rfq_crud_persistence_pg16',
      ],
    });
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
    if (httpServer) {
      await new Promise((resolve) => {
        httpServer.closeAllConnections?.();
        httpServer.close(() => resolve());
      });
    }
    await mockS3.close().catch(() => undefined);

    // Clean up created test user and org from PG16
    try {
      const [userRow] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, testEmail))
        .limit(1);
      const [orgRow] = await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.name, testOrgName))
        .limit(1);
      if (orgRow) {
        await db.delete(auditLogs).where(eq(auditLogs.organizationId, orgRow.id));
        await db.delete(rfqItems).where(eq(rfqItems.organizationId, orgRow.id));
        await db.delete(rfqs).where(eq(rfqs.organizationId, orgRow.id));
        await db.delete(suppliers).where(eq(suppliers.organizationId, orgRow.id));
        await db.delete(sessions).where(eq(sessions.activeOrganizationId, orgRow.id));
        await db
          .delete(organizationMemberships)
          .where(eq(organizationMemberships.organizationId, orgRow.id));
        await db.delete(organizations).where(eq(organizations.id, orgRow.id));
      }
      if (userRow) {
        await db.delete(sessions).where(eq(sessions.userId, userRow.id));
        await db.delete(users).where(eq(users.id, userRow.id));
      }
    } catch {
      // Best-effort cleanup
    }

    await pool.end().catch(() => undefined);
  }
}

runProdCspPg16E2E().catch((err) => {
  console.error('PROD_CSP_PG16_BROWSER_E2E_FAILED:', err);
  process.exit(1);
});
