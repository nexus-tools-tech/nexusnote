/**
 * AI chat store — multi-session chat with workspace / standalone-file targets + Agent.
 */

import {
  getLogger,
  beginJournalAction,
  journalInfo,
  journalWarn,
  journalError,
  journalCount,
  errorFields,
} from '@nexus-note/logger';
import { t } from '@nexus-note/i18n';
import { mapAppError, getAppErrorCode } from '../errors/mapAppError';
import {
  MODELS,
  isModelReady,
  runIntel,
  replyPermission,
  isWriteToolResult,
  serializeMessage,
  deserializeMessage,
  deriveSessionTitle,
  providerNeedsKey,
  hasProviderKey as checkProviderKey,
  type ProviderId,
  type IntelIntentHint,
  type IntelMode,
  type ScopeResolution,
  type PermissionRequestEvent,
  type PermissionReply,
  type ToolStep,
  type AgentRole,
  type AttachedContextItem,
  type PatchFileProposal,
} from '@nexus-note/ai';
import type { ChatSessionSummary, ChatSearchHit, PersistedChatSession } from '@nexus-note/ipc';
import {
  workspaceKeyForTarget,
  workspaceMetaForTarget,
  listSessions as historyList,
  getSession as historyGet,
  upsertSessionNow as historyUpsert,
  schedulePersist as historySchedule,
  flushPersist as historyFlush,
  deleteSession as historyDelete,
  renameSession as historyRename,
  clearWorkspaceHistory as historyClearWorkspace,
  searchHistory as historySearch,
  exportSessionMarkdown as historyExport,
  recordPatchDigest,
  listSessionPatches,
  isChatHistoryEnabled,
} from './chat-history-sync';
import { buildWorkbenchSnapshot } from '../ai/doc-intel-bridge';
import { closeAgentReview, dedupePatches } from './agent-review.svelte';
import { friendlyToolLabel, withFriendlyLabel } from '../ai/tool-labels';
import { openAiPanel } from './ai-panel.svelte';
import { isLocalOnlyModelId } from '@nexus-note/ai';
import hostExtension from '@nexus-note/host-extension';
import { getAiPreferences, getKeyPresence, setSelectedModelId, isPlatformLlmActive } from './ai.svelte';
import { updateText, saveDocument, getText, reloadDocumentsFromDisk } from './doc-model.svelte';
import type { ChatTarget } from './file-system.svelte';
import { getCurrentWorkspace } from './file-system.svelte';
import { getEditorHandle } from './editor-view.svelte';

const log = getLogger('AI:Chat');

export type ChatRole = 'user' | 'assistant';

export interface ChatDocContext {
  fileName: string;
  startLine: number;
  endLine: number;
  text: string;
  from: number;
  to: number;
}

export interface EditProposalState {
  messageId: string;
  original: string;
  proposed: string;
  range?: { from: number; to: number; startLine?: number; endLine?: number };
}

export type AssistantBlock =
  | { type: 'text'; content: string }
  | { type: 'tools'; steps: ToolStep[] };

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  docContext?: ChatDocContext;
  attachedContexts?: AttachedContextItem[];
  toolSteps?: ToolStep[];
  blocks?: AssistantBlock[];
}

/** Agent file write tied to the user message that triggered it. */
export interface AgentWriteRecord {
  chatSessionId: string;
  userMessageId: string;
  path: string;
  before: string;
  after: string;
  diff: string;
}

interface AgentRedoEntry {
  chatSessionId: string;
  kind: 'latest' | 'after-message';
  anchorMessageId?: string;
  files: Array<{ path: string; content: string }>;
  restoredWrites: AgentWriteRecord[];
}

export type ChatStatus = 'idle' | 'streaming' | 'error';

/** UI mode: ask = Q&A without agent tools, agent = full agent loop */
export type ChatMode = 'ask' | 'agent';

export interface SendChatOptions {
  mode?: ChatMode;
  intent?: IntelIntentHint;
}

export interface ChatSession {
  id: string;
  target: ChatTarget;
  messages: ChatMessage[];
  status: ChatStatus;
  error: string | null;
  errorCode?: string | null;
  lastScope: ScopeResolution | null;
  pinnedSelection: ChatDocContext | null;
  attachedContexts?: AttachedContextItem[];
  toolSteps: ToolStep[];
  agentSessionId: string | null;
  hasAgentWrites: boolean;
}

let sessions = $state<ChatSession[]>([]);
let activeSessionId = $state<string | null>(null);
let composerFocusNonce = $state(0);
let pendingSend: { text: string; options?: SendChatOptions } | null = null;
let chatMode = $state<ChatMode>('agent');
// ── Per-workspace history (P1/P2) ──
let historySummaries = $state<ChatSessionSummary[]>([]);
let historyLoading = $state(false);
let historyLoadedKey: string | null = null;
let historyRestoring = false;
let pendingPermission = $state<PermissionRequestEvent | null>(null);
let pendingEdit = $state<EditProposalState | null>(null);
let pendingPatches = $state<PatchFileProposal[]>([]);
let agentWriteLog = $state<AgentWriteRecord[]>([]);
let agentRedoStack = $state<AgentRedoEntry[]>([]);
let streamingUserMessageId: string | null = null;
let pendingPlan = $state<string | null>(null);
let truncationMessage = $state<string | null>(null);
let agentRole = $state<AgentRole | null>(null);

const abortControllers = new Map<string, AbortController>();

const PLACEHOLDER_MODEL_IDS = new Set([
  'openrouter-custom',
  'openai-compatible-custom',
  'lmstudio-local',
  'ollama-local',
]);

function newId(prefix = 'msg'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getActiveSession(): ChatSession | null {
  if (!activeSessionId) return null;
  return sessions.find((s) => s.id === activeSessionId) ?? null;
}

function patchSession(id: string, patch: Partial<ChatSession>): void {
  sessions = sessions.map((s) => (s.id === id ? { ...s, ...patch } : s));
}

function targetKey(target: ChatTarget): string {
  return target.type === 'workspace' ? `ws:${target.workspaceId}` : `file:${target.path}`;
}

function sessionLabel(target: ChatTarget): string {
  return target.label;
}

// ── History serialize/restore (P1) ─────────────────────────────────

function buildPersistedSession(session: ChatSession): PersistedChatSession | null {
  try {
    const wsKey = workspaceKeyForTarget(session.target);
    const meta = workspaceMetaForTarget(session.target);
    const prefs = getAiPreferences();
    const now = new Date().toISOString();
    const firstUser = session.messages.find((m) => m.role === 'user');
    const title =
      deriveSessionTitle(
        session.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt,
        })),
        t('ai.history.newChat'),
      ) || sessionLabel(session.target);
    void firstUser;
    return {
      id: session.id,
      workspaceKey: wsKey,
      workspaceKind: meta.kind,
      workspacePath: meta.path,
      workspaceLabel: meta.label,
      title,
      mode: chatMode,
      modelId: prefs.selectedModelId,
      intent: null,
      agentSessionId: session.agentSessionId,
      agentRole: agentRole,
      hasAgentWrites: session.hasAgentWrites,
      messageCount: session.messages.length,
      createdAt: now,
      updatedAt: now,
      lastChatAt: now,
      messages: session.messages.map((m, i) =>
        serializeMessage(
          {
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
            docContext: m.docContext,
            attachedContexts: m.attachedContexts,
            toolSteps: m.toolSteps as never,
            blocks: m.blocks as never,
          },
          i,
          prefs.selectedModelId,
        ),
      ),
    };
  } catch (e) {
    log.warn('buildPersistedSession failed', { ...errorFields(e) });
    return null;
  }
}

