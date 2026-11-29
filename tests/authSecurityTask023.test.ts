import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test, { after } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server.ts';
import { DevOutboxEmailProvider } from '../server/emailService.ts';
import { adminAuth, resolveFirebaseCheckRevoked, verifyFirebaseIdToken } from '../server/firebase-admin.ts';
import type { ObjectStorageProvider } from '../server/objectStorage.ts';
import { PgDataStore, StoreError, type SessionAuthContext } from '../server/pgStore.ts';
import {
  hashEmailRateLimitIdentity,
  hashScopedEmailRateLimitIdentity,
  MemoryRateLimitStore,
  normalizeClientIpPrefix,
  resolveRateLimitHmacSecret,
} from '../server/rateLimiter.ts';
import { redactSensitiveText, sha256Hex, verifyPassword } from '../server/security.ts';
import { createInitialWorkspaceState } from '../server/seedData.ts';
import { RfqWorkspace } from '../src/components/RfqWorkspace.tsx';
import type { DrizzleDb } from '../src/db/index.ts';
import { sessions, users } from '../src/db/schema.ts';
import { evaluateVerificationResponse } from '../src/lib/authVerificationUi.ts';
import {
  cleanupTestOrganizationsAndUsers,
  closeTestDbPool,
  getTestDbAndPool,
  isSafeTestDbConfigured,
  startIntegratedTestServer,
  TEST_DB_SKIP_REASON,
  uniqueRunTag,
} from './_helpers.ts';

const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];
const createdRateBucketKeys: string[] = [];

after(async () => {
  await cleanupTestOrganizationsAndUsers({
    orgIds: createdOrgIds,
    userIds: createdUserIds,
    rateBucketKeys: createdRateBucketKeys,
  });
  await closeTestDbPool();
});

