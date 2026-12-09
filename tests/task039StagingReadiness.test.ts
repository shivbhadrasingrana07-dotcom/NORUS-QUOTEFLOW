import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  assertMigrationTargetSafety,
  MIGRATION_MANIFEST,
  MIGRATION_ROLLBACK_LIMITATIONS,
  MigrationClient,
  MigrationError,
  MigrationPool,
  planMigrations,
} from '../server/migrationRunner.ts';
import {
  BootstrapError,
  formatOwnerClaimCliOutput,
  resolveBootstrapClaimBaseUrl,
} from '../server/ownerBootstrap.ts';
import { runStagingPreflight } from '../server/stagingPreflight.ts';
import {
  assertTargetEnvironmentGuard,
  classifySqlTarget,
  describeRedactedSqlTarget,
  parseDeploymentTargetFlag,
  TargetSafetyError,
} from '../server/targetGuard.ts';

function buildValidStagingEnv(): Record<string, string> {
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

test('targetGuard classifies local, staging, unlabeled remote, and production targets accurately', () => {
  assert.equal(classifySqlTarget({}), 'unconfigured');
  assert.equal(
    classifySqlTarget({ SQL_HOST: '127.0.0.1', SQL_DB_NAME: 'quoteflow_test' }),
    'local_loopback_test'
  );
  assert.equal(
    classifySqlTarget({ SQL_HOST: 'localhost', SQL_DB_NAME: 'quoteflow_dev' }),
    'local_dev'
  );
  assert.equal(
    classifySqlTarget({
      SQL_HOST: '/cloudsql/proj:asia-south1:norus-staging-pg',
      SQL_DB_NAME: 'quoteflow_staging',
    }),
    'staging'
  );
  assert.equal(
    classifySqlTarget({
      SQL_HOST: '/cloudsql/proj:asia-south1:norus-instance-01',
      SQL_DB_NAME: 'quoteflow_app',
    }),
    'remote_unlabeled'
  );
  assert.equal(
    classifySqlTarget({
      SQL_HOST: '/cloudsql/proj:asia-south1:norus-prod-pg',
      SQL_DB_NAME: 'quoteflow_app',
    }),
    'production_suspected'
  );
  assert.equal(
    classifySqlTarget({
      SQL_HOST: '/cloudsql/proj:asia-south1:norus-staging-pg',
      SQL_DB_NAME: 'quoteflow_staging',
      APP_URL: 'https://app.norus.in',
      DEPLOY_ENV: 'production',
    }),
    'production_suspected'
  );

  const redacted = describeRedactedSqlTarget({
    SQL_HOST: '10.1.2.3',
    SQL_DB_NAME: 'quoteflow_staging',
    SQL_USER: 'norus_app',
    SQL_PASSWORD: 'MySuperSecretPassword#123',
    SQL_SSL: 'true',
  });
  assert.equal(redacted.targetClass, 'staging');
  assert.equal(redacted.passwordConfigured, true);
  assert.equal(redacted.transportMode, 'tcp_tls');
  assert.equal(JSON.stringify(redacted).includes('MySuperSecretPassword#123'), false);

  assert.equal(parseDeploymentTargetFlag('STAGING'), 'staging');
  assert.throws(() => parseDeploymentTargetFlag('sandbox'), /Invalid --target/);
});

test('targetGuard blocks accidental production execution, enforces backup confirmation on remote writes, and preserves CI loopback', () => {
  // 1. Loopback CI test DB works without extra flags
  const ciOk = assertTargetEnvironmentGuard({
    operation: 'db:migrate:apply',
    mutating: true,
    env: {
      SQL_HOST: '127.0.0.1',
      SQL_DB_NAME: 'quoteflow_test',
      SQL_USER: 'postgres',
      SQL_PASSWORD: 'ci_test_password',
    },
  });
  assert.equal(ciOk.targetClass, 'local_loopback_test');

  // 2. Staging target refuses write without --target=staging & --confirm-backup-id
  const stagingEnv = {
    SQL_HOST: '/cloudsql/proj:asia-south1:norus-staging-db',
    SQL_DB_NAME: 'quoteflow_staging',
    SQL_USER: 'app',
    SQL_PASSWORD: 'SecretStagingPassword!',
  };
  assert.throws(
    () =>
      assertTargetEnvironmentGuard({
        operation: 'db:migrate:apply',
        mutating: true,
        env: stagingEnv,
      }),
    (err: unknown) => err instanceof TargetSafetyError && err.code === 'TARGET_DECLARATION_REQUIRED'
  );
  assert.throws(
    () =>
      assertTargetEnvironmentGuard({
        operation: 'db:migrate:apply',
        mutating: true,
        requestedTarget: 'staging',
        confirmBackupId: '',
        env: stagingEnv,
      }),
    (err: unknown) => err instanceof TargetSafetyError && err.code === 'BACKUP_CONFIRMATION_REQUIRED'
  );
  const stagingOk = assertTargetEnvironmentGuard({
    operation: 'db:migrate:apply',
    mutating: true,
    requestedTarget: 'staging',
    confirmBackupId: 'bk-staging-20261203-01',
    env: stagingEnv,
  });
  assert.equal(stagingOk.targetClass, 'staging');

  // 3. Staging command refuses production target; production requires --target=production + --confirm-production + --confirm-backup-id
  const prodEnv = {
    SQL_HOST: '/cloudsql/proj:asia-south1:norus-prod-db',
    SQL_DB_NAME: 'quoteflow_prod',
    SQL_USER: 'app',
    SQL_PASSWORD: 'SecretProdPassword!',
  };
  assert.throws(
    () =>
      assertMigrationTargetSafety({
        operation: 'apply',
        requestedTarget: 'staging',
        confirmBackupId: 'bk-123',
        env: prodEnv,
      }),
    (err: unknown) => err instanceof MigrationError && err.code === 'PRODUCTION_TARGET_PROTECTION'
  );
  assert.throws(
    () =>
      assertMigrationTargetSafety({
        operation: 'apply',
        requestedTarget: 'production',
        confirmBackupId: 'bk-123',
        confirmProduction: false,
        env: prodEnv,
      }),
    (err: unknown) => err instanceof MigrationError && err.code === 'PRODUCTION_CONFIRMATION_REQUIRED'
  );
  const prodOk = assertMigrationTargetSafety({
    operation: 'apply',
    requestedTarget: 'production',
    confirmProduction: true,
    confirmBackupId: 'bk-prod-20261203-01',
    env: prodEnv,
  });
  assert.equal(prodOk.targetClass, 'production_suspected');
});

test('stagingPreflight passes complete isolated staging config without exposing secret values', () => {
  const env = buildValidStagingEnv();
  const report = runStagingPreflight({ env, targetEnv: 'staging' });

  assert.equal(report.targetEnv, 'staging');
  assert.equal(report.connectivityVerified, false);
  assert.equal(report.summary.failed, 0);
  assert.equal(report.summary.warned, 0);
  assert.equal(report.summary.readyForConfigGate, true);

  const serialized = JSON.stringify(report);
  for (const secretValue of [
    env.SESSION_SECRET,
    env.RATE_LIMIT_HMAC_SECRET,
    env.SQL_PASSWORD,
    env.S3_ACCESS_KEY_ID,
    env.S3_SECRET_ACCESS_KEY,
    env.RESEND_API_KEY,
    env.GEMINI_API_KEY,
  ]) {
    assert.equal(
      serialized.includes(secretValue),
      false,
      'Preflight report must never expose raw secret values'
    );
  }
});

test('stagingPreflight catches missing secrets, DEMO_MODE=true, staging/prod collisions, and differentiates warnings vs failures', () => {
  // 1. Report-only CSP + unset webhook + unset contact email yield warnings (not failures) in staging, but fail in production target check
  const softWarningEnv = buildValidStagingEnv();
  softWarningEnv.CSP_MODE = 'report-only';
  delete softWarningEnv.ERROR_WEBHOOK_URL;
  delete softWarningEnv.CONTACT_NOTIFICATION_EMAIL;
  delete softWarningEnv.COOKIE_SAMESITE;

  const stagingReport = runStagingPreflight({ env: softWarningEnv, targetEnv: 'staging' });
  assert.equal(stagingReport.summary.failed, 0);
  assert.equal(stagingReport.summary.warned, 3);
  assert.equal(
    stagingReport.checks.find((c) => c.id === 'csp_cookie_samesite')?.status,
    'PASS'
  );
  assert.equal(stagingReport.summary.readyForConfigGate, true);

  const prodCheckOnStaging = runStagingPreflight({ env: softWarningEnv, targetEnv: 'production' });
  assert.ok(prodCheckOnStaging.summary.failed >= 3);
  assert.equal(prodCheckOnStaging.summary.readyForConfigGate, false);

  // 2. Collision against PROD_* vars fails staging isolation cleanly
  const collidingEnv = {
    ...buildValidStagingEnv(),
    PROD_APP_URL: 'https://staging.norus-quoteflow.example.net/',
    PROD_S3_BUCKET: 'norus-quoteflow-staging-private',
  };
  const collisionReport = runStagingPreflight({ env: collidingEnv, targetEnv: 'staging' });
  assert.equal(collisionReport.summary.readyForConfigGate, false);
  const isoCheck = collisionReport.checks.find((c) => c.id === 'isolation_staging_vs_prod');
  assert.equal(isoCheck?.status, 'FAIL');
  assert.match(isoCheck?.summary || '', /collision detected/i);

  // 3. Production indicator in staging SQL_HOST fails
  const prodHostInStaging = {
    ...buildValidStagingEnv(),
    SQL_HOST: '/cloudsql/proj:asia-south1:norus-prod-db',
  };
  const prodLeakReport = runStagingPreflight({ env: prodHostInStaging, targetEnv: 'staging' });
  assert.equal(
    prodLeakReport.checks.find((c) => c.id === 'isolation_staging_vs_prod')?.status,
    'FAIL'
  );

  // 4. Reused HMAC secret, DEMO_MODE=true, TCP without SQL_SSL, and VITE_GEMINI_API_KEY fail cleanly
  const brokenEnv: Record<string, string> = {
    ...buildValidStagingEnv(),
    DEMO_MODE: 'true',
    RATE_LIMIT_HMAC_SECRET: buildValidStagingEnv().SESSION_SECRET,
    SQL_HOST: '10.20.30.40',
    SQL_SSL: 'false',
    VITE_GEMINI_API_KEY: 'should-never-exist',
    GEMINI_API_KEY: 'MY_GEMINI_API_KEY',
    EMAIL_FROM: 'NORUS <noreply@example.com>',
    STORAGE_PROVIDER: 'local',
    APP_URL: 'http://staging.norus-quoteflow.example.net',
  };
  const brokenReport = runStagingPreflight({ env: brokenEnv, targetEnv: 'staging' });
  assert.equal(brokenReport.summary.readyForConfigGate, false);
  assert.equal(brokenReport.checks.find((c) => c.id === 'runtime_demo_mode')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'secrets_rate_limit_hmac')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'database_transport_tls')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'gemini_no_client_exposure')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'gemini_api_key')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'email_resend_config')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'storage_s3_config')?.status, 'FAIL');
  assert.equal(brokenReport.checks.find((c) => c.id === 'runtime_app_url')?.status, 'FAIL');
});

