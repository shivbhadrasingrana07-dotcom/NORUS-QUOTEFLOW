import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SERIAL_SHARED_DB_FILES = new Set([
  'tests/opsAndMonitoring.test.ts',
  'tests/usageQuotas.test.ts',
  'tests/task025PrePilotBlockers.test.ts',
  'tests/migrationRunner.test.ts',
]);

function runTsxTest(args) {
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
  const command = fs.existsSync(tsxBin) ? tsxBin : 'npx';
  const fullArgs = fs.existsSync(tsxBin) ? ['--test', ...args] : ['tsx', '--test', ...args];
  const result = spawnSync(command, fullArgs, {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) {
    console.error('Failed to execute test runner:', result.error);
    return 1;
  }
  return result.status ?? 1;
}

const explicitArgs = process.argv.slice(2).filter(Boolean);
if (explicitArgs.length > 0) {
  process.exit(runTsxTest(explicitArgs));
}

const allTestFiles = fs
  .readdirSync(path.resolve(process.cwd(), 'tests'))
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => `tests/${name}`);

const parallelFiles = allTestFiles.filter((file) => !SERIAL_SHARED_DB_FILES.has(file));
const serialFiles = allTestFiles.filter((file) => SERIAL_SHARED_DB_FILES.has(file));

if (parallelFiles.length > 0) {
  console.log(`\n[test-runner] Phase 1 (parallel isolated suites): ${parallelFiles.length} file(s)`);
  const parallelCode = runTsxTest(parallelFiles);
  if (parallelCode !== 0) {
    process.exit(parallelCode);
  }
}

if (serialFiles.length > 0) {
  console.log(
    `\n[test-runner] Phase 2 (serialized shared-DB maintenance suites): ${serialFiles.join(', ')}`
  );
  const serialCode = runTsxTest(['--test-concurrency=1', ...serialFiles]);
  if (serialCode !== 0) {
    process.exit(serialCode);
  }
}