function applyPersistedToMemory(p: PersistedChatSession): ChatSession {
  const target: ChatTarget =
    p.workspaceKind === 'file'
      ? { type: 'file', path: p.workspacePath, label: p.workspaceLabel || p.workspacePath }
      : {
          type: 'workspace',
          workspaceId: 'ws-current',
          rootPath: p.workspacePath,
          label: p.workspaceLabel || p.workspacePath,
        };
  return {
    id: p.id,
    target,
    messages: p.messages.map((m) => {
      const d = deserializeMessage({
        id: m.id,
        role: m.role,
        content: m.content,
        docContextJson: m.docContextJson,
        toolStepsJson: m.toolStepsJson,
        blocksJson: m.blocksJson,
        modelId: m.modelId,
        createdAt: m.createdAt,
        seq: m.seq,
      });
      return {
        id: d.id,
        role: d.role,
        content: d.content,
        createdAt: d.createdAt,
        docContext: d.docContext,
        attachedContexts: d.attachedContexts,
        toolSteps: (d.toolSteps as unknown as ChatMessage['toolSteps']) ?? [],
        blocks: (d.blocks as unknown as ChatMessage['blocks']) ?? [],
      };
    }),
    status: 'idle',
    error: null,
    errorCode: null,
    lastScope: null,
    pinnedSelection: null,
    attachedContexts: [],
    toolSteps: [],
    agentSessionId: p.agentSessionId ?? null,
    hasAgentWrites: p.hasAgentWrites,
  };
}

function persistSessionDebounced(sessionId: string): void {
  if (!isChatHistoryEnabled()) return;
  const s = sessions.find((x) => x.id === sessionId);
  if (!s || s.messages.length === 0) return;
  const p = buildPersistedSession(s);
  if (p) historySchedule(p);
}

async function persistSessionImmediate(sessionId: string): Promise<void> {
  if (!isChatHistoryEnabled()) return;
  const s = sessions.find((x) => x.id === sessionId);
  if (!s || s.messages.length === 0) return;
  const p = buildPersistedSession(s);
  if (p) {
    try {
      await historyFlush(p);
    } catch {
      /* journal already recorded */
    }
  }
}

export function getWorkspaceHistorySummaries(): ChatSessionSummary[] {
  return historySummaries;
}

export function isChatHistoryLoading(): boolean {
  return historyLoading;
}

export function getHistoryLoadedKey(): string | null {
  return historyLoadedKey;
}

let historyHasMore = $state(false);

export function hasMoreHistorySummaries(): boolean {
  return historyHasMore;
}

const HISTORY_PAGE = 50;

export async function refreshHistorySummaries(): Promise<void> {
  const target = resolveDefaultChatTarget() ?? getActiveSession()?.target ?? null;
  if (!target) {
    historySummaries = [];
    historyHasMore = false;
    return;
  }
  try {
    const list = await historyList(workspaceKeyForTarget(target), HISTORY_PAGE, 0);
    historySummaries = list;
    historyHasMore = list.length >= HISTORY_PAGE;
  } catch {
    /* keep stale */
  }
}

export async function loadMoreHistorySummaries(): Promise<void> {
  const target = resolveDefaultChatTarget() ?? getActiveSession()?.target ?? null;
  if (!target || historyLoading) return;
  try {
    const list = await historyList(
      workspaceKeyForTarget(target),
      HISTORY_PAGE,
      historySummaries.length,
    );
    historySummaries = [...historySummaries, ...list];
    historyHasMore = list.length >= HISTORY_PAGE;
  } catch {
    /* keep stale */
  }
}

/**
 * 当前工作区历史懒加载：DB 列表 -> 若内存空且 DB 有，则恢复最新一条为 active。
 * 由工作区打开流程调用；重复调用按 workspaceKey 去重。
 */
export async function ensureHistoryForCurrentWorkspace(): Promise<void> {
  const target = resolveDefaultChatTarget();
  if (!target || !isChatHistoryEnabled()) return;
  const wsKey = workspaceKeyForTarget(target);
  if (historyLoadedKey === wsKey || historyLoading) return;
  historyLoading = true;
  try {
    const list = await historyList(wsKey, 50, 0);
    historySummaries = list;
    historyLoadedKey = wsKey;
    if (sessions.length === 0 && list.length > 0) {
      historyRestoring = true;
      try {
        const first = list[0];
        const full = first ? await historyGet(first.id) : null;
        if (full) {
          const restored = applyPersistedToMemory(full);
          sessions = [restored];
          activeSessionId = restored.id;
          chatMode = 'agent';
          if (full.agentRole) agentRole = full.agentRole as AgentRole;
          await rehydratePatchesForSession(restored.id);
          journalInfo('ai.chat.restored', {
            sessionId: restored.id,
            workspaceKey: wsKey,
            messageCount: restored.messages.length,
          });
        }
      } finally {
        historyRestoring = false;
      }
    }
    void historyRestoring;
  } catch (e) {
    log.warn('ensureHistoryForCurrentWorkspace failed', { ...errorFields(e) });
  } finally {
    historyLoading = false;
  }
}

/**
 * 从历史抽屉打开一条记录（全量加载并设为 active）。
 * 同时从 chat_patches 重建 revert 所需的 pendingPatches/agentWriteLog，
 * 因此重启后仍可撤销该会话的 Agent 写文件。
 */
export async function restoreHistorySession(sessionId: string): Promise<void> {
  const full = await historyGet(sessionId);
  if (!full) return;
  const restored = applyPersistedToMemory(full);
  const idx = sessions.findIndex((s) => s.id === restored.id);
  if (idx >= 0) {
    sessions = sessions.map((s) => (s.id === restored.id ? restored : s));
  } else {
    sessions = [...sessions, restored];
  }
  activeSessionId = restored.id;
  chatMode = 'agent';
  agentRole = (full.agentRole as AgentRole | null) ?? agentRole;
  // 重建补丁审计视图（只读恢复，不自动写文件）
  await rehydratePatchesForSession(sessionId);
  await refreshHistorySummaries();
  requestChatComposerFocus();
  journalInfo('ai.chat.restored', {
    sessionId,
    workspaceKey: full.workspaceKey,
    messageCount: restored.messages.length,
  });
}

export async function deleteHistorySession(sessionId: string): Promise<void> {
  await historyDelete(sessionId);
  sessions = sessions.filter((s) => s.id !== sessionId);
  if (activeSessionId === sessionId) {
    activeSessionId = sessions[sessions.length - 1]?.id ?? null;
  }
  await refreshHistorySummaries();
}

export async function renameHistorySession(sessionId: string, title: string): Promise<void> {
  const t = title.trim().slice(0, 60);
  if (!t) return;
  await historyRename(sessionId, t);
  await refreshHistorySummaries();
}

export async function clearWorkspaceHistoryNow(): Promise<number> {
  const target = resolveDefaultChatTarget() ?? getActiveSession()?.target ?? null;
  if (!target) return 0;
  const wsKey = workspaceKeyForTarget(target);
  const n = await historyClearWorkspace(wsKey);
  historySummaries = [];
  historyLoadedKey = wsKey;
  return n;
}