interface MockUserRow {
  id: string;
  firebaseUid: string | null;
  email: string;
  passwordHash: string | null;
  fullName: string;
  title: string;
  emailVerified: boolean;
  emailVerificationTokenHash: string | null;
  emailVerificationExpiresAt: Date | null;
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: Date | null;
  lastActiveOrgId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MockSessionRow {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

/**
 * Simulates PostgreSQL row-locked atomic conditional UPDATE ... WHERE ... RETURNING
 * and transactional rollback so concurrent Promise.all invocations race identically
 * to real PostgreSQL row updates while rejecting non-atomic SELECT-then-UPDATE races.
 */
function createAtomicMockTokenDb(initialUser: MockUserRow, initialSessions: MockSessionRow[]) {
  const dialect = new PgDialect();
  let userState: MockUserRow = { ...initialUser };
  let sessionState: MockSessionRow[] = initialSessions.map((s) => ({ ...s }));
  const operations: string[] = [];

  function matchesWhereSql(
    whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined,
    table: unknown,
    row: MockUserRow | MockSessionRow
  ): boolean {
    if (!whereClause) return true;
    const { sql: querySql, params } = dialect.sqlToQuery(whereClause);
    const clauses = querySql.split(/\s+and\s+/i);

    for (const rawClause of clauses) {
      const clause = rawClause.replace(/[()]/g, '').trim();
      const eqMatch = clause.match(/"([^"]+)"\."([^"]+)"\s*=\s*\$(\d+)/i);
      if (eqMatch) {
        const col = eqMatch[2];
        const expected = params[Number(eqMatch[3]) - 1];
        if (table === users) {
          const u = row as MockUserRow;
          if (col === 'id' && u.id !== expected) return false;
          if (col === 'email_verification_token_hash' && u.emailVerificationTokenHash !== expected) return false;
          if (col === 'password_reset_token_hash' && u.passwordResetTokenHash !== expected) return false;
        } else if (table === sessions) {
          const s = row as MockSessionRow;
          if (col === 'user_id' && s.userId !== expected) return false;
        }
        continue;
      }

      const notNullMatch = clause.match(/"([^"]+)"\."([^"]+)"\s+is\s+not\s+null/i);
      if (notNullMatch && table === users) {
        const col = notNullMatch[2];
        const u = row as MockUserRow;
        if (col === 'email_verification_expires_at' && !u.emailVerificationExpiresAt) return false;
        if (col === 'password_reset_expires_at' && !u.passwordResetExpiresAt) return false;
        continue;
      }

      const nullMatch = clause.match(/"([^"]+)"\."([^"]+)"\s+is\s+null/i);
      if (nullMatch && table === sessions) {
        const col = nullMatch[2];
        const s = row as MockSessionRow;
        if (col === 'revoked_at' && s.revokedAt !== null) return false;
        continue;
      }

      const gtMatch = clause.match(/"([^"]+)"\."([^"]+)"\s*>\s*\$(\d+)/i);
      if (gtMatch && table === users) {
        const col = gtMatch[2];
        const bound = params[Number(gtMatch[3]) - 1];
        const boundMs = bound instanceof Date ? bound.getTime() : new Date(String(bound)).getTime();
        const u = row as MockUserRow;
        if (col === 'email_verification_expires_at') {
          if (!u.emailVerificationExpiresAt || !(u.emailVerificationExpiresAt.getTime() > boundMs)) {
            return false;
          }
        }
        if (col === 'password_reset_expires_at') {
          if (!u.passwordResetExpiresAt || !(u.passwordResetExpiresAt.getTime() > boundMs)) {
            return false;
          }
        }
        continue;
      }

      throw new Error(`Unsupported mock SQL clause: ${clause}`);
    }

    return true;
  }

  function makeExecutor(stateRef: { user: MockUserRow; sessions: MockSessionRow[] }) {
    return {
      select() {
        let targetTable: unknown = null;
        let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
        const chain = {
          from(tbl: unknown) {
            targetTable = tbl;
            return chain;
          },
          where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
            whereClause = cond;
            return chain;
          },
          limit() {
            operations.push('select');
            if (targetTable === users) {
              const matched = matchesWhereSql(whereClause, users, stateRef.user)
                ? [{ ...stateRef.user }]
                : [];
              return Promise.resolve(matched);
            }
            return Promise.resolve([]);
          },
        };
        return chain;
      },
      update(tbl: unknown) {
        let patch: Record<string, unknown> = {};
        let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
        let wantsReturning = false;

        const executeUpdate = async () => {
          // Yield once before executing the atomic single-statement update; under Promise.all,
          // both callers enter concurrently, and the statement atomically checks + updates state.
          await Promise.resolve();
          operations.push(tbl === users ? 'update:users' : 'update:sessions');

          if (tbl === users) {
            if (!matchesWhereSql(whereClause, users, stateRef.user)) {
              return [];
            }
            stateRef.user = {
              ...stateRef.user,
              ...(patch as Partial<MockUserRow>),
            };
            return wantsReturning ? [{ ...stateRef.user }] : [];
          }

          if (tbl === sessions) {
            const updatedRows: MockSessionRow[] = [];
            stateRef.sessions = stateRef.sessions.map((row) => {
              if (!matchesWhereSql(whereClause, sessions, row)) return row;
              const next = { ...row, ...(patch as Partial<MockSessionRow>) };
              updatedRows.push(next);
              return next;
            });
            return wantsReturning ? updatedRows : [];
          }

          return [];
        };

        const chain = {
          set(values: Record<string, unknown>) {
            patch = values;
            return chain;
          },
          where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
            whereClause = cond;
            return chain;
          },
          returning() {
            wantsReturning = true;
            return executeUpdate();
          },
          then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
            return executeUpdate().then(resolve, reject);
          },
        };
        return chain;
      },
    };
  }

  // Serialize transaction commits like PG row-level update locks while allowing concurrent entry
  let txChain = Promise.resolve();

  const db = {
    ...makeExecutor({
      get user() {
        return userState;
      },
      set user(next: MockUserRow) {
        userState = next;
      },
      get sessions() {
        return sessionState;
      },
      set sessions(next: MockSessionRow[]) {
        sessionState = next;
      },
    }),
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const run = txChain.then(async () => {
        const snapshot = {
          user: { ...userState },
          sessions: sessionState.map((s) => ({ ...s })),
        };
        const tx = makeExecutor(snapshot);
        const result = await fn(tx);
        userState = snapshot.user;
        sessionState = snapshot.sessions;
        return result;
      });
      txChain = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
  } as unknown as DrizzleDb;

  return {
    db,
    getUser: () => userState,
    getSessions: () => sessionState,
    getOperations: () => operations,
  };
}

