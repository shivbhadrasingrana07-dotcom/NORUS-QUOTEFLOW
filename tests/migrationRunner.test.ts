import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAllMigrations,
  baselineMigrationsUpTo,
  computeSha256Hex,
  loadMigrationFile,
  MIGRATION_ADVISORY_LOCK_ID,
  MIGRATION_MANIFEST,
  MigrationClient,
  MigrationError,
  MigrationPool,
  readMigrationsStatus,
  rollbackMigrationsTo,
  run0001TenantIntegrityPreflight,
  splitDrizzleStatements,
  stripExplicitTransactionWrapper,
} from '../server/migrationRunner.ts';
import {
  TEST_DB_SKIP_REASON,
  closeTestDbPool,
  getTestDbAndPool,
  isSafeTestDbConfigured,
} from './_helpers.ts';

after(async () => {
  await closeTestDbPool();
});

const ALL_0000_TABLES = [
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
];

const ALL_0001_CONSTRAINTS = [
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

const ALL_0001_INDEXES = [
  'suppliers_org_norm_name_uidx',
  'suppliers_org_norm_tax_id_uidx',
];

interface FakeDbState {
  tables: Set<string>;
  indexes: Set<string>;
  constraints: Set<string>;
  columns: Set<string>;
  ledger: Map<
    string,
    { version: string; name: string; checksum_sha256: string; applied_at: string; execution_ms: number }
  >;
  lockHeld: boolean;
  lockAcquiredCount: number;
  lockReleasedCount: number;
  dupSupplierNames: Array<{ organization_id: string; normalized_name: string; cnt: number }>;
  dupSupplierTaxIds: Array<{ organization_id: string; normalized_tax_id: string; cnt: number }>;
  crossOrgMismatches: Record<string, number>;
  unlinkedPriceHistoryRows: number;
  executedQueries: string[];
}

function createFakeState(): FakeDbState {
  return {
    tables: new Set(),
    indexes: new Set(),
    constraints: new Set(),
    columns: new Set(),
    ledger: new Map(),
    lockHeld: false,
    lockAcquiredCount: 0,
    lockReleasedCount: 0,
    dupSupplierNames: [],
    dupSupplierTaxIds: [],
    crossOrgMismatches: {
      bad_catalog_supplier: 0,
      bad_rfq_item_rfq: 0,
      bad_rfq_item_catalog: 0,
      bad_quote_rfq: 0,
      bad_quote_supplier: 0,
      bad_quote_doc: 0,
      bad_qline_quote: 0,
      bad_qline_rfq_item: 0,
      bad_award_rfq: 0,
      bad_alloc_award: 0,
      bad_alloc_rfq_item: 0,
      bad_alloc_quote: 0,
      bad_alloc_qline: 0,
      bad_alloc_supplier: 0,
      bad_price_history_catalog: 0,
    },
    unlinkedPriceHistoryRows: 0,
    executedQueries: [],
  };
}

function markVersionComplete(state: FakeDbState, version: string) {
  if (version === '0000') {
    for (const t of ALL_0000_TABLES) state.tables.add(t);
  } else if (version === '0001') {
    for (const c of ALL_0001_CONSTRAINTS) state.constraints.add(c);
    for (const i of ALL_0001_INDEXES) state.indexes.add(i);
  } else if (version === '0002') {
    state.columns.add('organizations.plan_tier');
    state.columns.add('organizations.monthly_extraction_limit_override');
    state.columns.add('organizations.storage_limit_bytes_override');
    state.tables.add('organization_monthly_usage');
    state.indexes.add('org_monthly_usage_org_period_uidx');
    state.tables.add('ai_extraction_reservations');
    state.indexes.add('ai_reservations_org_status_exp_idx');
    state.indexes.add('ai_reservations_org_idemp_uidx');
    state.tables.add('ai_token_usage_logs');
    state.indexes.add('ai_token_usage_org_created_idx');
  } else if (version === '0003') {
    state.tables.add('storage_deletion_outbox');
    state.indexes.add('storage_deletion_outbox_pkey');
    state.indexes.add('storage_del_outbox_status_retry_idx');
    state.indexes.add('storage_del_outbox_org_status_idx');
    state.indexes.add('storage_del_outbox_doc_uidx');
  } else if (version === '0004') {
    state.columns.add('suppliers.is_active');
    state.columns.add('suppliers.archived_at');
    state.indexes.add('suppliers_org_active_idx');
    state.indexes.add('audit_logs_org_created_id_idx');
  }
}

function unmarkVersion(state: FakeDbState, version: string) {
  if (version === '0001') {
    for (const c of ALL_0001_CONSTRAINTS) state.constraints.delete(c);
    for (const i of ALL_0001_INDEXES) state.indexes.delete(i);
  } else if (version === '0002') {
    state.columns.delete('organizations.plan_tier');
    state.columns.delete('organizations.monthly_extraction_limit_override');
    state.columns.delete('organizations.storage_limit_bytes_override');
    state.tables.delete('organization_monthly_usage');
    state.indexes.delete('org_monthly_usage_org_period_uidx');
    state.tables.delete('ai_extraction_reservations');
    state.indexes.delete('ai_reservations_org_status_exp_idx');
    state.indexes.delete('ai_reservations_org_idemp_uidx');
    state.tables.delete('ai_token_usage_logs');
    state.indexes.delete('ai_token_usage_org_created_idx');
  } else if (version === '0003') {
    state.tables.delete('storage_deletion_outbox');
    state.indexes.delete('storage_deletion_outbox_pkey');
    state.indexes.delete('storage_del_outbox_status_retry_idx');
    state.indexes.delete('storage_del_outbox_org_status_idx');
    state.indexes.delete('storage_del_outbox_doc_uidx');
  } else if (version === '0004') {
    state.columns.delete('suppliers.is_active');
    state.columns.delete('suppliers.archived_at');
    state.indexes.delete('suppliers_org_active_idx');
    state.indexes.delete('audit_logs_org_created_id_idx');
  }
}

function createFakePool(state: FakeDbState): MigrationPool {
  const client: MigrationClient & { release(): void } = {
    release() {},
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = []
    ): Promise<{ rows: T[] }> {
      state.executedQueries.push(text.trim());
      const q = text.trim();

      if (q.includes('pg_try_advisory_lock')) {
        assert.equal(values[0], MIGRATION_ADVISORY_LOCK_ID);
        if (state.lockHeld) {
          return { rows: [{ acquired: false } as unknown as T] };
        }
        state.lockHeld = true;
        state.lockAcquiredCount += 1;
        return { rows: [{ acquired: true } as unknown as T] };
      }

      if (q.includes('pg_advisory_unlock')) {
        state.lockHeld = false;
        state.lockReleasedCount += 1;
        return { rows: [{ pg_advisory_unlock: true } as unknown as T] };
      }

      if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') {
        return { rows: [] };
      }

      if (q.includes('FROM pg_tables')) {
        return {
          rows: Array.from(state.tables).map((tablename) => ({ tablename }) as unknown as T),
        };
      }

      if (q.includes('FROM pg_indexes')) {
        return {
          rows: Array.from(state.indexes).map((indexname) => ({ indexname }) as unknown as T),
        };
      }

      if (q.includes('FROM pg_constraint')) {
        return {
          rows: Array.from(state.constraints).map((pair) => {
            const [table_name, constraint_name] = pair.split('.');
            return { table_name, constraint_name } as unknown as T;
          }),
        };
      }

      if (q.includes('FROM information_schema.columns')) {
        return {
          rows: Array.from(state.columns).map((pair) => {
            const [table_name, column_name] = pair.split('.');
            return { table_name, column_name } as unknown as T;
          }),
        };
      }

      if (q.includes('CREATE TABLE IF NOT EXISTS public.schema_migrations')) {
        state.tables.add('schema_migrations');
        return { rows: [] };
      }

      if (q.includes('DELETE FROM public.schema_migrations WHERE version = $1')) {
        state.ledger.delete(String(values[0]));
        return { rows: [] };
      }

      if (q.includes('FROM public.schema_migrations')) {
        const rows = Array.from(state.ledger.values())
          .sort((a, b) => a.version.localeCompare(b.version))
          .map((r) => ({ ...r }) as unknown as T);
        return { rows };
      }

      if (q.includes('INSERT INTO public.schema_migrations')) {
        const [version, name, checksum_sha256, execution_ms = 0] = values as [
          string,
          string,
          string,
          number?,
        ];
        state.ledger.set(version, {
          version,
          name,
          checksum_sha256,
          applied_at: new Date().toISOString(),
          execution_ms: Number(execution_ms ?? 0),
        });
        return { rows: [] };
      }

      // 0001 preflight queries
      if (q.includes('lower(btrim(name)) AS normalized_name')) {
        return { rows: state.dupSupplierNames as unknown as T[] };
      }
      if (q.includes('lower(btrim(tax_id)) AS normalized_tax_id')) {
        return { rows: state.dupSupplierTaxIds as unknown as T[] };
      }
      if (q.includes('AS bad_catalog_supplier')) {
        return { rows: [state.crossOrgMismatches as unknown as T] };
      }
      if (q.includes('historical_unlinked_price_history_rows')) {
        return {
          rows: [
            {
              historical_unlinked_price_history_rows: state.unlinkedPriceHistoryRows,
            } as unknown as T,
          ],
        };
      }

      // Simulated DDL execution for 0000..0004 up & rollback scripts
      if (q.includes('CREATE TABLE IF NOT EXISTS "audit_logs"') || q.includes('CREATE TABLE "audit_logs"')) {
        markVersionComplete(state, '0000');
        return { rows: [] };
      }
      if (q.includes('ADD CONSTRAINT') && q.includes('suppliers_org_id_uniq')) {
        markVersionComplete(state, '0001');
        return { rows: [] };
      }
      if (q.includes('DROP INDEX IF EXISTS suppliers_org_norm_tax_id_uidx')) {
        unmarkVersion(state, '0001');
        return { rows: [] };
      }
      if (q.includes('organization_monthly_usage') && q.includes('ADD COLUMN IF NOT EXISTS plan_tier')) {
        markVersionComplete(state, '0002');
        return { rows: [] };
      }
      if (q.includes('DROP TABLE IF EXISTS ai_token_usage_logs')) {
        unmarkVersion(state, '0002');
        return { rows: [] };
      }
      if (q.includes('CREATE TABLE IF NOT EXISTS storage_deletion_outbox')) {
        markVersionComplete(state, '0003');
        return { rows: [] };
      }
      if (q.includes('DROP TABLE IF EXISTS storage_deletion_outbox')) {
        unmarkVersion(state, '0003');
        return { rows: [] };
      }
      if (q.includes('ADD COLUMN IF NOT EXISTS is_active')) {
        markVersionComplete(state, '0004');
        return { rows: [] };
      }
      if (q.includes('DROP INDEX IF EXISTS audit_logs_org_created_id_idx')) {
        unmarkVersion(state, '0004');
        return { rows: [] };
      }

      return { rows: [] };
    },
  };

  return {
    async connect() {
      return client;
    },
  };
}

