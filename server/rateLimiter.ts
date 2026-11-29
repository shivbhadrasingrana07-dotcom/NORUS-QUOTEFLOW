import crypto from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';
import { sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import type { DrizzleDb } from '../src/db/index.ts';
import {
  isPlaceholderSecret,
  normalizeOptionalEnvValue,
  stripSurroundingQuotes,
} from './security.ts';

let ephemeralDevRateLimitHmacSecret: string | null = null;

export function resolveRateLimitHmacSecret(
  env: Record<string, string | undefined> = process.env,
  overrideSecret?: string
): string {
  const nodeEnv = normalizeOptionalEnvValue(env.NODE_ENV).toLowerCase() || 'development';
  const configured = stripSurroundingQuotes(overrideSecret ?? env.RATE_LIMIT_HMAC_SECRET ?? '');
  if (configured && configured.length >= 32 && !isPlaceholderSecret(configured)) {
    if (nodeEnv === 'production') {
      const sessionSecret = stripSurroundingQuotes(env.SESSION_SECRET ?? '');
      if (sessionSecret && configured === sessionSecret) {
        throw new Error(
          'Configuration error: RATE_LIMIT_HMAC_SECRET must be distinct from SESSION_SECRET in production. Failing closed.'
        );
      }
    }
    return configured;
  }
  if (nodeEnv === 'production') {
    throw new Error(
      'Configuration error: RATE_LIMIT_HMAC_SECRET (>= 32 characters, non-placeholder, distinct from SESSION_SECRET) must be configured in production. Failing closed.'
    );
  }
  if (!ephemeralDevRateLimitHmacSecret) {
    ephemeralDevRateLimitHmacSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevRateLimitHmacSecret;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
}

export interface RateLimitStore {
  consume(bucketKey: string, limit: number, windowMs: number): Promise<RateLimitCheckResult>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, { hits: number; resetAtMs: number }>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = 2000) {
    this.maxBuckets = Math.max(1, maxBuckets);
  }

  private pruneAndBound(now: number) {
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.resetAtMs <= now) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  getBucketCount(): number {
    return this.buckets.size;
  }

  async consume(bucketKey: string, limit: number, windowMs: number): Promise<RateLimitCheckResult> {
    const now = Date.now();
    const existing = this.buckets.get(bucketKey);
    if (!existing || existing.resetAtMs <= now) {
      if (existing) {
        this.buckets.delete(bucketKey);
      }
      if (this.buckets.size >= this.maxBuckets) {
        this.pruneAndBound(now);
      }
      const resetAtMs = now + windowMs;
      this.buckets.set(bucketKey, { hits: 1, resetAtMs });
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAt: new Date(resetAtMs),
      };
    }

    existing.hits += 1;
    // Refresh LRU order on active bucket
    this.buckets.delete(bucketKey);
    this.buckets.set(bucketKey, existing);
    const allowed = existing.hits <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - existing.hits),
      resetAt: new Date(existing.resetAtMs),
    };
  }
}

export class PostgresRateLimitStore implements RateLimitStore {
  private readonly db: DrizzleDb;

  constructor(db: DrizzleDb) {
    this.db = db;
  }

