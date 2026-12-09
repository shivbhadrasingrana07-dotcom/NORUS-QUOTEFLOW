import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { buildProductionCspPolicy, createApp } from '../server.ts';
import {
  ExtractionServiceError,
  extractQuotationWithTelemetry,
  normalizeGeminiUsageMetadata,
} from '../server/geminiExtractor.ts';
import {
  LocalPrivateStorageProvider,
  S3CompatibleStorageProvider,
  type ObjectStorageProvider,
} from '../server/objectStorage.ts';
import type { PgDataStore } from '../server/pgStore.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { createInitialWorkspaceState } from '../server/seedData.ts';
import { runStagingPreflight } from '../server/stagingPreflight.ts';
import {
  assertDirectPostgresForAdvisoryLocks,
  DEFAULT_SQL_POOL_MAX,
  evaluatePoolCapacityForTier,
} from '../src/db/index.ts';
import type { AiTokenUsageTelemetry } from '../src/types.ts';
import { createMinimalValidPng } from './_helpers.ts';

const tempDirs: string[] = [];

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function buildStagingEnvForPhase3bTests(): Record<string, string> {
  return {
    NODE_ENV: 'production',
    DEPLOY_ENV: 'staging',
    DEMO_MODE: 'false',
    APP_URL: 'https://staging.norus-quoteflow.example.net',
    ALLOWED_ORIGINS: 'https://staging.norus-quoteflow.example.net',
    DEFAULT_NEW_ORG_PLAN: 'starter',
    SESSION_SECRET: 'staging-session-secret-0123456789abcdef0123456789abcdef',
    RATE_LIMIT_HMAC_SECRET: 'staging-rl-hmac-secret-fedcba9876543210fedcba9876543210',
    SQL_HOST: '/cloudsql/norus-proj:asia-south1:norus-staging-pg16',
    SQL_PORT: '5432',
    SQL_DB_NAME: 'quoteflow_staging',
    SQL_USER: 'norus_staging_app',
    SQL_PASSWORD: 'SuperSecretStagingDbPassword#9911!',
    STORAGE_PROVIDER: 's3',
    S3_ENDPOINT: 'https://r2-staging.example.net',
    S3_REGION: 'auto',
    S3_BUCKET: 'norus-quoteflow-staging-private',
    S3_ACCESS_KEY_ID: 'STAGING_ACCESS_KEY_12345',
    S3_SECRET_ACCESS_KEY: 'SuperSecretStagingS3AccessKey#8822!',
    RESEND_API_KEY: 're_live_StagingResendKeySecret_77334455',
    EMAIL_FROM: 'NORUS QUOTEFLOW Staging <noreply@staging.norus-quoteflow.example.net>',
    CONTACT_NOTIFICATION_EMAIL: 'staging-ops@norus-quoteflow.example.net',
    GEMINI_API_KEY: 'AIzaSyFakeStagingTestKeyValueForUnitChecks1234567890',
    CSP_MODE: 'enforce',
    TRUST_PROXY_HOPS: '1',
    COOKIE_SAMESITE: 'lax',
    ERROR_WEBHOOK_URL: 'https://hooks.slack.com/services/T000/B000/StagingAlertWebhook',
    MAINTENANCE_INTERVAL_MINUTES: '360',
  };
}