function createAuthRateLimitHarness(options: {
  authRateLimitMax?: number;
  trustProxyHops?: string;
} = {}) {
  const rateLimitStore = new MemoryRateLimitStore(2000);
  const emailProvider = new DevOutboxEmailProvider();
  const existingEmails = new Set(['victim@example.com', 'existing@example.com']);

  const mockStorage: ObjectStorageProvider = {
    mode: 'local',
    async putObject() {},
    async getObject() {
      return { buffer: Buffer.alloc(0), contentType: 'application/octet-stream' };
    },
    async deleteObject() {},
    async createSignedDownloadUrl() {
      return { url: '/signed', expiresAt: new Date().toISOString() };
    },
    async checkReadiness() {
      return { ok: true };
    },
  };

  const mockStore = {
    async getSessionContext(): Promise<SessionAuthContext | null> {
      return null;
    },
    async loginWithPassword() {
      throw new StoreError(401, 'Invalid email or password.');
    },
    async createPasswordResetToken(rawEmail: string) {
      const normalized = rawEmail.trim().toLowerCase();
      if (!existingEmails.has(normalized)) return null;
      return {
        email: normalized,
        fullName: 'Existing Victim',
        rawToken: 'reset-token-023',
      };
    },
  } as unknown as PgDataStore;

  return {
    rateLimitStore,
    emailProvider,
    async start() {
      const prevTrust = process.env.TRUST_PROXY_HOPS;
      if (options.trustProxyHops !== undefined) {
        process.env.TRUST_PROXY_HOPS = options.trustProxyHops;
      }
      try {
        const app = await createApp({
          enableVite: false,
          demoMode: false,
          db: {} as DrizzleDb,
          store: mockStore,
          storageProvider: mockStorage,
          emailProvider,
          rateLimitStore,
          authRateLimitMax: options.authRateLimitMax ?? 12,
          rateLimitHmacSecret: 'task023-test-hmac-secret-at-least-32-chars!!',
        });
        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        return {
          baseUrl: `http://127.0.0.1:${port}`,
          close: async () => {
            await new Promise<void>((resolve, reject) => {
              server.closeAllConnections?.();
              server.close((err) => (err ? reject(err) : resolve()));
            });
          },
        };
      } finally {
        if (options.trustProxyHops !== undefined) {
          if (prevTrust === undefined) delete process.env.TRUST_PROXY_HOPS;
          else process.env.TRUST_PROXY_HOPS = prevTrust;
        }
      }
    },
  };
}

