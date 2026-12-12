#!/usr/bin/env node
/**
 * Pre-commit / open-source secret guard for NexusNote.
 *
 * Blocks committing:
 * - .env, signing keys, updater overlays, dist/, build artifacts
 * - hardcoded credentials / cloud keys / internal infrastructure URLs
 * - src-tauri/tauri.conf.json with production updater endpoints or pubkey
 *
 * Manual checks:
 *   pnpm hooks:check          — staged files (same as git hook)
 *   pnpm hooks:scan           — all git-tracked files (CI / pre-push audit)
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGit, gitLines } from './git-cmd.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

const BLOCKED_PATH_PATTERNS = [
  /^\.env$/,
  /^\.env\.(?!example$).+$/,
  /^signing\/[^/]+\.key$/,
  /^signing\/[^/]+\.key\.pub$/,
  /^tauri\.updater\.conf\.json$/,
  /^tauri\.store\.conf\.json$/,
  /^dist\//,
  /^apps\/desktop\/dist\//,
  /^target\//,
  /^src-tauri\/target\//,
  /^target-ci\//,
  /^release-assets\//,
  /^\.claude\//,
  /^tests\/e2e\/logs\//,
  /\.sig$/,
  /^credentials\.json$/,
];

/** Legacy production updater pubkey — must only live in local overlay / CI secrets. */
export const BLOCKED_UPDATER_PUBKEY_PREFIX =
  'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDc2QjBFRjkyMUQ3NEMzRjAK';

