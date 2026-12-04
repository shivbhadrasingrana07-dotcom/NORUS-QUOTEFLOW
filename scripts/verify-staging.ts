import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { redactSensitiveText } from '../server/security.ts';
import {
  formatStagingVerificationReportHuman,
  runStagingVerification,
  type VerificationMode,
  VerificationSafetyError,
} from '../server/stagingVerification.ts';
import { parseDeploymentTargetFlag, TargetSafetyError } from '../server/targetGuard.ts';

function printUsage(): void {
  console.log(`NORUS QUOTEFLOW Staging Integration Verification & Release Evidence CLI

Distinguishes configuration existence, live provider connectivity, workflow integration,
runtime security, and operational readiness. Configuration or synthetic passes NEVER
imply live connectivity or STAGING_VERIFIED.

Usage:
  npm run staging:verify [-- --mode=offline|synthetic|live-staging] [--json] [--out=<path>]
  tsx scripts/verify-staging.ts --help

Modes:
  --mode=offline       Default. Non-mutating config, manifest & isolation audit only.
  --mode=synthetic     Runs isolated synthetic verification pipeline across Areas A-F
                       (in-memory DB mock, ephemeral local storage, DevOutbox, synthetic
                       Gemini quality evaluator, ephemeral HTTP security suite).
  --mode=live-staging  Verifies live staging services. Refuses production & loopback DB targets.

Required safety flags for --mode=live-staging:
  --confirm-live-staging        Explicitly confirm execution against staging target.
  --operator-authorized         Confirm operator authorization (or STAGING_LIVE_VERIFY_AUTHORIZED=true).
  --target=staging              Rejects --target=production unconditionally.

Optional live-staging flags:
  --staging-url=<https://...>   Override APP_URL for live HTTP checks.
  --send-test-email             Enable controlled test email send (requires allowlist).
  --test-email=<addr>           Approved non-customer recipient mailbox.
  --approved-test-recipients=<csv> Explicit allowlist (or APPROVED_TEST_EMAILS).
  --enable-live-gemini          Allow 1 small synthetic-quote Gemini API calibration call.
  --firebase-test-token=<jwt>   Verify Firebase ID token with checkRevoked=true.
  --staging-test-email=<email>  Staging synthetic test user email for CRUD/audit smoke.
  --staging-test-password=<pw>  Staging synthetic test user password.
  --strict-gate                 Exit 1 unless releaseGate.status === STAGING_VERIFIED.
`);
}

function getFlagValue(args: string[], prefix: string): string | undefined {
  const match = args.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  const rawMode = (getFlagValue(args, '--mode=') || 'offline').trim().toLowerCase();
  if (rawMode !== 'offline' && rawMode !== 'synthetic' && rawMode !== 'live-staging') {
    console.error(`Invalid --mode="${rawMode}". Expected "offline", "synthetic", or "live-staging".`);
    process.exitCode = 2;
    return;
  }
  const mode = rawMode as VerificationMode;

  const rawTarget = getFlagValue(args, '--target=');
  const requestedTarget = parseDeploymentTargetFlag(rawTarget);
  const strictGate = args.includes('--strict-gate');
  const jsonOutput = args.includes('--json');
  const outPath = getFlagValue(args, '--out=');

  const report = await runStagingVerification({
    mode,
    env: process.env,
    cwd: process.cwd(),
    confirmLiveStaging: args.includes('--confirm-live-staging'),
    operatorAuthorized: args.includes('--operator-authorized'),
    requestedTarget,
    stagingUrl: getFlagValue(args, '--staging-url='),
    sendTestEmail: args.includes('--send-test-email'),
    testEmailRecipient: getFlagValue(args, '--test-email='),
    approvedTestEmailRecipients: getFlagValue(args, '--approved-test-recipients='),
    enableLiveGemini: args.includes('--enable-live-gemini'),
    firebaseTestIdToken: getFlagValue(args, '--firebase-test-token='),
    stagingTestEmail: getFlagValue(args, '--staging-test-email='),
    stagingTestPassword: getFlagValue(args, '--staging-test-password='),
  });

  const formatted = jsonOutput
    ? JSON.stringify(report, null, 2)
    : formatStagingVerificationReportHuman(report);

  if (outPath) {
    const resolvedOut = path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    fs.writeFileSync(resolvedOut, formatted + '\n', 'utf8');
  }

  console.log(formatted);

  if (strictGate && report.releaseGate.status !== 'STAGING_VERIFIED') {
    process.exitCode = 1;
    return;
  }

  if (mode === 'offline' && report.totals.failed > 0) {
    process.exitCode = 1;
    return;
  }

  if (mode === 'synthetic') {
    const syntheticFail = report.checks.some((c) => c.syntheticOnly && c.status === 'FAIL');
    if (syntheticFail || report.cleanupSummary.failed > 0) {
      process.exitCode = 1;
    }
    return;
  }

  if (mode === 'live-staging' && report.releaseGate.status !== 'STAGING_VERIFIED') {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  if (err instanceof VerificationSafetyError || err instanceof TargetSafetyError) {
    console.error(`[SAFETY REFUSAL: ${err.code}] ${redactSensitiveText(err.message)}`);
    process.exitCode = 2;
    return;
  }
  console.error(
    'Staging verification failed:',
    redactSensitiveText(err instanceof Error ? err.message : String(err))
  );
  process.exitCode = 1;
});
