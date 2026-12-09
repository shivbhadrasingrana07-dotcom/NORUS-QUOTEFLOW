import fs from 'fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import {
  isMaskedEnvPlaceholder,
  isPlaceholderSecret,
  normalizeOptionalEnvValue,
  redactSensitiveText,
  stripSurroundingQuotes,
} from '../../server/security.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function resolveSqlPassword(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  if (env.SQL_PASSWORD === undefined || isMaskedEnvPlaceholder(env.SQL_PASSWORD)) {
    return undefined;
  }
  return stripSurroundingQuotes(env.SQL_PASSWORD);
}

export function isSqlEnvConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const isProd = normalizeOptionalEnvValue(env.NODE_ENV).toLowerCase() === 'production';
  const passwordValid = isProd
    ? !isPlaceholderSecret(env.SQL_PASSWORD)
    : env.SQL_PASSWORD !== undefined && !isMaskedEnvPlaceholder(env.SQL_PASSWORD);
  return Boolean(
    normalizeOptionalEnvValue(env.SQL_HOST) &&
      normalizeOptionalEnvValue(env.SQL_USER) &&
      passwordValid &&
      normalizeOptionalEnvValue(env.SQL_DB_NAME)
  );
}

export function validateProductionSqlConfig(
  env: Record<string, string | undefined> = process.env
): void {
  if (
    !isSqlEnvConfigured(env) ||
    isPlaceholderSecret(env.SQL_HOST) ||
    isPlaceholderSecret(env.SQL_USER) ||
    isPlaceholderSecret(env.SQL_PASSWORD) ||
    isPlaceholderSecret(env.SQL_DB_NAME)
  ) {
    throw new Error(
      'PostgreSQL configuration (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) must be non-placeholder and is required in production. Failing closed.'
    );
  }
}

export function buildPgSslConfig(
  env: Record<string, string | undefined> = process.env
): { rejectUnauthorized: boolean; ca?: string } | undefined {
  if (normalizeOptionalEnvValue(env.SQL_SSL).toLowerCase() !== 'true') {
    return undefined;
  }
  const host = normalizeOptionalEnvValue(env.SQL_HOST);
  // Cloud SQL Auth Proxy / Unix domain socket connections do not use TCP TLS
  if (host.startsWith('/')) {
    return undefined;
  }

  const rawCa = normalizeOptionalEnvValue(env.SQL_SSL_CA);
  let ca: string | undefined;
  if (rawCa) {
    if (rawCa.includes('BEGIN CERTIFICATE')) {
      ca = rawCa.replace(/\\n/g, '\n');
    } else {
      try {
        ca = fs.readFileSync(rawCa, 'utf8');
      } catch {
        throw new Error(`Configuration error: Unable to read SQL_SSL_CA certificate file at "${rawCa}".`);
      }
    }
  }

  const allowSelfSigned =
    normalizeOptionalEnvValue(env.SQL_SSL_ALLOW_SELF_SIGNED).toLowerCase() === 'true';
  return {
    rejectUnauthorized: !allowSelfSigned,
    ...(ca ? { ca } : {}),
  };
}

export const DEFAULT_SQL_POOL_MAX = 10;
export const MIN_SQL_POOL_MAX = 1;
export const MAX_SQL_POOL_MAX = 50;
export const DEFAULT_SQL_POOL_IDLE_TIMEOUT_MS = 30_000;
export const DEFAULT_SQL_POOL_CONNECTION_TIMEOUT_MS = 15_000;
export const DEFAULT_SQL_QUERY_TIMEOUT_MS = 30_000;
export const DEFAULT_SQL_STATEMENT_TIMEOUT_MS = 30_000;

export interface ResolvedPgPoolConfig {
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  query_timeout: number;
  statement_timeout?: number;
  usesPgBouncerPooler: boolean;
}

function parseBoundedPoolInt(
  raw: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
  options: { allowZero?: boolean; clampMax?: boolean } = {}
): number {
  const normalized = normalizeOptionalEnvValue(raw);
  if (!normalized) return fallback;
  if (!/^\d+$/.test(normalized)) {
    throw new Error(`Configuration error: ${name} must be an integer (got "${normalized}").`);
  }
  const parsed = Number(normalized);
  if (options.allowZero && parsed === 0) {
    return 0;
  }
  if (!Number.isSafeInteger(parsed) || parsed < min) {
    throw new Error(
      `Configuration error: ${name} must be between ${min} and ${max}${options.allowZero ? ' (or 0 to disable)' : ''} (got ${parsed}).`
    );
  }
  if (parsed > max) {
    if (options.clampMax) {
      console.warn(
        `Configuration warning: ${name}=${parsed} exceeds safe ceiling ${max}; clamping to ${max}.`
      );
      return max;
    }
    throw new Error(
      `Configuration error: ${name} must be between ${min} and ${max}${options.allowZero ? ' (or 0 to disable)' : ''} (got ${parsed}).`
    );
  }
  return parsed;
}

