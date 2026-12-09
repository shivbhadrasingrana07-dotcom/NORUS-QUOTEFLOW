import 'dotenv/config';
import { assertDirectPostgresForAdvisoryLocks, isSqlEnvConfigured, pool } from '../src/db/index.ts';
import {
  applyAllMigrations,
  assertMigrationTargetSafety,
  baselineMigrationsUpTo,
  MIGRATION_ROLLBACK_LIMITATIONS,
  MigrationError,
  planMigrations,
  readMigrationsStatus,
  rollbackMigrationsTo,
} from '../server/migrationRunner.ts';
import { redactSensitiveText } from '../server/security.ts';
import {
  describeRedactedSqlTarget,
  parseDeploymentTargetFlag,
  TargetSafetyError,
} from '../server/targetGuard.ts';

function printUsage(): void {
  console.log(`NORUS QUOTEFLOW PostgreSQL Migration CLI

Usage:
  tsx scripts/apply-pg-migrations.ts [--status] [--target=<local|staging|production>]
  tsx scripts/apply-pg-migrations.ts --dry-run [--target=<local|staging|production>]
  tsx scripts/apply-pg-migrations.ts --apply [--target=staging --confirm-backup-id=<id>]
  tsx scripts/apply-pg-migrations.ts --baseline=<0000|0001|0002|0003|0004> [--target=staging --confirm-backup-id=<id>]
  tsx scripts/apply-pg-migrations.ts --rollback-to=<0000|0001|0002|0003> --confirm-destructive-rollback [--target=staging --confirm-backup-id=<id>]

Safety Guards:
  - Non-loopback / Cloud SQL / staging targets refuse mutating commands (--apply, --baseline,
    --rollback-to) unless BOTH --target=<staging|production> and --confirm-backup-id=<id> are supplied.
  - Production targets additionally refuse execution unless --confirm-production is passed, and
    --target=staging always refuses targets carrying production markers.
  - Loopback *_test targets remain backward-compatible for local & CI automated runs.
`);
}

function getFlagValue(args: string[], prefix: string): string | undefined {
  const match = args.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  if (!isSqlEnvConfigured()) {
    console.error(
      'SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured before running schema migrations.'
    );
    process.exit(1);
  }

  const isDryRun = args.includes('--dry-run');
  const isApply = args.includes('--apply');
  const baselineArg = getFlagValue(args, '--baseline=');
  const rollbackArg = getFlagValue(args, '--rollback-to=');
  const isExplicitStatus = args.includes('--status');
  const isStatus =
    isExplicitStatus ||
    (!isDryRun && !isApply && baselineArg === undefined && rollbackArg === undefined);

  const modeCount =
    Number(isApply) +
    Number(isDryRun) +
    Number(baselineArg !== undefined) +
    Number(rollbackArg !== undefined) +
    Number(isExplicitStatus);
  if (modeCount > 1) {
    console.error(
      'Specify only one mode at a time (--status, --dry-run, --apply, --baseline=..., or --rollback-to=...).'
    );
    process.exit(2);
  }

  const requestedTarget = parseDeploymentTargetFlag(getFlagValue(args, '--target='));
  const confirmBackupId = getFlagValue(args, '--confirm-backup-id=');
  const confirmProduction = args.includes('--confirm-production');
  const confirmRollback = args.includes('--confirm-destructive-rollback');
  const targetSummary = describeRedactedSqlTarget(process.env);

  if (isDryRun) {
    assertMigrationTargetSafety({
      operation: 'dry-run',
      requestedTarget,
    });
    const plan = await planMigrations(pool, { requestedTarget });
    console.log(JSON.stringify(plan, null, 2));
    if (!plan.canApply) {
      process.exitCode = 1;
    }
    return;
  }

  if (baselineArg !== undefined) {
    assertDirectPostgresForAdvisoryLocks(process.env, 'db:migrate:baseline');
    const confirmedTarget = assertMigrationTargetSafety({
      operation: 'baseline',
      requestedTarget,
      confirmBackupId,
      confirmProduction,
    });
    const res = await baselineMigrationsUpTo(pool, baselineArg);
    console.log(JSON.stringify({ target: confirmedTarget, backupId: confirmBackupId || null, ...res }, null, 2));
    return;
  }

  if (rollbackArg !== undefined) {
    assertDirectPostgresForAdvisoryLocks(process.env, 'db:migrate:rollback');
    const confirmedTarget = assertMigrationTargetSafety({
      operation: 'rollback-to',
      requestedTarget,
      confirmBackupId,
      confirmProduction,
    });
    const res = await rollbackMigrationsTo(pool, rollbackArg, {
      confirmDestructive: confirmRollback,
    });
    console.log(
      JSON.stringify(
        {
          target: confirmedTarget,
          backupId: confirmBackupId || null,
          rollbackWarnings: res.rolledBackVersions.map(
            (v) => `${v}: ${MIGRATION_ROLLBACK_LIMITATIONS[v]}`
          ),
          ...res,
        },
        null,
        2
      )
    );
    return;
  }

  if (isApply) {
    assertDirectPostgresForAdvisoryLocks(process.env, 'db:migrate:apply');
    const confirmedTarget = assertMigrationTargetSafety({
      operation: 'apply',
      requestedTarget,
      confirmBackupId,
      confirmProduction,
    });
    const res = await applyAllMigrations(pool);
    console.log(JSON.stringify({ target: confirmedTarget, backupId: confirmBackupId || null, ...res }, null, 2));
    return;
  }

  if (isStatus) {
    assertMigrationTargetSafety({
      operation: 'status',
      requestedTarget,
    });
    const status = await readMigrationsStatus(pool);
    console.log(JSON.stringify({ target: targetSummary, ...status }, null, 2));
    if (!status.healthy) {
      process.exitCode = 1;
    }
  }
}

main()
  .catch((err) => {
    if (err instanceof MigrationError || err instanceof TargetSafetyError) {
      console.error(`[${err.code}] ${redactSensitiveText(err.message)}`);
    } else {
      console.error(
        'Migration command failed:',
        redactSensitiveText(err instanceof Error ? err.message : String(err))
      );
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
  });