function createAuthMockStore() {
  const ws = createInitialWorkspaceState();
  const rfq = ws.rfqs[0];
  const supplier = ws.suppliers[0];
  return {
    ws,
    rfq,
    supplier,
    store: {
      async getSessionContext(token: string) {
        if (token !== 'unit-session-token') return null;
        return {
          sessionId: 'sess-p3b',
          csrfToken: 'unit-csrf-token',
          user: {
            id: 'user-p3b',
            email: 'buyer@example.com',
            fullName: 'Phase3B Buyer',
            title: 'Buyer',
            emailVerified: true,
            hasPassword: true,
            hasGoogleLinked: false,
          },
          activeOrganization: {
            id: 'org-p3b',
            slug: 'org-p3b',
            name: 'Phase3B Mfg Org',
            countryCode: 'IN',
            defaultCurrency: 'INR' as const,
            taxRegime: 'INDIA_GST' as const,
            defaultTaxCreditable: true,
            role: 'buyer' as const,
            planTier: 'starter' as const,
          },
          organizations: [],
        };
      },
      async getStoredDocumentForOrg(orgId: string, docId: string) {
        if (orgId !== 'org-p3b' || docId !== 'doc-pdf-p3b') return null;
        return {
          id: 'doc-pdf-p3b',
          organizationId: 'org-p3b',
          uploadedByUserId: 'user-p3b',
          storageProvider: 'local' as const,
          storageKey: 'orgs/org-p3b/docs/doc-pdf-p3b/valve-quote.pdf',
          originalFilename: 'valve-quote.pdf',
          mimeType: 'application/pdf',
          byteSize: 19,
          sha256: 'abc',
          createdAt: new Date().toISOString(),
        };
      },
    } as unknown as PgDataStore,
  };
}

