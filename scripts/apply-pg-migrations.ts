import 'dotenv/config';
import { isSqlEnvConfigured, pool } from '../src/db/index.ts';
import {
  applyAllMigrations,
  baselineMigrationsUpTo,
  MigrationError,
  readMigrationsStatus,
  rollbackMigrationsTo,
} from '../server/migrationRunner.ts';
import { redactSensitiveText } from '../server/security.ts';

function printUsage(): void {
  console.log(`NORUS QUOTEFLOW PostgreSQL Migration CLI

Usage:
  tsx scripts/apply-pg-migrations.ts [--status]
  tsx scripts/apply-pg-migrations.ts --apply
  tsx scripts/apply-pg-migrations.ts --baseline=<0000|0001|0002|0003|0004>
  tsx scripts/apply-pg-migrations.ts --rollback-to=<0000|0001|0002|0003> --confirm-destructive-rollback
`);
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

  const isStatus = args.includes('--status') || args.length === 0;
  const isApply = args.includes('--apply');
  const baselineArg = args.find((a) => a.startsWith('--baseline='));
  const rollbackArg = args.find((a) => a.startsWith('--rollback-to='));
  const confirmRollback = args.includes('--confirm-destructive-rollback');

  const modeCount =
    Number(isApply) + Number(Boolean(baselineArg)) + Number(Boolean(rollbackArg)) + (args.includes('--status') ? 1 : 0);
  if (modeCount > 1) {
    console.error('Specify only one mode at a time (--status, --apply, --baseline=..., or --rollback-to=...).');
    process.exit(2);
  }

  if (baselineArg) {
    const target = baselineArg.slice('--baseline='.length).trim();
    const res = await baselineMigrationsUpTo(pool, target);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (rollbackArg) {
    const target = rollbackArg.slice('--rollback-to='.length).trim();
    const res = await rollbackMigrationsTo(pool, target, {
      confirmDestructive: confirmRollback,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (isApply) {
    const res = await applyAllMigrations(pool);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (isStatus) {
    const status = await readMigrationsStatus(pool);
    console.log(JSON.stringify(status, null, 2));
    if (!status.healthy) {
      process.exitCode = 1;
    }
  }
}

main()
  .catch((err) => {
    if (err instanceof MigrationError) {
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
