import 'dotenv/config';
import { redactSensitiveText } from '../server/security.ts';
import { runStagingPreflight, type StagingPreflightReport } from '../server/stagingPreflight.ts';

function printUsage(): void {
  console.log(`NORUS QUOTEFLOW Staging & Cutover Preflight CLI

Validates environment configuration, secret presence (without printing values),
fail-closed runtime guards, migration file checksums, and staging-vs-production
isolation offline. Does NOT test live service reachability or modify any DB.

Usage:
  npm run staging:preflight [-- --env=staging|production] [--json]
  tsx scripts/staging-preflight.ts --help
`);
}

function formatHumanReport(report: StagingPreflightReport): string {
  const lines: string[] = [];
  lines.push(`NORUS QUOTEFLOW — ${report.targetEnv.toUpperCase()} PREFLIGHT REPORT`);
  lines.push(`Checked At: ${report.checkedAt}`);
  lines.push(`Connectivity Verified: false (${report.connectivityNotice})`);
  lines.push(
    `Target Summary: sqlClass=${report.redactedTarget.sql.targetClass}, sqlHost=${report.redactedTarget.sql.hostDisplay}, sqlDb=${report.redactedTarget.sql.database}, appUrl=${report.redactedTarget.appUrl}, s3Bucket=${report.redactedTarget.storageBucket}`
  );
  lines.push('');

  for (const check of report.checks) {
    lines.push(`[${check.status}] (${check.domain}) ${check.label}`);
    lines.push(`    ${check.summary}`);
    if (check.remediation && check.status !== 'PASS') {
      lines.push(`    Action: ${check.remediation}`);
    }
  }

  lines.push('');
  lines.push(
    `Totals: PASS=${report.summary.passed} | WARNING=${report.summary.warned} | FAIL=${report.summary.failed} | ConfigGate=${
      report.summary.readyForConfigGate ? 'READY' : 'BLOCKED'
    }`
  );
  lines.push('');
  lines.push('External Provider & Live Verifications Still Required:');
  for (const item of report.externalVerificationsRequired) {
    lines.push(`  - ${item}`);
  }
  return lines.join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  const envArg = args.find((a) => a.startsWith('--env='));
  const rawEnv = envArg ? envArg.slice('--env='.length).trim().toLowerCase() : 'staging';
  if (rawEnv !== 'staging' && rawEnv !== 'production') {
    console.error(`Invalid --env="${rawEnv}". Expected "staging" or "production".`);
    process.exit(2);
  }

  const jsonOutput = args.includes('--json');
  const report = runStagingPreflight({
    env: process.env,
    targetEnv: rawEnv,
    cwd: process.cwd(),
  });

  if (jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatHumanReport(report));
  }

  if (!report.summary.readyForConfigGate) {
    process.exitCode = 1;
  }
}

try {
  main();
} catch (err) {
  console.error(
    'Preflight failed:',
    redactSensitiveText(err instanceof Error ? err.message : String(err))
  );
  process.exitCode = 1;
}
