import {
  isPlaceholderSecret,
  normalizeOptionalEnvValue,
  redactSensitiveText,
} from './security.ts';

export type SqlTargetClass =
  | 'unconfigured'
  | 'local_loopback_test'
  | 'local_dev'
  | 'staging'
  | 'remote_unlabeled'
  | 'production_suspected';

export type DeploymentTargetEnv = 'local' | 'staging' | 'production';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'postgres']);
const PROD_TOKEN_RE = /(?:^|[._:/-])(prod|production)(?:$|[._:/-])/i;
const STAGING_TOKEN_RE = /(?:^|[._:/-])(staging|stage|stg)(?:$|[._:/-])/i;

function safeUrlHostname(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function normalizeUrlOriginForComparison(rawUrl: string | undefined | null): string {
  const cleaned = normalizeOptionalEnvValue(rawUrl);
  if (!cleaned || isPlaceholderSecret(cleaned)) return '';
  try {
    return new URL(cleaned).origin.toLowerCase();
  } catch {
    return cleaned.replace(/\/+$/, '').toLowerCase();
  }
}

export function classifySqlTarget(
  env: Record<string, string | undefined> = process.env
): SqlTargetClass {
  const host = normalizeOptionalEnvValue(env.SQL_HOST);
  const dbName = normalizeOptionalEnvValue(env.SQL_DB_NAME);
  if (!host || !dbName) {
    return 'unconfigured';
  }

  const deployEnv = normalizeOptionalEnvValue(env.DEPLOY_ENV || env.TARGET_ENV).toLowerCase();
  const s3Bucket = normalizeOptionalEnvValue(env.S3_BUCKET);
  const appHost = safeUrlHostname(normalizeOptionalEnvValue(env.APP_URL));
  const lowerHost = host.toLowerCase();

  const hasProdMarker =
    deployEnv === 'production' ||
    deployEnv === 'prod' ||
    PROD_TOKEN_RE.test(host) ||
    PROD_TOKEN_RE.test(dbName) ||
    PROD_TOKEN_RE.test(s3Bucket) ||
    PROD_TOKEN_RE.test(appHost) ||
    /cloud_sql_production/i.test(host) ||
    /cloud_sql_production/i.test(dbName);

  if (hasProdMarker) {
    return 'production_suspected';
  }

  const isLoopback = LOOPBACK_HOSTS.has(lowerHost);
  if (isLoopback && /(?:^|[_-])test$/i.test(dbName)) {
    return 'local_loopback_test';
  }

  const hasStagingMarker =
    deployEnv === 'staging' ||
    deployEnv === 'stage' ||
    deployEnv === 'stg' ||
    STAGING_TOKEN_RE.test(host) ||
    STAGING_TOKEN_RE.test(dbName) ||
    STAGING_TOKEN_RE.test(s3Bucket) ||
    STAGING_TOKEN_RE.test(appHost);

  if (hasStagingMarker) {
    return 'staging';
  }

  if (isLoopback) {
    return 'local_dev';
  }

  return 'remote_unlabeled';
}

export interface RedactedSqlTargetSummary {
  targetClass: SqlTargetClass;
  hostDisplay: string;
  database: string;
  userConfigured: boolean;
  passwordConfigured: boolean;
  sslEnabled: boolean;
  transportMode: 'cloudsql_unix_socket' | 'tcp_tls' | 'tcp_unencrypted' | 'unconfigured';
}

export function describeRedactedSqlTarget(
  env: Record<string, string | undefined> = process.env
): RedactedSqlTargetSummary {
  const host = normalizeOptionalEnvValue(env.SQL_HOST);
  const dbName = normalizeOptionalEnvValue(env.SQL_DB_NAME);
  const user = normalizeOptionalEnvValue(env.SQL_USER);
  const sslEnabled = normalizeOptionalEnvValue(env.SQL_SSL).toLowerCase() === 'true';
  const password = env.SQL_PASSWORD;
  const passwordConfigured =
    typeof password === 'string' && !isPlaceholderSecret(password) && password.trim().length > 0;

  let transportMode: RedactedSqlTargetSummary['transportMode'] = 'unconfigured';
  if (host) {
    if (host.startsWith('/')) {
      transportMode = 'cloudsql_unix_socket';
    } else if (sslEnabled) {
      transportMode = 'tcp_tls';
    } else {
      transportMode = 'tcp_unencrypted';
    }
  }

  return {
    targetClass: classifySqlTarget(env),
    hostDisplay: host ? redactSensitiveText(host, env) : '(unset)',
    database: dbName ? redactSensitiveText(dbName, env) : '(unset)',
    userConfigured: Boolean(user && !isPlaceholderSecret(user)),
    passwordConfigured,
    sslEnabled,
    transportMode,
  };
}

export function parseDeploymentTargetFlag(raw: string | undefined): DeploymentTargetEnv | undefined {
  if (raw === undefined) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'local' || normalized === 'staging' || normalized === 'production') {
    return normalized;
  }
  throw new Error(
    `Invalid --target="${raw}". Expected one of: local, staging, production.`
  );
}

