/**
 * Chat history sync — thin IPC bridge + debounce.
 * No Svelte runes here; ai-chat.svelte.ts owns state.
 */

import { invoke } from '@nexus-note/ipc';
import type {
  ChatSessionSummary,
  ChatSearchHit,
  PersistedChatSession,
  WorkspaceChatStats,
} from '@nexus-note/ipc';
import { canonicalWorkspaceKey } from '@nexus-note/ai';
import type { ChatTarget } from './file-system.svelte';
import { getLogger, journalInfo, journalError, errorFields } from '@nexus-note/logger';

const log = getLogger('ChatHistorySync');

export function workspaceKeyForTarget(target: ChatTarget): string {
  if (target.type === 'workspace') {
    return canonicalWorkspaceKey('folder', target.rootPath);
  }
  return canonicalWorkspaceKey('file', target.path);
}

export function workspaceMetaForTarget(target: ChatTarget): {
  kind: string;
  path: string;
  label: string;
} {
  if (target.type === 'workspace') {
    return { kind: 'folder', path: target.rootPath, label: target.label };
  }
  return { kind: 'file', path: target.path, label: target.label };
}

const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const DEBOUNCE_MS = 600;

export function isChatHistoryEnabled(): boolean {
  try {
    const raw = localStorage.getItem('nexusnote-ai-preferences');
    if (!raw) return true;
    const p = JSON.parse(raw) as { chatHistoryEnabled?: boolean };
    return p.chatHistoryEnabled !== false;
  } catch {
    return true;
  }
}

async function invokeSafe<T>(
  cmd: string,
  args?: Record<string, unknown>,
  fallback?: T,
): Promise<T> {
  if (!isChatHistoryEnabled() && (cmd === 'chat_upsert_session' || cmd === 'chat_record_patch')) {
    return undefined as T;
  }
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    log.warn(`chat history ${cmd} failed`, { ...errorFields(e) });
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

export async function listSessions(
  workspaceKey: string,
  limit = 50,
  offset = 0,
): Promise<ChatSessionSummary[]> {
  return invokeSafe<ChatSessionSummary[]>(
    'chat_list_sessions',
    { workspaceKey, limit, offset },
    [],
  );
}

export async function getSession(sessionId: string): Promise<PersistedChatSession | null> {
  return invokeSafe<PersistedChatSession | null>('chat_get_session', { sessionId }, null);
}

export async function upsertSessionNow(session: PersistedChatSession): Promise<void> {
  if (!isChatHistoryEnabled()) return;
  try {
    await invoke('chat_upsert_session', { session });
    journalInfo('ai.chat.persisted', {
      sessionId: session.id,
      workspaceKey: session.workspaceKey,
      messageCount: session.messages.length,
    });
  } catch (e) {
    journalError('ai.chat.persist.failed', {
      sessionId: session.id,
      ...errorFields(e),
    });
    throw e;
  }
}

/** Debounced write — streaming deltas call this; done/error flush immediately. */
export function schedulePersist(session: PersistedChatSession): void {
  if (!isChatHistoryEnabled()) return;
  const prev = debounceTimers.get(session.id);
  if (prev) clearTimeout(prev);
  const timer = setTimeout(() => {
    debounceTimers.delete(session.id);
    void upsertSessionNow(session).catch((e) => { log.debug('upsertSessionNow failed', { ...errorFields(e) }); });
  }, DEBOUNCE_MS);
  debounceTimers.set(session.id, timer);
}

export async function flushPersist(session: PersistedChatSession): Promise<void> {
  const prev = debounceTimers.get(session.id);
  if (prev) {
    clearTimeout(prev);
    debounceTimers.delete(session.id);
  }
  await upsertSessionNow(session);
}

export async function deleteSession(sessionId: string): Promise<boolean> {
  return invokeSafe<boolean>('chat_delete_session', { sessionId }, false);
}

export async function renameSession(sessionId: string, title: string): Promise<void> {
  await invokeSafe('chat_rename_session', { sessionId, title }, undefined);
}

export async function clearWorkspaceHistory(workspaceKey: string): Promise<number> {
  const n = await invokeSafe<number>('chat_clear_workspace', { workspaceKey }, 0);
  journalInfo('ai.chat.workspaceCleared', { workspaceKey, removed: n });
  return n;
}

export async function searchHistory(
  query: string,
  workspaceKey?: string,
  limit = 20,
): Promise<ChatSearchHit[]> {
  if (!query.trim()) return [];
  return invokeSafe<ChatSearchHit[]>('chat_search', { query, workspaceKey, limit }, []);
}

export async function getWorkspaceStats(workspaceKey: string): Promise<WorkspaceChatStats | null> {
  try {
    return await invoke<WorkspaceChatStats>('chat_workspace_stats', { workspaceKey });
  } catch (e) {
    log.debug('chat_workspace_stats failed', { ...errorFields(e) });
    return null;
  }
}

export async function recordPatchDigest(args: {
  sessionId: string;
  userMessageId: string;
  path: string;
  beforeLen: number;
  afterLen: number;
  diff: string;
  beforeContent?: string;
  afterContent?: string;
}): Promise<void> {
  if (!isChatHistoryEnabled()) return;
  try {
    await invoke('chat_record_patch', {
      sessionId: args.sessionId,
      userMessageId: args.userMessageId,
      path: args.path,
      beforeLen: args.beforeLen,
      afterLen: args.afterLen,
      diff: args.diff.slice(0, 20000),
      beforeContent: (args.beforeContent ?? '').slice(0, 262144),
      afterContent: (args.afterContent ?? '').slice(0, 262144),
    });
  } catch {
    /* audit-only, never break chat */
  }
}

export async function listSessionPatches(
  sessionId: string,
): Promise<import('@nexus-note/ipc').ChatPatchRecord[]> {
  try {
    return await invoke<import('@nexus-note/ipc').ChatPatchRecord[]>('chat_list_patches', {
      sessionId,
    });
  } catch {
    return [];
  }
}

export async function listHistoryWorkspaces(): Promise<
  import('@nexus-note/ipc').WorkspaceHistoryEntry[]
> {
  try {
    return await invoke<import('@nexus-note/ipc').WorkspaceHistoryEntry[]>('chat_list_workspaces');
  } catch {
    return [];
  }
}

export async function exportSessionMarkdown(sessionId: string): Promise<string> {
  return invoke<string>('chat_export_markdown', { sessionId });
}

export async function estimateHistorySize(): Promise<number> {
  return invokeSafe<number>('chat_estimate_size', undefined, 0);
}

export async function pruneHistory(args?: {
  workspaceKey?: string;
  keepPerWorkspace?: number;
  maxBytes?: number;
}): Promise<number> {
  return invokeSafe<number>('chat_prune', { ...(args ?? {}) }, 0);
}

let lastStartupPrune = 0;
/** P3: startup/global quota (100MB), throttled to once per 10min, fire-and-forget. */
export function pruneOnStartupFireAndForget(): void {
  const now = Date.now();
  if (now - lastStartupPrune < 10 * 60 * 1000) return;
  lastStartupPrune = now;
  void invokeSafe<number>('chat_prune', {}, 0).catch((e) => { log.debug('chat_prune failed', { ...errorFields(e) }); });
}