export async function searchWorkspaceHistory(query: string): Promise<ChatSearchHit[]> {
  const target = resolveDefaultChatTarget() ?? getActiveSession()?.target ?? null;
  const wsKey = target ? workspaceKeyForTarget(target) : undefined;
  return historySearch(query, wsKey, 20);
}

export async function exportActiveSessionMarkdown(): Promise<string | null> {
  const s = getActiveSession();
  if (!s) return null;
  try {
    return await historyExport(s.id);
  } catch (e) {
    log.debug('exportActiveSessionMarkdown failed', { ...errorFields(e) });
    return null;
  }
}

export async function exportSessionMarkdownById(sessionId: string): Promise<string | null> {
  try {
    return await historyExport(sessionId);
  } catch (e) {
    log.debug('exportSessionMarkdownById failed', { ...errorFields(e) });
    return null;
  }
}

let historyWorkspacesCache = $state<import('@nexus-note/ipc').WorkspaceHistoryEntry[]>([]);

export function getHistoryWorkspaces(): import('@nexus-note/ipc').WorkspaceHistoryEntry[] {
  return historyWorkspacesCache;
}

export async function refreshHistoryWorkspaces(): Promise<void> {
  try {
    const { listHistoryWorkspaces } = await import('./chat-history-sync');
    historyWorkspacesCache = await listHistoryWorkspaces();
  } catch {
    /* keep stale */
  }
}

/**
 * 从“历史工作区”打开一个之前处理过的工作区：
 * 走 openWorkspace 脏守卫，成功后历史自动懒加载。
 */
export async function openHistoryWorkspace(kind: string, path: string): Promise<boolean> {
  try {
    const fs = await import('./file-system.svelte');
    const k = kind === 'file' ? 'file' : 'folder';
    return await fs.openWorkspace(path, k as 'folder' | 'file');
  } catch {
    return false;
  }
}

export async function flushChatHistoryBeforeSwitch(): Promise<void> {
  const jobs = sessions
    .filter((s) => s.messages.length > 0)
    .map((s) => {
      const p = buildPersistedSession(s);
      return p ? historyFlush(p).catch((e) => { log.debug('flush failed', { ...errorFields(e) }); }) : Promise.resolve();
    });
  await Promise.all(jobs);
}

async function rehydratePatchesForSession(sessionId: string): Promise<void> {
  try {
    const patches = await listSessionPatches(sessionId);
    if (patches.length === 0) {
      pendingPatches = [];
      return;
    }
    const proposals: PatchFileProposal[] = patches
      .filter((p) => p.beforeContent !== p.afterContent)
      .map((p) => ({ path: p.path, before: p.beforeContent, after: p.afterContent, diff: p.diff }));
    pendingPatches = upsertPatchList([], proposals);
    const tagged: AgentWriteRecord[] = patches.map((p) => ({
      chatSessionId: sessionId,
      userMessageId: p.userMessageId,
      path: p.path,
      before: p.beforeContent,
      after: p.afterContent,
      diff: p.diff,
    }));
    agentWriteLog = [...agentWriteLog.filter((w) => w.chatSessionId !== sessionId), ...tagged];
    patchSession(sessionId, { hasAgentWrites: true });
  } catch {
    pendingPatches = [];
  }
}

/**
 * 单工作区：默认 target 恒为 current，无“选择项目”。
 * folder → workspace target；file → file target；无工作区 → null。
 */
export function resolveDefaultChatTarget(): ChatTarget | null {
  const ws = getCurrentWorkspace();
  if (!ws) return null;
  if (ws.kind === 'folder') {
    return {
      type: 'workspace',
      workspaceId: ws.id,
      rootPath: ws.path,
      label: ws.label,
    };
  }
  return {
    type: 'file',
    path: ws.path,
    label: ws.label,
  };
}

function ensureActiveChatSession(): ChatSession | null {
  const existing = getActiveSession();
  if (existing) {
    // 会话 target 若与 current 不一致（理论上只在切换瞬间），重建而非沿用
    const fresh = resolveDefaultChatTarget();
    if (fresh && targetKey(existing.target) !== targetKey(fresh)) {
      createChatSession(fresh);
      return getActiveSession();
    }
    return existing;
  }
  const target = resolveDefaultChatTarget();
  if (!target) return null;
  createChatSession(target);
  return getActiveSession();
}

/** 单工作区：消息恒用 current 会话，不再按“这个文件”另建 file 会话。 */
function ensureSessionForMessage(_text: string): ChatSession | null {
  return ensureActiveChatSession();
}

export function getChatSessions(): ChatSession[] {
  return sessions;
}

export function getActiveChatSessionId(): string | null {
  return activeSessionId;
}

export function getActiveChatTarget(): ChatTarget | null {
  return getActiveSession()?.target ?? null;
}

export function getChatMessages(): ChatMessage[] {
  return getActiveSession()?.messages ?? [];
}

export function getChatStatus(): ChatStatus {
  return getActiveSession()?.status ?? 'idle';
}

export function getChatError(): string | null {
  return getActiveSession()?.error ?? null;
}

export function getChatErrorCode(): string | null {
  return getActiveSession()?.errorCode ?? null;
}

export function getLastScopeResolution(): ScopeResolution | null {
  return getActiveSession()?.lastScope ?? null;
}

export function getComposerPendingSelection(): ChatDocContext | null {
  return getActiveSession()?.pinnedSelection ?? null;
}

export function getComposerFocusNonce(): number {
  return composerFocusNonce;
}

export function getChatMode(): ChatMode {
  return 'agent';
}

export function setChatMode(mode: ChatMode): void {
  chatMode = mode;
}

/** @deprecated Use getChatMode */
export function getIntelMode(): IntelMode {
  return 'agent';
}

/** @deprecated Use setChatMode */
export function setIntelMode(mode: IntelMode): void {
  chatMode = mode === 'agent' ? 'agent' : 'agent';
}

function toIntelMode(
  _mode?: ChatMode,
  _intent?: IntelIntentHint,
  _isWorkspaceTarget = false,
): IntelMode {
  return 'agent';
}

const WRITE_TO_FILE_PATTERN =
  /(?:更新到文件|写入文件|保存到文件|修改文件|写到文件|并更新|帮我改|帮我写|添加到末尾|追加到|写到末尾|加到末尾)/i;

function resolveEffectiveChatMode(
  _text: string,
  _mode?: ChatMode,
  _isWorkspaceTarget = false,
  _intent?: IntelIntentHint,
): ChatMode {
  return 'agent';
}

export function getChatTargetPath(target: ChatTarget | null): string | null {
  if (!target) return null;
  return target.type === 'workspace' ? target.rootPath : target.path;
}

export function getPendingPermission(): PermissionRequestEvent | null {
  return pendingPermission;
}

export function getPendingEdit(): EditProposalState | null {
  return pendingEdit;
}

export function getPendingPatches(): PatchFileProposal[] {
  return pendingPatches;
}

export function getPendingPlan(): string | null {
  return pendingPlan;
}

export function getTruncationMessage(): string | null {
  return truncationMessage;
}

export function getAgentRole(): AgentRole | null {
  return agentRole;
}

export function dismissPatch(path: string): void {
  pendingPatches = pendingPatches.filter((p) => p.path !== path);
  journalInfo('ai.patch.dismissed', { path });
}

