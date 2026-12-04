import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertTargetEnvironmentGuard,
  type DeploymentTargetEnv,
  describeRedactedSqlTarget,
  type RedactedSqlTargetSummary,
  TargetSafetyError,
} from './targetGuard.ts';

export interface MigrationClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[] }>;
}

export interface MigrationPool {
  connect(): Promise<MigrationClient & { release(): void }>;
}

export interface MigrationDefinition {
  version: string;
  name: string;
  upPath: string;
  preflightPath?: string;
  rollbackPath?: string;
  requiresStatementBreakpoints?: boolean;
}

export const MIGRATION_ADVISORY_LOCK_ID = 739104285109;

export const MIGRATION_MANIFEST: readonly MigrationDefinition[] = [
  {
    version: '0000',
    name: '0000_illegal_major_mapleleaf',
    upPath: 'drizzle/0000_illegal_major_mapleleaf.sql',
    requiresStatementBreakpoints: true,
  },
  {
    version: '0001',
    name: '0001_tenant_integrity',
    upPath: 'drizzle/0001_tenant_integrity.sql',
    preflightPath: 'drizzle/0001_tenant_integrity_preflight.sql',
    rollbackPath: 'drizzle/0001_tenant_integrity_rollback.sql',
  },
  {
    version: '0002',
    name: '0002_usage_quotas_and_tokens',
    upPath: 'drizzle/0002_usage_quotas_and_tokens.sql',
    rollbackPath: 'drizzle/0002_usage_quotas_and_tokens_rollback.sql',
  },
  {
    version: '0003',
    name: '0003_storage_deletion_outbox',
    upPath: 'drizzle/0003_storage_deletion_outbox.sql',
    rollbackPath: 'drizzle/0003_storage_deletion_outbox_rollback.sql',
  },
  {
    version: '0004',
    name: '0004_supplier_archival_and_audit_index',
    upPath: 'drizzle/0004_supplier_archival_and_audit_index.sql',
    rollbackPath: 'drizzle/0004_supplier_archival_and_audit_index_rollback.sql',
  },
] as const;

export class MigrationError extends Error {
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'MigrationError';
    this.code = code;
    this.details = details;
  }
}

export interface RecordedMigration {
  version: string;
  name: string;
  checksumSha256: string;
  appliedAt: string;
  executionMs: number;
}

export interface MigrationStructuralProbe {
  presentCount: number;
  expectedCount: number;
  missingMarkers: string[];
  presentMarkers: string[];
  classification: 'absent' | 'partial' | 'complete';
}

export interface MigrationVersionStatus {
  version: string;
  name: string;
  checksumSha256: string;
  recorded: RecordedMigration | null;
  checksumMatches: boolean | null;
  structural: MigrationStructuralProbe;
  effectiveState:
    | 'applied'
    | 'pending'
    | 'unrecorded_complete'
    | 'partial_unrecorded'
    | 'partial_recorded'
    | 'checksum_mismatch';
}

export interface MigrationStatusReport {
  ledgerTableExists: boolean;
  versions: MigrationVersionStatus[];
  unknownRecordedVersions: RecordedMigration[];
  healthy: boolean;
  blockingIssues: string[];
}

export interface ApplyMigrationsResult {
  appliedVersions: string[];
  skippedVersions: string[];
  preflightRun: boolean;
  status: MigrationStatusReport;
}

export interface BaselineMigrationsResult {
  baselinedVersions: string[];
  status: MigrationStatusReport;
}

export interface RollbackMigrationsResult {
  rolledBackVersions: string[];
  targetVersion: string;
  status: MigrationStatusReport;
}

export const MIGRATION_ROLLBACK_LIMITATIONS: Readonly<Record<string, string>> = {
  '0000':
    'Irreversible baseline schema: no automated rollback SQL exists. Recovery requires restoring a pre-migration snapshot/PITR clone.',
  '0001':
    'Drops SQL-layer composite tenant foreign keys and per-org unique supplier indexes. Does not delete rows, but weakens DB-level cross-tenant enforcement until re-applied.',
  '0002':
    'DESTRUCTIVE DATA LOSS: drops organization_monthly_usage, ai_extraction_reservations, ai_token_usage_logs, and organizations.plan_tier override columns. Backup/export before rollback.',
  '0003':
    'DESTRUCTIVE DATA LOSS: drops storage_deletion_outbox table and any pending/failed object storage cleanup retry records.',
  '0004':
    'DESTRUCTIVE DATA LOSS: drops suppliers.is_active, suppliers.archived_at, suppliers_org_active_idx, and audit_logs_org_created_id_idx, discarding supplier archival flags.',
};

export interface MigrationDryRunStep {
  version: string;
  name: string;
  effectiveState: MigrationVersionStatus['effectiveState'];
  plannedAction: 'apply' | 'skip_applied' | 'blocked';
  checksumSha256: string;
  upPath: string;
  hasPreflight: boolean;
  rollbackSupported: boolean;
  rollbackPath: string | null;
  rollbackLimitation: string;
}

