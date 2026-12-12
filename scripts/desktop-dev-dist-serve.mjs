/**
 * Watch + vite preview only (dist must already exist).
 * Used as Tauri beforeDevCommand after run-tauri-dist-dev pre-builds.
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { DESKTOP_DEV_PORT, desktopDevUrl } from './lib/ports.mjs';
import { waitForDevServer } from './lib/wait-dev-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = path.join(root, 'apps/desktop');
const distIndex = path.join(desktop, 'dist/index.html');
const shell = process.platform === 'win32';
const previewUrl = desktopDevUrl();

if (!existsSync(distIndex)) {
  console.error('[dev:dist:serve] Missing dist/index.html — run pnpm dev from repo root first.');
  process.exit(1);
}

function shutdown(code = 0) {
  for (const child of children) {
    try {
      if (child.pid && process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill();
      }
    } catch {
      /* ignore */
    }
  }
  process.exit(code);
}

const children = [];

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log(`[dev:dist:serve] Starting preview on ${previewUrl}`);

const watch = spawn('pnpm', ['exec', 'vite', 'build', '--watch'], {
  cwd: desktop,
  stdio: 'inherit',
  shell,
});
children.push(watch);

const preview = spawn(
  'pnpm',
  [
    'exec',
    'vite',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(DESKTOP_DEV_PORT),
    '--strictPort',
  ],
  {
    cwd: desktop,
    stdio: 'inherit',
    shell,
  },
);
children.push(preview);

try {
  await waitForDevServer(previewUrl);
  console.log(`[dev:dist:serve] Ready — ${previewUrl}`);
} catch (err) {
  console.error(String(err));
  shutdown(1);
}

preview.on('exit', (code) => shutdown(code ?? 0));
watch.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
