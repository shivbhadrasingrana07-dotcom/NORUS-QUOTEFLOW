import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

async function loadChromium() {
  try {
    const pw = await import('playwright');
    if (pw?.chromium) return pw.chromium;
  } catch {
    // Fall back to globally installed Playwright when running without devDependency install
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
  throw new Error(
    'Playwright is required to run tests/browserAuthInvitationE2E.mjs.'
  );
}

function makeWorkspaceSnapshot(orgId, orgName, role = 'owner') {
  return {
    settings: {
      organizationId: orgId,
      organizationName: orgName,
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      uomAliases: {},
      activeUserRole: role,
    },
    suppliers: [
      {
        id: 'sup-e2e-1',
        name: 'Apex Precision Castings',
        taxId: '27AAACA1234A1Z5',
        city: 'Pune',
        contactName: 'R. Kulkarni',
        email: 'sales@apex.example.test',
        phoneWhatsapp: '+919900000001',
        defaultPaymentTerms: 'Net 30 Days',
        categories: ['Valves'],
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    items: [],
    rfqs: [
      {
        id: 'rfq-e2e-1',
        rfqNumber: 'RFQ-2026-0001',
        title: `${orgName} Valve Procurement`,
        status: 'collecting',
        currency: 'INR',
        incoterms: 'FOR Destination',
        deliveryLocation: 'Pune Plant',
        deadlineDate: '2026-12-31',
        createdBy: 'Test Buyer',
        invitedSupplierIds: ['sup-e2e-1'],
        items: [
          {
            id: 'item-e2e-1',
            lineNo: 1,
            skuCode: 'VAL-100',
            description: 'SS316L Ball Valve 25mm',
            quantity: 10,
            uom: 'pcs',
            targetUnitPrice: 1200,
          },
        ],
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    quotations: [],
    awards: [],
    auditLogs: [],
  };
}

async function startAuthUiTestServer() {
  const distPath = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distPath, 'index.html'))) {
    throw new Error(
      'dist/index.html is missing. Run `npm run build` before tests/browserAuthInvitationE2E.mjs.'
    );
  }

  const primaryOrg = {
    id: 'org-primary',
    slug: 'primary-procurement-co',
    name: 'Primary Procurement Co',
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    role: 'owner',
  };
  const joinedOrg = {
    id: 'org-joined',
    slug: 'joined-procurement-co',
    name: 'Joined Procurement Co',
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    role: 'buyer',
  };

  let sessionState = null;
  let inviteAcceptAttempt = 0;

  const app = express();
  app.use(express.json());

  app.get('/api/auth/me', (_req, res) => {
    if (!sessionState) {
      return res.json({
        authenticated: false,
        user: null,
        activeOrganization: null,
        organizations: [],
        csrfToken: null,
        googleAuthEnabled: false,
        demoMode: false,
      });
    }
    return res.json(sessionState);
  });

  app.post('/api/auth/register', (req, res) => {
    const email = String(req.body?.email || 'buyer@example.test').trim().toLowerCase();
    const fullName = String(req.body?.fullName || 'Test Buyer').trim();
    const orgName = String(req.body?.organizationName || primaryOrg.name).trim();
    const regOrg = { ...primaryOrg, name: orgName };
    sessionState = {
      authenticated: true,
      user: {
        id: 'usr-e2e-reg',
        email,
        fullName,
        title: 'Purchase Manager',
        emailVerified: false,
        hasPassword: true,
        hasGoogleLinked: false,
      },
      activeOrganization: regOrg,
      organizations: [regOrg],
      csrfToken: 'csrf-e2e-token',
      googleAuthEnabled: false,
      demoMode: false,
    };
    return res.status(201).json({
      ...sessionState,
      verificationEmailSent: false,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || 'buyer@example.test').trim().toLowerCase();
    sessionState = {
      authenticated: true,
      user: {
        id: 'usr-e2e-login',
        email,
        fullName: 'E2E Buyer',
        title: 'Purchase Manager',
        emailVerified: true,
        hasPassword: true,
        hasGoogleLinked: false,
      },
      activeOrganization: primaryOrg,
      organizations: [primaryOrg],
      csrfToken: 'csrf-e2e-token',
      googleAuthEnabled: false,
      demoMode: false,
    };
    return res.json(sessionState);
  });

  app.post('/api/auth/logout', (_req, res) => {
    sessionState = null;
    return res.json({ ok: true });
  });

  app.post('/api/invitations/accept', (req, res) => {
    if (!sessionState) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const token = String(req.body?.token || '');
    if (token === 'secret-retry-invite-token-e2e') {
      inviteAcceptAttempt += 1;
      if (inviteAcceptAttempt === 1) {
        return res.status(503).json({
          error: 'Temporary invitation service error. Please retry shortly.',
        });
      }
      sessionState = {
        ...sessionState,
        activeOrganization: joinedOrg,
        organizations: [primaryOrg, joinedOrg],
      };
      return res.json({
        ok: true,
        organization: joinedOrg,
      });
    }
    if (token === 'secret-expired-invite-token-e2e') {
      return res.status(400).json({
        error: 'This invitation is invalid or has expired.',
      });
    }
    return res.status(400).json({ error: 'Unknown invitation token.' });
  });

  app.get('/api/workspace', (_req, res) => {
    if (!sessionState || !sessionState.activeOrganization) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const active = sessionState.activeOrganization;
    return res.json(makeWorkspaceSnapshot(active.id, active.name, active.role));
  });

  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    resetServerState: () => {
      sessionState = null;
      inviteAcceptAttempt = 0;
    },
    close: async () => {
      await new Promise((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

async function runAuthInvitationBrowserE2E() {
  const chromium = await loadChromium();
  const srv = await startAuthUiTestServer();
  const browser = await chromium.launch({ headless: true });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        const url = msg.location()?.url || '';
        const isExpectedInviteStatus =
          url.includes('/api/invitations/accept') &&
          /^Failed to load resource: the server responded with a status of (400|503)\b/.test(text);
        if (!isExpectedInviteStatus) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    // 1. Registration with email dispatch failure feedback (AUD-P1-02)
    await page.goto(srv.baseUrl, { waitUntil: 'networkidle' });
    await page.getByText('Stop comparing supplier quotes across spreadsheets and PDFs.').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Sign In' }).first().click();
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.getByPlaceholder('Priya Sharma').fill('Asha Nair');
    await page.getByPlaceholder('Kalyani Fluid Systems Pvt. Ltd.').fill('Primary Procurement Co');
    await page.getByPlaceholder('priya@company.com').fill('asha@example.test');
    await page.locator('input[type="password"]').fill('ValidPass123!');
    await page.getByRole('button', { name: 'Create Account & Organization' }).click();

    await page
      .getByText(/Account created, but we could not send the verification email right now/i)
      .waitFor({ state: 'visible' });
    await page.getByText(/Verify your email address:/i).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Resend Verification Email' }).waitFor({ state: 'visible' });
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });

    // Sign out cleanly
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).waitFor({ state: 'visible' });

    // 2. Invitation acceptance failure visibility, Retry Invitation & zero raw token leak (AUD-P3-02)
    const retrySecretToken = 'secret-retry-invite-token-e2e';
    await page.goto(`${srv.baseUrl}/?invite=${retrySecretToken}`, { waitUntil: 'networkidle' });
    await page.getByText('Organization Invitation Detected').waitFor({ state: 'visible' });
    const initialBodyText = await page.locator('body').innerText();
    assert.equal(
      initialBodyText.includes(retrySecretToken),
      false,
      'Raw invitation token must never appear in visible UI text'
    );

    await page.getByPlaceholder('priya@company.com').fill('buyer@example.test');
    await page.locator('input[type="password"]').fill('ValidPass123!');
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();

    await page.getByText(/Signed in as .* Your session is active/i).waitFor({ state: 'visible' });
    await page.getByText('Unable to join invited organization').waitFor({ state: 'visible' });
    await page.getByText(/Temporary invitation service error/i).waitFor({ state: 'visible' });
    const errorBodyText = await page.locator('body').innerText();
    assert.equal(
      errorBodyText.includes(retrySecretToken),
      false,
      'Raw invitation token must never leak in error UI'
    );
    await page.getByRole('button', { name: 'Continue to Workspace' }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Retry Invitation' }).click();

    // Retry succeeds -> joined organization active in sidebar
    await page.getByText('Joined Procurement Co', { exact: true }).waitFor({ state: 'visible' });
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });

    // 3. Continue to Workspace fallback when invitation is expired/invalid (AUD-P3-02)
    srv.resetServerState();
    const expiredSecretToken = 'secret-expired-invite-token-e2e';
    await page.goto(`${srv.baseUrl}/?invite=${expiredSecretToken}`, { waitUntil: 'networkidle' });
    await page.getByText('Organization Invitation Detected').waitFor({ state: 'visible' });
    await page.getByPlaceholder('priya@company.com').fill('buyer@example.test');
    await page.locator('input[type="password"]').fill('ValidPass123!');
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();

    await page.getByText('Unable to join invited organization').waitFor({ state: 'visible' });
    await page.getByText(/This invitation is invalid or has expired/i).waitFor({ state: 'visible' });
    const expiredBodyText = await page.locator('body').innerText();
    assert.equal(
      expiredBodyText.includes(expiredSecretToken),
      false,
      'Expired invitation token must never leak in visible error text'
    );

    await page.getByRole('button', { name: 'Continue to Workspace' }).click();
    await page.getByText('Primary Procurement Co', { exact: true }).waitFor({ state: 'visible' });
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });

    // 4. Normal authenticated workspace navigation regression check
    await page.getByRole('button', { name: /RFQs & Quotes/i }).click();
    await page.getByText('RFQ-2026-0001').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Suppliers', exact: true }).click();
    await page.getByText('Apex Precision Castings').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Command Center', exact: true }).click();
    await page.getByText('Pre-PO Quotation Command Center').waitFor({ state: 'visible' });

    assert.deepEqual(pageErrors, [], `Unexpected pageerror events: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error messages: ${consoleErrors.join(' | ')}`);

    console.log('AUTH_INVITATION_BROWSER_E2E_PASSED', {
      checks: [
        'register_email_failure_feedback',
        'invitation_failure_visibility_session_preserved',
        'no_raw_invite_token_exposed',
        'retry_invitation_success',
        'continue_to_workspace_fallback',
        'workspace_navigation_regression',
      ],
    });
  } finally {
    await browser.close();
    await srv.close();
  }
}

runAuthInvitationBrowserE2E().catch((err) => {
  console.error('AUTH_INVITATION_BROWSER_E2E_FAILED:', err);
  process.exit(1);
});