test('E.2 CSP PDF preview includes exact trusted S3 origin in frame-src without wildcards and enforces on HTTP responses', async () => {
  const policy = buildProductionCspPolicy({
    S3_ENDPOINT: 'https://r2-staging.example.net/bucket-path',
    FIREBASE_AUTH_DOMAIN: 'favorable-emblem-zxq1s.firebaseapp.com',
  });

  const frameDirective = policy
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('frame-src '))!;
  assert.ok(frameDirective, 'frame-src directive must exist');
  assert.ok(frameDirective.includes("'self'"));
  assert.ok(frameDirective.includes('blob:'));
  assert.ok(frameDirective.includes('https://r2-staging.example.net'));
  assert.ok(frameDirective.includes('https://favorable-emblem-zxq1s.firebaseapp.com'));
  assert.ok(frameDirective.includes('https://accounts.google.com'));
  assert.equal(frameDirective.includes('/bucket-path'), false, 'frame-src must keep origin only');
  assert.equal(policy.includes('*'), false, 'production CSP must never contain * wildcards');
  assert.equal(policy.includes("'unsafe-eval'"), false);
  assert.ok(policy.includes("object-src 'none'"));

  // Malformed, wildcard, placeholder, or non-HTTP schemes are ignored cleanly
  const sanitized = buildProductionCspPolicy({
    S3_ENDPOINT: 'https://*.r2.cloudflarestorage.com',
    FIREBASE_AUTH_DOMAIN: '*.evil.example.com',
  });
  assert.equal(sanitized.includes('cloudflarestorage.com'), false);
  assert.equal(sanitized.includes('evil.example.com'), false);
  assert.equal(sanitized.includes('*'), false);

  const prevS3Endpoint = process.env.S3_ENDPOINT;
  const prevCspMode = process.env.CSP_MODE;
  process.env.S3_ENDPOINT = 'https://storage.googleapis.com';
  process.env.CSP_MODE = 'enforce';
  try {
    const { store } = createAuthMockStore();
    const mockStorage: ObjectStorageProvider = {
      mode: 'local',
      async putObject() {},
      async getObject() {
        return { buffer: Buffer.from('%PDF-1.4\n'), contentType: 'application/pdf' };
      },
      async deleteObject() {},
      async createSignedDownloadUrl() {
        return { url: '/signed', expiresAt: new Date().toISOString() };
      },
      async checkReadiness() {
        return { ok: true };
      },
    };
    const app = await createApp({
      enableVite: false,
      demoMode: false,
      db: {} as never,
      rateLimitStore: new MemoryRateLimitStore(),
      store,
      storageProvider: mockStorage,
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(res.status, 200);
      const header = res.headers.get('content-security-policy') || '';
      assert.ok(header.includes('frame-src'));
      assert.ok(header.includes('https://storage.googleapis.com'));
      assert.ok(header.includes("object-src 'none'"));
      assert.equal(header.includes('*'), false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    if (prevS3Endpoint === undefined) delete process.env.S3_ENDPOINT;
    else process.env.S3_ENDPOINT = prevS3Endpoint;
    if (prevCspMode === undefined) delete process.env.CSP_MODE;
    else process.env.CSP_MODE = prevCspMode;
  }
});

test('E.1 S3CompatibleStorageProvider checkReadiness passes on 200/404 and fails closed on 403/500/timeout', async () => {
  const s3 = new S3CompatibleStorageProvider({
    endpoint: 'https://r2-staging.example.net',
    region: 'auto',
    bucket: 'norus-staging',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    readinessTimeoutMs: 50,
  });

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('ok', { status: 200 })) as typeof fetch;
    assert.deepEqual(await s3.checkReadiness(), { ok: true });

    globalThis.fetch = (async () => new Response('missing', { status: 404 })) as typeof fetch;
    assert.deepEqual(await s3.checkReadiness(), { ok: true });

    globalThis.fetch = (async () => new Response('AccessDenied', { status: 403 })) as typeof fetch;
    const denied = await s3.checkReadiness();
    assert.equal(denied.ok, false);
    assert.match(denied.error || '', /403/);
    assert.match(denied.error || '', /\.healthcheck/);

    globalThis.fetch = (async () => new Response('InternalError', { status: 500 })) as typeof fetch;
    const err500 = await s3.checkReadiness();
    assert.equal(err500.ok, false);
    assert.match(err500.error || '', /500/);

    globalThis.fetch = (async (_url, init) => {
      await new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          rej(abortErr);
        });
      });
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    const timedOut = await s3.checkReadiness();
    assert.equal(timedOut.ok, false);
    assert.match(timedOut.error || '', /timed out/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('E.5 SQL pool sizing keeps prod default 10, models Cloud SQL max_connections ceilings, and flags risky staging pools', () => {
  assert.equal(DEFAULT_SQL_POOL_MAX, 10);

  const safeMicro = evaluatePoolCapacityForTier({
    tier: 'db-f1-micro',
    poolMax: 5,
    maxInstances: 3,
  });
  assert.equal(safeMicro.safe, true);
  assert.equal(safeMicro.totalAppConnections, 15);
  assert.equal(safeMicro.maxConnections, 25);

  const unsafeMicro = evaluatePoolCapacityForTier({
    tier: 'db-f1-micro',
    poolMax: 10,
    maxInstances: 3,
  });
  assert.equal(unsafeMicro.safe, false);
  assert.equal(unsafeMicro.totalAppConnections, 30);

  const pilotDed = evaluatePoolCapacityForTier({
    tier: 'db-custom-1-3840',
    poolMax: 10,
    maxInstances: 8,
  });
  assert.equal(pilotDed.safe, true);
  assert.equal(pilotDed.maxConnections, 100);

  const envSafe = { ...buildStagingEnvForPhase3bTests(), SQL_POOL_MAX: '5' };
  const reportSafe = runStagingPreflight({ env: envSafe, targetEnv: 'staging' });
  assert.equal(
    reportSafe.checks.find((c) => c.id === 'database_pool_config')?.status,
    'PASS'
  );

  const envWarn = { ...buildStagingEnvForPhase3bTests(), SQL_POOL_MAX: '10' };
  const reportWarn = runStagingPreflight({ env: envWarn, targetEnv: 'staging' });
  assert.equal(
    reportWarn.checks.find((c) => c.id === 'database_pool_config')?.status,
    'WARNING'
  );

  const envBad = { ...buildStagingEnvForPhase3bTests(), SQL_POOL_MAX: '0' };
  const reportBad = runStagingPreflight({ env: envBad, targetEnv: 'staging' });
  assert.equal(
    reportBad.checks.find((c) => c.id === 'database_pool_config')?.status,
    'FAIL'
  );
  assert.equal(reportBad.summary.readyForConfigGate, false);
});

test('E.6 PgBouncer -pooler endpoints fail closed for advisory-locked migrations & maintenance across CLI, HTTP, and preflight', async () => {
  assert.throws(
    () =>
      assertDirectPostgresForAdvisoryLocks(
        { SQL_HOST: 'ep-rough-river-12345-pooler.ap-southeast-1.aws.neon.tech' },
        'db:migrate:apply'
      ),
    /advisory locks.*-pooler/i
  );
  assert.doesNotThrow(() =>
    assertDirectPostgresForAdvisoryLocks(
      { SQL_HOST: 'ep-rough-river-12345.ap-southeast-1.aws.neon.tech' },
      'db:migrate:apply'
    )
  );
  assert.doesNotThrow(() =>
    assertDirectPostgresForAdvisoryLocks(
      { SQL_HOST: '/cloudsql/proj:asia-south1:norus-staging-pg16' },
      'ops:maintenance'
    )
  );

  const poolerWarn = runStagingPreflight({
    env: {
      ...buildStagingEnvForPhase3bTests(),
      SQL_HOST: 'ep-staging-pooler.ap-southeast-1.aws.neon.tech',
      SQL_SSL: 'true',
      MAINTENANCE_INTERVAL_MINUTES: '0',
    },
    targetEnv: 'staging',
  });
  assert.equal(
    poolerWarn.checks.find((c) => c.id === 'monitoring_maintenance_schedule')?.status,
    'WARNING'
  );

  const poolerFail = runStagingPreflight({
    env: {
      ...buildStagingEnvForPhase3bTests(),
      SQL_HOST: 'ep-staging-pooler.ap-southeast-1.aws.neon.tech',
      SQL_SSL: 'true',
      MAINTENANCE_INTERVAL_MINUTES: '360',
    },
    targetEnv: 'staging',
  });
  assert.equal(
    poolerFail.checks.find((c) => c.id === 'monitoring_maintenance_schedule')?.status,
    'FAIL'
  );

  // Verify HTTP POST /api/ops/maintenance rejects -pooler endpoints cleanly without connecting
  const secretToken = 'maint-p3b-secret-0123456789abcdef0123456789abcdef';
  const prevEnv = {
    MAINTENANCE_WEBHOOK_TOKEN: process.env.MAINTENANCE_WEBHOOK_TOKEN,
    SQL_HOST: process.env.SQL_HOST,
    SQL_USER: process.env.SQL_USER,
    SQL_PASSWORD: process.env.SQL_PASSWORD,
    SQL_DB_NAME: process.env.SQL_DB_NAME,
  };
  process.env.MAINTENANCE_WEBHOOK_TOKEN = secretToken;
  process.env.SQL_HOST = 'ep-unit-pooler.ap-southeast-1.aws.neon.tech';
  process.env.SQL_USER = 'norus_app';
  process.env.SQL_PASSWORD = 'UnitTestPassword123!';
  process.env.SQL_DB_NAME = 'quoteflow_staging';
  try {
    const { store } = createAuthMockStore();
    const mockStorage: ObjectStorageProvider = {
      mode: 'local',
      async putObject() {},
      async getObject() {
        return { buffer: Buffer.alloc(0) };
      },
      async deleteObject() {},
      async createSignedDownloadUrl() {
        return { url: '/signed', expiresAt: new Date().toISOString() };
      },
      async checkReadiness() {
        return { ok: true };
      },
    };
    const app = await createApp({
      enableVite: false,
      demoMode: false,
      rateLimitStore: new MemoryRateLimitStore(),
      store,
      storageProvider: mockStorage,
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/ops/maintenance`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretToken}` },
      });
      assert.equal(res.status, 503);
      const body = (await res.json()) as { error: string };
      assert.match(body.error, /PgBouncer.*-pooler/i);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  // Verify migration & maintenance CLIs reject -pooler hosts before touching network
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const cliEnv = {
    ...process.env,
    SQL_HOST: 'ep-unit-pooler.ap-southeast-1.aws.neon.tech',
    SQL_USER: 'norus_app',
    SQL_PASSWORD: 'UnitTestPassword123!',
    SQL_DB_NAME: 'quoteflow_staging',
  };
  const migRes = spawnSync(tsxBin, ['scripts/apply-pg-migrations.ts', '--apply', '--target=staging', '--confirm-backup-id=bk-1'], {
    env: cliEnv,
    encoding: 'utf8',
  });
  assert.notEqual(migRes.status, 0);
  assert.match(`${migRes.stdout}\n${migRes.stderr}`, /advisory locks.*-pooler/i);

  const maintRes = spawnSync(tsxBin, ['scripts/run-maintenance.ts'], {
    env: cliEnv,
    encoding: 'utf8',
  });
  assert.notEqual(maintRes.status, 0);
  assert.match(`${maintRes.stdout}\n${maintRes.stderr}`, /advisory locks.*-pooler/i);
});

test('E.3 Document signed-url and content support ?disposition=attachment across S3 presigned URLs, authenticated tenant docs, and demo docs', async () => {
  const s3 = new S3CompatibleStorageProvider({
    endpoint: 'https://r2-staging.example.net',
    region: 'auto',
    bucket: 'norus-staging',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  });
  const s3Inline = await s3.createSignedDownloadUrl({
    documentId: 'doc-1',
    storageKey: 'orgs/o/docs/doc-1/quote.pdf',
    organizationId: 'o',
    filename: 'quote.pdf',
  });
  assert.equal(
    new URL(s3Inline.url).searchParams.get('response-content-disposition'),
    'inline; filename="quote.pdf"'
  );
  const s3Attach = await s3.createSignedDownloadUrl({
    documentId: 'doc-1',
    storageKey: 'orgs/o/docs/doc-1/quote.pdf',
    organizationId: 'o',
    filename: 'quote.pdf',
    disposition: 'attachment',
  });
  assert.equal(
    new URL(s3Attach.url).searchParams.get('response-content-disposition'),
    'attachment; filename="quote.pdf"'
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'norus-p3b-doc-'));
  tempDirs.push(tmpDir);
  const localProvider = new LocalPrivateStorageProvider(tmpDir);
  await localProvider.putObject({
    key: 'orgs/org-p3b/docs/doc-pdf-p3b/valve-quote.pdf',
    buffer: Buffer.from('%PDF-1.4\np3b-doc\n', 'utf8'),
    contentType: 'application/pdf',
  });

  const { store } = createAuthMockStore();
  const app = await createApp({
    enableVite: false,
    demoMode: true,
    db: {} as never,
    rateLimitStore: new MemoryRateLimitStore(),
    store,
    storageProvider: localProvider,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const inlineSigned = await fetch(`${baseUrl}/api/documents/doc-pdf-p3b/signed-url`, {
      headers: { Cookie: 'nf_session=unit-session-token' },
    });
    assert.equal(inlineSigned.status, 200);
    const inlineJson = (await inlineSigned.json()) as { url: string };
    assert.equal(inlineJson.url.includes('disposition=attachment'), false);
    const inlineContent = await fetch(`${baseUrl}${inlineJson.url}`);
    assert.equal(inlineContent.status, 200);
    assert.equal(
      inlineContent.headers.get('content-disposition'),
      'inline; filename="valve-quote.pdf"'
    );

    const attachSigned = await fetch(
      `${baseUrl}/api/documents/doc-pdf-p3b/signed-url?disposition=attachment`,
      { headers: { Cookie: 'nf_session=unit-session-token' } }
    );
    assert.equal(attachSigned.status, 200);
    const attachJson = (await attachSigned.json()) as { url: string };
    assert.equal(attachJson.url.includes('disposition=attachment'), true);
    const attachContent = await fetch(`${baseUrl}${attachJson.url}`);
    assert.equal(attachContent.status, 200);
    assert.equal(
      attachContent.headers.get('content-disposition'),
      'attachment; filename="valve-quote.pdf"'
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('E.8 Gemini extraction timeouts and retry failures explicitly record usageAvailable=false with null tokens and never fabricate costs', async () => {
  const ws = createInitialWorkspaceState();
  const rfq = ws.rfqs[0];
  const supplier = ws.suppliers[0];

  // 1. Timeout (504) attaches explicit null/unavailable telemetry
  await assert.rejects(
    () =>
      extractQuotationWithTelemetry({
        rfq,
        supplierId: supplier.id,
        settings: ws.settings,
        documentName: 'slow-quote.png',
        mimeType: 'image/png',
        fileBuffer: createMinimalValidPng(),
        timeoutMs: 20,
        generateContentOverride: async () => {
          await new Promise((r) => setTimeout(r, 80));
          return { text: '{}' };
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof ExtractionServiceError);
      assert.equal(err.statusCode, 504);
      assert.equal(err.tokenUsage?.usageAvailable, false);
      assert.equal(err.tokenUsage?.promptTokenCount, null);
      assert.equal(err.tokenUsage?.candidatesTokenCount, null);
      assert.equal(err.tokenUsage?.totalTokenCount, null);
      assert.equal(err.tokenUsage?.thoughtsTokenCount, null);
      return true;
    }
  );

  // 2. Non-transient / 429 retry exhaustion attaches explicit null/unavailable telemetry
  const prevMaxRetries = process.env.AI_MAX_RETRIES;
  process.env.AI_MAX_RETRIES = '0';
  try {
    await assert.rejects(
      () =>
        extractQuotationWithTelemetry({
          rfq,
          supplierId: supplier.id,
          settings: ws.settings,
          documentName: 'rate-limit.png',
          mimeType: 'image/png',
          fileBuffer: createMinimalValidPng(),
          generateContentOverride: async () => {
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof ExtractionServiceError);
        assert.equal(err.statusCode, 429);
        assert.equal(err.tokenUsage?.usageAvailable, false);
        assert.equal(err.tokenUsage?.totalTokenCount, null);
        return true;
      }
    );
  } finally {
    if (prevMaxRetries === undefined) delete process.env.AI_MAX_RETRIES;
    else process.env.AI_MAX_RETRIES = prevMaxRetries;
  }

  // 3. Invalid/missing metadata never fabricates counts
  const missingMeta = normalizeGeminiUsageMetadata(undefined);
  assert.equal(missingMeta.usageAvailable, false);
  assert.equal(missingMeta.promptTokenCount, null);
  assert.equal(missingMeta.candidatesTokenCount, null);
  assert.equal(missingMeta.totalTokenCount, null);

  // 4. Route rollback preserves real metadata on invalid JSON while keeping usageAvailable=false on 504/429
  const releasedCalls: Array<{ reservationId: string; tokenUsage: AiTokenUsageTelemetry | null | undefined }> = [];
  let seq = 0;
  let behavior: 'bad_json_with_usage' | 'timeout_504' | 'rate_limit_429' = 'bad_json_with_usage';
  const spyStore = {
    async getSessionContext(token: string) {
      return createAuthMockStore().store.getSessionContext(token);
    },
    async getExtractionContext() {
      return { rfq, settings: ws.settings, supplierName: supplier.name };
    },
    async reserveExtractionAndStorageQuota() {
      seq += 1;
      return { kind: 'reserved' as const, reservationId: `res-e8-${seq}`, periodMonth: '2026-12' };
    },
    async saveExtractedQuotation() {
      throw new Error('should not persist on failure');
    },
    async releaseExtractionReservation(params: {
      reservationId: string;
      tokenUsage?: AiTokenUsageTelemetry | null;
    }) {
      releasedCalls.push({ reservationId: params.reservationId, tokenUsage: params.tokenUsage });
    },
  } as unknown as PgDataStore;

  const mockStorage: ObjectStorageProvider = {
    mode: 'local',
    async putObject() {},
    async getObject() {
      return { buffer: Buffer.alloc(0) };
    },
    async deleteObject() {},
    async createSignedDownloadUrl() {
      return { url: '/signed', expiresAt: new Date().toISOString() };
    },
    async checkReadiness() {
      return { ok: true };
    },
  };

  const prevMaxRetriesEnv = process.env.AI_MAX_RETRIES;
  process.env.AI_MAX_RETRIES = '0';
  const prevWarn = console.warn;
  const capturedLogs: Array<Record<string, unknown>> = [];
  console.warn = (line?: unknown, ...rest: unknown[]) => {
    if (typeof line === 'string' && line.startsWith('{')) {
      try {
        capturedLogs.push(JSON.parse(line) as Record<string, unknown>);
        return;
      } catch {
        // ignore non-json
      }
    }
    prevWarn(line, ...rest);
  };

  const app = await createApp({
    enableVite: false,
    demoMode: false,
    db: {} as never,
    rateLimitStore: new MemoryRateLimitStore(),
    store: spyStore,
    storageProvider: mockStorage,
    generateContentOverride: async () => {
      if (behavior === 'timeout_504') {
        throw new ExtractionServiceError('AI extraction timed out.', 504);
      }
      if (behavior === 'rate_limit_429') {
        throw new Error('429 RESOURCE_EXHAUSTED');
      }
      return {
        text: 'not valid json',
        usageMetadata: {
          promptTokenCount: 180,
          candidatesTokenCount: 40,
          totalTokenCount: 220,
          thoughtsTokenCount: 0,
        },
      };
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const postPng = () => {
    const form = new FormData();
    form.set('supplierId', supplier.id);
    form.set(
      'file',
      new Blob([new Uint8Array(createMinimalValidPng())], { type: 'image/png' }),
      'quote.png'
    );
    return fetch(`http://127.0.0.1:${port}/api/rfqs/${rfq.id}/quotes/extract`, {
      method: 'POST',
      headers: {
        Cookie: 'nf_session=unit-session-token',
        'X-CSRF-Token': 'unit-csrf-token',
      },
      body: form,
    });
  };

  try {
    behavior = 'bad_json_with_usage';
    const rBadJson = await postPng();
    assert.equal(rBadJson.status, 502);
    assert.equal(releasedCalls[0].tokenUsage?.usageAvailable, true);
    assert.equal(releasedCalls[0].tokenUsage?.totalTokenCount, 220);

    behavior = 'timeout_504';
    const rTimeout = await postPng();
    assert.equal(rTimeout.status, 504);
    assert.equal(releasedCalls[1].tokenUsage?.usageAvailable, false);
    assert.equal(releasedCalls[1].tokenUsage?.totalTokenCount, null);

    behavior = 'rate_limit_429';
    const rRateLimit = await postPng();
    assert.equal(rRateLimit.status, 429);
    assert.equal(releasedCalls[2].tokenUsage?.usageAvailable, false);
    assert.equal(releasedCalls[2].tokenUsage?.totalTokenCount, null);

    const failureLogs = capturedLogs.filter((l) => l.event === 'ai_extraction_failed');
    assert.equal(failureLogs.length, 3);
    assert.equal(failureLogs[0].usageAvailable, true);
    assert.equal(failureLogs[0].totalTokenCount, 220);
    assert.equal(failureLogs[1].statusCode, 504);
    assert.equal(failureLogs[1].usageAvailable, false);
    assert.equal(failureLogs[1].totalTokenCount, null);
    assert.equal(failureLogs[2].statusCode, 429);
    assert.equal(failureLogs[2].usageAvailable, false);
    assert.equal(failureLogs[2].totalTokenCount, null);
  } finally {
    console.warn = prevWarn;
    if (prevMaxRetriesEnv === undefined) delete process.env.AI_MAX_RETRIES;
    else process.env.AI_MAX_RETRIES = prevMaxRetriesEnv;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});
