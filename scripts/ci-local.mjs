#!/usr/bin/env node
/**
 * Optional local quality checks (not run on git push).
 *
 * Usage: pnpm check:local
 *
 * Release builds use pnpm release:local instead (GitHub-equivalent).
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

/** @typedef {{ name: string, command: string[], skip?: () => boolean }} CiStep */
/** @typedef {{ title: string, steps: CiStep[] }} CiJob */

/** @type {Record<string, CiJob>} */
export const JOBS = {
  'secret-scan': {
    title: 'Secret Scan',
    steps: [
      { name: 'Secret guard unit tests', command: ['node', 'scripts/hooks/pre-commit-secrets.test.mjs'] },
      { name: 'Scan working-tree tracked files', command: ['node', 'scripts/hooks/pre-commit-secrets.mjs', '--scan'] },
      { name: 'Scan HEAD tree', command: ['node', 'scripts/hooks/pre-commit-secrets.mjs', '--scan-head'] },
    ],
  },
  lint: {
    title: 'Lint & Typecheck',
    steps: [
      { name: 'ESLint', command: ['pnpm', 'run', 'lint', '--quiet'] },
      { name: 'Ban bare console.log in app source', command: ['pnpm', 'lint:console'] },
      { name: 'TypeScript typecheck', command: ['pnpm', 'typecheck'] },
      { name: 'i18n key parity and hardcoded scan', command: ['pnpm', 'i18n:check'] },
    ],
  },
  unit: {
    title: 'Unit Tests',
    steps: [
      { name: 'Vitest', command: ['pnpm', 'test'] },
    ],
  },
  quality: {
    title: 'Release Quality',
    steps: [
      {
        name: 'GPL boundary audit',
        command: ['npx', 'tsx', 'scripts/check-gpl-boundary.ts'],
      },
      {
        name: 'E2E smoke',
        command: ['pnpm', 'test:e2e:smoke'],
        skip: () => process.env.SKIP_E2E_SMOKE === '1',
      },
    ],
  },
};

export const JOB_ORDER = ['secret-scan', 'lint', 'unit', 'quality'];

function printHelp() {
  console.log(`NexusNote optional local checks

Usage:
  pnpm check:local                     Run all jobs (secret-scan, lint, unit, quality)
  node scripts/ci-local.mjs --job=lint

For release builds (GitHub-equivalent): pnpm release:local
`);
}

function parseArgs(argv) {
  let job = null;
  let failFast = false;
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--fail-fast') failFast = true;
    if (arg.startsWith('--job=')) job = arg.slice('--job='.length);
  }
  return { help: false, job, failFast };
}

function quoteArg(arg) {
  return /[\s"]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

function runCommand(command) {
  const line = command.map(quoteArg).join(' ');
  const result = spawnSync(line, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, CI: '1' },
    shell: true,
  });
  if (result.error) {
    console.error(`[check] failed to spawn ${line}: ${result.error.message}`);
    return 1;
  }
  return result.status === null ? 1 : result.status;
}

/**
 * @param {string[]} jobIds
 * @param {{ failFast?: boolean }} [opts]
 */
export function runJobs(jobIds, opts = {}) {
  const failFast = Boolean(opts.failFast);
  const results = [];
  let failed = 0;

  for (const id of jobIds) {
    const job = JOBS[id];
    if (!job) {
      console.error(`[check] Unknown job: ${id}`);
      return 1;
    }

    console.log(`\n━━━ ${job.title} ━━━`);
    for (const step of job.steps) {
      if (step.skip?.()) {
        console.log(`\n○ ${step.name} (skipped)\n`);
        results.push({ job: job.title, step: step.name, ok: true, status: 0, skipped: true });
        continue;
      }

      console.log(`\n▶ ${step.name}\n   $ ${step.command.join(' ')}\n`);
      const status = runCommand(step.command);
      const ok = status === 0;
      results.push({ job: job.title, step: step.name, ok, status });
      if (!ok) {
        failed += 1;
        console.error(`\n✗ ${step.name} failed (exit ${status})`);
        if (failFast) return status;
      } else {
        console.log(`\n✓ ${step.name}`);
      }
    }
  }

  if (failed > 0) {
    console.error(`\n${failed} check(s) failed.`);
    return 1;
  }
  console.log('\nAll optional checks passed.');
  return 0;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  if (args.job) {
    if (!JOBS[args.job]) {
      console.error(`[check] Unknown job "${args.job}". Valid: ${JOB_ORDER.join(', ')}`);
      process.exit(1);
    }
    process.exit(runJobs([args.job], { failFast: args.failFast }));
  }

  process.exit(runJobs(JOB_ORDER, { failFast: args.failFast }));
}

const invoked = process.argv[1] && path.normalize(path.resolve(process.argv[1]));
const self = path.normalize(fileURLToPath(import.meta.url));
if (invoked === self) {
  main();
}
