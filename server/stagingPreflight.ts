import fs from 'node:fs';
import path from 'node:path';
import {
  buildProductionCspPolicy,
  resolveDemoMode,
  resolveProductionAppUrl,
  resolveTrustProxySetting,
  validateHttpAppUrl,
} from '../server.ts';
import {
  buildPgSslConfig,
  isPgBouncerPoolerHost,
  RECOMMENDED_STAGING_SHARED_CORE_POOL_MAX,
  resolvePgPoolConfig,
  validateProductionSqlConfig,
} from '../src/db/index.ts';
import { createEmailProvider } from './emailService.ts';
import { resolveFirebaseCheckRevoked } from './firebase-admin.ts';
import {
  loadMigrationFile,
  MIGRATION_MANIFEST,
  resolveMigrationFilePath,
} from './migrationRunner.ts';
import { isGoogleAuthConfigured } from './monitoring.ts';
import { createObjectStorageProvider } from './objectStorage.ts';
import { resolveContactNotificationEmail } from './publicContact.ts';
import { resolveRateLimitHmacSecret } from './rateLimiter.ts';
import {
  isMaskedEnvPlaceholder,
  isPlaceholderSecret,
  normalizeOptionalEnvValue,
  redactSensitiveText,
  resolveCookieSameSite,
  stripSurroundingQuotes,
} from './security.ts';
import {
  describeRedactedSqlTarget,
  normalizeUrlOriginForComparison,
  type RedactedSqlTargetSummary,
} from './targetGuard.ts';

export type PreflightStatus = 'PASS' | 'FAIL' | 'WARNING';

export type PreflightDomain =
  | 'runtime'
  | 'secrets'
  | 'database'
  | 'storage'
  | 'email'
  | 'firebase'
  | 'gemini'
  | 'csp_security'
  | 'monitoring'
  | 'env_isolation';

export interface PreflightCheckItem {
  id: string;
  domain: PreflightDomain;
  label: string;
  status: PreflightStatus;
  summary: string;
  remediation?: string;
}

export interface StagingPreflightReport {
  targetEnv: 'staging' | 'production';
  checkedAt: string;
  connectivityVerified: false;
  connectivityNotice: string;
  redactedTarget: {
    sql: RedactedSqlTargetSummary;
    appUrl: string;
    storageBucket: string;
    storageEndpoint: string;
    emailFromConfigured: boolean;
    contactNotificationConfigured: boolean;
    firebaseProjectId: string | null;
  };
  summary: {
    passed: number;
    warned: number;
    failed: number;
    total: number;
    readyForConfigGate: boolean;
  };
  checks: PreflightCheckItem[];
  externalVerificationsRequired: string[];
}

export interface StagingPreflightOptions {
  env?: Record<string, string | undefined>;
  targetEnv?: 'staging' | 'production';
  cwd?: string;
}

const VALID_NEW_ORG_PLANS = new Set(['starter', 'professional', 'business', 'legacy']);

function maskOrFormatUrl(raw: string | undefined): string {
  const cleaned = normalizeOptionalEnvValue(raw);
  if (!cleaned || isPlaceholderSecret(cleaned)) return '(unset)';
  try {
    const parsed = new URL(cleaned);
    return parsed.origin;
  } catch {
    return '(invalid URL)';
  }
}

function readFirebaseProjectId(cwd: string): string | null {
  try {
    const cfgPath = path.resolve(cwd, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: unknown };
    return typeof parsed.projectId === 'string' && parsed.projectId.trim()
      ? parsed.projectId.trim()
      : null;
  } catch {
    return null;
  }
}

