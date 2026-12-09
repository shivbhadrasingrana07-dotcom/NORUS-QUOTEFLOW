import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../server.ts';
import { sanitizeErrorMessage } from '../server/geminiExtractor.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { redactSensitiveText } from '../server/security.ts';

async function startEphemeralServer(app: Awaited<ReturnType<typeof createApp>>) {
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = srv.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        srv.closeAllConnections?.();
        srv.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('createApp honors programmatic options.appUrl in CORS allowlist', async () => {
  const app = await createApp({
    enableVite: false,
    demoMode: false,
    appUrl: 'https://portal.norus-pilot.example',
    rateLimitHmacSecret: 'test-only-hmac-secret-0123456789abcdef',
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
    db: {} as never,
    store: {
      resolveSession: async () => null,
      cleanupExpiredSessions: async () => 0,
    } as never,
  });

  const srv = await startEphemeralServer(app);
  try {
    const allowedRes = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: 'https://portal.norus-pilot.example' },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(
      allowedRes.headers.get('access-control-allow-origin'),
      'https://portal.norus-pilot.example'
    );

    const blockedRes = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-cross-origin.example' },
    });
    assert.equal(blockedRes.status, 403);
  } finally {
    await srv.close();
  }
});

test('server error logs redact secrets in register verification and forgot-password failure paths', async () => {
  const secretPgDsn = 'postgres://norus_user:SuperSecretPgPass123@10.0.0.5:5432/quoteflow';
  const secretBearer = 'Bearer re_test_secret_token_9876543210';

  const origNodeEnv = process.env.NODE_ENV;
  const origWarn = console.warn;
  const capturedLogs: string[] = [];
  console.warn = (...args: unknown[]) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };

  let srv: Awaited<ReturnType<typeof startEphemeralServer>> | null = null;
  try {
    // Monitoring intentionally suppresses console output when NODE_ENV=test;
    // temporarily switch to development inside this isolated process and always restore.
    process.env.NODE_ENV = 'development';

    const app = await createApp({
      enableVite: false,
      demoMode: false,
      appUrl: 'http://127.0.0.1:3000',
      rateLimitHmacSecret: 'test-only-hmac-secret-0123456789abcdef',
      rateLimitStore: new MemoryRateLimitStore(),
      demoRateLimitStore: new MemoryRateLimitStore(),
      db: {} as never,
      emailProvider: {
        mode: 'resend',
        send: async () => {
          throw new Error(`SMTP failure ${secretPgDsn} ${secretBearer}`);
        },
        getStatus: () => ({
          mode: 'resend',
          configured: true,
          senderValid: true,
        }),
      },
      store: {
        resolveSession: async () => null,
        registerWithPassword: async () => ({
          user: {
            id: 'usr-redact-1',
            email: 'buyer@example.test',
            fullName: 'Buyer',
            title: 'Manager',
            emailVerified: false,
            hasPassword: true,
            hasGoogleLinked: false,
          },
          activeOrganization: {
            id: 'org-redact-1',
            slug: 'redact-org',
            name: 'Redact Org',
            countryCode: 'IN',
            defaultCurrency: 'INR',
            taxRegime: 'INDIA_GST',
            defaultTaxCreditable: true,
            role: 'owner',
          },
          organizations: [],
          rawSessionToken: 'raw-sess-tok',
          csrfToken: 'csrf-tok',
          rawVerificationToken: 'raw-verify-tok',
        }),
        createPasswordResetToken: async () => ({
          email: 'buyer@example.test',
          fullName: 'Buyer',
          rawToken: 'raw-reset-tok',
        }),
      } as never,
    });

    srv = await startEphemeralServer(app);

    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'buyer@example.test',
        password: 'ValidPassword123!',
        fullName: 'Buyer',
        organizationName: 'Redact Org',
      }),
    });
    assert.equal(regRes.status, 201);

    const forgotRes = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.test' }),
    });
    assert.equal(forgotRes.status, 200);

    const combinedLogs = capturedLogs.join('\n');
    assert.ok(combinedLogs.includes('register_verification_email_failed'));
    assert.ok(combinedLogs.includes('forgot_password_email_failed'));
    assert.equal(combinedLogs.includes('SuperSecretPgPass123'), false);
    assert.equal(combinedLogs.includes('re_test_secret_token_9876543210'), false);
    assert.ok(combinedLogs.includes('[REDACTED]'));
  } finally {
    console.warn = origWarn;
    if (origNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = origNodeEnv;
    }
    if (srv) {
      await srv.close();
    }
  }
});