export function dismissAllPatches(): void {
  const fileCount = pendingPatches.length;
  pendingPatches = [];
  if (fileCount > 0) {
    journalInfo('ai.patch.dismissed', { all: true, fileCount });
  }
}

export function dismissPlan(): void {
  pendingPlan = null;
}

export function getActiveToolSteps(): ToolStep[] {
  return getActiveSession()?.toolSteps ?? [];
}

export function hasAgentWrites(): boolean {
  return getActiveSession()?.hasAgentWrites ?? false;
}

export function canRedoAgentChanges(): boolean {
  const session = getActiveSession();
  if (!session) return false;
  return agentRedoStack.some((e) => e.chatSessionId === session.id);
}

function writesForSession(sessionId: string): AgentWriteRecord[] {
  return agentWriteLog.filter((w) => w.chatSessionId === sessionId);
}

function userMessageIdsFrom(session: ChatSession, fromMessageId: string): string[] {
  const idx = session.messages.findIndex((m) => m.id === fromMessageId);
  if (idx < 0) return [];
  return session.messages
    .slice(idx)
    .filter((m) => m.role === 'user')
    .map((m) => m.id);
}

function latestUserMessageIdWithWrites(session: ChatSession): string | null {
  const writes = writesForSession(session.id);
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const msg = session.messages[i];
    if (msg?.role !== 'user') continue;
    if (writes.some((w) => w.userMessageId === msg.id)) return msg.id;
  }
  return null;
}

function collectWritesForMessageIds(
  sessionId: string,
  messageIds: Set<string>,
): AgentWriteRecord[] {
  return writesForSession(sessionId).filter((w) => messageIds.has(w.userMessageId));
}

function dedupeWriteRecords(writes: AgentWriteRecord[]): PatchFileProposal[] {
  const map = new Map<string, AgentWriteRecord>();
  for (const write of writes) {
    const existing = map.get(write.path);
    if (existing) {
      map.set(write.path, { ...write, before: existing.before });
    } else {
      map.set(write.path, write);
    }
  }
  return [...map.values()];
}

function parseWritePatchesFromToolOutput(output: string): PatchFileProposal[] {
  try {
    const parsed = JSON.parse(output) as Record<string, unknown>;
    const patches: PatchFileProposal[] = [];

    if (
      typeof parsed.path === 'string' &&
      typeof parsed.beforeContent === 'string' &&
      typeof parsed.afterContent === 'string'
    ) {
      patches.push({
        path: parsed.path,
        before: parsed.beforeContent,
        after: parsed.afterContent,
        diff: typeof parsed.diff === 'string' ? parsed.diff : '',
      });
    }

    const changes = parsed.fileChanges;
    if (Array.isArray(changes)) {
      for (const item of changes) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        if (
          typeof row.path === 'string' &&
          typeof row.beforeContent === 'string' &&
          typeof row.afterContent === 'string'
        ) {
          patches.push({
            path: row.path,
            before: row.beforeContent,
            after: row.afterContent,
            diff: typeof row.diff === 'string' ? row.diff : '',
          });
        }
      }
    }

    return patches.filter((p) => p.before !== p.after);
  } catch {
    return [];
  }
}

function upsertPatchList(
  existing: PatchFileProposal[],
  incoming: PatchFileProposal[],
): PatchFileProposal[] {
  const map = new Map<string, PatchFileProposal>();
  for (const patch of existing) map.set(patch.path, patch);
  for (const patch of incoming) {
    const prev = map.get(patch.path);
    map.set(
      patch.path,
      prev ? { ...patch, before: prev.before, diff: patch.diff || prev.diff } : patch,
    );
  }
  return [...map.values()];
}

function recordWritePatches(
  sessionId: string,
  userMessageId: string | null,
  patches: PatchFileProposal[],
): void {
  if (!userMessageId || patches.length === 0) return;
  const paths = new Set(patches.map((p) => p.path));
  agentWriteLog = agentWriteLog.filter(
    (w) =>
      !(w.chatSessionId === sessionId && w.userMessageId === userMessageId && paths.has(w.path)),
  );
  const tagged: AgentWriteRecord[] = patches.map((file) => ({
    ...file,
    chatSessionId: sessionId,
    userMessageId,
  }));
  agentWriteLog = [...agentWriteLog, ...tagged];
  pendingPatches = upsertPatchList(pendingPatches, patches);
  // P1/P3: full before/after to Rust so revert works after restart.
  for (const p of patches) {
    void recordPatchDigest({
      sessionId,
      userMessageId,
      path: p.path,
      beforeLen: p.before.length,
      afterLen: p.after.length,
      diff: p.diff || '',
      beforeContent: p.before,
      afterContent: p.after,
    });
  }
  persistSessionDebounced(sessionId);
}

export function hasRevertableWritesAfterMessage(messageId: string): boolean {
  const session = getActiveSession();
  if (!session) return false;
  const ids = new Set(userMessageIdsFrom(session, messageId));
  return collectWritesForMessageIds(session.id, ids).length > 0;
}

export function replyChatPermission(id: string, reply: PermissionReply): void {
  pendingPermission = null;
  journalInfo('ai.permission.reply', { id, reply });
  replyPermission(id, reply);
}

/**
 * 切换工作区时卸载内存会话（由 file-system 调用）。
 * P1 语义变更：先落盘旧工作区（fire-and-forget），再清空内存；
 * 新工作区历史由 ensureHistoryForCurrentWorkspace 懒加载恢复。
 */
export function clearChatSessionsForWorkspaceSwitch(): void {
  for (const [id, ctl] of abortControllers) {
    try {
      ctl.abort();
    } catch {
      /* ignore */
    }
    abortControllers.delete(id);
  }
  // Fire-and-forget flush: capture snapshot before clearing.
  try {
    const pending = sessions
      .filter((s) => s.messages.length > 0)
      .map((s) => buildPersistedSession(s))
      .filter((p): p is PersistedChatSession => !!p);
    if (pending.length > 0 && isChatHistoryEnabled()) {
      void Promise.all(pending.map((p) => historyFlush(p).catch((e) => { log.debug('flush failed', { ...errorFields(e) }); })));
    }
  } catch {
    /* never break workspace switch */
  }
  sessions = [];
  activeSessionId = null;
  pendingSend = null;
  pendingPermission = null;
  pendingEdit = null;
  pendingPatches = [];
  agentWriteLog = [];
  agentRedoStack = [];
  streamingUserMessageId = null;
  pendingPlan = null;
  truncationMessage = null;
  agentRole = null;
  historySummaries = [];
  historyLoadedKey = null;
  journalInfo('ai.chat.clearedOnWorkspaceSwitch', {});
}


export function getComposerAttachedContexts(): AttachedContextItem[] {
  return getActiveSession()?.attachedContexts ?? [];
}

export function addComposerAttachedContext(item: AttachedContextItem): void {
  const session = getActiveSession();
  if (!session) return;
  const current = session.attachedContexts ?? [];
  if (current.some((c) => c.path === item.path)) return;
  patchSession(session.id, {
    attachedContexts: [...current, item],
  });
}

export function removeComposerAttachedContext(id: string): void {
  const session = getActiveSession();
  if (!session) return;
  const current = session.attachedContexts ?? [];
  patchSession(session.id, {
    attachedContexts: current.filter((c) => c.id !== id),
  });
}

