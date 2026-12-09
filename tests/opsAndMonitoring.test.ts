import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { createApp, resolveProductionAppUrl } from '../server.ts';
import { createEmailProvider, isValidSenderAddress, ResendEmailProvider } from '../server/emailService.ts';
import { runScheduledMaintenance } from '../server/maintenance.ts';
import {
  createObjectStorageProvider,
  LocalPrivateStorageProvider,
  type ObjectStorageProvider,
} from '../server/objectStorage.ts';
import {
  BootstrapError,
  bootstrapFirstOwnerDirect,
  inspectOrganizationOwnership,
  issueFirstOwnerClaimToken,
} from '../server/ownerBootstrap.ts';
import { PgDataStore, StoreError } from '../server/pgStore.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { adminAuth, resolveFirebaseCheckRevoked, verifyFirebaseIdToken } from '../server/firebase-admin.ts';
import { generateSecureToken, setAuthCookies, sha256Hex } from '../server/security.ts';
import {
  isSqlEnvConfigured,
  resolveSqlPassword,
  validateProductionSqlConfig,
} from '../src/db/index.ts';
import {
  invitations,
  organizationMemberships,
  organizations,
  rateLimitBuckets,
  sessions,
  storedDocuments,
  users,
} from '../src/db/schema.ts';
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
const createdRateBuckets: string[] = [];
const tempDirs: string[] = [];

after(async () => {
  await cleanupTestOrganizationsAndUsers({
    orgIds: createdOrgIds,
    userIds: createdUserIds,
    rateBucketKeys: createdRateBuckets,
  });
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await closeTestDbPool();
});