export interface MigrationDryRunPlan {
  dryRun: true;
  checkedAt: string;
  target: RedactedSqlTargetSummary;
  requestedTarget: DeploymentTargetEnv | null;
  healthy: boolean;
  canApply: boolean;
  pendingVersions: string[];
  steps: MigrationDryRunStep[];
  preflightPreview: {
    executed: boolean;
    ok: boolean | null;
    blockingCode?: string;
    message: string;
    informationalUnlinkedPriceHistoryRows?: number;
  };
  backupPrerequisites: string[];
  rollbackLimitations: string[];
  blockingIssues: string[];
}

const EXPECTED_0000_TABLES = [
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
] as const;

const EXPECTED_0001_CONSTRAINTS = [
  { table: 'suppliers', name: 'suppliers_org_id_uniq' },
  { table: 'catalog_items', name: 'catalog_items_org_id_uniq' },
  { table: 'rfqs', name: 'rfqs_org_id_uniq' },
  { table: 'rfq_items', name: 'rfq_items_org_id_uniq' },
  { table: 'stored_documents', name: 'stored_documents_org_id_uniq' },
  { table: 'quotations', name: 'quotations_org_id_uniq' },
  { table: 'quotation_lines', name: 'quotation_lines_org_id_uniq' },
  { table: 'awards', name: 'awards_org_id_uniq' },
  { table: 'catalog_items', name: 'catalog_items_org_last_supplier_fk' },
  { table: 'rfq_items', name: 'rfq_items_org_rfq_fk' },
  { table: 'rfq_items', name: 'rfq_items_org_catalog_fk' },
  { table: 'quotations', name: 'quotations_org_rfq_fk' },
  { table: 'quotations', name: 'quotations_org_supplier_fk' },
  { table: 'quotations', name: 'quotations_org_document_fk' },
  { table: 'quotation_lines', name: 'quotation_lines_org_quote_fk' },
  { table: 'quotation_lines', name: 'quotation_lines_org_rfq_item_fk' },
  { table: 'awards', name: 'awards_org_rfq_fk' },
  { table: 'award_allocations', name: 'award_allocations_org_award_fk' },
  { table: 'award_allocations', name: 'award_allocations_org_rfq_item_fk' },
  { table: 'award_allocations', name: 'award_allocations_org_quote_fk' },
  { table: 'award_allocations', name: 'award_allocations_org_qline_fk' },
  { table: 'award_allocations', name: 'award_allocations_org_supplier_fk' },
  { table: 'price_history', name: 'price_history_org_catalog_fk' },
] as const;

const EXPECTED_0001_INDEXES = [
  'suppliers_org_norm_name_uidx',
  'suppliers_org_norm_tax_id_uidx',
] as const;

export function normalizeSqlLineEndings(raw: string): string {
  return raw.replace(/\r\n/g, '\n');
}

export function computeSha256Hex(content: string): string {
  return crypto.createHash('sha256').update(normalizeSqlLineEndings(content), 'utf8').digest('hex');
}

export function splitDrizzleStatements(rawSql: string): string[] {
  return normalizeSqlLineEndings(rawSql)
    .split('--> statement-breakpoint')
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);
}

export function stripExplicitTransactionWrapper(rawSql: string): string {
  const lines = normalizeSqlLineEndings(rawSql).split('\n');
  const filtered: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:BEGIN|START TRANSACTION|COMMIT);?$/i.test(trimmed)) {
      continue;
    }
    filtered.push(line);
  }
  return filtered.join('\n').trim();
}

export function resolveMigrationFilePath(rootDir: string, relativePath: string): string {
  const resolved = path.resolve(rootDir, relativePath);
  if (!fs.existsSync(resolved)) {
    throw new MigrationError(
      'MIGRATION_FILE_MISSING',
      `Required migration file not found: ${relativePath}`
    );
  }
  return resolved;
}

export function loadMigrationFile(rootDir: string, relativePath: string): {
  sql: string;
  checksumSha256: string;
} {
  const fullPath = resolveMigrationFilePath(rootDir, relativePath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return {
    sql: normalizeSqlLineEndings(raw),
    checksumSha256: computeSha256Hex(raw),
  };
}

function classifyMarkers(
  presentMarkers: string[],
  missingMarkers: string[]
): MigrationStructuralProbe {
  const expectedCount = presentMarkers.length + missingMarkers.length;
  const presentCount = presentMarkers.length;
  const classification: MigrationStructuralProbe['classification'] =
    presentCount === 0
      ? 'absent'
      : missingMarkers.length === 0
        ? 'complete'
        : 'partial';
  return {
    presentCount,
    expectedCount,
    missingMarkers,
    presentMarkers,
    classification,
  };
}

async function fetchExistingTables(client: MigrationClient): Promise<Set<string>> {
  const res = await client.query<{ tablename: string }>(
    `SELECT tablename
     FROM pg_tables
     WHERE schemaname = 'public'`
  );
  return new Set(res.rows.map((r) => String(r.tablename)));
}

async function fetchExistingIndexes(client: MigrationClient): Promise<Set<string>> {
  const res = await client.query<{ indexname: string }>(
    `SELECT indexname
     FROM pg_indexes
     WHERE schemaname = 'public'`
  );
  return new Set(res.rows.map((r) => String(r.indexname)));
}

async function fetchExistingConstraints(client: MigrationClient): Promise<Set<string>> {
  const res = await client.query<{ table_name: string; constraint_name: string }>(
    `SELECT c.relname AS table_name, con.conname AS constraint_name
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'`
  );
  return new Set(res.rows.map((r) => `${r.table_name}.${r.constraint_name}`));
}

async function fetchExistingColumns(client: MigrationClient): Promise<Set<string>> {
  const res = await client.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'`
  );
  return new Set(res.rows.map((r) => `${r.table_name}.${r.column_name}`));
}

