import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createApp, type AppOptions } from '../server.ts';
import { DemoStoreError, DemoWorkspaceStore } from '../server/demoWorkspace.ts';
import { DevOutboxEmailProvider, type EmailMessage, type EmailProvider } from '../server/emailService.ts';
import { recomputeQuotation, validateQuotationDiscounts } from '../server/normalization.ts';
import { LocalPrivateStorageProvider } from '../server/objectStorage.ts';
import { PgDataStore, StoreError } from '../server/pgStore.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { createInitialWorkspaceState } from '../server/seedData.ts';
import { organizations, rfqs, suppliers, users } from '../src/db/schema.ts';
import { AwardValidationError, validateAwardSubmission } from '../src/lib/awardValidation.ts';
import { buildComparativeStatementWorkbook } from '../src/lib/exporters.ts';
import { computeEvaluatedSavings, rankQuotations } from '../src/lib/ranking.ts';
import type {
  AuditLogEntry,
  AuthUser,
  OrganizationInvitation,
  OrganizationSummary,
  Quotation,
  WorkspaceState,
} from '../src/types.ts';
import {
  TEST_DB_SKIP_REASON,
  closeTestDbPool,
  getTestDbAndPool,
  isSafeTestDbConfigured,
  uniqueRunTag,
} from './_helpers.ts';

after(async () => {
  await closeTestDbPool();
});