test('migrationRunner manifest files load with valid SHA-256 checksums and statement stripping', () => {
  assert.deepEqual(
    MIGRATION_MANIFEST.map((m) => m.version),
    ['0000', '0001', '0002', '0003', '0004']
  );

  for (const def of MIGRATION_MANIFEST) {
    const loaded = loadMigrationFile(process.cwd(), def.upPath);
    assert.ok(loaded.sql.length > 50);
    assert.match(loaded.checksumSha256, /^[a-f0-9]{64}$/);
    if (def.preflightPath) {
      const pre = loadMigrationFile(process.cwd(), def.preflightPath);
      assert.ok(pre.sql.length > 20);
    }
    if (def.rollbackPath) {
      const rb = loadMigrationFile(process.cwd(), def.rollbackPath);
      assert.ok(rb.sql.length > 20);
      assert.equal(stripExplicitTransactionWrapper(rb.sql).includes('COMMIT;'), false);
    }
  }

  assert.equal(
    computeSha256Hex('SELECT 1;\r\n'),
    computeSha256Hex('SELECT 1;\n'),
    'CRLF and LF line endings should hash identically'
  );
  assert.deepEqual(splitDrizzleStatements('CREATE A;\n--> statement-breakpoint\nCREATE B;\n'), [
    'CREATE A;',
    'CREATE B;',
  ]);
  assert.equal(
    stripExplicitTransactionWrapper('BEGIN;\nALTER TABLE x ADD COLUMN y int;\nCOMMIT;\n'),
    'ALTER TABLE x ADD COLUMN y int;'
  );
});