test('planMigrations executes strictly read-only inspection, previews 0001 blockers, and surfaces rollback limitations', async () => {
  const executed: string[] = [];
  const fakeState = {
    tables: new Set<string>([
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
      'schema_migrations',
    ]),
    dupNames: [{ organization_id: 'org-1', normalized_name: 'dup-vendor', cnt: 2 }],
  };

  const client: MigrationClient & { release(): void } = {
    release() {},
    async query<T extends Record<string, unknown> = Record<string, unknown>>(text: string) {
      const q = text.trim();
      executed.push(q);
      if (q.includes('FROM pg_tables')) {
        return { rows: Array.from(fakeState.tables).map((tablename) => ({ tablename }) as unknown as T) };
      }
      if (q.includes('FROM pg_indexes') || q.includes('FROM pg_constraint') || q.includes('FROM information_schema.columns')) {
        return { rows: [] };
      }
      if (q.includes('FROM public.schema_migrations')) {
        return {
          rows: [
            {
              version: '0000',
              name: MIGRATION_MANIFEST[0].name,
              checksum_sha256: 'will-check-below',
              applied_at: new Date().toISOString(),
              execution_ms: 10,
            } as unknown as T,
          ],
        };
      }
      if (q.includes('lower(btrim(name)) AS normalized_name')) {
        return { rows: fakeState.dupNames as unknown as T[] };
      }
      return { rows: [] };
    },
  };
  const pool: MigrationPool = { async connect() { return client; } };

  const plan = await planMigrations(pool, {
    requestedTarget: 'staging',
    env: {
      SQL_HOST: '/cloudsql/proj:reg:norus-staging-db',
      SQL_DB_NAME: 'quoteflow_staging',
      SQL_USER: 'app',
      SQL_PASSWORD: 'SecretStagingPassword!',
    },
  });

  // Verify zero mutating SQL ran
  assert.equal(
    executed.some((q) => /^(BEGIN|COMMIT|CREATE|ALTER|DROP|INSERT|UPDATE|DELETE)/i.test(q)),
    false,
    'planMigrations dry-run must never issue DDL or DML writes'
  );
  assert.equal(plan.dryRun, true);
  assert.equal(plan.target.targetClass, 'staging');
  assert.equal(plan.preflightPreview.executed, true);
  assert.equal(plan.preflightPreview.ok, false);
  assert.equal(plan.preflightPreview.blockingCode, 'PREFLIGHT_DUPLICATE_SUPPLIER_NAMES');
  assert.equal(plan.canApply, false);
  assert.equal(plan.rollbackLimitations.length, MIGRATION_MANIFEST.length);
  assert.match(MIGRATION_ROLLBACK_LIMITATIONS['0000'], /Irreversible/i);
  assert.match(MIGRATION_ROLLBACK_LIMITATIONS['0002'], /DESTRUCTIVE DATA LOSS/i);
});