export function runStagingPreflight(options: StagingPreflightOptions = {}): StagingPreflightReport {
  const env = options.env ?? process.env;
  const targetEnv: 'staging' | 'production' =
    options.targetEnv === 'production' ? 'production' : 'staging';
  const cwd = options.cwd ?? process.cwd();
  const checks: PreflightCheckItem[] = [];

  const pushCheck = (item: PreflightCheckItem) => {
    checks.push({
      ...item,
      summary: redactSensitiveText(item.summary, env),
      ...(item.remediation ? { remediation: redactSensitiveText(item.remediation, env) } : {}),
    });
  };

  // ==================== 1. RUNTIME & APP_URL ====================
  const rawNodeEnv = normalizeOptionalEnvValue(env.NODE_ENV).toLowerCase();
  if (rawNodeEnv === 'production') {
    pushCheck({
      id: 'runtime_node_env',
      domain: 'runtime',
      label: 'NODE_ENV Fail-Closed Profile',
      status: 'PASS',
      summary: 'NODE_ENV="production" is set, enabling fail-closed startup guards, HSTS, Secure cookies, and static dist/ serving.',
    });
  } else {
    pushCheck({
      id: 'runtime_node_env',
      domain: 'runtime',
      label: 'NODE_ENV Fail-Closed Profile',
      status: 'FAIL',
      summary: `NODE_ENV is "${rawNodeEnv || '(unset)'}". Both staging and production deployments must run with NODE_ENV="production".`,
      remediation: 'Set NODE_ENV="production" in Cloud Run environment configuration.',
    });
  }

  try {
    resolveDemoMode({ nodeEnv: 'production', envDemoMode: env.DEMO_MODE });
    pushCheck({
      id: 'runtime_demo_mode',
      domain: 'runtime',
      label: 'DEMO_MODE Disabled',
      status: 'PASS',
      summary: 'DEMO_MODE is unset or "false"; synthetic no-login demo sandbox is disabled in production mode.',
    });
  } catch (err) {
    pushCheck({
      id: 'runtime_demo_mode',
      domain: 'runtime',
      label: 'DEMO_MODE Disabled',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Invalid DEMO_MODE setting.',
      remediation: 'Unset DEMO_MODE or set DEMO_MODE="false" for staging and production.',
    });
  }

  let validAppUrl = '';
  try {
    validAppUrl = resolveProductionAppUrl({ env });
    const parsedApp = new URL(validAppUrl);
    if (parsedApp.protocol !== 'https:') {
      pushCheck({
        id: 'runtime_app_url',
        domain: 'runtime',
        label: 'Canonical APP_URL',
        status: 'FAIL',
        summary: `APP_URL (${parsedApp.origin}) uses insecure ${parsedApp.protocol} instead of https://.`,
        remediation: 'Configure a TLS-backed https:// origin for APP_URL.',
      });
    } else {
      pushCheck({
        id: 'runtime_app_url',
        domain: 'runtime',
        label: 'Canonical APP_URL',
        status: 'PASS',
        summary: `APP_URL is configured as valid HTTPS origin (${parsedApp.origin}).`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'runtime_app_url',
      domain: 'runtime',
      label: 'Canonical APP_URL',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'APP_URL is missing or invalid.',
      remediation: `Set APP_URL="https://${targetEnv === 'staging' ? 'staging.' : 'app.'}<your-domain>"`,
    });
  }

  const rawAllowedOrigins = normalizeOptionalEnvValue(env.ALLOWED_ORIGINS);
  if (!rawAllowedOrigins) {
    pushCheck({
      id: 'runtime_allowed_origins',
      domain: 'runtime',
      label: 'CORS ALLOWED_ORIGINS',
      status: 'WARNING',
      summary: 'ALLOWED_ORIGINS is unset; CORS /api/* allowlist will rely solely on APP_URL and matching request Host.',
      remediation: 'Set ALLOWED_ORIGINS explicitly to your exact comma-separated HTTPS origin(s) for defense in depth.',
    });
  } else {
    const entries = rawAllowedOrigins
      .split(',')
      .map((s) => normalizeOptionalEnvValue(s))
      .filter(Boolean);
    const badEntries: string[] = [];
    for (const entry of entries) {
      if (entry.includes('*') || isPlaceholderSecret(entry)) {
        badEntries.push(entry);
        continue;
      }
      const normalized = validateHttpAppUrl(entry);
      if (!normalized || !normalized.startsWith('https://')) {
        badEntries.push(entry);
      }
    }
    if (entries.length === 0 || badEntries.length > 0) {
      pushCheck({
        id: 'runtime_allowed_origins',
        domain: 'runtime',
        label: 'CORS ALLOWED_ORIGINS',
        status: 'FAIL',
        summary: `ALLOWED_ORIGINS contains invalid, wildcard, placeholder, or non-HTTPS origin entries (${badEntries.length || 'empty'}).`,
        remediation: 'Provide exact comma-separated https:// origins with zero "*" wildcards.',
      });
    } else {
      pushCheck({
        id: 'runtime_allowed_origins',
        domain: 'runtime',
        label: 'CORS ALLOWED_ORIGINS',
        status: 'PASS',
        summary: `ALLOWED_ORIGINS contains ${entries.length} explicit HTTPS origin(s).`,
      });
    }
  }

  const rawPlan = normalizeOptionalEnvValue(env.DEFAULT_NEW_ORG_PLAN).toLowerCase() || 'starter';
  if (VALID_NEW_ORG_PLANS.has(rawPlan)) {
    pushCheck({
      id: 'runtime_default_plan',
      domain: 'runtime',
      label: 'DEFAULT_NEW_ORG_PLAN',
      status: 'PASS',
      summary: `New organizations will default to plan_tier="${rawPlan}".`,
    });
  } else {
    pushCheck({
      id: 'runtime_default_plan',
      domain: 'runtime',
      label: 'DEFAULT_NEW_ORG_PLAN',
      status: 'FAIL',
      summary: `DEFAULT_NEW_ORG_PLAN="${rawPlan}" is invalid. Expected starter, professional, business, or legacy.`,
      remediation: 'Set DEFAULT_NEW_ORG_PLAN="starter" (or valid plan identifier).',
    });
  }

  // ==================== 2. CRYPTOGRAPHIC SECRETS ====================
  const sessionSecret = stripSurroundingQuotes(env.SESSION_SECRET || '');
  if (
    !sessionSecret ||
    sessionSecret.length < 32 ||
    isPlaceholderSecret(sessionSecret) ||
    isMaskedEnvPlaceholder(sessionSecret)
  ) {
    pushCheck({
      id: 'secrets_session_secret',
      domain: 'secrets',
      label: 'SESSION_SECRET (>= 32 chars)',
      status: 'FAIL',
      summary: 'SESSION_SECRET is missing, masked, placeholder, or shorter than 32 characters.',
      remediation: 'Provision a distinct 64-hex/base64 secret in Secret Manager via openssl rand -hex 32.',
    });
  } else {
    pushCheck({
      id: 'secrets_session_secret',
      domain: 'secrets',
      label: 'SESSION_SECRET (>= 32 chars)',
      status: 'PASS',
      summary: 'SESSION_SECRET is present, non-placeholder, and meets >= 32 character minimum length (value not displayed).',
    });
  }

  try {
    resolveRateLimitHmacSecret({ ...env, NODE_ENV: 'production' });
    pushCheck({
      id: 'secrets_rate_limit_hmac',
      domain: 'secrets',
      label: 'RATE_LIMIT_HMAC_SECRET (Distinct >= 32 chars)',
      status: 'PASS',
      summary: 'RATE_LIMIT_HMAC_SECRET is present, non-placeholder, >= 32 chars, and distinct from SESSION_SECRET (value not displayed).',
    });
  } catch (err) {
    pushCheck({
      id: 'secrets_rate_limit_hmac',
      domain: 'secrets',
      label: 'RATE_LIMIT_HMAC_SECRET (Distinct >= 32 chars)',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'RATE_LIMIT_HMAC_SECRET validation failed.',
      remediation: 'Generate a separate secret via openssl rand -hex 32 distinct from SESSION_SECRET.',
    });
  }

  // ==================== 3. DATABASE & MIGRATIONS ====================
  const sqlSummary = describeRedactedSqlTarget(env);
  try {
    validateProductionSqlConfig({ ...env, NODE_ENV: 'production' });
    const rawPort = normalizeOptionalEnvValue(env.SQL_PORT);
    if (rawPort && (!/^\d+$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535)) {
      pushCheck({
        id: 'database_sql_config',
        domain: 'database',
        label: 'PostgreSQL / Cloud SQL Credentials',
        status: 'FAIL',
        summary: `SQL_PORT="${rawPort}" is invalid (expected 1..65535).`,
        remediation: 'Set SQL_PORT="5432" or leave unset for default.',
      });
    } else {
      pushCheck({
        id: 'database_sql_config',
        domain: 'database',
        label: 'PostgreSQL / Cloud SQL Credentials',
        status: 'PASS',
        summary: `SQL_HOST (${sqlSummary.hostDisplay}), SQL_USER, SQL_PASSWORD, and SQL_DB_NAME (${sqlSummary.database}) are configured and non-placeholder (live DB connection NOT tested).`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'database_sql_config',
      domain: 'database',
      label: 'PostgreSQL / Cloud SQL Credentials',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'SQL configuration is incomplete or placeholder.',
      remediation: 'Configure non-placeholder SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME in Secret Manager.',
    });
  }

  try {
    const sslCfg = buildPgSslConfig(env);
    const sqlHost = normalizeOptionalEnvValue(env.SQL_HOST);
    if (sqlHost.startsWith('/')) {
      pushCheck({
        id: 'database_transport_tls',
        domain: 'database',
        label: 'PostgreSQL Transport Security (Socket / TLS)',
        status: 'PASS',
        summary: `Cloud SQL Unix socket transport configured (${sqlSummary.hostDisplay}).`,
      });
    } else if (!sslCfg) {
      pushCheck({
        id: 'database_transport_tls',
        domain: 'database',
        label: 'PostgreSQL Transport Security (Socket / TLS)',
        status: 'FAIL',
        summary: 'TCP SQL_HOST is configured without SQL_SSL="true" and is not a Cloud SQL Unix socket (/cloudsql/...).',
        remediation: 'Use Cloud SQL Auth Proxy socket (/cloudsql/...) or set SQL_SSL="true" with SQL_SSL_CA.',
      });
    } else if (!sslCfg.rejectUnauthorized) {
      pushCheck({
        id: 'database_transport_tls',
        domain: 'database',
        label: 'PostgreSQL Transport Security (Socket / TLS)',
        status: targetEnv === 'production' ? 'FAIL' : 'WARNING',
        summary: 'SQL_SSL_ALLOW_SELF_SIGNED="true" disables TLS certificate verification.',
        remediation: 'Provide the Cloud SQL / CA certificate in SQL_SSL_CA and unset SQL_SSL_ALLOW_SELF_SIGNED.',
      });
    } else if (!sslCfg.ca) {
      pushCheck({
        id: 'database_transport_tls',
        domain: 'database',
        label: 'PostgreSQL Transport Security (Socket / TLS)',
        status: 'WARNING',
        summary: 'SQL_SSL="true" uses default system trust store without explicit SQL_SSL_CA pinning.',
        remediation: 'Configure SQL_SSL_CA for managed Cloud SQL public/private TLS endpoints or use /cloudsql/... socket.',
      });
    } else {
      pushCheck({
        id: 'database_transport_tls',
        domain: 'database',
        label: 'PostgreSQL Transport Security (Socket / TLS)',
        status: 'PASS',
        summary: 'TCP PostgreSQL TLS enabled with rejectUnauthorized=true and explicit SQL_SSL_CA.',
      });
    }
  } catch (err) {
    pushCheck({
      id: 'database_transport_tls',
      domain: 'database',
      label: 'PostgreSQL Transport Security (Socket / TLS)',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Invalid SQL_SSL_CA configuration.',
      remediation: 'Provide valid PEM content or readable file path in SQL_SSL_CA.',
    });
  }

  try {
    const verifiedDigests: string[] = [];
    resolveMigrationFilePath(cwd, 'drizzle/0001_tenant_integrity_preflight.sql');
    for (const def of MIGRATION_MANIFEST) {
      const loaded = loadMigrationFile(cwd, def.upPath);
      if (def.preflightPath) resolveMigrationFilePath(cwd, def.preflightPath);
      if (def.rollbackPath) resolveMigrationFilePath(cwd, def.rollbackPath);
      verifiedDigests.push(`${def.version}:${loaded.checksumSha256.slice(0, 8)}`);
    }
    pushCheck({
      id: 'database_migration_files',
      domain: 'database',
      label: 'Migration Files & SHA-256 Manifest (0000..0004)',
      status: 'PASS',
      summary: `All ${MIGRATION_MANIFEST.length} migration manifests, 0001 preflight, and 0001..0004 rollbacks loaded cleanly (${verifiedDigests.join(', ')}). Run db:migrate:schema -- --status against target DB before cutover.`,
    });
  } catch (err) {
    pushCheck({
      id: 'database_migration_files',
      domain: 'database',
      label: 'Migration Files & SHA-256 Manifest (0000..0004)',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Migration files missing or unreadable.',
      remediation: 'Ensure all drizzle/0000..0004 SQL files and preflight/rollback scripts are present.',
    });
  }

  try {
    const poolCfg = resolvePgPoolConfig(env);
    const explicitPoolMax = normalizeOptionalEnvValue(env.SQL_POOL_MAX);
    if (
      targetEnv === 'staging' &&
      explicitPoolMax &&
      poolCfg.max > RECOMMENDED_STAGING_SHARED_CORE_POOL_MAX
    ) {
      pushCheck({
        id: 'database_pool_config',
        domain: 'database',
        label: 'PostgreSQL Pool Sizing & Timeouts',
        status: 'WARNING',
        summary: `SQL_POOL_MAX=${poolCfg.max} exceeds recommended ${RECOMMENDED_STAGING_SHARED_CORE_POOL_MAX} for shared-core staging Cloud SQL tiers (db-f1-micro/db-g1-small max_connections=25).`,
        remediation:
          'Set SQL_POOL_MAX="5" (with Cloud Run max-instances<=3) on shared-core staging tiers, or provision dedicated-core db-custom-1-3840 (max_connections=100).',
      });
    } else {
      pushCheck({
        id: 'database_pool_config',
        domain: 'database',
        label: 'PostgreSQL Pool Sizing & Timeouts',
        status: 'PASS',
        summary: `Pool resolved safely (max=${poolCfg.max}${
          explicitPoolMax ? '' : ' default; set SQL_POOL_MAX=5 for shared-core db-f1-micro staging'
        }, idleTimeout=${poolCfg.idleTimeoutMillis}ms, queryTimeout=${poolCfg.query_timeout}ms${
          poolCfg.statement_timeout !== undefined
            ? `, statementTimeout=${poolCfg.statement_timeout}ms`
            : ', pgBouncerPooler=true'
        }).`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'database_pool_config',
      domain: 'database',
      label: 'PostgreSQL Pool Sizing & Timeouts',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Invalid SQL pool configuration.',
      remediation:
        'Set valid integer bounds for SQL_POOL_MAX (1..50), SQL_POOL_IDLE_TIMEOUT_MS, SQL_QUERY_TIMEOUT_MS, and SQL_STATEMENT_TIMEOUT_MS.',
    });
  }

  // ==================== 4. PRIVATE OBJECT STORAGE (S3/R2) ====================
  const rawBucket = normalizeOptionalEnvValue(env.S3_BUCKET);
  const rawEndpoint = normalizeOptionalEnvValue(env.S3_ENDPOINT);
  try {
    createObjectStorageProvider({ ...env, NODE_ENV: 'production' });
    const parsedS3 = new URL(stripSurroundingQuotes(rawEndpoint));
    const isLocalHttp =
      parsedS3.protocol === 'http:' &&
      (parsedS3.hostname === 'localhost' || parsedS3.hostname === '127.0.0.1');
    if (parsedS3.protocol !== 'https:') {
      pushCheck({
        id: 'storage_s3_config',
        domain: 'storage',
        label: 'Private Object Storage (S3 / R2)',
        status: isLocalHttp ? 'WARNING' : 'FAIL',
        summary: `S3_ENDPOINT (${parsedS3.origin}) uses insecure http:// protocol for bucket "${rawBucket}".`,
        remediation: 'Use an https:// S3/R2 endpoint in staging and production.',
      });
    } else {
      const region = normalizeOptionalEnvValue(env.S3_REGION) || 'auto';
      pushCheck({
        id: 'storage_s3_config',
        domain: 'storage',
        label: 'Private Object Storage (S3 / R2)',
        status: 'PASS',
        summary: `STORAGE_PROVIDER=s3 configured for bucket "${rawBucket}" at ${parsedS3.origin} (region="${region}", credentials present; live bucket reachability NOT tested).`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'storage_s3_config',
      domain: 'storage',
      label: 'Private Object Storage (S3 / R2)',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Object storage configuration invalid for production mode.',
      remediation: 'Configure STORAGE_PROVIDER=s3 and non-placeholder S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.',
    });
  }

  // ==================== 5. EMAIL (RESEND & CONTACT NOTIFICATION) ====================
  const rawFrom = normalizeOptionalEnvValue(env.EMAIL_FROM);
  try {
    createEmailProvider({ ...env, NODE_ENV: 'production' });
    const lowerFrom = rawFrom.toLowerCase();
    if (lowerFrom.includes('@example.com') || lowerFrom.includes('.local')) {
      pushCheck({
        id: 'email_resend_config',
        domain: 'email',
        label: 'Transactional Email (Resend & EMAIL_FROM)',
        status: 'FAIL',
        summary: `EMAIL_FROM uses non-routable example/local domain ("${rawFrom}").`,
        remediation: 'Verify a real sending domain in Resend (SPF/DKIM/DMARC) and set EMAIL_FROM accordingly.',
      });
    } else {
      pushCheck({
        id: 'email_resend_config',
        domain: 'email',
        label: 'Transactional Email (Resend & EMAIL_FROM)',
        status: 'PASS',
        summary: `RESEND_API_KEY and sender "${rawFrom}" pass structural validation (live Resend API & DNS verification NOT tested).`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'email_resend_config',
      domain: 'email',
      label: 'Transactional Email (Resend & EMAIL_FROM)',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Email provider config failed validation.',
      remediation: 'Configure non-placeholder RESEND_API_KEY and verified EMAIL_FROM.',
    });
  }

  const contactEmail = resolveContactNotificationEmail(env);
  if (!contactEmail) {
    pushCheck({
      id: 'email_contact_notification',
      domain: 'email',
      label: 'Public /contact Lead Notification Inbox',
      status: 'WARNING',
      summary: 'CONTACT_NOTIFICATION_EMAIL is unset, placeholder, or @example.com/.local; /api/public/config will report contactEmailConfigured=false and /contact submissions will return 503.',
      remediation: 'Set CONTACT_NOTIFICATION_EMAIL to a monitored staging/team inbox address.',
    });
  } else {
    pushCheck({
      id: 'email_contact_notification',
      domain: 'email',
      label: 'Public /contact Lead Notification Inbox',
      status: 'PASS',
      summary: `CONTACT_NOTIFICATION_EMAIL configured for domain "${contactEmail.split('@')[1] || 'unknown'}".`,
    });
  }

  // ==================== 6. FIREBASE GOOGLE AUTH ====================
  const firebaseProjectId = readFirebaseProjectId(cwd);
  if (isGoogleAuthConfigured(path.resolve(cwd, 'firebase-applet-config.json'))) {
    pushCheck({
      id: 'firebase_client_config',
      domain: 'firebase',
      label: 'Firebase Client App Configuration',
      status: 'PASS',
      summary: `firebase-applet-config.json is present and valid for project "${firebaseProjectId}" (console Authorized Domains & IAM role require live verification).`,
    });
  } else {
    pushCheck({
      id: 'firebase_client_config',
      domain: 'firebase',
      label: 'Firebase Client App Configuration',
      status: 'FAIL',
      summary: 'firebase-applet-config.json is missing or lacks projectId, apiKey, or authDomain.',
      remediation: 'Restore valid firebase-applet-config.json for Firebase Auth.',
    });
  }

  try {
    const checkRevoked = resolveFirebaseCheckRevoked({ ...env, NODE_ENV: 'production' });
    pushCheck({
      id: 'firebase_check_revoked',
      domain: 'firebase',
      label: 'Firebase Token Revocation Enforcement',
      status: 'PASS',
      summary: `FIREBASE_CHECK_REVOKED resolves to ${String(checkRevoked)} in production mode (requires Cloud Run service account Identity Toolkit permission).`,
    });
  } catch (err) {
    pushCheck({
      id: 'firebase_check_revoked',
      domain: 'firebase',
      label: 'Firebase Token Revocation Enforcement',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Invalid FIREBASE_CHECK_REVOKED configuration.',
      remediation: 'Unset FIREBASE_CHECK_REVOKED or set FIREBASE_CHECK_REVOKED="true".',
    });
  }

  // ==================== 7. GEMINI AI EXTRACTION ====================
  const geminiKey = stripSurroundingQuotes(env.GEMINI_API_KEY || '');
  const viteGeminiKey = stripSurroundingQuotes(env.VITE_GEMINI_API_KEY || '');
  if (viteGeminiKey) {
    pushCheck({
      id: 'gemini_no_client_exposure',
      domain: 'gemini',
      label: 'No Client-Exposed Gemini Key',
      status: 'FAIL',
      summary: 'VITE_GEMINI_API_KEY is set; Gemini API keys must never be exposed to client bundles.',
      remediation: 'Remove VITE_GEMINI_API_KEY and use server-side GEMINI_API_KEY exclusively.',
    });
  }
  if (!geminiKey || isPlaceholderSecret(geminiKey) || isMaskedEnvPlaceholder(geminiKey)) {
    pushCheck({
      id: 'gemini_api_key',
      domain: 'gemini',
      label: 'GEMINI_API_KEY Presence',
      status: 'FAIL',
      summary: 'GEMINI_API_KEY is missing, masked, or placeholder; authenticated quote AI extraction will return 503.',
      remediation: 'Bind a valid server-side GEMINI_API_KEY in Secret Manager with staging budget caps.',
    });
  } else {
    pushCheck({
      id: 'gemini_api_key',
      domain: 'gemini',
      label: 'GEMINI_API_KEY Presence',
      status: 'PASS',
      summary: 'Server-side GEMINI_API_KEY is present and non-placeholder (live quota & model calibration NOT tested).',
    });
  }

  // ==================== 8. CSP, COOKIES & PROXY ====================
  const cspMode = normalizeOptionalEnvValue(env.CSP_MODE).toLowerCase();
  if (cspMode === 'enforce' || cspMode === '') {
    const policy = buildProductionCspPolicy(env);
    const hasWildcardOrEval = policy.includes("'unsafe-eval'") || /\s\*(?:\s|;|$)/.test(policy);
    if (hasWildcardOrEval) {
      pushCheck({
        id: 'csp_policy_mode',
        domain: 'csp_security',
        label: 'Content Security Policy (CSP_MODE)',
        status: 'FAIL',
        summary: 'Generated CSP policy unexpectedly contains unsafe-eval or wildcard host.',
      });
    } else {
      pushCheck({
        id: 'csp_policy_mode',
        domain: 'csp_security',
        label: 'Content Security Policy (CSP_MODE)',
        status: 'PASS',
        summary:
          cspMode === 'enforce'
            ? 'CSP_MODE="enforce" is active with strict production CSP policy (zero * wildcards or unsafe-eval).'
            : 'CSP_MODE is unset (production defaults safely to enforced Content-Security-Policy with zero * wildcards or unsafe-eval).',
      });
    }
  } else if (cspMode === 'report-only') {
    pushCheck({
      id: 'csp_policy_mode',
      domain: 'csp_security',
      label: 'Content Security Policy (CSP_MODE)',
      status: targetEnv === 'production' ? 'FAIL' : 'WARNING',
      summary: 'CSP_MODE="report-only" explicitly enabled. Switch to CSP_MODE="enforce" (or unset) before staging sign-off / production launch.',
      remediation: 'Set CSP_MODE="enforce" (or remove report-only override) after verifying zero browser CSP violations.',
    });
  } else {
    pushCheck({
      id: 'csp_policy_mode',
      domain: 'csp_security',
      label: 'Content Security Policy (CSP_MODE)',
      status: 'FAIL',
      summary: `Invalid CSP_MODE="${cspMode}". Expected "enforce" or "report-only".`,
      remediation: 'Set CSP_MODE="enforce" or "report-only".',
    });
  }

  try {
    const hops = resolveTrustProxySetting(env);
    if (hops === false) {
      pushCheck({
        id: 'csp_trust_proxy',
        domain: 'csp_security',
        label: 'TRUST_PROXY_HOPS',
        status: 'WARNING',
        summary: 'TRUST_PROXY_HOPS is disabled (false/0); behind Cloud Run/LB req.ip will not resolve forwarded client IPs accurately.',
        remediation: 'Set TRUST_PROXY_HOPS="1" behind Cloud Run LB (or "2" behind CDN + LB).',
      });
    } else {
      pushCheck({
        id: 'csp_trust_proxy',
        domain: 'csp_security',
        label: 'TRUST_PROXY_HOPS',
        status: 'PASS',
        summary: `TRUST_PROXY_HOPS=${hops} configured cleanly for reverse-proxy req.ip extraction.`,
      });
    }
  } catch (err) {
    pushCheck({
      id: 'csp_trust_proxy',
      domain: 'csp_security',
      label: 'TRUST_PROXY_HOPS',
      status: 'FAIL',
      summary: err instanceof Error ? err.message : 'Invalid TRUST_PROXY_HOPS configuration.',
      remediation: 'Set TRUST_PROXY_HOPS to a positive integer (e.g., 1).',
    });
  }

  const rawSameSite = normalizeOptionalEnvValue(env.COOKIE_SAMESITE).toLowerCase();
  if (!rawSameSite) {
    const resolved = resolveCookieSameSite(true, env);
    pushCheck({
      id: 'csp_cookie_samesite',
      domain: 'csp_security',
      label: 'COOKIE_SAMESITE Policy',
      status: 'PASS',
      summary: `COOKIE_SAMESITE is unset (defaults safely to SameSite=${resolved} with Secure flag enforced over HTTPS).`,
    });
  } else if (rawSameSite === 'lax' || rawSameSite === 'strict' || rawSameSite === 'none') {
    const resolved = resolveCookieSameSite(true, env);
    pushCheck({
      id: 'csp_cookie_samesite',
      domain: 'csp_security',
      label: 'COOKIE_SAMESITE Policy',
      status: 'PASS',
      summary: `COOKIE_SAMESITE="${resolved}" configured with Secure flag enforced over HTTPS.`,
    });
  } else {
    pushCheck({
      id: 'csp_cookie_samesite',
      domain: 'csp_security',
      label: 'COOKIE_SAMESITE Policy',
      status: 'FAIL',
      summary: `Invalid COOKIE_SAMESITE="${rawSameSite}". Expected "lax", "strict", or "none".`,
      remediation: 'Set COOKIE_SAMESITE="lax" (or "strict"/"none").',
    });
  }

  // ==================== 9. MONITORING & MAINTENANCE ====================
  const rawWebhook = normalizeOptionalEnvValue(env.ERROR_WEBHOOK_URL);
  if (!rawWebhook) {
    pushCheck({
      id: 'monitoring_error_webhook',
      domain: 'monitoring',
      label: 'ERROR_WEBHOOK_URL Alerting',
      status: targetEnv === 'production' ? 'FAIL' : 'WARNING',
      summary: 'ERROR_WEBHOOK_URL is unset; unhandled 500 errors will only write redacted stdout logs without webhook push alerts.',
      remediation: 'Configure an HTTPS Slack/PagerDuty webhook in ERROR_WEBHOOK_URL.',
    });
  } else if (isPlaceholderSecret(rawWebhook)) {
    pushCheck({
      id: 'monitoring_error_webhook',
      domain: 'monitoring',
      label: 'ERROR_WEBHOOK_URL Alerting',
      status: 'FAIL',
      summary: 'ERROR_WEBHOOK_URL contains a placeholder value.',
      remediation: 'Provide a real HTTPS webhook URL or leave unset during early isolated testing.',
    });
  } else {
    let webhookStatus: PreflightStatus = 'PASS';
    let webhookMsg = 'ERROR_WEBHOOK_URL is configured with HTTPS transport (live webhook delivery NOT tested).';
    try {
      const parsedHook = new URL(rawWebhook);
      if (parsedHook.protocol === 'http:') {
        webhookStatus = 'WARNING';
        webhookMsg = 'ERROR_WEBHOOK_URL uses http://; upgrade to https:// for production alerting.';
      } else if (parsedHook.protocol !== 'https:') {
        webhookStatus = 'FAIL';
        webhookMsg = `ERROR_WEBHOOK_URL must use https:// (got ${parsedHook.protocol}).`;
      }
    } catch {
      webhookStatus = 'FAIL';
      webhookMsg = 'ERROR_WEBHOOK_URL is not a valid URL.';
    }
    pushCheck({
      id: 'monitoring_error_webhook',
      domain: 'monitoring',
      label: 'ERROR_WEBHOOK_URL Alerting',
      status: webhookStatus,
      summary: webhookMsg,
    });
  }

  const rawMaint = normalizeOptionalEnvValue(env.MAINTENANCE_INTERVAL_MINUTES);
  const maintMinutes = rawMaint === '' ? 360 : Number(rawMaint);
  const usesPgBouncerPooler = isPgBouncerPoolerHost(env);
  if (!Number.isFinite(maintMinutes) || maintMinutes < 0) {
    pushCheck({
      id: 'monitoring_maintenance_schedule',
      domain: 'monitoring',
      label: 'MAINTENANCE_INTERVAL_MINUTES',
      status: 'FAIL',
      summary: `Invalid MAINTENANCE_INTERVAL_MINUTES="${rawMaint}". Expected >= 0 integer.`,
      remediation: 'Set MAINTENANCE_INTERVAL_MINUTES="360" (or "0" when Cloud Scheduler runs ops:maintenance).',
    });
  } else if (usesPgBouncerPooler) {
    pushCheck({
      id: 'monitoring_maintenance_schedule',
      domain: 'monitoring',
      label: 'MAINTENANCE_INTERVAL_MINUTES',
      status: maintMinutes > 0 ? 'FAIL' : 'WARNING',
      summary:
        maintMinutes > 0
          ? 'PgBouncer -pooler SQL endpoint detected while in-process MAINTENANCE_INTERVAL_MINUTES > 0; session advisory locks fail under transaction pooling.'
          : 'PgBouncer -pooler SQL endpoint detected; ensure advisory-locked migrations & Cloud Scheduler ops:maintenance execute against a direct non-pooler PostgreSQL host.',
      remediation:
        'Set MAINTENANCE_INTERVAL_MINUTES="0" on pooled runtimes and execute ops:maintenance and db:migrate:apply over a direct PostgreSQL host.',
    });
  } else if (maintMinutes === 0) {
    pushCheck({
      id: 'monitoring_maintenance_schedule',
      domain: 'monitoring',
      label: 'MAINTENANCE_INTERVAL_MINUTES',
      status: 'PASS',
      summary: 'In-process maintenance timer disabled (0); ensure Cloud Scheduler executes npm run ops:maintenance every 6h.',
    });
  } else {
    pushCheck({
      id: 'monitoring_maintenance_schedule',
      domain: 'monitoring',
      label: 'MAINTENANCE_INTERVAL_MINUTES',
      status: 'PASS',
      summary: `Advisory-locked background maintenance interval set to ${maintMinutes} minute(s).`,
    });
  }

  // ==================== 10. STAGING VS PRODUCTION ISOLATION ====================
  if (targetEnv === 'staging') {
    if (sqlSummary.targetClass === 'production_suspected') {
      pushCheck({
        id: 'isolation_staging_vs_prod',
        domain: 'env_isolation',
        label: 'Staging vs Production Resource Isolation',
        status: 'FAIL',
        summary: `Staging preflight detected production-like indicators in SQL/APP/S3 config (targetClass="${sqlSummary.targetClass}", host="${sqlSummary.hostDisplay}", db="${sqlSummary.database}", bucket="${rawBucket || '(unset)'}", appUrl="${maskOrFormatUrl(env.APP_URL)}").`,
        remediation: 'Verify all staging Cloud SQL, S3 bucket, APP_URL, and DEPLOY_ENV values are strictly separate from production.',
      });
    } else if (
      sqlSummary.targetClass === 'local_loopback_test' ||
      sqlSummary.targetClass === 'local_dev'
    ) {
      pushCheck({
        id: 'isolation_staging_vs_prod',
        domain: 'env_isolation',
        label: 'Staging vs Production Resource Isolation',
        status: 'FAIL',
        summary: `SQL_HOST points to loopback (${sqlSummary.hostDisplay}), which is invalid for managed staging Cloud SQL cutover.`,
        remediation: 'Configure Cloud SQL staging connection (/cloudsql/... or TLS IP) instead of localhost.',
      });
    } else {
      // Cross-check optional explicit PROD_* reference guards if provided
      const collisions: string[] = [];
      const stagingOrigin = normalizeUrlOriginForComparison(validAppUrl || env.APP_URL);
      const prodOrigin = normalizeUrlOriginForComparison(env.PROD_APP_URL);
      if (stagingOrigin && prodOrigin && stagingOrigin === prodOrigin) {
        collisions.push('APP_URL matches PROD_APP_URL');
      }
      const stagingDb = normalizeOptionalEnvValue(env.SQL_DB_NAME).toLowerCase();
      const prodDb = normalizeOptionalEnvValue(env.PROD_SQL_DB_NAME).toLowerCase();
      if (stagingDb && prodDb && stagingDb === prodDb) {
        collisions.push('SQL_DB_NAME matches PROD_SQL_DB_NAME');
      }
      const stagingHost = normalizeOptionalEnvValue(env.SQL_HOST).toLowerCase();
      const prodHost = normalizeOptionalEnvValue(env.PROD_SQL_HOST).toLowerCase();
      if (stagingHost && prodHost && stagingHost === prodHost && stagingDb === prodDb) {
        collisions.push('SQL_HOST + SQL_DB_NAME matches PROD_SQL_HOST + PROD_SQL_DB_NAME');
      }
      const stagingBucketLower = rawBucket.toLowerCase();
      const prodBucket = normalizeOptionalEnvValue(env.PROD_S3_BUCKET).toLowerCase();
      if (stagingBucketLower && prodBucket && stagingBucketLower === prodBucket) {
        collisions.push('S3_BUCKET matches PROD_S3_BUCKET');
      }

      if (collisions.length > 0) {
        pushCheck({
          id: 'isolation_staging_vs_prod',
          domain: 'env_isolation',
          label: 'Staging vs Production Resource Isolation',
          status: 'FAIL',
          summary: `Staging/Production resource collision detected: ${collisions.join('; ')}.`,
          remediation: 'Assign dedicated staging Cloud SQL DB/instance, bucket, and APP_URL before cutover.',
        });
      } else if (sqlSummary.targetClass === 'remote_unlabeled') {
        pushCheck({
          id: 'isolation_staging_vs_prod',
          domain: 'env_isolation',
          label: 'Staging vs Production Resource Isolation',
          status: 'WARNING',
          summary: 'Target uses remote DB/bucket/URL without an explicit "staging" identifier in DEPLOY_ENV, SQL_HOST, SQL_DB_NAME, S3_BUCKET, or APP_URL.',
          remediation: 'Set DEPLOY_ENV="staging" or include "staging" in staging resource names to avoid operator confusion.',
        });
      } else {
        pushCheck({
          id: 'isolation_staging_vs_prod',
          domain: 'env_isolation',
          label: 'Staging vs Production Resource Isolation',
          status: 'PASS',
          summary: `Staging identifiers (${sqlSummary.database}, bucket="${rawBucket || 'unset'}", ${maskOrFormatUrl(env.APP_URL)}) are cleanly separated from production indicators.`,
        });
      }
    }
  } else {
    // targetEnv === 'production'
    if (
      sqlSummary.targetClass === 'staging' ||
      sqlSummary.targetClass === 'local_loopback_test' ||
      sqlSummary.targetClass === 'local_dev'
    ) {
      pushCheck({
        id: 'isolation_prod_vs_staging',
        domain: 'env_isolation',
        label: 'Production vs Staging Resource Isolation',
        status: 'FAIL',
        summary: `Production preflight detected staging/local resource markers (targetClass="${sqlSummary.targetClass}").`,
        remediation: 'Point APP_URL, SQL_HOST/DB, and S3_BUCKET to dedicated production resources.',
      });
    } else {
      pushCheck({
        id: 'isolation_prod_vs_staging',
        domain: 'env_isolation',
        label: 'Production vs Staging Resource Isolation',
        status: 'PASS',
        summary: `Production target appears isolated from staging/local markers (targetClass="${sqlSummary.targetClass}").`,
      });
    }
  }

  const passed = checks.filter((c) => c.status === 'PASS').length;
  const warned = checks.filter((c) => c.status === 'WARNING').length;
  const failed = checks.filter((c) => c.status === 'FAIL').length;

  return {
    targetEnv,
    checkedAt: new Date().toISOString(),
    connectivityVerified: false,
    connectivityNotice:
      'Configuration & isolation checks only; live service connectivity (Cloud SQL, S3/R2, Resend DNS/API, Firebase Authorized Domains/IAM, Gemini quota, ERROR_WEBHOOK_URL) was NOT tested.',
    redactedTarget: {
      sql: sqlSummary,
      appUrl: maskOrFormatUrl(validAppUrl || env.APP_URL),
      storageBucket: rawBucket || '(unset)',
      storageEndpoint: maskOrFormatUrl(rawEndpoint),
      emailFromConfigured: Boolean(rawFrom && !isPlaceholderSecret(rawFrom)),
      contactNotificationConfigured: Boolean(contactEmail),
      firebaseProjectId,
    },
    summary: {
      passed,
      warned,
      failed,
      total: checks.length,
      readyForConfigGate: failed === 0,
    },
    checks,
    externalVerificationsRequired: [
      'Capture & verify Cloud SQL automated daily backups, 7-day PITR, and pre-migration snapshot ID (gcloud sql backups create).',
      'Inspect live DB schema state (npm run db:migrate:schema -- --status / --dry-run --target=staging) before applying 0001..0004.',
      'Verify S3/R2 bucket blocks 100% public access, enables versioning, and accepts signed PUT/GET from the deployed service.',
      'Verify Resend domain DNS records (SPF/DKIM/DMARC) and send a test verification email + /contact submission.',
      'Register staging/production hostnames in Firebase Console Authorized Domains and verify Identity Toolkit IAM role on Cloud Run SA.',
      'Probe GET /api/health/ready -> HTTP 200 and execute RUN_LIVE_GEMINI_TESTS=true staging calibration against synthetic quotes.',
      'Verify ERROR_WEBHOOK_URL receives redacted 500 alerts and Cloud Monitoring alerts on /api/health/ready 503.',
    ],
  };
}
