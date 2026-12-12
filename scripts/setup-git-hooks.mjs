#!/usr/bin/env node
/**
 * Point this repository at version-controlled hooks in .githooks/
 *
 * Runs automatically via `pnpm install` (package.json "prepare").
 * After that, normal `git commit` runs secret guard; `git push` of v* tags runs release gate.
 * Manual: pnpm hooks:install
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const hooksDir = path.join(repoRoot, '.githooks');
const quiet = process.argv.includes('--quiet');

function log(...args) {
  if (!quiet) console.log(...args);
}

function isGitRepo() {
  try {
    execSync('git rev-parse --show-toplevel', { cwd: repoRoot, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(command) {
  return execSync(command, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function main() {
  if (!isGitRepo()) {
    log('[hooks] Not a git repository — skip hook install (run git init && pnpm install)');
    return;
  }

  const gitTop = path.resolve(run('git rev-parse --show-toplevel'));
  const repoRootResolved = path.resolve(repoRoot);
  if (gitTop !== repoRootResolved) {
    log(
      `[hooks] Git root is ${gitTop} but NexusNote is ${repoRootResolved} — skip hook install (monorepo subfolder)`,
    );
    return;
  }

  const hookNames = ['pre-commit', 'pre-push'];
  for (const name of hookNames) {
    const hookPath = path.join(hooksDir, name);
    if (!fs.existsSync(hookPath)) {
      console.error(`[hooks] Missing .githooks/${name}`);
      process.exit(1);
    }
    if (process.platform !== 'win32') {
      fs.chmodSync(hookPath, 0o755);
    }
  }

  const posixHooks = hooksDir.replace(/\\/g, '/');
  run(`git config core.hooksPath ${JSON.stringify(posixHooks)}`);

  const resolved = run('git rev-parse --git-path hooks');
  const resolvedAbs = path.isAbsolute(resolved) ? resolved : path.resolve(repoRoot, resolved);
  if (!fs.existsSync(path.join(resolvedAbs, 'pre-commit'))) {
    console.error(`[hooks] core.hooksPath resolved to ${resolvedAbs} but pre-commit is missing`);
    process.exit(1);
  }

  log(`[hooks] core.hooksPath = ${posixHooks}`);
  log('[hooks]  • pre-commit  — block secrets in staged files (`git commit`)');
  log('[hooks]  • pre-push    — release gate for `git push` of v* tags only (`pnpm release:local`)');
  log('[hooks] Uninstall: git config --unset core.hooksPath');
}

main();