function probeVersionStructure(
  version: string,
  tables: Set<string>,
  indexes: Set<string>,
  constraints: Set<string>,
  columns: Set<string>
): MigrationStructuralProbe {
  const present: string[] = [];
  const missing: string[] = [];

  const check = (marker: string, ok: boolean) => {
    if (ok) present.push(marker);
    else missing.push(marker);
  };

  switch (version) {
    case '0000': {
      for (const tbl of EXPECTED_0000_TABLES) {
        check(`table:${tbl}`, tables.has(tbl));
      }
      break;
    }
    case '0001': {
      for (const con of EXPECTED_0001_CONSTRAINTS) {
        check(`constraint:${con.table}.${con.name}`, constraints.has(`${con.table}.${con.name}`));
      }
      for (const idx of EXPECTED_0001_INDEXES) {
        check(`index:${idx}`, indexes.has(idx));
      }
      break;
    }
    case '0002': {
      check('column:organizations.plan_tier', columns.has('organizations.plan_tier'));
      check(
        'column:organizations.monthly_extraction_limit_override',
        columns.has('organizations.monthly_extraction_limit_override')
      );
      check(
        'column:organizations.storage_limit_bytes_override',
        columns.has('organizations.storage_limit_bytes_override')
      );
      check('table:organization_monthly_usage', tables.has('organization_monthly_usage'));
      check('index:org_monthly_usage_org_period_uidx', indexes.has('org_monthly_usage_org_period_uidx'));
      check('table:ai_extraction_reservations', tables.has('ai_extraction_reservations'));
      check('index:ai_reservations_org_status_exp_idx', indexes.has('ai_reservations_org_status_exp_idx'));
      check('index:ai_reservations_org_idemp_uidx', indexes.has('ai_reservations_org_idemp_uidx'));
      check('table:ai_token_usage_logs', tables.has('ai_token_usage_logs'));
      check('index:ai_token_usage_org_created_idx', indexes.has('ai_token_usage_org_created_idx'));
      break;
    }
    case '0003': {
      check('table:storage_deletion_outbox', tables.has('storage_deletion_outbox'));
      check('index:storage_deletion_outbox_pkey', indexes.has('storage_deletion_outbox_pkey'));
      check('index:storage_del_outbox_status_retry_idx', indexes.has('storage_del_outbox_status_retry_idx'));
      check('index:storage_del_outbox_org_status_idx', indexes.has('storage_del_outbox_org_status_idx'));
      check('index:storage_del_outbox_doc_uidx', indexes.has('storage_del_outbox_doc_uidx'));
      break;
    }
    case '0004': {
      check('column:suppliers.is_active', columns.has('suppliers.is_active'));
      check('column:suppliers.archived_at', columns.has('suppliers.archived_at'));
      check('index:suppliers_org_active_idx', indexes.has('suppliers_org_active_idx'));
      check('index:audit_logs_org_created_id_idx', indexes.has('audit_logs_org_created_id_idx'));
      break;
    }
    default:
      throw new MigrationError('UNKNOWN_MIGRATION_VERSION', `Unknown migration version: ${version}`);
  }

  return classifyMarkers(present, missing);
}

