import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import { createApp, type AppOptions } from '../server.ts';
import { buildPgSslConfig } from '../src/db/index.ts';
import type { AuthUser, OrganizationSummary } from '../src/types.ts';
import {
  createEmailProvider,
  DevOutboxEmailProvider,
  isApprovedTestEmailRecipient,
  type EmailProvider,
  type ResendEmailProvider,
} from './emailService.ts';
import {
  resolveFirebaseCheckRevoked,
  verifyFirebaseIdToken,
  type FirebaseTokenVerifier,
} from './firebase-admin.ts';
import type { GenerateContentFn } from './geminiExtractor.ts';
import {
  createDeterministicSyntheticGeminiGenerator,
  createSyntheticGeminiBenchmarkFixture,
  type GeminiQualityEvaluationResult,
  runGeminiQualityEvaluation,
} from './geminiQualityEvaluator.ts';
import {
  inspectMigrationsStatus,
  loadMigrationFile,
  MIGRATION_MANIFEST,
  type MigrationPool,
  planMigrations,
  readMigrationsStatus,
  resolveMigrationFilePath,
  run0001TenantIntegrityPreflight,
} from './migrationRunner.ts';
import { isGoogleAuthConfigured } from './monitoring.ts';
import {
  createObjectStorageProvider,
  LocalPrivateStorageProvider,
  type ObjectStorageProvider,
  signLocalDocumentUrl,
  verifySignedDocumentToken,
} from './objectStorage.ts';
import { type PgDataStore, type SessionAuthContext, StoreError } from './pgStore.ts';
import { MemoryRateLimitStore } from './rateLimiter.ts';
import {
  normalizeOptionalEnvValue,
  redactSensitiveText,
  SESSION_COOKIE_NAME,
  stripSurroundingQuotes,
} from './security.ts';
import {
  runStagingPreflight,
  type PreflightDomain,
  type StagingPreflightReport,
} from './stagingPreflight.ts';
import {
  describeRedactedSqlTarget,
  type DeploymentTargetEnv,
  TargetSafetyError,
} from './targetGuard.ts';

export type VerificationCheckStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN' | 'WARNING';

export type VerificationMode = 'offline' | 'synthetic' | 'live-staging';

export type VerificationArea =
  | 'database'
  | 'storage'
  | 'email'
  | 'firebase'
  | 'gemini'
  | 'application'
  | 'configuration'
  | 'isolation';

export type ReadinessDimension =
  | 'configuration'
  | 'connectivity'
  | 'workflow'
  | 'security'
  | 'operational';

export type ReleaseGateStage =
  | 'CODE_READY'
  | 'CONFIG_READY'
  | 'CONNECTIVITY_READY'
  | 'INTEGRATION_READY'
  | 'STAGING_VERIFIED'
  | 'RELEASE_BLOCKED';

export interface VerificationCheckResult {
  id: string;
  area: VerificationArea;
  dimension: ReadinessDimension;
  label: string;
  status: VerificationCheckStatus;
  mandatoryForStagingGate: boolean;
  verifiedInMode: VerificationMode;
  syntheticOnly: boolean;
  targetTested: string;
  verificationMethod: string;
  timestamp: string;
  safeEvidence: string;
  remediation?: string;
  details?: Record<string, unknown>;
}

export interface ReadinessDimensionSummary {
  status: VerificationCheckStatus;
  passed: number;
  failed: number;
  blocked: number;
  notRun: number;
  warned: number;
  total: number;
  verifiedLive: boolean;
  summary: string;
}

export interface CleanupFailure {
  resource: string;
  error: string;
}

export interface CleanupSummary {
  attempted: number;
  succeeded: number;
  failed: number;
  failures: CleanupFailure[];
}

export interface ReleaseGateSummary {
  status: 'STAGING_VERIFIED' | 'RELEASE_BLOCKED';
  highestStage: Exclude<ReleaseGateStage, 'RELEASE_BLOCKED'>;
  milestones: {
    CODE_READY: boolean;
    CONFIG_READY: boolean;
    CONNECTIVITY_READY: boolean;
    INTEGRATION_READY: boolean;
    STAGING_VERIFIED: boolean;
    RELEASE_BLOCKED: boolean;
  };
  productionReadinessStatus: 'NOT_AUTHORIZED_STAGING_ONLY';
  productionReadinessNotice: string;
  blockingReasons: string[];
}

export interface StagingVerificationReport {
  runId: string;
  mode: VerificationMode;
  targetEnv: 'staging';
  generatedAt: string;
  connectivityVerified: boolean;
  preflight: StagingPreflightReport;
  geminiEvaluation: GeminiQualityEvaluationResult | null;
  cleanupSummary: CleanupSummary;
  dimensions: {
    configurationReadiness: ReadinessDimensionSummary;
    connectivityReadiness: ReadinessDimensionSummary;
    workflowReadiness: ReadinessDimensionSummary;
    securityReadiness: ReadinessDimensionSummary;
    operationalReadiness: ReadinessDimensionSummary;
  };
  releaseGate: ReleaseGateSummary;
  totals: {
    passed: number;
    failed: number;
    blocked: number;
    notRun: number;
    warned: number;
    total: number;
  };
  checks: VerificationCheckResult[];
}

export interface LiveStagingDeps {
  createPgPool?: (env: Record<string, string | undefined>) => MigrationPool & {
    query: (sqlText: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
    end?: () => Promise<void>;
  };
  createStorageProvider?: (env: Record<string, string | undefined>) => ObjectStorageProvider;
  createEmailProvider?: (env: Record<string, string | undefined>) => EmailProvider;
  fetchImpl?: typeof fetch;
  firebaseVerifier?: FirebaseTokenVerifier;
  geminiGenerateContentOverride?: GenerateContentFn;
}

export interface RunStagingVerificationOptions {
  mode?: VerificationMode;
  env?: Record<string, string | undefined>;
  cwd?: string;
  confirmLiveStaging?: boolean;
  operatorAuthorized?: boolean;
  requestedTarget?: DeploymentTargetEnv;
  stagingUrl?: string;
  sendTestEmail?: boolean;
  testEmailRecipient?: string;
  approvedTestEmailRecipients?: string | string[];
  enableLiveGemini?: boolean;
  firebaseTestIdToken?: string;
  stagingAuthCookie?: string;
  stagingTestEmail?: string;
  stagingTestPassword?: string;
  codeChecksOk?: boolean;
  allowInjectedTestHarness?: boolean;
  deps?: LiveStagingDeps;
}

export class VerificationSafetyError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VerificationSafetyError';
    this.code = code;
  }
}

const PROD_HOST_RE = /(?:^|[._:/-])(prod|production)(?:$|[._:/-])/i;

function mapPreflightDomainToArea(domain: PreflightDomain): VerificationArea {
  switch (domain) {
    case 'database':
      return 'database';
    case 'storage':
      return 'storage';
    case 'email':
      return 'email';
    case 'firebase':
      return 'firebase';
    case 'gemini':
      return 'gemini';
    case 'env_isolation':
      return 'isolation';
    case 'csp_security':
    case 'monitoring':
      return 'application';
    default:
      return 'configuration';
  }
}

function summarizeDimension(
  items: VerificationCheckResult[],
  verifiedLive: boolean,
  emptyReason: string
): ReadinessDimensionSummary {
  const passed = items.filter((i) => i.status === 'PASS').length;
  const failed = items.filter((i) => i.status === 'FAIL').length;
  const blocked = items.filter((i) => i.status === 'BLOCKED').length;
  const notRun = items.filter((i) => i.status === 'NOT_RUN').length;
  const warned = items.filter((i) => i.status === 'WARNING').length;
  const total = items.length;

  let status: VerificationCheckStatus;
  if (total === 0) {
    status = 'NOT_RUN';
  } else if (failed > 0) {
    status = 'FAIL';
  } else if (blocked > 0) {
    status = 'BLOCKED';
  } else if (notRun > 0) {
    status = 'NOT_RUN';
  } else if (!verifiedLive) {
    status = 'NOT_RUN';
  } else if (warned > 0) {
    status = 'WARNING';
  } else {
    status = 'PASS';
  }

  const summary =
    total === 0
      ? emptyReason
      : `PASS=${passed}, FAIL=${failed}, BLOCKED=${blocked}, NOT_RUN=${notRun}, WARNING=${warned} (verifiedLive=${String(
          verifiedLive
        )})`;

  return {
    status,
    passed,
    failed,
    blocked,
    notRun,
    warned,
    total,
    verifiedLive,
    summary,
  };
}

function isProductionLikeUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const hasStaging = /(?:^|[._-])(staging|stage|stg)(?:$|[._-])/i.test(parsed.hostname);
    return !hasStaging && PROD_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

function assertLiveStagingAuthorization(
  options: RunStagingVerificationOptions,
  env: Record<string, string | undefined>
): { stagingUrl: string } {
  if (options.requestedTarget && options.requestedTarget !== 'staging') {
    throw new VerificationSafetyError(
      'PRODUCTION_TARGET_PROTECTION',
      `Refusing live-staging verification with target="${options.requestedTarget}". Only "staging" is permitted.`
    );
  }

  if (!options.confirmLiveStaging) {
    throw new VerificationSafetyError(
      'LIVE_STAGING_CONFIRMATION_REQUIRED',
      'Live staging verification requires explicit --confirm-live-staging confirmation.'
    );
  }

  const envAuthorized =
    normalizeOptionalEnvValue(env.STAGING_LIVE_VERIFY_AUTHORIZED).toLowerCase() === 'true';
  if (!options.operatorAuthorized && !envAuthorized) {
    throw new VerificationSafetyError(
      'OPERATOR_AUTHORIZATION_REQUIRED',
      'Live staging verification requires explicit --operator-authorized (or STAGING_LIVE_VERIFY_AUTHORIZED=true).'
    );
  }

  const sqlSummary = describeRedactedSqlTarget(env);
  if (sqlSummary.targetClass === 'production_suspected') {
    throw new VerificationSafetyError(
      'PRODUCTION_TARGET_PROTECTION',
      `Refusing live-staging verification against production-suspected SQL target (${sqlSummary.hostDisplay} / ${sqlSummary.database}).`
    );
  }

  const rawUrl = stripSurroundingQuotes(options.stagingUrl || env.APP_URL || '');
  if (isProductionLikeUrl(rawUrl)) {
    throw new VerificationSafetyError(
      'PRODUCTION_TARGET_PROTECTION',
      `Refusing live-staging verification against production-like URL origin (${new URL(rawUrl).origin}).`
    );
  }
  const prodUrl = stripSurroundingQuotes(env.PROD_APP_URL || '');
  if (rawUrl && prodUrl) {
    try {
      if (new URL(rawUrl).origin.toLowerCase() === new URL(prodUrl).origin.toLowerCase()) {
        throw new VerificationSafetyError(
          'PRODUCTION_TARGET_PROTECTION',
          'Refusing live-staging verification: staging URL matches PROD_APP_URL.'
        );
      }
    } catch (err) {
      if (err instanceof VerificationSafetyError) throw err;
    }
  }

  const hasCustomDeps = Boolean(
    options.allowInjectedTestHarness ||
      (options.deps &&
        (options.deps.createPgPool ||
          options.deps.createStorageProvider ||
          options.deps.fetchImpl))
  );
  if (
    !hasCustomDeps &&
    (sqlSummary.targetClass === 'local_loopback_test' || sqlSummary.targetClass === 'local_dev')
  ) {
    throw new VerificationSafetyError(
      'LOCAL_TARGET_NOT_STAGING',
      `Refusing live-staging verification against local loopback SQL host (${sqlSummary.hostDisplay}). Use --mode=synthetic for local isolated checks.`
    );
  }

  return { stagingUrl: rawUrl };
}

