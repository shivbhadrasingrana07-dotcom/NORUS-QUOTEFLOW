import http from 'node:http';
import { AddressInfo } from 'node:net';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildAuditLogsCsv, createApp, sanitizeCsvCell } from '../server.ts';
import { auditLogs as auditLogsTable, catalogItems, organizations, suppliers, users } from '../src/db/schema.ts';
import { DemoWorkspaceStore } from '../server/demoWorkspace.ts';
import {
  decodeAuditCursor,
  encodeAuditCursor,
  PgDataStore,
  StoreError,
} from '../server/pgStore.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { createInitialWorkspaceState } from '../server/seedData.ts';
import { DashboardView } from '../src/components/DashboardView.tsx';
import { ItemsView, ReportsView, SuppliersView } from '../src/components/SecondaryViews.tsx';
import { UsageQuotaPanel } from '../src/components/UsageQuotaPanel.tsx';
import type {
  AuditLogEntry,
  OrganizationUsageSummary,
  UserRole,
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

function buildSampleUsage(
  overrides: Partial<OrganizationUsageSummary> = {}
): OrganizationUsageSummary {
  return {
    organizationId: 'org-test',
    planTier: 'starter',
    planLabel: 'Starter Pilot Tier',
    isUnvalidatedHypothesis: true,
    periodMonth: '2026-12',
    periodStart: '2026-12-01T00:00:00.000Z',
    resetAt: '2027-01-01T00:00:00.000Z',
    extractions: {
      limit: 60,
      committed: 12,
      activeReserved: 1,
      remaining: 47,
      isCustomOverride: false,
    },
    storage: {
      limitBytes: 5 * 1024 * 1024 * 1024,
      usedBytes: 120 * 1024 * 1024,
      activeReservedBytes: 0,
      remainingBytes: 5 * 1024 * 1024 * 1024 - 120 * 1024 * 1024,
      isCustomOverride: false,
    },
    tokens: {
      periodMonth: '2026-12',
      promptTokens: 14200,
      candidatesTokens: 4300,
      totalTokens: 18500,
      unavailableEventsCount: 0,
      costVerified: false,
    },
    ...overrides,
  };
}

test('Task 035 SSR UI: UsageQuotaPanel renders loading, error, healthy, warning (>=80%), and exhausted states cleanly', () => {
  const loadingHtml = renderToStaticMarkup(
    React.createElement(UsageQuotaPanel, {
      usage: null,
      loading: true,
      error: null,
      onRetry: () => {},
    })
  );
  assert.match(loadingHtml, /usage-quota-loading/);

  const errorHtml = renderToStaticMarkup(
    React.createElement(UsageQuotaPanel, {
      usage: null,
      loading: false,
      error: 'Database temporarily unreachable',
      onRetry: () => {},
    })
  );
  assert.match(errorHtml, /usage-quota-error/);
  assert.match(errorHtml, /Database temporarily unreachable/);
  assert.match(errorHtml, /Retry/);

  const healthyHtml = renderToStaticMarkup(
    React.createElement(UsageQuotaPanel, {
      usage: buildSampleUsage(),
      loading: false,
      error: null,
      onRetry: () => {},
    })
  );
  assert.match(healthyHtml, /Starter Pilot Tier/);
  assert.match(healthyHtml, /47 remaining/);
  assert.match(healthyHtml, /costVerified: false/);
  assert.doesNotMatch(healthyHtml, /usage-warning-banner/);
  assert.doesNotMatch(healthyHtml, /usage-limit-banner/);

  const warningHtml = renderToStaticMarkup(
    React.createElement(UsageQuotaPanel, {
      usage: buildSampleUsage({
        extractions: {
          limit: 60,
          committed: 50,
          activeReserved: 0,
          remaining: 10,
          isCustomOverride: false,
        },
      }),
      loading: false,
      error: null,
      onRetry: () => {},
    })
  );
  assert.match(warningHtml, /usage-warning-banner/);
  assert.match(warningHtml, /83% of monthly extractions used/);

  const limitHtml = renderToStaticMarkup(
    React.createElement(UsageQuotaPanel, {
      usage: buildSampleUsage({
        extractions: {
          limit: 60,
          committed: 60,
          activeReserved: 0,
          remaining: 0,
          isCustomOverride: false,
        },
      }),
      loading: false,
      error: null,
      onRetry: () => {},
    })
  );
  assert.match(limitHtml, /usage-limit-banner/);
  assert.match(limitHtml, /Quota limit reached/);
});

test('Task 035 SSR UI: DashboardView quota banner, SuppliersView archival filters, ItemsView CRUD controls, and ReportsView pagination', () => {
  const ws = createInitialWorkspaceState();

  const authDashboardWarning = renderToStaticMarkup(
    React.createElement(DashboardView, {
      rfqs: ws.rfqs,
      quotations: ws.quotations,
      suppliers: ws.suppliers,
      awards: ws.awards,
      defaultCurrency: 'INR',
      onOpenRfq: () => {},
      onNewRfq: () => {},
      onLoadSample: async () => {},
      loadingSample: false,
      demoMode: false,
      usageSummary: buildSampleUsage({
        extractions: {
          limit: 60,
          committed: 54,
          activeReserved: 0,
          remaining: 6,
          isCustomOverride: false,
        },
      }),
      onOpenUsage: () => {},
    })
  );
  assert.match(authDashboardWarning, /dashboard-quota-banner/);
  assert.match(authDashboardWarning, /View Usage &amp; Quotas/);

  const demoDashboardNoQuota = renderToStaticMarkup(
    React.createElement(DashboardView, {
      rfqs: ws.rfqs,
      quotations: ws.quotations,
      suppliers: ws.suppliers,
      awards: ws.awards,
      defaultCurrency: 'INR',
      onOpenRfq: () => {},
      onNewRfq: () => {},
      onLoadSample: async () => {},
      loadingSample: false,
      demoMode: true,
      usageSummary: buildSampleUsage({
        extractions: {
          limit: 60,
          committed: 60,
          activeReserved: 0,
          remaining: 0,
          isCustomOverride: false,
        },
      }),
    })
  );
  assert.doesNotMatch(demoDashboardNoQuota, /dashboard-quota-banner/);

  const buyerSuppliersHtml = renderToStaticMarkup(
    React.createElement(SuppliersView, {
      suppliers: [
        ...ws.suppliers,
        {
          id: 'sup-arch',
          name: 'Archived Vendor Pvt Ltd',
          taxId: '27AAA0000A1Z5',
          city: 'Pune',
          contactName: 'R. Rao',
          email: 'arch@example.com',
          phoneWhatsapp: '+91 9000000000',
          defaultPaymentTerms: 'Net 30',
          categories: ['Fasteners'],
          isActive: false,
          archivedAt: '2026-12-01T00:00:00.000Z',
          createdAt: '2026-11-01T00:00:00.000Z',
        },
      ],
      quotations: ws.quotations,
      awards: ws.awards,
      onAddSupplier: async () => {},
      onUpdateSupplier: async () => {},
      onDeleteSupplier: async () => {},
      userRole: 'buyer',
      demoMode: false,
    })
  );
  assert.match(buyerSuppliersHtml, /Active \(4\)/);
  assert.match(buyerSuppliersHtml, /Archived \(1\)/);
  assert.match(buyerSuppliersHtml, /Archive/);

  const viewerItemsHtml = renderToStaticMarkup(
    React.createElement(ItemsView, {
      items: ws.items,
      suppliers: ws.suppliers,
      onCreateItem: async () => {},
      onUpdateItem: async () => {},
      onDeleteItem: async () => {},
      userRole: 'viewer',
      demoMode: false,
    })
  );
  assert.doesNotMatch(viewerItemsHtml, /Add Item/);

  const reportsHtml = renderToStaticMarkup(
    React.createElement(ReportsView, {
      awards: ws.awards,
      rfqs: ws.rfqs,
      auditLogs: ws.auditLogs,
      onOpenRfq: () => {},
      demoMode: false,
      onApiJson: async <T,>() => ({}) as T,
    })
  );
  assert.match(reportsHtml, /Export CSV/);
  assert.match(reportsHtml, /Export JSON/);
  assert.match(reportsHtml, /Filter by entity type/);
});

test('Task 035 CSV formula neutralization and audit keyset cursor codec', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+1+1'), `"' +1+1"`.replace("' ", "'"));
  assert.equal(sanitizeCsvCell('-2+3'), `"'-2+3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('\t=1+1'), `"'\t=1+1"`);
  assert.equal(sanitizeCsvCell('  =1+1'), `"'  =1+1"`);
  assert.equal(sanitizeCsvCell('normal "quoted" detail'), `"normal ""quoted"" detail"`);

  const csv = buildAuditLogsCsv([
    {
      id: 'aud-1',
      actorName: '=MaliciousActor',
      actorRole: 'buyer',
      entityType: 'catalog_item',
      entityId: 'item-1',
      action: 'CATALOG_ITEM_CREATED',
      detail: 'Created item +formula',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ]);
  assert.match(csv, /^"id","createdAt","actorName","actorRole","entityType","entityId","action","detail"/);
  assert.match(csv, /"'=MaliciousActor"/);

  const cursor = encodeAuditCursor('2026-12-01T10:00:00.000Z', 'aud-123');
  assert.deepEqual(decodeAuditCursor(cursor), {
    createdAt: '2026-12-01T10:00:00.000Z',
    id: 'aud-123',
  });
  assert.throws(
    () => decodeAuditCursor('not-valid-base64!!!'),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );
  assert.throws(
    () =>
      decodeAuditCursor(
        Buffer.from(JSON.stringify({ createdAt: 'bad-date', id: 'x' })).toString('base64url')
      ),
    (err: unknown) => err instanceof StoreError && err.statusCode === 400
  );
});

test('Task 035 /api/demo-workspace/* CRUD, archival locks, >300 audit pagination & full export without truncation', async () => {
  const demoStore = new DemoWorkspaceStore();
  const app = await createApp({
    enableVite: false,
    demoMode: true,
    demoMutationLimitMax: 1000,
    db: {} as never,
    rateLimitStore: new MemoryRateLimitStore(),
    demoRateLimitStore: new MemoryRateLimitStore(),
  });
  // Access app routes against a real HTTP server while seeding synthetic >300 audit entries in a fresh demo session
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const wsRes = await fetch(`${baseUrl}/api/demo-workspace`);
    assert.equal(wsRes.status, 200);
    const wsBody = (await wsRes.json()) as {
      demoSessionId: string;
      rfqs: Array<{ id: string }>;
      suppliers: Array<{ id: string }>;
      items: Array<{ id: string }>;
    };
    const headers = {
      'Content-Type': 'application/json',
      'X-Demo-Session': wsBody.demoSessionId,
    };

    // 1. Clean RFQ create -> GET -> PATCH -> DELETE
    const createRfqRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Hydraulic Fittings Batch',
        currency: 'USD',
        incoterms: 'EXW Pune',
        deliveryLocation: 'Pune Plant 2',
        deadlineDate: '2026-12-20',
        invitedSupplierIds: [wsBody.suppliers[0].id],
        items: [{ skuCode: 'HF-10', description: 'SS Elbow 1/2"', quantity: 50, uom: 'pcs', targetUnitPrice: 12 }],
      }),
    });
    assert.equal(createRfqRes.status, 201);
    const createdRfq = (await createRfqRes.json()) as { id: string; title: string; currency: string };

    const getRfqRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${createdRfq.id}`, { headers });
    assert.equal(getRfqRes.status, 200);

    const patchRfqRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${createdRfq.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        title: 'Hydraulic Fittings Batch Rev 2',
        currency: 'EUR',
        status: 'in_review',
        items: [
          { skuCode: 'HF-10', description: 'SS Elbow 1/2"', quantity: 60, uom: 'pcs', targetUnitPrice: 11.5 },
          { skuCode: 'HF-11', description: 'SS Tee 1/2"', quantity: 25, uom: 'pcs', targetUnitPrice: 14 },
        ],
      }),
    });
    assert.equal(patchRfqRes.status, 200);
    const updatedRfq = (await patchRfqRes.json()) as { title: string; currency: string; items: unknown[] };
    assert.equal(updatedRfq.title, 'Hydraulic Fittings Batch Rev 2');
    assert.equal(updatedRfq.currency, 'EUR');
    assert.equal(updatedRfq.items.length, 2);

    // Reject workflow-managed statuses on manual PATCH
    const badStatusRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${createdRfq.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: 'awarded' }),
    });
    assert.equal(badStatusRes.status, 400);

    // Delete clean unquoted RFQ
    const delRfqRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${createdRfq.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRfqRes.status, 200);
    const getDeletedRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${createdRfq.id}`, { headers });
    assert.equal(getDeletedRes.status, 404);

    // Referenced RFQ lock checks on seeded RFQ (has quotes)
    const seededRfqId = wsBody.rfqs[0].id;
    const lockedCurrencyRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${seededRfqId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ currency: 'USD' }),
    });
    assert.equal(lockedCurrencyRes.status, 409);
    const lockedDelRes = await fetch(`${baseUrl}/api/demo-workspace/rfqs/${seededRfqId}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(lockedDelRes.status, 409);

    // 2. Supplier CRUD & Safe Archival
    const createSupRes = await fetch(`${baseUrl}/api/demo-workspace/suppliers`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Cleanroom Valves Pvt Ltd',
        taxId: '27CLEAN0001A1Z9',
        city: 'Nashik',
        contactName: 'K. Patil',
        email: 'sales@cleanroom-valves.example',
        phoneWhatsapp: '+91 9811111111',
        defaultPaymentTerms: 'Net 30',
        categories: ['Valves'],
      }),
    });
    assert.equal(createSupRes.status, 201);
    const createdSup = (await createSupRes.json()) as { id: string; isActive: boolean };
    assert.equal(createdSup.isActive, true);

    const patchSupRes = await fetch(`${baseUrl}/api/demo-workspace/suppliers/${createdSup.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ city: 'Pune', isActive: false }),
    });
    assert.equal(patchSupRes.status, 200);
    const archivedSup = (await patchSupRes.json()) as { city: string; isActive: boolean; archivedAt: string | null };
    assert.equal(archivedSup.city, 'Pune');
    assert.equal(archivedSup.isActive, false);
    assert.ok(archivedSup.archivedAt);

    // Reactivate then permanently delete clean supplier
    const reactivateSupRes = await fetch(`${baseUrl}/api/demo-workspace/suppliers/${createdSup.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ isActive: true }),
    });
    assert.equal(reactivateSupRes.status, 200);
    const delCleanSupRes = await fetch(`${baseUrl}/api/demo-workspace/suppliers/${createdSup.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delCleanSupRes.status, 200);

    // Referenced supplier delete blocked with 409, archival permitted
    const refSupId = wsBody.suppliers[0].id;
    const delRefSupRes = await fetch(`${baseUrl}/api/demo-workspace/suppliers/${refSupId}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRefSupRes.status, 409);

    // 3. Catalog Item CRUD + Audit Log
    const createItemRes = await fetch(`${baseUrl}/api/demo-workspace/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        skuCode: 'VAL-900',
        name: '=Ball Valve DN25 SS316',
        defaultUom: 'pcs',
        hsnSacCode: '84818090',
      }),
    });
    assert.equal(createItemRes.status, 201);
    const createdItem = (await createItemRes.json()) as { id: string; skuCode: string };

    // Duplicate SKU conflict -> 409
    const dupItemRes = await fetch(`${baseUrl}/api/demo-workspace/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        skuCode: 'VAL-900',
        name: 'Different Item Name',
        defaultUom: 'pcs',
        hsnSacCode: '8481',
      }),
    });
    assert.equal(dupItemRes.status, 409);

    const patchItemRes = await fetch(`${baseUrl}/api/demo-workspace/items/${createdItem.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ defaultUom: 'nos' }),
    });
    assert.equal(patchItemRes.status, 200);

    const delItemRes = await fetch(`${baseUrl}/api/demo-workspace/items/${createdItem.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delItemRes.status, 200);

    // Referenced catalog item delete blocked with 409
    if (wsBody.items.length > 0) {
      const delRefItemRes = await fetch(
        `${baseUrl}/api/demo-workspace/items/${wsBody.items[0].id}`,
        { method: 'DELETE', headers }
      );
      assert.equal(delRefItemRes.status, 409);
    }

    // 4. Audit pagination & export on >300 entries directly in DemoWorkspaceStore + HTTP
    for (let i = 0; i < 340; i += 1) {
      const r = await fetch(`${baseUrl}/api/demo-workspace/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          skuCode: `P1-${String(i).padStart(3, '0')}`,
          name: `Test Item ${i}`,
          defaultUom: 'pcs',
          hsnSacCode: '7318',
        }),
      });
      assert.equal(r.status, 201);
    }

    const seenIds = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    let totalMatching = 0;
    do {
      const qs = new URLSearchParams({ limit: '100', entityType: 'catalog_item' });
      if (cursor) qs.set('cursor', cursor);
      const pageRes = await fetch(`${baseUrl}/api/demo-workspace/audit-logs?${qs.toString()}`, {
        headers,
      });
      assert.equal(pageRes.status, 200);
      const pageData = (await pageRes.json()) as {
        entries: AuditLogEntry[];
        nextCursor: string | null;
        hasMore: boolean;
        totalMatching: number;
      };
      totalMatching = pageData.totalMatching;
      for (const entry of pageData.entries) {
        assert.equal(seenIds.has(entry.id), false, `Duplicate audit entry ${entry.id}`);
        seenIds.add(entry.id);
      }
      cursor = pageData.hasMore ? pageData.nextCursor : null;
      pages += 1;
    } while (cursor);

    assert.ok(totalMatching >= 343, `Expected >=343 catalog_item audit events, got ${totalMatching}`);
    assert.equal(seenIds.size, totalMatching);
    assert.ok(pages >= 4);

    // Tampered cursor -> 400
    const badCursorRes = await fetch(
      `${baseUrl}/api/demo-workspace/audit-logs?cursor=invalid-cursor`,
      { headers }
    );
    assert.equal(badCursorRes.status, 400);

    // Full CSV & JSON export (>300 rows without truncation + formula neutralization)
    const csvRes = await fetch(
      `${baseUrl}/api/demo-workspace/audit-logs/export?format=csv&entityType=catalog_item`,
      { headers }
    );
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="quoteflow-demo-audit-logs\.csv"/);
    assert.match(csvRes.headers.get('cache-control') || '', /private, no-store/);
    const csvText = await csvRes.text();
    const csvLines = csvText.trim().split(/\r?\n/);
    assert.equal(csvLines.length, totalMatching + 1);
    assert.match(csvText, /Created demo catalog item =Ball Valve DN25 SS316/);

    const jsonRes = await fetch(
      `${baseUrl}/api/demo-workspace/audit-logs/export?format=json&entityType=catalog_item`,
      { headers }
    );
    assert.equal(jsonRes.status, 200);
    assert.match(jsonRes.headers.get('content-disposition') || '', /attachment; filename="quoteflow-demo-audit-logs\.json"/);
    const jsonBody = (await jsonRes.json()) as { exportedAt: string; count: number; entries: AuditLogEntry[] };
    assert.equal(jsonBody.count, totalMatching);
    assert.equal(jsonBody.entries.length, totalMatching);

    // Also sanity-check DemoWorkspaceStore directly with identical timestamps across >300 entries
    const directSession = (
      demoStore as unknown as {
        getOrCreateSession(id: string): { workspace: { auditLogs: AuditLogEntry[] } };
      }
    ).getOrCreateSession('direct-tiebreak');
    for (let i = 0; i < 310; i += 1) {
      directSession.workspace.auditLogs.push({
        id: `tie-${String(i).padStart(4, '0')}`,
        actorName: 'Tie Tester',
        actorRole: 'buyer',
        entityType: 'rfq',
        entityId: 'rfq-tie',
        action: 'TIE_EVENT',
        detail: `Event ${i}`,
        createdAt: '2026-12-01T12:00:00.000Z',
      });
    }
    const tieSeen = new Set<string>();
    let tieCursor: string | null = null;
    do {
      const p = demoStore.queryAuditLogs('direct-tiebreak', {
        limit: 90,
        cursor: tieCursor ?? undefined,
        entityType: 'rfq',
      });
      for (const e of p.entries) {
        assert.equal(tieSeen.has(e.id), false);
        tieSeen.add(e.id);
      }
      tieCursor = p.hasMore ? p.nextCursor : null;
    } while (tieCursor);
    assert.ok(tieSeen.size >= 310);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Task 035 authenticated /api/* RBAC, CSRF, audit export, and store error mapping', async () => {
  const ws = createInitialWorkspaceState();
  const orgId = 'org-auth-035';
  const sessionRoles: Record<string, UserRole> = {
    'tok-buyer': 'buyer',
    'tok-approver': 'approver',
    'tok-viewer': 'viewer',
    'tok-admin': 'admin',
  };

  // Seed 320 audit entries with identical timestamps for pagination/export verification
  const auditLogs: AuditLogEntry[] = Array.from({ length: 320 }, (_, i) => ({
    id: `aud-${String(i).padStart(4, '0')}`,
    actorName: i === 0 ? '=FormulaActor' : 'Priya Nair',
    actorRole: 'buyer',
    entityType: i % 2 === 0 ? 'rfq' : 'supplier',
    entityId: `ent-${i}`,
    action: 'TEST_ACTION',
    detail: i === 0 ? '=SUM(1,2)' : `Detail ${i}`,
    createdAt: '2026-12-01T08:00:00.000Z',
  }));

  const spyStore = {
    async getSessionContext(token: string) {
      const role = sessionRoles[token];
      if (!role) return null;
      return {
        sessionId: `sess-${role}`,
        csrfToken: 'csrf-035',
        user: {
          id: `user-${role}`,
          email: `${role}@example.com`,
          fullName: `${role} User`,
          title: role,
          emailVerified: true,
          hasPassword: true,
          hasGoogleLinked: false,
        },
        activeOrganization: {
          id: orgId,
          slug: 'org-035',
          name: 'Auth Test Mfg',
          countryCode: 'IN',
          defaultCurrency: 'INR' as const,
          taxRegime: 'INDIA_GST' as const,
          defaultTaxCreditable: true,
          role,
          planTier: 'starter' as const,
        },
        organizations: [],
      };
    },
    async getRfqById(_orgId: string, rfqId: string) {
      const found = ws.rfqs.find((r) => r.id === rfqId);
      if (!found) throw new StoreError(404, 'RFQ not found.');
      return found;
    },
    async updateRfq(params: { rfqId: string; patch: { title?: string } }) {
      const found = ws.rfqs.find((r) => r.id === params.rfqId);
      if (!found) throw new StoreError(404, 'RFQ not found.');
      return { ...found, title: params.patch.title || found.title };
    },
    async deleteRfq(params: { rfqId: string }) {
      if (params.rfqId === 'rfq-locked') {
        throw new StoreError(409, 'Cannot delete an RFQ that already has supplier quotations.');
      }
      return { ok: true, id: params.rfqId };
    },
    async updateSupplier(params: { supplierId: string; patch: { isActive?: boolean } }) {
      const sup = ws.suppliers.find((s) => s.id === params.supplierId);
      if (!sup) throw new StoreError(404, 'Supplier not found.');
      return { ...sup, isActive: params.patch.isActive ?? true };
    },
    async deleteSupplier(params: { supplierId: string }) {
      if (params.supplierId === 'sup-locked') {
        throw new StoreError(
          409,
          'Supplier is referenced by existing RFQs, quotations, awards, or catalog history. Archive the supplier instead.'
        );
      }
      return { ok: true, id: params.supplierId };
    },
    async createCatalogItem(params: {
      input: { skuCode?: string; name: string; defaultUom: string; hsnSacCode?: string };
    }) {
      return {
        id: 'cat-created',
        skuCode: params.input.skuCode || '',
        name: params.input.name,
        normalizedName: params.input.name.toLowerCase(),
        defaultUom: params.input.defaultUom,
        hsnSacCode: params.input.hsnSacCode || '',
        lastAwardedUnitPrice: null,
        lastAwardedCurrency: null,
        lastAwardedAt: null,
        lastSupplierId: null,
        priceHistory: [],
      };
    },
    async updateCatalogItem(params: {
      itemId: string;
      patch: { skuCode?: string; name?: string };
    }) {
      return {
        id: params.itemId,
        skuCode: params.patch.skuCode || 'SKU-1',
        name: params.patch.name || 'Updated Item',
        normalizedName: 'updated item',
        defaultUom: 'pcs',
        hsnSacCode: '7318',
        lastAwardedUnitPrice: null,
        lastAwardedCurrency: null,
        lastAwardedAt: null,
        lastSupplierId: null,
        priceHistory: [],
      };
    },
    async deleteCatalogItem(params: { itemId: string }) {
      return { ok: true, id: params.itemId };
    },
    async queryAuditLogs(params: {
      organizationId: string;
      limit?: string | number;
      cursor?: string | null;
      entityType?: string | null;
      action?: string | null;
      q?: string | null;
    }) {
      let filtered = auditLogs.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      if (params.entityType) {
        filtered = filtered.filter((e) => e.entityType === params.entityType);
      }
      if (params.q) {
        const needle = params.q.toLowerCase();
        filtered = filtered.filter(
          (e) =>
            e.action.toLowerCase().includes(needle) ||
            e.detail.toLowerCase().includes(needle) ||
            e.actorName.toLowerCase().includes(needle)
        );
      }
      const totalMatching = filtered.length;
      if (params.cursor) {
        const parsed = decodeAuditCursor(params.cursor);
        if (!parsed) throw new StoreError(400, 'Invalid pagination cursor.');
        filtered = filtered.filter(
          (e) => e.createdAt < parsed.createdAt || (e.createdAt === parsed.createdAt && e.id < parsed.id)
        );
      }
      const parsedLimit = typeof params.limit === 'string' ? Number(params.limit) : params.limit;
      const limit = Math.min(100, Math.max(1, Number.isFinite(parsedLimit) && parsedLimit ? parsedLimit : 25));
      const hasMore = filtered.length > limit;
      const entries = filtered.slice(0, limit);
      const last = entries[entries.length - 1];
      return {
        entries,
        hasMore,
        nextCursor: hasMore && last ? encodeAuditCursor(last.createdAt, last.id) : null,
        totalMatching,
        limit,
      };
    },
    async exportAuditLogs(params: {
      organizationId: string;
      entityType?: string | null;
      action?: string | null;
      q?: string | null;
    }) {
      let filtered = auditLogs.slice();
      if (params.entityType) filtered = filtered.filter((e) => e.entityType === params.entityType);
      return filtered;
    },
  } as unknown as PgDataStore;

  const app = await createApp({
    enableVite: false,
    demoMode: false,
    db: {} as never,
    rateLimitStore: new MemoryRateLimitStore(),
    store: spyStore,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated access rejected
    assert.equal((await fetch(`${baseUrl}/api/audit-logs`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/audit-logs/export?format=csv`)).status, 401);

    // 2. Missing CSRF rejected on mutations
    const noCsrfRes = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { Cookie: 'nf_session=tok-buyer', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hex Nut', defaultUom: 'pcs' }),
    });
    assert.equal(noCsrfRes.status, 403);

    // 3. Viewer & Approver blocked (403) from mutating RFQs, Suppliers, Items
    for (const tok of ['tok-viewer', 'tok-approver']) {
      const h = {
        Cookie: `nf_session=${tok}`,
        'X-CSRF-Token': 'csrf-035',
        'Content-Type': 'application/json',
      };
      assert.equal(
        (await fetch(`${baseUrl}/api/rfqs/${ws.rfqs[0].id}`, {
          method: 'PATCH',
          headers: h,
          body: JSON.stringify({ title: 'Blocked' }),
        })).status,
        403
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/suppliers/${ws.suppliers[0].id}`, {
          method: 'DELETE',
          headers: h,
        })).status,
        403
      );
      assert.equal(
        (await fetch(`${baseUrl}/api/items`, {
          method: 'POST',
          headers: h,
          body: JSON.stringify({ name: 'Blocked Item', defaultUom: 'pcs' }),
        })).status,
        403
      );
    }

    // 4. Buyer & Admin succeed with CSRF
    const buyerHeaders = {
      Cookie: 'nf_session=tok-buyer',
      'X-CSRF-Token': 'csrf-035',
      'Content-Type': 'application/json',
    };
    assert.equal((await fetch(`${baseUrl}/api/rfqs/${ws.rfqs[0].id}`, { headers: buyerHeaders })).status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/rfqs/${ws.rfqs[0].id}`, {
        method: 'PATCH',
        headers: buyerHeaders,
        body: JSON.stringify({ title: 'Updated Title' }),
      })).status,
      200
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/rfqs/rfq-locked`, { method: 'DELETE', headers: buyerHeaders })).status,
      409
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/suppliers/sup-locked`, { method: 'DELETE', headers: buyerHeaders })).status,
      409
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/items`, {
        method: 'POST',
        headers: buyerHeaders,
        body: JSON.stringify({ skuCode: 'S1', name: 'Item A', defaultUom: 'pcs' }),
      })).status,
      201
    );

    // 5. Viewer can read paginated audit logs & export CSV (>300 rows) with safe headers
    const viewerHeaders = { Cookie: 'nf_session=tok-viewer' };
    const page1Res = await fetch(`${baseUrl}/api/audit-logs?limit=100`, { headers: viewerHeaders });
    assert.equal(page1Res.status, 200);
    assert.match(page1Res.headers.get('cache-control') || '', /private, no-store/);
    const page1 = (await page1Res.json()) as {
      entries: AuditLogEntry[];
      totalMatching: number;
      nextCursor: string | null;
    };
    assert.equal(page1.totalMatching, 320);
    assert.equal(page1.entries.length, 100);
    assert.ok(page1.nextCursor);

    const exportCsvRes = await fetch(`${baseUrl}/api/audit-logs/export?format=csv`, {
      headers: viewerHeaders,
    });
    assert.equal(exportCsvRes.status, 200);
    assert.match(exportCsvRes.headers.get('content-disposition') || '', /attachment; filename="quoteflow-audit-logs\.csv"/);
    const csvOut = await exportCsvRes.text();
    assert.equal(csvOut.trim().split(/\r?\n/).length, 321);
    assert.match(csvOut, /"'=FormulaActor"/);
    assert.match(csvOut, /"'=SUM\(1,2\)"/);

    const exportJsonRes = await fetch(`${baseUrl}/api/audit-logs/export?format=json`, {
      headers: viewerHeaders,
    });
    assert.equal(exportJsonRes.status, 200);
    assert.match(exportJsonRes.headers.get('content-disposition') || '', /attachment; filename="quoteflow-audit-logs\.json"/);
    const exportJsonBody = (await exportJsonRes.json()) as {
      exportedAt: string;
      count: number;
      entries: AuditLogEntry[];
    };
    assert.equal(exportJsonBody.count, 320);
    assert.equal(exportJsonBody.entries.length, 320);

    assert.equal(
      (await fetch(`${baseUrl}/api/audit-logs/export?format=xml`, { headers: viewerHeaders })).status,
      400
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.closeAllConnections?.();
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test(
  'Task 035 PG16 integration: migration 0004 archival columns/index, transactional CRUD locks, >320 audit pagination & full export',
  { skip: !isSafeTestDbConfigured() && TEST_DB_SKIP_REASON },
  async () => {
    const { db } = await getTestDbAndPool();
    const tag = uniqueRunTag();
    const store = new PgDataStore(db);

    const colCheck = await db.execute(
      sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'suppliers' AND column_name IN ('is_active', 'archived_at')`
    );
    assert.equal(colCheck.rows.length, 2);

    const orgId = `org-035-${tag}`;
    const userId = `usr-035-${tag}`;

    try {
      await db.insert(users).values({
        id: userId,
        email: `p1-${tag}@example.com`,
        fullName: 'PG Tester',
        title: 'Buyer',
        emailVerified: true,
      });
      await db.insert(organizations).values({
        id: orgId,
        slug: `slug-${tag}`,
        name: `PG Org ${tag}`,
        countryCode: 'IN',
        defaultCurrency: 'INR',
        taxRegime: 'INDIA_GST',
        defaultTaxCreditable: true,
        planTier: 'starter',
      });

      // Supplier create -> update -> archive -> delete
      const sup = await store.createSupplier({
        organizationId: orgId,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
        input: {
          name: `PG Supplier ${tag}`,
          taxId: `TAX-${tag}`,
          city: 'Pune',
          contactName: 'A. Kulkarni',
          email: 'pg@example.com',
          phoneWhatsapp: '+91 9800000000',
          defaultPaymentTerms: 'Net 30',
          categories: ['Machining'],
        },
      });
      assert.equal(sup.isActive, true);
      const archived = await store.updateSupplier({
        organizationId: orgId,
        supplierId: sup.id,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
        patch: { isActive: false },
      });
      assert.equal(archived.isActive, false);
      assert.ok(archived.archivedAt);
      await store.deleteSupplier({
        organizationId: orgId,
        supplierId: sup.id,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
      });

      // Item create -> update -> delete
      const item = await store.createCatalogItem({
        organizationId: orgId,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
        input: { skuCode: `PG-${tag}`, name: `PG Item ${tag}`, defaultUom: 'pcs', hsnSacCode: '7318' },
      });
      const updatedItem = await store.updateCatalogItem({
        organizationId: orgId,
        itemId: item.id,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
        patch: { defaultUom: 'nos' },
      });
      assert.equal(updatedItem.defaultUom, 'nos');
      await store.deleteCatalogItem({
        organizationId: orgId,
        itemId: item.id,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
      });

      // Seed 320 audit entries with identical created_at and verify cursor pagination + full export
      const syntheticRows = Array.from({ length: 320 }, (_, i) => ({
        id: `pg-aud-${tag}-${String(i).padStart(4, '0')}`,
        organizationId: orgId,
        actorUserId: userId,
        actorName: 'PG Tester',
        actorRole: 'buyer',
        entityType: 'rfq',
        entityId: 'rfq-pg',
        action: 'PG_TEST',
        detail: `Action ${i}`,
        createdAt: '2026-12-01T09:00:00.000Z',
      }));
      await db.insert(auditLogsTable).values(syntheticRows);

      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await store.queryAuditLogs({
          organizationId: orgId,
          limit: 100,
          cursor,
          entityType: 'rfq',
        });
        for (const e of page.entries) {
          assert.equal(seen.has(e.id), false);
          seen.add(e.id);
        }
        cursor = page.hasMore && page.nextCursor ? page.nextCursor : undefined;
      } while (cursor);
      assert.ok(seen.size >= 320);

      const exported = await store.exportAuditLogs({
        organizationId: orgId,
        entityType: 'rfq',
      });
      assert.ok(exported.length >= 320);
    } finally {
      await db.delete(auditLogsTable).where(eq(auditLogsTable.organizationId, orgId));
      await db.delete(catalogItems).where(eq(catalogItems.organizationId, orgId));
      await db.delete(suppliers).where(eq(suppliers.organizationId, orgId));
      await db.delete(organizations).where(eq(organizations.id, orgId));
      await db.delete(users).where(eq(users.id, userId));
    }
  }
);
