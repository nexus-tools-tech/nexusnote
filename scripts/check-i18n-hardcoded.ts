/**
 * CI script: detect hardcoded Chinese UI strings and unlocalized attributes in app sources.
 *
 * Usage: npx tsx scripts/check-i18n-hardcoded.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SCAN_DIRS = [
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'host'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'shell'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'components'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'ui'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'stores'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'commands'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'hooks'),
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'i18n'),
  path.join(ROOT, 'packages', 'handlers', 'markdown', 'src'),
  path.join(ROOT, 'packages', 'handlers', 'src'),
  path.join(ROOT, 'packages', 'nexus-engine', 'src'),
].filter((d) => fs.existsSync(d));

const CHINESE_RE = /[\u4e00-\u9fff]/;
// Bare English literals in a11y/UX attributes — almost always should be t().
// Narrow on purpose (aria-label/title/placeholder/alt) to avoid flagging
// code identifiers, CSS, log messages, or technical terms.
const HARDCODED_EN_ATTR_RE = /(aria-label|title|placeholder|alt)=["']([A-Za-z][A-Za-z .…\-/]*)["']/;

// Test utilities that match against native desktop window control titles
const ALLOWED_FILES = new Set<string>([
  path.join(ROOT, 'apps', 'desktop', 'src', 'lib', 'hooks', 'chromeHitDebug.ts'),
]);

const violations: Array<{ file: string; line: number; text: string }> = [];
const visited = new Set<string>();

function scanFile(filePath: string): void {
  if (!filePath.endsWith('.svelte') && !filePath.endsWith('.ts')) return;
  if (ALLOWED_FILES.has(filePath)) return;
  if (visited.has(filePath)) return;
  visited.add(filePath);

  const rel = path.relative(ROOT, filePath);
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
    if (/log\.(info|warn|error|debug|trace)\(/.test(line)) continue;
    // Intent-detection regexes — not user-visible UI copy.
    if (/_PATTERN\s*=\s*\//.test(line) || /\/\(\?:.*\)\/i/.test(line)) continue;
    if (/^\/.+\/[gimsuy]*;?\s*$/.test(trimmed)) continue;

    const lineWithoutComment = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');

    if (CHINESE_RE.test(lineWithoutComment)) {
      violations.push({ file: rel, line: i + 1, text: trimmed.slice(0, 120) });
      continue;
    }

    if (!CHINESE_RE.test(line)) {
      // No Chinese — check for hardcoded English a11y attributes.
      // Skip lines already using t()/wt(), and non-UI files (regexes/logs).
      if (
        !trimmed.includes('t(') &&
        !trimmed.includes('wt(') &&
        HARDCODED_EN_ATTR_RE.test(line)
      ) {
        violations.push({ file: rel, line: i + 1, text: trimmed.slice(0, 120) });
      }
      continue;
    }
  }
}

function walk(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      walk(full);
    } else {
      scanFile(full);
    }
  }
}

for (const dir of SCAN_DIRS) {
  walk(dir);
}

if (violations.length === 0) {
  console.log('✅ No hardcoded Chinese UI strings detected in scanned paths.');
  process.exit(0);
} else {
  console.error(`❌ ${violations.length} potential hardcoded Chinese string(s):\n`);
  for (const v of violations.slice(0, 50)) {
    console.error(`  ${v.file}:${v.line}  ${v.text}`);
  }
  if (violations.length > 50) {
    console.error(`  ... and ${violations.length - 50} more`);
  }
  process.exit(1);
}