test('Task 023 Phase 1: atomic verifyEmailByToken prevents concurrent replay and protects newer verification tokens', async () => {
  const token1 = 'verify-token-concurrent-1';
  const token1Hash = sha256Hex(token1);
  const mock = createAtomicMockTokenDb(
    {
      id: 'usr-v-1',
      firebaseUid: null,
      email: 'verify@example.com',
      passwordHash: 'scrypt$salt$hash',
      fullName: 'Verify User',
      title: 'Buyer',
      emailVerified: false,
      emailVerificationTokenHash: token1Hash,
      emailVerificationExpiresAt: new Date(Date.now() + 60_000),
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      lastActiveOrgId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    []
  );

  const store = new PgDataStore(mock.db);

  // Concurrent replay of identical token: strictly 1 succeeds, 1 rejects with 400
  const results = await Promise.allSettled([
    store.verifyEmailByToken(token1),
    store.verifyEmailByToken(token1),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof StoreError);
  assert.equal((rejected[0].reason as StoreError).statusCode, 400);
  assert.equal(mock.getUser().emailVerified, true);
  assert.equal(mock.getUser().emailVerificationTokenHash, null);
  assert.equal(mock.getUser().emailVerificationExpiresAt, null);
  assert.deepEqual(
    mock.getOperations().filter((op) => op === 'select'),
    [],
    'verifyEmailByToken must perform a single atomic UPDATE without pre-UPDATE SELECT'
  );

  // Subsequent repeated call rejects cleanly
  await assert.rejects(
    () => store.verifyEmailByToken(token1),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );

  // Expired token rejects and does not verify user
  const expiredToken = 'verify-token-expired';
  mock.getUser().emailVerified = false;
  mock.getUser().emailVerificationTokenHash = sha256Hex(expiredToken);
  mock.getUser().emailVerificationExpiresAt = new Date(Date.now() - 10_000);
  await assert.rejects(
    () => store.verifyEmailByToken(expiredToken),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );
  assert.equal(mock.getUser().emailVerified, false);

  // Newer verification token invalidates older token and cannot be cleared by older token
  const olderToken = 'verify-token-older';
  mock.getUser().emailVerificationTokenHash = sha256Hex(olderToken);
  mock.getUser().emailVerificationExpiresAt = new Date(Date.now() + 60_000);
  const { rawToken: newerToken } = await store.createEmailVerificationToken('usr-v-1');
  const newerHashAfterIssue = mock.getUser().emailVerificationTokenHash;
  assert.notEqual(newerHashAfterIssue, sha256Hex(olderToken));

  await assert.rejects(
    () => store.verifyEmailByToken(olderToken),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );
  assert.equal(mock.getUser().emailVerified, false);
  assert.equal(mock.getUser().emailVerificationTokenHash, newerHashAfterIssue);

  const verifiedUser = await store.verifyEmailByToken(newerToken);
  assert.equal(verifiedUser.emailVerified, true);
  assert.equal(mock.getUser().emailVerificationTokenHash, null);
});

test('Task 023 Phase 2: atomic resetPasswordByToken revokes sessions once and preserves state on expired/invalid tokens', async () => {
  const initialPasswordHash = 'scrypt$initial$hash';
  const resetToken = 'reset-token-concurrent-1';
  const mock = createAtomicMockTokenDb(
    {
      id: 'usr-r-1',
      firebaseUid: null,
      email: 'reset@example.com',
      passwordHash: initialPasswordHash,
      fullName: 'Reset User',
      title: 'Buyer',
      emailVerified: true,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      passwordResetTokenHash: sha256Hex(resetToken),
      passwordResetExpiresAt: new Date(Date.now() + 60_000),
      lastActiveOrgId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    [
      { id: 'sess-active-1', userId: 'usr-r-1', revokedAt: null },
      { id: 'sess-active-2', userId: 'usr-r-1', revokedAt: null },
    ]
  );

  const store = new PgDataStore(mock.db);

  // Concurrent replay with two distinct valid passwords: strictly 1 succeeds + revokes sessions
  const results = await Promise.allSettled([
    store.resetPasswordByToken(resetToken, 'WinnerPass123'),
    store.resetPasswordByToken(resetToken, 'RunnerUpPass456'),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof StoreError);
  assert.equal((rejected[0].reason as StoreError).statusCode, 400);

  const updatedHash = mock.getUser().passwordHash!;
  assert.notEqual(updatedHash, initialPasswordHash);
  assert.equal(mock.getUser().passwordResetTokenHash, null);
  assert.equal(mock.getUser().passwordResetExpiresAt, null);
  assert.equal(
    mock.getSessions().every((s) => s.revokedAt instanceof Date),
    true,
    'All active sessions must be revoked inside the password reset transaction'
  );
  const wonFirst = await verifyPassword('WinnerPass123', updatedHash);
  const wonSecond = await verifyPassword('RunnerUpPass456', updatedHash);
  assert.equal(Number(wonFirst) + Number(wonSecond), 1);

  // Repeated call rejects
  await assert.rejects(
    () => store.resetPasswordByToken(resetToken, 'AnotherPass789'),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );

  // Expired reset token preserves passwordHash and unrevoked sessions
  const expiredResetToken = 'reset-token-expired';
  mock.getUser().passwordHash = updatedHash;
  mock.getUser().passwordResetTokenHash = sha256Hex(expiredResetToken);
  mock.getUser().passwordResetExpiresAt = new Date(Date.now() - 10_000);
  mock.getSessions().push({ id: 'sess-active-3', userId: 'usr-r-1', revokedAt: null });

  await assert.rejects(
    () => store.resetPasswordByToken(expiredResetToken, 'ShouldNotApply1'),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );
  assert.equal(mock.getUser().passwordHash, updatedHash);
  assert.equal(mock.getSessions().find((s) => s.id === 'sess-active-3')?.revokedAt, null);
});

test(
  'Task 023 Phases 1-2 PG Integration: atomic verifyEmailByToken and resetPasswordByToken under concurrent Promise.all',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    const srv = await startIntegratedTestServer();
    try {
      const tag = uniqueRunTag();
      const email = `atomic-${tag}@example.com`;
      const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password: 'InitialPass123',
          fullName: 'Atomic PG User',
          organizationName: `Atomic Org ${tag}`,
        }),
      });
      assert.equal(regRes.status, 201);
      const regBody = (await regRes.json()) as {
        user: { id: string };
        activeOrganization: { id: string };
      };
      createdUserIds.push(regBody.user.id);
      createdOrgIds.push(regBody.activeOrganization.id);

      const { db } = getTestDbAndPool();
      const store = new PgDataStore(db);

      const verifyMatch = srv.emailProvider.sent
        .find((m) => m.to.toLowerCase() === email && /\?verify=([^\s]+)/.test(m.text))
        ?.text.match(/\?verify=([^\s]+)/);
      assert.ok(verifyMatch, 'Verification token should be sent on register');
      const oldVerifyToken = decodeURIComponent(verifyMatch[1]);

      // Concurrent HTTP/store verification consumption: exactly 1 succeeds, 1 rejects 400
      const verifyAttempts = await Promise.all([
        fetch(`${srv.baseUrl}/api/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: oldVerifyToken }),
        }),
        fetch(`${srv.baseUrl}/api/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: oldVerifyToken }),
        }),
      ]);
      const statuses = verifyAttempts.map((r) => r.status).sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 400]);

      // Issuing a newer verification token invalidates an older unused token cleanly
      const issued = await store.createEmailVerificationToken(regBody.user.id);
      await assert.rejects(
        () => store.verifyEmailByToken(oldVerifyToken),
        (err: unknown) => err instanceof StoreError && err.statusCode === 400
      );
      const verified = await store.verifyEmailByToken(issued.rawToken);
      assert.equal(verified.emailVerified, true);

      // Concurrent password reset consumption + session revocation
      const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'InitialPass123' }),
      });
      assert.equal(loginRes.status, 200);
      const loginCookie = loginRes.headers.get('set-cookie')?.split(';')[0] || '';
      assert.ok(loginCookie);

      const resetIssued = await store.createPasswordResetToken(email);
      assert.ok(resetIssued);

      const resetOutcomes = await Promise.allSettled([
        store.resetPasswordByToken(resetIssued.rawToken, 'ConcurrentReset1A'),
        store.resetPasswordByToken(resetIssued.rawToken, 'ConcurrentReset2B'),
      ]);
      assert.equal(resetOutcomes.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(resetOutcomes.filter((r) => r.status === 'rejected').length, 1);

      const afterResetMe = await fetch(`${srv.baseUrl}/api/auth/me`, {
        headers: { Cookie: loginCookie },
      });
      const meBody = (await afterResetMe.json()) as { authenticated: boolean };
      assert.equal(meBody.authenticated, false, 'Password reset must revoke active DB sessions');
    } finally {
      await srv.close();
    }
  }
);