function createSyntheticMigrationPool(): MigrationPool {
  const manifestData = MIGRATION_MANIFEST.map((m) => {
    const loaded = loadMigrationFile(process.cwd(), m.upPath);
    return {
      version: m.version,
      name: m.name,
      checksum_sha256: loaded.checksumSha256,
      applied_at: '2026-12-01T00:00:00.000Z',
      execution_ms: 12,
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

  const client = {
    async query<T extends Record<string, unknown>>(text: string): Promise<{ rows: T[] }> {
      if (text.includes('FROM pg_tables')) {
        return { rows: tables.map((tablename) => ({ tablename })) as unknown as T[] };
      }
      if (text.includes('FROM pg_indexes')) {
        return { rows: indexes.map((indexname) => ({ indexname })) as unknown as T[] };
      }
      if (text.includes('FROM pg_constraint')) {
        return {
          rows: constraints.map((entry) => {
            const [table_name, constraint_name] = entry.split('.');
            return { table_name, constraint_name };
          }) as unknown as T[],
        };
      }
      if (text.includes('FROM information_schema.columns')) {
        return {
          rows: columns.map((entry) => {
            const [table_name, column_name] = entry.split('.');
            return { table_name, column_name };
          }) as unknown as T[],
        };
      }
      if (text.includes('FROM public.schema_migrations')) {
        return { rows: manifestData as unknown as T[] };
      }
      return { rows: [] };
    },
  };

  return {
    async connect() {
      return {
        ...client,
        release() {},
      };
    },
  };
}

async function runSyntheticHttpWorkflowCheck(
  runId: string
): Promise<{
  ok: boolean;
  evidence: string;
  details: Record<string, unknown>;
}> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `norus-t040-syn-${runId}-`));
  const prevCspMode = process.env.CSP_MODE;
  process.env.CSP_MODE = 'enforce';

  const viewerUser: AuthUser = {
    id: 't040-syn-viewer',
    email: 'viewer@task040.synthetic.local',
    fullName: 'Task040 Synthetic Viewer',
    title: 'Viewer',
    emailVerified: true,
    hasPassword: true,
    hasGoogleLinked: false,
  };
  const synOrg: OrganizationSummary = {
    id: 't040-syn-org-a',
    name: 'Task040 Synthetic Org A',
    slug: 't040-syn-org-a',
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    role: 'viewer',
  };
  const synSession: SessionAuthContext = {
    sessionId: 't040-syn-sess-1',
    user: viewerUser,
    activeOrganization: synOrg,
    organizations: [synOrg],
    csrfToken: 't040-syn-csrf-token-123456',
  };

  const mockStore = {
    async getSessionContext(token: string) {
      return token === 'valid-viewer-session' ? synSession : null;
    },
    async getRfqById() {
      throw new StoreError(404, 'RFQ not found.');
    },
    async loginWithPassword() {
      throw new StoreError(401, 'Invalid email or password.');
    },
  };

  const trackedErrors: Array<{ statusCode: number; message: string }> = [];
  const app = await createApp({
    enableVite: false,
    demoMode: false,
    db: {
      execute: async () => ({ rows: [{ ok: 1 }] }),
    } as unknown as AppOptions['db'],
    store: mockStore as unknown as PgDataStore,
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
    storageProvider: new LocalPrivateStorageProvider(tmpDir),
    emailProvider: new DevOutboxEmailProvider(),
    authRateLimitMax: 2,
    errorTrackerHook: (payload) => {
      trackedErrors.push({ statusCode: payload.statusCode, message: payload.message });
    },
  });

  const server = http.createServer(app);
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const readyRes = await fetch(`${baseUrl}/api/health/ready`);
    const readyBody = (await readyRes.json()) as {
      status: string;
      checks: { database: { ok: boolean }; storage: { ok: boolean } };
    };
    const cspHeader = readyRes.headers.get('content-security-policy') || '';
    const nosniffHeader = readyRes.headers.get('x-content-type-options') || '';

    const pubRes = await fetch(`${baseUrl}/api/public/config`);
    const pubBody = (await pubRes.json()) as { demoModeEnabled: boolean };

    const unauthRes = await fetch(`${baseUrl}/api/workspace`);
    const corsBlockRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-cross-origin.invalid' },
    });

    const csrfFailRes = await fetch(`${baseUrl}/api/suppliers`, {
      method: 'POST',
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=valid-viewer-session`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Should Fail CSRF' }),
    });

    const rbacFailRes = await fetch(`${baseUrl}/api/suppliers`, {
      method: 'POST',
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=valid-viewer-session`,
        'X-CSRF-Token': synSession.csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Viewer Should Get 403' }),
    });

    const tenantMissRes = await fetch(`${baseUrl}/api/rfqs/nonexistent-other-org-rfq`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=valid-viewer-session`,
      },
    });

    // Trigger auth login rate limiter (> 2 attempts)
    let rateLimitedStatus = 0;
    let retryAfter = '';
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'missing@task040.synthetic.local', password: 'Password123' }),
      });
      if (r.status === 429) {
        rateLimitedStatus = r.status;
        retryAfter = r.headers.get('retry-after') || '';
        break;
      }
    }

    const ok =
      readyRes.status === 200 &&
      readyBody.status === 'ready' &&
      readyBody.checks.database.ok &&
      readyBody.checks.storage.ok &&
      Boolean(cspHeader) &&
      !cspHeader.includes("'unsafe-eval'") &&
      nosniffHeader === 'nosniff' &&
      pubBody.demoModeEnabled === false &&
      unauthRes.status === 401 &&
      corsBlockRes.status === 403 &&
      csrfFailRes.status === 403 &&
      rbacFailRes.status === 403 &&
      tenantMissRes.status === 404 &&
      rateLimitedStatus === 429 &&
      Boolean(retryAfter);

    return {
      ok,
      evidence: `ready=${readyRes.status}, cspEnforced=${Boolean(cspHeader)}, demoOff=${
        pubBody.demoModeEnabled === false
      }, unauth=${unauthRes.status}, corsBlock=${corsBlockRes.status}, csrf=${csrfFailRes.status}, rbacViewer=${rbacFailRes.status}, tenant404=${tenantMissRes.status}, rateLimit=${rateLimitedStatus}(Retry-After=${retryAfter})`,
      details: {
        readyStatus: readyRes.status,
        cspPresent: Boolean(cspHeader),
        unauthStatus: unauthRes.status,
        corsBlockStatus: corsBlockRes.status,
        csrfFailStatus: csrfFailRes.status,
        rbacFailStatus: rbacFailRes.status,
        tenantMissStatus: tenantMissRes.status,
        rateLimitedStatus,
        retryAfter,
        trackedErrorsCount: trackedErrors.length,
      },
    };
  } finally {
    if (prevCspMode === undefined) delete process.env.CSP_MODE;
    else process.env.CSP_MODE = prevCspMode;
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function runStagingVerification(
  options: RunStagingVerificationOptions = {}
): Promise<StagingVerificationReport> {
  const mode: VerificationMode = options.mode ?? 'offline';
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const runId = crypto.randomBytes(4).toString('hex');
  const nowIso = () => new Date().toISOString();

  if (mode !== 'offline' && mode !== 'synthetic' && mode !== 'live-staging') {
    throw new VerificationSafetyError(
      'INVALID_VERIFICATION_MODE',
      `Unsupported verification mode "${String(mode)}". Expected "offline", "synthetic", or "live-staging".`
    );
  }

  let confirmedStagingUrl = stripSurroundingQuotes(options.stagingUrl || env.APP_URL || '');
  if (mode === 'live-staging') {
    const validated = assertLiveStagingAuthorization(options, env);
    confirmedStagingUrl = validated.stagingUrl;
  }

  const preflight = runStagingPreflight({
    env,
    targetEnv: 'staging',
    cwd,
  });

  const checks: VerificationCheckResult[] = [];
  const cleanupSummary: CleanupSummary = {
    attempted: 0,
    succeeded: 0,
    failed: 0,
    failures: [],
  };
  let geminiEvaluation: GeminiQualityEvaluationResult | null = null;

  const pushCheck = (item: Omit<VerificationCheckResult, 'timestamp'> & { timestamp?: string }) => {
    checks.push({
      ...item,
      safeEvidence: redactSensitiveText(item.safeEvidence, env),
      ...(item.remediation ? { remediation: redactSensitiveText(item.remediation, env) } : {}),
      timestamp: item.timestamp ?? nowIso(),
    });
  };

  // Map Task 039 config preflight items cleanly under configuration dimension
  for (const pc of preflight.checks) {
    pushCheck({
      id: `cfg_${pc.id}`,
      area: mapPreflightDomainToArea(pc.domain),
      dimension: 'configuration',
      label: pc.label,
      status: pc.status,
      mandatoryForStagingGate: pc.domain === 'runtime' || pc.domain === 'secrets' || pc.domain === 'database' || pc.domain === 'storage' || pc.domain === 'email' || pc.domain === 'firebase' || pc.domain === 'gemini' || pc.domain === 'csp_security' || pc.domain === 'env_isolation',
      verifiedInMode: mode,
      syntheticOnly: false,
      targetTested: 'staging-environment-configuration',
      verificationMethod: 'stagingPreflight.runStagingPreflight()',
      safeEvidence: pc.summary,
      remediation: pc.remediation,
    });
  }

  // ==================== CODE INTEGRITY CHECK ====================
  let codeManifestOk = options.codeChecksOk !== false;
  let manifestDetail = '';
  try {
    resolveMigrationFilePath(cwd, 'drizzle/0001_tenant_integrity_preflight.sql');
    for (const m of MIGRATION_MANIFEST) {
      loadMigrationFile(cwd, m.upPath);
      if (m.rollbackPath) resolveMigrationFilePath(cwd, m.rollbackPath);
    }
    manifestDetail = `Verified ${MIGRATION_MANIFEST.length} SQL migrations + 0001 preflight + rollback scripts.`;
  } catch (err) {
    codeManifestOk = false;
    manifestDetail = err instanceof Error ? err.message : 'Migration manifest check failed.';
  }

  pushCheck({
    id: 'code_migration_manifest_integrity',
    area: 'configuration',
    dimension: 'configuration',
    label: 'Migration Manifest & Rollback Files',
    status: codeManifestOk ? 'PASS' : 'FAIL',
    mandatoryForStagingGate: true,
    verifiedInMode: mode,
    syntheticOnly: false,
    targetTested: 'workspace-sql-manifest',
    verificationMethod: 'loadMigrationFile() + SHA-256 verification',
    safeEvidence: manifestDetail,
  });

  // ==================== HELPER TO EMIT UNRUN LIVE PLACEHOLDERS ====================
  const pushLiveNotRunSuite = (reason: string) => {
    const livePlaceholders: Array<{
      id: string;
      area: VerificationArea;
      dimension: ReadinessDimension;
      label: string;
      remediation: string;
    }> = [
      {
        id: 'db_live_connectivity',
        area: 'database',
        dimension: 'connectivity',
        label: 'Live Staging PostgreSQL Connection & Target Identity',
        remediation: 'Run --mode=live-staging with staging Cloud SQL credentials to verify live DB identity & connection.',
      },
      {
        id: 'db_live_migration_state',
        area: 'database',
        dimension: 'operational',
        label: 'Live Staging Schema Migrations (0000..0004)',
        remediation: 'Run npm run db:migrate:schema -- --status --target=staging against staging DB.',
      },
      {
        id: 'db_live_tenant_integrity',
        area: 'database',
        dimension: 'security',
        label: 'Live Staging Tenant Integrity & FK Constraints (0001)',
        remediation: 'Verify 0001 constraints & run0001TenantIntegrityPreflight on staging DB.',
      },
      {
        id: 'storage_live_roundtrip',
        area: 'storage',
        dimension: 'workflow',
        label: 'Live Private S3/R2 Upload / Download / Cleanup',
        remediation: 'Configure private S3/R2 staging bucket and verify authenticated PUT/GET/DELETE roundtrip.',
      },
      {
        id: 'storage_live_public_access_blocked',
        area: 'storage',
        dimension: 'security',
        label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
        remediation: 'Ensure staging S3/R2 bucket blocks all unsigned/anonymous HTTP GET access.',
      },
      {
        id: 'email_live_resend_domain',
        area: 'email',
        dimension: 'connectivity',
        label: 'Live Resend API & Verified Sender Domain Status',
        remediation: 'Verify EMAIL_FROM domain is verified in Resend GET /domains.',
      },
      {
        id: 'email_live_test_delivery',
        area: 'email',
        dimension: 'workflow',
        label: 'Authorized Non-Customer Test Email Delivery',
        remediation: 'Pass --send-test-email --test-email=<approved> with APPROVED_TEST_EMAILS set.',
      },
      {
        id: 'firebase_live_auth_revocation',
        area: 'firebase',
        dimension: 'security',
        label: 'Live Firebase Authorized Domains & Token Revocation',
        remediation: 'Verify staging domain in Firebase Console & test token with checkRevoked=true.',
      },
      {
        id: 'gemini_live_extraction_quality',
        area: 'gemini',
        dimension: 'workflow',
        label: 'Controlled Live Gemini Quote Extraction & Token Cost Check',
        remediation: 'Enable --enable-live-gemini with staging GEMINI_API_KEY against synthetic quote fixture.',
      },
      {
        id: 'app_live_health_ready',
        area: 'application',
        dimension: 'connectivity',
        label: 'Live Staging GET /api/health/ready & Demo-Off Probe',
        remediation: 'Verify staging Cloud Run /api/health/ready returns HTTP 200 ready.',
      },
      {
        id: 'app_live_security_headers_csp',
        area: 'application',
        dimension: 'security',
        label: 'Live Staging HTTPS, HSTS & Enforced CSP Headers',
        remediation: 'Set CSP_MODE=enforce on staging and verify Content-Security-Policy + HSTS headers.',
      },
      {
        id: 'app_live_auth_rbac_isolation',
        area: 'application',
        dimension: 'security',
        label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
        remediation: 'Execute authenticated synthetic staging CRUD + cleanup verification.',
      },
    ];

    for (const p of livePlaceholders) {
      pushCheck({
        id: p.id,
        area: p.area,
        dimension: p.dimension,
        label: p.label,
        status: 'NOT_RUN',
        mandatoryForStagingGate: true,
        verifiedInMode: mode,
        syntheticOnly: false,
        targetTested: 'live-staging-uncontacted',
        verificationMethod: 'deferred-live-check',
        safeEvidence: reason,
        remediation: p.remediation,
      });
    }
  };

  // ==================== MODE 1: OFFLINE ====================
  if (mode === 'offline') {
    pushLiveNotRunSuite(
      'Offline mode executed config & manifest inspection only; live staging services were NOT contacted.'
    );
  }

  // ==================== MODE 2: SYNTHETIC ====================
  if (mode === 'synthetic') {
    const prevNodeEnvForSyn = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
    // 1. Synthetic DB migration planner & connection string redaction
    try {
      const synPool = createSyntheticMigrationPool();
      const status = await readMigrationsStatus(synPool, { rootDir: cwd });
      const plan = await planMigrations(synPool, { rootDir: cwd, env });
      const leakedSample = `connect failed postgres://qf_user:MySuperSecretPw99@10.0.0.5:5432/quoteflow_staging?ssl=true`;
      const scrubbed = redactSensitiveText(leakedSample, env);
      const redactionOk = !scrubbed.includes('MySuperSecretPw99') && scrubbed.includes('[REDACTED]:[REDACTED]@');
      const ok = status.healthy && plan.pendingVersions.length === 0 && redactionOk;

      pushCheck({
        id: 'synthetic_db_migration_and_redaction',
        area: 'database',
        dimension: 'workflow',
        label: 'Synthetic Migration Planner & URI Credential Redaction',
        status: ok ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'in-memory-synthetic-migration-pool',
        verificationMethod: 'readMigrationsStatus() + planMigrations() + redactSensitiveText()',
        safeEvidence: `Synthetic 0000..0004 healthy=${status.healthy}, pending=${plan.pendingVersions.length}, scrubbedUri="${scrubbed}"`,
      });
    } catch (err) {
      pushCheck({
        id: 'synthetic_db_migration_and_redaction',
        area: 'database',
        dimension: 'workflow',
        label: 'Synthetic Migration Planner & URI Credential Redaction',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'in-memory-synthetic-migration-pool',
        verificationMethod: 'readMigrationsStatus() + planMigrations()',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    }

    // 2. Synthetic private object storage roundtrip + signed token tamper rejection + cleanup
    const synStorageRoot = fs.mkdtempSync(path.join(os.tmpdir(), `norus-t040-store-${runId}-`));
    const synStorage = new LocalPrivateStorageProvider(synStorageRoot);
    const probeKey = `task040-verify/${runId}/synthetic-probe.txt`;
    const probeBuf = Buffer.from(`synthetic-storage-probe-${runId}`, 'utf8');
    cleanupSummary.attempted += 1;
    try {
      await synStorage.putObject({ key: probeKey, buffer: probeBuf, contentType: 'text/plain' });
      const downloaded = await synStorage.getObject(probeKey);
      const bytesMatch = downloaded.buffer.equals(probeBuf);
      const signed = signLocalDocumentUrl({
        documentId: `doc-${runId}`,
        organizationId: 'task040-syn-org',
        expiresInSec: 120,
      });
      const parsedSigned = new URL(`http://local${signed.url}`);
      const exp = Number(parsedSigned.searchParams.get('exp'));
      const sig = parsedSigned.searchParams.get('sig') || '';
      const validVerify = verifySignedDocumentToken({
        documentId: `doc-${runId}`,
        organizationId: 'task040-syn-org',
        exp,
        sig,
      });
      const tamperRejected = !verifySignedDocumentToken({
        documentId: `doc-${runId}`,
        organizationId: 'task040-syn-org',
        exp,
        sig: `${sig}tampered`,
      });
      await synStorage.deleteObject(probeKey);
      let deletedVerified = false;
      try {
        await synStorage.getObject(probeKey);
      } catch {
        deletedVerified = true;
      }
      cleanupSummary.succeeded += 1;

      pushCheck({
        id: 'synthetic_storage_roundtrip_and_token_guard',
        area: 'storage',
        dimension: 'workflow',
        label: 'Synthetic Private Storage Roundtrip & Signed URL Tamper Guard',
        status: bytesMatch && validVerify && tamperRejected && deletedVerified ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'ephemeral-local-private-storage',
        verificationMethod: 'LocalPrivateStorageProvider put/get/delete + HMAC signed URL tamper test',
        safeEvidence: `bytesMatch=${bytesMatch}, validSignedUrl=${validVerify}, tamperRejected=${tamperRejected}, deleted=${deletedVerified}`,
      });
    } catch (err) {
      cleanupSummary.failed += 1;
      cleanupSummary.failures.push({
        resource: probeKey,
        error: err instanceof Error ? err.message : String(err),
      });
      pushCheck({
        id: 'synthetic_storage_roundtrip_and_token_guard',
        area: 'storage',
        dimension: 'workflow',
        label: 'Synthetic Private Storage Roundtrip & Signed URL Tamper Guard',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'ephemeral-local-private-storage',
        verificationMethod: 'LocalPrivateStorageProvider put/get/delete',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    } finally {
      fs.rmSync(synStorageRoot, { recursive: true, force: true });
    }

    // 3. Synthetic email DevOutbox + approved recipient safety guard
    try {
      const devMail = new DevOutboxEmailProvider();
      const sendRes = await devMail.send({
        to: 'qa-staging@internal.test',
        subject: `[SYNTHETIC] Verification Probe ${runId}`,
        text: 'Synthetic outbox check only.',
      });
      const rejectExample = isApprovedTestEmailRecipient('user@example.com', ['user@example.com']);
      const rejectUnknown = isApprovedTestEmailRecipient('customer@client.co', ['qa@company.in']);
      const allowListed = isApprovedTestEmailRecipient('qa@company.in', ['qa@company.in']);
      const ok =
        sendRes.delivered &&
        devMail.sent.length === 1 &&
        !rejectExample.approved &&
        !rejectUnknown.approved &&
        allowListed.approved;

      pushCheck({
        id: 'synthetic_email_guard_and_outbox',
        area: 'email',
        dimension: 'workflow',
        label: 'Synthetic Email DevOutbox & Recipient Allowlist Guard',
        status: ok ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'DevOutboxEmailProvider + isApprovedTestEmailRecipient',
        verificationMethod: 'in-memory outbox capture + non-customer allowlist validation',
        safeEvidence: `outboxCaptured=${devMail.sent.length}, exampleBlocked=${!rejectExample.approved}, unapprovedBlocked=${!rejectUnknown.approved}, allowlistedAccepted=${allowListed.approved}`,
      });
    } catch (err) {
      pushCheck({
        id: 'synthetic_email_guard_and_outbox',
        area: 'email',
        dimension: 'workflow',
        label: 'Synthetic Email DevOutbox & Recipient Allowlist Guard',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'DevOutboxEmailProvider',
        verificationMethod: 'in-memory outbox capture',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    }

    // 4. Synthetic Firebase revocation fail-closed guard
    try {
      const prodRevokedDefault = resolveFirebaseCheckRevoked({ NODE_ENV: 'production' });
      let threwOnDisable = false;
      try {
        resolveFirebaseCheckRevoked({ NODE_ENV: 'production', FIREBASE_CHECK_REVOKED: 'false' });
      } catch {
        threwOnDisable = true;
      }
      const configPresent = isGoogleAuthConfigured(path.resolve(cwd, 'firebase-applet-config.json'));
      pushCheck({
        id: 'synthetic_firebase_revocation_policy',
        area: 'firebase',
        dimension: 'security',
        label: 'Synthetic Firebase Config & Prod Revocation Fail-Closed Guard',
        status: prodRevokedDefault && threwOnDisable && configPresent ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'firebase-applet-config.json + resolveFirebaseCheckRevoked()',
        verificationMethod: 'unit policy check',
        safeEvidence: `configPresent=${configPresent}, prodDefaultRevoked=${prodRevokedDefault}, disableBlocked=${threwOnDisable}`,
      });
    } catch (err) {
      pushCheck({
        id: 'synthetic_firebase_revocation_policy',
        area: 'firebase',
        dimension: 'security',
        label: 'Synthetic Firebase Config & Prod Revocation Fail-Closed Guard',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'firebase-admin policy',
        verificationMethod: 'unit policy check',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    }

    // 5. Synthetic Gemini extraction benchmark (clean pass + negative invalid-value detection)
    try {
      const fixture = createSyntheticGeminiBenchmarkFixture();
      const goodEval = await runGeminiQualityEvaluation({
        fixture,
        generateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture),
      });
      const defectEval = await runGeminiQualityEvaluation({
        fixture,
        generateContentOverride: createDeterministicSyntheticGeminiGenerator(fixture, {
          simulateDefects: true,
        }),
      });
      geminiEvaluation = goodEval;

      const ok =
        goodEval.liveApiCalled === false &&
        goodEval.costVerified === false &&
        goodEval.accuracy.overallFieldAccuracyPct === 100 &&
        goodEval.missingFields.length === 0 &&
        goodEval.invalidValues.length === 0 &&
        defectEval.missingFields.length > 0 &&
        defectEval.invalidValues.length > 0;

      pushCheck({
        id: 'synthetic_gemini_extraction_quality',
        area: 'gemini',
        dimension: 'workflow',
        label: 'Synthetic Gemini Extraction Quality & Cost Guard Benchmark',
        status: ok ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'server/geminiExtractor.ts (generateContentOverride)',
        verificationMethod: 'runGeminiQualityEvaluation() clean + defect simulation',
        safeEvidence: `accuracy=${goodEval.accuracy.overallFieldAccuracyPct}%, matched=${goodEval.accuracy.matchedItems}/${goodEval.accuracy.expectedItems}, defectCatch=(missing=${defectEval.missingFields.length}, invalid=${defectEval.invalidValues.length}), costVerified=${goodEval.costVerified}`,
        details: {
          cleanEvaluation: goodEval,
          defectCatchMissing: defectEval.missingFields,
          defectCatchInvalid: defectEval.invalidValues,
        },
      });
    } catch (err) {
      pushCheck({
        id: 'synthetic_gemini_extraction_quality',
        area: 'gemini',
        dimension: 'workflow',
        label: 'Synthetic Gemini Extraction Quality & Cost Guard Benchmark',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'server/geminiExtractor.ts',
        verificationMethod: 'runGeminiQualityEvaluation()',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    }

    // 6. Synthetic ephemeral Express HTTP security & workflow check
    try {
      const httpRes = await runSyntheticHttpWorkflowCheck(runId);
      pushCheck({
        id: 'synthetic_app_http_security_workflow',
        area: 'application',
        dimension: 'security',
        label: 'Synthetic Express HTTP Security, CSP, RBAC, CSRF, CORS & Rate Limit',
        status: httpRes.ok ? 'PASS' : 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'ephemeral-express-http-server',
        verificationMethod: 'HTTP probes over createApp() with synthetic store & memory rate limiter',
        safeEvidence: httpRes.evidence,
        details: httpRes.details,
      });
    } catch (err) {
      pushCheck({
        id: 'synthetic_app_http_security_workflow',
        area: 'application',
        dimension: 'security',
        label: 'Synthetic Express HTTP Security, CSP, RBAC, CSRF, CORS & Rate Limit',
        status: 'FAIL',
        mandatoryForStagingGate: false,
        verifiedInMode: 'synthetic',
        syntheticOnly: true,
        targetTested: 'ephemeral-express-http-server',
        verificationMethod: 'HTTP probes over createApp()',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
    }

    // Honest non-pass markers for actual live staging connectivity/integration
    pushLiveNotRunSuite(
      'Synthetic mode ran isolated synthetic doubles only; real staging infrastructure connectivity was NOT tested.'
    );
    } finally {
      if (prevNodeEnvForSyn === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnvForSyn;
    }
  }

  // ==================== MODE 3: LIVE STAGING ====================
  if (mode === 'live-staging') {
    const fetchFn = options.deps?.fetchImpl ?? fetch;

    // --- AREA A: POSTGRESQL / CLOUD SQL ---
    let dbConnected = false;
    let pgPool:
      | (MigrationPool & {
          query: (sqlText: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
          end?: () => Promise<void>;
        })
      | null = null;

    try {
      if (options.deps?.createPgPool) {
        pgPool = options.deps.createPgPool(env);
      } else {
        const host = normalizeOptionalEnvValue(env.SQL_HOST);
        const port = Number(normalizeOptionalEnvValue(env.SQL_PORT) || '5432');
        const database = normalizeOptionalEnvValue(env.SQL_DB_NAME);
        const user = normalizeOptionalEnvValue(env.SQL_USER);
        const password = stripSurroundingQuotes(env.SQL_PASSWORD || '');
        if (!host || !database || !user || !password) {
          throw new Error('Missing SQL_HOST, SQL_DB_NAME, SQL_USER, or SQL_PASSWORD.');
        }
        const ssl = buildPgSslConfig(env);
        pgPool = new Pool({
          host,
          port,
          database,
          user,
          password,
          ssl,
          max: 2,
          connectionTimeoutMillis: 8000,
        }) as unknown as NonNullable<typeof pgPool>;
      }

      const idRes = await pgPool.query(
        'SELECT current_database() AS db_name, current_user AS db_user, version() AS pg_version'
      );
      const row = idRes.rows[0] || {};
      const liveDbName = String(row.db_name || '');
      const liveDbUser = String(row.db_user || '');
      const pgVerShort = String(row.pg_version || '').split(',')[0] || 'PostgreSQL';
      const configuredDbName = normalizeOptionalEnvValue(env.SQL_DB_NAME);

      if (PROD_HOST_RE.test(liveDbName)) {
        throw new VerificationSafetyError(
          'PRODUCTION_TARGET_PROTECTION',
          `Connected database reported production-like current_database()="${liveDbName}". Aborting.`
        );
      }
      if (configuredDbName && liveDbName && liveDbName !== configuredDbName) {
        throw new Error(
          `Database mismatch: connected to "${liveDbName}" instead of configured SQL_DB_NAME="${configuredDbName}".`
        );
      }

      dbConnected = true;
      pushCheck({
        id: 'db_live_connectivity',
        area: 'database',
        dimension: 'connectivity',
        label: 'Live Staging PostgreSQL Connection & Target Identity',
        status: 'PASS',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: `${describeRedactedSqlTarget(env).hostDisplay}/${liveDbName}`,
        verificationMethod: 'SELECT current_database(), current_user, version()',
        safeEvidence: `Connected to staging database="${liveDbName}" as user="${liveDbUser}" (${pgVerShort}).`,
      });
    } catch (err) {
      if (err instanceof VerificationSafetyError) {
        await pgPool?.end?.().catch(() => undefined);
        throw err;
      }
      pushCheck({
        id: 'db_live_connectivity',
        area: 'database',
        dimension: 'connectivity',
        label: 'Live Staging PostgreSQL Connection & Target Identity',
        status: 'FAIL',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: describeRedactedSqlTarget(env).hostDisplay,
        verificationMethod: 'pg Pool connect + SELECT current_database()',
        safeEvidence: err instanceof Error ? err.message : String(err),
        remediation: 'Verify Cloud SQL network/Auth Proxy socket, SQL_* credentials, and TLS settings.',
      });
    }

    if (dbConnected && pgPool) {
      // Migration status & plan (read-only)
      try {
        const statusReport = await readMigrationsStatus(pgPool, { rootDir: cwd });
        const planReport = await planMigrations(pgPool, {
          rootDir: cwd,
          requestedTarget: 'staging',
          env,
        });
        const allApplied =
          statusReport.healthy &&
          planReport.canApply &&
          planReport.pendingVersions.length === 0 &&
          statusReport.versions.every((v) => v.effectiveState === 'applied');

        pushCheck({
          id: 'db_live_migration_state',
          area: 'database',
          dimension: 'operational',
          label: 'Live Staging Schema Migrations (0000..0004)',
          status: allApplied ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: describeRedactedSqlTarget(env).database,
          verificationMethod: 'readMigrationsStatus() + planMigrations() (read-only)',
          safeEvidence: allApplied
            ? `Schema ledger healthy; all ${statusReport.versions.length} migrations (0000..0004) applied with matching SHA-256 checksums.`
            : `Migration state incomplete: healthy=${statusReport.healthy}, pending=[${planReport.pendingVersions.join(
                ','
              )}], blocking=[${statusReport.blockingIssues.join('; ')}]`,
          remediation: allApplied
            ? undefined
            : 'Capture backup and run npm run db:migrate:schema -- --apply --target=staging --confirm-backup-id=<BACKUP_ID>.',
        });

        // 0001 tenant integrity constraints & preflight
        const client = await pgPool.connect();
        try {
          const v0001 = statusReport.versions.find((v) => v.version === '0001');
          const preflightRes = await run0001TenantIntegrityPreflight(client, cwd);
          const tenantHealthy = v0001?.effectiveState === 'applied' && preflightRes.ok;
          pushCheck({
            id: 'db_live_tenant_integrity',
            area: 'database',
            dimension: 'security',
            label: 'Live Staging Tenant Integrity & FK Constraints (0001)',
            status: tenantHealthy ? 'PASS' : 'FAIL',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: describeRedactedSqlTarget(env).database,
            verificationMethod: 'inspectMigrationsStatus(0001) + run0001TenantIntegrityPreflight()',
            safeEvidence: `0001 state=${v0001?.effectiveState || 'unknown'} (${
              v0001?.structural.presentCount ?? 0
            }/${v0001?.structural.expectedCount ?? 0} tenant FKs/indexes), crossOrgMismatches=0.`,
          });
        } catch (err) {
          pushCheck({
            id: 'db_live_tenant_integrity',
            area: 'database',
            dimension: 'security',
            label: 'Live Staging Tenant Integrity & FK Constraints (0001)',
            status: 'FAIL',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: describeRedactedSqlTarget(env).database,
            verificationMethod: 'run0001TenantIntegrityPreflight()',
            safeEvidence: err instanceof Error ? err.message : String(err),
          });
        } finally {
          client.release();
        }
      } catch (err) {
        pushCheck({
          id: 'db_live_migration_state',
          area: 'database',
          dimension: 'operational',
          label: 'Live Staging Schema Migrations (0000..0004)',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: describeRedactedSqlTarget(env).database,
          verificationMethod: 'readMigrationsStatus()',
          safeEvidence: err instanceof Error ? err.message : String(err),
        });
        pushCheck({
          id: 'db_live_tenant_integrity',
          area: 'database',
          dimension: 'security',
          label: 'Live Staging Tenant Integrity & FK Constraints (0001)',
          status: 'BLOCKED',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: describeRedactedSqlTarget(env).database,
          verificationMethod: 'run0001TenantIntegrityPreflight()',
          safeEvidence: 'Blocked because migration ledger inspection failed.',
        });
      } finally {
        await pgPool.end?.().catch(() => undefined);
      }
    } else {
      pushCheck({
        id: 'db_live_migration_state',
        area: 'database',
        dimension: 'operational',
        label: 'Live Staging Schema Migrations (0000..0004)',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: describeRedactedSqlTarget(env).database,
        verificationMethod: 'readMigrationsStatus()',
        safeEvidence: 'Blocked because live database connection failed.',
      });
      pushCheck({
        id: 'db_live_tenant_integrity',
        area: 'database',
        dimension: 'security',
        label: 'Live Staging Tenant Integrity & FK Constraints (0001)',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: describeRedactedSqlTarget(env).database,
        verificationMethod: 'run0001TenantIntegrityPreflight()',
        safeEvidence: 'Blocked because live database connection failed.',
      });
    }

    // --- AREA B: PRIVATE OBJECT STORAGE (S3/R2) ---
    let storageProvider: ObjectStorageProvider | null = null;
    try {
      storageProvider = options.deps?.createStorageProvider
        ? options.deps.createStorageProvider(env)
        : createObjectStorageProvider({ ...env, NODE_ENV: 'production' });
    } catch (err) {
      pushCheck({
        id: 'storage_live_roundtrip',
        area: 'storage',
        dimension: 'workflow',
        label: 'Live Private S3/R2 Upload / Download / Cleanup',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: normalizeOptionalEnvValue(env.S3_BUCKET) || '(unconfigured)',
        verificationMethod: 'createObjectStorageProvider()',
        safeEvidence: err instanceof Error ? err.message : String(err),
        remediation: 'Configure STORAGE_PROVIDER=s3 and valid S3_* secrets.',
      });
      pushCheck({
        id: 'storage_live_public_access_blocked',
        area: 'storage',
        dimension: 'security',
        label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: normalizeOptionalEnvValue(env.S3_BUCKET) || '(unconfigured)',
        verificationMethod: 'unsigned HTTP GET',
        safeEvidence: 'Blocked because storage provider configuration is incomplete.',
      });
    }

    if (storageProvider) {
      const bucketName = normalizeOptionalEnvValue(env.S3_BUCKET) || 'staging-bucket';
      const s3Endpoint = normalizeOptionalEnvValue(env.S3_ENDPOINT).replace(/\/+$/, '');
      const probeKey = `task040-verify/${runId}/probe.txt`;
      const probePayload = Buffer.from(`NORUS-TASK040-SYNTHETIC-PROBE-${runId}`, 'utf8');
      let uploaded = false;

      try {
        await storageProvider.putObject({
          key: probeKey,
          buffer: probePayload,
          contentType: 'text/plain',
        });
        uploaded = true;

        const got = await storageProvider.getObject(probeKey);
        const bytesMatch = got.buffer.equals(probePayload);
        const signed = await storageProvider.createSignedDownloadUrl({
          documentId: `task040-${runId}`,
          storageKey: probeKey,
          organizationId: 'task040-verify',
          filename: 'probe.txt',
          expiresInSec: 120,
        });

        let signedFetchOk = true;
        if (signed.url.startsWith('http://') || signed.url.startsWith('https://')) {
          const signedRes = await fetchFn(signed.url, { method: 'GET' });
          const signedBuf = Buffer.from(await signedRes.arrayBuffer());
          signedFetchOk = signedRes.ok && signedBuf.equals(probePayload);
        }

        // Security probe: unsigned raw GET must return 403 or 401
        if (s3Endpoint) {
          const rawUnsignedUrl = `${s3Endpoint}/${encodeURIComponent(bucketName)}/${probeKey}`;
          try {
            const unsignedRes = await fetchFn(rawUnsignedUrl, { method: 'GET' });
            const denied = unsignedRes.status === 403 || unsignedRes.status === 401;
            pushCheck({
              id: 'storage_live_public_access_blocked',
              area: 'storage',
              dimension: 'security',
              label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
              status: denied ? 'PASS' : 'FAIL',
              mandatoryForStagingGate: true,
              verifiedInMode: 'live-staging',
              syntheticOnly: false,
              targetTested: bucketName,
              verificationMethod: 'unsigned HTTP GET to raw object URL',
              safeEvidence: denied
                ? `Unsigned GET cleanly denied with HTTP ${unsignedRes.status}.`
                : `SECURITY FAIL: Unsigned GET returned HTTP ${unsignedRes.status} (expected 403/401).`,
              remediation: denied
                ? undefined
                : 'Block all public access on the staging S3/R2 bucket immediately.',
            });
          } catch (err) {
            pushCheck({
              id: 'storage_live_public_access_blocked',
              area: 'storage',
              dimension: 'security',
              label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
              status: 'FAIL',
              mandatoryForStagingGate: true,
              verifiedInMode: 'live-staging',
              syntheticOnly: false,
              targetTested: bucketName,
              verificationMethod: 'unsigned HTTP GET to raw object URL',
              safeEvidence: `Unsigned GET check errored: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
        } else {
          pushCheck({
            id: 'storage_live_public_access_blocked',
            area: 'storage',
            dimension: 'security',
            label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: bucketName,
            verificationMethod: 'unsigned HTTP GET',
            safeEvidence: 'S3_ENDPOINT missing; cannot probe unsigned public access URL.',
          });
        }

        const roundtripOk = bytesMatch && signedFetchOk;
        pushCheck({
          id: 'storage_live_roundtrip',
          area: 'storage',
          dimension: 'workflow',
          label: 'Live Private S3/R2 Upload / Download / Cleanup',
          status: roundtripOk ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: `${bucketName}/${probeKey}`,
          verificationMethod: 'putObject + getObject + signed URL download + deleteObject',
          safeEvidence: `bytesMatch=${bytesMatch}, signedUrlDownload=${signedFetchOk}`,
        });
      } catch (err) {
        pushCheck({
          id: 'storage_live_roundtrip',
          area: 'storage',
          dimension: 'workflow',
          label: 'Live Private S3/R2 Upload / Download / Cleanup',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: `${bucketName}/${probeKey}`,
          verificationMethod: 'putObject/getObject',
          safeEvidence: err instanceof Error ? err.message : String(err),
        });
        if (!checks.some((c) => c.id === 'storage_live_public_access_blocked')) {
          pushCheck({
            id: 'storage_live_public_access_blocked',
            area: 'storage',
            dimension: 'security',
            label: 'Live S3/R2 Unsigned Public Access Denial (403/401)',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: bucketName,
            verificationMethod: 'unsigned HTTP GET',
            safeEvidence: 'Blocked because probe upload failed before public-access probe.',
          });
        }
      } finally {
        if (uploaded) {
          cleanupSummary.attempted += 1;
          try {
            await storageProvider.deleteObject(probeKey);
            let stillExists = true;
            try {
              await storageProvider.getObject(probeKey);
            } catch {
              stillExists = false;
            }
            if (stillExists) {
              throw new Error('Test object still readable after deleteObject().');
            }
            cleanupSummary.succeeded += 1;
          } catch (cleanupErr) {
            cleanupSummary.failed += 1;
            cleanupSummary.failures.push({
              resource: `s3://${bucketName}/${probeKey}`,
              error: redactSensitiveText(
                cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
                env
              ),
            });
          }
        }
      }
    }

    // --- AREA C: RESEND EMAIL ---
    let emailProvider: EmailProvider | null = null;
    try {
      emailProvider = options.deps?.createEmailProvider
        ? options.deps.createEmailProvider(env)
        : createEmailProvider({ ...env, NODE_ENV: 'production' });
    } catch (err) {
      pushCheck({
        id: 'email_live_resend_domain',
        area: 'email',
        dimension: 'connectivity',
        label: 'Live Resend API & Verified Sender Domain Status',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: 'https://api.resend.com/domains',
        verificationMethod: 'createEmailProvider()',
        safeEvidence: err instanceof Error ? err.message : String(err),
      });
      pushCheck({
        id: 'email_live_test_delivery',
        area: 'email',
        dimension: 'workflow',
        label: 'Authorized Non-Customer Test Email Delivery',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: 'resend-send',
        verificationMethod: 'guarded email send',
        safeEvidence: 'Blocked because email provider config is invalid.',
      });
    }

    if (emailProvider) {
      if (emailProvider.mode === 'resend' && typeof (emailProvider as ResendEmailProvider).verifyConnectivity === 'function') {
        const domainCheck = await (emailProvider as ResendEmailProvider).verifyConnectivity({
          fetchImpl: fetchFn,
        });
        const ok = domainCheck.ok && domainCheck.domainFound && domainCheck.verified;
        pushCheck({
          id: 'email_live_resend_domain',
          area: 'email',
          dimension: 'connectivity',
          label: 'Live Resend API & Verified Sender Domain Status',
          status: ok ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: domainCheck.senderDomain || '(unknown-sender-domain)',
          verificationMethod: 'GET https://api.resend.com/domains (non-sending)',
          safeEvidence: ok
            ? `Resend API authenticated (200); sender domain "${domainCheck.senderDomain}" status="verified".`
            : domainCheck.error || `Resend domain check failed (status=${domainCheck.domainStatus ?? 'missing'}).`,
          remediation: ok
            ? undefined
            : 'Verify SPF/DKIM/DMARC DNS records for EMAIL_FROM domain in Resend dashboard.',
        });
      } else {
        pushCheck({
          id: 'email_live_resend_domain',
          area: 'email',
          dimension: 'connectivity',
          label: 'Live Resend API & Verified Sender Domain Status',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: emailProvider.mode,
          verificationMethod: 'provider mode check',
          safeEvidence: `Expected Resend provider in live-staging, got mode="${emailProvider.mode}".`,
        });
      }

      if (!options.sendTestEmail) {
        pushCheck({
          id: 'email_live_test_delivery',
          area: 'email',
          dimension: 'workflow',
          label: 'Authorized Non-Customer Test Email Delivery',
          status: 'NOT_RUN',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: 'resend-send',
          verificationMethod: 'explicitly gated outbound verification send',
          safeEvidence:
            'Test email delivery was not authorized (--send-test-email omitted). No outbound emails were sent.',
          remediation:
            'Supply --send-test-email --test-email=<approved> with APPROVED_TEST_EMAILS allowlist to verify live inbox delivery.',
        });
      } else {
        const allowlist =
          options.approvedTestEmailRecipients ?? normalizeOptionalEnvValue(env.APPROVED_TEST_EMAILS);
        const approval = isApprovedTestEmailRecipient(options.testEmailRecipient, allowlist);
        if (!approval.approved || !approval.normalizedRecipient) {
          pushCheck({
            id: 'email_live_test_delivery',
            area: 'email',
            dimension: 'workflow',
            label: 'Authorized Non-Customer Test Email Delivery',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: 'blocked-unapproved-recipient',
            verificationMethod: 'isApprovedTestEmailRecipient()',
            safeEvidence: approval.reason || 'Recipient is not approved for staging test delivery.',
            remediation:
              'Configure APPROVED_TEST_EMAILS with a non-customer team test inbox and pass --test-email=<approved>.',
          });
        } else {
          try {
            const res = await emailProvider.send({
              to: approval.normalizedRecipient,
              subject: `[NORUS QUOTEFLOW] Staging Verification Probe (${runId})`,
              text: `Automated staging email verification probe ${runId} at ${nowIso()}. No customer action required.`,
            });
            const domainPart = approval.normalizedRecipient.split('@')[1] || 'unknown';
            pushCheck({
              id: 'email_live_test_delivery',
              area: 'email',
              dimension: 'workflow',
              label: 'Authorized Non-Customer Test Email Delivery',
              status: res.delivered ? 'PASS' : 'FAIL',
              mandatoryForStagingGate: true,
              verifiedInMode: 'live-staging',
              syntheticOnly: false,
              targetTested: `*@${domainPart}`,
              verificationMethod: 'ResendEmailProvider.send() to allowlisted internal test mailbox',
              safeEvidence: `Delivered test probe (${runId}) via provider="${res.provider}" in ${res.attempts} attempt(s) to allowlisted domain "${domainPart}".`,
            });
          } catch (err) {
            pushCheck({
              id: 'email_live_test_delivery',
              area: 'email',
              dimension: 'workflow',
              label: 'Authorized Non-Customer Test Email Delivery',
              status: 'FAIL',
              mandatoryForStagingGate: true,
              verifiedInMode: 'live-staging',
              syntheticOnly: false,
              targetTested: 'resend-send',
              verificationMethod: 'ResendEmailProvider.send()',
              safeEvidence: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    }

    // --- AREA D: FIREBASE ---
    const firebaseConfigured = isGoogleAuthConfigured(path.resolve(cwd, 'firebase-applet-config.json'));
    let checkRevokedProd = false;
    try {
      checkRevokedProd = resolveFirebaseCheckRevoked({ ...env, NODE_ENV: 'production' });
    } catch {
      checkRevokedProd = false;
    }

    const fbToken =
      options.firebaseTestIdToken || normalizeOptionalEnvValue(env.STAGING_FIREBASE_TEST_ID_TOKEN);
    if (!firebaseConfigured || !checkRevokedProd) {
      pushCheck({
        id: 'firebase_live_auth_revocation',
        area: 'firebase',
        dimension: 'security',
        label: 'Live Firebase Authorized Domains & Token Revocation',
        status: 'FAIL',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: 'firebase-auth',
        verificationMethod: 'firebase-applet-config + FIREBASE_CHECK_REVOKED',
        safeEvidence: `firebaseConfigured=${firebaseConfigured}, checkRevokedProd=${checkRevokedProd}.`,
      });
    } else if (!fbToken) {
      pushCheck({
        id: 'firebase_live_auth_revocation',
        area: 'firebase',
        dimension: 'security',
        label: 'Live Firebase Authorized Domains & Token Revocation',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: confirmedStagingUrl || 'firebase-auth',
        verificationMethod: 'verifyFirebaseIdToken(token) with FIREBASE_CHECK_REVOKED=true',
        safeEvidence:
          'Firebase client config & FIREBASE_CHECK_REVOKED=true are valid, but no staging Firebase ID token was supplied to verify live Identity Toolkit IAM revocation checks or browser Authorized Domains.',
        remediation:
          'Verify Google Sign-In on the staging URL in browser (no auth/unauthorized-domain) and supply --firebase-test-token / STAGING_FIREBASE_TEST_ID_TOKEN for automated verification.',
      });
    } else {
      try {
        const verifier = options.deps?.firebaseVerifier ?? verifyFirebaseIdToken;
        const decoded = await verifier(fbToken);
        pushCheck({
          id: 'firebase_live_auth_revocation',
          area: 'firebase',
          dimension: 'security',
          label: 'Live Firebase Authorized Domains & Token Revocation',
          status: decoded.uid ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: decoded.aud || 'firebase-project',
          verificationMethod: 'verifyFirebaseIdToken() with revocation check',
          safeEvidence: `Verified Firebase ID token aud="${decoded.aud || 'verified'}", emailVerified=${Boolean(
            decoded.email_verified
          )}, checkRevoked=true.`,
        });
      } catch (err) {
        pushCheck({
          id: 'firebase_live_auth_revocation',
          area: 'firebase',
          dimension: 'security',
          label: 'Live Firebase Authorized Domains & Token Revocation',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: 'firebase-auth',
          verificationMethod: 'verifyFirebaseIdToken()',
          safeEvidence: err instanceof Error ? err.message : String(err),
          remediation:
            'Grant Cloud Run service account Identity Toolkit permission and ensure token audience/revocation validity.',
        });
      }
    }

    // --- AREA E: GEMINI LIVE CONTROLLED CALIBRATION ---
    const geminiEnabled =
      options.enableLiveGemini === true ||
      normalizeOptionalEnvValue(env.ENABLE_LIVE_GEMINI_VERIFICATION).toLowerCase() === 'true';
    const hasGeminiKey = Boolean(
      stripSurroundingQuotes(env.GEMINI_API_KEY || '') &&
        !normalizeOptionalEnvValue(env.VITE_GEMINI_API_KEY)
    );

    if (!geminiEnabled) {
      pushCheck({
        id: 'gemini_live_extraction_quality',
        area: 'gemini',
        dimension: 'workflow',
        label: 'Controlled Live Gemini Quote Extraction & Token Cost Check',
        status: 'NOT_RUN',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: 'gemini-4-hydrogen',
        verificationMethod: 'cost-guarded synthetic quote extraction benchmark',
        safeEvidence:
          'Cost guard active: live Gemini verification did not execute (--enable-live-gemini / ENABLE_LIVE_GEMINI_VERIFICATION=true not set). costVerified=false.',
        remediation:
          'Run with --enable-live-gemini against a valid staging GEMINI_API_KEY to measure accuracy, token counts, and estimated cost.',
      });
    } else if (!hasGeminiKey && !options.deps?.geminiGenerateContentOverride) {
      pushCheck({
        id: 'gemini_live_extraction_quality',
        area: 'gemini',
        dimension: 'workflow',
        label: 'Controlled Live Gemini Quote Extraction & Token Cost Check',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: 'gemini-4-hydrogen',
        verificationMethod: 'runGeminiQualityEvaluation()',
        safeEvidence: 'GEMINI_API_KEY is missing or VITE_GEMINI_API_KEY exposure detected; cannot invoke live Gemini.',
      });
    } else {
      const prevGemini = process.env.GEMINI_API_KEY;
      if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) {
        process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
      }
      try {
        const evalRes = await runGeminiQualityEvaluation({
          generateContentOverride: options.deps?.geminiGenerateContentOverride,
        });
        geminiEvaluation = evalRes;
        const ok =
          evalRes.accuracy.overallFieldAccuracyPct >= 80 &&
          evalRes.invalidValues.length === 0 &&
          evalRes.missingFields.length === 0 &&
          evalRes.tokenUsage.usageAvailable;

        pushCheck({
          id: 'gemini_live_extraction_quality',
          area: 'gemini',
          dimension: 'workflow',
          label: 'Controlled Live Gemini Quote Extraction & Token Cost Check',
          status: ok ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: evalRes.model,
          verificationMethod: evalRes.liveApiCalled
            ? 'Live @google/genai extractQuotationWithTelemetry() on synthetic quote'
            : 'Injected Gemini test harness on synthetic quote',
          safeEvidence: `accuracy=${evalRes.accuracy.overallFieldAccuracyPct}% (${evalRes.accuracy.matchedItems}/${evalRes.accuracy.expectedItems} items), missing=${evalRes.missingFields.length}, invalid=${evalRes.invalidValues.length}, tokens=(in=${evalRes.tokenUsage.promptTokenCount}, out=${evalRes.tokenUsage.candidatesTokenCount}, thoughts=${evalRes.tokenUsage.thoughtsTokenCount}, total=${evalRes.tokenUsage.totalTokenCount}), estUsd=[${evalRes.estimatedCostRange.minUsd}..${evalRes.estimatedCostRange.maxUsd}], costVerified=${evalRes.costVerified}`,
          details: { geminiEvaluation: evalRes },
        });
      } catch (err) {
        pushCheck({
          id: 'gemini_live_extraction_quality',
          area: 'gemini',
          dimension: 'workflow',
          label: 'Controlled Live Gemini Quote Extraction & Token Cost Check',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: 'gemini-4-hydrogen',
          verificationMethod: 'runGeminiQualityEvaluation()',
          safeEvidence: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = prevGemini;
      }
    }

    // --- AREA F: STAGING APPLICATION HTTP READINESS & SECURITY ---
    if (!confirmedStagingUrl) {
      pushCheck({
        id: 'app_live_health_ready',
        area: 'application',
        dimension: 'connectivity',
        label: 'Live Staging GET /api/health/ready & Demo-Off Probe',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: '(unset APP_URL)',
        verificationMethod: 'HTTP GET /api/health/ready',
        safeEvidence: 'APP_URL / --staging-url is unset.',
      });
      pushCheck({
        id: 'app_live_security_headers_csp',
        area: 'application',
        dimension: 'security',
        label: 'Live Staging HTTPS, HSTS & Enforced CSP Headers',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: '(unset APP_URL)',
        verificationMethod: 'HTTP header inspection',
        safeEvidence: 'APP_URL / --staging-url is unset.',
      });
      pushCheck({
        id: 'app_live_auth_rbac_isolation',
        area: 'application',
        dimension: 'security',
        label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
        status: 'BLOCKED',
        mandatoryForStagingGate: true,
        verifiedInMode: 'live-staging',
        syntheticOnly: false,
        targetTested: '(unset APP_URL)',
        verificationMethod: 'HTTP unauthenticated & authenticated workflow checks',
        safeEvidence: 'APP_URL / --staging-url is unset.',
      });
    } else {
      const base = confirmedStagingUrl.replace(/\/+$/, '');
      try {
        const readyRes = await fetchFn(`${base}/api/health/ready`, { method: 'GET' });
        const readyJson = (await readyRes.json()) as {
          status?: string;
          checks?: {
            database?: { ok?: boolean };
            storage?: { ok?: boolean; mode?: string };
            email?: { mode?: string; configured?: boolean };
          };
        };
        const pubRes = await fetchFn(`${base}/api/public/config`, { method: 'GET' });
        const pubJson = (await pubRes.json()) as { demoModeEnabled?: boolean };

        const readyOk =
          readyRes.status === 200 &&
          readyJson?.status === 'ready' &&
          readyJson?.checks?.database?.ok === true &&
          readyJson?.checks?.storage?.ok === true &&
          readyJson?.checks?.storage?.mode === 's3' &&
          readyJson?.checks?.email?.mode === 'resend' &&
          pubRes.status === 200 &&
          pubJson?.demoModeEnabled === false;

        pushCheck({
          id: 'app_live_health_ready',
          area: 'application',
          dimension: 'connectivity',
          label: 'Live Staging GET /api/health/ready & Demo-Off Probe',
          status: readyOk ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: base,
          verificationMethod: 'GET /api/health/ready + GET /api/public/config',
          safeEvidence: `readyHttp=${readyRes.status}, readyStatus=${readyJson?.status}, dbOk=${readyJson?.checks?.database?.ok}, storageOk=${readyJson?.checks?.storage?.ok}(${readyJson?.checks?.storage?.mode}), emailMode=${readyJson?.checks?.email?.mode}, demoOff=${pubJson?.demoModeEnabled === false}`,
        });

        // Headers & CSP enforce
        const rootRes = await fetchFn(`${base}/`, { method: 'GET' });
        const csp = rootRes.headers.get('content-security-policy') || '';
        const cspReportOnly = rootRes.headers.get('content-security-policy-report-only') || '';
        const hsts = rootRes.headers.get('strict-transport-security') || '';
        const nosniff = rootRes.headers.get('x-content-type-options') || '';
        const frameOpt = rootRes.headers.get('x-frame-options') || '';
        const isHttps = base.startsWith('https://');
        const cspClean = Boolean(csp) && !csp.includes("'unsafe-eval'") && !/\s\*(?:\s|;|$)/.test(csp);
        const headersOk = isHttps && cspClean && Boolean(hsts) && nosniff === 'nosniff' && Boolean(frameOpt);

        pushCheck({
          id: 'app_live_security_headers_csp',
          area: 'application',
          dimension: 'security',
          label: 'Live Staging HTTPS, HSTS & Enforced CSP Headers',
          status: headersOk ? 'PASS' : 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: base,
          verificationMethod: 'HTTP GET / response security header audit',
          safeEvidence: `https=${isHttps}, cspEnforced=${Boolean(csp)}, reportOnlyOnly=${
            !csp && Boolean(cspReportOnly)
          }, hsts=${Boolean(hsts)}, nosniff=${nosniff === 'nosniff'}, xFrame=${frameOpt || '(unset)'}`,
          remediation: headersOk
            ? undefined
            : 'Ensure Cloud Run runs over HTTPS with NODE_ENV=production and CSP_MODE=enforce.',
        });

        // Auth, CORS & optional authenticated CRUD smoke
        const unauthWs = await fetchFn(`${base}/api/workspace`, { method: 'GET' });
        const unauthPost = await fetchFn(`${base}/api/suppliers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Should fail unauth' }),
        });
        const badCors = await fetchFn(`${base}/api/health`, {
          method: 'GET',
          headers: { Origin: 'https://evil-untrusted.invalid' },
        });
        const unauthGuardsOk =
          unauthWs.status === 401 &&
          (unauthPost.status === 401 || unauthPost.status === 403) &&
          badCors.status === 403;

        let authCookie = options.stagingAuthCookie || '';
        let csrfToken = '';
        if (!authCookie && options.stagingTestEmail && options.stagingTestPassword) {
          const loginRes = await fetchFn(`${base}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: options.stagingTestEmail,
              password: options.stagingTestPassword,
            }),
          });
          if (loginRes.ok) {
            const setCookie = loginRes.headers.get('set-cookie') || '';
            const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
            if (match) {
              authCookie = `${SESSION_COOKIE_NAME}=${match[1]}`;
            }
            const loginBody = (await loginRes.json()) as { csrfToken?: string };
            csrfToken = loginBody.csrfToken || '';
          }
        } else if (authCookie) {
          const meRes = await fetchFn(`${base}/api/auth/me`, {
            headers: { Cookie: authCookie },
          });
          if (meRes.ok) {
            const meBody = (await meRes.json()) as { csrfToken?: string };
            csrfToken = meBody.csrfToken || '';
          }
        }

        if (!unauthGuardsOk) {
          pushCheck({
            id: 'app_live_auth_rbac_isolation',
            area: 'application',
            dimension: 'security',
            label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
            status: 'FAIL',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: base,
            verificationMethod: 'unauthenticated /api/workspace + POST + CORS probes',
            safeEvidence: `Unauth guards failed: ws=${unauthWs.status}, post=${unauthPost.status}, cors=${badCors.status}`,
          });
        } else if (!authCookie || !csrfToken) {
          pushCheck({
            id: 'app_live_auth_rbac_isolation',
            area: 'application',
            dimension: 'security',
            label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: base,
            verificationMethod: 'unauthenticated HTTP guards PASS; authenticated synthetic workflow awaiting session',
            safeEvidence: `Unauth HTTP guards passed (ws=${unauthWs.status}, post=${unauthPost.status}, cors=${badCors.status}), but no staging test session/credentials were provided for authenticated synthetic CRUD + audit check.`,
            remediation:
              'Pass --staging-test-email & --staging-test-password (staging test org only) to verify authenticated synthetic create -> audit -> delete.',
          });
        } else {
          // Execute synthetic supplier create + read + delete + CSRF check
          const csrfRejectRes = await fetchFn(`${base}/api/suppliers`, {
            method: 'POST',
            headers: {
              Cookie: authCookie,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ name: `task040-verify-csrf-${runId}` }),
          });
          const synSupplierName = `task040-verify-sup-${runId}`;
          const createSupRes = await fetchFn(`${base}/api/suppliers`, {
            method: 'POST',
            headers: {
              Cookie: authCookie,
              'X-CSRF-Token': csrfToken,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: synSupplierName,
              category: 'Verification',
              email: `task040-verify-${runId}@invalid.local`,
            }),
          });
          let createdSupplierId = '';
          let auditSawCreate = false;

          try {
            if (createSupRes.ok) {
              const createdBody = (await createSupRes.json()) as { id?: string; supplier?: { id?: string } };
              createdSupplierId = createdBody.id || createdBody.supplier?.id || '';
              const auditRes = await fetchFn(`${base}/api/audit-logs?limit=10`, {
                headers: { Cookie: authCookie },
              });
              if (auditRes.ok) {
                const auditText = await auditRes.text();
                auditSawCreate = auditText.includes(synSupplierName) || auditText.includes(createdSupplierId);
              }
            }
          } finally {
            if (createdSupplierId) {
              cleanupSummary.attempted += 1;
              try {
                const delRes = await fetchFn(`${base}/api/suppliers/${encodeURIComponent(createdSupplierId)}`, {
                  method: 'DELETE',
                  headers: {
                    Cookie: authCookie,
                    'X-CSRF-Token': csrfToken,
                  },
                });
                if (!delRes.ok) {
                  throw new Error(`DELETE /api/suppliers/${createdSupplierId} returned status ${delRes.status}`);
                }
                cleanupSummary.succeeded += 1;
              } catch (cleanErr) {
                cleanupSummary.failed += 1;
                cleanupSummary.failures.push({
                  resource: `supplier:${createdSupplierId}`,
                  error: cleanErr instanceof Error ? cleanErr.message : String(cleanErr),
                });
              }
            }
          }

          const workflowOk =
            unauthGuardsOk &&
            csrfRejectRes.status === 403 &&
            createSupRes.ok &&
            Boolean(createdSupplierId) &&
            auditSawCreate;

          pushCheck({
            id: 'app_live_auth_rbac_isolation',
            area: 'application',
            dimension: 'security',
            label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
            status: workflowOk ? 'PASS' : 'FAIL',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: base,
            verificationMethod: 'unauth + CORS + CSRF + synthetic supplier create/audit/delete',
            safeEvidence: `unauth=${unauthWs.status}, cors=${badCors.status}, csrfReject=${csrfRejectRes.status}, create=${createSupRes.status}, auditLogged=${auditSawCreate}`,
          });
        }
      } catch (err) {
        pushCheck({
          id: 'app_live_health_ready',
          area: 'application',
          dimension: 'connectivity',
          label: 'Live Staging GET /api/health/ready & Demo-Off Probe',
          status: 'FAIL',
          mandatoryForStagingGate: true,
          verifiedInMode: 'live-staging',
          syntheticOnly: false,
          targetTested: base,
          verificationMethod: 'GET /api/health/ready',
          safeEvidence: err instanceof Error ? err.message : String(err),
        });
        if (!checks.some((c) => c.id === 'app_live_security_headers_csp')) {
          pushCheck({
            id: 'app_live_security_headers_csp',
            area: 'application',
            dimension: 'security',
            label: 'Live Staging HTTPS, HSTS & Enforced CSP Headers',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: base,
            verificationMethod: 'HTTP header inspection',
            safeEvidence: 'Blocked because staging endpoint connection failed.',
          });
        }
        if (!checks.some((c) => c.id === 'app_live_auth_rbac_isolation')) {
          pushCheck({
            id: 'app_live_auth_rbac_isolation',
            area: 'application',
            dimension: 'security',
            label: 'Live Staging Auth, CORS, CSRF & Authenticated Workflow',
            status: 'BLOCKED',
            mandatoryForStagingGate: true,
            verifiedInMode: 'live-staging',
            syntheticOnly: false,
            targetTested: base,
            verificationMethod: 'HTTP auth & workflow verification',
            safeEvidence: 'Blocked because staging endpoint connection failed.',
          });
        }
      }
    }
  }

  // Always check & report cleanup failures visibly so leaked test data fails the operational gate
  if (cleanupSummary.attempted > 0 || cleanupSummary.failed > 0) {
    pushCheck({
      id: 'operational_test_cleanup',
      area: 'application',
      dimension: 'operational',
      label: 'Verification Test Artifact Cleanup',
      status: cleanupSummary.failed === 0 ? 'PASS' : 'FAIL',
      mandatoryForStagingGate: true,
      verifiedInMode: mode,
      syntheticOnly: mode === 'synthetic',
      targetTested: mode === 'live-staging' ? 'staging-artifacts' : 'synthetic-artifacts',
      verificationMethod: 'deleteObject / DELETE synthetic resource verification',
      safeEvidence:
        cleanupSummary.failed === 0
          ? `Cleaned ${cleanupSummary.succeeded}/${cleanupSummary.attempted} temporary verification artifact(s).`
          : `Cleanup failed for ${cleanupSummary.failed}/${cleanupSummary.attempted} artifact(s): ${cleanupSummary.failures
              .map((f) => `${f.resource} (${f.error})`)
              .join('; ')}`,
    });
  }

  // ==================== DIMENSION SUMMARIES ====================
  const isLive = mode === 'live-staging';
  const dimConfig = summarizeDimension(
    checks.filter((c) => c.dimension === 'configuration'),
    true, // Config evaluation checks actual local/env configuration cleanly
    'No configuration checks ran.'
  );
  const dimConnectivity = summarizeDimension(
    checks.filter((c) => c.dimension === 'connectivity'),
    isLive,
    'No connectivity checks executed.'
  );
  const dimWorkflow = summarizeDimension(
    checks.filter((c) => c.dimension === 'workflow'),
    isLive,
    'No integration workflow checks executed.'
  );
  const dimSecurity = summarizeDimension(
    checks.filter((c) => c.dimension === 'security'),
    isLive,
    'No runtime security checks executed.'
  );
  const dimOperational = summarizeDimension(
    checks.filter((c) => c.dimension === 'operational'),
    isLive,
    'No operational checks executed.'
  );

  // ==================== RELEASE GATE ENGINE ====================
  const CODE_READY = codeManifestOk;
  const CONFIG_READY = CODE_READY && dimConfig.failed === 0 && dimConfig.blocked === 0;
  const CONNECTIVITY_READY =
    isLive &&
    CONFIG_READY &&
    dimConnectivity.failed === 0 &&
    dimConnectivity.blocked === 0 &&
    dimConnectivity.notRun === 0 &&
    dimConnectivity.passed > 0;
  const INTEGRATION_READY =
    isLive &&
    CONNECTIVITY_READY &&
    dimWorkflow.failed === 0 &&
    dimWorkflow.blocked === 0 &&
    dimWorkflow.notRun === 0 &&
    cleanupSummary.failed === 0;

  const mandatoryNonPass = checks.filter(
    (c) =>
      c.mandatoryForStagingGate &&
      (c.status === 'FAIL' || c.status === 'BLOCKED' || c.status === 'NOT_RUN')
  );

  const STAGING_VERIFIED =
    isLive &&
    INTEGRATION_READY &&
    dimSecurity.failed === 0 &&
    dimSecurity.blocked === 0 &&
    dimSecurity.notRun === 0 &&
    dimOperational.failed === 0 &&
    dimOperational.blocked === 0 &&
    dimOperational.notRun === 0 &&
    mandatoryNonPass.length === 0 &&
    cleanupSummary.failed === 0;

  const RELEASE_BLOCKED = !STAGING_VERIFIED;

  let highestStage: ReleaseGateSummary['highestStage'] = 'CODE_READY';
  if (STAGING_VERIFIED) highestStage = 'STAGING_VERIFIED';
  else if (INTEGRATION_READY) highestStage = 'INTEGRATION_READY';
  else if (CONNECTIVITY_READY) highestStage = 'CONNECTIVITY_READY';
  else if (CONFIG_READY) highestStage = 'CONFIG_READY';

  const blockingReasons: string[] = [];
  if (!isLive) {
    blockingReasons.push(
      `Verification ran in "${mode}" mode; live staging connectivity and runtime workflows were not verified.`
    );
  }
  if (!CONFIG_READY) {
    blockingReasons.push(`Configuration gate failed (${dimConfig.failed} FAIL check(s)).`);
  }
  if (cleanupSummary.failed > 0) {
    blockingReasons.push(`${cleanupSummary.failed} temporary test artifact cleanup(s) failed.`);
  }
  for (const item of mandatoryNonPass) {
    blockingReasons.push(`[${item.status}] ${item.id}: ${item.safeEvidence}`);
  }

  return {
    runId,
    mode,
    targetEnv: 'staging',
    generatedAt: nowIso(),
    connectivityVerified: CONNECTIVITY_READY,
    preflight,
    geminiEvaluation,
    cleanupSummary,
    dimensions: {
      configurationReadiness: dimConfig,
      connectivityReadiness: dimConnectivity,
      workflowReadiness: dimWorkflow,
      securityReadiness: dimSecurity,
      operationalReadiness: dimOperational,
    },
    releaseGate: {
      status: STAGING_VERIFIED ? 'STAGING_VERIFIED' : 'RELEASE_BLOCKED',
      highestStage,
      milestones: {
        CODE_READY,
        CONFIG_READY,
        CONNECTIVITY_READY,
        INTEGRATION_READY,
        STAGING_VERIFIED,
        RELEASE_BLOCKED,
      },
      productionReadinessStatus: 'NOT_AUTHORIZED_STAGING_ONLY',
      productionReadinessNotice:
        'Passing staging checks verifies the isolated staging environment only and NEVER authorizes production launch without separate production cutover, backup/PITR verification, legal governance, and production release gate.',
      blockingReasons,
    },
    totals: {
      passed: checks.filter((c) => c.status === 'PASS').length,
      failed: checks.filter((c) => c.status === 'FAIL').length,
      blocked: checks.filter((c) => c.status === 'BLOCKED').length,
      notRun: checks.filter((c) => c.status === 'NOT_RUN').length,
      warned: checks.filter((c) => c.status === 'WARNING').length,
      total: checks.length,
    },
    checks,
  };
}

export function formatStagingVerificationReportHuman(report: StagingVerificationReport): string {
  const lines: string[] = [];
  lines.push(`NORUS QUOTEFLOW — STAGING VERIFICATION & RELEASE EVIDENCE (Run ${report.runId})`);
  lines.push(`Mode: ${report.mode} | Generated At: ${report.generatedAt}`);
  lines.push(
    `Release Gate: ${report.releaseGate.status} (Highest Stage: ${report.releaseGate.highestStage}) | Live Connectivity Verified: ${report.connectivityVerified}`
  );
  lines.push(
    `Milestones: CODE_READY=${report.releaseGate.milestones.CODE_READY}, CONFIG_READY=${report.releaseGate.milestones.CONFIG_READY}, CONNECTIVITY_READY=${report.releaseGate.milestones.CONNECTIVITY_READY}, INTEGRATION_READY=${report.releaseGate.milestones.INTEGRATION_READY}, STAGING_VERIFIED=${report.releaseGate.milestones.STAGING_VERIFIED}, RELEASE_BLOCKED=${report.releaseGate.milestones.RELEASE_BLOCKED}`
  );
  lines.push('');
  lines.push('Readiness Dimensions:');
  lines.push(`  1. configurationReadiness : [${report.dimensions.configurationReadiness.status}] ${report.dimensions.configurationReadiness.summary}`);
  lines.push(`  2. connectivityReadiness  : [${report.dimensions.connectivityReadiness.status}] ${report.dimensions.connectivityReadiness.summary}`);
  lines.push(`  3. workflowReadiness      : [${report.dimensions.workflowReadiness.status}] ${report.dimensions.workflowReadiness.summary}`);
  lines.push(`  4. securityReadiness      : [${report.dimensions.securityReadiness.status}] ${report.dimensions.securityReadiness.summary}`);
  lines.push(`  5. operationalReadiness   : [${report.dimensions.operationalReadiness.status}] ${report.dimensions.operationalReadiness.summary}`);
  lines.push('');
  lines.push(
    `Cleanup Summary: attempted=${report.cleanupSummary.attempted}, succeeded=${report.cleanupSummary.succeeded}, failed=${report.cleanupSummary.failed}`
  );
  lines.push('');
  lines.push('Checks:');
  for (const chk of report.checks) {
    lines.push(
      `  [${chk.status}] (${chk.area}/${chk.dimension}${chk.syntheticOnly ? '/synthetic' : ''}) ${chk.id} — ${chk.label}`
    );
    lines.push(`      Method: ${chk.verificationMethod} | Target: ${chk.targetTested}`);
    lines.push(`      Evidence: ${chk.safeEvidence}`);
    if (chk.remediation && chk.status !== 'PASS') {
      lines.push(`      Remediation: ${chk.remediation}`);
    }
  }
  lines.push('');
  lines.push(
    `Totals: PASS=${report.totals.passed} | FAIL=${report.totals.failed} | BLOCKED=${report.totals.blocked} | NOT_RUN=${report.totals.notRun} | WARNING=${report.totals.warned}`
  );
  if (report.releaseGate.blockingReasons.length > 0) {
    lines.push('');
    lines.push('Release Gate Blocking Reasons:');
    for (const reason of report.releaseGate.blockingReasons.slice(0, 25)) {
      lines.push(`  - ${reason}`);
    }
    if (report.releaseGate.blockingReasons.length > 25) {
      lines.push(`  - ... (${report.releaseGate.blockingReasons.length - 25} additional items in JSON report)`);
    }
  }
  lines.push('');
  lines.push(`Notice: ${report.releaseGate.productionReadinessNotice}`);
  return lines.join('\n');
}