export class TargetSafetyError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'TargetSafetyError';
    this.code = code;
  }
}

export function assertTargetEnvironmentGuard(params: {
  operation: string;
  mutating: boolean;
  requestedTarget?: DeploymentTargetEnv;
  confirmBackupId?: string;
  confirmProduction?: boolean;
  requireBackupForRemote?: boolean;
  env?: Record<string, string | undefined>;
}): RedactedSqlTargetSummary {
  const env = params.env ?? process.env;
  const summary = describeRedactedSqlTarget(env);
  const targetClass = summary.targetClass;
  const requested = params.requestedTarget;

  if (targetClass === 'unconfigured') {
    throw new TargetSafetyError(
      'SQL_TARGET_UNCONFIGURED',
      'SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured.'
    );
  }

  // Prevent mismatched explicit target declarations
  if (requested === 'local' && targetClass !== 'local_loopback_test' && targetClass !== 'local_dev') {
    throw new TargetSafetyError(
      'TARGET_ENV_MISMATCH',
      `--target=local refused because SQL target (${summary.hostDisplay} / ${summary.database}) is classified as "${targetClass}".`
    );
  }

  if (requested === 'staging' && targetClass === 'production_suspected') {
    throw new TargetSafetyError(
      'PRODUCTION_TARGET_PROTECTION',
      `Refusing "${params.operation}" with --target=staging: target environment (${summary.hostDisplay} / ${summary.database}) carries production indicators ("${targetClass}").`
    );
  }

  if (
    requested === 'production' &&
    (targetClass === 'staging' || targetClass === 'local_loopback_test' || targetClass === 'local_dev')
  ) {
    throw new TargetSafetyError(
      'TARGET_ENV_MISMATCH',
      `Refusing "${params.operation}" with --target=production: target environment (${summary.hostDisplay} / ${summary.database}) is classified as "${targetClass}".`
    );
  }

  if (!params.mutating) {
    return summary;
  }

  // Loopback local targets stay backward-compatible unless overridden by --target=staging|production
  const isLoopback = targetClass === 'local_loopback_test' || targetClass === 'local_dev';
  if (isLoopback && !requested) {
    return summary;
  }

  if (targetClass === 'production_suspected' || requested === 'production') {
    if (requested !== 'production') {
      throw new TargetSafetyError(
        'PRODUCTION_TARGET_PROTECTION',
        `Refusing mutating operation "${params.operation}" against production-like target (${summary.hostDisplay} / ${summary.database}) without explicit --target=production.`
      );
    }
    if (!params.confirmProduction) {
      throw new TargetSafetyError(
        'PRODUCTION_CONFIRMATION_REQUIRED',
        `Mutating operation "${params.operation}" against production requires explicit --confirm-production.`
      );
    }
  }

  if (!isLoopback && !requested) {
    throw new TargetSafetyError(
      'TARGET_DECLARATION_REQUIRED',
      `Mutating operation "${params.operation}" against non-loopback target "${targetClass}" (${summary.hostDisplay} / ${summary.database}) requires explicit --target=staging or --target=production.`
    );
  }

  if (
    params.requireBackupForRemote !== false &&
    (requested === 'staging' || requested === 'production' || !isLoopback)
  ) {
    const backupId = (params.confirmBackupId || '').trim();
    if (!backupId || backupId.length < 3 || isPlaceholderSecret(backupId)) {
      throw new TargetSafetyError(
        'BACKUP_CONFIRMATION_REQUIRED',
        `Mutating operation "${params.operation}" on ${requested || targetClass} requires verified snapshot confirmation via --confirm-backup-id=<backup-id>.`
      );
    }
  }

  return summary;
}
