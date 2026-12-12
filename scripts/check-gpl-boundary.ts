#!/usr/bin/env tsx
/**
 * check-gpl-boundary.ts — GPL boundary compliance audit script.
 *
 * Scans NexusNote source directories for any signs of GPL-licensed
 * code leakage from third-party-code/Zettlr or other GPL references.
 *
 * This is a CI gate in addition to the ESLint no-restricted-imports rule.
 * Both must pass for the GPL boundary to be considered intact.
 *
 * Usage: npx tsx scripts/check-gpl-boundary.ts
 * Exit code: 0 = clean, 1 = violations found
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { resolve, relative, extname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = resolve(__filename, '..');
const ROOT = resolve(__dirname, '..');

// ── Configuration ──────────────────────────────────────────────────

const SOURCE_DIRS = ['packages', 'apps', 'src-tauri/src'];

const SOURCE_EXTS = new Set(['.ts', '.js', '.svelte', '.rs']);

/**
 * Patterns that indicate possible GPL code inclusion.
 * Excludes documentation references (comments mentioning "Zettlr" for
 * architectural comparison are legitimate per the reference policy).
 */
const SUSPICIOUS_PATTERNS: RegExp[] = [
  // Zettlr copyright header in source code (not just mentioning Zettlr)
  /Hendrik\s+Erz/i,
  // Import/reference to third-party-code in actual source (not comments)
  /from\s+['"].*third-party-code/i,
  /require\(.*third-party-code/i,
  // GPL license headers inside source files (not project-level LICENSE files)
  /GNU General Public/,
  // Zettlr BEGIN HEADER license blocks
  /BEGIN\s+HEADER/,
];

// ── File walker ──────────────────────────────────────────────────

interface Violation {
  file: string;
  pattern: RegExp;
  line: number;
  snippet: string;
}

const violations: Violation[] = [];

function walkDir(dir: string, relBase: string): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const fullPath = join(dir, entry);
    const relPath = join(relBase, entry);
    try {
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walkDir(fullPath, relPath);
      } else if (stat.isFile() && SOURCE_EXTS.has(extname(entry))) {
        scanFile(fullPath, relPath);
      }
    } catch {
      // skip inaccessible entries
    }
  }
}

function scanFile(filePath: string, relPath: string): void {
  const content = readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pattern of SUSPICIOUS_PATTERNS) {
      if (pattern.test(line)) {
        violations.push({
          file: relPath,
          pattern,
          line: i + 1,
          snippet: line.trim().substring(0, 120),
        });
      }
    }
  }
}

// ── Scan ──────────────────────────────────────────────────────────

for (const dir of SOURCE_DIRS) {
  const fullDir = resolve(ROOT, dir);
  if (existsSync(fullDir)) {
    walkDir(fullDir, dir);
  }
}

// ── Report ─────────────────────────────────────────────────────────

if (violations.length > 0) {
  console.error(`\n❌ GPL BOUNDARY VIOLATIONS FOUND (${violations.length}):\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}`);
    console.error(`    Pattern: ${v.pattern}`);
    console.error(`    Snippet: "${v.snippet}"`);
    console.error();
  }
  process.exit(1);
} else {
  console.log('✅ GPL boundary check passed — no violations found.');
  process.exit(0);
}
