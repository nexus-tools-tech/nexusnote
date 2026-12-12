/**
 * IPC invoke wrapper with mock fallback for browser-only development.
 *
 * When running inside Tauri, delegates to @tauri-apps/api/core invoke.
 * When running in a plain browser (vite dev without Tauri), returns mock data.
 */

import type {
  DocumentKind,
  DocumentOpenResult,
  FileChunkText,
  FilePayload,
  SaveResult,
  DirEntry,
  SearchHit,
} from './commands';
import { getLogger, journalError, errorFields, safePathFields } from '@nexus-note/logger';

const log = getLogger('IPC');

let _reqSeq = 0;

function newReqId(): string {
  _reqSeq += 1;
  return `ipc-${Date.now().toString(36)}-${_reqSeq}`;
}

/** IPC commands that emit UserJournal on failure for production diagnostics. */
const JOURNAL_ON_FAIL = new Set([
  'open_document',
  'open_file',
  'save_document',
  'save_file',
  'search',
  'build_index',
  'export_diagnostics',
  'read_dir',
  'show_in_folder',
  'rename_path',
  'delete_path',
  'create_file',
  'create_dir',
  'duplicate_file',
  'watch_path',
  'render_pdf_page',
  'extract_document_text',
  'extract_pdf_text',
  'ai_stream_chat',
  'ai_agent_chat',
  'export_file',
  'save_snapshot',
  'get_snapshot',
  'delete_snapshot',
  'agent_tool_execute',
  'agent_tool_batch',
  'agent_preview_patch',
  'agent_restore_files',
  'agent_revert_session',
  'secrets_get',
  'secrets_set',
  'render_html',
  'get_render_cache',
  'set_render_cache',
  'chat_list_sessions',
  'chat_get_session',
  'chat_upsert_session',
  'chat_delete_session',
  'chat_clear_workspace',
]);

function safeIpcArgs(args?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!args) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof args.path === 'string') out.path = args.path;
  if (typeof args.root === 'string') out.root = args.root;
  if (typeof args.query === 'string') out.query = args.query;
  if (typeof args.streamId === 'string') out.streamId = args.streamId;
  if (typeof args.tool === 'string') out.tool = args.tool;
  return Object.keys(out).length > 0 ? safePathFields(out) : undefined;
}

// ── Tauri detection ──────────────────────────────────────────────

let tauriInvoke: ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null = null;
let mockMode = false;
let detectAttempted = false;

/**
 * Detect whether we're running inside Tauri.
 * @tauri-apps/api/core accesses `window` at module level, so dynamic import
 * will fail in Node.js environments (tests, SSR). We catch that gracefully.
 */