export function clearComposerAttachedContexts(): void {
  const session = getActiveSession();
  if (!session) return;
  patchSession(session.id, {
    attachedContexts: [],
  });
}

export function clearComposerPendingSelection(): void {
  const session = getActiveSession();
  if (!session) return;
  patchSession(session.id, { pinnedSelection: null });
}

export function getPinnedChatSelection(): ChatDocContext | null {
  return getComposerPendingSelection();
}

export function requestChatComposerFocus(): void {
  composerFocusNonce += 1;
}

export function createChatSession(target?: ChatTarget): string {
  const resolved = target ?? resolveDefaultChatTarget();
  if (!resolved) return '';
  const existing = sessions.find((s) => targetKey(s.target) === targetKey(resolved));
  if (existing) {
    activeSessionId = existing.id;
    if (existing.target.type === 'workspace') {
      chatMode = 'agent';
    }
    requestChatComposerFocus();
    flushPendingSend();
    return existing.id;
  }

  return createNewChatSession(resolved);
}

/**
 * 强制新建会话（同一工作区可有多条历史会话）。
 * 所有“新建对话”入口都应走这里，而非 createChatSession（后者按 target 去重）。
 */
export function createNewChatSession(target?: ChatTarget): string {
  const resolved = target ?? resolveDefaultChatTarget();
  if (!resolved) return '';
  const id = newId('chat');
  sessions = [
    ...sessions,
    {
      id,
      target: resolved,
      messages: [],
      status: 'idle',
      error: null,
      lastScope: null,
      pinnedSelection: null,
      attachedContexts: [],
      toolSteps: [],
      agentSessionId: null,
      hasAgentWrites: false,
    },
  ];
  activeSessionId = id;
  chatMode = 'agent';
  // 新会话切走旧草稿状态，避免把上一会话的 patch/preview 带过来
  pendingEdit = null;
  pendingPatches = [];
  pendingPlan = null;
  truncationMessage = null;
  requestChatComposerFocus();
  flushPendingSend();
  return id;
}

function flushPendingSend(): void {
  const queued = pendingSend;
  pendingSend = null;
  if (queued) {
    void sendChatMessage(queued.text, queued.options);
  }
}

export function switchChatSession(sessionId: string): void {
  if (!sessions.some((s) => s.id === sessionId)) return;
  activeSessionId = sessionId;
  chatMode = 'agent';
  requestChatComposerFocus();
}

export function closeChatSession(sessionId: string): void {
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return;
  if (session.status === 'streaming') {
    abortControllers.get(sessionId)?.abort();
    abortControllers.delete(sessionId);
  }
  sessions = sessions.filter((s) => s.id !== sessionId);
  if (activeSessionId === sessionId) {
    activeSessionId = sessions[sessions.length - 1]?.id ?? null;
  }
}

export function clearChat(): void {
  const session = getActiveSession();
  if (!session) return;
  if (session.status === 'streaming') stopChat();
  patchSession(session.id, {
    messages: [],
    error: null,
    errorCode: null,
    lastScope: null,
    pinnedSelection: null,
    toolSteps: [],
    hasAgentWrites: false,
    status: 'idle',
  });
  pendingEdit = null;
  pendingPatches = [];
  agentWriteLog = agentWriteLog.filter((w) => w.chatSessionId !== session.id);
  agentRedoStack = agentRedoStack.filter((e) => e.chatSessionId !== session.id);
  streamingUserMessageId = null;
  pendingPlan = null;
  truncationMessage = null;
  agentRole = null;
  // Persist cleared state (explicit empty upsert so reopen doesn't resurrect).
  if (isChatHistoryEnabled()) {
    const cleared = getActiveSession();
    if (cleared) {
      const p = buildPersistedSession(cleared);
      if (p) {
        p.messages = [];
        p.messageCount = 0;
        void historyUpsert(p)
          .then(() => refreshHistorySummaries())
          .catch((e) => { log.debug('historyUpsert failed', { ...errorFields(e) }); });
      }
    }
  }
}

export function stopChat(): void {
  const session = getActiveSession();
  if (!session) return;
  journalInfo('ai.chat.cancelled', { sessionId: session.id });
  abortControllers.get(session.id)?.abort();
  abortControllers.delete(session.id);
  patchSession(session.id, { status: 'idle' });
}

export async function revertAgentChanges(): Promise<void> {
  const session = getActiveSession();
  if (!session) return;

  const latestId = latestUserMessageIdWithWrites(session);
  let writes = latestId ? collectWritesForMessageIds(session.id, new Set([latestId])) : [];

  if (writes.length === 0) {
    const fallback = dedupePatches(getPendingPatches()).filter((p) => p.before !== p.after);
    if (fallback.length === 0) return;
    await executeRevert(
      session,
      fallback,
      {
        kind: 'latest',
        anchorMessageId: latestId ?? undefined,
      },
      [],
    );
    return;
  }

  await executeRevert(
    session,
    dedupeWriteRecords(writes),
    {
      kind: 'latest',
      anchorMessageId: latestId ?? undefined,
    },
    writes,
  );
}

export async function revertAfterMessage(messageId: string): Promise<void> {
  const session = getActiveSession();
  if (!session) return;

  const messageIds = new Set(userMessageIdsFrom(session, messageId));
  const writes = collectWritesForMessageIds(session.id, messageIds);
  const files = writes.length > 0 ? dedupeWriteRecords(writes) : [];
  if (files.length === 0) return;

  await executeRevert(
    session,
    files,
    {
      kind: 'after-message',
      anchorMessageId: messageId,
    },
    writes,
  );
}

export async function redoAgentChanges(): Promise<void> {
  const session = getActiveSession();
  if (!session) return;

  const entryIndex = agentRedoStack.findLastIndex((e) => e.chatSessionId === session.id);
  if (entryIndex < 0) return;
  const entry = agentRedoStack[entryIndex]!;
  agentRedoStack = agentRedoStack.filter((_, i) => i !== entryIndex);

  await applyFileContents(entry.files);

  agentWriteLog = [...agentWriteLog, ...entry.restoredWrites];

  const latestTurnId = latestUserMessageIdWithWrites(session);
  if (latestTurnId) {
    pendingPatches = dedupeWriteRecords(
      collectWritesForMessageIds(session.id, new Set([latestTurnId])),
    );
    patchSession(session.id, { hasAgentWrites: true });
  }

  const paths = entry.files.map((f) => f.path);
  if (paths.length > 0) {
    await reloadDocumentsFromDisk(paths);
  }

  journalInfo('ai.redo', {
    kind: entry.kind,
    anchorMessageId: entry.anchorMessageId,
    fileCount: entry.files.length,
  });
}