test('ownerBootstrap CLI formatting redacts raw claim URL by default and validates HTTPS APP_URL on remote targets', () => {
  assert.throws(
    () => resolveBootstrapClaimBaseUrl({ appUrl: '', isRemoteTarget: true }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 400
  );
  assert.throws(
    () => resolveBootstrapClaimBaseUrl({ appUrl: 'http://staging.example.com', isRemoteTarget: true }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 400
  );
  assert.equal(
    resolveBootstrapClaimBaseUrl({
      appUrl: 'https://staging.norus-quoteflow.example.net/',
      isRemoteTarget: true,
    }),
    'https://staging.norus-quoteflow.example.net'
  );

  const issued = {
    invitationId: 'inv-boot-test',
    organizationId: 'org-kalyani-hydraulics',
    organizationName: 'Kalyani Fluid Systems Pvt. Ltd.',
    allowedEmail: 'founder@kalyani-hydraulics.in',
    expiresAt: '2026-12-10T00:00:00.000Z',
    rawClaimToken: 'raw-super-secret-claim-token-value-123456',
  };

  const redacted = formatOwnerClaimCliOutput({
    issued,
    baseUrl: 'https://staging.norus-quoteflow.example.net',
    revealClaimUrl: false,
  });
  assert.equal(redacted.claimUrlRevealed, false);
  assert.equal(JSON.stringify(redacted).includes(issued.rawClaimToken), false);
  assert.match(redacted.claimUrl, /REDACTED/);

  const revealed = formatOwnerClaimCliOutput({
    issued,
    baseUrl: 'https://staging.norus-quoteflow.example.net',
    revealClaimUrl: true,
  });
  assert.equal(revealed.claimUrlRevealed, true);
  assert.ok(revealed.claimUrl.includes(issued.rawClaimToken));
});

test('Operational CLIs (--help) exit cleanly across preflight, migration runner, and owner bootstrap', () => {
  for (const scriptPath of [
    'scripts/staging-preflight.ts',
    'scripts/apply-pg-migrations.ts',
    'scripts/bootstrap-org-owner.ts',
  ]) {
    const res = spawnSync(process.execPath, ['--import', 'tsx', scriptPath, '--help'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `${scriptPath} --help failed: ${res.stderr}`);
    assert.ok(res.stdout.length > 50, `${scriptPath} --help produced empty stdout`);
  }

  const preflightJson = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/staging-preflight.ts', '--env=staging', '--json'],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'development', DEMO_MODE: 'true' },
    }
  );
  assert.equal(preflightJson.status, 1);
  const parsed = JSON.parse(preflightJson.stdout) as {
    connectivityVerified: boolean;
    summary: { failed: number; readyForConfigGate: boolean };
  };
  assert.equal(parsed.connectivityVerified, false);
  assert.ok(parsed.summary.failed >= 1);
  assert.equal(parsed.summary.readyForConfigGate, false);
});
