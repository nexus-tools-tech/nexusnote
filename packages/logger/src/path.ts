/**
 * Safe filesystem path formatting for logs — replace home with ~, keep relPath.
 */

export interface LogPathContext {
  homeDir?: string;
  workspaceRoot?: string;
}

let _ctx: LogPathContext = {};

export function setLogPathContext(ctx: LogPathContext): void {
  _ctx = { ..._ctx, ...ctx };
}

export function getLogPathContext(): LogPathContext {
  return { ..._ctx };
}

/** Path-like keys used when attaching fileName to log payloads. */
export const LOG_PATH_KEYS = [
  'path',
  'root',
  'filePath',
  'dirPath',
  'outPath',
  'targetPath',
] as const;

export function pathBasename(raw: string): string | undefined {
  const base = raw.split(/[/\\]/).pop();
  return base || undefined;
}

/** Attach fileName from the first path-like field when not already present. */
export function attachFileNameFromPaths(
  data: Record<string, unknown>,
): Record<string, unknown> {
  if (data.fileName !== undefined) return data;
  for (const key of LOG_PATH_KEYS) {
    const v = data[key];
    if (typeof v === 'string') {
      const base = pathBasename(v);
      if (base) return { ...data, fileName: base };
    }
  }
  return data;
}

function normalizeSeparators(p: string): string {
  return p.replace(/\\/g, '/');
}

function tryRelPath(abs: string, root: string): string | null {
  const a = normalizeSeparators(abs);
  const r = normalizeSeparators(root).replace(/\/$/, '');
  if (!r) return null;
  if (a === r) return '.';
  const prefix = `${r}/`;
  if (a.startsWith(prefix)) return a.slice(prefix.length);
  return null;
}

/**
 * Convert absolute paths to ~/… form; attach relPath when workspace root is known.
 */
export function safePath(raw: string): string {
  if (!raw || typeof raw !== 'string') return raw;

  let p = raw;
  const home = _ctx.homeDir;
  if (home) {
    const h = normalizeSeparators(home).replace(/\/$/, '');
    const n = normalizeSeparators(p);
    if (n === h) return '~';
    const homePrefix = `${h}/`;
    if (n.startsWith(homePrefix)) {
      p = `~/${n.slice(homePrefix.length)}`;
    }
  }

  const ws = _ctx.workspaceRoot;
  if (ws) {
    const rel = tryRelPath(raw, ws);
    if (rel !== null) {
      return rel;
    }
  }

  return p;
}

/** Sanitize path-like keys in a data object (shallow + one nested level). */
export function safePathFields(
  data: Record<string, unknown>,
  keys: string[] = [...LOG_PATH_KEYS],
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  for (const key of keys) {
    const v = out[key];
    if (typeof v === 'string') {
      out[key] = safePath(v);
      const base = pathBasename(v);
      if (base) out.fileName = base;
    }
  }
  return out;
}
