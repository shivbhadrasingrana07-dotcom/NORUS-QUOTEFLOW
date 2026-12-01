import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test, { after } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { eq } from 'drizzle-orm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server.ts';
import type { EmailProvider } from '../server/emailService.ts';
import { DevOutboxEmailProvider } from '../server/emailService.ts';
import { runScheduledMaintenance } from '../server/maintenance.ts';
import type { ObjectStorageProvider } from '../server/objectStorage.ts';
import { PgDataStore, StoreError, type SessionAuthContext } from '../server/pgStore.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { hashPassword, sha256Hex } from '../server/security.ts';
import {
  computeStorageDeleteRetryDelayMs,
  MAX_STORAGE_DELETE_ATTEMPTS,
  processStorageDeletionOutboxEntry,
} from '../server/storageDeletionOutbox.ts';
import { AuthView } from '../src/components/AuthView.tsx';
import type { DrizzleDb } from '../src/db/index.ts';
import {
  auditLogs,
  invitations,
  organizationMemberships,
  organizations,
  sessions,
  storageDeletionOutbox,
  storedDocuments,
  users,
} from '../src/db/schema.ts';
import {
  acceptInvitationWithAuthenticatedSession,
  evaluateInvitationAcceptResponse,
} from '../src/lib/authInvitationUi.ts';
import type { AuthStatePayload } from '../src/types.ts';
import {
  cleanupTestOrganizationsAndUsers,
  closeTestDbPool,
  createMinimalValidPng,
  getTestDbAndPool,
  isSafeTestDbConfigured,
  startIntegratedTestServer,
  TEST_DB_SKIP_REASON,
  TestCookieClient,
  uniqueRunTag,
  verifyRegisteredUserEmail,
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

function createNoopStorageProvider(overrides: Partial<ObjectStorageProvider> = {}): ObjectStorageProvider {
  return {
    mode: 's3',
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
    ...overrides,
  };
}

/**
 * In-memory PostgreSQL-semantics transactional mock for AUD-P1-01 & AUD-P2-02A concurrency tests.
 * Serializes row-locked updates/transactions and rolls back any thrown transaction cleanly.
 */
function createTransactionalAuthInviteMockDb() {
  const dialect = new PgDialect();
  type Row = Record<string, unknown>;
  const state = {
    users: [] as Row[],
    organizations: [] as Row[],
    organizationMemberships: [] as Row[],
    invitations: [] as Row[],
    sessions: [] as Row[],
    auditLogs: [] as Row[],
  };

  function resolveTableKey(tbl: unknown): keyof typeof state {
    if (tbl === users) return 'users';
    if (tbl === organizations) return 'organizations';
    if (tbl === organizationMemberships) return 'organizationMemberships';
    if (tbl === invitations) return 'invitations';
    if (tbl === sessions) return 'sessions';
    if (tbl === auditLogs) return 'auditLogs';
    throw new Error('Unsupported mock table');
  }

  function camelToColMap(key: keyof typeof state): Record<string, string> {
    switch (key) {
      case 'users':
        return {
          id: 'id',
          firebase_uid: 'firebaseUid',
          email: 'email',
          email_verified: 'emailVerified',
          password_hash: 'passwordHash',
          last_active_org_id: 'lastActiveOrgId',
        };
      case 'organizations':
        return { id: 'id' };
      case 'organizationMemberships':
        return {
          id: 'id',
          organization_id: 'organizationId',
          user_id: 'userId',
          status: 'status',
        };
      case 'invitations':
        return {
          id: 'id',
          token_hash: 'tokenHash',
          status: 'status',
          expires_at: 'expiresAt',
          organization_id: 'organizationId',
          email: 'email',
        };
      case 'sessions':
        return {
          id: 'id',
          user_id: 'userId',
          token_hash: 'tokenHash',
          revoked_at: 'revokedAt',
        };
      case 'auditLogs':
        return { id: 'id' };
    }
  }

  function matchesWhere(
    whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined,
    key: keyof typeof state,
    row: Row
  ): boolean {
    if (!whereClause) return true;
    const { sql: querySql, params } = dialect.sqlToQuery(whereClause);
    const colMap = camelToColMap(key);
    const clauses = querySql.split(/\s+and\s+/i);

    for (const rawClause of clauses) {
      const clause = rawClause.replace(/[()]/g, '').trim();
      const isNullMatch = clause.match(/"([^"]+)"\."([^"]+)"\s+is\s+null$/i);
      if (isNullMatch) {
        const prop = colMap[isNullMatch[2]] || isNullMatch[2];
        if (row[prop] != null) return false;
        continue;
      }

      const isNotNullMatch = clause.match(/"([^"]+)"\."([^"]+)"\s+is\s+not\s+null$/i);
      if (isNotNullMatch) {
        const prop = colMap[isNotNullMatch[2]] || isNotNullMatch[2];
        if (row[prop] == null) return false;
        continue;
      }

      const eqMatch = clause.match(/"([^"]+)"\."([^"]+)"\s*=\s*\$(\d+)/i);
      if (eqMatch) {
        const prop = colMap[eqMatch[2]] || eqMatch[2];
        const expected = params[Number(eqMatch[3]) - 1];
        if (row[prop] !== expected) return false;
        continue;
      }

      const gtMatch = clause.match(/"([^"]+)"\."([^"]+)"\s*>\s*\$(\d+)/i);
      if (gtMatch) {
        const prop = colMap[gtMatch[2]] || gtMatch[2];
        const bound = params[Number(gtMatch[3]) - 1];
        const boundMs = bound instanceof Date ? bound.getTime() : new Date(String(bound)).getTime();
        const val = row[prop];
        const valMs = val instanceof Date ? val.getTime() : new Date(String(val)).getTime();
        if (!(valMs > boundMs)) return false;
        continue;
      }

      throw new Error(`Unsupported where clause in mock: ${clause}`);
    }
    return true;
  }

  function cloneState() {
    return {
      users: state.users.map((r) => ({ ...r })),
      organizations: state.organizations.map((r) => ({ ...r })),
      organizationMemberships: state.organizationMemberships.map((r) => ({ ...r })),
      invitations: state.invitations.map((r) => ({ ...r })),
      sessions: state.sessions.map((r) => ({ ...r })),
      auditLogs: state.auditLogs.map((r) => ({ ...r })),
    };
  }

  function makeExec(s: typeof state) {
    return {
      select() {
        let key: keyof typeof state = 'users';
        let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
        let joinOrg = false;
        const execSelect = async () => {
          const rows = s[key].filter((r) => matchesWhere(whereClause, key, r)).map((r) => ({ ...r }));
          if (key === 'organizationMemberships' && joinOrg) {
            return rows.map((m) => ({
              org: s.organizations.find((o) => o.id === m.organizationId),
              membership: m,
            }));
          }
          return rows;
        };
        const chain = {
          from(tbl: unknown) {
            key = resolveTableKey(tbl);
            return chain;
          },
          innerJoin() {
            joinOrg = true;
            return chain;
          },
          where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
            whereClause = cond;
            return chain;
          },
          orderBy() {
            return chain;
          },
          for() {
            return chain;
          },
          limit(n: number) {
            return execSelect().then((rows) => rows.slice(0, n));
          },
          then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
            return execSelect().then(resolve, reject);
          },
        };
        return chain;
      },
      insert(tbl: unknown) {
        const key = resolveTableKey(tbl);
        let vals: Row[] = [];
        let wantsReturning = false;
        const execInsert = async () => {
          const inserted: Row[] = [];
          for (const v of vals) {
            const copy: Row = {
              createdAt: new Date(),
              updatedAt: new Date(),
              ...v,
            };
            if (key === 'users') {
              if (s.users.some((u) => u.email === copy.email)) {
                const err = new Error('duplicate key value violates unique constraint');
                (err as { code?: string }).code = '23505';
                throw err;
              }
            }
            if (key === 'organizationMemberships') {
              if (
                s.organizationMemberships.some(
                  (m) => m.organizationId === copy.organizationId && m.userId === copy.userId
                )
              ) {
                const err = new Error('duplicate membership');
                (err as { code?: string }).code = '23505';
                throw err;
              }
            }
            s[key].push(copy);
            inserted.push({ ...copy });
          }
          return wantsReturning ? inserted : [];
        };
        const chain = {
          values(input: Row | Row[]) {
            vals = Array.isArray(input) ? input : [input];
            return chain;
          },
          returning() {
            wantsReturning = true;
            return execInsert();
          },
          then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
            return execInsert().then(resolve, reject);
          },
        };
        return chain;
      },
      update(tbl: unknown) {
        const key = resolveTableKey(tbl);
        let patch: Row = {};
        let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
        let wantsReturning = false;
        const execUpdate = async () => {
          await Promise.resolve();
          const updated: Row[] = [];
          s[key] = s[key].map((row) => {
            if (!matchesWhere(whereClause, key, row)) return row;
            const next = { ...row, ...patch };
            updated.push({ ...next });
            return next;
          });
          return wantsReturning ? updated : [];
        };
        const chain = {
          set(v: Row) {
            patch = v;
            return chain;
          },
          where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
            whereClause = cond;
            return chain;
          },
          returning() {
            wantsReturning = true;
            return execUpdate();
          },
          then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
            return execUpdate().then(resolve, reject);
          },
        };
        return chain;
      },
    };
  }

  let txChain = Promise.resolve();
  const db = {
    ...makeExec(state),
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const run = txChain.then(async () => {
        const snap = cloneState();
        const tx = makeExec(snap);
        const result = await fn(tx);
        state.users = snap.users;
        state.organizations = snap.organizations;
        state.organizationMemberships = snap.organizationMemberships;
        state.invitations = snap.invitations;
        state.sessions = snap.sessions;
        state.auditLogs = snap.auditLogs;
        return result;
      });
      txChain = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
  } as unknown as DrizzleDb;

  return { db, state };
}

