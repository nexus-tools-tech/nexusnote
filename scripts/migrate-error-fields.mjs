#!/usr/bin/env node
/**
 * One-shot migration: error: String(e) -> ...errorFields(e) in log payloads.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const SCAN_DIRS = ['apps/desktop/src', 'packages'];
const SKIP = new Set(['node_modules', 'dist', '__tests__', 'target']);
const SKIP_FILES = new Set([
  'packages/ipc/src/errors.ts',
  'apps/desktop/src/lib/stores/doc-model.svelte.ts', // formatErrorMessage helper
  'scripts/check-i18n-keys.ts',
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    const st = statSync(full);
    if (st.isDirectory()) {
      if (SKIP.has(name)) continue;
      walk(full, out);
    } else if (/\.(ts|svelte)$/.test(name) && !SKIP_FILES.has(rel)) {
      out.push(full);
    }
  }
  return out;
}

let changed = 0;
for (const base of SCAN_DIRS) {
  for (const file of walk(join(ROOT, base))) {
    let text = readFileSync(file, 'utf8');
    if (!/error:\s*String\(e\)/.test(text)) continue;

    const before = text;
    text = text.replace(/error:\s*String\(e\)/g, '...errorFields(e)');

    if (!text.includes('errorFields')) continue;
    if (!text.includes("from '@nexus-note/logger'") && !text.includes('from "@nexus-note/logger"')) {
      // skip if no logger import path to attach
      continue;
    }

    if (!/\berrorFields\b/.test(before.split('\n').find((l) => l.includes('@nexus-note/logger')) ?? '')) {
      text = text.replace(
        /from '@md-editor\/logger';/,
        (m, offset) => {
          const line = before.slice(0, offset).split('\n').pop() + m;
          if (line.includes('errorFields')) return m;
          return m.replace("';", "', errorFields");
        },
      );
      text = text.replace(
        /import \{([^}]+)\} from '@md-editor\/logger';/,
        (full, imports) => {
          if (imports.includes('errorFields')) return full;
          return `import {${imports.trim()}, errorFields } from '@nexus-note/logger';`;
        },
      );
    }

    if (text !== before) {
      writeFileSync(file, text);
      changed++;
      console.log('updated', relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
}

console.log(`Done. ${changed} file(s) updated.`);