test('Task 023 Phase 3: normalizeClientIpPrefix normalizes IPv4 /24, mapped IPv4, IPv6 /64, zones, and ports', () => {
  assert.equal(normalizeClientIpPrefix('203.0.113.42'), 'ipv4:203.0.113.0/24');
  assert.equal(normalizeClientIpPrefix('203.0.113.99:54321'), 'ipv4:203.0.113.0/24');
  assert.equal(normalizeClientIpPrefix('198.51.100.7'), 'ipv4:198.51.100.0/24');

  // IPv4-mapped IPv6 variants unify onto IPv4 /24 prefix
  assert.equal(normalizeClientIpPrefix('::ffff:198.51.100.7'), 'ipv4:198.51.100.0/24');
  assert.equal(normalizeClientIpPrefix('::ffff:c633:6407'), 'ipv4:198.51.100.0/24');

  // Compressed and expanded IPv6 unify onto canonical /64 prefix
  assert.equal(
    normalizeClientIpPrefix('2001:db8:abcd:12::1'),
    'ipv6:2001:0db8:abcd:0012::/64'
  );
  assert.equal(
    normalizeClientIpPrefix('2001:0DB8:ABCD:0012:9999:8888:7777:6666'),
    'ipv6:2001:0db8:abcd:0012::/64'
  );
  assert.equal(
    normalizeClientIpPrefix('[2001:db8:abcd:12::42]:8443'),
    'ipv6:2001:0db8:abcd:0012::/64'
  );
  assert.equal(
    normalizeClientIpPrefix('fe80::1234%eth0'),
    'ipv6:fe80:0000:0000:0000::/64'
  );

  assert.equal(normalizeClientIpPrefix(''), 'unknown');
  assert.equal(normalizeClientIpPrefix('not-an-ip'), 'unknown');
});