test('Gemini extractor and security log helpers redact all credential and DSN forms', () => {
  const sanitized = sanitizeErrorMessage(
    'Upstream AIzaSyDummyTestKey123456789012345 failed with postgres://u:SecretPass99@db.internal:5432/app and Bearer tok_abc123xyz789'
  );
  assert.equal(sanitized.includes('AIzaSyDummyTestKey'), false);
  assert.equal(sanitized.includes('SecretPass99'), false);
  assert.equal(sanitized.includes('tok_abc123xyz789'), false);
  assert.ok(sanitized.includes('[REDACTED]'));

  const extraRedacted = redactSensitiveText(
    'Webhook https://hooks.slack.com/services/T00/B00/SECRET_HOOK and SA {"private_key":"my-sa-secret-value-1234"} failed',
    {
      ERROR_WEBHOOK_URL: 'https://hooks.slack.com/services/T00/B00/SECRET_HOOK',
      FIREBASE_SERVICE_ACCOUNT_KEY: '{"private_key":"my-sa-secret-value-1234"}',
    }
  );
  assert.equal(extraRedacted.includes('SECRET_HOOK'), false);
  assert.equal(extraRedacted.includes('my-sa-secret-value-1234'), false);
});

test('runtime packaging, lockfile sync, and graceful server lifecycle contracts hold', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };

  assert.ok(pkg.scripts.start?.includes('tsx'), 'start script expects tsx');
  assert.ok(
    pkg.dependencies.tsx,
    'tsx must live in dependencies so npm ci --omit=dev && npm start succeeds'
  );
  assert.equal(pkg.devDependencies.tsx, undefined);

  for (const buildOnlyPkg of ['vite', '@vitejs/plugin-react', '@tailwindcss/vite', 'drizzle-kit']) {
    assert.equal(
      pkg.dependencies[buildOnlyPkg],
      undefined,
      `${buildOnlyPkg} must not be in runtime dependencies`
    );
    assert.ok(
      pkg.devDependencies[buildOnlyPkg],
      `${buildOnlyPkg} must remain in devDependencies`
    );
  }

  const lock = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'package-lock.json'), 'utf8')
  ) as {
    packages: Record<
      string,
      {
        version?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        dev?: boolean;
      }
    >;
  };
  assert.ok(
    lock.packages['']?.dependencies?.tsx,
    'package-lock.json root dependencies must include tsx'
  );
  assert.equal(
    lock.packages['']?.devDependencies?.tsx,
    undefined,
    'package-lock.json root devDependencies must not include tsx'
  );
  assert.equal(
    lock.packages['node_modules/tsx']?.dev,
    undefined,
    'package-lock.json node_modules/tsx must not be marked dev-only'
  );
  assert.equal(
    lock.packages['node_modules/dompurify']?.version,
    '3.5.1',
    'package-lock.json must resolve patched dompurify@3.5.1'
  );
  assert.equal(
    lock.packages['node_modules/websocket-driver']?.version,
    '0.8.3',
    'package-lock.json must resolve patched websocket-driver@0.8.3'
  );

  const rawBunLock = fs.readFileSync(path.resolve(process.cwd(), 'bun.lock'), 'utf8');
  const bunLock = JSON.parse(rawBunLock.replace(/,(\s*[}\]])/g, '$1')) as {
    workspaces: Record<
      string,
      {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      }
    >;
    packages: Record<string, [string, ...unknown[]]>;
  };
  assert.ok(
    bunLock.workspaces['']?.dependencies?.tsx,
    'bun.lock root dependencies must include tsx'
  );
  assert.equal(
    bunLock.workspaces['']?.devDependencies?.tsx,
    undefined,
    'bun.lock root devDependencies must not include tsx'
  );
  assert.equal(
    bunLock.packages.dompurify?.[0],
    'dompurify@3.5.1',
    'bun.lock must pin patched dompurify@3.5.1'
  );
  assert.equal(
    bunLock.packages['websocket-driver']?.[0],
    'websocket-driver@0.8.3',
    'bun.lock must pin patched websocket-driver@0.8.3'
  );

  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSource.includes('keepAliveTimeout = 65_000'));
  assert.ok(serverSource.includes('headersTimeout = 66_000'));
  assert.ok(serverSource.includes("process.once('SIGTERM'"));
  assert.ok(serverSource.includes('httpServer.closeIdleConnections?.()'));
});