test('applyAllMigrations applies 0000..0004 cleanly, runs preflight once, strips BEGIN/COMMIT, and is idempotent', async () => {
  const state = createFakeState();
  const pool = createFakePool(state);

  const first = await applyAllMigrations(pool);
  assert.deepEqual(first.appliedVersions, ['0000', '0001', '0002', '0003', '0004']);
  assert.deepEqual(first.skippedVersions, []);
  assert.equal(first.preflightRun, true);
  assert.equal(first.status.healthy, true);
  assert.equal(state.lockAcquiredCount, 1);
  assert.equal(state.lockReleasedCount, 1);
  assert.equal(state.ledger.size, 5);

  const second = await applyAllMigrations(pool);
  assert.deepEqual(second.appliedVersions, []);
  assert.deepEqual(second.skippedVersions, ['0000', '0001', '0002', '0003', '0004']);
  assert.equal(second.preflightRun, false);
  assert.equal(second.status.healthy, true);
});

test('migrationRunner detects advisory lock contention, unrecorded DBs, partial schemas, and checksum drift', async () => {
  // 1. Advisory lock contention
  const lockedState = createFakeState();
  lockedState.lockHeld = true;
  await assert.rejects(
    () => applyAllMigrations(createFakePool(lockedState)),
    (err: unknown) => err instanceof MigrationError && err.code === 'MIGRATION_LOCK_HELD'
  );

  // 2. Unrecorded pre-existing database objects fail closed until baselined
  const unrecordedState = createFakeState();
  for (const v of ['0000', '0001', '0002', '0003', '0004']) {
    markVersionComplete(unrecordedState, v);
  }
  const unrecStatus = await readMigrationsStatus(createFakePool(unrecordedState));
  assert.equal(unrecStatus.healthy, false);
  assert.equal(unrecStatus.versions[0].effectiveState, 'unrecorded_complete');
  await assert.rejects(
    () => applyAllMigrations(createFakePool(unrecordedState)),
    (err: unknown) => err instanceof MigrationError && err.code === 'INVALID_DATABASE_MIGRATION_STATE'
  );

  // Baselining 0000..0004 makes it healthy and idempotent
  const baselined = await baselineMigrationsUpTo(createFakePool(unrecordedState), '0004');
  assert.deepEqual(baselined.baselinedVersions, ['0000', '0001', '0002', '0003', '0004']);
  assert.equal(baselined.status.healthy, true);

  // 3. Partial unrecorded schema fails closed even on baseline
  const partialState = createFakeState();
  markVersionComplete(partialState, '0000');
  partialState.tables.add('organization_monthly_usage'); // half of 0002 only
  const partialStatus = await readMigrationsStatus(createFakePool(partialState));
  assert.equal(partialStatus.healthy, false);
  assert.equal(
    partialStatus.versions.find((v) => v.version === '0002')?.effectiveState,
    'partial_unrecorded'
  );
  await assert.rejects(
    () => baselineMigrationsUpTo(createFakePool(partialState), '0002'),
    (err: unknown) => err instanceof MigrationError && err.code === 'BASELINE_STRUCTURAL_INCOMPLETE'
  );

  // 4. Tampered checksum fails closed
  const checksumState = createFakeState();
  for (const v of ['0000', '0001']) {
    markVersionComplete(checksumState, v);
  }
  checksumState.tables.add('schema_migrations');
  checksumState.ledger.set('0000', {
    version: '0000',
    name: '0000_illegal_major_mapleleaf',
    checksum_sha256: '0'.repeat(64),
    applied_at: new Date().toISOString(),
    execution_ms: 1,
  });
  const chkStatus = await readMigrationsStatus(createFakePool(checksumState));
  assert.equal(chkStatus.healthy, false);
  assert.equal(chkStatus.versions[0].effectiveState, 'checksum_mismatch');
});