export function isPgBouncerPoolerHost(
  env: Record<string, string | undefined> = process.env
): boolean {
  const explicit = normalizeOptionalEnvValue(env.SQL_PG_BOUNCER).toLowerCase();
  if (explicit === 'true' || explicit === '1') return true;
  if (explicit === 'false' || explicit === '0') return false;
  const host = normalizeOptionalEnvValue(env.SQL_HOST).toLowerCase();
  return host.includes('-pooler.') || host.endsWith('-pooler');
}

export function resolvePgPoolConfig(
  env: Record<string, string | undefined> = process.env
): ResolvedPgPoolConfig {
  const max = parseBoundedPoolInt(
    env.SQL_POOL_MAX,
    'SQL_POOL_MAX',
    DEFAULT_SQL_POOL_MAX,
    MIN_SQL_POOL_MAX,
    MAX_SQL_POOL_MAX,
    { clampMax: true }
  );
  const idleTimeoutMillis = parseBoundedPoolInt(
    env.SQL_POOL_IDLE_TIMEOUT_MS,
    'SQL_POOL_IDLE_TIMEOUT_MS',
    DEFAULT_SQL_POOL_IDLE_TIMEOUT_MS,
    1_000,
    300_000
  );
  const connectionTimeoutMillis = parseBoundedPoolInt(
    env.SQL_POOL_CONNECTION_TIMEOUT_MS,
    'SQL_POOL_CONNECTION_TIMEOUT_MS',
    DEFAULT_SQL_POOL_CONNECTION_TIMEOUT_MS,
    1_000,
    60_000
  );
  const query_timeout = parseBoundedPoolInt(
    env.SQL_QUERY_TIMEOUT_MS,
    'SQL_QUERY_TIMEOUT_MS',
    DEFAULT_SQL_QUERY_TIMEOUT_MS,
    1_000,
    120_000
  );
  const statementTimeoutMs = parseBoundedPoolInt(
    env.SQL_STATEMENT_TIMEOUT_MS,
    'SQL_STATEMENT_TIMEOUT_MS',
    DEFAULT_SQL_STATEMENT_TIMEOUT_MS,
    1_000,
    120_000,
    { allowZero: true }
  );

  // PgBouncer transaction-mode poolers (e.g., Neon *-pooler.*) reject startup statement_timeout parameters;
  // omit startup statement_timeout when pooled (client query_timeout still bounds every query safely).
  const usesPgBouncerPooler = isPgBouncerPoolerHost(env);

  return {
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    query_timeout,
    ...(statementTimeoutMs > 0 && !usesPgBouncerPooler
      ? { statement_timeout: statementTimeoutMs }
      : {}),
    usesPgBouncerPooler,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    const rawPort = normalizeOptionalEnvValue(process.env.SQL_PORT);
    const parsedPort = /^\d+$/.test(rawPort) ? Number(rawPort) : undefined;
    const poolTuning = resolvePgPoolConfig(process.env);
    global._postgresPool = new Pool({
      host: normalizeOptionalEnvValue(process.env.SQL_HOST) || undefined,
      port:
        parsedPort && Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
          ? parsedPort
          : undefined,
      user: normalizeOptionalEnvValue(process.env.SQL_USER) || undefined,
      password: resolveSqlPassword(process.env),
      database: normalizeOptionalEnvValue(process.env.SQL_DB_NAME) || undefined,
      ssl: buildPgSslConfig(process.env),
      max: poolTuning.max,
      idleTimeoutMillis: poolTuning.idleTimeoutMillis,
      connectionTimeoutMillis: poolTuning.connectionTimeoutMillis,
      query_timeout: poolTuning.query_timeout,
      ...(poolTuning.statement_timeout !== undefined
        ? { statement_timeout: poolTuning.statement_timeout }
        : {}),
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', redactSensitiveText(err.message));
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
export type DrizzleDb = typeof db;