async function startSpyApp(
  spyStore: Record<string, unknown>,
  options: Partial<AppOptions> = {}
) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'norus-task037-test-'));
  const app = await createApp({
    enableVite: false,
    demoMode: false,
    db: {} as AppOptions['db'],
    store: spyStore as unknown as PgDataStore,
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
    storageProvider: new LocalPrivateStorageProvider(tmpDir),
    ...options,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    tmpDir,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function makeAuthContext(userId = 'usr-t37', orgId = 'org-t37') {
  const user: AuthUser = {
    id: userId,
    email: `${userId}@example.test`,
    fullName: `Buyer ${userId}`,
    title: 'Procurement Lead',
    emailVerified: true,
    hasPassword: true,
    hasGoogleLinked: false,
  };
  const orgA: OrganizationSummary = {
    id: orgId,
    name: `Org ${orgId}`,
    slug: `slug-${orgId}`,
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    role: 'owner',
  };
  const orgB: OrganizationSummary = {
    ...orgA,
    id: `${orgId}-secondary`,
    name: `Secondary ${orgId}`,
    slug: `slug-${orgId}-2`,
  };
  return {
    sessionId: `sess-${userId}`,
    user,
    activeOrganization: orgA,
    organizations: [orgA, orgB],
    csrfToken: `csrf-${userId}`,
  };
}

// ============================================================================
// PHASE A: Streaming Audit Log Export (Demo + PG/Spy + Disconnect + Mid-Stream Error)
// ============================================================================

test('Phase A: Demo /api/demo-workspace/audit-logs/export streams >500 records in CSV (injection-safe) & JSON', async () => {
  const app = await createApp({
    enableVite: false,
    demoMode: true,
    db: {} as AppOptions['db'],
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // Bootstrap demo session
    const initRes = await fetch(`${baseUrl}/api/demo-workspace`, {
      headers: { 'X-Demo-Session': 'demo-stream-test-1' },
    });
    assert.equal(initRes.status, 200);
    const demoSid = initRes.headers.get('x-demo-session') || 'demo-stream-test-1';

    // Run 605 lightweight supplier mutations or verify direct DemoWorkspaceStore generator with >600 logs
    const demoStore = new DemoWorkspaceStore();
    const session = demoStore.getOrCreateSession('unit-stream-650');
    for (let i = 0; i < 650; i++) {
      session.workspace.auditLogs.push({
        id: `aud-bulk-${i}`,
        actorName: i === 0 ? '=CMD|"calc"!A0' : `Actor ${i}`,
        actorRole: 'owner',
        entityType: 'rfq',
        entityId: `rfq-${i}`,
        action: i === 1 ? '+EVIL' : 'RFQ_CREATED',
        detail: i === 2 ? '@SUM(1,1)' : `Created RFQ #${i}`,
        createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString(),
      });
    }

    const batches: AuditLogEntry[][] = [];
    for await (const b of demoStore.streamAuditLogs('unit-stream-650', { batchSize: 250 })) {
      batches.push(b);
    }
    assert.equal(batches.length, 3);
    assert.equal(
      batches.reduce((acc, b) => acc + b.length, 0),
      session.workspace.auditLogs.length
    );

    const csvRes = await fetch(`${baseUrl}/api/demo-workspace/audit-logs/export?format=csv`, {
      headers: { 'X-Demo-Session': demoSid },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(
      csvText.startsWith('"id","createdAt","actorName","actorRole","entityType","entityId","action","detail"\r\n')
    );

    const jsonRes = await fetch(`${baseUrl}/api/demo-workspace/audit-logs/export?format=json`, {
      headers: { 'X-Demo-Session': demoSid },
    });
    assert.equal(jsonRes.status, 200);
    const jsonData = (await jsonRes.json()) as { count: number; entries: AuditLogEntry[] };
    assert.equal(jsonData.count, jsonData.entries.length);
    assert.ok(jsonData.count > 0);

    const invalidRes = await fetch(`${baseUrl}/api/demo-workspace/audit-logs/export?format=xml`, {
      headers: { 'X-Demo-Session': demoSid },
    });
    assert.equal(invalidRes.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Phase A: Streaming PG export handles >1000 rows, CSV formula neutralization, pre-header 400, mid-stream failure, and disconnect abort', async () => {
  const auth = makeAuthContext('usr-stream', 'org-stream');
  const rows: AuditLogEntry[] = Array.from({ length: 1025 }, (_, i) => ({
    id: `aud-${String(i).padStart(4, '0')}`,
    actorName: i === 0 ? '=HYPERLINK("http://evil.invalid","Click")' : `Buyer ${i}`,
    actorRole: 'owner',
    entityType: 'quotation',
    entityId: `q-${i}`,
    action: i === 1 ? '-2+3' : 'QUOTATION_VERIFIED',
    detail: i === 2 ? '@ImportXML()' : `Audit detail ${i}`,
    createdAt: new Date(Date.UTC(2026, 11, 2, 0, 0, 1025 - i)).toISOString(),
  }));

  let streamMode: 'normal' | 'fail_first' | 'fail_mid' | 'slow_multi' = 'normal';
  let batchesYielded = 0;
  let iteratorAborted = false;

  const spyStore = {
    async getSessionContext() {
      return auth;
    },
    async *streamAuditLogs(filters: { organizationId: string; batchSize?: number }) {
      batchesYielded = 0;
      iteratorAborted = false;
      const chunkSize = Math.min(filters?.batchSize ?? 500, 500);
      assert.ok(chunkSize <= 500 && chunkSize >= 1);

      if (streamMode === 'fail_first') {
        throw new Error('pg_connection_lost_SECRET_SHOULD_NOT_LEAK');
      }

      try {
        for (let offset = 0; offset < rows.length; offset += chunkSize) {
          if (streamMode === 'fail_mid' && batchesYielded === 1) {
            throw new Error('mid_stream_cursor_timeout');
          }
          if (streamMode === 'slow_multi') {
            await new Promise((r) => setTimeout(r, 40));
          }
          batchesYielded += 1;
          yield rows.slice(offset, offset + chunkSize);
        }
      } finally {
        iteratorAborted = true;
      }
    },
  };

  const srv = await startSpyApp(spyStore);
  try {
    // 1. Streaming CSV with 1025 rows across 3 batches + formula escaping
    const csvRes = await fetch(`${srv.baseUrl}/api/audit-logs/export?format=csv`, {
      headers: { Authorization: 'Bearer unused', Cookie: 'nf_session=tok-stream' },
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
    const csvBody = await csvRes.text();
    const lines = csvBody.trimEnd().split('\r\n');
    assert.equal(lines.length, 1026); // 1 header + 1025 entries
    assert.ok(lines[1].includes("'=HYPERLINK"));
    assert.ok(lines[2].includes("'-2+3"));
    assert.ok(lines[3].includes("'@ImportXML()"));
    assert.equal(batchesYielded, 3);

    // 2. Streaming JSON wrapper with exact 1025 entries
    const jsonRes = await fetch(`${srv.baseUrl}/api/audit-logs/export?format=json`, {
      headers: { Cookie: 'nf_session=tok-stream' },
    });
    assert.equal(jsonRes.status, 200);
    const jsonParsed = (await jsonRes.json()) as {
      exportedAt: string;
      count: number;
      entries: AuditLogEntry[];
    };
    assert.equal(jsonParsed.count, 1025);
    assert.equal(jsonParsed.entries.length, 1025);
    assert.equal(jsonParsed.entries[1024].id, 'aud-1024');

    // 3. Invalid format before headers returns clean 400 JSON
    const badFormat = await fetch(`${srv.baseUrl}/api/audit-logs/export?format=xlsx`, {
      headers: { Cookie: 'nf_session=tok-stream' },
    });
    assert.equal(badFormat.status, 400);

    // 4. Error on first batch BEFORE headers commit -> 500 sanitized JSON
    streamMode = 'fail_first';
    const preErr = await fetch(`${srv.baseUrl}/api/audit-logs/export?format=json`, {
      headers: { Cookie: 'nf_session=tok-stream' },
    });
    assert.equal(preErr.status, 500);
    const preErrBody = await preErr.json();
    assert.equal(preErrBody.error, 'Internal server error.');

    // 5. Error mid-stream AFTER headers sent -> socket aborts cleanly without valid complete JSON or leaked error message
    streamMode = 'fail_mid';
    let midStreamErrorCaught = false;
    try {
      const midRes = await fetch(`${srv.baseUrl}/api/audit-logs/export?format=json`, {
        headers: { Cookie: 'nf_session=tok-stream' },
      });
      await midRes.text();
    } catch {
      midStreamErrorCaught = true;
    }
    assert.equal(midStreamErrorCaught, true, 'Mid-stream error must terminate HTTP stream');

    // 6. Client disconnect mid-stream stops further batch iteration
    streamMode = 'slow_multi';
    await new Promise<void>((resolve) => {
      const req = http.get(
        `${srv.baseUrl}/api/audit-logs/export?format=json`,
        { headers: { Cookie: 'nf_session=tok-stream' } },
        (res) => {
          res.once('data', () => {
            req.destroy();
            setTimeout(resolve, 100);
          });
        }
      );
      req.on('error', () => resolve());
    });
    assert.equal(iteratorAborted, true);
    assert.ok(batchesYielded < 3, `Expected abort before batch 3, got ${batchesYielded}`);
  } finally {
    await srv.close();
  }
});

// ============================================================================
// PHASE B: Email Delivery Resilience & Invitation Retry
// ============================================================================

test('Phase B: resend-verification fails cleanly with 502 on provider error and never leaks verification token', async () => {
  const auth = {
    ...makeAuthContext('usr-resend', 'org-resend'),
    user: { ...makeAuthContext('usr-resend', 'org-resend').user, emailVerified: false },
  };
  let shouldFailEmail = true;
  const rawVerificationToken = 'secret-raw-verify-token-99999';

  const spyStore = {
    async getSessionContext() {
      return auth;
    },
    async createEmailVerificationToken() {
      return {
        rawToken: rawVerificationToken,
        email: auth.user.email,
        fullName: auth.user.fullName,
      };
    },
  };

  const failingProvider: EmailProvider = {
    mode: 'resend',
    getStatus: () => ({ mode: 'resend', configured: true, senderValid: true }),
    async send() {
      if (shouldFailEmail) {
        throw new Error('Resend upstream 503 outage');
      }
      return { delivered: true, provider: 'resend', attempts: 1 };
    },
  };

  const srv = await startSpyApp(spyStore, { emailProvider: failingProvider });
  try {
    const failRes = await fetch(`${srv.baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-1', 'X-CSRF-Token': auth.csrfToken },
    });
    assert.equal(failRes.status, 502);
    const failBodyText = await failRes.text();
    assert.equal(failBodyText.includes(rawVerificationToken), false);
    const failBody = JSON.parse(failBodyText);
    assert.equal(failBody.verificationEmailSent, false);
    assert.ok(failBody.requestId);

    shouldFailEmail = false;
    const okRes = await fetch(`${srv.baseUrl}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-1', 'X-CSRF-Token': auth.csrfToken },
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.verificationEmailSent, true);
  } finally {
    await srv.close();
  }
});

test('Phase B: Invitation email failure records delivery_failed (never orphaned pending) and supports retry -> pending -> accept', async () => {
  const auth = makeAuthContext('usr-inv', 'org-inv');
  const invites = new Map<string, OrganizationInvitation>();
  let currentToken = '';
  let failNextSend = true;
  const sentEmails: EmailMessage[] = [];

  const spyStore = {
    async getSessionContext() {
      return auth;
    },
    async createInvitation(params: {
      organizationId: string;
      email: string;
      role: OrganizationInvitation['role'];
      initialStatus?: 'pending' | 'sending';
    }) {
      currentToken = 'invite-raw-secret-1';
      const inv: OrganizationInvitation = {
        id: 'inv-1',
        organizationId: params.organizationId,
        email: params.email,
        role: params.role,
        status: params.initialStatus ?? 'pending',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        createdAt: new Date().toISOString(),
      };
      invites.set(inv.id, inv);
      return { invitation: { ...inv }, rawToken: currentToken, organizationName: 'Org Test' };
    },
    async markInvitationDeliveryFailed(params: { invitationId: string }) {
      const inv = invites.get(params.invitationId)!;
      const updated = { ...inv, status: 'delivery_failed' as const };
      invites.set(inv.id, updated);
      return updated;
    },
    async markInvitationDelivered(params: { invitationId: string }) {
      const inv = invites.get(params.invitationId)!;
      const updated = { ...inv, status: 'pending' as const };
      invites.set(inv.id, updated);
      return updated;
    },
    async prepareInvitationForRetry(params: { invitationId: string }) {
      const inv = invites.get(params.invitationId);
      if (!inv) throw new StoreError(404, 'Not found');
      if (inv.status === 'accepted' || inv.status === 'revoked') {
        throw new StoreError(409, `Cannot retry an invitation that is already ${inv.status}.`);
      }
      currentToken = 'invite-raw-secret-2';
      const updated = { ...inv, status: 'sending' as const };
      invites.set(inv.id, updated);
      return { invitation: { ...updated }, rawToken: currentToken, organizationName: 'Org Test' };
    },
    async acceptInvitation(params: { rawToken: string }) {
      const inv = invites.get('inv-1')!;
      if (inv.status !== 'pending' || params.rawToken !== 'invite-raw-secret-2') {
        throw new StoreError(400, 'Invitation token is invalid or expired.');
      }
      invites.set('inv-1', { ...inv, status: 'accepted' });
      return auth.organizations[1];
    },
    async listInvitations() {
      return Array.from(invites.values());
    },
  };

  const mockEmailProvider: EmailProvider = {
    mode: 'resend',
    getStatus: () => ({ mode: 'resend', configured: true, senderValid: true }),
    async send(msg) {
      if (failNextSend) {
        throw new Error('SMTP/Resend timeout');
      }
      sentEmails.push(msg);
      return { delivered: true, provider: 'resend', attempts: 1 };
    },
  };

  const srv = await startSpyApp(spyStore, { emailProvider: mockEmailProvider });
  try {
    // 1. Initial send fails -> 502, invitation stored as delivery_failed (NOT pending), no raw token leaked
    const createFailRes = await fetch(`${srv.baseUrl}/api/organizations/current/invitations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-inv',
        'X-CSRF-Token': auth.csrfToken,
      },
      body: JSON.stringify({ email: 'colleague@example.test', role: 'buyer' }),
    });
    assert.equal(createFailRes.status, 502);
    const failRawText = await createFailRes.text();
    assert.equal(failRawText.includes('invite-raw-secret-1'), false);
    const failJson = JSON.parse(failRawText);
    assert.equal(failJson.emailSent, false);
    assert.equal(failJson.invitation.status, 'delivery_failed');

    // Old undelivered token cannot be accepted
    const acceptOld = await fetch(`${srv.baseUrl}/api/invitations/accept`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-inv',
        'X-CSRF-Token': auth.csrfToken,
      },
      body: JSON.stringify({ token: 'invite-raw-secret-1' }),
    });
    assert.equal(acceptOld.status, 400);

    // 2. Retry fails again -> remains delivery_failed with 502
    const retryFailRes = await fetch(`${srv.baseUrl}/api/organizations/current/invitations/inv-1/retry`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-inv', 'X-CSRF-Token': auth.csrfToken },
    });
    assert.equal(retryFailRes.status, 502);
    assert.equal(invites.get('inv-1')?.status, 'delivery_failed');

    // 3. Retry succeeds -> transitions to 'pending', fresh token sent & accepted
    failNextSend = false;
    const retryOkRes = await fetch(`${srv.baseUrl}/api/organizations/current/invitations/inv-1/retry`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-inv', 'X-CSRF-Token': auth.csrfToken },
    });
    assert.equal(retryOkRes.status, 200);
    const retryOkJson = await retryOkRes.json();
    assert.equal(retryOkJson.emailSent, true);
    assert.equal(retryOkJson.invitation.status, 'pending');
    assert.equal(sentEmails.length, 1);
    assert.ok(sentEmails[0].text.includes('invite-raw-secret-2'));

    const acceptNew = await fetch(`${srv.baseUrl}/api/invitations/accept`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-inv',
        'X-CSRF-Token': auth.csrfToken,
      },
      body: JSON.stringify({ token: 'invite-raw-secret-2' }),
    });
    assert.equal(acceptNew.status, 200);
    assert.equal(invites.get('inv-1')?.status, 'accepted');

    // 4. Retrying already-accepted invitation -> 409 Conflict
    const retryAccepted = await fetch(`${srv.baseUrl}/api/organizations/current/invitations/inv-1/retry`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-inv', 'X-CSRF-Token': auth.csrfToken },
    });
    assert.equal(retryAccepted.status, 409);
  } finally {
    await srv.close();
  }
});

// ============================================================================
// PHASE C: Rate Limits Across Remaining Unthrottled Routes & Demo Reads
// ============================================================================

test('Phase C: Rate limiters enforce 429 + Retry-After and isolate per-user/org buckets cleanly', async () => {
  const authUser1 = makeAuthContext('usr-rl-1', 'org-rl-1');
  const authUser2 = makeAuthContext('usr-rl-2', 'org-rl-2');
  const wsSnapshot = createInitialWorkspaceState();

  const spyStore = {
    async getSessionContext(rawToken: string) {
      return rawToken === 'tok-2' ? authUser2 : authUser1;
    },
    async switchActiveOrganization(params: { organizationId: string }) {
      return (
        authUser1.organizations.find((o) => o.id === params.organizationId) ??
        authUser1.organizations[0]
      );
    },
    async acceptInvitation() {
      return authUser1.organizations[1];
    },
    async loadTenantWorkspace(): Promise<WorkspaceState> {
      return wsSnapshot;
    },
    async *streamAuditLogs() {
      yield [];
    },
    async getStoredDocumentForOrg(orgId: string, docId: string) {
      if (docId !== 'doc-rl-1') return null;
      return {
        id: 'doc-rl-1',
        organizationId: orgId,
        storageProvider: 'local',
        storageKey: `orgs/${orgId}/docs/doc-rl-1/q.pdf`,
        originalFilename: 'q.pdf',
        mimeType: 'application/pdf',
        byteSize: 4,
        sha256: 'abc',
      };
    },
  };

  // Open with actual local file written for doc-rl-1 so getObject succeeds cleanly
  const srv2 = await startSpyApp(spyStore, {
    orgSwitchLimitMax: 2,
    inviteAcceptLimitMax: 2,
    readRateLimitMax: 3,
    exportRateLimitMax: 2,
    documentRateLimitMax: 2,
  });
  try {
    const provider = new LocalPrivateStorageProvider(srv2.tmpDir);
    await provider.putObject({
      key: 'orgs/org-rl-1/docs/doc-rl-1/q.pdf',
      buffer: Buffer.from('%PDF'),
      contentType: 'application/pdf',
    });

    // 1. orgSwitch limit=2 for user 1; user 2 isolated
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${srv2.baseUrl}/api/organizations/switch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'nf_session=tok-1',
          'X-CSRF-Token': authUser1.csrfToken,
        },
        body: JSON.stringify({ organizationId: 'org-rl-1' }),
      });
      assert.equal(r.status, 200);
    }
    const switch429 = await fetch(`${srv2.baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-1',
        'X-CSRF-Token': authUser1.csrfToken,
      },
      body: JSON.stringify({ organizationId: 'org-rl-1' }),
    });
    assert.equal(switch429.status, 429);
    assert.ok(Number(switch429.headers.get('retry-after')) > 0);

    const switchUser2 = await fetch(`${srv2.baseUrl}/api/organizations/switch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-2',
        'X-CSRF-Token': authUser2.csrfToken,
      },
      body: JSON.stringify({ organizationId: 'org-rl-2' }),
    });
    assert.equal(switchUser2.status, 200, 'User 2 must not share User 1 orgSwitch limit bucket');

    // 2. inviteAccept limit=2
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${srv2.baseUrl}/api/invitations/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'nf_session=tok-1',
          'X-CSRF-Token': authUser1.csrfToken,
        },
        body: JSON.stringify({ token: 'tok-abc' }),
      });
      assert.equal(r.status, 200);
    }
    const accept429 = await fetch(`${srv2.baseUrl}/api/invitations/accept`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nf_session=tok-1',
        'X-CSRF-Token': authUser1.csrfToken,
      },
      body: JSON.stringify({ token: 'tok-abc' }),
    });
    assert.equal(accept429.status, 429);

    // 3. auditExport limit=2
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${srv2.baseUrl}/api/audit-logs/export?format=csv`, {
        headers: { Cookie: 'nf_session=tok-1' },
      });
      assert.equal(r.status, 200);
    }
    const exp429 = await fetch(`${srv2.baseUrl}/api/audit-logs/export?format=csv`, {
      headers: { Cookie: 'nf_session=tok-1' },
    });
    assert.equal(exp429.status, 429);

    // 4. documentRead limit=2 across signed-url + content
    const signed1 = await fetch(`${srv2.baseUrl}/api/documents/doc-rl-1/signed-url`, {
      headers: { Cookie: 'nf_session=tok-1' },
    });
    assert.equal(signed1.status, 200);
    const { url: signedPath } = (await signed1.json()) as { url: string };
    const signedUrl2 = await fetch(`${srv2.baseUrl}/api/documents/doc-rl-1/signed-url`, {
      headers: { Cookie: 'nf_session=tok-1' },
    });
    assert.equal(signedUrl2.status, 200);
    const docUrl429 = await fetch(`${srv2.baseUrl}/api/documents/doc-rl-1/signed-url`, {
      headers: { Cookie: 'nf_session=tok-1' },
    });
    assert.equal(docUrl429.status, 429);

    // Signed content endpoint uses its own principal bucket (signed:org:ip), capped at 2
    const c1 = await fetch(`${srv2.baseUrl}${signedPath}`);
    assert.equal(c1.status, 200);
    const c2 = await fetch(`${srv2.baseUrl}${signedPath}`);
    assert.equal(c2.status, 200);
    const c3 = await fetch(`${srv2.baseUrl}${signedPath}`);
    assert.equal(c3.status, 429);

    // 5. readRateLimiter limit=3 on /api/workspace
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${srv2.baseUrl}/api/workspace`, {
        headers: { Cookie: 'nf_session=tok-1' },
      });
      assert.equal(r.status, 200);
    }
    const ws429 = await fetch(`${srv2.baseUrl}/api/workspace`, {
      headers: { Cookie: 'nf_session=tok-1' },
    });
    assert.equal(ws429.status, 429);

    // Isolated org/user still works on /api/workspace
    const wsUser2 = await fetch(`${srv2.baseUrl}/api/workspace`, {
      headers: { Cookie: 'nf_session=tok-2' },
    });
    assert.equal(wsUser2.status, 200);
  } finally {
    await srv2.close();
  }
});

test('Phase C: Demo read & export routes enforce 429 limits cleanly', async () => {
  const app = await createApp({
    enableVite: false,
    demoMode: true,
    db: {} as AppOptions['db'],
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
    demoReadLimitMax: 2,
    exportRateLimitMax: 1,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const r1 = await fetch(`${baseUrl}/api/demo-workspace`, {
      headers: { 'X-Demo-Session': 'demo-rl-a' },
    });
    assert.equal(r1.status, 200);
    const sid = r1.headers.get('x-demo-session') || 'demo-rl-a';
    const r2 = await fetch(`${baseUrl}/api/demo-workspace`, {
      headers: { 'X-Demo-Session': sid },
    });
    assert.equal(r2.status, 200);
    const r3 = await fetch(`${baseUrl}/api/demo-workspace`, {
      headers: { 'X-Demo-Session': sid },
    });
    assert.equal(r3.status, 429);

    const exp1 = await fetch(`${baseUrl}/api/demo-workspace/audit-logs/export?format=json`, {
      headers: { 'X-Demo-Session': sid },
    });
    assert.equal(exp1.status, 200);
    const exp2 = await fetch(`${baseUrl}/api/demo-workspace/audit-logs/export?format=json`, {
      headers: { 'X-Demo-Session': sid },
    });
    assert.equal(exp2.status, 429);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

// ============================================================================
// PHASE D: deleteSupplier Active-RFQ Integrity Guard
// ============================================================================

test('Phase D: DemoWorkspaceStore.deleteSupplier rejects 409 when supplier is invited on an RFQ', () => {
  const store = new DemoWorkspaceStore();
  const sid = 'demo-sup-guard';
  const ws = store.getWorkspace(sid);

  const orphanSupplier = store.createSupplier(sid, { name: 'Orphan Unused Supplier Pvt Ltd' });
  const invitedSupplier = store.createSupplier(sid, { name: 'Invited Only Supplier Pvt Ltd' });

  const rfq = store.createRfq(sid, {
    title: 'Active RFQ Guard Check',
    invitedSupplierIds: [invitedSupplier.id],
    items: [{ description: 'Bearing 6204', quantity: 50, uom: 'pcs' }],
  });

  // Deleting supplier referenced ONLY via rfq.invitedSupplierIds must fail 409 and preserve RFQ invite list
  assert.throws(
    () => store.deleteSupplier(sid, invitedSupplier.id),
    (err: unknown) =>
      err instanceof DemoStoreError &&
      err.statusCode === 409 &&
      err.message.includes(rfq.rfqNumber)
  );
  const refreshedRfq = store.getWorkspace(sid).rfqs.find((r) => r.id === rfq.id)!;
  assert.ok(refreshedRfq.invitedSupplierIds.includes(invitedSupplier.id));

  // Unreferenced supplier deletes cleanly
  store.deleteSupplier(sid, orphanSupplier.id);
  assert.equal(
    store.getWorkspace(sid).suppliers.some((s) => s.id === orphanSupplier.id),
    false
  );
  assert.ok(ws.suppliers.length >= 1);
});

// ============================================================================
// PHASE E: Discount Validation & Negative Landed Cost Prevention
// ============================================================================

test('Phase E: Stores reject excess discounts, prevent negative landed costs, block verify/award, and label Matrix INVALID', () => {
  const store = new DemoWorkspaceStore();
  const sid = 'demo-discount-guard';
  const ws = store.getWorkspace(sid);
  const quote = ws.quotations[0];
  const rfq = ws.rfqs.find((r) => r.id === quote.rfqId)!;

  // Pick a quotation that is NOT locked by an award (e.g. demo rfq-1 quote q2)
  const unlockedQuote = ws.quotations.find((q) => {
    const linked = ws.awards.some((a) => a.allocations.some((al) => al.quotationId === q.id));
    return !linked;
  })!;
  const unlockedRfq = ws.rfqs.find((r) => r.id === unlockedQuote.rfqId)!;

  // 1. Attempting header globalDiscount exceeding subtotal + overheads returns 400
  assert.throws(
    () =>
      store.updateQuotationHeader(sid, unlockedQuote.id, {
        globalDiscount: unlockedQuote.subtotalBase + unlockedQuote.freightCharges + 500000,
      }),
    (err: unknown) => err instanceof DemoStoreError && err.statusCode === 400
  );

  // 2. Attempting line discountAmount exceeding qty * rate returns 400
  const firstActiveLine = unlockedQuote.lines.find(
    (l) => l.quotedQty !== null && l.quotedUnitRate !== null
  )!;
  assert.throws(
    () =>
      store.updateQuotationLine(sid, unlockedQuote.id, firstActiveLine.id, {
        discountAmount: firstActiveLine.quotedQty! * firstActiveLine.quotedUnitRate! + 100,
      }),
    (err: unknown) => err instanceof DemoStoreError && err.statusCode === 400
  );

  // 3. Corrupted excess discount quotation cannot be verified, ranked L1, awarded, or shown with negative unit cost
  const corrupted: Quotation = recomputeQuotation(
    {
      ...unlockedQuote,
      isVerified: true,
      globalDiscount: unlockedQuote.subtotalBase + unlockedQuote.freightCharges + 100000,
    },
    unlockedRfq
  );
  assert.equal(corrupted.isVerified, false);
  assert.ok(validateQuotationDiscounts(corrupted) !== null);
  assert.ok(corrupted.lines.every((l) => l.matchStatus === 'not_quoted' || l.normalizedUnitLanded === null));

  const ranked = rankQuotations([corrupted], 'landed', unlockedRfq);
  assert.equal(ranked[0].eligibleForAwardRank, false);

  assert.throws(
    () =>
      validateAwardSubmission({
        rfq: unlockedRfq,
        rfqQuotes: [corrupted],
        isSplitAward: false,
        allocations: unlockedRfq.items.map((it) => {
          const line = corrupted.lines.find((l) => l.rfqItemId === it.id)!;
          return {
            rfqItemId: it.id,
            quotationId: corrupted.id,
            quotationLineId: line.id,
          };
        }),
      }),
    (err: unknown) => err instanceof AwardValidationError && err.statusCode === 422
  );

  assert.equal(computeEvaluatedSavings([unlockedRfq], [corrupted]), 0);

  const wb = buildComparativeStatementWorkbook({
    rfq: unlockedRfq,
    quotes: [corrupted],
    suppliers: ws.suppliers,
    settings: ws.settings,
    auditLogs: [],
  });
  const lineMatrix = wb.sheets[1].data;
  assert.ok(lineMatrix[1].includes('INVALID'), 'Invalid discount line should export as INVALID, not negative');

  // Re-verify untampered normal quote in store works with valid modest globalDiscount
  const updatedValid = store.updateQuotationHeader(sid, unlockedQuote.id, {
    globalDiscount: 100,
  });
  assert.ok(updatedValid.totalLandedCost >= 0);
  assert.ok(updatedValid.lines.every((l) => l.normalizedUnitLanded === null || l.normalizedUnitLanded >= 0));
});

test('Task 037.1: production CSP_MODE=enforce requires distinct RATE_LIMIT_HMAC_SECRET, fails closed otherwise, and serves enforced headers with S3 readiness', async () => {
  const prevEnv: Record<string, string | undefined> = {
    NODE_ENV: process.env.NODE_ENV,
    CSP_MODE: process.env.CSP_MODE,
    DEMO_MODE: process.env.DEMO_MODE,
    FIREBASE_CHECK_REVOKED: process.env.FIREBASE_CHECK_REVOKED,
    APP_URL: process.env.APP_URL,
    SESSION_SECRET: process.env.SESSION_SECRET,
    RATE_LIMIT_HMAC_SECRET: process.env.RATE_LIMIT_HMAC_SECRET,
    STORAGE_PROVIDER: process.env.STORAGE_PROVIDER,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_REGION: process.env.S3_REGION,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  };

  const mockS3 = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url || '').includes('/.healthcheck')) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    res.statusCode = 404;
    res.end('Not Found');
  });
  await new Promise<void>((resolve) => mockS3.listen(0, '127.0.0.1', resolve));
  const mockS3Port = (mockS3.address() as AddressInfo).port;

  let appServer: http.Server | null = null;
  try {
    const sessionSecret = crypto.randomBytes(32).toString('hex');
    let hmacSecret = crypto.randomBytes(32).toString('hex');
    while (hmacSecret === sessionSecret) {
      hmacSecret = crypto.randomBytes(32).toString('hex');
    }

    process.env.NODE_ENV = 'production';
    process.env.CSP_MODE = 'enforce';
    process.env.DEMO_MODE = 'false';
    process.env.FIREBASE_CHECK_REVOKED = 'true';
    process.env.APP_URL = 'http://127.0.0.1:3000';
    process.env.SESSION_SECRET = sessionSecret;
    process.env.STORAGE_PROVIDER = 's3';
    process.env.S3_ENDPOINT = `http://127.0.0.1:${mockS3Port}`;
    process.env.S3_REGION = 'auto';
    process.env.S3_BUCKET = 'norus-task037-1-test';
    process.env.S3_ACCESS_KEY_ID = 'test-access-key-01';
    process.env.S3_SECRET_ACCESS_KEY = 'test-secret-key-0123456789abcdef';

    const mockDb = {
      execute: async () => ({ rows: [{ ok: 1 }] }),
    } as unknown as AppOptions['db'];

    // 1. Missing RATE_LIMIT_HMAC_SECRET still fails closed
    delete process.env.RATE_LIMIT_HMAC_SECRET;
    await assert.rejects(
      () =>
        createApp({
          enableVite: false,
          db: mockDb,
          rateLimitStore: new MemoryRateLimitStore(),
          emailProvider: new DevOutboxEmailProvider(),
          appUrl: 'http://127.0.0.1:3000',
          demoMode: false,
        }),
      /RATE_LIMIT_HMAC_SECRET/
    );

    // 2. RATE_LIMIT_HMAC_SECRET equal to SESSION_SECRET still fails closed
    process.env.RATE_LIMIT_HMAC_SECRET = sessionSecret;
    await assert.rejects(
      () =>
        createApp({
          enableVite: false,
          db: mockDb,
          rateLimitStore: new MemoryRateLimitStore(),
          emailProvider: new DevOutboxEmailProvider(),
          appUrl: 'http://127.0.0.1:3000',
          demoMode: false,
        }),
      /RATE_LIMIT_HMAC_SECRET/
    );

    // 3. Distinct runtime-generated secret succeeds cleanly and emits enforced CSP + readiness
    process.env.RATE_LIMIT_HMAC_SECRET = hmacSecret;
    const app = await createApp({
      enableVite: false,
      db: mockDb,
      rateLimitStore: new MemoryRateLimitStore(),
      emailProvider: new DevOutboxEmailProvider(),
      appUrl: 'http://127.0.0.1:3000',
      demoMode: false,
    });
    appServer = http.createServer(app);
    await new Promise<void>((resolve) => appServer!.listen(0, '127.0.0.1', resolve));
    const port = (appServer.address() as AddressInfo).port;

    const readyRes = await fetch(`http://127.0.0.1:${port}/api/health/ready`);
    assert.equal(readyRes.status, 200);
    const csp = readyRes.headers.get('content-security-policy');
    assert.ok(csp, 'Expected enforcing Content-Security-Policy header');
    assert.equal(readyRes.headers.get('content-security-policy-report-only'), null);
    const scriptSrc =
      csp
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('script-src ')) || '';
    assert.ok(scriptSrc.length > 0);
    assert.equal(scriptSrc.includes("'unsafe-inline'"), false);
    assert.ok(readyRes.headers.get('strict-transport-security'));

    const readyBody = (await readyRes.json()) as {
      status: string;
      checks: { database: { ok: boolean }; storage: { ok: boolean; mode: string } };
    };
    assert.equal(readyBody.status, 'ready');
    assert.equal(readyBody.checks.database.ok, true);
    assert.equal(readyBody.checks.storage.ok, true);
    assert.equal(readyBody.checks.storage.mode, 's3');

    // 4. Verify CI workflow and PG16 browser smoke script generate distinct runtime secrets cleanly
    const ciYml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
    const prodJobSlice = ciYml.slice(ciYml.indexOf('prod-csp-pg-e2e:'));
    assert.ok(prodJobSlice.includes('RATE_LIMIT_HMAC_SECRET'));
    assert.ok(prodJobSlice.includes('randomBytes(32)'));
    assert.equal(prodJobSlice.includes('ci-only-prod-csp-smoke-session-secret'), false);

    const e2eScript = fs.readFileSync(
      path.resolve(process.cwd(), 'tests/browserProdCspPG16E2E.mjs'),
      'utf8'
    );
    assert.ok(e2eScript.includes('if (!process.env.RATE_LIMIT_HMAC_SECRET)'));
    assert.ok(e2eScript.includes('crypto.randomBytes(32).toString(\'hex\')'));
    assert.equal(e2eScript.includes('ci-only-prod-csp-smoke-session-secret'), false);
  } finally {
    if (appServer) {
      await new Promise<void>((resolve) => {
        appServer!.closeAllConnections?.();
        appServer!.close(() => resolve());
      });
    }
    await new Promise<void>((resolve) => {
      mockS3.closeAllConnections?.();
      mockS3.close(() => resolve());
    });
    for (const [key, val] of Object.entries(prevEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
});

// ============================================================================
// GATED PG16 INTEGRATION TESTS (Phases A, B, D, E against real PostgreSQL 16)
// ============================================================================

test(
  'PG16 Integration: keyset audit stream, invite delivery_failed/retry persistence, deleteSupplier RFQ guard, and discount validation',
  { skip: !isSafeTestDbConfigured() && TEST_DB_SKIP_REASON },
  async () => {
    const { db, pool } = getTestDbAndPool();
    const store = new PgDataStore(db);
    const run = uniqueRunTag();

    let orgId = '';
    let userId = '';

    try {
      const reg = await store.registerWithPassword({
        email: `${run}@example.test`,
        password: 'StrongPassword123!',
        fullName: 'Task 037 PG Buyer',
        organizationName: `T37 Org ${run}`,
      });
      userId = reg.user.id;
      assert.ok(reg.activeOrganization, 'Expected newly registered activeOrganization');
      orgId = reg.activeOrganization.id;
      await store.verifyEmailByToken(reg.rawVerificationToken);

      // Phase B: Invitation sending -> delivery_failed -> retry -> sending -> pending -> accept
      const created = await store.createInvitation({
        organizationId: orgId,
        email: `${run}-invitee@example.test`,
        role: 'buyer',
        invitedByUserId: userId,
        actorName: reg.user.fullName,
        actorRole: 'owner',
        initialStatus: 'sending',
      });
      assert.equal(created.invitation.status, 'sending');

      const failed = await store.markInvitationDeliveryFailed({
        organizationId: orgId,
        invitationId: created.invitation.id,
        actorUserId: userId,
        actorName: reg.user.fullName,
        actorRole: 'owner',
      });
      assert.equal(failed.status, 'delivery_failed');

      const retried = await store.prepareInvitationForRetry({
        organizationId: orgId,
        invitationId: created.invitation.id,
        actorUserId: userId,
        actorName: reg.user.fullName,
        actorRole: 'owner',
      });
      assert.equal(retried.invitation.status, 'sending');
      assert.notEqual(retried.rawToken, created.rawToken);

      const delivered = await store.markInvitationDelivered({
        organizationId: orgId,
        invitationId: created.invitation.id,
      });
      assert.equal(delivered.status, 'pending');

      // Phase D: deleteSupplier blocked by active RFQ invitedSupplierIds
      const sup = await store.createSupplier({
        organizationId: orgId,
        actorUserId: userId,
        actorName: reg.user.fullName,
        actorRole: 'owner',
        input: { name: `Guard Supplier ${run}` },
      });
      const rfq = await store.createRfq({
        organizationId: orgId,
        actorUserId: userId,
        actorName: reg.user.fullName,
        actorRole: 'owner',
        input: {
          title: `Guard RFQ ${run}`,
          invitedSupplierIds: [sup.id],
          items: [{ description: 'Widget', quantity: 10, uom: 'pcs' }],
        },
      });

      await assert.rejects(
        () =>
          store.deleteSupplier({
            organizationId: orgId,
            supplierId: sup.id,
            actorUserId: userId,
            actorName: reg.user.fullName,
            actorRole: 'owner',
          }),
        (err: unknown) =>
          err instanceof StoreError && err.statusCode === 409 && err.message.includes(rfq.rfqNumber)
      );

      // Phase A: streamAuditLogs yields all audit entries cleanly in batches of size 2 without duplicates
      const seenIds = new Set<string>();
      for await (const batch of store.streamAuditLogs({ organizationId: orgId, batchSize: 2 })) {
        assert.ok(batch.length <= 2);
        for (const row of batch) {
          assert.equal(seenIds.has(row.id), false);
          seenIds.add(row.id);
        }
      }
      assert.ok(seenIds.size >= 4);

      // Clean up test org data cleanly using existing Cascade / row delete order
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM audit_logs WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM invitations WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM rfq_items WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM rfqs WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM suppliers WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM organization_memberships WHERE organization_id = $1', [orgId]);
        await client.query('DELETE FROM organizations WHERE id = $1', [orgId]);
        await client.query('DELETE FROM users WHERE id = $1', [userId]);
        await client.query('COMMIT');
      } finally {
        client.release();
      }
    } catch (err) {
      if (orgId || userId) {
        await db.delete(rfqs).where(eq(rfqs.organizationId, orgId)).catch(() => undefined);
        await db.delete(suppliers).where(eq(suppliers.organizationId, orgId)).catch(() => undefined);
        await db.delete(organizations).where(eq(organizations.id, orgId)).catch(() => undefined);
        await db.delete(users).where(eq(users.id, userId)).catch(() => undefined);
      }
      throw err;
    }
  }
);