test('frontend ErrorBoundary and keyboard/ARIA accessibility contracts hold', () => {
  const mainTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  assert.ok(mainTsx.includes('<ErrorBoundary>'));

  const modalTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RfqCreateModal.tsx'),
    'utf8'
  );
  assert.ok(modalTsx.includes('role="dialog"'));
  assert.ok(modalTsx.includes('aria-modal="true"'));
  assert.ok(modalTsx.includes("event.key === 'Escape'"));
  assert.ok(modalTsx.includes('role="alert"'));

  const editModalTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RfqEditModal.tsx'),
    'utf8'
  );
  assert.ok(editModalTsx.includes('role="dialog"'));
  assert.ok(editModalTsx.includes('aria-label={`Line ${idx + 1} Item Description`}'));
  assert.ok(editModalTsx.includes('aria-label={`Line ${idx + 1} Target Unit Price`}'));

  const sidebarTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Sidebar.tsx'),
    'utf8'
  );
  assert.ok(sidebarTsx.includes('aria-expanded={orgMenuOpen}'));
  assert.ok(sidebarTsx.includes('aria-haspopup="menu"'));
  assert.ok(sidebarTsx.includes("event.key === 'Escape'"));
  assert.ok(sidebarTsx.includes('role="dialog"'));

  const matrixTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ComparisonMatrixPane.tsx'),
    'utf8'
  );
  assert.ok(matrixTsx.includes('aria-label={`Select ${sup?.name || q.supplierId} for ${item.description}`}'));

  const dashboardTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/DashboardView.tsx'),
    'utf8'
  );
  assert.ok(dashboardTsx.includes('tabIndex={0}'));
  assert.ok(dashboardTsx.includes("e.key === 'Enter' || e.key === ' '"));

  const authTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AuthView.tsx'),
    'utf8'
  );
  assert.ok(authTsx.includes('htmlFor="auth-login-email"'));
  assert.ok(authTsx.includes('role="alert"'));
  assert.ok(authTsx.includes('aria-pressed={showPassword}'));

  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appTsx.includes('href="#main-content"'));
  assert.ok(appTsx.includes('id="main-content"'));

  const publicLayoutTsx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/public/PublicLayout.tsx'),
    'utf8'
  );
  assert.ok(publicLayoutTsx.includes('href="#main-content"'));
  assert.ok(publicLayoutTsx.includes('id="main-content"'));
});

test('container packaging and CI workflow contracts preserve build devDeps and omit-dev runtime', () => {
  const dockerfile = fs.readFileSync(path.resolve(process.cwd(), 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('NODE_ENV=production'));
  assert.ok(dockerfile.includes('npm ci --include=dev --ignore-scripts'));
  assert.ok(dockerfile.includes('npm ci --omit=dev --ignore-scripts'));
  assert.ok(dockerfile.includes('USER node'));
  assert.ok(dockerfile.includes('HEALTHCHECK'));

  const ciWorkflow = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/ci.yml'),
    'utf8'
  );
  const includeDevCount = (ciWorkflow.match(/npm ci --include=dev/g) || []).length;
  assert.equal(
    includeDevCount,
    3,
    'Expected verify, browser-e2e, and prod-csp-pg-e2e jobs to run npm ci --include=dev'
  );
  assert.equal(
    /^\s*run:\s*npm ci\s*$/m.test(ciWorkflow),
    false,
    'CI jobs must not invoke bare `npm ci` without --include=dev'
  );
  assert.equal(
    ciWorkflow.includes('npm install --no-save playwright'),
    false,
    'Playwright install must pass --include=dev so NODE_ENV=production never prunes Vite before build'
  );
  assert.equal(
    (ciWorkflow.match(/npm install --no-save --include=dev playwright/g) || []).length,
    2
  );

  const dockerignore = fs.readFileSync(path.resolve(process.cwd(), '.dockerignore'), 'utf8');
  assert.ok(dockerignore.includes('.env'));
  assert.ok(dockerignore.includes('node_modules'));

  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/favicon.svg')),
    true,
    'public/favicon.svg must exist for production branding'
  );
});