  async consume(bucketKey: string, limit: number, windowMs: number): Promise<RateLimitCheckResult> {
    const nextReset = new Date(Date.now() + windowMs);
    const res = await this.db.execute(sql`
      INSERT INTO rate_limit_buckets (bucket_key, hits, reset_at)
      VALUES (${bucketKey}, 1, ${nextReset})
      ON CONFLICT (bucket_key) DO UPDATE SET
        hits = CASE
          WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
          ELSE rate_limit_buckets.hits + 1
        END,
        reset_at = CASE
          WHEN rate_limit_buckets.reset_at <= NOW() THEN ${nextReset}
          ELSE rate_limit_buckets.reset_at
        END
      RETURNING hits, reset_at
    `);

    const row = (res.rows[0] || {}) as { hits?: number | string; reset_at?: Date | string };
    const hits = Number(row.hits ?? 1);
    const resetAt = row.reset_at ? new Date(row.reset_at) : nextReset;

    return {
      allowed: hits <= limit,
      limit,
      remaining: Math.max(0, limit - hits),
      resetAt,
    };
  }
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function stripIpPortAndZone(rawIp: string): string {
  let candidate = String(rawIp || '').trim().toLowerCase();
  if (!candidate) return '';
  // Strip bracketed IPv6 with optional port: [2001:db8::1]:1234
  if (candidate.startsWith('[')) {
    const closeIdx = candidate.indexOf(']');
    if (closeIdx !== -1) {
      candidate = candidate.slice(1, closeIdx);
    }
  }
  // Strip IPv6 zone identifier (e.g., fe80::1%eth0)
  const zoneIdx = candidate.indexOf('%');
  if (zoneIdx !== -1) {
    candidate = candidate.slice(0, zoneIdx);
  }
  // Strip IPv4 port if present (e.g., 203.0.113.5:443)
  if (!candidate.includes('::') && (candidate.match(/:/g)?.length ?? 0) === 1) {
    const colonIdx = candidate.indexOf(':');
    const hostPart = candidate.slice(0, colonIdx);
    if (isIPv4(hostPart)) {
      candidate = hostPart;
    }
  }
  return candidate;
}

function expandIpv6ToHextets(ipv6: string): string[] | null {
  let working = ipv6;
  // Convert embedded trailing IPv4 (e.g., ::ffff:198.51.100.5) into 2 hex groups
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const v4 = working.slice(lastColon + 1);
    if (!isIPv4(v4)) return null;
    const octets = v4.split('.').map((part) => Number(part));
    const high = ((octets[0] << 8) | octets[1]).toString(16).padStart(4, '0');
    const low = ((octets[2] << 8) | octets[3]).toString(16).padStart(4, '0');
    working = `${working.slice(0, lastColon)}:${high}:${low}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (doubleColonParts.length === 1 && missing !== 0) return null;
  if (doubleColonParts.length === 2 && missing < 1) return null;

  const full = [
    ...left,
    ...Array.from({ length: Math.max(0, missing) }, () => '0'),
    ...right,
  ];
  if (full.length !== 8) return null;
  return full.map((g) => g.padStart(4, '0'));
}

/**
 * Derives a canonical network prefix from an already-trusted client IP (`req.ip`):
 * - IPv4 (and ::ffff:-mapped IPv4): /24 subnet (`ipv4:a.b.c.0/24`)
 * - IPv6: /64 network prefix (`ipv6:hhhh:hhhh:hhhh:hhhh::/64`)
 * This limits cross-IP lockout while still grouping same-subnet/SLAAC retries.
 */
export function normalizeClientIpPrefix(rawIp: string): string {
  const cleaned = stripIpPortAndZone(rawIp);
  if (!cleaned) return 'unknown';

  if (isIPv4(cleaned)) {
    const parts = cleaned.split('.');
    return `ipv4:${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }

  if (isIPv6(cleaned)) {
    const hextets = expandIpv6ToHextets(cleaned);
    if (!hextets) return 'unknown';
    // Unwrap IPv4-mapped IPv6 (0000:0000:0000:0000:0000:ffff:XXYY:ZZWW) to IPv4 /24
    if (
      hextets[0] === '0000' &&
      hextets[1] === '0000' &&
      hextets[2] === '0000' &&
      hextets[3] === '0000' &&
      hextets[4] === '0000' &&
      hextets[5] === 'ffff'
    ) {
      const g6 = Number.parseInt(hextets[6], 16);
      const g7 = Number.parseInt(hextets[7], 16);
      const o0 = (g6 >> 8) & 0xff;
      const o1 = g6 & 0xff;
      const o2 = (g7 >> 8) & 0xff;
      return `ipv4:${o0}.${o1}.${o2}.0/24`;
    }
    return `ipv6:${hextets.slice(0, 4).join(':')}::/64`;
  }

  return 'unknown';
}

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailForRateLimit(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string') return null;
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > 320) return null;
  if (!BASIC_EMAIL_RE.test(normalized)) return null;
  return normalized;
}

export function hashEmailRateLimitIdentity(
  normalizedEmail: string,
  hmacSecret?: string
): string {
  const key = hmacSecret ?? resolveRateLimitHmacSecret();
  return crypto
    .createHmac('sha256', key)
    .update(`email:${normalizedEmail}`, 'utf8')
    .digest('hex');
}

export function hashScopedEmailRateLimitIdentity(
  normalizedEmail: string,
  rawClientIp: string,
  hmacSecret?: string
): string {
  const key = hmacSecret ?? resolveRateLimitHmacSecret();
  const ipPrefix = normalizeClientIpPrefix(rawClientIp);
  return crypto
    .createHmac('sha256', key)
    .update(`ip-email:${ipPrefix}:${normalizedEmail}`, 'utf8')
    .digest('hex');
}

function applyRateLimitHeaders(res: Response, result: RateLimitCheckResult) {
  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt.getTime() / 1000)));
}

export interface RateLimitRuleSpec {
  namespace: string;
  limit: number;
  windowMs: number;
  keyFn: (req: Request) => string | null;
}

/**
 * Evaluates multiple rate-limit buckets sequentially (typically IP first, then account/email).
 * Short-circuits immediately if an earlier bucket is exhausted so a blocked IP cannot continue
 * poisoning downstream per-account buckets.
 */
export function createMultiKeyRateLimitMiddleware(params: {
  store: RateLimitStore;
  rules: RateLimitRuleSpec[];
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      let tightestResult: RateLimitCheckResult | null = null;

      for (const rule of params.rules) {
        const identity = rule.keyFn(req);
        if (!identity) continue;

        const bucketKey = `${rule.namespace}:${identity}`.slice(0, 180);
        const result = await params.store.consume(bucketKey, rule.limit, rule.windowMs);

        if (!result.allowed) {
          applyRateLimitHeaders(res, result);
          const retrySec = Math.max(1, Math.ceil((result.resetAt.getTime() - Date.now()) / 1000));
          res.setHeader('Retry-After', String(retrySec));
          return res.status(429).json({
            error: 'Rate limit exceeded. Please wait before retrying.',
          });
        }

        if (!tightestResult || result.remaining < tightestResult.remaining) {
          tightestResult = result;
        }
      }

      if (tightestResult) {
        applyRateLimitHeaders(res, tightestResult);
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createRateLimitMiddleware(params: {
  store: RateLimitStore;
  namespace: string;
  limit: number;
  windowMs: number;
  keyFn?: (req: Request) => string;
}) {
  return createMultiKeyRateLimitMiddleware({
    store: params.store,
    rules: [
      {
        namespace: params.namespace,
        limit: params.limit,
        windowMs: params.windowMs,
        keyFn: (req) => (params.keyFn ? params.keyFn(req) : getClientIp(req)),
      },
    ],
  });
}
