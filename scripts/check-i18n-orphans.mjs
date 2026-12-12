#!/usr/bin/env node
/**
 * i18n orphan / parity audit.
 *
 * Detects:
 * - orphans: keys present in en.json but never referenced in source code
 * - missing: keys referenced in source but absent from en.json
 * - parity: per-locale key sets that drift from en.json
 *
 * A key counts as "referenced" when any of the following appear in source:
 *   1. t('key') / t("key")            — direct calls
 *   2. any string literal equal to the key (descriptionKey, i18nKey, …)
 *   3. a template prefix: t(`prefix${x}`) covers every key starting with `prefix`
 *
 * Exit code 1 when any issue is found (CI-friendly).
 *
 * Usage: node scripts/check-i18n-orphans.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(root, 'packages', 'i18n', 'src', 'locales');
const scanRoots = ['apps/desktop/src', 'packages'];
const skipDirs = new Set(['node_modules', 'dist', 'locales', '__tests__']);

function collectFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      collectFiles(p, out);
    } else if (/\.(ts|svelte|mjs|html)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

function flatten(obj, prefix = '', out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

function readLocale(name) {
  return JSON.parse(fs.readFileSync(path.join(localesDir, name), 'utf8'));
}

const enKeys = flatten(readLocale('en.json'));

const files = scanRoots
  .flatMap((r) => collectFiles(path.join(root, r)))
  .filter((f) => !f.includes(`${path.sep}locales${path.sep}`));

const used = new Set();
const dynamicPrefixes = new Set();
const directCallRe = /\bt\(\s*['"]([\w.-]+)['"]/g;
const anyLiteralRe = /['"]([\w]+(?:\.[\w.-]+)+)['"]/g;
// Any backtick template: static chunks may be key fragments joined around ${…}.
const templateChunkRe = /`([^`]*)`/g;
const templateSplitRe = /\$\{[^}]*\}/;

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = directCallRe.exec(text))) used.add(m[1]);
  while ((m = anyLiteralRe.exec(text))) {
    if (enKeys.has(m[1])) used.add(m[1]);
  }
  while ((m = templateChunkRe.exec(text))) {
    const chunks = m[1].split(templateSplitRe).map((c) => c.trim());
    const joined = chunks.join('');
    if (joined && enKeys.has(joined)) used.add(joined);
    for (const chunk of chunks) {
      if (!chunk) continue;
      // A static chunk is a dynamic-key prefix when at least one en key
      // starts with it (e.g. `ai.tool.${toolName}.running` → prefix "ai.tool.").
      for (const key of enKeys) {
        if (key.startsWith(chunk)) {
          dynamicPrefixes.add(chunk);
          break;
        }
      }
    }
  }
}

for (const key of enKeys) {
  if (used.has(key)) continue;
  for (const prefix of dynamicPrefixes) {
    if (prefix && key.startsWith(prefix)) {
      used.add(key);
      break;
    }
  }
}

const orphans = [...enKeys].filter((k) => !used.has(k)).sort();
const missing = [...used].filter((k) => !enKeys.has(k)).sort();

const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json') && f !== 'en.json');
const parityIssues = [];
for (const file of localeFiles) {
  const keys = flatten(readLocale(file));
  const extra = [...keys].filter((k) => !enKeys.has(k));
  const absent = [...enKeys].filter((k) => !keys.has(k));
  if (extra.length || absent.length) {
    parityIssues.push({ file, extra, absent });
  }
}

let failed = false;
if (orphans.length) {
  failed = true;
  console.log(`Orphaned keys in en.json (${orphans.length}):`);
  for (const k of orphans) console.log(`  - ${k}`);
}
if (missing.length) {
  failed = true;
  console.log(`Keys referenced but missing from en.json (${missing.length}):`);
  for (const k of missing) console.log(`  - ${k}`);
}
for (const issue of parityIssues) {
  failed = true;
  console.log(
    `Locale drift in ${issue.file}: +${issue.extra.length} / -${issue.absent.length}`,
  );
  for (const k of issue.extra.slice(0, 10)) console.log(`  + ${k}`);
  for (const k of issue.absent.slice(0, 10)) console.log(`  - ${k}`);
}
if (!failed) console.log('i18n audit: no orphans, no missing keys, locale parity OK.');
process.exitCode = failed ? 1 : 0;