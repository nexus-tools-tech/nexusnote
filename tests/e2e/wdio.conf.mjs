/**
 * WebdriverIO configuration for Tauri E2E tests.
 *
 * Based on the official Tauri v2 webdriver example:
 * https://github.com/tauri-apps/webdriver-example
 *
 * Spawns tauri-driver before each session and points WebDriverIO at the
 * debug application binary under src-tauri/target/debug/.
 */

import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const isWindows = process.platform === 'win32';
const APP_BINARY = path.join(
  REPO_ROOT,
  'src-tauri',
  'target',
  'debug',
  isWindows ? 'NexusNote.exe' : 'NexusNote',
);

let tauriDriver;
let shuttingDown = false;

function cargoBin(name) {
  const bin = isWindows ? `${name}.exe` : name;
  return path.join(os.homedir(), '.cargo', 'bin', bin);
}

function closeTauriDriver() {
  shuttingDown = true;
  tauriDriver?.kill();
}

function onShutdown(fn) {
  const cleanup = () => {
    try {
      fn();
    } finally {
      process.exit();
    }
  };

  process.on('exit', cleanup);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('SIGHUP', cleanup);
  if (process.platform === 'win32') {
    process.on('SIGBREAK', cleanup);
  }
}

onShutdown(closeTauriDriver);

export const config = {
  hostname: '127.0.0.1',
  port: 4444,
  path: '/',
  specs: ['./specs/**/*.ts'],
  maxInstances: 1,
  capabilities: [
    {
      maxInstances: 1,
      'tauri:options': {
        application: APP_BINARY,
      },
    },
  ],
  logLevel: 'info',
  outputDir: path.join(__dirname, 'logs'),
  framework: 'mocha',
  mochaOpts: {
    ui: 'bdd',
    timeout: 60000,
  },
  reporters: ['spec'],
  autoCompileOpts: {
    autoCompile: true,
    tsNodeOpts: {
      transpileOnly: true,
      project: path.join(REPO_ROOT, 'tsconfig.json'),
    },
  },

  onPrepare: () => {
    if (process.env.SKIP_TAURI_E2E_BUILD === '1') {
      return;
    }
    const env = { ...process.env };
    if (env.CI === '1') env.CI = 'true';
    const result = spawnSync('pnpm', ['exec', 'tauri', 'build', '--debug', '--no-bundle'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env,
      shell: isWindows,
    });
    if (result.status !== 0) {
      throw new Error(`tauri build --debug --no-bundle failed with code ${result.status}`);
    }
  },

  beforeSession: () => {
    const driverPath = cargoBin('tauri-driver');
    tauriDriver = spawn(driverPath, [], {
      stdio: [null, process.stdout, process.stderr],
      shell: isWindows,
    });

    tauriDriver.on('error', (error) => {
      console.error('tauri-driver error:', error);
      process.exit(1);
    });
    tauriDriver.on('exit', (code) => {
      if (!shuttingDown) {
        console.error('tauri-driver exited with code:', code);
        process.exit(1);
      }
    });
  },

  afterSession: () => {
    closeTauriDriver();
  },
};
