import 'dotenv/config';
import {
  assertDirectPostgresForAdvisoryLocks,
  db,
  isSqlEnvConfigured,
  pool,
} from '../src/db/index.ts';
import { runScheduledMaintenance } from '../server/maintenance.ts';
import { logEvent } from '../server/monitoring.ts';
import { createObjectStorageProvider } from '../server/objectStorage.ts';
import { normalizeOptionalEnvValue, redactSensitiveText } from '../server/security.ts';

async function main() {
  if (!isSqlEnvConfigured()) {
    logEvent('error', 'ops_maintenance_cli_misconfigured', {
      error: 'SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured.',
    });
    process.exit(1);
  }
  assertDirectPostgresForAdvisoryLocks(process.env, 'ops:maintenance');
  const batchArg = process.argv.slice(2).find((a) => a.startsWith('--batch-size='));
  const rawBatch = batchArg
    ? batchArg.split('=')[1]
    : normalizeOptionalEnvValue(process.env.MAINTENANCE_BATCH_SIZE);
  const batchSize = rawBatch ? Number(rawBatch) : undefined;
  const storageProvider = createObjectStorageProvider();
  const summary = await runScheduledMaintenance({
    db,
    storageProvider,
    lockPool: pool,
    batchSize: batchSize !== undefined && Number.isFinite(batchSize) ? batchSize : undefined,
  });
  console.log(JSON.stringify(summary, null, 2));
  if (summary.errors.length > 0) {
    logEvent('error', 'ops_maintenance_cli_partial_failure', {
      durationMs: summary.durationMs,
      errorCount: summary.errors.length,
    });
    process.exitCode = 1;
  } else {
    logEvent('info', 'ops_maintenance_cli_succeeded', {
      durationMs: summary.durationMs,
      skippedBecauseLocked: Boolean(summary.skippedBecauseLocked),
    });
  }
}

main()
  .catch((err) => {
    const safeMsg = redactSensitiveText(err instanceof Error ? err.message : String(err));
    logEvent('error', 'ops_maintenance_cli_failed', { error: safeMsg });
    console.error('Maintenance failed:', safeMsg);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
  });