test('run0001TenantIntegrityPreflight rejects duplicate supplier names/Tax IDs and cross-org mismatches cleanly', async () => {
  const state = createFakeState();
  state.dupSupplierNames = [{ organization_id: 'org-1', normalized_name: 'acme', cnt: 2 }];
  const pool = createFakePool(state);
  const client = await pool.connect();

  await assert.rejects(
    () => run0001TenantIntegrityPreflight(client),
    (err: unknown) => err instanceof MigrationError && err.code === 'PREFLIGHT_DUPLICATE_SUPPLIER_NAMES'
  );

  state.dupSupplierNames = [];
  state.dupSupplierTaxIds = [{ organization_id: 'org-1', normalized_tax_id: 'gst-1', cnt: 2 }];
  await assert.rejects(
    () => run0001TenantIntegrityPreflight(client),
    (err: unknown) => err instanceof MigrationError && err.code === 'PREFLIGHT_DUPLICATE_SUPPLIER_TAX_IDS'
  );

  state.dupSupplierTaxIds = [];
  state.crossOrgMismatches.bad_quote_supplier = 1;
  await assert.rejects(
    () => run0001TenantIntegrityPreflight(client),
    (err: unknown) => err instanceof MigrationError && err.code === 'PREFLIGHT_CROSS_ORG_MISMATCH'
  );

  state.crossOrgMismatches.bad_quote_supplier = 0;
  state.unlinkedPriceHistoryRows = 3; // Informational only
  const ok = await run0001TenantIntegrityPreflight(client);
  assert.equal(ok.ok, true);
  assert.equal(ok.informationalUnlinkedPriceHistoryRows, 3);
});

