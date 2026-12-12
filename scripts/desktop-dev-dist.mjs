/**
 * Full path: copy vendor → production build → watch + preview.
 * Prefer `pnpm dev` (pre-builds then uses dev:dist:serve via Tauri).
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESKTOP_DEV_PORT, desktopDevUrl } from './lib/ports.mjs';
import { waitForDevServer } from './lib/wait-dev-server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = path.join(root, 'apps/desktop');
const shell = process.platform === 'win32';
const previewUrl = desktopDevUrl();

function runSync(cmd, args, cwd = root) {
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(`[dev:dist] Building production frontend, then preview on ${previewUrl}`);

runSync('node', ['scripts/copy-mermaid-vendor.mjs']);
runSync('pnpm', ['exec', 'vite', 'build'], desktop);

const watch = spawn('pnpm', ['exec', 'vite', 'build', '--watch'], {
  cwd: desktop,
  stdio: 'inherit',
  shell,
});

let preview = null;
const children = [watch];

function shutdown(code = 0) {
  for (const child of children) {
    try {
      if (child && child.pid && process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else if (child) {
        child.kill();
      }
    } catch {
      /* ignore */
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

preview = spawn(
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
  console.log(`[dev:dist] Ready — ${previewUrl}`);
} catch (err) {
  console.error(String(err));
  shutdown(1);
}

preview.on('exit', (code) => shutdown(code ?? 0));
