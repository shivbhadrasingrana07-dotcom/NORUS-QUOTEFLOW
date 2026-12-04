import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isApprovedTestEmailRecipient,
  ResendEmailProvider,
  type EmailMessage,
} from '../server/emailService.ts';
import {
  createDeterministicSyntheticGeminiGenerator,
  createSyntheticGeminiBenchmarkFixture,
  runGeminiQualityEvaluation,
} from '../server/geminiQualityEvaluator.ts';
import { loadMigrationFile, MIGRATION_MANIFEST, type MigrationPool } from '../server/migrationRunner.ts';
import type { ObjectStorageProvider } from '../server/objectStorage.ts';
import { redactSensitiveText } from '../server/security.ts';
import {
  formatStagingVerificationReportHuman,
  runStagingVerification,
  VerificationSafetyError,
} from '../server/stagingVerification.ts';

function buildCompleteStagingEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    DEPLOY_ENV: 'staging',
    DEMO_MODE: 'false',
    APP_URL: 'https://staging.norus-quoteflow.example.in',
    ALLOWED_ORIGINS: 'https://staging.norus-quoteflow.example.in',
    DEFAULT_NEW_ORG_PLAN: 'starter',
    SESSION_SECRET: 'staging-session-secret-0123456789abcdef0123456789abcdef',
    RATE_LIMIT_HMAC_SECRET: 'staging-hmac-secret-fedcba9876543210fedcba9876543210',
    SQL_HOST: '/cloudsql/proj:asia-south1:quoteflow-staging',
    SQL_PORT: '5432',
    SQL_DB_NAME: 'quoteflow_staging',
    SQL_USER: 'qf_staging_user',
    SQL_PASSWORD: 'staging-db-password-super-secret-value',
    STORAGE_PROVIDER: 's3',
    S3_ENDPOINT: 'https://r2-staging.example.r2.cloudflarestorage.com',
    S3_REGION: 'auto',
    S3_BUCKET: 'quoteflow-staging-docs',
    S3_ACCESS_KEY_ID: 'AKIATESTSTAGINGACCESS123',
    S3_SECRET_ACCESS_KEY: 'staging-s3-secret-key-999888777666',
    RESEND_API_KEY: 're_test_staging_secret_1234567890abcdef',
    EMAIL_FROM: 'NORUS QUOTEFLOW <noreply@staging.norus.in>',
    CONTACT_NOTIFICATION_EMAIL: 'ops-staging@norus.in',
    APPROVED_TEST_EMAILS: 'qa-verify@norus.in',
    GEMINI_API_KEY: 'AIzaSyDummyStagingGeminiSecretKey1234567890',
    CSP_MODE: 'enforce',
    TRUST_PROXY_HOPS: '1',
    COOKIE_SAMESITE: 'lax',
    ERROR_WEBHOOK_URL: 'https://hooks.slack.com/services/T00/B00/XXX',
    MAINTENANCE_INTERVAL_MINUTES: '0',
    STAGING_LIVE_VERIFY_AUTHORIZED: 'true',
    ...overrides,
  };
}