async function executeRevert(
  session: ChatSession,
  files: PatchFileProposal[],
  meta: Pick<AgentRedoEntry, 'kind' | 'anchorMessageId'>,
  removedWrites: AgentWriteRecord[] = [],
): Promise<void> {
  const patches = files.filter((f) => f.before !== f.after);
  if (patches.length === 0) return;

  const paths = patches.map((f) => f.path);
  const allSessionWrites = writesForSession(session.id);
  const isFullSessionRevert =
    allSessionWrites.length > 0 && patches.length >= dedupeWriteRecords(allSessionWrites).length;

  const redoFiles: Array<{ path: string; content: string }> = [];
  for (const file of patches) {
    redoFiles.push({ path: file.path, content: file.after });
  }

  agentRedoStack = [
    ...agentRedoStack,
    {
      chatSessionId: session.id,
      kind: meta.kind,
      anchorMessageId: meta.anchorMessageId,
      files: redoFiles,
      restoredWrites: patches.map((file) => ({
        ...file,
        chatSessionId: session.id,
        userMessageId: meta.anchorMessageId ?? 'revert',
      })),
    },
  ];

  const removedKeys = new Set(removedWrites.map((w) => `${w.userMessageId}:${w.path}`));
  if (removedKeys.size > 0) {
    agentWriteLog = agentWriteLog.filter(
      (w) => !(w.chatSessionId === session.id && removedKeys.has(`${w.userMessageId}:${w.path}`)),
    );
  } else {
    const patchPaths = new Set(patches.map((p) => p.path));
    agentWriteLog = agentWriteLog.filter(
      (w) => !(w.chatSessionId === session.id && patchPaths.has(w.path)),
    );
  }

  let restoredPaths = paths;

  if (isFullSessionRevert && session.agentSessionId) {
    try {
      const { invoke } = await import('@nexus-note/ipc');
      const result = await invoke<{ revertedFiles: number; paths?: string[] }>(
        'agent_revert_session',
        { sessionId: session.agentSessionId },
      );
      if (result.revertedFiles > 0) {
        agentWriteLog = agentWriteLog.filter((w) => w.chatSessionId !== session.id);
        restoredPaths = result.paths?.length ? result.paths : paths;
      } else {
        restoredPaths = await revertFilesFromPatches(patches);
      }
    } catch (e) {
      journalWarn('ai.revert', {
        agentSessionId: session.agentSessionId,
        ok: false,
        ...errorFields(e),
      });
      restoredPaths = await revertFilesFromPatches(patches);
    }
  } else {
    restoredPaths = await revertFilesFromPatches(patches);
  }

  const stillHasWrites = writesForSession(session.id).length > 0;
  patchSession(session.id, { hasAgentWrites: stillHasWrites });

  if (!stillHasWrites) {
    closeAgentReview();
    dismissAllPatches();
  } else {
    const latestTurnId = latestUserMessageIdWithWrites(session);
    pendingPatches = latestTurnId
      ? dedupeWriteRecords(collectWritesForMessageIds(session.id, new Set([latestTurnId])))
      : [];
  }

  if (restoredPaths.length > 0) {
    await reloadDocumentsFromDisk(restoredPaths);
  }

  journalInfo('ai.revert', {
    kind: meta.kind,
    anchorMessageId: meta.anchorMessageId,
    ok: true,
    fileCount: patches.length,
  });
}

async function applyFileContents(files: Array<{ path: string; content: string }>): Promise<void> {
  const { invoke } = await import('@nexus-note/ipc');
  await invoke('agent_restore_files', {
    files: files.map((file) => ({
      path: file.path,
      content: file.content,
      deleteIfEmpty: false,
    })),
  });
}

async function revertFilesFromPatches(files: PatchFileProposal[]): Promise<string[]> {
  const { invoke } = await import('@nexus-note/ipc');
  const result = await invoke<{ revertedFiles: number; paths: string[] }>('agent_restore_files', {
    files: files.map((file) => ({
      path: file.path,
      content: file.before,
      deleteIfEmpty: true,
    })),
  });
  return result.paths?.length ? result.paths : files.map((f) => f.path);
}

export async function applyEditProposal(): Promise<void> {
  const edit = pendingEdit;
  if (!edit) return;

  const handle = getEditorHandle();

  // Path 1 (preferred) — PM-range proposal. `edit.range.from/to` are
  // ProseMirror positions (populated from the live PM selection), so they
  // must NEVER be used as string subscripts. Apply through the editor handle
  // instead. Preferred because it cannot land on the wrong occurrence when
  // the document contains repeated text.
  if (edit.range && handle) {
    handle.replaceRange(edit.range.from, edit.range.to, edit.proposed);
    pendingEdit = null;
    journalInfo('ai.edit.applied', {
      messageId: edit.messageId,
      rangeSpan: edit.range.to - edit.range.from,
      via: 'prosemirror',
    });
    await saveDocument();
    return;
  }

  // Path 2 (fallback) — full-document replacement keyed by the original
  // text. The offsets here are Markdown-string offsets derived from
  // `indexOf`, computed against the same string we slice (never PM
  // positions). Only used when no PM range is available (e.g. proposals
  // produced without a live selection); matches the first occurrence.
  if (edit.original?.trim()) {
    const current = handle?.getMarkdown() ?? getText();
    const idx = current.indexOf(edit.original);
    if (idx < 0) {
      log.warn('AI edit proposal original text no longer matches document', {
        messageId: edit.messageId,
      });
      pendingEdit = null;
      return;
    }
    const newText =
      current.slice(0, idx) + edit.proposed + current.slice(idx + edit.original.length);
    if (handle) {
      handle.setMarkdown(newText, { programmatic: true });
    }
    updateText(newText, { userEdit: false, reason: 'ai-rewrite', source: 'ai' });
    pendingEdit = null;
    journalInfo('ai.edit.applied', {
      messageId: edit.messageId,
      rangeSpan: edit.original.length,
      via: 'markdown',
    });
    await saveDocument();
    return;
  }

  log.warn('AI edit proposal not applicable', {
    messageId: edit.messageId,
    hasHandle: !!handle,
    hasRange: !!edit.range,
  });
  pendingEdit = null;
}

export function rejectEditProposal(): void {
  pendingEdit = null;
  journalInfo('ai.edit.rejected', {});
}

export function addSelectionToChat(args: {
  text: string;
  from: number;
  to: number;
  startLine: number;
  endLine: number;
  fileName: string;
  markdown?: string;
}): void {
  const docContext: ChatDocContext = {
    fileName: args.fileName,
    startLine: args.startLine,
    endLine: args.endLine,
    text: args.markdown ?? args.text,
    from: args.from,
    to: args.to,
  };
  const session = getActiveSession();
  if (session) {
    patchSession(session.id, { pinnedSelection: docContext, error: null, errorCode: null });
  }
  openAiPanel();
  requestChatComposerFocus();
}