export async function ensureSchemaMigrationsLedger(client: MigrationClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      checksum_sha256 text NOT NULL,
      applied_at timestamp with time zone NOT NULL DEFAULT now(),
      execution_ms integer NOT NULL DEFAULT 0
    )
  `);
}

export async function inspectMigrationsStatus(
  client: MigrationClient,
  options: { rootDir?: string } = {}
): Promise<MigrationStatusReport> {
  const rootDir = options.rootDir ?? process.cwd();
  const [tables, indexes, constraints, columns] = await Promise.all([
    fetchExistingTables(client),
    fetchExistingIndexes(client),
    fetchExistingConstraints(client),
    fetchExistingColumns(client),
  ]);

  const ledgerTableExists = tables.has('schema_migrations');
  const recordedMap = new Map<string, RecordedMigration>();
  const unknownRecordedVersions: RecordedMigration[] = [];
  const manifestVersions = new Set(MIGRATION_MANIFEST.map((m) => m.version));

  if (ledgerTableExists) {
    const ledgerRows = await client.query<{
      version: string;
      name: string;
      checksum_sha256: string;
      applied_at: string | Date;
      execution_ms: number;
    }>(
      `SELECT version, name, checksum_sha256, applied_at, execution_ms
       FROM public.schema_migrations
       ORDER BY version ASC`
    );

    for (const row of ledgerRows.rows) {
      const rec: RecordedMigration = {
        version: String(row.version),
        name: String(row.name),
        checksumSha256: String(row.checksum_sha256),
        appliedAt:
          row.applied_at instanceof Date
            ? row.applied_at.toISOString()
            : String(row.applied_at),
        executionMs: Number(row.execution_ms ?? 0),
      };
      if (manifestVersions.has(rec.version)) {
        recordedMap.set(rec.version, rec);
      } else {
        unknownRecordedVersions.push(rec);
      }
    }
  }

  const blockingIssues: string[] = [];
  if (unknownRecordedVersions.length > 0) {
    blockingIssues.push(
      `Unknown migration version(s) recorded in schema_migrations: ${unknownRecordedVersions
        .map((u) => u.version)
        .join(', ')}`
    );
  }

  const versions: MigrationVersionStatus[] = [];
  for (const def of MIGRATION_MANIFEST) {
    const file = loadMigrationFile(rootDir, def.upPath);
    const recorded = recordedMap.get(def.version) ?? null;
    const structural = probeVersionStructure(def.version, tables, indexes, constraints, columns);
    const checksumMatches = recorded ? recorded.checksumSha256 === file.checksumSha256 : null;

    let effectiveState: MigrationVersionStatus['effectiveState'];
    if (recorded) {
      if (!checksumMatches) {
        effectiveState = 'checksum_mismatch';
        blockingIssues.push(
          `Checksum mismatch for recorded migration ${def.version} (${def.name}): db=${recorded.checksumSha256} file=${file.checksumSha256}`
        );
      } else if (structural.classification !== 'complete') {
        effectiveState = 'partial_recorded';
        blockingIssues.push(
          `Migration ${def.version} (${def.name}) is recorded in schema_migrations, but database objects are ${structural.classification} (missing: ${structural.missingMarkers.join(', ')})`
        );
      } else {
        effectiveState = 'applied';
      }
    } else if (structural.classification === 'absent') {
      effectiveState = 'pending';
    } else if (structural.classification === 'complete') {
      effectiveState = 'unrecorded_complete';
      blockingIssues.push(
        `Migration ${def.version} (${def.name}) objects already exist in the database without a schema_migrations ledger entry. Verify schema integrity and use --baseline=${def.version} if intentionally pre-applied.`
      );
    } else {
      effectiveState = 'partial_unrecorded';
      blockingIssues.push(
        `Partial/corrupt unrecorded state detected for migration ${def.version} (${def.name}): present=${structural.presentCount}/${structural.expectedCount}; missing=${structural.missingMarkers.join(', ')}`
      );
    }

    versions.push({
      version: def.version,
      name: def.name,
      checksumSha256: file.checksumSha256,
      recorded,
      checksumMatches,
      structural,
      effectiveState,
    });
  }

  // Also ensure no out-of-order ledger holes (e.g. 0002 applied while 0001 pending)
  let seenNonApplied = false;
  for (const v of versions) {
    if (v.effectiveState === 'pending') {
      seenNonApplied = true;
    } else if (v.effectiveState === 'applied' && seenNonApplied) {
      blockingIssues.push(
        `Out-of-order migration ledger detected: ${v.version} is applied while an earlier migration is pending.`
      );
    }
  }

  return {
    ledgerTableExists,
    versions,
    unknownRecordedVersions,
    healthy: blockingIssues.length === 0,
    blockingIssues,
  };
}

export async function run0001TenantIntegrityPreflight(
  client: MigrationClient,
  rootDir = process.cwd()
): Promise<{ ok: true; informationalUnlinkedPriceHistoryRows: number }> {
  // Verify the SQL file is present alongside the programmatic checks
  resolveMigrationFilePath(rootDir, 'drizzle/0001_tenant_integrity_preflight.sql');

  const dupNames = await client.query<{
    organization_id: string;
    normalized_name: string;
    cnt: string | number;
  }>(`
    SELECT organization_id, lower(btrim(name)) AS normalized_name, COUNT(*) AS cnt
    FROM suppliers
    GROUP BY organization_id, lower(btrim(name))
    HAVING COUNT(*) > 1
    LIMIT 10
  `);
  if (dupNames.rows.length > 0) {
    throw new MigrationError(
      'PREFLIGHT_DUPLICATE_SUPPLIER_NAMES',
      `0001 preflight blocked: found ${dupNames.rows.length} duplicate supplier normalized name group(s). Clean duplicates before applying 0001.`,
      { sample: dupNames.rows }
    );
  }

  const dupTaxIds = await client.query<{
    organization_id: string;
    normalized_tax_id: string;
    cnt: string | number;
  }>(`
    SELECT organization_id, lower(btrim(tax_id)) AS normalized_tax_id, COUNT(*) AS cnt
    FROM suppliers
    WHERE btrim(tax_id) <> ''
    GROUP BY organization_id, lower(btrim(tax_id))
    HAVING COUNT(*) > 1
    LIMIT 10
  `);
  if (dupTaxIds.rows.length > 0) {
    throw new MigrationError(
      'PREFLIGHT_DUPLICATE_SUPPLIER_TAX_IDS',
      `0001 preflight blocked: found ${dupTaxIds.rows.length} duplicate supplier normalized Tax ID/GSTIN group(s). Clean duplicates before applying 0001.`,
      { sample: dupTaxIds.rows }
    );
  }

  const crossOrg = await client.query<Record<string, string | number>>(`
    SELECT
      (SELECT COUNT(*) FROM catalog_items c
       JOIN suppliers s ON s.id = c.last_supplier_id
       WHERE c.last_supplier_id IS NOT NULL AND c.organization_id <> s.organization_id) AS bad_catalog_supplier,
      (SELECT COUNT(*) FROM rfq_items ri
       JOIN rfqs r ON r.id = ri.rfq_id
       WHERE ri.organization_id <> r.organization_id) AS bad_rfq_item_rfq,
      (SELECT COUNT(*) FROM rfq_items ri
       JOIN catalog_items c ON c.id = ri.item_id
       WHERE ri.item_id IS NOT NULL AND ri.organization_id <> c.organization_id) AS bad_rfq_item_catalog,
      (SELECT COUNT(*) FROM quotations q
       JOIN rfqs r ON r.id = q.rfq_id
       WHERE q.organization_id <> r.organization_id) AS bad_quote_rfq,
      (SELECT COUNT(*) FROM quotations q
       JOIN suppliers s ON s.id = q.supplier_id
       WHERE q.organization_id <> s.organization_id) AS bad_quote_supplier,
      (SELECT COUNT(*) FROM quotations q
       JOIN stored_documents d ON d.id = q.document_id
       WHERE q.document_id IS NOT NULL AND q.organization_id <> d.organization_id) AS bad_quote_doc,
      (SELECT COUNT(*) FROM quotation_lines ql
       JOIN quotations q ON q.id = ql.quotation_id
       WHERE ql.organization_id <> q.organization_id) AS bad_qline_quote,
      (SELECT COUNT(*) FROM quotation_lines ql
       JOIN rfq_items ri ON ri.id = ql.rfq_item_id
       WHERE ql.rfq_item_id IS NOT NULL AND ql.organization_id <> ri.organization_id) AS bad_qline_rfq_item,
      (SELECT COUNT(*) FROM awards a
       JOIN rfqs r ON r.id = a.rfq_id
       WHERE a.organization_id <> r.organization_id) AS bad_award_rfq,
      (SELECT COUNT(*) FROM award_allocations al
       JOIN awards a ON a.id = al.award_id
       WHERE al.organization_id <> a.organization_id) AS bad_alloc_award,
      (SELECT COUNT(*) FROM award_allocations al
       JOIN rfq_items ri ON ri.id = al.rfq_item_id
       WHERE al.organization_id <> ri.organization_id) AS bad_alloc_rfq_item,
      (SELECT COUNT(*) FROM award_allocations al
       JOIN quotations q ON q.id = al.quotation_id
       WHERE al.organization_id <> q.organization_id) AS bad_alloc_quote,
      (SELECT COUNT(*) FROM award_allocations al
       JOIN quotation_lines ql ON ql.id = al.quotation_line_id
       WHERE al.organization_id <> ql.organization_id) AS bad_alloc_qline,
      (SELECT COUNT(*) FROM award_allocations al
       JOIN suppliers s ON s.id = al.supplier_id
       WHERE al.organization_id <> s.organization_id) AS bad_alloc_supplier,
      (SELECT COUNT(*) FROM price_history ph
       JOIN catalog_items c ON c.id = ph.catalog_item_id
       WHERE ph.organization_id <> c.organization_id) AS bad_price_history_catalog
  `);

  const row = crossOrg.rows[0] ?? {};
  const mismatches = Object.entries(row)
    .map(([k, v]) => [k, Number(v)] as const)
    .filter(([, count]) => !Number.isFinite(count) || count > 0);
  if (mismatches.length > 0) {
    throw new MigrationError(
      'PREFLIGHT_CROSS_ORG_MISMATCH',
      `0001 preflight blocked: cross-organization parent/child mismatches detected: ${mismatches
        .map(([k, c]) => `${k}=${c}`)
        .join(', ')}`,
      { mismatches: Object.fromEntries(mismatches) }
    );
  }

  const info = await client.query<{ historical_unlinked_price_history_rows: string | number }>(`
    SELECT COUNT(*) AS historical_unlinked_price_history_rows
    FROM price_history ph
    WHERE NOT EXISTS (
      SELECT 1 FROM rfqs r WHERE r.id = ph.rfq_id AND r.organization_id = ph.organization_id
    )
    OR NOT EXISTS (
      SELECT 1 FROM suppliers s WHERE s.id = ph.supplier_id AND s.organization_id = ph.organization_id
    )
  `);

  return {
    ok: true,
    informationalUnlinkedPriceHistoryRows: Number(
      info.rows[0]?.historical_unlinked_price_history_rows ?? 0
    ),
  };
}

async function withAdvisoryLock<T>(
  pool: MigrationPool,
  fn: (client: MigrationClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    const lockRes = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [MIGRATION_ADVISORY_LOCK_ID]
    );
    if (!lockRes.rows[0]?.acquired) {
      throw new MigrationError(
        'MIGRATION_LOCK_HELD',
        'Another migration runner process currently holds the PostgreSQL schema migration advisory lock.'
      );
    }
    try {
      return await fn(client);
    } finally {
      await client
        .query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID])
        .catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

export async function applyAllMigrations(
  pool: MigrationPool,
  options: { rootDir?: string } = {}
): Promise<ApplyMigrationsResult> {
  const rootDir = options.rootDir ?? process.cwd();
  return withAdvisoryLock(pool, async (client) => {
    const preStatus = await inspectMigrationsStatus(client, { rootDir });
    if (!preStatus.healthy) {
      throw new MigrationError(
        'INVALID_DATABASE_MIGRATION_STATE',
        `Cannot apply migrations because database state has blocking issues:\n- ${preStatus.blockingIssues.join(
          '\n- '
        )}`,
        { status: preStatus }
      );
    }

    await ensureSchemaMigrationsLedger(client);

    const appliedVersions: string[] = [];
    const skippedVersions: string[] = [];
    let preflightRun = false;

    for (const def of MIGRATION_MANIFEST) {
      const currentStatus = preStatus.versions.find((v) => v.version === def.version)!;
      if (currentStatus.effectiveState === 'applied') {
        skippedVersions.push(def.version);
        continue;
      }

      if (def.preflightPath) {
        await run0001TenantIntegrityPreflight(client, rootDir);
        preflightRun = true;
      }

      const file = loadMigrationFile(rootDir, def.upPath);
      const started = Date.now();
      await client.query('BEGIN');
      try {
        if (def.requiresStatementBreakpoints) {
          const statements = splitDrizzleStatements(file.sql);
          for (const stmt of statements) {
            await client.query(stmt);
          }
        } else {
          const bodySql = stripExplicitTransactionWrapper(file.sql);
          if (bodySql.length > 0) {
            await client.query(bodySql);
          }
        }
        const elapsedMs = Math.max(0, Date.now() - started);
        await client.query(
          `INSERT INTO public.schema_migrations (version, name, checksum_sha256, execution_ms)
           VALUES ($1, $2, $3, $4)`,
          [def.version, def.name, file.checksumSha256, elapsedMs]
        );
        await client.query('COMMIT');
        appliedVersions.push(def.version);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new MigrationError(
          'MIGRATION_APPLY_FAILED',
          `Failed applying migration ${def.version} (${def.name}): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    const finalStatus = await inspectMigrationsStatus(client, { rootDir });
    if (!finalStatus.healthy) {
      throw new MigrationError(
        'POST_MIGRATION_VERIFICATION_FAILED',
        `Post-migration structural verification failed:\n- ${finalStatus.blockingIssues.join('\n- ')}`,
        { status: finalStatus }
      );
    }

    return {
      appliedVersions,
      skippedVersions,
      preflightRun,
      status: finalStatus,
    };
  });
}