async function getTauriInvoke() {
  if (detectAttempted) return tauriInvoke;
  detectAttempted = true;

  if (
    typeof window === 'undefined' ||
    !(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  ) {
    mockMode = true;
    return null;
  }

  try {
    const mod = await import('@tauri-apps/api/core');
    tauriInvoke = mod.invoke;
    return tauriInvoke;
  } catch {
    mockMode = true;
    return null;
  }
}

// ── Mock data generators ─────────────────────────────────────────

const mockFiles = new Map<string, string>();
const mockRenderCache = new Map<string, string>();
// In-memory chat history mock (browser-only dev): sessionId -> session JSON.
const mockChatSessions = new Map<string, Record<string, unknown>>();
const mockChatPatches = new Map<string, Record<string, unknown>[]>();

function mockPatchesFor(sessionId: string): Record<string, unknown>[] {
  let arr = mockChatPatches.get(sessionId);
  if (!arr) {
    arr = [];
    mockChatPatches.set(sessionId, arr);
  }
  return arr;
}

function mockCanonicalKey(kind: string, path: string): string {
  const norm = path.replace(/\\/g, '/').trim().replace(/\/+$/, '');
  return `${kind}:${norm.toLowerCase()}`;
}

function mockRenderCacheKey(domain: string, hash: string): string {
  return `${domain}:${hash}`;
}

function mockOpenDocument(path: string): DocumentOpenResult {
  const ext = path.split('.').pop()?.toLowerCase() ?? 'md';
  if (ext === 'pdf') {
    return {
      kind: { family: 'binary', subtype: 'pdf', mime: 'application/pdf' },
      path,
      hash: 'mockpdf',
      mtime: Date.now(),
      totalSize: 1024,
      isLargeFile: false,
      loadedBytes: 0,
      mime: 'application/pdf',
      meta: { pageCount: 1 },
    };
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return {
      kind: { family: 'binary', subtype: 'image', mime: `image/${ext}` },
      path,
      hash: 'mockimg',
      mtime: Date.now(),
      totalSize: 2048,
      isLargeFile: false,
      loadedBytes: 0,
      mime: `image/${ext}`,
      meta: { width: 800, height: 600 },
    };
  }
  const content = mockFiles.get(path) ?? '# New Document\n\nStart writing...\n';
  const kind: DocumentKind =
    ext === 'md' || ext === 'markdown' || ext === 'mdx'
      ? { family: 'text', subtype: 'markdown' }
      : { family: 'text', subtype: 'plain' };
  return {
    kind,
    path,
    content,
    hash: simpleHash(content),
    mtime: Date.now(),
    totalSize: content.length,
    isLargeFile: false,
    loadedBytes: new TextEncoder().encode(content).length,
    encoding: 'UTF-8',
  };
}

function mockSaveFile(path: string, content: string, _baseHash: string): SaveResult {
  mockFiles.set(path, content);
  return { ok: true, newHash: simpleHash(content) };
}

function mockReadDir(_path: string): DirEntry[] {
  return [
    { name: 'welcome.md', path: '/mock/welcome.md', isDir: false },
    { name: 'notes.md', path: '/mock/notes.md', isDir: false },
    { name: 'projects', path: '/mock/projects', isDir: true },
  ];
}

function simpleHash(content: string): string {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const chr = content.charCodeAt(i);
    hash = (hash << 5) - hash + chr;
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(16, '0');
}

// ── Public API ───────────────────────────────────────────────────

export type HostIpcDriver = <T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<T>;

let hostIpcDriver: HostIpcDriver | null = null;

/**
 * Register a pluggable host IPC driver.
 * When set, all invoke calls route to this driver instead of Tauri or mock mode.
 * Used by web, browser extensions, and plugin embeds (NexusInk).
 */
export function registerHostIpcDriver(driver: HostIpcDriver | null): void {
  hostIpcDriver = driver;
}

export function getHostIpcDriver(): HostIpcDriver | null {
  return hostIpcDriver;
}

/**
 * Invoke a Tauri command, falling back to custom host driver or mock data in browser-only mode.
 */
export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const reqId = newReqId();

  if (hostIpcDriver) {
    const t0 = performance.now();
    try {
      const result = (await hostIpcDriver<T>(cmd, args)) as T;
      const ms = Math.round(performance.now() - t0);
      log.debug('Host IPC ok', { cmd, reqId, ms, ...safeIpcArgs(args) });
      return result;
    } catch (err) {
      const ms = Math.round(performance.now() - t0);
      const safe = safeIpcArgs(args);
      log.error('Host IPC command failed', { cmd, reqId, ms, ...errorFields(err), ...safe });
      if (JOURNAL_ON_FAIL.has(cmd)) {
        journalError('ipc.failed', {
          cmd,
          reqId,
          ms,
          ...errorFields(err),
          ...safe,
        });
      }
      throw err;
    }
  }

  const invokeFn = await getTauriInvoke();

  if (invokeFn) {
    const t0 = performance.now();
    try {
      const result = (await invokeFn(cmd, args)) as T;
      const ms = Math.round(performance.now() - t0);
      log.debug('IPC ok', { cmd, reqId, ms, ...safeIpcArgs(args) });
      return result;
    } catch (err) {
      const ms = Math.round(performance.now() - t0);
      const safe = safeIpcArgs(args);
      log.error('IPC command failed', { cmd, reqId, ms, ...errorFields(err), ...safe });
      if (JOURNAL_ON_FAIL.has(cmd)) {
        journalError('ipc.failed', {
          cmd,
          reqId,
          ms,
          ...errorFields(err),
          ...safe,
        });
      }
      throw err;
    }
  }

  // Mock mode — return sensible defaults for development
  switch (cmd) {
    case 'open_file':
      return mockOpenDocument((args as { path: string })?.path ?? '/mock/test.md') as unknown as T;
    case 'open_document':
      return mockOpenDocument((args as { path: string })?.path ?? '/mock/test.md') as T;
    case 'detect_document_kind': {
      const path = (args as { path: string })?.path ?? '/mock/test.md';
      return mockOpenDocument(path).kind as T;
    }
    case 'save_document':
    case 'save_file': {
      const a = args as { path: string; content: string; baseHash: string };
      return mockSaveFile(a.path, a.content, a.baseHash) as T;
    }
    case 'show_in_folder':
      return undefined as T;
    case 'rename_path': {
      const a = args as { oldPath: string; newPath: string };
      const c = mockFiles.get(a.oldPath);
      if (c !== undefined) {
        mockFiles.delete(a.oldPath);
        mockFiles.set(a.newPath, c);
      }
      return undefined as T;
    }
    case 'delete_path': {
      const a = args as { path: string };
      mockFiles.delete(a.path);
      return undefined as T;
    }
    case 'create_file': {
      const a = args as { path: string };
      mockFiles.set(a.path, '');
      return undefined as T;
    }
    case 'create_dir':
      return undefined as T;
    case 'duplicate_file': {
      const a = args as { path: string };
      const c = mockFiles.get(a.path) ?? '';
      const p = a.path + '-copy';
      mockFiles.set(p, c);
      return p as T;
    }
    case 'read_dir':
      return mockReadDir((args as { path: string })?.path ?? '/mock') as T;
    case 'watch_path':
    case 'unwatch_path':
      return undefined as T;
    case 'build_index':
      return undefined as T;
    case 'search':
      return [{ path: 'welcome.md', line: 1, snippet: '# Welcome...', score: 0.8 }] as T;
    case 'render_html':
      return `<p>Mock HTML render</p>` as T;
    case 'export_file':
      return '/mock/export.html' as T;
    case 'preview_export_html':
      return '<!DOCTYPE html><html><body class="export-body export-theme-light"><p>Mock export preview</p></body></html>' as T;
    case 'import_asset':
      return '_assets/mock.png' as T;
    case 'read_file_chunk':
      return [] as T;
    case 'read_document_chunk': {
      const a = args as { path: string; byteOffset: number; maxBytes: number };
      const content = mockFiles.get(a.path) ?? '';
      const bytes = new TextEncoder().encode(content);
      const start = Math.min(a.byteOffset, bytes.length);
      const end = Math.min(start + a.maxBytes, bytes.length);
      const slice = new TextDecoder().decode(bytes.slice(start, end));
      return { content: slice, bytesRead: end - start } satisfies FileChunkText as T;
    }
    case 'render_pdf_page':
      return { cachePath: '/mock/page-0.webp', width: 800, height: 1100 } as T;
    case 'get_image_thumbnail':
      return { cachePath: '/mock/thumb.webp', width: 400, height: 300 } as T;
    case 'get_image_info':
      return { width: 800, height: 600, mime: 'image/png' } as T;
    case 'extract_document_text': {
      const path = (args as { path: string })?.path ?? '';
      return (mockFiles.get(path) ?? '') as T;
    }
    case 'extract_pdf_text': {
      const path = (args as { path: string })?.path ?? '';
      return (mockFiles.get(path) ?? '') as T;
    }
    case 'read_file_chunk_text': {
      const a = args as { path: string; offset: number; size: number };
      const content = mockFiles.get(a.path) ?? '';
      const bytes = new TextEncoder().encode(content);
      const start = Math.min(a.offset, bytes.length);
      const end = Math.min(start + a.size, bytes.length);
      const slice = new TextDecoder().decode(bytes.slice(start, end));
      return { content: slice, bytesRead: end - start } satisfies FileChunkText as T;
    }
    case 'write_log':
    case 'write_logs':
    case 'set_log_session_id':
      return undefined as T;
    case 'get_log_dir':
      return '/mock/logs' as T;
    case 'open_log_dir':
      return undefined as T;
    case 'set_log_level':
      return undefined as T;
    case 'export_diagnostics':
      return '/mock/diagnostics/report' as T;
    case 'secrets_get':
      return null as T;
    case 'secrets_set':
    case 'secrets_delete':
      return undefined as T;
    case 'secrets_get_all':
      return (args as { accounts: string[] }).accounts.map(() => null) as T;
    case 'secrets_has_all':
      return (args as { accounts: string[] }).accounts.map(() => false) as T;
    case 'ai_stream_chat':
      return undefined as T;
    case 'ai_stream_cancel':
      return undefined as T;
    case 'save_snapshot':
      return 1 as T;
    case 'list_snapshots':
      return [
        {
          id: 1,
          path: args?.path ?? '/mock/test.md',
          content_hash: 'abc',
          size_bytes: 100,
          created_at: new Date().toISOString(),
          label: 'mock snapshot',
        },
      ] as T;
    case 'get_snapshot':
      return {
        id: 1,
        path: '/mock/test.md',
        content_hash: 'abc',
        content: '# Mock content',
        size_bytes: 14,
        created_at: new Date().toISOString(),
        label: 'mock',
      } as T;
    case 'delete_snapshot':
      return true as T;
    case 'get_render_cache': {
      const a = args as { domain: string; hash: string };
      return (mockRenderCache.get(mockRenderCacheKey(a.domain, a.hash)) ?? null) as T;
    }
    case 'set_render_cache': {
      const a = args as { domain: string; hash: string; html: string };
      mockRenderCache.set(mockRenderCacheKey(a.domain, a.hash), a.html);
      return undefined as T;
    }
    case 'invalidate_render_cache': {
      const a = args as { domain?: string };
      if (a?.domain) {
        const prefix = `${a.domain}:`;
        for (const key of [...mockRenderCache.keys()]) {
          if (key.startsWith(prefix)) mockRenderCache.delete(key);
        }
      } else {
        mockRenderCache.clear();
      }
      return undefined as T;
    }
    case 'chat_canonical_key': {
      const a = args as { kind: string; path: string };
      return mockCanonicalKey(a.kind, a.path) as T;
    }
    case 'chat_list_sessions': {
      const a = args as { workspaceKey: string; limit?: number; offset?: number };
      const ws = (a.workspaceKey ?? '').toLowerCase();
      const all = [...mockChatSessions.values()]
        .filter((s) => String((s as Record<string, unknown>).workspaceKey).toLowerCase() === ws)
        .sort((x, y) =>
          String((y as Record<string, unknown>).updatedAt ?? '').localeCompare(
            String((x as Record<string, unknown>).updatedAt ?? ''),
          ),
        );
      const offset = a.offset ?? 0;
      const limit = a.limit ?? 50;
      return all.slice(offset, offset + limit).map((s) => {
        const r = s as Record<string, unknown>;
        const msgs = (r.messages as unknown[]) ?? [];
        return {
          id: r.id,
          workspaceKey: r.workspaceKey,
          workspaceKind: r.workspaceKind,
          workspacePath: r.workspacePath,
          workspaceLabel: r.workspaceLabel,
          title: r.title,
          mode: r.mode,
          modelId: r.modelId,
          messageCount: msgs.length,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          lastChatAt: r.lastChatAt ?? null,
        };
      }) as T;
    }
    case 'chat_get_session': {
      const a = args as { sessionId: string };
      return ((mockChatSessions.get(a.sessionId) as T | undefined) ?? null) as T;
    }
    case 'chat_upsert_session': {
      const a = args as { session: Record<string, unknown> };
      mockChatSessions.set(String(a.session.id), { ...a.session });
      return undefined as T;
    }
    case 'chat_delete_session': {
      const a = args as { sessionId: string };
      mockChatPatches.delete(a.sessionId);
      return mockChatSessions.delete(a.sessionId) as T;
    }
    case 'chat_rename_session': {
      const a = args as { sessionId: string; title: string };
      const cur = mockChatSessions.get(a.sessionId);
      if (cur) mockChatSessions.set(a.sessionId, { ...cur, title: a.title });
      return undefined as T;
    }
    case 'chat_clear_workspace': {
      const a = args as { workspaceKey: string };
      const ws = (a.workspaceKey ?? '').toLowerCase();
      let n = 0;
      for (const [id, s] of [...mockChatSessions]) {
        if (String((s as Record<string, unknown>).workspaceKey).toLowerCase() === ws) {
          mockChatSessions.delete(id);
          mockChatPatches.delete(id);
          n += 1;
        }
      }
      return n as T;
    }
    case 'chat_search': {
      const a = args as { workspaceKey?: string; query: string; limit?: number };
      const q = (a.query ?? '').toLowerCase();
      const ws = a.workspaceKey?.toLowerCase();
      const hits: Record<string, unknown>[] = [];
      for (const s of mockChatSessions.values()) {
        const r = s as Record<string, unknown>;
        if (ws && String(r.workspaceKey).toLowerCase() !== ws) continue;
        for (const m of (r.messages as Record<string, unknown>[]) ?? []) {
          if (
            String(m.content ?? '')
              .toLowerCase()
              .includes(q)
          ) {
            hits.push({
              sessionId: r.id,
              messageId: m.id,
              workspaceKey: r.workspaceKey,
              role: m.role,
              snippet: String(m.content ?? '').slice(0, 240),
              createdAt: m.createdAt,
            });
            if (hits.length >= (a.limit ?? 20)) break;
          }
        }
      }
      return hits as T;
    }
    case 'chat_workspace_stats': {
      const a = args as { workspaceKey: string };
      const ws = (a.workspaceKey ?? '').toLowerCase();
      let sc = 0;
      let mc = 0;
      let last: string | null = null;
      for (const s of mockChatSessions.values()) {
        const r = s as Record<string, unknown>;
        if (String(r.workspaceKey).toLowerCase() !== ws) continue;
        sc += 1;
        mc += ((r.messages as unknown[]) ?? []).length;
        const t = String((r.lastChatAt as string | null) ?? (r.updatedAt as string) ?? '');
        if (!last || t > last) last = t;
      }
      return {
        workspaceKey: a.workspaceKey,
        sessionCount: sc,
        messageCount: mc,
        lastChatAt: last,
      } as T;
    }
    case 'chat_record_patch': {
      const a = args as {
        sessionId: string;
        userMessageId: string;
        path: string;
        beforeLen: number;
        afterLen: number;
        diff: string;
        beforeContent?: string;
        afterContent?: string;
      };
      const arr = mockPatchesFor(a.sessionId);
      const idx = arr.findIndex(
        (p) => String(p.userMessageId) === a.userMessageId && String(p.path) === a.path,
      );
      const rec = {
        sessionId: a.sessionId,
        userMessageId: a.userMessageId,
        path: a.path,
        beforeLen: a.beforeLen,
        afterLen: a.afterLen,
        beforeContent: (a.beforeContent ?? '').slice(0, 262144),
        afterContent: (a.afterContent ?? '').slice(0, 262144),
        diff: (a.diff ?? '').slice(0, 20000),
        createdAt: new Date().toISOString(),
      };
      if (idx >= 0) arr[idx] = rec;
      else arr.push(rec);
      return undefined as T;
    }
    case 'chat_list_patches': {
      const a = args as { sessionId: string };
      return (mockChatPatches.get(a.sessionId) ?? []) as T;
    }
    case 'chat_list_workspaces': {
      const byWs = new Map<string, Record<string, unknown>>();
      for (const s of mockChatSessions.values()) {
        const r = s as Record<string, unknown>;
        const key = String(r.workspaceKey);
        const cur =
          byWs.get(key) ??
          ({
            workspaceKey: key,
            workspaceKind: r.workspaceKind,
            workspacePath: r.workspacePath,
            workspaceLabel: r.workspaceLabel,
            sessionCount: 0,
            messageCount: 0,
            lastChatAt: null,
          } as Record<string, unknown>);
        cur.sessionCount = (cur.sessionCount as number) + 1;
        cur.messageCount = (cur.messageCount as number) + ((r.messages as unknown[]) ?? []).length;
        const t = String((r.lastChatAt as string | null) ?? (r.updatedAt as string) ?? '');
        if (!cur.lastChatAt || t > String(cur.lastChatAt)) cur.lastChatAt = t;
        byWs.set(key, cur);
      }
      return [...byWs.values()].sort((a, b) =>
        String(b.lastChatAt ?? '').localeCompare(String(a.lastChatAt ?? '')),
      ) as T;
    }
    case 'chat_export_markdown': {
      const a = args as { sessionId: string };
      const s = mockChatSessions.get(a.sessionId) as Record<string, unknown> | undefined;
      if (!s) throw new Error('session not found (mock mode)');
      const msgs = ((s.messages as Record<string, unknown>[]) ?? [])
        .map((m) => `## ${m.role}\n\n${m.content}\n`)
        .join('\n');
      return `# ${s.title}\n\n${msgs}` as T;
    }
    case 'chat_estimate_size':
      return 0 as T;
    case 'chat_prune':
      return 0 as T;
    default:
      log.error('Unknown IPC command (mock mode)', { cmd, reqId });
      throw new Error(`Unknown IPC command (mock mode): ${cmd}`);
  }
}

/**
 * Check if running in mock mode (no Tauri available).
 */
export function isMockMode(): boolean {
  return mockMode;
}
