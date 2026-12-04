import 'dotenv/config';
import { db, isSqlEnvConfigured, pool } from '../src/db/index.ts';
import {
  BootstrapError,
  bootstrapFirstOwnerDirect,
  formatOwnerClaimCliOutput,
  inspectOrganizationOwnership,
  issueFirstOwnerClaimToken,
  resolveBootstrapClaimBaseUrl,
} from '../server/ownerBootstrap.ts';
import { redactSensitiveText } from '../server/security.ts';
import {
  assertTargetEnvironmentGuard,
  describeRedactedSqlTarget,
  parseDeploymentTargetFlag,
  TargetSafetyError,
} from '../server/targetGuard.ts';

function printUsage(): void {
  console.log(`NORUS QUOTEFLOW First-Owner Bootstrap CLI

Usage:
  tsx scripts/bootstrap-org-owner.ts --inspect [--org-id=org-kalyani-hydraulics] [--target=<local|staging|production>]
  tsx scripts/bootstrap-org-owner.ts --issue-token --org-id=<org> --email=<founder-email> [--ttl-hours=72] [--target=staging --confirm-org=<org>] [--reveal-claim-url]
  tsx scripts/bootstrap-org-owner.ts --claim-direct --org-id=<org> --email=<verified-user-email> [--target=staging --confirm-org=<org>] [--allow-unverified]

Safety Guards:
  - One-time claim URLs are redacted in stdout by default; pass --reveal-claim-url only in an
    encrypted interactive operator terminal to deliver out-of-band.
  - Staging/production targets require explicit --target=<staging|production> and
    --confirm-org=<org-id> for mutations; production additionally requires --confirm-production.
  - Direct promotion enforces target email verification by default unless --allow-unverified is passed.
`);
}

function getArgValue(args: string[], prefix: string): string | undefined {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  const orgId = getArgValue(args, '--org-id=') || 'org-kalyani-hydraulics';
  const email = getArgValue(args, '--email=');
  const ttlHoursRaw = getArgValue(args, '--ttl-hours=');
  const ttlHours = ttlHoursRaw ? Number(ttlHoursRaw) : 72;
  const requestedTarget = parseDeploymentTargetFlag(getArgValue(args, '--target='));
  const confirmProduction = args.includes('--confirm-production');
  const confirmOrg = getArgValue(args, '--confirm-org=');
  const revealClaimUrl = args.includes('--reveal-claim-url');
  const allowUnverified = args.includes('--allow-unverified');

  if (!isSqlEnvConfigured()) {
    console.error('SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured.');
    process.exit(1);
  }

  const isClaimDirect = args.includes('--claim-direct');
  const isIssueToken = args.includes('--issue-token');
  const isMutating = isClaimDirect || isIssueToken;

  if (isClaimDirect && isIssueToken) {
    console.error('Specify only one of --inspect, --issue-token, or --claim-direct.');
    process.exit(2);
  }

  const targetSummary = assertTargetEnvironmentGuard({
    operation: isClaimDirect ? 'org:claim-direct' : isIssueToken ? 'org:issue-token' : 'org:inspect',
    mutating: isMutating,
    requestedTarget,
    confirmProduction,
    requireBackupForRemote: false,
    env: process.env,
  });

  const isRemoteTarget =
    targetSummary.targetClass !== 'local_loopback_test' &&
    targetSummary.targetClass !== 'local_dev';

  if (isMutating && isRemoteTarget && confirmOrg !== orgId) {
    throw new BootstrapError(
      400,
      `Mutating bootstrap on ${targetSummary.targetClass} target requires --confirm-org=${orgId} to prevent accidental cross-tenant assignment.`
    );
  }

  if (isClaimDirect) {
    if (!email) {
      console.error('--email=<registered-user-email> is required with --claim-direct.');
      process.exit(1);
    }
    const result = await bootstrapFirstOwnerDirect({
      db,
      organizationId: orgId,
      userEmail: email,
      requireVerifiedEmail: !allowUnverified,
    });
    console.log(
      JSON.stringify(
        {
          mode: 'claim-direct',
          target: targetSummary,
          ...result,
        },
        null,
        2
      )
    );
    return;
  }

  if (isIssueToken) {
    if (!email) {
      console.error('--email=<founder-email> is required with --issue-token.');
      process.exit(1);
    }
    const baseUrl = resolveBootstrapClaimBaseUrl({
      appUrl: process.env.APP_URL,
      isRemoteTarget,
    });
    const issued = await issueFirstOwnerClaimToken({
      db,
      organizationId: orgId,
      allowedEmail: email,
      ttlHours: Number.isFinite(ttlHours) ? ttlHours : 72,
    });
    if (revealClaimUrl) {
      console.error(
        'WARNING: Raw one-time claim URL will be printed below. Transmit securely out-of-band and do NOT save into CI/chat logs.'
      );
    }
    console.log(
      JSON.stringify(
        {
          target: describeRedactedSqlTarget(process.env),
          ...formatOwnerClaimCliOutput({
            issued,
            baseUrl,
            revealClaimUrl,
          }),
        },
        null,
        2
      )
    );
    return;
  }

  const status = await inspectOrganizationOwnership(db, orgId);
  console.log(JSON.stringify({ mode: 'inspect', target: targetSummary, ...status }, null, 2));
}

main()
  .catch((err) => {
    if (err instanceof TargetSafetyError) {
      console.error(`[${err.code}] ${redactSensitiveText(err.message)}`);
    } else {
      console.error(
        'Bootstrap error:',
        redactSensitiveText(err instanceof Error ? err.message : String(err))
      );
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
  });