export async function baselineMigrationsUpTo(
  pool: MigrationPool,
  targetVersion: string,
  options: { rootDir?: string } = {}
): Promise<BaselineMigrationsResult> {
  const rootDir = options.rootDir ?? process.cwd();
  const targetIndex = MIGRATION_MANIFEST.findIndex((m) => m.version === targetVersion);
  if (targetIndex === -1) {
    throw new MigrationError(
      'UNKNOWN_MIGRATION_VERSION',
      `Unknown baseline version "${targetVersion}". Valid versions: ${MIGRATION_MANIFEST.map(
        (m) => m.version
      ).join(', ')}`
    );
  }

  return withAdvisoryLock(pool, async (client) => {
    const preStatus = await inspectMigrationsStatus(client, { rootDir });
    const targetSlice = preStatus.versions.slice(0, targetIndex + 1);
    const toBaseline: MigrationVersionStatus[] = [];

    for (const v of targetSlice) {
      if (v.effectiveState === 'applied') {
        continue;
      }
      if (v.effectiveState === 'checksum_mismatch') {
        throw new MigrationError(
          'BASELINE_CHECKSUM_MISMATCH',
          `Cannot baseline ${v.version}: recorded checksum (${v.recorded?.checksumSha256}) differs from ${v.checksumSha256}.`
        );
      }
      if (v.effectiveState !== 'unrecorded_complete') {
        throw new MigrationError(
          'BASELINE_STRUCTURAL_INCOMPLETE',
          `Cannot baseline ${v.version} (${v.name}): state is "${v.effectiveState}" (present ${v.structural.presentCount}/${v.structural.expectedCount}; missing: ${v.structural.missingMarkers.join(', ') || 'none'}).`
        );
      }
      toBaseline.push(v);
    }

    // Ensure no version AFTER targetVersion already appears recorded or applied unrecorded
    const beyondSlice = preStatus.versions.slice(targetIndex + 1);
    for (const v of beyondSlice) {
      if (v.effectiveState !== 'pending') {
        throw new MigrationError(
          'BASELINE_TARGET_TOO_LOW',
          `Cannot baseline only up to ${targetVersion} because later migration ${v.version} is already in state "${v.effectiveState}".`
        );
      }
    }

    await ensureSchemaMigrationsLedger(client);
    const baselinedVersions: string[] = [];

    await client.query('BEGIN');
    try {
      for (const v of toBaseline) {
        await client.query(
          `INSERT INTO public.schema_migrations (version, name, checksum_sha256, execution_ms)
           VALUES ($1, $2, $3, 0)`,
          [v.version, v.name, v.checksumSha256]
        );
        baselinedVersions.push(v.version);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    }

    const status = await inspectMigrationsStatus(client, { rootDir });
    if (!status.healthy) {
      throw new MigrationError(
        'POST_BASELINE_VERIFICATION_FAILED',
        `Post-baseline verification failed:\n- ${status.blockingIssues.join('\n- ')}`,
        { status }
      );
    }

    return {
      baselinedVersions,
      status,
    };
  });
}

export async function rollbackMigrationsTo(
  pool: MigrationPool,
  targetVersion: string,
  options: { rootDir?: string; confirmDestructive?: boolean } = {}
): Promise<RollbackMigrationsResult> {
  const rootDir = options.rootDir ?? process.cwd();
  if (!options.confirmDestructive) {
    throw new MigrationError(
      'ROLLBACK_CONFIRMATION_REQUIRED',
      'Rollback drops tables/columns/constraints and requires explicit confirmDestructive=true (--confirm-destructive-rollback).'
    );
  }
  const targetIndex = MIGRATION_MANIFEST.findIndex((m) => m.version === targetVersion);
  if (targetIndex === -1) {
    throw new MigrationError(
      'UNKNOWN_MIGRATION_VERSION',
      `Unknown rollback target version "${targetVersion}".`
    );
  }

  return withAdvisoryLock(pool, async (client) => {
    const preStatus = await inspectMigrationsStatus(client, { rootDir });
    if (!preStatus.healthy) {
      throw new MigrationError(
        'INVALID_DATABASE_MIGRATION_STATE',
        `Cannot rollback while database migration state has blocking issues:\n- ${preStatus.blockingIssues.join(
          '\n- '
        )}`,
        { status: preStatus }
      );
    }

    const rolledBackVersions: string[] = [];
    for (let i = MIGRATION_MANIFEST.length - 1; i > targetIndex; i--) {
      const def = MIGRATION_MANIFEST[i];
      const st = preStatus.versions[i];
      if (st.effectiveState !== 'applied') {
        continue;
      }
      if (!def.rollbackPath) {
        throw new MigrationError(
          'ROLLBACK_UNSUPPORTED',
          `Migration ${def.version} (${def.name}) has no reversible rollback script.`
        );
      }
      const rbFile = loadMigrationFile(rootDir, def.rollbackPath);
      const bodySql = stripExplicitTransactionWrapper(rbFile.sql);

      await client.query('BEGIN');
      try {
        if (bodySql.length > 0) {
          await client.query(bodySql);
        }
        await client.query('DELETE FROM public.schema_migrations WHERE version = $1', [def.version]);
        await client.query('COMMIT');
        rolledBackVersions.push(def.version);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new MigrationError(
          'MIGRATION_ROLLBACK_FAILED',
          `Failed rolling back ${def.version} (${def.name}): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    const status = await inspectMigrationsStatus(client, { rootDir });
    if (!status.healthy) {
      throw new MigrationError(
        'POST_ROLLBACK_VERIFICATION_FAILED',
        `Post-rollback verification failed:\n- ${status.blockingIssues.join('\n- ')}`,
        { status }
      );
    }

    return {
      rolledBackVersions,
      targetVersion,
      status,
    };
  });
}

export async function readMigrationsStatus(
  pool: MigrationPool,
  options: { rootDir?: string } = {}
): Promise<MigrationStatusReport> {
  const client = await pool.connect();
  try {
    return await inspectMigrationsStatus(client, options);
  } finally {
    client.release();
  }
}

export function assertMigrationTargetSafety(params: {
  operation: 'status' | 'dry-run' | 'apply' | 'baseline' | 'rollback-to';
  requestedTarget?: DeploymentTargetEnv;
  confirmBackupId?: string;
  confirmProduction?: boolean;
  env?: Record<string, string | undefined>;
}): RedactedSqlTargetSummary {
  const mutating =
    params.operation === 'apply' ||
    params.operation === 'baseline' ||
    params.operation === 'rollback-to';
  try {
    return assertTargetEnvironmentGuard({
      operation: `db:migrate:${params.operation}`,
      mutating,
      requestedTarget: params.requestedTarget,
      confirmBackupId: params.confirmBackupId,
      confirmProduction: params.confirmProduction,
      requireBackupForRemote: true,
      env: params.env,
    });
  } catch (err) {
    if (err instanceof TargetSafetyError) {
      throw new MigrationError(err.code, err.message);
    }
    throw err;
  }
}

export async function planMigrations(
  pool: MigrationPool,
  options: {
    rootDir?: string;
    requestedTarget?: DeploymentTargetEnv;
    env?: Record<string, string | undefined>;
  } = {}
): Promise<MigrationDryRunPlan> {
  const rootDir = options.rootDir ?? process.cwd();
  const env = options.env ?? process.env;
  const target = describeRedactedSqlTarget(env);
  if (options.requestedTarget && target.targetClass !== 'unconfigured') {
    assertMigrationTargetSafety({
      operation: 'dry-run',
      requestedTarget: options.requestedTarget,
      env,
    });
  }

  const client = await pool.connect();
  try {
    const status = await inspectMigrationsStatus(client, { rootDir });
    const steps: MigrationDryRunStep[] = MIGRATION_MANIFEST.map((def) => {
      const st = status.versions.find((v) => v.version === def.version)!;
      const plannedAction: MigrationDryRunStep['plannedAction'] =
        st.effectiveState === 'applied'
          ? 'skip_applied'
          : st.effectiveState === 'pending' && status.healthy
            ? 'apply'
            : 'blocked';
      return {
        version: def.version,
        name: def.name,
        effectiveState: st.effectiveState,
        plannedAction,
        checksumSha256: st.checksumSha256,
        upPath: def.upPath,
        hasPreflight: Boolean(def.preflightPath),
        rollbackSupported: Boolean(def.rollbackPath),
        rollbackPath: def.rollbackPath ?? null,
        rollbackLimitation:
          MIGRATION_ROLLBACK_LIMITATIONS[def.version] ||
          'No automated rollback documentation registered.',
      };
    });

    const st0000 = status.versions.find((v) => v.version === '0000');
    const st0001 = status.versions.find((v) => v.version === '0001');
    let preflightPreview: MigrationDryRunPlan['preflightPreview'];

    if (st0001?.effectiveState === 'applied') {
      preflightPreview = {
        executed: false,
        ok: true,
        message: 'Migration 0001 is already applied; tenant-integrity preflight skipped.',
      };
    } else if (
      st0000 &&
      (st0000.effectiveState === 'applied' || st0000.structural.classification === 'complete')
    ) {
      try {
        const pre = await run0001TenantIntegrityPreflight(client, rootDir);
        preflightPreview = {
          executed: true,
          ok: true,
          message: `Read-only 0001 tenant-integrity preflight passed (0 blocking duplicates or cross-org mismatches; informational unlinked price_history rows=${pre.informationalUnlinkedPriceHistoryRows}).`,
          informationalUnlinkedPriceHistoryRows: pre.informationalUnlinkedPriceHistoryRows,
        };
      } catch (err) {
        if (err instanceof MigrationError) {
          preflightPreview = {
            executed: true,
            ok: false,
            blockingCode: err.code,
            message: err.message,
          };
        } else {
          throw err;
        }
      }
    } else {
      preflightPreview = {
        executed: false,
        ok: null,
        message:
          '0000 baseline tables are not present yet; 0001 read-only preflight will run automatically during --apply before 0001 DDL executes.',
      };
    }

    const pendingVersions = steps
      .filter((s) => s.plannedAction === 'apply')
      .map((s) => s.version);

    const blockingIssues = [...status.blockingIssues];
    if (preflightPreview.ok === false) {
      blockingIssues.push(preflightPreview.message);
    }

    return {
      dryRun: true,
      checkedAt: new Date().toISOString(),
      target,
      requestedTarget: options.requestedTarget ?? null,
      healthy: status.healthy,
      canApply: status.healthy && preflightPreview.ok !== false,
      pendingVersions,
      steps,
      preflightPreview,
      backupPrerequisites: [
        'Capture and verify an on-demand Cloud SQL backup (gcloud sql backups create --instance=<INSTANCE>) before running --apply or --rollback-to.',
        'Pass --confirm-backup-id=<BACKUP_ID> alongside --target=staging (or --target=production --confirm-production) for remote/Cloud SQL writes.',
        'Verify automated daily backups and 7-day PITR are enabled on the target instance.',
      ],
      rollbackLimitations: MIGRATION_MANIFEST.map(
        (m) => `${m.version}: ${MIGRATION_ROLLBACK_LIMITATIONS[m.version]}`
      ),
      blockingIssues,
    };
  } finally {
    client.release();
  }
}