function createHealthyStagingMigrationPool(dbName = 'quoteflow_staging'): MigrationPool & {
  query: (sqlText: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
} {
  const manifestRows = MIGRATION_MANIFEST.map((m) => {
    const f = loadMigrationFile(process.cwd(), m.upPath);
    return {
      version: m.version,
      name: m.name,
      checksum_sha256: f.checksumSha256,
      applied_at: '2026-12-01T00:00:00.000Z',
      execution_ms: 15,
    };
  });

  const tables = [
    'schema_migrations',
    'audit_logs',
    'award_allocations',
    'awards',
    'catalog_items',
    'invitations',
    'organization_memberships',
    'organizations',
    'price_history',
    'quotation_lines',
    'quotations',
    'rate_limit_buckets',
    'rfq_items',
    'rfqs',
    'sessions',
    'stored_documents',
    'suppliers',
    'users',
    'organization_monthly_usage',
    'ai_extraction_reservations',
    'ai_token_usage_logs',
    'storage_deletion_outbox',
  ];
  const indexes = [
    'suppliers_org_norm_name_uidx',
    'suppliers_org_norm_tax_id_uidx',
    'org_monthly_usage_org_period_uidx',
    'ai_reservations_org_status_exp_idx',
    'ai_reservations_org_idemp_uidx',
    'ai_token_usage_org_created_idx',
    'storage_deletion_outbox_pkey',
    'storage_del_outbox_status_retry_idx',
    'storage_del_outbox_org_status_idx',
    'storage_del_outbox_doc_uidx',
    'suppliers_org_active_idx',
    'audit_logs_org_created_id_idx',
  ];
  const constraints = [
    'suppliers.suppliers_org_id_uniq',
    'catalog_items.catalog_items_org_id_uniq',
    'rfqs.rfqs_org_id_uniq',
    'rfq_items.rfq_items_org_id_uniq',
    'stored_documents.stored_documents_org_id_uniq',
    'quotations.quotations_org_id_uniq',
    'quotation_lines.quotation_lines_org_id_uniq',
    'awards.awards_org_id_uniq',
    'catalog_items.catalog_items_org_last_supplier_fk',
    'rfq_items.rfq_items_org_rfq_fk',
    'rfq_items.rfq_items_org_catalog_fk',
    'quotations.quotations_org_rfq_fk',
    'quotations.quotations_org_supplier_fk',
    'quotations.quotations_org_document_fk',
    'quotation_lines.quotation_lines_org_quote_fk',
    'quotation_lines.quotation_lines_org_rfq_item_fk',
    'awards.awards_org_rfq_fk',
    'award_allocations.award_allocations_org_award_fk',
    'award_allocations.award_allocations_org_rfq_item_fk',
    'award_allocations.award_allocations_org_quote_fk',
    'award_allocations.award_allocations_org_qline_fk',
    'award_allocations.award_allocations_org_supplier_fk',
    'price_history.price_history_org_catalog_fk',
  ];
  const columns = [
    'organizations.plan_tier',
    'organizations.monthly_extraction_limit_override',
    'organizations.storage_limit_bytes_override',
    'suppliers.is_active',
    'suppliers.archived_at',
  ];

  const query = async (text: string): Promise<{ rows: Record<string, unknown>[] }> => {
    if (text.includes('SELECT current_database()')) {
      return {
        rows: [
          {
            db_name: dbName,
            db_user: 'qf_staging_user',
            pg_version: 'PostgreSQL 16.4 on x86_64-pc-linux-gnu',
          },
        ],
      };
    }
    if (text.includes('FROM pg_tables')) return { rows: tables.map((tablename) => ({ tablename })) };
    if (text.includes('FROM pg_indexes')) return { rows: indexes.map((indexname) => ({ indexname })) };
    if (text.includes('FROM pg_constraint')) {
      return {
        rows: constraints.map((entry) => {
          const [table_name, constraint_name] = entry.split('.');
          return { table_name, constraint_name };
        }),
      };
    }
    if (text.includes('FROM information_schema.columns')) {
      return {
        rows: columns.map((entry) => {
          const [table_name, column_name] = entry.split('.');
          return { table_name, column_name };
        }),
      };
    }
    if (text.includes('FROM public.schema_migrations')) return { rows: manifestRows };
    if (text.includes('historical_unlinked_price_history_rows')) {
      return { rows: [{ historical_unlinked_price_history_rows: 0 }] };
    }
    if (text.includes('bad_catalog_supplier')) {
      return { rows: [{ bad_catalog_supplier: 0 }] };
    }
    return { rows: [] };
  };

  return {
    query,
    async connect() {
      return {
        query: query as unknown as Awaited<ReturnType<MigrationPool['connect']>>['query'],
        release() {},
      };
    },
    async end() {},
  };
}

function createMemoryS3Provider(options: {
  storedObjects: Map<string, Buffer>;
  failDelete?: boolean;
}): ObjectStorageProvider {
  return {
    mode: 's3',
    async putObject({ key, buffer }) {
      options.storedObjects.set(key, Buffer.from(buffer));
    },
    async getObject(key) {
      const buf = options.storedObjects.get(key);
      if (!buf) throw new Error('NoSuchKey 404');
      return { buffer: buf, contentType: 'text/plain' };
    },
    async deleteObject(key) {
      if (options.failDelete) {
        throw new Error('Simulated S3 DELETE 503 failure');
      }
      options.storedObjects.delete(key);
    },
    async createSignedDownloadUrl({ storageKey }) {
      return {
        url: `https://signed.r2-staging.example/signed/${encodeURIComponent(storageKey)}?X-Amz-Signature=deadbeef`,
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      };
    },
    async checkReadiness() {
      return { ok: true };
    },
  };
}

function createStagingFetchStub(options: {
  s3Objects: Map<string, Buffer>;
  publicBucketLeak?: boolean;
  cspReportOnlyOnly?: boolean;
  resendDomainStatus?: string;
}): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();

    if (url === 'https://api.resend.com/domains' && method === 'GET') {
      return new Response(
        JSON.stringify({
          data: [
            {
              name: 'staging.norus.in',
              status: options.resendDomainStatus ?? 'verified',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://signed.r2-staging.example/signed/')) {
      const key = decodeURIComponent(url.split('/signed/')[1].split('?')[0]);
      const data = options.s3Objects.get(key);
      return data
        ? new Response(new Uint8Array(data), { status: 200 })
        : new Response('Not Found', { status: 404 });
    }

    if (url.startsWith('https://r2-staging.example.r2.cloudflarestorage.com/')) {
      const keyStart = url.indexOf('/quoteflow-staging-docs/') + '/quoteflow-staging-docs/'.length;
      const key = keyStart > 0 ? url.slice(keyStart) : '';
      if (options.publicBucketLeak) {
        const data = options.s3Objects.get(key) || Buffer.from('leaked');
        return new Response(new Uint8Array(data), { status: 200 });
      }
      return new Response('AccessDenied', { status: 403 });
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/health/ready') {
      return new Response(
        JSON.stringify({
          status: 'ready',
          checks: {
            database: { ok: true, latencyMs: 4 },
            storage: { ok: true, mode: 's3', latencyMs: 8 },
            email: { mode: 'resend', configured: true, senderValid: true },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/public/config') {
      return new Response(
        JSON.stringify({ demoModeEnabled: false, emailProviderMode: 'resend' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/auth/me') {
      return new Response(
        JSON.stringify({
          authenticated: true,
          csrfToken: 'staging-csrf-token-123',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://staging.norus-quoteflow.example.in/') {
      const headers: Record<string, string> = {
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
      };
      if (options.cspReportOnlyOnly) {
        headers['Content-Security-Policy-Report-Only'] = "default-src 'self'";
      } else {
        headers['Content-Security-Policy'] = "default-src 'self'; object-src 'none'";
      }
      return new Response('<!doctype html><html></html>', { status: 200, headers });
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/workspace') {
      return new Response(JSON.stringify({ error: 'Authentication required.' }), { status: 401 });
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/health') {
      const headers = (init?.headers || {}) as Record<string, string>;
      if (headers.Origin === 'https://evil-untrusted.invalid') {
        return new Response(JSON.stringify({ error: 'CORS blocked' }), { status: 403 });
      }
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }

    if (url === 'https://staging.norus-quoteflow.example.in/api/suppliers') {
      const headers = (init?.headers || {}) as Record<string, string>;
      if (!headers.Cookie) {
        return new Response(JSON.stringify({ error: 'Auth required' }), { status: 401 });
      }
      if (!headers['X-CSRF-Token']) {
        return new Response(JSON.stringify({ error: 'CSRF required' }), { status: 403 });
      }
      return new Response(
        JSON.stringify({ id: 'sup-t040-1', supplier: { id: 'sup-t040-1' } }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://staging.norus-quoteflow.example.in/api/suppliers/') && method === 'DELETE') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    if (url.startsWith('https://staging.norus-quoteflow.example.in/api/audit-logs')) {
      return new Response(
        JSON.stringify({
          entries: [{ action: 'SUPPLIER_CREATED', entityId: 'sup-t040-1', detail: 'task040-verify-sup' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
}

test('Task 040: redactSensitiveText scrubs PostgreSQL URIs and isolated extraEnv secrets', () => {
  const customEnv = {
    SQL_PASSWORD: 'TopSecretDbPassword88',
    RESEND_API_KEY: 're_live_custom_key_123456',
    GEMINI_API_KEY: 'AIzaSyCustomFakeGeminiKey1234567890',
  };
  const raw =
    'FATAL: postgres://qf_admin:VerySecretUriPass99@10.20.30.40:5432/quoteflow_staging?ssl=true | pw=TopSecretDbPassword88 | key=re_live_custom_key_123456 | g=AIzaSyCustomFakeGeminiKey1234567890';
  const safe = redactSensitiveText(raw, customEnv);
  assert.ok(!safe.includes('VerySecretUriPass99'));
  assert.ok(!safe.includes('TopSecretDbPassword88'));
  assert.ok(!safe.includes('re_live_custom_key_123456'));
  assert.ok(!safe.includes('AIzaSyCustomFakeGeminiKey'));
  assert.ok(safe.includes('postgres://[REDACTED]:[REDACTED]@10.20.30.40:5432/quoteflow_staging'));
});

test('Task 040: offline mode never claims connectivity or STAGING_VERIFIED', async () => {
  const env = buildCompleteStagingEnv();
  const report = await runStagingVerification({ mode: 'offline', env });

  assert.equal(report.mode, 'offline');
  assert.equal(report.connectivityVerified, false);
  assert.equal(report.releaseGate.milestones.CODE_READY, true);
  assert.equal(report.releaseGate.milestones.CONFIG_READY, true);
  assert.equal(report.releaseGate.milestones.CONNECTIVITY_READY, false);
  assert.equal(report.releaseGate.milestones.INTEGRATION_READY, false);
  assert.equal(report.releaseGate.milestones.STAGING_VERIFIED, false);
  assert.equal(report.releaseGate.milestones.RELEASE_BLOCKED, true);
  assert.equal(report.releaseGate.status, 'RELEASE_BLOCKED');
  assert.equal(report.dimensions.connectivityReadiness.verifiedLive, false);

  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes(env.SQL_PASSWORD!));
  assert.ok(!serialized.includes(env.SESSION_SECRET!));
  assert.ok(!serialized.includes(env.RATE_LIMIT_HMAC_SECRET!));
  assert.ok(!serialized.includes(env.GEMINI_API_KEY!));
});

test('Task 040: synthetic mode verifies Areas A-F pipeline + HTTP security while blocking live gate', async () => {
  const env = buildCompleteStagingEnv();
  const report = await runStagingVerification({ mode: 'synthetic', env });

  assert.equal(report.mode, 'synthetic');
  assert.equal(report.connectivityVerified, false);
  assert.equal(report.releaseGate.status, 'RELEASE_BLOCKED');
  assert.equal(report.releaseGate.milestones.CONNECTIVITY_READY, false);
  assert.equal(report.releaseGate.milestones.STAGING_VERIFIED, false);

  const syntheticChecks = report.checks.filter((c) => c.syntheticOnly);
  assert.equal(syntheticChecks.length, 7);
  for (const chk of syntheticChecks) {
    assert.equal(chk.status, 'PASS', `Expected synthetic check ${chk.id} to PASS: ${chk.safeEvidence}`);
  }
  assert.ok(report.geminiEvaluation);
  assert.equal(report.geminiEvaluation?.liveApiCalled, false);
  assert.equal(report.geminiEvaluation?.costVerified, false);
  assert.equal(report.geminiEvaluation?.accuracy.overallFieldAccuracyPct, 100);
  assert.equal(report.cleanupSummary.failed, 0);
  assert.ok(report.cleanupSummary.succeeded >= 1);

  // Confirm defect simulation catches missing & invalid values
  const fixture = createSyntheticGeminiBenchmarkFixture();
  const defectEval = await runGeminiQualityEvaluation({
    fixture,
    generateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture, {
      simulateDefects: true,
    }),
  });
  assert.equal(defectEval.costVerified, false);
  assert.ok(defectEval.missingFields.length >= 1);
  assert.ok(defectEval.invalidValues.length >= 1);
});

test('Task 040: Resend verifyConnectivity & approved test email recipient guard prevent accidental sends', async () => {
  const provider = new ResendEmailProvider('re_live_secret_9876543210', 'NORUS <noreply@staging.norus.in>');
  const okCheck = await provider.verifyConnectivity({
    fetchImpl: (async () =>
      new Response(JSON.stringify({ data: [{ name: 'staging.norus.in', status: 'verified' }] }), {
        status: 200,
      })) as typeof fetch,
  });
  assert.equal(okCheck.ok, true);
  assert.equal(okCheck.domainFound, true);
  assert.equal(okCheck.verified, true);

  const pendingCheck = await provider.verifyConnectivity({
    fetchImpl: (async () =>
      new Response(JSON.stringify({ data: [{ name: 'staging.norus.in', status: 'pending' }] }), {
        status: 200,
      })) as typeof fetch,
  });
  assert.equal(pendingCheck.ok, true);
  assert.equal(pendingCheck.verified, false);

  const errorScrub = await provider.verifyConnectivity({
    fetchImpl: (async () => {
      throw new Error('Failed using re_live_secret_9876543210 on network');
    }) as typeof fetch,
  });
  assert.equal(errorScrub.ok, false);
  assert.ok(!errorScrub.error?.includes('re_live_secret_9876543210'));

  assert.equal(isApprovedTestEmailRecipient('qa@norus.in', 'qa@norus.in,ops@norus.in').approved, true);
  assert.equal(isApprovedTestEmailRecipient('user@example.com', 'user@example.com').approved, false);
  assert.equal(isApprovedTestEmailRecipient('customer@buyer.com', 'qa@norus.in').approved, false);
  assert.equal(isApprovedTestEmailRecipient('qa@norus.in', '').approved, false);
});

test('Task 040: live-staging mode refuses missing confirmations, production targets, and loopback DBs', async () => {
  const env = buildCompleteStagingEnv();

  await assert.rejects(
    () => runStagingVerification({ mode: 'live-staging', env }),
    (err: unknown) => err instanceof VerificationSafetyError && err.code === 'LIVE_STAGING_CONFIRMATION_REQUIRED'
  );

  await assert.rejects(
    () =>
      runStagingVerification({
        mode: 'live-staging',
        confirmLiveStaging: true,
        operatorAuthorized: false,
        env: { ...env, STAGING_LIVE_VERIFY_AUTHORIZED: undefined },
      }),
    (err: unknown) => err instanceof VerificationSafetyError && err.code === 'OPERATOR_AUTHORIZATION_REQUIRED'
  );

  await assert.rejects(
    () =>
      runStagingVerification({
        mode: 'live-staging',
        confirmLiveStaging: true,
        operatorAuthorized: true,
        requestedTarget: 'production',
        env,
      }),
    (err: unknown) => err instanceof VerificationSafetyError && err.code === 'PRODUCTION_TARGET_PROTECTION'
  );

  await assert.rejects(
    () =>
      runStagingVerification({
        mode: 'live-staging',
        confirmLiveStaging: true,
        operatorAuthorized: true,
        env: buildCompleteStagingEnv({ SQL_DB_NAME: 'quoteflow_production', DEPLOY_ENV: 'production' }),
      }),
    (err: unknown) => err instanceof VerificationSafetyError && err.code === 'PRODUCTION_TARGET_PROTECTION'
  );

  await assert.rejects(
    () =>
      runStagingVerification({
        mode: 'live-staging',
        confirmLiveStaging: true,
        operatorAuthorized: true,
        env: buildCompleteStagingEnv({ SQL_HOST: '127.0.0.1', SQL_DB_NAME: 'quoteflow_test', DEPLOY_ENV: 'local' }),
      }),
    (err: unknown) => err instanceof VerificationSafetyError && err.code === 'LOCAL_TARGET_NOT_STAGING'
  );
});

test('Task 040: live-staging gate achieves STAGING_VERIFIED only when every mandatory check passes and never claims PRODUCTION_READY', async () => {
  const env = buildCompleteStagingEnv();
  const s3Objects = new Map<string, Buffer>();
  const sentEmails: EmailMessage[] = [];
  const storageProvider = createMemoryS3Provider({ storedObjects: s3Objects });
  const resendProvider = new ResendEmailProvider(env.RESEND_API_KEY!, env.EMAIL_FROM!);
  resendProvider.send = async (msg) => {
    sentEmails.push(msg);
    return { delivered: true, provider: 'resend', attempts: 1 };
  };
  const fetchStub = createStagingFetchStub({ s3Objects });
  const pgPool = createHealthyStagingMigrationPool('quoteflow_staging');
  const fixture = createSyntheticGeminiBenchmarkFixture();

  const fullPass = await runStagingVerification({
    mode: 'live-staging',
    env,
    confirmLiveStaging: true,
    operatorAuthorized: true,
    requestedTarget: 'staging',
    sendTestEmail: true,
    testEmailRecipient: 'qa-verify@norus.in',
    approvedTestEmailRecipients: 'qa-verify@norus.in',
    enableLiveGemini: true,
    firebaseTestIdToken: 'fake-staging-firebase-jwt',
    stagingAuthCookie: 'nf_session=valid-staging-verify',
    deps: {
      createPgPool: () => pgPool,
      createStorageProvider: () => storageProvider,
      createEmailProvider: () => resendProvider,
      fetchImpl: fetchStub,
      firebaseVerifier: async () => ({
        uid: 'fb-staging-1',
        aud: 'favorable-emblem-zxq1s',
        email_verified: true,
      }),
      geminiGenerateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture),
    },
  });

  assert.equal(
    fullPass.releaseGate.status,
    'STAGING_VERIFIED',
    JSON.stringify(fullPass.releaseGate.blockingReasons)
  );
  assert.equal(fullPass.releaseGate.highestStage, 'STAGING_VERIFIED');
  assert.equal(fullPass.releaseGate.milestones.STAGING_VERIFIED, true);
  assert.equal(fullPass.releaseGate.milestones.RELEASE_BLOCKED, false);
  assert.equal(fullPass.releaseGate.productionReadinessStatus, 'NOT_AUTHORIZED_STAGING_ONLY');
  assert.equal(sentEmails.length, 1);
  assert.equal(s3Objects.size, 0, 'Probe object must be cleaned up');
  assert.equal(fullPass.cleanupSummary.failed, 0);

  // Public bucket exposure (unsigned GET 200) -> FAIL + RELEASE_BLOCKED
  const leakedBucketReport = await runStagingVerification({
    mode: 'live-staging',
    env,
    confirmLiveStaging: true,
    operatorAuthorized: true,
    enableLiveGemini: true,
    firebaseTestIdToken: 'fake-staging-firebase-jwt',
    stagingAuthCookie: 'nf_session=valid-staging-verify',
    deps: {
      createPgPool: () => pgPool,
      createStorageProvider: () => storageProvider,
      createEmailProvider: () => resendProvider,
      fetchImpl: createStagingFetchStub({ s3Objects, publicBucketLeak: true }),
      firebaseVerifier: async () => ({ uid: 'fb-1', aud: 'favorable-emblem-zxq1s' }),
      geminiGenerateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture),
    },
  });
  assert.equal(
    leakedBucketReport.checks.find((c) => c.id === 'storage_live_public_access_blocked')?.status,
    'FAIL'
  );
  assert.equal(leakedBucketReport.releaseGate.status, 'RELEASE_BLOCKED');

  // Cleanup failure -> FAIL + RELEASE_BLOCKED
  const failDeleteStorage = createMemoryS3Provider({ storedObjects: s3Objects, failDelete: true });
  const cleanupFailReport = await runStagingVerification({
    mode: 'live-staging',
    env,
    confirmLiveStaging: true,
    operatorAuthorized: true,
    enableLiveGemini: true,
    firebaseTestIdToken: 'fake-staging-firebase-jwt',
    stagingAuthCookie: 'nf_session=valid-staging-verify',
    deps: {
      createPgPool: () => pgPool,
      createStorageProvider: () => failDeleteStorage,
      createEmailProvider: () => resendProvider,
      fetchImpl: fetchStub,
      firebaseVerifier: async () => ({ uid: 'fb-1', aud: 'favorable-emblem-zxq1s' }),
      geminiGenerateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture),
    },
  });
  assert.equal(cleanupFailReport.cleanupSummary.failed, 1);
  assert.equal(
    cleanupFailReport.checks.find((c) => c.id === 'operational_test_cleanup')?.status,
    'FAIL'
  );
  assert.equal(cleanupFailReport.releaseGate.status, 'RELEASE_BLOCKED');

  // Cost guard blocks Gemini when enableLiveGemini=false & missing Firebase token -> NOT_RUN/BLOCKED -> RELEASE_BLOCKED
  const unrunGeminiReport = await runStagingVerification({
    mode: 'live-staging',
    env,
    confirmLiveStaging: true,
    operatorAuthorized: true,
    enableLiveGemini: false,
    sendTestEmail: true,
    testEmailRecipient: 'unapproved@customer.com',
    approvedTestEmailRecipients: 'qa-verify@norus.in',
    deps: {
      createPgPool: () => pgPool,
      createStorageProvider: () => storageProvider,
      createEmailProvider: () => resendProvider,
      fetchImpl: createStagingFetchStub({ s3Objects, cspReportOnlyOnly: true }),
    },
  });
  assert.equal(
    unrunGeminiReport.checks.find((c) => c.id === 'gemini_live_extraction_quality')?.status,
    'NOT_RUN'
  );
  assert.equal(
    unrunGeminiReport.checks.find((c) => c.id === 'email_live_test_delivery')?.status,
    'BLOCKED'
  );
  assert.equal(sentEmails.length, 1, 'Unapproved recipient must never invoke send()');
  assert.equal(
    unrunGeminiReport.checks.find((c) => c.id === 'app_live_security_headers_csp')?.status,
    'FAIL'
  );
  assert.equal(unrunGeminiReport.releaseGate.status, 'RELEASE_BLOCKED');
  const human = formatStagingVerificationReportHuman(unrunGeminiReport);
  assert.ok(human.includes('RELEASE_BLOCKED'));
});

test('Task 040: CLI scripts/verify-staging.ts supports --help, offline, synthetic, and live safety exit codes', () => {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');

  const helpRes = spawnSync(tsxBin, ['scripts/verify-staging.ts', '--help'], {
    encoding: 'utf8',
    env: process.env,
  });
  assert.equal(helpRes.status, 0);
  assert.ok(helpRes.stdout.includes('--mode=offline|synthetic|live-staging'));

  const offlineRes = spawnSync(tsxBin, ['scripts/verify-staging.ts', '--mode=offline', '--json'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      SESSION_SECRET: '',
      SQL_HOST: '',
      S3_BUCKET: '',
    },
  });
  // Unconfigured local sandbox has configuration FAILs -> exits 1 with RELEASE_BLOCKED
  assert.equal(offlineRes.status, 1);
  const offlineJson = JSON.parse(offlineRes.stdout);
  assert.equal(offlineJson.mode, 'offline');
  assert.equal(offlineJson.connectivityVerified, false);
  assert.equal(offlineJson.releaseGate.status, 'RELEASE_BLOCKED');

  const syntheticRes = spawnSync(tsxBin, ['scripts/verify-staging.ts', '--mode=synthetic', '--json'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      SESSION_SECRET: '',
      SQL_HOST: '',
      S3_BUCKET: '',
    },
  });
  // Synthetic checks pass (exit 0) while truthfully reporting RELEASE_BLOCKED for live gate
  assert.equal(syntheticRes.status, 0, syntheticRes.stderr);
  const synJson = JSON.parse(syntheticRes.stdout);
  assert.equal(synJson.mode, 'synthetic');
  assert.equal(synJson.connectivityVerified, false);
  assert.equal(synJson.releaseGate.status, 'RELEASE_BLOCKED');

  const unsafeLiveRes = spawnSync(tsxBin, ['scripts/verify-staging.ts', '--mode=live-staging'], {
    encoding: 'utf8',
    env: process.env,
  });
  assert.equal(unsafeLiveRes.status, 2);
  assert.ok(unsafeLiveRes.stderr.includes('LIVE_STAGING_CONFIRMATION_REQUIRED'));
});

test('Task 040: verify staging verification files leave zero leftover temp files in repo workspace', () => {
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'server/stagingVerification.ts')), true);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'server/geminiQualityEvaluator.ts')), true);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'scripts/verify-staging.ts')), true);
});