const SECRET_CONTENT_PATTERNS = [
  { name: 'AWS Access Key ID', regex: /AKIA[0-9A-Z]{16}/ },
  { name: 'GitHub personal access token', regex: /ghp_[a-zA-Z0-9]{36}/ },
  { name: 'GitHub OAuth token', regex: /gho_[a-zA-Z0-9]{36}/ },
  { name: 'GitHub user-to-server token', regex: /ghu_[a-zA-Z0-9]{36}/ },
  { name: 'GitHub server-to-server token', regex: /ghs_[a-zA-Z0-9]{36}/ },
  { name: 'GitHub refresh token', regex: /ghr_[a-zA-Z0-9]{36}/ },
  { name: 'GitHub fine-grained PAT', regex: /github_pat_[a-zA-Z0-9_]{20,}/ },
  { name: 'OpenAI API key', regex: /\bsk-(?:proj-)?[a-zA-Z0-9_-]{20,}\b/ },
  { name: 'Anthropic API key', regex: /\bsk-ant-[a-zA-Z0-9_-]{20,}\b/ },
  { name: 'OpenRouter API key', regex: /\bsk-or-v1-[a-zA-Z0-9_-]{20,}\b/ },
  { name: 'Slack token', regex: /\bxox[baprs]-[a-zA-Z0-9-]{10,}\b/ },
  { name: 'Slack webhook URL', regex: /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\//i },
  { name: 'npm access token', regex: /\bnpm_[a-zA-Z0-9]{36}\b/ },
  { name: 'Stripe live secret key', regex: /\bsk_live_[a-zA-Z0-9]{20,}\b/ },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Hugging Face token', regex: /\bhf_[a-zA-Z0-9]{20,}\b/ },
  { name: 'xAI API key', regex: /\bxai-[a-zA-Z0-9]{20,}\b/ },
  { name: 'PEM private key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  {
    name: 'Minisign encrypted secret key',
    regex: /untrusted comment:\s*minisign encrypted secret key/i,
  },
];

/** Known non-secret placeholders used in source/tests — skip content regex matches. */
const SECRET_CONTENT_ALLOWLIST = [
  'sk-or-placeholder',
  'sk-ant-',
  'sk-or-',
  'sk-proj-placeholder',
];

export const INFRASTRUCTURE_URL_PATTERNS = [
  { name: 'AWS API Gateway URL', regex: new RegExp('execute-' + 'api\\.[a-z0-9-]+\\.amazonaws\\.com', 'i') },
];

const ENV_EXAMPLE_SENSITIVE_KEYS = [
  'NEXUSEDITOR_SIGNING_PRIVATE_KEY_PASSWORD',
  'NEXUSNOTE_SIGNING_PRIVATE_KEY_PASSWORD',
  'NEXUSMARK_SIGNING_PRIVATE_KEY_PASSWORD',
  'NEXUSTOOLS_CONFIG_KEY',
  'VITE_NEXUSTOOLS_API_URL',
  'VITE_NEXUSTOOLS_WEBSITE_URL',
  'NEXUSEDITOR_UPDATER_ENDPOINT',
  'NEXUSNOTE_UPDATER_ENDPOINT',
  'NEXUSMARK_UPDATER_ENDPOINT',
];

/** Paths that may contain guard patterns in tests or documentation about the guard itself. */
const CONTENT_SCAN_SKIP = new Set([
  'scripts/hooks/pre-commit-secrets.mjs',
  'scripts/hooks/pre-commit-secrets.test.mjs',
  'scripts/hooks/git-cmd.mjs',
  'scripts/ci-local.mjs',
  'SECURITY.md',
]);

export function normalizeRepoPath(filePath) {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function getStagedFiles() {
  const output = execSync('git diff --cached --name-only --diff-filter=ACM', {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(normalizeRepoPath);
}

export function getTrackedFiles() {
  try {
    const output = execSync('git ls-files', { cwd: repoRoot, encoding: 'utf8' });
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map(normalizeRepoPath);
  } catch {
    return [];
  }
}

function readStagedContent(filePath) {
  try {
    return execSync(`git show :${filePath}`, {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function readWorkingTreeContent(filePath) {
  const abs = path.join(repoRoot, filePath);
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return null;
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

export function isBlockedPath(filePath) {
  return BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(filePath));
}

function isAllowlistedSecretMatch(content, matchIndex, matchLength) {
  const snippet = content.slice(Math.max(0, matchIndex - 8), matchIndex + matchLength + 8);
  return SECRET_CONTENT_ALLOWLIST.some((token) => snippet.includes(token));
}

export function shouldSkipContentScan(filePath) {
  if (CONTENT_SCAN_SKIP.has(filePath)) return true;
  return /^scripts\/hooks\/.+\.test\.mjs$/.test(filePath);
}

export function scanSecretPatterns(content, filePath) {
  if (shouldSkipContentScan(filePath)) return [];

  const issues = [];
  for (const { name, regex } of SECRET_CONTENT_PATTERNS) {
    const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
    const globalRegex = new RegExp(regex.source, flags);
    let match;
    while ((match = globalRegex.exec(content)) !== null) {
      if (isAllowlistedSecretMatch(content, match.index, match[0].length)) continue;
      issues.push(`${filePath}: possible ${name} detected`);
      break;
    }
  }
  return issues;
}

/** Scan arbitrary text (e.g. commit message) for secret patterns and infra URLs. */
export function scanTextContent(content, label = 'commit message') {
  return [...scanSecretPatterns(content, label), ...scanInfrastructureUrls(content, label)];
}

export function scanInfrastructureUrls(content, filePath) {
  if (shouldSkipContentScan(filePath)) return [];

  const issues = [];
  for (const { name, regex } of INFRASTRUCTURE_URL_PATTERNS) {
    if (regex.test(content)) {
      issues.push(`${filePath}: must not contain ${name}`);
    }
  }
  if (content.includes(BLOCKED_UPDATER_PUBKEY_PREFIX)) {
    issues.push(`${filePath}: production updater public key must not be committed`);
  }
  return issues;
}

export function checkTauriConf(content, filePath) {
  const issues = [];
  try {
    const json = JSON.parse(content);
    const endpoints = json?.plugins?.updater?.endpoints;
    if (Array.isArray(endpoints)) {
      const productionLike = endpoints.filter((endpoint) => {
        if (typeof endpoint !== 'string') return false;
        const value = endpoint.trim();
        if (!value) return false;
        return !/localhost|127\.0\.0\.1/i.test(value);
      });

      if (productionLike.length > 0) {
        issues.push(
          `${filePath}: updater endpoints must be empty (or localhost-only) before commit; use tauri.updater.conf.json overlay locally`,
        );
      }
    }

    const pubkey = json?.plugins?.updater?.pubkey;
    if (typeof pubkey === 'string' && pubkey.trim()) {
      issues.push(
        `${filePath}: updater pubkey must be empty in committed tauri.conf.json (inject via tauri.updater.conf.json / CI secrets)`,
      );
    }
  } catch {
    issues.push(`${filePath}: invalid JSON in tauri.conf.json`);
  }
  return issues;
}

export function checkEnvExample(content, filePath) {
  const issues = [];

  issues.push(...scanInfrastructureUrls(content, filePath));

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    for (const key of ENV_EXAMPLE_SENSITIVE_KEYS) {
      const match = trimmed.match(new RegExp(`^${key}=(.*)$`));
      if (!match) continue;
      const value = match[1].trim().replace(/^['"]|['"]$/g, '');
      if (value) {
        issues.push(`${filePath}: ${key} must stay empty in .env.example`);
      }
    }
  }

  return issues;
}

export function checkFile(filePath, { readContent = readStagedContent } = {}) {
  const issues = [];

  if (isBlockedPath(filePath)) {
    issues.push(`${filePath}: file is gitignored and must not be committed`);
    return issues;
  }

  const content = readContent(filePath);
  if (content == null) return issues;
  if (content.includes('\u0000')) return issues;

  issues.push(...scanSecretPatterns(content, filePath));
  issues.push(...scanInfrastructureUrls(content, filePath));

  if (filePath === 'src-tauri/tauri.conf.json') {
    issues.push(...checkTauriConf(content, filePath));
  }

  if (filePath === '.env.example') {
    issues.push(...checkEnvExample(content, filePath));
  }

  if (/^apps\/desktop\/dist\/assets\/env-.*\.js$/.test(filePath)) {
    issues.push(`${filePath}: Vite env bundle must not be committed (delete dist/ and rebuild)`);
  }

  return issues;
}

export function runSecretGuard({ stagedFiles, readContent } = {}) {
  const files = stagedFiles ?? getStagedFiles();

  if (files.length === 0) {
    return { ok: true, issues: [] };
  }

  const issues = files.flatMap((filePath) => checkFile(filePath, { readContent }));
  return { ok: issues.length === 0, issues };
}

export function runTrackedFileScan() {
  const files = getTrackedFiles();
  if (files.length === 0) {
    return { ok: true, issues: [], warning: 'not a git repository or no tracked files' };
  }

  const issues = files.flatMap((filePath) =>
    checkFile(filePath, { readContent: readWorkingTreeContent }),
  );
  return { ok: issues.length === 0, issues };
}

const HISTORY_GREP =
  'AKIA[0-9A-Z]{16}|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|ghu_[a-zA-Z0-9]{36}|ghs_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{20,}|sk-ant-[a-zA-Z0-9_-]{20,}|sk-or-v1-[a-zA-Z0-9_-]{20,}|sk_live_[a-zA-Z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|untrusted comment:.*minisign encrypted secret key|execute-' + 'api\\.[a-z0-9-]+\\.amazonaws\\.com';

function readHeadContent(filePath) {
  const result = runGit(['show', `HEAD:${filePath}`], { cwd: repoRoot, allowFail: true });
  if (result.status !== 0) return null;
  return result.stdout;
}

function grepCommitForSecrets(sha) {
  const issues = [];
  const grep = runGit(
    [
      'grep',
      '-I',
      '-n',
      '-E',
      HISTORY_GREP,
      sha,
      '--',
      ':!scripts/hooks/*',
      ':!SECURITY.md',
      ':!docs/open-source.md',
    ],
    { cwd: repoRoot, allowFail: true, timeout: 30_000 },
  );
  if (grep.status !== 0) return issues;
  for (const line of grep.stdout.split(/\r?\n/).filter(Boolean)) {
    if (SECRET_CONTENT_ALLOWLIST.some((token) => line.includes(token))) continue;
    issues.push(sha === 'HEAD' ? line.replace(/^HEAD:/, '') : `history ${line}`);
  }
  return issues;
}

export function runHeadTrackedFileScan() {
  const listing = runGit(['ls-tree', '-r', '--name-only', 'HEAD'], {
    cwd: repoRoot,
    allowFail: true,
  });
  if (listing.status !== 0 || !listing.stdout.trim()) {
    return { ok: true, issues: [], warning: 'no HEAD commit yet — skipping pushed-tree scan' };
  }

  const files = listing.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(normalizeRepoPath);

  const issues = [];
  for (const filePath of files) {
    if (isBlockedPath(filePath)) {
      issues.push(`${filePath}: file is gitignored and must not be committed`);
    }
  }

  if (files.includes('src-tauri/tauri.conf.json')) {
    issues.push(...checkFile('src-tauri/tauri.conf.json', { readContent: readHeadContent }));
  }
  if (files.includes('.env.example')) {
    issues.push(...checkFile('.env.example', { readContent: readHeadContent }));
  }

  issues.push(...grepCommitForSecrets('HEAD'));
  return { ok: issues.length === 0, issues };
}

export function runHistorySecretScan() {
  const commits = gitLines(['rev-list', '--all'], { cwd: repoRoot, allowFail: true });
  if (commits.length === 0) {
    return { ok: true, issues: [], warning: 'no commits to scan' };
  }

  const issues = [];
  for (const sha of commits) {
    const files = gitLines(['ls-tree', '-r', '--name-only', sha], {
      cwd: repoRoot,
      allowFail: true,
    }).map(normalizeRepoPath);

    for (const filePath of files) {
      if (isBlockedPath(filePath)) {
        issues.push(`history ${sha.slice(0, 7)}:${filePath}: blocked path was committed`);
      }
    }

    issues.push(...grepCommitForSecrets(sha));
  }

  return { ok: issues.length === 0, issues };
}

function printHelp() {
  console.log(`NexusNote pre-commit secret guard

Usage:
  node scripts/hooks/pre-commit-secrets.mjs                 Check staged files (git hook)
  node scripts/hooks/pre-commit-secrets.mjs --scan          Scan working-tree tracked files
  node scripts/hooks/pre-commit-secrets.mjs --scan-head     Scan HEAD tree (what git push sends)
  node scripts/hooks/pre-commit-secrets.mjs --scan-history  Scan all commits for leaked secrets
  node scripts/hooks/pre-commit-secrets.mjs --help          Show this message

Install hook:
  pnpm hooks:install

Manual dry-run before commit:
  git add <files>
  pnpm hooks:check
`);
}

function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const scanHistory = process.argv.includes('--scan-history');
  const scanHead = process.argv.includes('--scan-head');
  const scanAll = process.argv.includes('--scan');
  const { ok, issues, warning } = scanHistory
    ? runHistorySecretScan()
    : scanHead
      ? runHeadTrackedFileScan()
      : scanAll
        ? runTrackedFileScan()
        : runSecretGuard();

  if (warning) {
    console.warn(`[secret-guard] ${warning}`);
  }

  const mode = scanHistory ? 'history' : scanHead ? 'HEAD' : scanAll ? 'tracked' : 'staged';

  if (ok) {
    console.log(`[pre-commit] Secret guard passed (${mode} scan).`);
    process.exit(0);
  }

  console.error(
    `[pre-commit] ${mode === 'staged' ? 'Commit' : 'Scan'} blocked — sensitive content detected:\n`,
  );
  for (const issue of issues) {
    console.error(`  • ${issue}`);
  }
  console.error(`
Fix:
  • git reset HEAD <file>   — unstage blocked files
  • Keep secrets in .env / signing/ (already gitignored)
  • Revert src-tauri/tauri.conf.json updater pubkey/endpoints (use tauri.updater.conf.json overlay)
  • Delete apps/desktop/dist/ before commit
  • Run: pnpm hooks:check   — verify staged files
  • Run: pnpm hooks:scan    — verify all tracked files
`);
  process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