export function getChatSelectableModels() {
  const prefs = getAiPreferences();
  const platformActive = isPlatformLlmActive();
  const presence = getKeyPresence();

  function isLocalProviderConfigured(provider: ProviderId): boolean {
    if (!prefs.enabledProviders.includes(provider)) return false;
    if (providerNeedsKey(provider)) {
      return !!presence && checkProviderKey(presence, provider);
    }
    if (provider === 'lmstudio') {
      return !!prefs.providerModelIds.lmstudio?.trim();
    }
    if (provider === 'ollama') {
      return !!prefs.providerModelIds.ollama?.trim();
    }
    if (provider === 'openai-compatible') {
      return (
        !!prefs.providerBaseURLs['openai-compatible']?.trim() &&
        !!prefs.providerModelIds['openai-compatible']?.trim()
      );
    }
    if (provider === 'openrouter') {
      return (
        !!prefs.providerModelIds.openrouter?.trim() ||
        (!!presence && checkProviderKey(presence, provider))
      );
    }
    return true;
  }

  const rawList = MODELS.filter((m) => {
    // 1. Remote platform active: remote supports DeepSeek only ("远端是支持ds")
    if (platformActive && m.provider === 'deepseek') {
      if (PLACEHOLDER_MODEL_IDS.has(m.id)) return false;
      if (m.id.endsWith('-custom') || m.id.endsWith('-local')) return false;
      return true;
    }

    // 2. Locally configured models: only show if actually configured ("对于本地模型来说，只要设置了的，才在这里显示，不能显示没有设置的！")
    if (isLocalProviderConfigured(m.provider)) {
      if (m.id === 'lmstudio-local') return !!prefs.providerModelIds.lmstudio?.trim();
      if (m.id === 'ollama-local') return !!prefs.providerModelIds.ollama?.trim();
      if (m.id === 'openai-compatible-custom') {
        return (
          !!prefs.providerBaseURLs['openai-compatible']?.trim() &&
          !!prefs.providerModelIds['openai-compatible']?.trim()
        );
      }
      if (m.id === 'openrouter-custom') {
        return (
          !!prefs.providerModelIds.openrouter?.trim() ||
          (!!presence && checkProviderKey(presence, m.provider))
        );
      }
      if (m.id.endsWith('-custom') || m.id.endsWith('-local')) return false;
      return true;
    }

    return false;
  });

  return rawList.map((m) => {
    if (m.id === 'lmstudio-local' && prefs.providerModelIds.lmstudio?.trim()) {
      return { ...m, label: `LM Studio (${prefs.providerModelIds.lmstudio.trim()})` };
    }
    if (m.id === 'ollama-local' && prefs.providerModelIds.ollama?.trim()) {
      return { ...m, label: `Ollama (${prefs.providerModelIds.ollama.trim()})` };
    }
    if (m.id === 'openai-compatible-custom' && prefs.providerModelIds['openai-compatible']?.trim()) {
      return {
        ...m,
        label: `OpenAI Compatible (${prefs.providerModelIds['openai-compatible'].trim()})`,
      };
    }
    if (m.id === 'openrouter-custom' && prefs.providerModelIds.openrouter?.trim()) {
      return { ...m, label: `OpenRouter (${prefs.providerModelIds.openrouter.trim()})` };
    }
    return m;
  });
}

export function getSelectedChatModelId(): string {
  const selected = getAiPreferences().selectedModelId;
  const models = getChatSelectableModels();
  if (models.length > 0 && !models.some((m) => m.id === selected)) {
    const preferred = models.find((m) => m.id === 'deepseek-v4-flash') ?? models[0];
    return preferred.id;
  }
  return selected;
}

export function selectChatModel(modelId: string): void {
  setSelectedModelId(modelId);
}

export function getSessionTabLabel(session: ChatSession): string {
  // 同一工作区可有多会话：用首条 user 消息区分，否则回退 target 名 + 短 id
  const firstUser = session.messages.find((m) => m.role === 'user' && m.content.trim());
  if (firstUser) {
    const line = firstUser.content.trim().split('\n')[0] ?? '';
    const short = line.trim().slice(0, 18);
    if (short) return short;
  }
  const shortId = session.id.slice(-4);
  return `${sessionLabel(session.target)} #${shortId}`;
}

function upsertAssistantToolStep(
  sessionId: string,
  assistantMsgId: string,
  step: Partial<ToolStep> & { id: string },
): void {
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return;

  const msgIndex = session.messages.findIndex((m) => m.id === assistantMsgId);
  if (msgIndex < 0) return;

  const msg = session.messages[msgIndex]!;
  const steps = msg.toolSteps ?? [];
  const existingIdx = steps.findIndex((s) => s.id === step.id);
  const prev = existingIdx >= 0 ? steps[existingIdx] : undefined;
  const merged: ToolStep = withFriendlyLabel({
    id: step.id,
    toolName: step.toolName || prev?.toolName || '',
    label:
      step.toolName || prev?.toolName
        ? friendlyToolLabel(
            step.toolName || prev?.toolName || '',
            step.status ?? prev?.status ?? 'running',
          )
        : step.label || prev?.label || t('ai.running.default'),
    status: step.status ?? prev?.status ?? 'running',
    output: step.output ?? prev?.output,
    error: step.error ?? prev?.error,
  });

  const toolSteps =
    existingIdx >= 0 ? steps.map((s, i) => (i === existingIdx ? merged : s)) : [...steps, merged];

  const blocks = [...(msg.blocks ?? [])];
  const lastBlock = blocks[blocks.length - 1];
  let toolsBlockIdx: number;
  if (lastBlock?.type === 'tools') {
    toolsBlockIdx = blocks.length - 1;
  } else {
    blocks.push({ type: 'tools', steps: [] });
    toolsBlockIdx = blocks.length - 1;
  }
  const toolsBlock = blocks[toolsBlockIdx] as Extract<AssistantBlock, { type: 'tools' }>;
  const blockSteps = toolsBlock.steps;
  const blockExistingIdx = blockSteps.findIndex((s) => s.id === step.id);
  const blockToolSteps =
    blockExistingIdx >= 0
      ? blockSteps.map((s, i) => (i === blockExistingIdx ? merged : s))
      : [...blockSteps, merged];
  blocks[toolsBlockIdx] = { type: 'tools', steps: blockToolSteps };

  const messages = session.messages.map((m, i) =>
    i === msgIndex ? { ...m, toolSteps, blocks } : m,
  );
  patchSession(sessionId, { messages, toolSteps });
}

function appendAssistantTextDelta(sessionId: string, assistantMsgId: string, text: string): void {
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return;

  const msgIndex = session.messages.findIndex((m) => m.id === assistantMsgId);
  if (msgIndex < 0) return;

  const msg = session.messages[msgIndex]!;
  const blocks = [...(msg.blocks ?? [])];
  const lastBlock = blocks[blocks.length - 1];
  if (lastBlock?.type === 'text') {
    blocks[blocks.length - 1] = { type: 'text', content: lastBlock.content + text };
  } else {
    blocks.push({ type: 'text', content: text });
  }

  const messages = session.messages.map((m, i) =>
    i === msgIndex ? { ...m, content: m.content + text, blocks } : m,
  );
  patchSession(sessionId, { messages });
}