test('ResendEmailProvider validates senders, retries transient 503/429 failures, aborts timeouts, and redacts API keys', async () => {
  assert.equal(isValidSenderAddress('NORUS QUOTEFLOW <noreply@norus.in>'), true);
  assert.equal(isValidSenderAddress('ops@norus.in'), true);
  assert.equal(isValidSenderAddress('not-an-email'), false);
  assert.throws(() => new ResendEmailProvider('re_test_key', 'invalid-sender'), /EMAIL_FROM/);

  const secretKey = 're_live_SUPERSECRET_999888777';
  const provider = new ResendEmailProvider(secretKey, 'NORUS <noreply@norus.in>', {
    timeoutMs: 80,
    maxRetries: 2,
    retryBaseDelayMs: 10,
  });
  assert.deepEqual(provider.getStatus(), {
    mode: 'resend',
    configured: true,
    senderValid: true,
  });

  const origFetch = globalThis.fetch;
  try {
    // 1. Transient 503 -> 429 -> 200 recovery
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) return new Response('unavailable', { status: 503 });
      if (calls === 2) return new Response('rate limited', { status: 429 });
      return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
    }) as typeof fetch;

    const ok = await provider.send({
      to: 'buyer@example.com',
      subject: 'Verify account',
      text: 'Click link',
    });
    assert.equal(ok.delivered, true);
    assert.equal(ok.provider, 'resend');
    assert.equal(ok.attempts, 3);

    // 2. Non-retryable 401 fails immediately on attempt 1
    let authFailCalls = 0;
    globalThis.fetch = (async () => {
      authFailCalls += 1;
      return new Response('unauthorized', { status: 401 });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        provider.send({
          to: 'buyer@example.com',
          subject: 'Test',
          text: 'Hello',
        }),
      /status 401/
    );
    assert.equal(authFailCalls, 1);

    // 3. Error redaction hides Bearer token if thrown by network stack
    globalThis.fetch = (async () => {
      throw new Error(`Network failed with Bearer ${secretKey}`);
    }) as typeof fetch;

    await assert.rejects(
      () =>
        provider.send({
          to: 'buyer@example.com',
          subject: 'Redaction check',
          text: 'Hello',
        }),
      (err: Error) => {
        assert.equal(err.message.includes(secretKey), false);
        assert.ok(err.message.includes('[REDACTED]'));
        return true;
      }
    );

    // 4. Timeout via AbortController
    globalThis.fetch = ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      })) as typeof fetch;

    await assert.rejects(
      () =>
        provider.send({
          to: 'buyer@example.com',
          subject: 'Timeout check',
          text: 'Hello',
        }),
      /timed out/i
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('createEmailProvider handles quoted EMAIL_FROM, falls back in dev/test, and fails closed in production', () => {
  const origKey = process.env.RESEND_API_KEY;
  const origFrom = process.env.EMAIL_FROM;
  const origEnv = process.env.NODE_ENV;
  try {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.EMAIL_FROM = '"NORUS QUOTEFLOW <noreply@norus.in>"';
    process.env.NODE_ENV = 'development';
    const quotedProvider = createEmailProvider();
    assert.equal(quotedProvider.mode, 'resend');

    process.env.EMAIL_FROM = 'not-an-email';
    process.env.NODE_ENV = 'development';
    const devFallback = createEmailProvider();
    assert.equal(devFallback.mode, 'dev_outbox');

    // Non-production missing/placeholder RESEND_API_KEY continues to use DevOutboxEmailProvider
    process.env.RESEND_API_KEY = 'MY_RESEND_API_KEY';
    process.env.NODE_ENV = 'test';
    assert.equal(createEmailProvider().mode, 'dev_outbox');

    // Production must fail closed on invalid, placeholder, or missing EMAIL_FROM and missing/placeholder RESEND_API_KEY
    process.env.NODE_ENV = 'production';
    process.env.RESEND_API_KEY = 're_live_SUPER_SECRET_SHOULD_NOT_LEAK';
    process.env.EMAIL_FROM = 'not-an-email';
    assert.throws(
      () => createEmailProvider(),
      (err: Error) => {
        assert.match(err.message, /EMAIL_FROM must contain a valid non-placeholder sender email address in production/);
        assert.equal(err.message.includes('re_live_SUPER_SECRET_SHOULD_NOT_LEAK'), false);
        return true;
      }
    );

    delete process.env.EMAIL_FROM;
    assert.throws(() => createEmailProvider(), /EMAIL_FROM must contain a valid non-placeholder sender email address in production/);

    process.env.EMAIL_FROM = 'MY_EMAIL_FROM';
    assert.throws(() => createEmailProvider(), /EMAIL_FROM must contain a valid non-placeholder sender email address in production/);

    process.env.EMAIL_FROM = 'NORUS <noreply@norus.in>';
    process.env.RESEND_API_KEY = 'MY_RESEND_API_KEY';
    assert.throws(() => createEmailProvider(), /RESEND_API_KEY must be configured in production/);

    delete process.env.RESEND_API_KEY;
    assert.throws(() => createEmailProvider(), /RESEND_API_KEY must be configured in production/);
  } finally {
    if (origKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = origKey;
    if (origFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = origFrom;
    if (origEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origEnv;
  }
});

test('Task 019A: production startup rejects missing/placeholder APP_URL, local/missing storage, and silent dev email while preserving dev/test', async () => {
  // 1. Storage factory: dev/test defaults local (including masked runtime placeholders); prod forbids local/missing/placeholder/masked S3
  assert.equal(createObjectStorageProvider({ NODE_ENV: 'development' }).mode, 'local');
  assert.equal(
    createObjectStorageProvider({ NODE_ENV: 'development', STORAGE_PROVIDER: '••••' }).mode,
    'local'
  );
  assert.equal(createObjectStorageProvider({ NODE_ENV: 'test', STORAGE_PROVIDER: 'local' }).mode, 'local');

  assert.throws(
    () => createObjectStorageProvider({ NODE_ENV: 'production' }),
    /STORAGE_PROVIDER=s3.*required in production/i
  );
  assert.throws(
    () => createObjectStorageProvider({ NODE_ENV: 'production', STORAGE_PROVIDER: '••••' }),
    /STORAGE_PROVIDER=s3.*required in production/i
  );
  assert.throws(
    () => createObjectStorageProvider({ NODE_ENV: 'production', STORAGE_PROVIDER: 'local' }),
    /STORAGE_PROVIDER=s3.*required in production/i
  );
  assert.throws(
    () =>
      createObjectStorageProvider({
        NODE_ENV: 'production',
        STORAGE_PROVIDER: 's3',
        S3_ENDPOINT: 'https://r2.example.com',
        S3_BUCKET: 'norus-private',
        S3_ACCESS_KEY_ID: 'MY_ACCESS_KEY',
        S3_SECRET_ACCESS_KEY: 'super-secret-value-never-leak',
      }),
    (err: Error) => {
      assert.match(err.message, /STORAGE_PROVIDER=s3 requires valid/);
      assert.equal(err.message.includes('super-secret-value-never-leak'), false);
      return true;
    }
  );
  const validProdStorage = createObjectStorageProvider({
    NODE_ENV: 'production',
    STORAGE_PROVIDER: 's3',
    S3_ENDPOINT: 'https://r2.example.com',
    S3_BUCKET: 'norus-private',
    S3_ACCESS_KEY_ID: 'AKIAVALIDKEY123',
    S3_SECRET_ACCESS_KEY: 'valid-secret-key-abc',
  });
  assert.equal(validProdStorage.mode, 's3');

  // 2. APP_URL validation in production
  assert.throws(() => resolveProductionAppUrl({ env: {} }), /APP_URL must be set/i);
  assert.throws(() => resolveProductionAppUrl({ env: { APP_URL: 'MY_APP_URL' } }), /APP_URL must be set/i);
  assert.throws(() => resolveProductionAppUrl({ env: { APP_URL: '••••' } }), /APP_URL must be set/i);
  assert.throws(() => resolveProductionAppUrl({ env: { APP_URL: 'ftp://bad.example.com' } }), /APP_URL must be set/i);
  assert.equal(
    resolveProductionAppUrl({ env: { APP_URL: '"https://app.norus.in/"' } }),
    'https://app.norus.in'
  );

  // 3. Full createApp() startup ordering in NODE_ENV=production
  const trackedKeys = [
    'NODE_ENV',
    'DEMO_MODE',
    'SESSION_SECRET',
    'RATE_LIMIT_HMAC_SECRET',
    'APP_URL',
    'STORAGE_PROVIDER',
    'S3_ENDPOINT',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
  ] as const;
  const saved: Record<string, string | undefined> = {};
  for (const k of trackedKeys) saved[k] = process.env[k];

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.DEMO_MODE;
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef-prod-test';
    process.env.RATE_LIMIT_HMAC_SECRET = 'fedcba9876543210fedcba9876543210-hmac-test';

    // Missing APP_URL
    delete process.env.APP_URL;
    await assert.rejects(() => createApp({ enableVite: false, db: {} as never }), /APP_URL must be set/i);

    // Placeholder APP_URL
    process.env.APP_URL = 'MY_APP_URL';
    await assert.rejects(() => createApp({ enableVite: false, db: {} as never }), /APP_URL must be set/i);

    // Valid APP_URL, missing/local storage rejected
    process.env.APP_URL = 'https://app.norus.in';
    process.env.STORAGE_PROVIDER = 'local';
    await assert.rejects(
      () => createApp({ enableVite: false, db: {} as never }),
      /STORAGE_PROVIDER=s3.*required in production/i
    );

    // Valid S3 storage, missing/placeholder Resend rejected
    process.env.STORAGE_PROVIDER = 's3';
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'norus-private';
    process.env.S3_ACCESS_KEY_ID = 'AKIAVALIDKEY123';
    process.env.S3_SECRET_ACCESS_KEY = 'valid-secret-key-abc';
    delete process.env.RESEND_API_KEY;
    await assert.rejects(
      () => createApp({ enableVite: false, db: {} as never }),
      /RESEND_API_KEY must be configured in production/i
    );

    // All required production settings configured cleanly -> succeeds
    process.env.RESEND_API_KEY = 're_live_valid_test_key';
    process.env.EMAIL_FROM = 'NORUS QUOTEFLOW <noreply@norus.in>';
    const prodApp = await createApp({ enableVite: false, db: {} as never });
    assert.equal(typeof prodApp, 'function');
  } finally {
    for (const k of trackedKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('Task 019A.2: S3_REGION normalizes missing, empty, masked, and quoted masked values to "auto" while preserving valid regions and validation', async () => {
  const baseEnv = {
    NODE_ENV: 'production',
    STORAGE_PROVIDER: 's3',
    S3_ENDPOINT: 'https://r2.example.com',
    S3_BUCKET: 'norus-private',
    S3_ACCESS_KEY_ID: 'AKIAVALIDKEY123',
    S3_SECRET_ACCESS_KEY: 'valid-secret-key-abc',
  };

  async function resolveSignedRegion(regionInput: string | undefined): Promise<string> {
    const provider = createObjectStorageProvider({
      ...baseEnv,
      ...(regionInput === undefined ? {} : { S3_REGION: regionInput }),
    });
    assert.equal(provider.mode, 's3');
    const signed = await provider.createSignedDownloadUrl({
      documentId: 'doc-1',
      storageKey: 'orgs/org-1/docs/doc-1/quote.pdf',
      organizationId: 'org-1',
      filename: 'quote.pdf',
    });
    const credential = new URL(signed.url).searchParams.get('X-Amz-Credential') || '';
    const parts = credential.split('/');
    return parts[2] || '';
  }

  assert.equal(await resolveSignedRegion(undefined), 'auto');
  assert.equal(await resolveSignedRegion(''), 'auto');
  assert.equal(await resolveSignedRegion('   '), 'auto');
  assert.equal(await resolveSignedRegion('••••'), 'auto');
  assert.equal(await resolveSignedRegion('****'), 'auto');
  assert.equal(await resolveSignedRegion('"••••"'), 'auto');
  assert.equal(await resolveSignedRegion("'****'"), 'auto');
  assert.equal(await resolveSignedRegion('auto'), 'auto');
  assert.equal(await resolveSignedRegion('ap-south-1'), 'ap-south-1');
  assert.equal(await resolveSignedRegion(' "us-east-1" '), 'us-east-1');

  // Existing S3 endpoint and credential fail-closed validation remains intact even when S3_REGION is valid
  assert.throws(
    () =>
      createObjectStorageProvider({
        ...baseEnv,
        S3_REGION: 'ap-south-1',
        S3_ENDPOINT: 'ftp://invalid.example.com',
      }),
    /S3_ENDPOINT must use http or https/i
  );
  assert.throws(
    () =>
      createObjectStorageProvider({
        ...baseEnv,
        S3_REGION: 'ap-south-1',
        S3_SECRET_ACCESS_KEY: 'MY_S3_SECRET',
      }),
    /STORAGE_PROVIDER=s3 requires valid/i
  );
});

test('Task 019A.2: SQL_PASSWORD rejects missing, empty, masked, and placeholder values in production while preserving valid passwords and dev/test compatibility', async () => {
  const validProdSql = {
    NODE_ENV: 'production',
    SQL_HOST: '127.0.0.1',
    SQL_USER: 'norus_app',
    SQL_DB_NAME: 'quoteflow',
  };

  // 1. Production rejects missing, empty, masked, and placeholder SQL_PASSWORD values
  const badProdPasswords: Array<string | undefined> = [
    undefined,
    '',
    '   ',
    '""',
    '••••',
    '****',
    '"••••"',
    'MY_SQL_PASSWORD',
    'my_db_pass',
    'YOUR_SQL_PASSWORD',
    'your_secret',
    'CHANGEME',
    'changeme',
    '"CHANGEME"',
    'REPLACE_ME',
    'replace_me',
    'PLACEHOLDER',
    'placeholder',
  ];

  for (const badPassword of badProdPasswords) {
    const envCase: Record<string, string | undefined> = { ...validProdSql };
    if (badPassword !== undefined) {
      envCase.SQL_PASSWORD = badPassword;
    }
    assert.equal(
      isSqlEnvConfigured(envCase),
      false,
      `Expected isSqlEnvConfigured to reject production SQL_PASSWORD=${String(badPassword)}`
    );
    assert.throws(
      () => validateProductionSqlConfig(envCase),
      /PostgreSQL configuration.*required in production/i
    );
  }

  // 2. Production accepts legitimate unquoted and quoted passwords
  const legitimateSecret = 'NorusProdDbPass#2026!';
  assert.equal(
    isSqlEnvConfigured({ ...validProdSql, SQL_PASSWORD: legitimateSecret }),
    true
  );
  assert.doesNotThrow(() =>
    validateProductionSqlConfig({ ...validProdSql, SQL_PASSWORD: legitimateSecret })
  );
  assert.doesNotThrow(() =>
    validateProductionSqlConfig({ ...validProdSql, SQL_PASSWORD: `"${legitimateSecret}"` })
  );
  assert.equal(resolveSqlPassword({ SQL_PASSWORD: `"${legitimateSecret}"` }), legitimateSecret);

  // 3. Development/test compatibility: empty SQL_PASSWORD="" still supported for local trust auth, while masked values stay ignored
  assert.equal(
    isSqlEnvConfigured({
      NODE_ENV: 'development',
      SQL_HOST: '127.0.0.1',
      SQL_USER: 'postgres',
      SQL_PASSWORD: '',
      SQL_DB_NAME: 'quoteflow_dev',
    }),
    true
  );
  assert.equal(
    isSqlEnvConfigured({
      NODE_ENV: 'test',
      SQL_HOST: '127.0.0.1',
      SQL_USER: 'postgres',
      SQL_PASSWORD: '',
      SQL_DB_NAME: 'quoteflow_test',
    }),
    true
  );
  assert.equal(resolveSqlPassword({ SQL_PASSWORD: '' }), '');
  assert.equal(resolveSqlPassword({ SQL_PASSWORD: '••••' }), undefined);
  assert.equal(
    isSqlEnvConfigured({
      NODE_ENV: 'development',
      SQL_HOST: '127.0.0.1',
      SQL_USER: 'postgres',
      SQL_PASSWORD: '••••',
      SQL_DB_NAME: 'quoteflow_dev',
    }),
    false
  );

  // 4. Full createApp() production boot enforces SQL_PASSWORD without DB socket connection when options.db is omitted
  const trackedKeys = [
    'NODE_ENV',
    'DEMO_MODE',
    'SESSION_SECRET',
    'RATE_LIMIT_HMAC_SECRET',
    'APP_URL',
    'STORAGE_PROVIDER',
    'S3_ENDPOINT',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'SQL_HOST',
    'SQL_USER',
    'SQL_PASSWORD',
    'SQL_DB_NAME',
  ] as const;
  const saved: Record<string, string | undefined> = {};
  for (const k of trackedKeys) saved[k] = process.env[k];

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.DEMO_MODE;
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef-prod-test';
    process.env.RATE_LIMIT_HMAC_SECRET = 'fedcba9876543210fedcba9876543210-hmac-test';
    process.env.APP_URL = 'https://app.norus.in';
    process.env.STORAGE_PROVIDER = 's3';
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'norus-private';
    process.env.S3_ACCESS_KEY_ID = 'AKIAVALIDKEY123';
    process.env.S3_SECRET_ACCESS_KEY = 'valid-secret-key-abc';
    process.env.RESEND_API_KEY = 're_live_valid_test_key';
    process.env.EMAIL_FROM = 'NORUS QUOTEFLOW <noreply@norus.in>';
    process.env.SQL_HOST = '127.0.0.1';
    process.env.SQL_USER = 'norus_app';
    process.env.SQL_DB_NAME = 'quoteflow';

    for (const bad of ['••••', 'MY_SQL_PASSWORD', 'YOUR_SQL_PASSWORD', 'CHANGEME', 'REPLACE_ME', 'PLACEHOLDER', '']) {
      process.env.SQL_PASSWORD = bad;
      await assert.rejects(
        () => createApp({ enableVite: false }),
        /PostgreSQL configuration.*required in production/i
      );
    }

    process.env.SQL_PASSWORD = legitimateSecret;
    const app = await createApp({ enableVite: false });
    assert.equal(typeof app, 'function');
  } finally {
    for (const k of trackedKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test(
  'Token security: expired verification/reset tokens fail, one-time reuse is blocked, and Google existing-user invite + unverified link checks work',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    const { db } = getTestDbAndPool();
    const store = new PgDataStore(db);
  const tag = uniqueRunTag();
  const email = `tok-${tag}@example.com`;

  const reg = await store.registerWithPassword({
    email,
    password: 'StrongPassword#2026!',
    fullName: 'Token Security User',
    organizationName: `Token Org ${tag}`,
  });
  createdUserIds.push(reg.user.id);
  createdOrgIds.push(reg.activeOrganization!.id);

  // One-time email verification succeeds once, second reuse fails
  const verified = await store.verifyEmailByToken(reg.rawVerificationToken);
  assert.equal(verified.emailVerified, true);
  await assert.rejects(() => store.verifyEmailByToken(reg.rawVerificationToken), StoreError);

  // Expired verification token rejected
  const issuedVerif = await store.createEmailVerificationToken(reg.user.id);
  await db
    .update(users)
    .set({ emailVerificationExpiresAt: new Date(Date.now() - 60_000) })
    .where(eq(users.id, reg.user.id));
  await assert.rejects(() => store.verifyEmailByToken(issuedVerif.rawToken), /expired/i);

  // Expired password reset token rejected
  const resetIssued = await store.createPasswordResetToken(email);
  assert.ok(resetIssued);
  await db
    .update(users)
    .set({ passwordResetExpiresAt: new Date(Date.now() - 60_000) })
    .where(eq(users.id, reg.user.id));
  await assert.rejects(
    () => store.resetPasswordByToken(resetIssued.rawToken, 'NewStrongPassword#2026!'),
    /expired/i
  );

  // Unverified Google account cannot link onto existing password account (403)
  await assert.rejects(
    () =>
      store.loginWithGoogle({
        firebaseUid: `g-unverified-${tag}`,
        email,
        fullName: 'Token Security User',
        emailVerified: false,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 403
  );

  // Verified Google login links existing user AND accepts an invitation to a second organization
  const owner2 = await store.registerWithPassword({
    email: `owner2-${tag}@example.com`,
    password: 'StrongPassword#2026!',
    fullName: 'Owner Two',
    organizationName: `Second Org ${tag}`,
  });
  createdUserIds.push(owner2.user.id);
  createdOrgIds.push(owner2.activeOrganization!.id);

  const inv = await store.createInvitation({
    organizationId: owner2.activeOrganization!.id,
    email,
    role: 'buyer',
    invitedByUserId: owner2.user.id,
    actorName: owner2.user.fullName,
    actorRole: 'owner',
  });

  const googleJoined = await store.loginWithGoogle({
    firebaseUid: `g-verified-${tag}`,
    email,
    fullName: 'Token Security User',
    emailVerified: true,
    inviteToken: inv.rawToken,
  });
  assert.equal(googleJoined.user.hasGoogleLinked, true);
  assert.equal(googleJoined.activeOrganization?.id, owner2.activeOrganization!.id);
  assert.equal(googleJoined.activeOrganization?.role, 'buyer');
  assert.equal(googleJoined.organizations.length, 2);
});

test(
  'First-owner bootstrap safely links an owner-less organization via claim token & direct bootstrap, blocking duplicates and enforcing last-owner protection',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    const { db } = getTestDbAndPool();
    const store = new PgDataStore(db);
  const tag = uniqueRunTag();
  const orgTokenId = `org-boot-tok-${tag}`;
  const orgDirectId = `org-boot-dir-${tag}`;
  createdOrgIds.push(orgTokenId, orgDirectId);

  await db.insert(organizations).values([
    {
      id: orgTokenId,
      slug: `boot-tok-${tag}`,
      name: `Ownerless Token Corp ${tag}`,
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      uomAliases: { nos: 'pcs' },
    },
    {
      id: orgDirectId,
      slug: `boot-dir-${tag}`,
      name: `Ownerless Direct Corp ${tag}`,
      countryCode: 'IN',
      defaultCurrency: 'INR',
      taxRegime: 'INDIA_GST',
      defaultTaxCreditable: true,
      uomAliases: { nos: 'pcs' },
    },
  ]);

  // 1. Inspect detects missing owner
  const inspectBefore = await inspectOrganizationOwnership(db, orgTokenId);
  assert.equal(inspectBefore.organizationExists, true);
  assert.equal(inspectBefore.activeOwnerCount, 0);
  assert.equal(inspectBefore.requiresFirstOwnerBootstrap, true);

  // 2. Issue one-time claim token for founder email
  const founderEmail = `founder-${tag}@example.com`;
  const claim = await issueFirstOwnerClaimToken({
    db,
    organizationId: orgTokenId,
    allowedEmail: founderEmail,
    ttlHours: 24,
  });
  assert.equal(claim.allowedEmail, founderEmail);

  // Wrong user email cannot hijack the claim token (403)
  await assert.rejects(
    () =>
      store.registerWithPassword({
        email: `intruder-${tag}@example.com`,
        password: 'StrongPassword#2026!',
        fullName: 'Unauthorized User',
        inviteToken: claim.rawClaimToken,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 403
  );

  // Authorized founder claims first ownership cleanly
  const founder = await store.registerWithPassword({
    email: founderEmail,
    password: 'StrongPassword#2026!',
    fullName: 'Real Founder',
    inviteToken: claim.rawClaimToken,
  });
  createdUserIds.push(founder.user.id);
  assert.equal(founder.activeOrganization?.id, orgTokenId);
  assert.equal(founder.activeOrganization?.role, 'owner');

  const inspectAfter = await inspectOrganizationOwnership(db, orgTokenId);
  assert.equal(inspectAfter.activeOwnerCount, 1);
  assert.equal(inspectAfter.requiresFirstOwnerBootstrap, false);

  // Re-issuing claim token or direct bootstrap when owner already exists is blocked (409)
  await assert.rejects(
    () =>
      issueFirstOwnerClaimToken({
        db,
        organizationId: orgTokenId,
        allowedEmail: `another-${tag}@example.com`,
      }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 409
  );
  await assert.rejects(
    () =>
      bootstrapFirstOwnerDirect({
        db,
        organizationId: orgTokenId,
        userEmail: founderEmail,
      }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 409
  );

  // Last-owner demotion and removal remain enforced
  await assert.rejects(
    () =>
      store.updateMemberRole({
        organizationId: orgTokenId,
        actorUserId: founder.user.id,
        actorName: founder.user.fullName,
        actorRole: 'owner',
        targetUserId: founder.user.id,
        newRole: 'admin',
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 409
  );
  await assert.rejects(
    () =>
      store.removeMember({
        organizationId: orgTokenId,
        actorUserId: founder.user.id,
        actorName: founder.user.fullName,
        actorRole: 'owner',
        targetUserId: founder.user.id,
      }),
    (err: unknown) => err instanceof StoreError && err.statusCode === 409
  );

  // 3. Direct bootstrap requires an existing registered user (404 if missing), then succeeds once
  await assert.rejects(
    () =>
      bootstrapFirstOwnerDirect({
        db,
        organizationId: orgDirectId,
        userEmail: `missing-${tag}@example.com`,
      }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 404
  );

  await assert.rejects(
    () =>
      bootstrapFirstOwnerDirect({
        db,
        organizationId: orgDirectId,
        userEmail: founderEmail,
        requireVerifiedEmail: true,
      }),
    (err: unknown) => err instanceof BootstrapError && err.statusCode === 403
  );

  const bootResult = await bootstrapFirstOwnerDirect({
    db,
    organizationId: orgDirectId,
    userEmail: founderEmail,
  });
  assert.equal(bootResult.ownerUserId, founder.user.id);
  const directStatus = await inspectOrganizationOwnership(db, orgDirectId);
  assert.equal(directStatus.activeOwnerCount, 1);
  assert.equal(directStatus.requiresFirstOwnerBootstrap, false);
});

test(
  'Scheduled maintenance cleans expired tokens, sessions, invitations, rate buckets, orphaned docs & temp files idempotently while preserving valid records',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    const { db } = getTestDbAndPool();
    const tag = uniqueRunTag();
  const orgId = `org-maint-${tag}`;
  const userId = `usr-maint-${tag}`;
  createdOrgIds.push(orgId);
  createdUserIds.push(userId);

  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'norus-maint-storage-'));
  tempDirs.push(storageDir);
  const storageProvider = new LocalPrivateStorageProvider(storageDir);

  const now = new Date();
  const past2h = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const past10d = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const past40d = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
  const future2h = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  await db.insert(organizations).values({
    id: orgId,
    slug: `maint-${tag}`,
    name: `Maint Org ${tag}`,
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    uomAliases: { nos: 'pcs' },
  });

  await db.insert(users).values({
    id: userId,
    email: `maint-${tag}@example.com`,
    passwordHash: 'placeholder',
    fullName: 'Maint Test User',
    title: 'Buyer',
    emailVerified: false,
    emailVerificationTokenHash: sha256Hex(`ev-${tag}`),
    emailVerificationExpiresAt: past2h,
    passwordResetTokenHash: sha256Hex(`pr-${tag}`),
    passwordResetExpiresAt: past2h,
    lastActiveOrgId: orgId,
  });

  await db.insert(organizationMemberships).values({
    id: `mem-maint-${tag}`,
    organizationId: orgId,
    userId,
    role: 'owner',
    status: 'active',
  });

  const expSessionId = `ses-exp-${tag}`;
  const revOldSessionId = `ses-revold-${tag}`;
  const validSessionId = `ses-valid-${tag}`;
  await db.insert(sessions).values([
    {
      id: expSessionId,
      userId,
      activeOrganizationId: orgId,
      tokenHash: sha256Hex(`s1-${tag}`),
      csrfToken: 'c1',
      authMethod: 'password',
      expiresAt: past2h,
      lastSeenAt: past2h,
    },
    {
      id: revOldSessionId,
      userId,
      activeOrganizationId: orgId,
      tokenHash: sha256Hex(`s2-${tag}`),
      csrfToken: 'c2',
      authMethod: 'password',
      expiresAt: future2h,
      revokedAt: past10d,
      lastSeenAt: past10d,
    },
    {
      id: validSessionId,
      userId,
      activeOrganizationId: orgId,
      tokenHash: sha256Hex(`s3-${tag}`),
      csrfToken: 'c3',
      authMethod: 'password',
      expiresAt: future2h,
      lastSeenAt: now,
    },
  ]);

  const pendExpInvId = `inv-pendexp-${tag}`;
  const termOldInvId = `inv-termold-${tag}`;
  const validInvId = `inv-valid-${tag}`;
  await db.insert(invitations).values([
    {
      id: pendExpInvId,
      organizationId: orgId,
      email: `p1-${tag}@example.com`,
      role: 'buyer',
      tokenHash: sha256Hex(`i1-${tag}`),
      status: 'pending',
      expiresAt: past2h,
    },
    {
      id: termOldInvId,
      organizationId: orgId,
      email: `p2-${tag}@example.com`,
      role: 'buyer',
      tokenHash: sha256Hex(`i2-${tag}`),
      status: 'revoked',
      expiresAt: past40d,
    },
    {
      id: validInvId,
      organizationId: orgId,
      email: `p3-${tag}@example.com`,
      role: 'buyer',
      tokenHash: sha256Hex(`i3-${tag}`),
      status: 'pending',
      expiresAt: future2h,
    },
  ]);

  const expiredBucketKey = `maint-exp-${tag}`;
  const activeBucketKey = `maint-act-${tag}`;
  createdRateBuckets.push(expiredBucketKey, activeBucketKey);
  await db.insert(rateLimitBuckets).values([
    { bucketKey: expiredBucketKey, hits: 3, resetAt: past2h },
    { bucketKey: activeBucketKey, hits: 1, resetAt: future2h },
  ]);

  // Orphaned stored document older than grace window + stale .tmp file vs active file
  const orphanDocId = `doc-orph-${tag}`;
  const orphanKey = `orgs/${orgId}/docs/${orphanDocId}/orphan.png`;
  await storageProvider.putObject({
    key: orphanKey,
    buffer: createMinimalValidPng(),
    contentType: 'image/png',
  });
  await db.insert(storedDocuments).values({
    id: orphanDocId,
    organizationId: orgId,
    uploadedByUserId: userId,
    storageProvider: 'local',
    storageKey: orphanKey,
    originalFilename: 'orphan.png',
    mimeType: 'image/png',
    byteSize: 67,
    sha256: crypto.createHash('sha256').update(createMinimalValidPng()).digest('hex'),
    createdAt: past2h.toISOString(),
  });

  const staleTmpPath = path.join(storageDir, 'upload.part.tmp');
  fs.writeFileSync(staleTmpPath, 'partial-bytes');
  const past2hSec = past2h.getTime() / 1000;
  fs.utimesSync(staleTmpPath, past2hSec, past2hSec);

  const freshValidFile = path.join(storageDir, 'keep.txt');
  fs.writeFileSync(freshValidFile, 'keep-me');

  const summary1 = await runScheduledMaintenance({
    db,
    storageProvider,
    localStorageDir: storageDir,
    batchSize: 500,
    now,
    orphanGraceMs: 60 * 60 * 1000,
  });

  assert.notEqual(summary1.skippedBecauseLocked, true);
  assert.equal(summary1.errors.length, 0);
  assert.ok(summary1.deletedSessions >= 2);
  assert.ok(summary1.expiredPendingInvitations >= 1);
  assert.ok(summary1.deletedTerminalInvitations >= 1);
  assert.ok(summary1.clearedExpiredVerificationTokens >= 1);
  assert.ok(summary1.clearedExpiredResetTokens >= 1);
  assert.ok(summary1.deletedExpiredRateBuckets >= 1);
  assert.ok(summary1.cleanedOrphanedDocuments >= 1);
  assert.equal(summary1.cleanedTempStorageFiles, 1);

  // Verify valid records preserved & user account preserved with cleared expired tokens
  const [validSess] = await db.select().from(sessions).where(eq(sessions.id, validSessionId));
  assert.ok(validSess);
  const [userAfter] = await db.select().from(users).where(eq(users.id, userId));
  assert.ok(userAfter);
  assert.equal(userAfter.emailVerificationTokenHash, null);
  assert.equal(userAfter.passwordResetTokenHash, null);
  const [pendInvAfter] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.id, pendExpInvId));
  assert.equal(pendInvAfter?.status, 'expired');
  const [validInvAfter] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.id, validInvId));
  assert.equal(validInvAfter?.status, 'pending');
  const [activeBucket] = await db
    .select()
    .from(rateLimitBuckets)
    .where(eq(rateLimitBuckets.bucketKey, activeBucketKey));
  assert.ok(activeBucket);
  const [orphanDocAfter] = await db
    .select()
    .from(storedDocuments)
    .where(eq(storedDocuments.id, orphanDocId));
  assert.equal(orphanDocAfter, undefined);
  await assert.rejects(() => storageProvider.getObject(orphanKey));
  assert.equal(fs.existsSync(staleTmpPath), false);
  assert.equal(fs.existsSync(freshValidFile), true);

  // Second run is strictly idempotent with 0 errors
  const summary2 = await runScheduledMaintenance({
    db,
    storageProvider,
    localStorageDir: storageDir,
    batchSize: 500,
    now,
    orphanGraceMs: 60 * 60 * 1000,
  });
  assert.equal(summary2.errors.length, 0);
  assert.equal(summary2.cleanedTempStorageFiles, 0);
});

test(
  'Operational monitoring: correlation IDs, COOP header, readiness ready/degraded checks, and ErrorTrackerHook redaction',
  { skip: isSafeTestDbConfigured() ? false : TEST_DB_SKIP_REASON },
  async () => {
    const trackedErrors: Array<{ requestId?: string; statusCode: number; message: string }> = [];
  const srv = await startIntegratedTestServer({
    errorTrackerHook: (payload) => {
      trackedErrors.push({
        requestId: payload.requestId,
        statusCode: payload.statusCode,
        message: payload.message,
      });
    },
  });
  const tag = uniqueRunTag();

  try {
    // 1. Custom X-Request-Id echoed + COOP popup header present
    const customReqId = `req-trace-${tag}`;
    const healthRes = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { 'X-Request-Id': customReqId },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-request-id'), customReqId);
    assert.equal(
      healthRes.headers.get('cross-origin-opener-policy'),
      'same-origin-allow-popups'
    );

    // 2. Readiness endpoint succeeds (200) and never leaks credentials or connection strings
    const readyRes = await fetch(`${srv.baseUrl}/api/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyText = await readyRes.text();
    assert.equal(readyText.includes('SQL_PASSWORD'), false);
    assert.equal(readyText.includes('secretAccessKey'), false);
    const readyJson = JSON.parse(readyText) as {
      status: string;
      checks: { database: { ok: boolean }; storage: { ok: boolean } };
    };
    assert.equal(readyJson.status, 'ready');
    assert.equal(readyJson.checks.database.ok, true);
    assert.equal(readyJson.checks.storage.ok, true);
  } finally {
    await srv.close();
  }

  // 3. Degraded storage readiness returns 503 with redacted error, and unhandled 500 triggers ErrorTrackerHook
  const brokenStorage: ObjectStorageProvider = {
    mode: 's3',
    async checkReadiness() {
      return { ok: false, error: 'S3 check failed with secretAccessKey=my_raw_secret_123' };
    },
    async putObject() {},
    async getObject() {
      throw new Error('storage down Bearer raw_token_abc123');
    },
    async deleteObject() {},
    async createSignedDownloadUrl() {
      throw new Error('storage down');
    },
  };

  const degradedSrv = await startIntegratedTestServer({
    storageProvider: brokenStorage,
    errorTrackerHook: (payload) => {
      trackedErrors.push({
        requestId: payload.requestId,
        statusCode: payload.statusCode,
        message: payload.message,
      });
    },
  });

  try {
    const degradedRes = await fetch(`${degradedSrv.baseUrl}/api/health/ready`);
    assert.equal(degradedRes.status, 503);
    const degradedBody = (await degradedRes.json()) as {
      status: string;
      checks: { storage: { ok: boolean; error?: string } };
    };
    assert.equal(degradedBody.status, 'degraded');
    assert.equal(degradedBody.checks.storage.ok, false);
    assert.equal(degradedBody.checks.storage.error?.includes('my_raw_secret_123'), false);

    // Trigger unhandled 500 during document download check via registered user + signed URL or error hook
    const client = new TestCookieClient(degradedSrv.baseUrl);
    const reg = await client.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `mon-${tag}@example.com`,
        password: 'StrongPassword#2026!',
        fullName: 'Monitoring Tester',
        organizationName: `Monitor Org ${tag}`,
      }),
    });
    assert.equal(reg.status, 201);
    const regJson = (await reg.json()) as {
      user: { id: string };
      activeOrganization: { id: string };
    };
    createdUserIds.push(regJson.user.id);
    createdOrgIds.push(regJson.activeOrganization.id);
    await verifyRegisteredUserEmail(degradedSrv.baseUrl, degradedSrv.emailProvider, `mon-${tag}@example.com`);

    const supRes = await client.request('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Mon Vendor', taxId: `27MON${tag.slice(0, 6).toUpperCase()}Z1` }),
    });
    const sup = (await supRes.json()) as { id: string };

    const rfqRes = await client.request('/api/rfqs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Mon RFQ',
        items: [{ description: 'Test Valve', quantity: 1, uom: 'pcs' }],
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
    const qJson = (await exRes.json()) as { documentId: string };

    const docRes = await client.request(`/api/documents/${qJson.documentId}/content`, {
      headers: { 'X-Request-Id': `err-trace-${tag}` },
    });
    assert.equal(docRes.status, 500);
    const errJson = (await docRes.json()) as { error: string; requestId: string };
    assert.equal(errJson.error, 'Internal server error.');
    assert.equal(errJson.requestId, `err-trace-${tag}`);
    assert.ok(
      trackedErrors.some(
        (e) =>
          e.requestId === `err-trace-${tag}` &&
          e.statusCode === 500 &&
          !e.message.includes('raw_token_abc123')
      )
    );
  } finally {
    await degradedSrv.close();
  }
});

test('Task 005 / Task 023 regression: verifyFirebaseIdToken defaults checkRevoked=false in dev/test, defaults checkRevoked=true and fails closed on disable in production, and enforces aud/iss', async () => {
  const prevCheckRevoked = process.env.FIREBASE_CHECK_REVOKED;
  const prevNodeEnv = process.env.NODE_ENV;
  delete process.env.FIREBASE_CHECK_REVOKED;
  process.env.NODE_ENV = 'test';

  const originalVerify = adminAuth.verifyIdToken.bind(adminAuth);
  const mutableAdminAuth = adminAuth as unknown as {
    verifyIdToken: typeof adminAuth.verifyIdToken;
  };

  try {
    // 1. Live non-prod default path with malformed JWT fails strictly on local JWT decoding (not Identity Toolkit 344782474303)
    await assert.rejects(
      () => verifyFirebaseIdToken('not.a.valid-jwt'),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.ok(!msg.includes('identitytoolkit.googleapis.com'));
        assert.ok(!msg.includes('344782474303'));
        return true;
      }
    );

    if (isSafeTestDbConfigured()) {
      const realSrv = await startIntegratedTestServer();
      try {
        const client = new TestCookieClient(realSrv.baseUrl);
        const res = await client.request('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: 'not.a.valid-jwt' }),
        });
        assert.equal(res.status, 401);
        const errJson = (await res.json()) as { error: string };
        assert.ok(errJson.error.length > 0);
        assert.ok(!errJson.error.includes('identitytoolkit.googleapis.com'));
        assert.ok(!errJson.error.includes('344782474303'));
      } finally {
        await realSrv.close();
      }
    }

    // 2. Configuration resolver matrix for dev/test vs production
    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'development' }), false);
    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'test', FIREBASE_CHECK_REVOKED: '••••' }), false);
    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'test', FIREBASE_CHECK_REVOKED: 'true' }), true);
    assert.throws(
      () => resolveFirebaseCheckRevoked({ NODE_ENV: 'test', FIREBASE_CHECK_REVOKED: 'maybe' }),
      /Invalid FIREBASE_CHECK_REVOKED/i
    );

    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'production' }), true);
    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'production', FIREBASE_CHECK_REVOKED: '••••' }), true);
    assert.equal(resolveFirebaseCheckRevoked({ NODE_ENV: 'production', FIREBASE_CHECK_REVOKED: 'true' }), true);
    assert.throws(
      () => resolveFirebaseCheckRevoked({ NODE_ENV: 'production', FIREBASE_CHECK_REVOKED: 'false' }),
      /cannot be disabled in production/i
    );
    assert.throws(
      () => resolveFirebaseCheckRevoked({ NODE_ENV: 'production', FIREBASE_CHECK_REVOKED: 'invalid' }),
      /Invalid FIREBASE_CHECK_REVOKED/i
    );

    // 3. Verify checkRevoked runtime behavior across non-prod and prod + aud/iss checks
    const seenCheckRevoked: Array<boolean | undefined> = [];
    mutableAdminAuth.verifyIdToken = (async (_token: string, checkRevoked?: boolean) => {
      seenCheckRevoked.push(checkRevoked);
      return {
        uid: 'uid-task005',
        email: 'founder@example.com',
        email_verified: true,
        aud: 'favorable-emblem-zxq1s',
        iss: 'https://securetoken.google.com/favorable-emblem-zxq1s',
      } as Awaited<ReturnType<typeof originalVerify>>;
    }) as typeof adminAuth.verifyIdToken;

    const okDecoded = await verifyFirebaseIdToken('fake.header.sig');
    assert.equal(okDecoded.uid, 'uid-task005');
    assert.equal(seenCheckRevoked[0], false);

    process.env.FIREBASE_CHECK_REVOKED = 'true';
    await verifyFirebaseIdToken('fake.header.sig');
    assert.equal(seenCheckRevoked[1], true);

    delete process.env.FIREBASE_CHECK_REVOKED;
    process.env.NODE_ENV = 'production';
    await verifyFirebaseIdToken('fake.header.sig');
    assert.equal(seenCheckRevoked[2], true);

    // Production never silently falls back to unchecked verification if checkRevoked lookup fails
    let prodCalls = 0;
    mutableAdminAuth.verifyIdToken = (async (_token: string, checkRevoked?: boolean) => {
      prodCalls += 1;
      assert.equal(checkRevoked, true);
      throw new Error('Firebase ID token has been revoked.');
    }) as typeof adminAuth.verifyIdToken;
    await assert.rejects(() => verifyFirebaseIdToken('fake.header.sig'), /revoked/i);
    assert.equal(prodCalls, 1);

    process.env.NODE_ENV = 'test';

    mutableAdminAuth.verifyIdToken = (async () =>
      ({
        uid: 'uid-bad-aud',
        aud: 'wrong-project',
        iss: 'https://securetoken.google.com/favorable-emblem-zxq1s',
      }) as Awaited<ReturnType<typeof originalVerify>>) as typeof adminAuth.verifyIdToken;

    await assert.rejects(
      () => verifyFirebaseIdToken('fake.header.sig'),
      /audience mismatch/i
    );

    mutableAdminAuth.verifyIdToken = (async () =>
      ({
        uid: 'uid-bad-iss',
        aud: 'favorable-emblem-zxq1s',
        iss: 'https://securetoken.google.com/wrong-project',
      }) as Awaited<ReturnType<typeof originalVerify>>) as typeof adminAuth.verifyIdToken;

    await assert.rejects(
      () => verifyFirebaseIdToken('fake.header.sig'),
      /issuer mismatch/i
    );
  } finally {
    mutableAdminAuth.verifyIdToken = originalVerify;
    if (prevCheckRevoked === undefined) {
      delete process.env.FIREBASE_CHECK_REVOKED;
    } else {
      process.env.FIREBASE_CHECK_REVOKED = prevCheckRevoked;
    }
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
  }
});

test('Phase 2 HTTP hardening: production CSP defaults to enforce when CSP_MODE is unset, SameSite defaults to Lax, and /api/ops/maintenance fails closed', async () => {
  const trackedKeys = [
    'NODE_ENV',
    'CSP_MODE',
    'COOKIE_SAMESITE',
    'DEMO_MODE',
    'SESSION_SECRET',
    'RATE_LIMIT_HMAC_SECRET',
    'APP_URL',
    'STORAGE_PROVIDER',
    'S3_ENDPOINT',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'MAINTENANCE_WEBHOOK_TOKEN',
  ] as const;
  const saved: Record<string, string | undefined> = {};
  for (const k of trackedKeys) saved[k] = process.env[k];

  const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'norus-phase2-ops-'));
  tempDirs.push(tempStorageDir);

  async function withListeningApp(
    appPromise: ReturnType<typeof createApp>,
    fn: (baseUrl: string) => Promise<void>
  ) {
    const app = await appPromise;
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    try {
      await fn(baseUrl);
    } finally {
      await new Promise<void>((resolve) => {
        srv.closeAllConnections?.();
        srv.close(() => resolve());
      });
    }
  }

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CSP_MODE;
    delete process.env.COOKIE_SAMESITE;
    delete process.env.DEMO_MODE;
    delete process.env.MAINTENANCE_WEBHOOK_TOKEN;
    process.env.SESSION_SECRET = 'phase2-session-secret-0123456789abcdef0123456789abcdef';
    process.env.RATE_LIMIT_HMAC_SECRET = 'phase2-hmac-secret-fedcba9876543210fedcba9876543210';
    process.env.APP_URL = 'https://app.norus.in';
    process.env.STORAGE_PROVIDER = 's3';
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'norus-private';
    process.env.S3_ACCESS_KEY_ID = 'AKIAVALIDKEY123';
    process.env.S3_SECRET_ACCESS_KEY = 'valid-secret-key-abc';
    process.env.RESEND_API_KEY = 're_live_valid_test_key';
    process.env.EMAIL_FROM = 'NORUS QUOTEFLOW <noreply@norus.in>';

    const storageStub: ObjectStorageProvider = {
      mode: 's3',
      async putObject() {},
      async getObject() {
        return { buffer: Buffer.alloc(0), contentType: 'text/plain' };
      },
      async deleteObject() {},
      async createSignedDownloadUrl({ storageKey }) {
        return { url: `https://r2.example.com/${storageKey}`, expiresAt: new Date().toISOString() };
      },
      async checkReadiness() {
        return { ok: true };
      },
    };

    const emptySelectChain = {
      from: () => emptySelectChain,
      where: () => emptySelectChain,
      orderBy: () => emptySelectChain,
      limit: async () => [],
    };
    const dbStub = {
      select: () => emptySelectChain,
    };

    // 1. Missing CSP_MODE in production MUST enforce Content-Security-Policy (no Report-Only)
    // and /api/ops/maintenance must fail closed (404) when MAINTENANCE_WEBHOOK_TOKEN is unset.
    await withListeningApp(
      createApp({
        enableVite: false,
        db: dbStub as never,
        storageProvider: storageStub,
        rateLimitStore: new MemoryRateLimitStore(),
      }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.equal(res.status, 200);
        assert.ok(res.headers.get('content-security-policy'), 'Expected enforcing CSP by default in production');
        assert.equal(res.headers.get('content-security-policy-report-only'), null);

        const maintRes = await fetch(`${baseUrl}/api/ops/maintenance`, { method: 'POST' });
        assert.equal(maintRes.status, 404);
      }
    );

    // 2. Explicit CSP_MODE=report-only sends Report-Only (never enforcing CSP)
    process.env.CSP_MODE = 'report-only';
    await withListeningApp(
      createApp({
        enableVite: false,
        db: dbStub as never,
        storageProvider: storageStub,
        rateLimitStore: new MemoryRateLimitStore(),
      }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-security-policy'), null);
        assert.ok(res.headers.get('content-security-policy-report-only'));
      }
    );

    // 3. Explicit CSP_MODE=enforce + MAINTENANCE_WEBHOOK_TOKEN validates Bearer secret cleanly
    process.env.CSP_MODE = 'enforce';
    const maintSecret = 'cloud-scheduler-bearer-secret-0123456789abcdef';
    process.env.MAINTENANCE_WEBHOOK_TOKEN = maintSecret;
    await withListeningApp(
      createApp({
        enableVite: false,
        db: dbStub as never,
        storageProvider: storageStub,
        rateLimitStore: new MemoryRateLimitStore(),
      }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        assert.ok(res.headers.get('content-security-policy'));
        assert.equal(res.headers.get('content-security-policy-report-only'), null);

        const missingAuth = await fetch(`${baseUrl}/api/ops/maintenance`, { method: 'POST' });
        assert.equal(missingAuth.status, 401);

        const badAuth = await fetch(`${baseUrl}/api/ops/maintenance`, {
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-token' },
        });
        assert.equal(badAuth.status, 403);

        const okMaint = await fetch(`${baseUrl}/api/ops/maintenance`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${maintSecret}` },
        });
        assert.equal(okMaint.status, 200);
        const body = (await okMaint.json()) as { ok: boolean; summary: { errors: string[] } };
        assert.equal(body.ok, true);
        assert.deepEqual(body.summary.errors, []);
      }
    );

    // 4. Production cookies emit SameSite=Lax; Secure; HttpOnly when COOKIE_SAMESITE is unset,
    // while explicit COOKIE_SAMESITE=none emits SameSite=None; Secure over HTTPS
    const recordedHeaders: Array<{ name: string; val: unknown }> = [];
    const mockRes = {
      setHeader(name: string, val: unknown) {
        recordedHeaders.push({ name, val });
      },
    };
    const mockHttpsReq = { secure: true, headers: {} };

    delete process.env.COOKIE_SAMESITE;
    setAuthCookies(mockHttpsReq as never, mockRes as never, 'raw-tok', 'csrf-tok');
    const defaultCookies = recordedHeaders[0].val as string[];
    assert.ok(defaultCookies[0].includes('HttpOnly'));
    assert.ok(defaultCookies[0].includes('SameSite=Lax'));
    assert.ok(defaultCookies[0].includes('Secure'));
    assert.ok(defaultCookies[1].includes('SameSite=Lax'));
    assert.ok(defaultCookies[1].includes('Secure'));

    recordedHeaders.length = 0;
    process.env.COOKIE_SAMESITE = 'none';
    setAuthCookies(mockHttpsReq as never, mockRes as never, 'raw-tok', 'csrf-tok');
    const iframeCookies = recordedHeaders[0].val as string[];
    assert.ok(iframeCookies[0].includes('SameSite=None'));
    assert.ok(iframeCookies[0].includes('Secure'));

    // 5. Invalid/short MAINTENANCE_WEBHOOK_TOKEN fails closed in production, but disables safely in dev
    process.env.MAINTENANCE_WEBHOOK_TOKEN = 'short-dev-token';
    await assert.rejects(
      () =>
        createApp({
          enableVite: false,
          db: dbStub as never,
          storageProvider: storageStub,
          rateLimitStore: new MemoryRateLimitStore(),
        }),
      /MAINTENANCE_WEBHOOK_TOKEN/
    );

    process.env.NODE_ENV = 'development';
    await withListeningApp(
      createApp({
        enableVite: false,
        db: dbStub as never,
        storageProvider: storageStub,
        rateLimitStore: new MemoryRateLimitStore(),
      }),
      async (baseUrl) => {
        const maintRes = await fetch(`${baseUrl}/api/ops/maintenance`, { method: 'POST' });
        assert.equal(maintRes.status, 404);
      }
    );
  } finally {
    for (const k of trackedKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});
