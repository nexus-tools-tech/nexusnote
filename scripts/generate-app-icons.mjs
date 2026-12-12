#!/usr/bin/env node
/**
 * Generate src-tauri/icons/* from app-icon.svg via Tauri CLI.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'src-tauri', 'app-icon.svg');

if (!existsSync(source)) {
  console.error(`Missing icon source: ${source}`);
  process.exit(1);
}

const result = spawnSync(
  'npx',
  ['tauri', 'icon', source, '-o', path.join(root, 'src-tauri', 'icons')],
  {
    cwd: root,
    stdio: 'inherit',
    shell: true,
  },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log('App icons generated under src-tauri/icons/');