export async function sendChatMessage(text: string, options?: SendChatOptions): Promise<void> {
  const session = ensureSessionForMessage(text);
  if (!session) {
    // 无工作区：不弹选择器，直接提示先打开（顶部下拉 / 文件菜单）
    pendingSend = null;
    log.warn('sendChatMessage blocked: no workspace open');
    return;
  }

  const trimmed = text.trim();
  const pendingContext = session.pinnedSelection;
  const pendingAttachments = session.attachedContexts ? [...session.attachedContexts] : [];
  if ((!trimmed && !pendingContext && pendingAttachments.length === 0) || session.status === 'streaming') return;

  const prefs = getAiPreferences();
  const presence = getKeyPresence();
  if (!presence) {
    patchSession(session.id, { error: t('ai.chat.configNotLoaded'), status: 'error' });
    return;
  }

  const modelId = getSelectedChatModelId();
  if (prefs.selectedModelId !== modelId) {
    setSelectedModelId(modelId);
  }
  const platformAvailable = await hostExtension.isPlatformLlmAvailable();
  if (!isModelReady(modelId, presence, prefs, { platformLlmAvailable: platformAvailable })) {
    patchSession(session.id, { error: t('ai.chat.selectValidModel'), status: 'error' });
    return;
  }

  const userMsg: ChatMessage = {
    id: newId(),
    role: 'user',
    content: trimmed,
    docContext: pendingContext ?? undefined,
    attachedContexts: pendingAttachments.length > 0 ? pendingAttachments : undefined,
    createdAt: Date.now(),
  };
  const assistantMsg: ChatMessage = {
    id: newId(),
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    toolSteps: [],
    blocks: [],
  };

  patchSession(session.id, {
    messages: [...session.messages, userMsg, assistantMsg],
    status: 'streaming',
    error: null,
    lastScope: null,
    pinnedSelection: null,
    toolSteps: [],
  });

  pendingPatches = [];
  agentRedoStack = agentRedoStack.filter((e) => e.chatSessionId !== session.id);
  streamingUserMessageId = userMsg.id;
  pendingPlan = null;
  truncationMessage = null;
  agentRole = null;

  const controller = new AbortController();
  abortControllers.set(session.id, controller);

  const snapshot = await buildWorkbenchSnapshot(session.target, pendingContext ?? null, pendingAttachments);
  const isWorkspaceTarget = session.target.type === 'workspace';

  const history = [...session.messages, userMsg].map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const mode = resolveEffectiveChatMode(
    trimmed,
    options?.mode ?? chatMode,
    isWorkspaceTarget,
    options?.intent,
  );
  const intelModeForRequest = toIntelMode(mode, options?.intent, isWorkspaceTarget);
  if (mode === 'agent' && chatMode !== 'agent') {
    chatMode = 'agent';
  }

  const chatScope = beginJournalAction('ai.chat', {
    sessionId: session.id,
    mode,
    modelId,
    targetType: session.target.type,
    hasSelection: !!pendingContext,
    textLength: trimmed.length,
  });

  try {
    const stream = runIntel({
      request: {
        userText: trimmed,
        modelId,
        signal: controller.signal,
        mode: intelModeForRequest,
        intent: options?.intent,
        isWorkspaceTarget,
        sessionId: session.agentSessionId ?? `agent-${session.id}`,
        agentRole: prefs.agentDefaultRole ?? 'editor',
      },
      snapshot,
      prefs,
      history,
      modelId,
      onPermissionRequest: (request) => {
        pendingPermission = request;
      },
    });

    for await (const event of stream) {
      const current = sessions.find((s) => s.id === session.id);
      if (!current) break;

      if (event.type === 'scope-resolved') {
        patchSession(session.id, { lastScope: event.resolution });
      } else if (event.type === 'text-delta') {
        appendAssistantTextDelta(session.id, assistantMsg.id, event.text);
        persistSessionDebounced(session.id);
      } else if (event.type === 'permission-request') {
        pendingPermission = event.request;
        journalInfo('ai.permission.request', {
          perm: event.request.permission,
          pattern: event.request.pattern,
        });
      } else if (event.type === 'tool-step-start') {
        upsertAssistantToolStep(session.id, assistantMsg.id, withFriendlyLabel(event.step));
      } else if (event.type === 'tool-step-end') {
        const msg = current.messages.find((m) => m.id === assistantMsg.id);
        const existing = msg?.toolSteps?.find((s) => s.id === event.stepId);
        upsertAssistantToolStep(session.id, assistantMsg.id, {
          id: event.stepId,
          toolName: existing?.toolName ?? '',
          status: event.status,
          output: event.output,
          error: event.error,
        });
        if (event.status === 'ok' && event.output) {
          const toolPatches = parseWritePatchesFromToolOutput(event.output);
          if (toolPatches.length > 0) {
            recordWritePatches(session.id, streamingUserMessageId, toolPatches);
            journalInfo('ai.patch.recorded', { fileCount: toolPatches.length, source: 'tool' });
          } else if (isWriteToolResult(event.output)) {
            patchSession(session.id, { hasAgentWrites: true });
          }
        }
        if (event.status === 'ok' && event.output && isWriteToolResult(event.output)) {
          patchSession(session.id, { hasAgentWrites: true });
        } else if (event.status === 'error') {
          journalCount('ai.tool.failed', 10_000, 'ai.tool.failed', {
            toolName: existing?.toolName ?? '',
            stepId: event.stepId,
          });
        }
      } else if (event.type === 'agent-started') {
        patchSession(session.id, { agentSessionId: event.sessionId });
        agentRole = event.role;
        journalInfo('ai.agent.started', { role: event.role, agentSessionId: event.sessionId });
      } else if (event.type === 'patch-proposal') {
        const valid = event.files.filter((f) => f.before !== f.after);
        pendingPatches = upsertPatchList(pendingPatches, valid);
        journalInfo('ai.patch.proposed', { fileCount: valid.length });
      } else if (event.type === 'plan-ready') {
        pendingPlan = event.plan;
      } else if (event.type === 'context-truncated') {
        truncationMessage =
          'message' in event && event.message
            ? event.message
            : event.truncated
              ? t('ai.chat.contextTruncated')
              : null;
        journalWarn('ai.context.truncated', {
          message: truncationMessage?.slice(0, 120),
        });
      } else if (event.type === 'edit-proposal') {
        if ('proposal' in event) {
          pendingEdit = {
            messageId: assistantMsg.id,
            original: event.proposal.original,
            proposed: event.proposal.proposed,
            range: event.proposal.range,
          };
        } else {
          pendingEdit = {
            messageId: assistantMsg.id,
            original: event.original,
            proposed: event.proposed,
            range: event.range,
          };
        }
      } else if (event.type === 'step-finish' && event.finishReason === 'write') {
        patchSession(session.id, { hasAgentWrites: true });
      } else if (event.type === 'done') {
        patchSession(session.id, { status: 'idle' });
        chatScope.end('done', { modelId, mode });
        await persistSessionImmediate(session.id);
        await refreshHistorySummaries();
      } else if (event.type === 'error') {
        const errFields = errorFields(new Error(event.message));
        log.error('Agent error event', { modelId, mode, ...errFields });
        journalError('ai.chat.failed', { modelId, mode, ...errFields });
        chatScope.warn('failed', { ...errorFields(new Error(event.message)) });
        patchSession(session.id, { error: mapAppError(event.message), errorCode: getAppErrorCode(event.message), status: 'error' });
      }
    }

    const final = sessions.find((s) => s.id === session.id);
    if (final?.status === 'streaming') {
      patchSession(session.id, { status: 'idle' });
      if (!chatScope.ended) {
        chatScope.end('done', { modelId, mode });
      }
    }
    await persistSessionImmediate(session.id);
    await refreshHistorySummaries();
  } catch (e) {
    if (controller.signal.aborted) {
      patchSession(session.id, { status: 'idle' });
      await persistSessionImmediate(session.id);
      return;
    }
    log.error('Chat stream failed', { modelId, mode, ...errorFields(e) });
    journalError('ai.chat.failed', { modelId, mode, ...errorFields(e) });
    chatScope.warn('failed', { ...errorFields(e) });
    patchSession(session.id, { error: mapAppError(e), errorCode: getAppErrorCode(e), status: 'error' });
    await persistSessionImmediate(session.id);
  } finally {
    abortControllers.delete(session.id);
    pendingPermission = null;
    streamingUserMessageId = null;
  }
}

export async function analyzeCurrentDocument(): Promise<void> {
  await sendChatMessage(t('ai.chat.analyzePrompt'), { intent: 'analyze', mode: 'agent' });
}