test('Task 023 Phase 3: cross-IP lockout mitigation isolates victim IPv4/IPv6 prefixes on login and forgot-password without enumeration', async () => {
  // With authRateLimitMax=12:
  // - /login caps: IP = 12, ip-email = 10 -> attacker from 198.51.100.x hits ip-email 429 on 11th try
  // - /forgot-password caps: IP = 10, ip-email = 4 -> attacker from 198.51.100.x hits ip-email 429 on 5th try
  const harness = createAuthRateLimitHarness({ authRateLimitMax: 12, trustProxyHops: '1' });
  const srv = await harness.start();
  try {
    // 1. /api/auth/login: attacker exhausts 198.51.100.0/24 against victim@example.com
    for (let i = 1; i <= 10; i++) {
      const res = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${10 + (i % 5)}`,
        },
        body: JSON.stringify({ email: 'victim@example.com', password: 'WrongPassword1' }),
      });
      assert.equal(res.status, 401);
    }
    const attackerBlocked = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.99',
      },
      body: JSON.stringify({ email: 'Victim@Example.COM', password: 'WrongPassword1' }),
    });
    assert.equal(attackerBlocked.status, 429);
    assert.ok(attackerBlocked.headers.get('retry-after'));

    // Unrelated legitimate IP (different /24 and different IPv6 /64) is NOT locked out
    const legitimateLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.50',
      },
      body: JSON.stringify({ email: 'victim@example.com', password: 'WrongPassword1' }),
    });
    assert.equal(legitimateLogin.status, 401);

    // 2. /api/auth/forgot-password: IPv6 /64 prefix isolation + non-enumeration parity
    for (let i = 1; i <= 4; i++) {
      const existingRes = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `2001:db8:cafe:11::${i}`,
        },
        body: JSON.stringify({ email: 'existing@example.com' }),
      });
      const unknownRes = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `2001:db8:cafe:11::${i}`,
        },
        body: JSON.stringify({ email: 'missing@example.com' }),
      });
      assert.equal(existingRes.status, 200);
      assert.equal(unknownRes.status, 200);
      assert.deepEqual(await existingRes.json(), await unknownRes.json());
    }

    // 5th try from same IPv6 /64 hits symmetric 429 for both existing and non-existing accounts
    const blockedExistingForgot = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:cafe:11::999',
      },
      body: JSON.stringify({ email: 'existing@example.com' }),
    });
    const blockedUnknownForgot = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:cafe:11::999',
      },
      body: JSON.stringify({ email: 'missing@example.com' }),
    });
    assert.equal(blockedExistingForgot.status, 429);
    assert.equal(blockedUnknownForgot.status, 429);
    assert.deepEqual(await blockedExistingForgot.json(), await blockedUnknownForgot.json());

    // Victim on unrelated IPv6 /64 can still request password reset normally
    const legitimateForgot = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '2001:db8:beef:22::5',
      },
      body: JSON.stringify({ email: 'existing@example.com' }),
    });
    assert.equal(legitimateForgot.status, 200);
  } finally {
    await srv.close();
  }
});

test('Task 023 Phase 3: IP-first short-circuit blocks spray attacks before incrementing ip-email bucket and respects TRUST_PROXY_HOPS', async () => {
  // With authRateLimitMax=3:
  // - /login IP limit = 3, ip-email limit = 3. Spraying distinct emails exhausts IP bucket at 3,
  //   and subsequent attempt for fresh email fails on IP rule without creating ip-email bucket!
  const harness = createAuthRateLimitHarness({ authRateLimitMax: 3, trustProxyHops: '1' });
  const srv = await harness.start();
  try {
    // Spoof leftmost X-Forwarded-For entry while rightmost client hop stays 198.51.100.77
    for (let i = 1; i <= 3; i++) {
      const res = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `1.${i}.${i}.${i}, 198.51.100.77`,
        },
        body: JSON.stringify({ email: `spray-${i}@example.com`, password: 'WrongPassword1' }),
      });
      assert.equal(res.status, 401);
    }

    const beforeBlockedCount = harness.rateLimitStore.getBucketCount();
    const blockedRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '9.9.9.9, 198.51.100.77',
      },
      body: JSON.stringify({ email: 'never-touched@example.com', password: 'WrongPassword1' }),
    });
    assert.equal(blockedRes.status, 429);
    assert.equal(
      harness.rateLimitStore.getBucketCount(),
      beforeBlockedCount,
      'Short-circuited IP block must not write downstream ip-email bucket'
    );
  } finally {
    await srv.close();
  }

  // With TRUST_PROXY_HOPS='false', X-Forwarded-For is completely ignored (req.ip stays loopback)
  const noTrustHarness = createAuthRateLimitHarness({ authRateLimitMax: 2, trustProxyHops: 'false' });
  const noTrustSrv = await noTrustHarness.start();
  try {
    for (let i = 1; i <= 2; i++) {
      const res = await fetch(`${noTrustSrv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `203.0.113.${i}`,
        },
        body: JSON.stringify({ email: `notrust-${i}@example.com`, password: 'WrongPassword1' }),
      });
      assert.equal(res.status, 401);
    }
    const thirdRes = await fetch(`${noTrustSrv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250',
      },
      body: JSON.stringify({ email: 'notrust-3@example.com', password: 'WrongPassword1' }),
    });
    assert.equal(thirdRes.status, 429, 'Spoofed X-Forwarded-For must be ignored when trust proxy is disabled');
  } finally {
    await noTrustSrv.close();
  }
});

test('Task 023 Phase 4: RATE_LIMIT_HMAC_SECRET production fail-closed validation, HMAC keying, and log redaction', async () => {
  const sessionSecret = 'session-secret-alpha-1234567890-valid';
  const distinctHmac = 'hmac-secret-beta-1234567890-distinct!!';

  for (const invalid of [undefined, '', '   ', '••••', '****', '"••••"', 'MY_HMAC_KEY', 'short-key', sessionSecret]) {
    assert.throws(
      () =>
        resolveRateLimitHmacSecret({
          NODE_ENV: 'production',
          SESSION_SECRET: sessionSecret,
          RATE_LIMIT_HMAC_SECRET: invalid,
        }),
      /Configuration error/
    );
  }

  assert.equal(
    resolveRateLimitHmacSecret({
      NODE_ENV: 'production',
      SESSION_SECRET: sessionSecret,
      RATE_LIMIT_HMAC_SECRET: `  "${distinctHmac}"  `,
    }),
    distinctHmac
  );

  // Non-production falls back safely to deterministic per-process ephemeral secret
  const devSecretA = resolveRateLimitHmacSecret({ NODE_ENV: 'development' });
  const devSecretB = resolveRateLimitHmacSecret({ NODE_ENV: 'test', RATE_LIMIT_HMAC_SECRET: '••••' });
  assert.ok(devSecretA.length >= 64);
  assert.equal(devSecretA, devSecretB);

  // Keyed HMAC vs legacy raw SHA-256 and secret isolation
  const rawSha = crypto.createHash('sha256').update('buyer@example.com', 'utf8').digest('hex');
  const hmac1 = hashEmailRateLimitIdentity('buyer@example.com', distinctHmac);
  const hmac2 = hashEmailRateLimitIdentity('buyer@example.com', 'another-hmac-secret-value-at-least-32!');
  assert.notEqual(hmac1, rawSha);
  assert.notEqual(hmac1, hmac2);

  const scopedSameSubnetA = hashScopedEmailRateLimitIdentity('buyer@example.com', '203.0.113.10', distinctHmac);
  const scopedSameSubnetB = hashScopedEmailRateLimitIdentity('buyer@example.com', '203.0.113.200', distinctHmac);
  const scopedOtherSubnet = hashScopedEmailRateLimitIdentity('buyer@example.com', '203.0.114.10', distinctHmac);
  assert.equal(scopedSameSubnetA, scopedSameSubnetB);
  assert.notEqual(scopedSameSubnetA, scopedOtherSubnet);
  assert.equal(scopedSameSubnetA.includes('buyer@example.com'), false);
  assert.equal(scopedSameSubnetA.includes('203.0.113'), false);

  // Redaction strips RATE_LIMIT_HMAC_SECRET from logs/error text
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    APP_URL: process.env.APP_URL,
    RATE_LIMIT_HMAC_SECRET: process.env.RATE_LIMIT_HMAC_SECRET,
    FIREBASE_CHECK_REVOKED: process.env.FIREBASE_CHECK_REVOKED,
    DEMO_MODE: process.env.DEMO_MODE,
  };
  try {
    process.env.RATE_LIMIT_HMAC_SECRET = distinctHmac;
    assert.equal(redactSensitiveText(`Leak check: ${distinctHmac}`).includes(distinctHmac), false);

    process.env.NODE_ENV = 'production';
    process.env.DEMO_MODE = 'false';
    process.env.SESSION_SECRET = sessionSecret;
    process.env.APP_URL = 'https://quoteflow.example.com';

    // createApp fails closed in production if RATE_LIMIT_HMAC_SECRET is missing or equal to SESSION_SECRET
    delete process.env.RATE_LIMIT_HMAC_SECRET;
    await assert.rejects(
      () => createApp({ enableVite: false, db: {} as DrizzleDb }),
      /RATE_LIMIT_HMAC_SECRET/
    );
    process.env.RATE_LIMIT_HMAC_SECRET = sessionSecret;
    await assert.rejects(
      () => createApp({ enableVite: false, db: {} as DrizzleDb }),
      /RATE_LIMIT_HMAC_SECRET/
    );
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('Task 023 Phase 5: FIREBASE_CHECK_REVOKED defaults true in production without silent unchecked fallback', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevCheck = process.env.FIREBASE_CHECK_REVOKED;
  const originalVerify = adminAuth.verifyIdToken;
  const seenCheckRevoked: Array<boolean | undefined> = [];

  (adminAuth as unknown as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken = (async (
    _token: string,
    checkRevoked?: boolean
  ) => {
    seenCheckRevoked.push(checkRevoked);
    throw new Error('Identity Toolkit service account error');
  }) as unknown as typeof adminAuth.verifyIdToken;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.FIREBASE_CHECK_REVOKED;
    assert.equal(resolveFirebaseCheckRevoked(), true);

    await assert.rejects(() => verifyFirebaseIdToken('dummy-token'), /Identity Toolkit/);
    assert.deepEqual(
      seenCheckRevoked,
      [true],
      'Production must call verifyIdToken(token, true) once with zero silent fallback to false'
    );

    const prevEnv = {
      SESSION_SECRET: process.env.SESSION_SECRET,
      RATE_LIMIT_HMAC_SECRET: process.env.RATE_LIMIT_HMAC_SECRET,
      APP_URL: process.env.APP_URL,
      DEMO_MODE: process.env.DEMO_MODE,
    };
    try {
      process.env.DEMO_MODE = 'false';
      process.env.SESSION_SECRET = 'session-secret-alpha-1234567890-valid';
      process.env.RATE_LIMIT_HMAC_SECRET = 'hmac-secret-beta-1234567890-distinct!!';
      process.env.APP_URL = 'https://quoteflow.example.com';
      process.env.FIREBASE_CHECK_REVOKED = 'false';
      await assert.rejects(
        () => createApp({ enableVite: false, db: {} as DrizzleDb }),
        /FIREBASE_CHECK_REVOKED/
      );
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  } finally {
    (adminAuth as unknown as { verifyIdToken: typeof adminAuth.verifyIdToken }).verifyIdToken =
      originalVerify;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevCheck === undefined) delete process.env.FIREBASE_CHECK_REVOKED;
    else process.env.FIREBASE_CHECK_REVOKED = prevCheck;
  }
});

test('Task 023 Phase 6: Frontend verification UX handles cross-account links and blocks unverified extraction submit cleanly', () => {
  const signedInUnverified = {
    id: 'usr-a',
    email: 'a@example.com',
    fullName: 'User A',
    title: 'Buyer',
    emailVerified: false,
    hasPassword: true,
    hasGoogleLinked: false,
  };
  const verifiedOtherAccount = {
    ...signedInUnverified,
    id: 'usr-b',
    email: 'b@example.com',
    emailVerified: true,
  };

  // Cross-account verification link must NOT falsely report that signed-in User A was verified
  const crossAccount = evaluateVerificationResponse({
    signedInUser: signedInUnverified,
    verifyOk: true,
    verifiedUser: verifiedOtherAccount,
  });
  assert.equal(crossAccount.verificationNotice, null);
  assert.match(crossAccount.actionError || '', /belongs to another account/i);
  assert.match(crossAccount.actionError || '', /a@example\.com/);

  // Same-account verified succeeds cleanly
  const sameUser = evaluateVerificationResponse({
    signedInUser: { ...signedInUnverified, emailVerified: true },
    verifyOk: true,
    verifiedUser: { ...signedInUnverified, emailVerified: true },
  });
  assert.equal(sameUser.actionError, null);
  assert.equal(sameUser.verificationNotice, 'Your email address has been verified.');

  // Network error displays clear feedback
  const networkFail = evaluateVerificationResponse({
    signedInUser: signedInUnverified,
    verifyOk: false,
    networkError: true,
  });
  assert.equal(networkFail.verificationNotice, null);
  assert.match(networkFail.actionError || '', /Unable to reach the server/i);

  // RfqWorkspace Upload tab disables AI extraction when authenticated & unverified
  const ws = createInitialWorkspaceState();
  const baseProps = {
    rfq: ws.rfqs[0],
    quotes: ws.quotations,
    suppliers: ws.suppliers,
    catalogItems: ws.items,
    awards: ws.awards,
    auditLogs: ws.auditLogs,
    settings: ws.settings,
    activeTab: 'upload' as const,
    selectedQuoteId: null,
    onChangeTab: () => {},
    onSelectQuote: () => {},
    onBack: () => {},
    onExtractQuote: async () => ws.quotations[0],
    onUpdateHeader: async () => {},
    onUpdateLine: async () => {},
    onVerifyQuote: async () => {},
    onDeleteQuote: async () => {},
    onSubmitAward: async () => {},
    onDecideAward: async () => {},
    onWithdrawAward: async () => {},
  };

  const unverifiedHtml = renderToStaticMarkup(
    React.createElement(RfqWorkspace, {
      ...baseProps,
      demoMode: false,
      emailVerified: false,
      onResendVerification: async () => {},
    })
  );
  assert.match(unverifiedHtml, /Email verification required:/);
  assert.match(unverifiedHtml, /Verify Email Required for Extraction/);
  assert.match(unverifiedHtml, /Resend Verification Email/);
  assert.match(unverifiedHtml, /<button[^>]*disabled=""[^>]*>.*Verify Email Required for Extraction/);

  const verifiedHtml = renderToStaticMarkup(
    React.createElement(RfqWorkspace, {
      ...baseProps,
      demoMode: false,
      emailVerified: true,
    })
  );
  assert.doesNotMatch(verifiedHtml, /Email verification required:/);
  assert.match(verifiedHtml, /Extract &amp; Normalize Quotation/);

  const demoHtml = renderToStaticMarkup(
    React.createElement(RfqWorkspace, {
      ...baseProps,
      demoMode: true,
      emailVerified: false,
    })
  );
  assert.doesNotMatch(demoHtml, /Email verification required:/);
  assert.match(demoHtml, /Extract &amp; Normalize Quotation/);
});