test('AUD-P1-01: Google Sign-In blocks linking onto unverified password account (409) without mutating attacker credentials/tokens/sessions, while preserving verified linking and new/existing Google logins', async () => {
  const mock = createTransactionalAuthInviteMockDb();
  const attackerPwHash = await hashPassword('AttackerPass123!');
  const attackerEmailTokenHash = sha256Hex('attacker-verify-token');
  const attackerResetTokenHash = sha256Hex('attacker-reset-token');

  mock.state.organizations.push(
    {
      id: 'org-victim-1',
      slug: 'victim-org',
      name: 'Victim Corp',
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      uomAliases: {},
      planTier: 'starter',
    },
    {
      id: 'org-inviter-1',
      slug: 'inviter-org',
      name: 'Inviter Corp',
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      uomAliases: {},
      planTier: 'starter',
    }
  );

  // 1. Unverified password-registered account created by attacker for victim@example.com
  mock.state.users.push({
    id: 'usr-prehijack',
    firebaseUid: null,
    email: 'victim@example.com',
    passwordHash: attackerPwHash,
    fullName: 'Prehijack Attacker',
    title: 'Buyer',
    emailVerified: false,
    emailVerificationTokenHash: attackerEmailTokenHash,
    emailVerificationExpiresAt: new Date(Date.now() + 3600_000),
    passwordResetTokenHash: attackerResetTokenHash,
    passwordResetExpiresAt: new Date(Date.now() + 3600_000),
    lastActiveOrgId: 'org-victim-1',
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  mock.state.organizationMemberships.push({
    id: 'mem-1',
    organizationId: 'org-victim-1',
    userId: 'usr-prehijack',
    role: 'owner',
    status: 'active',
  });
  mock.state.sessions.push({
    id: 'sess-attacker',
    userId: 'usr-prehijack',
    activeOrganizationId: 'org-victim-1',
    tokenHash: sha256Hex('attacker-sess-tok'),
    csrfToken: 'attacker-csrf',
    authMethod: 'password',
    expiresAt: new Date(Date.now() + 3600_000),
    revokedAt: null,
  });

  // Also stage a pending invitation for victim@example.com so we prove 409 rejects BEFORE redeeming invite
  const inviteRaw = 'invite-raw-victim-1';
  mock.state.invitations.push({
    id: 'inv-victim-1',
    organizationId: 'org-inviter-1',
    email: 'victim@example.com',
    role: 'buyer',
    tokenHash: sha256Hex(inviteRaw),
    status: 'pending',
    expiresAt: new Date(Date.now() + 3600_000),
  });

  const store = new PgDataStore(mock.db);

  // Victim clicks Continue with Google (even with emailVerified: true and invite token)
  await assert.rejects(
    () =>
      store.loginWithGoogle({
        firebaseUid: 'google-uid-victim-real',
        email: 'victim@example.com',
        fullName: 'Real Victim',
        emailVerified: true,
        inviteToken: inviteRaw,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 409
  );

  // Attacker's account fields & invitation stay unlinked and unmodified
  const unlinkedRow = mock.state.users.find((u) => u.id === 'usr-prehijack')!;
  assert.equal(unlinkedRow.firebaseUid, null);
  assert.equal(unlinkedRow.emailVerified, false);
  assert.equal(unlinkedRow.passwordHash, attackerPwHash);
  assert.equal(unlinkedRow.emailVerificationTokenHash, attackerEmailTokenHash);
  assert.equal(unlinkedRow.passwordResetTokenHash, attackerResetTokenHash);
  assert.equal(mock.state.sessions.length, 1, 'No Google session may be issued on 409');
  assert.equal(mock.state.invitations[0].status, 'pending', '409 must not redeem invitation');

  // 2. Verified password account linking continues to succeed cleanly
  unlinkedRow.emailVerified = true;
  const linked = await store.loginWithGoogle({
    firebaseUid: 'google-uid-victim-real',
    email: 'victim@example.com',
    fullName: 'Real Victim',
    emailVerified: true,
    inviteToken: inviteRaw,
  });
  assert.equal(linked.user.hasGoogleLinked, true);
  assert.equal(linked.user.emailVerified, true);
  assert.equal(mock.state.invitations[0].status, 'accepted');

  // 3. Linking with a DIFFERENT firebaseUid when already linked rejects with 409
  await assert.rejects(
    () =>
      store.loginWithGoogle({
        firebaseUid: 'google-uid-imposter',
        email: 'victim@example.com',
        fullName: 'Imposter',
        emailVerified: true,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 409
  );

  // 4. Brand-new Google account (unverified Google claim) works and re-logins cleanly because firebaseUid is already set
  const freshGoogle = await store.loginWithGoogle({
    firebaseUid: 'google-uid-fresh-unverified',
    email: 'fresh-google@example.com',
    fullName: 'Fresh Google',
    emailVerified: false,
  });
  assert.equal(freshGoogle.user.hasGoogleLinked, true);
  assert.equal(freshGoogle.user.emailVerified, false);

  const secondLogin = await store.loginWithGoogle({
    firebaseUid: 'google-uid-fresh-unverified',
    email: 'fresh-google@example.com',
    fullName: 'Fresh Google',
    emailVerified: false,
  });
  assert.equal(secondLogin.user.id, freshGoogle.user.id);
});

test('AUD-P1-02: /api/auth/register remains atomic when email sending fails and /api/auth/forgot-password remains non-enumerating under provider failures', async () => {
  const failSend = true;
  const loggedEvents: string[] = [];
  const origConsoleWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    loggedEvents.push(args.map((a) => String(a)).join(' '));
  };

  let registeredUser = {
    id: 'usr-reg-outage',
    email: 'buyer@example.com',
    fullName: 'Outage Buyer',
    title: 'Buyer',
    emailVerified: false,
    hasPassword: true,
    hasGoogleLinked: false,
  };
  let resendCount = 0;

  const mockStore = {
    async getSessionContext(): Promise<SessionAuthContext | null> {
      return null;
    },
    async registerWithPassword() {
      return {
        sessionId: 'sess-reg-outage',
        rawSessionToken: 'raw-sess-token-outage',
        csrfToken: 'csrf-outage',
        rawVerificationToken: 'SECRET_VERIFY_TOKEN_NEVER_LOG_OR_RETURN',
        user: registeredUser,
        activeOrganization: {
          id: 'org-reg-outage',
          slug: 'outage-org',
          name: 'Outage Org',
          countryCode: 'IN',
          defaultCurrency: 'INR' as const,
          taxRegime: 'INDIA_GST' as const,
          defaultTaxCreditable: true,
          role: 'owner' as const,
        },
        organizations: [],
      };
    },
    async createEmailVerificationToken() {
      resendCount += 1;
      return {
        email: registeredUser.email,
        fullName: registeredUser.fullName,
        rawToken: 'resent-verify-token',
      };
    },
    async createPasswordResetToken(rawEmail: string) {
      if (rawEmail.trim().toLowerCase() === 'known@example.com') {
        return {
          email: 'known@example.com',
          fullName: 'Known User',
          rawToken: 'SECRET_RESET_TOKEN_NEVER_LOG_OR_RETURN',
        };
      }
      return null;
    },
  } as unknown as PgDataStore;

  const sentEmails: Array<{ to: string; subject: string }> = [];
  let shouldThrowOnSend = failSend;
  const flakyEmailProvider: EmailProvider = {
    mode: 'resend',
    async send(msg) {
      if (shouldThrowOnSend) {
        throw new Error('Resend upstream 503 Service Unavailable');
      }
      sentEmails.push({ to: msg.to, subject: msg.subject });
      return { delivered: true, provider: 'resend', attempts: 1 };
    },
    getStatus() {
      return { mode: 'resend', configured: true, senderValid: true };
    },
  };

  const app = await createApp({
    enableVite: false,
    demoMode: false,
    db: {} as DrizzleDb,
    store: mockStore,
    storageProvider: createNoopStorageProvider(),
    emailProvider: flakyEmailProvider,
    rateLimitStore: new MemoryRateLimitStore(2000),
    rateLimitHmacSecret: 'task025-hmac-secret-at-least-32-chars!!',
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Register while email provider fails -> HTTP 201, cookies set, emailVerified=false, verificationEmailSent=false
    const regFailEmailRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'buyer@example.com',
        password: 'StrongPassword123',
        fullName: 'Outage Buyer',
      }),
    });
    assert.equal(regFailEmailRes.status, 201);
    const regCookies = regFailEmailRes.headers.get('set-cookie') || '';
    assert.match(regCookies, /nf_session=/);
    assert.match(regCookies, /nf_csrf=/);
    const regFailBody = (await regFailEmailRes.json()) as AuthStatePayload;
    assert.equal(regFailBody.authenticated, true);
    assert.equal(regFailBody.user?.emailVerified, false);
    assert.equal(regFailBody.verificationEmailSent, false);
    assert.equal(
      JSON.stringify(regFailBody).includes('SECRET_VERIFY_TOKEN_NEVER_LOG_OR_RETURN'),
      false
    );

    // 2. Register while email provider works -> HTTP 201, verificationEmailSent=true
    shouldThrowOnSend = false;
    const regOkRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'buyer2@example.com',
        password: 'StrongPassword123',
        fullName: 'Healthy Buyer',
      }),
    });
    assert.equal(regOkRes.status, 201);
    const regOkBody = (await regOkRes.json()) as AuthStatePayload;
    assert.equal(regOkBody.verificationEmailSent, true);
    assert.equal(sentEmails.length, 1);

    // 3. Forgot-password returns IDENTICAL 200 across unknown, known+working, and known+throwing
    shouldThrowOnSend = false;
    const forgotUnknown = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    const forgotKnownOk = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'known@example.com' }),
    });

    shouldThrowOnSend = true;
    const forgotKnownErr = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'known@example.com' }),
    });

    assert.equal(forgotUnknown.status, 200);
    assert.equal(forgotKnownOk.status, 200);
    assert.equal(forgotKnownErr.status, 200);
    const bodyUnknown = await forgotUnknown.json();
    const bodyKnownOk = await forgotKnownOk.json();
    const bodyKnownErr = await forgotKnownErr.json();
    assert.deepEqual(bodyUnknown, bodyKnownOk);
    assert.deepEqual(bodyUnknown, bodyKnownErr);

    // Verify no raw token leaked into warning logs
    const joinedLogs = loggedEvents.join('\n');
    assert.equal(joinedLogs.includes('SECRET_VERIFY_TOKEN_NEVER_LOG_OR_RETURN'), false);
    assert.equal(joinedLogs.includes('SECRET_RESET_TOKEN_NEVER_LOG_OR_RETURN'), false);
    assert.equal(resendCount, 0);
  } finally {
    console.warn = origConsoleWarn;
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('AUD-P2-02A: Atomic invitation redemption allows strictly one concurrent winner and rolls back cleanly on email mismatch or transaction abort', async () => {
  const mock = createTransactionalAuthInviteMockDb();
  mock.state.organizations.push({
    id: 'org-race-1',
    slug: 'race-org',
    name: 'Race Org',
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    uomAliases: {},
    planTier: 'starter',
  });
  mock.state.users.push({
    id: 'usr-invitee-1',
    firebaseUid: null,
    email: 'invitee@example.com',
    passwordHash: 'scrypt$1',
    fullName: 'Invitee One',
    title: 'Buyer',
    emailVerified: true,
    lastActiveOrgId: null,
  });
  mock.state.sessions.push({
    id: 'sess-invitee-1',
    userId: 'usr-invitee-1',
    activeOrganizationId: null,
    tokenHash: 'sh-1',
    csrfToken: 'csrf-1',
  });

  const tokAcceptRace = 'raw-invite-accept-race';
  mock.state.invitations.push({
    id: 'inv-race-1',
    organizationId: 'org-race-1',
    email: 'invitee@example.com',
    role: 'buyer',
    tokenHash: sha256Hex(tokAcceptRace),
    status: 'pending',
    expiresAt: new Date(Date.now() + 3600_000),
    acceptedAt: null,
  });

  const store = new PgDataStore(mock.db);

  // Wrong-email attempt MUST reject 403 AND roll back invitation to pending
  await assert.rejects(
    () =>
      store.acceptInvitation({
        userId: 'usr-other',
        userEmail: 'wrong@example.com',
        userName: 'Wrong User',
        sessionId: 'sess-other',
        rawToken: tokAcceptRace,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 403
  );
  assert.equal(mock.state.invitations[0].status, 'pending');
  assert.equal(mock.state.invitations[0].acceptedAt, null);

  // Concurrent acceptInvitation race -> strictly 1 winner, 1 rejection (400), single membership, single audit
  const acceptRace = await Promise.allSettled([
    store.acceptInvitation({
      userId: 'usr-invitee-1',
      userEmail: 'invitee@example.com',
      userName: 'Invitee One',
      sessionId: 'sess-invitee-1',
      rawToken: tokAcceptRace,
    }),
    store.acceptInvitation({
      userId: 'usr-invitee-1',
      userEmail: 'invitee@example.com',
      userName: 'Invitee One',
      sessionId: 'sess-invitee-1',
      rawToken: tokAcceptRace,
    }),
  ]);
  assert.equal(acceptRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(acceptRace.filter((r) => r.status === 'rejected').length, 1);
  assert.equal(mock.state.organizationMemberships.length, 1);
  assert.equal(
    mock.state.auditLogs.filter((a) => a.action === 'INVITATION_ACCEPTED').length,
    1
  );

  // Subsequent call rejects cleanly as already used
  await assert.rejects(
    () =>
      store.acceptInvitation({
        userId: 'usr-invitee-1',
        userEmail: 'invitee@example.com',
        userName: 'Invitee One',
        sessionId: 'sess-invitee-1',
        rawToken: tokAcceptRace,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );

  // Expired invitation rejects cleanly
  const tokExpired = 'raw-invite-expired';
  mock.state.invitations.push({
    id: 'inv-expired-1',
    organizationId: 'org-race-1',
    email: 'invitee@example.com',
    role: 'viewer',
    tokenHash: sha256Hex(tokExpired),
    status: 'pending',
    expiresAt: new Date(Date.now() - 10_000),
    acceptedAt: null,
  });
  await assert.rejects(
    () =>
      store.acceptInvitation({
        userId: 'usr-invitee-1',
        userEmail: 'invitee@example.com',
        userName: 'Invitee One',
        sessionId: 'sess-invitee-1',
        rawToken: tokExpired,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );

  // Concurrent registerWithPassword + loginWithGoogle racing on the same invitation token -> strictly 1 wins!
  const tokCrossPath = 'raw-invite-cross-path';
  mock.state.invitations.push({
    id: 'inv-cross-1',
    organizationId: 'org-race-1',
    email: 'newcomer@example.com',
    role: 'approver',
    tokenHash: sha256Hex(tokCrossPath),
    status: 'pending',
    expiresAt: new Date(Date.now() + 3600_000),
    acceptedAt: null,
  });

  const crossRace = await Promise.allSettled([
    store.registerWithPassword({
      email: 'newcomer@example.com',
      password: 'StrongPassword123',
      fullName: 'Newcomer Pw',
      inviteToken: tokCrossPath,
    }),
    store.loginWithGoogle({
      firebaseUid: 'g-uid-newcomer',
      email: 'newcomer@example.com',
      fullName: 'Newcomer Google',
      emailVerified: true,
      inviteToken: tokCrossPath,
    }),
  ]);
  assert.equal(crossRace.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(crossRace.filter((r) => r.status === 'rejected').length, 1);
  assert.equal(
    mock.state.organizationMemberships.filter((m) => m.organizationId === 'org-race-1').length,
    2
  );

  // Missing target organization inside tx rolls back invitation to pending
  const tokMissingOrg = 'raw-invite-missing-org';
  mock.state.invitations.push({
    id: 'inv-missing-org',
    organizationId: 'org-does-not-exist',
    email: 'invitee@example.com',
    role: 'buyer',
    tokenHash: sha256Hex(tokMissingOrg),
    status: 'pending',
    expiresAt: new Date(Date.now() + 3600_000),
    acceptedAt: null,
  });
  await assert.rejects(
    () =>
      store.acceptInvitation({
        userId: 'usr-invitee-1',
        userEmail: 'invitee@example.com',
        userName: 'Invitee One',
        sessionId: 'sess-invitee-1',
        rawToken: tokMissingOrg,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 404
  );
  assert.equal(
    mock.state.invitations.find((i) => i.id === 'inv-missing-org')?.status,
    'pending'
  );
});

test('AUD-P2-02B: Storage deletion outbox enforces tenant isolation, reference safety, transient retry backoff, idempotency, and permanent failure observability', async () => {
  type OutboxRow = typeof storageDeletionOutbox.$inferSelect;
  const outboxRows: OutboxRow[] = [];
  const docRows: Array<{ id: string; storageKey: string }> = [];
  const deletedKeys: string[] = [];
  let deleteMode: 'ok' | 'fail_500' = 'fail_500';

  const mockStorage = createNoopStorageProvider({
    async deleteObject(key: string) {
      if (deleteMode === 'fail_500') {
        throw new Error('R2 503 SlowDown token=secret-never-log');
      }
      deletedKeys.push(key);
    },
  });

  const dialect = new PgDialect();
  const mockDb = {
    select() {
      let target: unknown = null;
      let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
      const run = async () => {
        if (target === storedDocuments) {
          if (!whereClause) return docRows;
          const { params } = dialect.sqlToQuery(whereClause);
          return docRows.filter((d) => params.includes(d.id) || params.includes(d.storageKey));
        }
        if (target === storageDeletionOutbox) {
          return outboxRows.filter((r) => r.status === 'pending' && r.nextRetryAt <= new Date());
        }
        return [];
      };
      const chain = {
        from(tbl: unknown) {
          target = tbl;
          return chain;
        },
        where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
          whereClause = cond;
          return chain;
        },
        orderBy() {
          return chain;
        },
        limit(n: number) {
          return run().then((rows) => rows.slice(0, n));
        },
        then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
    update() {
      let patch: Partial<OutboxRow> = {};
      let whereClause: Parameters<PgDialect['sqlToQuery']>[0] | undefined;
      let wantsReturning = false;
      const run = async () => {
        const { params } = dialect.sqlToQuery(whereClause!);
        const targetId = params[0];
        const expectedStatus = params[1];
        const updated: OutboxRow[] = [];
        for (let i = 0; i < outboxRows.length; i++) {
          const r = outboxRows[i];
          if (r.id === targetId && r.status === expectedStatus) {
            outboxRows[i] = { ...r, ...patch };
            updated.push(outboxRows[i]);
          }
        }
        return wantsReturning ? updated : [];
      };
      const chain = {
        set(p: Partial<OutboxRow>) {
          patch = p;
          return chain;
        },
        where(cond: Parameters<PgDialect['sqlToQuery']>[0]) {
          whereClause = cond;
          return chain;
        },
        returning() {
          wantsReturning = true;
          return run();
        },
        then(resolve: (v: unknown) => void, reject?: (e: unknown) => void) {
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  } as unknown as DrizzleDb;

  // 1. Transient failure schedules retry with exponential backoff and preserves pending status
  const t0 = new Date('2026-11-29T10:00:00.000Z');
  const entry1: OutboxRow = {
    id: 'delbox-1',
    organizationId: 'org-a',
    storedDocumentId: 'doc-1',
    storageProvider: 's3',
    storageKey: 'orgs/org-a/docs/doc-1/quote.pdf',
    status: 'pending',
    attemptCount: 0,
    lastError: null,
    nextRetryAt: t0,
    completedAt: null,
    createdAt: t0,
    updatedAt: t0,
  };
  outboxRows.push(entry1);

  const r1 = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: entry1,
    now: t0,
  });
  assert.equal(r1.outcome, 'retry_scheduled');
  assert.equal(outboxRows[0].status, 'pending');
  assert.equal(outboxRows[0].attemptCount, 1);
  assert.equal(
    outboxRows[0].nextRetryAt.getTime(),
    t0.getTime() + computeStorageDeleteRetryDelayMs(1)
  );
  assert.match(outboxRows[0].lastError || '', /R2 503 SlowDown/);

  // 2. Retry succeeds once storage recovers -> status='completed' and re-run is idempotent no-op
  deleteMode = 'ok';
  const tRetry = new Date(t0.getTime() + 120_000);
  const r2 = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: outboxRows[0],
    now: tRetry,
  });
  assert.equal(r2.outcome, 'completed');
  assert.equal(outboxRows[0].status, 'completed');
  assert.equal(outboxRows[0].attemptCount, 2);
  assert.equal(deletedKeys.length, 1);

  const r2Repeat = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: outboxRows[0],
    now: tRetry,
  });
  assert.equal(r2Repeat.outcome, 'already_handled');
  assert.equal(deletedKeys.length, 1);

  // 3. Cross-tenant key rejected without calling deleteObject and marked failed_permanent
  const entryCrossTenant: OutboxRow = {
    ...entry1,
    id: 'delbox-cross',
    organizationId: 'org-a',
    storedDocumentId: 'doc-cross',
    storageKey: 'orgs/org-b/docs/doc-cross/secret.pdf',
    status: 'pending',
    attemptCount: 0,
  };
  outboxRows.push(entryCrossTenant);
  const rCross = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: entryCrossTenant,
    now: tRetry,
  });
  assert.equal(rCross.outcome, 'failed_permanent');
  assert.equal(outboxRows[1].status, 'failed_permanent');
  assert.equal(deletedKeys.length, 1, 'Cross-tenant key must never invoke deleteObject');

  // 4. Referenced object in stored_documents is never deleted
  docRows.push({ id: 'doc-live', storageKey: 'orgs/org-a/docs/doc-live/active.pdf' });
  const entryLive: OutboxRow = {
    ...entry1,
    id: 'delbox-live',
    storedDocumentId: 'doc-live',
    storageKey: 'orgs/org-a/docs/doc-live/active.pdf',
    status: 'pending',
    attemptCount: 0,
  };
  outboxRows.push(entryLive);
  const rLive = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: entryLive,
    now: tRetry,
  });
  assert.equal(rLive.outcome, 'failed_permanent');
  assert.equal(deletedKeys.length, 1, 'Referenced stored_documents key must never invoke deleteObject');

  // 5. Reaching MAX_STORAGE_DELETE_ATTEMPTS records failed_permanent
  deleteMode = 'fail_500';
  const entryMax: OutboxRow = {
    ...entry1,
    id: 'delbox-max',
    storedDocumentId: 'doc-max',
    storageKey: 'orgs/org-a/docs/doc-max/quote.pdf',
    status: 'pending',
    attemptCount: MAX_STORAGE_DELETE_ATTEMPTS - 1,
  };
  outboxRows.push(entryMax);
  const rMax = await processStorageDeletionOutboxEntry({
    db: mockDb,
    storageProvider: mockStorage,
    entry: entryMax,
    now: tRetry,
  });
  assert.equal(rMax.outcome, 'failed_permanent');
  assert.equal(outboxRows[3].status, 'failed_permanent');
  assert.equal(outboxRows[3].attemptCount, MAX_STORAGE_DELETE_ATTEMPTS);
});

test('AUD-P3-02: Invitation acceptance error handling surfaces safe errors, keeps authenticated session intact, supports retry, and never leaks raw token', async () => {
  const secretToken = 'super-secret-invite-token-025-abcdef';
  const baseSession: AuthStatePayload = {
    authenticated: true,
    user: {
      id: 'usr-ui-1',
      email: 'buyer@example.com',
      fullName: 'Buyer UI',
      title: 'Buyer',
      emailVerified: true,
      hasPassword: true,
      hasGoogleLinked: false,
    },
    activeOrganization: {
      id: 'org-existing',
      slug: 'existing-org',
      name: 'Existing Org',
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      role: 'owner',
    },
    organizations: [
      {
        id: 'org-existing',
        slug: 'existing-org',
        name: 'Existing Org',
        countryCode: 'IN',
        defaultCurrency: 'INR',
        taxRegime: 'INDIA_GST',
        defaultTaxCreditable: true,
        role: 'owner',
      },
    ],
    csrfToken: 'csrf-ui-1',
    googleAuthEnabled: true,
  };

  // 1. Expired / already-used 400 error preserves session & avoids exposing raw token
  const expiredOutcome = await acceptInvitationWithAuthenticatedSession({
    fetchFn: (async () =>
      new Response(JSON.stringify({ error: 'This invitation is invalid or has expired.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    session: baseSession,
    inviteToken: secretToken,
  });
  assert.equal(expiredOutcome.accepted, false);
  assert.equal(expiredOutcome.session.authenticated, true);
  assert.equal(expiredOutcome.session.csrfToken, 'csrf-ui-1');
  assert.match(expiredOutcome.errorMessage || '', /invalid or has expired/i);
  assert.equal((expiredOutcome.errorMessage || '').includes(secretToken), false);

  // 2. Wrong email 403 error preserves session
  const wrongEmailOutcome = await acceptInvitationWithAuthenticatedSession({
    fetchFn: (async () =>
      new Response(
        JSON.stringify({ error: 'This invitation was issued to other@example.com.' }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }
      )) as typeof fetch,
    session: baseSession,
    inviteToken: secretToken,
  });
  assert.equal(wrongEmailOutcome.accepted, false);
  assert.match(wrongEmailOutcome.errorMessage || '', /other@example\.com/);

  // 3. Network failure handled gracefully without losing session
  const netOutcome = await acceptInvitationWithAuthenticatedSession({
    fetchFn: (async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch,
    session: baseSession,
    inviteToken: secretToken,
  });
  assert.equal(netOutcome.accepted, false);
  assert.equal(netOutcome.session.authenticated, true);
  assert.match(netOutcome.errorMessage || '', /could not reach the server/i);

  // 4. Retry succeeds and updates activeOrganization cleanly
  const retryOk = await acceptInvitationWithAuthenticatedSession({
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          organization: {
            id: 'org-joined',
            slug: 'joined-org',
            name: 'Joined Org',
            countryCode: 'IN',
            defaultCurrency: 'INR',
            taxRegime: 'INDIA_GST',
            defaultTaxCreditable: true,
            role: 'buyer',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch,
    session: netOutcome.session,
    inviteToken: secretToken,
  });
  assert.equal(retryOk.accepted, true);
  assert.equal(retryOk.errorMessage, null);
  assert.equal(retryOk.session.activeOrganization?.id, 'org-joined');
  assert.equal(retryOk.session.organizations.length, 2);

  // 5. Evaluate helper redacts accidental ?invite= tokens if server ever echoed one
  const redacted = evaluateInvitationAcceptResponse({
    ok: false,
    status: 400,
    errorMessage: `Bad invite https://app.test/?invite=${secretToken}`,
  });
  assert.equal((redacted.errorMessage || '').includes(secretToken), false);

  // 6. AuthView SSR smoke check renders invitation banner cleanly without exposing raw token
  const html = renderToStaticMarkup(
    React.createElement(AuthView, {
      initialInviteToken: secretToken,
      onAuthenticated: async () => {},
      onClearUrlParams: () => {},
    })
  );
  assert.match(html, /Organization Invitation Detected/);
  assert.equal(html.includes(secretToken), false);
});

test(
  'Task 025 PG Integration: pre-hijack 409 guard, registration email resilience, atomic concurrent invite redemption, and storage_deletion_outbox recovery',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    // 1. Pre-hijack + atomic invite acceptance on real PostgreSQL 16
    const srv = await startIntegratedTestServer();
    const tag = uniqueRunTag();
    const victimEmail = `pg-victim-${tag}@example.com`;
    const victimUid = `g-pg-victim-${tag}`;

    try {
      const { db, pool } = getTestDbAndPool();
      const store = new PgDataStore(db);

      // Attacker pre-registers victimEmail with password and establishes active session
      const attackerReg = await store.registerWithPassword({
        email: victimEmail,
        password: 'AttackerPass123!',
        fullName: 'Attacker PreReg',
        organizationName: `PreReg Org ${tag}`,
      });
      createdUserIds.push(attackerReg.user.id);
      createdOrgIds.push(attackerReg.activeOrganization!.id);

      // Real victim tries Google Sign-In -> MUST reject 409 Conflict
      await assert.rejects(
        () =>
          store.loginWithGoogle({
            firebaseUid: victimUid,
            email: victimEmail,
            fullName: 'Victim Real',
            emailVerified: true,
          }),
        (err: unknown) => err instanceof StoreError && err.statusCode === 409
      );

      // Attacker's password still intact and unverified
      const attackerLogin = await store.loginWithPassword({
        email: victimEmail,
        password: 'AttackerPass123!',
      });
      assert.equal(attackerLogin.user.emailVerified, false);
      assert.equal(attackerLogin.user.hasGoogleLinked, false);

      // Once victim verifies via email token, verified Google Sign-In links cleanly
      await store.verifyEmailByToken(attackerReg.rawVerificationToken);
      const linked = await store.loginWithGoogle({
        firebaseUid: victimUid,
        email: victimEmail,
        fullName: 'Victim Real',
        emailVerified: true,
      });
      assert.equal(linked.user.hasGoogleLinked, true);

      // Atomic concurrent invite acceptance via real HTTP + PG row locks
      const inviteeEmail = `pg-invitee-${tag}@example.com`;
      const inviteeClient = new TestCookieClient(srv.baseUrl);
      const regInviteeRes = await inviteeClient.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteeEmail,
          password: 'InviteePass123!',
          fullName: 'PG Invitee',
          organizationName: `Invitee Home ${tag}`,
        }),
      });
      assert.equal(regInviteeRes.status, 201);
      const regInviteeBody = (await regInviteeRes.json()) as {
        user: { id: string };
        activeOrganization: { id: string };
      };
      createdUserIds.push(regInviteeBody.user.id);
      createdOrgIds.push(regInviteeBody.activeOrganization.id);

      const invCreated = await store.createInvitation({
        organizationId: attackerReg.activeOrganization!.id,
        email: inviteeEmail,
        role: 'buyer',
        invitedByUserId: attackerReg.user.id,
        actorName: attackerReg.user.fullName,
        actorRole: 'owner',
      });

      const concurrentAccepts = await Promise.all([
        inviteeClient.request('/api/invitations/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: invCreated.rawToken }),
        }),
        inviteeClient.request('/api/invitations/accept', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: invCreated.rawToken }),
        }),
      ]);
      assert.deepEqual(
        concurrentAccepts.map((r) => r.status).sort((a, b) => a - b),
        [200, 400]
      );

      // 2. Durable storage_deletion_outbox + maintenance recovery on real PostgreSQL
      const client = new TestCookieClient(srv.baseUrl);
      const quoteOwnerEmail = `pg-outbox-${tag}@example.com`;
      const regQuoteOwner = await client.request('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: quoteOwnerEmail,
          password: 'OutboxPass123!',
          fullName: 'Outbox Owner',
          organizationName: `Outbox Org ${tag}`,
        }),
      });
      assert.equal(regQuoteOwner.status, 201);
      const quoteOwnerBody = (await regQuoteOwner.json()) as {
        user: { id: string };
        activeOrganization: { id: string };
      };
      createdUserIds.push(quoteOwnerBody.user.id);
      createdOrgIds.push(quoteOwnerBody.activeOrganization.id);

      await verifyRegisteredUserEmail(srv.baseUrl, srv.emailProvider, quoteOwnerEmail);

      const supRes = await client.request('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Outbox Supplier ${tag}`,
          taxId: `GST-${tag}`,
          city: 'Pune',
          contactName: 'Contact',
          email: `sup-${tag}@example.com`,
          phoneWhatsapp: '+919999999999',
          defaultPaymentTerms: 'Net 30',
          categories: ['Valves'],
        }),
      });
      const sup = (await supRes.json()) as { id: string };

      const rfqRes = await client.request('/api/rfqs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Outbox RFQ ${tag}`,
          currency: 'INR',
          incoterms: 'FOR',
          deliveryLocation: 'Pune',
          deadlineDate: '2026-12-31',
          invitedSupplierIds: [sup.id],
          items: [
            { skuCode: 'VAL-1', description: 'Valve', quantity: 10, uom: 'pcs', targetUnitPrice: 200 },
          ],
        }),
      });
      const rfq = (await rfqRes.json()) as { id: string };

      const form = new FormData();
      form.append('supplierId', sup.id);
      form.append(
        'file',
        new Blob([new Uint8Array(createMinimalValidPng())], { type: 'image/png' }),
        'quote.png'
      );
      const exRes = await client.request(`/api/rfqs/${rfq.id}/quotes/extract`, {
        method: 'POST',
        body: form,
      });
      assert.equal(exRes.status, 201);
      const quote = (await exRes.json()) as { id: string; documentId?: string };
      assert.ok(quote.documentId);

      // Delete quotation via store -> verify outbox row inserted atomically as pending
      const delRes = await store.deleteQuotation({
        organizationId: quoteOwnerBody.activeOrganization.id,
        quoteId: quote.id,
        actorUserId: quoteOwnerBody.user.id,
        actorName: 'Outbox Owner',
        actorRole: 'owner',
      });
      assert.ok(delRes.deletedDocument?.outboxId);

      const [outboxRow] = await db
        .select()
        .from(storageDeletionOutbox)
        .where(eq(storageDeletionOutbox.id, delRes.deletedDocument!.outboxId));
      assert.equal(outboxRow.status, 'pending');

      // Run maintenance -> deletes real local object and marks outbox row completed
      const maint = await runScheduledMaintenance({
        db,
        storageProvider: srv.storageProvider,
        lockPool: pool,
      });
      assert.notEqual(maint.skippedBecauseLocked, true);
      assert.ok((maint.processedDeletionOutbox ?? 0) >= 1);

      const [afterMaint] = await db
        .select()
        .from(storageDeletionOutbox)
        .where(eq(storageDeletionOutbox.id, delRes.deletedDocument!.outboxId));
      assert.equal(afterMaint.status, 'completed');
      assert.ok(afterMaint.completedAt);
    } finally {
      await srv.close();
    }
  }
);
