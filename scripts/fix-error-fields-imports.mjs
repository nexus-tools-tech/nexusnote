#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      walk(full, out);
    } else if (/\.(ts|svelte)$/.test(name)) out.push(full);
  }
  return out;
}

for (const file of [...walk(join(ROOT, 'apps')), ...walk(join(ROOT, 'packages'))]) {
  let text = readFileSync(file, 'utf8');
  if (!text.includes("from '@nexus-note/logger', errorFields")) continue;
  text = text.replace(
    /import \{([^}]+)\} from '@nexus-note\/logger', errorFields/g,
    (_, imports) => {
      const parts = imports
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!parts.includes('errorFields')) parts.push('errorFields');
      return `import { ${parts.join(', ')} } from '@nexus-note/logger'`;
    },
  );
  text = text.replace(/\} from '@nexus-note\/logger', errorFields/g, "} from '@nexus-note/logger'");
  writeFileSync(file, text);
  console.log('fixed', relative(ROOT, file));
}