test('rollbackMigrationsTo requires confirmation and safely rolls back 0004..0001 to 0000 and re-applies', async () => {
  const state = createFakeState();
  const pool = createFakePool(state);
  await applyAllMigrations(pool);

  await assert.rejects(
    () => rollbackMigrationsTo(pool, '0000'),
    (err: unknown) => err instanceof MigrationError && err.code === 'ROLLBACK_CONFIRMATION_REQUIRED'
  );

  const rb = await rollbackMigrationsTo(pool, '0000', { confirmDestructive: true });
  assert.deepEqual(rb.rolledBackVersions, ['0004', '0003', '0002', '0001']);
  assert.equal(rb.status.healthy, true);
  assert.equal(state.ledger.size, 1);

  const reapplied = await applyAllMigrations(pool);
  assert.deepEqual(reapplied.appliedVersions, ['0001', '0002', '0003', '0004']);
  assert.equal(reapplied.status.healthy, true);
});

test(
  'PG16 Integration: consolidated migrationRunner verifies 0000..0004 ledger, idempotency, 0004 rollback, and re-apply',
  { skip: !isSafeTestDbConfigured() && TEST_DB_SKIP_REASON },
  async () => {
    const { pool } = getTestDbAndPool();

    const pre = await readMigrationsStatus(pool);
    assert.equal(pre.healthy, true);
    assert.equal(pre.ledgerTableExists, true);
    assert.deepEqual(
      pre.versions.map((v) => v.effectiveState),
      ['applied', 'applied', 'applied', 'applied', 'applied']
    );

    const idem = await applyAllMigrations(pool);
    assert.deepEqual(idem.appliedVersions, []);
    assert.deepEqual(idem.skippedVersions, ['0000', '0001', '0002', '0003', '0004']);
    assert.equal(idem.status.healthy, true);

    const rb = await rollbackMigrationsTo(pool, '0003', { confirmDestructive: true });
    assert.deepEqual(rb.rolledBackVersions, ['0004']);
    assert.equal(rb.status.versions[4].effectiveState, 'pending');
    assert.equal(rb.status.healthy, true);

    const reapply = await applyAllMigrations(pool);
    assert.deepEqual(reapply.appliedVersions, ['0004']);
    assert.equal(reapply.status.versions[4].effectiveState, 'applied');
    assert.equal(reapply.status.healthy, true);
  }
);
