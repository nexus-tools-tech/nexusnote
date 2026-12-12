/**
 * Windows-safe git spawn (no shell, so HEAD^{tree} is not eaten by cmd.exe).
 */
import { spawnSync } from 'node:child_process';

export function runGit(args, { cwd, allowFail = false, timeout = 60_000 } = {}) {
  const result = spawnSync('git', ['--no-pager', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.error) {
    if (result.error.code === 'ETIMEDOUT') {
      if (allowFail) return { status: 1, stdout: '', stderr: `timed out after ${timeout}ms` };
      throw new Error(`git ${args.join(' ')} timed out after ${timeout}ms`);
    }
    if (allowFail) return { status: 1, stdout: '', stderr: result.error.message };
    throw result.error;
  }
  const status = result.status === null ? 1 : result.status;
  if (!allowFail && status !== 0) {
    const err = (result.stderr || result.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} failed (exit ${status})${err ? `: ${err}` : ''}`);
  }
  return { status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export function gitLines(args, opts = {}) {
  const { stdout } = runGit(args, opts);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
