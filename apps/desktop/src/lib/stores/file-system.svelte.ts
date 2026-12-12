/**
 * File system store — SINGLE-workspace model.
 *
 * 新逻辑（唯一真相源）：
 * - 不管打开文件夹还是单个文件，都视为一个“工作区”，全局同一时刻只有一个 current。
 * - 打开新工作区前必须经过脏检查（prepareCloseAllTabs），取消则中止切换；
 *   通过则 unwatch 旧 root、关闭全部 Tab、清空 AI 会话，再载入新工作区。
 * - 历史工作区以 MRU 下拉形式展现在顶部右侧（WorkspaceSwitcher），持久化到 localStorage。
 * - 左侧边栏 / 右侧 LLM 面板只读 current，绝不维护第二套“项目选择”。
 */

import { invoke } from '@nexus-note/ipc';
import type { DirEntry } from '@nexus-note/ipc';
import { documentDialogFilters } from '@nexus-note/document-core';
import { getDocumentDialogFilterLabels } from '../i18n/dialog-labels';
import { open as tauriOpen } from '@tauri-apps/plugin-dialog';
import {
  getLogger,
  journalInfo,
  journalError,
  journalWarn,
  setLogPathContext,
  errorFields,
} from '@nexus-note/logger';

const log = getLogger('FileSystem');

export type WorkspaceKind = 'folder' | 'file';

export interface Workspace {
  id: string;
  kind: WorkspaceKind;
  /** folder: 文件夹绝对路径；file: 文件绝对路径 */
  path: string;
  label: string;
  /** folder: = path；file: = parent dir（仅作 watch/search 上下文） */
  rootPath: string;
}

export interface RecentWorkspace {
  kind: WorkspaceKind;
  path: string;
  label: string;
  lastOpened: number;
}

/** 兼容旧 WorkspaceFolder 形状（单工作区下的树状态挂在 current 上） */
export interface WorkspaceFolder {
  id: string;
  rootPath: string;
  rootFiles: DirEntry[];
  expandedDirs: Record<string, ExpandedDirState>;
  isLoading: boolean;
  sidebarExpanded: boolean;
  searchIndexReady: boolean;
}

export interface ExpandedDirState {
  entries: DirEntry[];
  expanded: boolean;
}

/** 兼容旧 ChatTarget：单工作区下只会返回最多 1 个 target，新代码不应再使用选择器 */
export type ChatTarget =
  | { type: 'workspace'; workspaceId: string; rootPath: string; label: string }
  | { type: 'file'; path: string; label: string };

// ── State ────────────────────────────────────────────────────────

const SINGLE_ID = 'ws-current';
const RECENT_KEY = 'nexus.workspace.recent.v1';
const CURRENT_KEY = 'nexus.workspace.current.v1';
const MAX_RECENT = 10;

let current = $state<Workspace | null>(null);
let recent = $state<RecentWorkspace[]>([]);

/** folder 工作区的树状态（挂在 current 上，而非数组） */
let rootFiles = $state<DirEntry[]>([]);
let expandedDirs = $state<Record<string, ExpandedDirState>>({});
let isLoading = $state(false);
let searchIndexReady = $state(false);

let searchIndexProgress = $state<{ done: number; total: number } | null>(null);

// ── Helpers ──────────────────────────────────────────────────────

function normalizeFsPath(filePath: string): string {
  const isWin =
    typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('win');
  const normalized = isWin ? filePath.replace(/\//g, '\\') : filePath;
  return normalized.toLowerCase();
}

function workspaceLabel(p: string): string {
  return p.split(/[/\\]/).filter(Boolean).pop() ?? p;
}

function parentDirOf(filePath: string): string {
  const idx = filePath.search(/[/\\][^/\\]+$/);
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

function loadRecentFromStorage(): RecentWorkspace[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((r) => r && typeof r.path === 'string')
      .map(
        (r): RecentWorkspace => ({
          kind: (r.kind === 'file' ? 'file' : 'folder') as WorkspaceKind,
          path: String(r.path),
          label: typeof r.label === 'string' ? r.label : workspaceLabel(String(r.path)),
          lastOpened: typeof r.lastOpened === 'number' ? r.lastOpened : 0,
        }),
      )
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function persistRecent(): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
  } catch {
    /* quota ignore */
  }
}

function persistCurrent(): void {
  try {
    if (current) {
      localStorage.setItem(CURRENT_KEY, JSON.stringify({ kind: current.kind, path: current.path }));
    } else {
      localStorage.removeItem(CURRENT_KEY);
    }
  } catch {
    /* ignore */
  }
}

function addRecent(kind: WorkspaceKind, path: string): void {
  const norm = normalizeFsPath(path);
  recent = [
    { kind, path, label: workspaceLabel(path), lastOpened: Date.now() },
    ...recent.filter((r) => normalizeFsPath(r.path) !== norm),
  ].slice(0, MAX_RECENT);
  persistRecent();
}

function buildFileTree(
  entries: DirEntry[],
  dirs: Record<string, ExpandedDirState>,
): import('./file-system.svelte').FileTreeNode[] {
  const result: import('./file-system.svelte').FileTreeNode[] = [];
  function walk(list: DirEntry[], depth: number) {
    for (const entry of list) {
      const state = dirs[entry.path];
      const isExpanded = entry.isDir && state?.expanded;
      result.push({
        name: entry.name,
        path: entry.path,
        isDir: entry.isDir,
        depth,
        expanded: !!isExpanded,
      });
      if (isExpanded && state?.entries) walk(state.entries, depth + 1);
    }
  }
  walk(entries, 0);
  return result;
}

/** A node in the flattened file tree (one item per row). */
export interface FileTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  depth: number;
  expanded: boolean;
}

function isPathUnderRoot(filePath: string, rootPath: string): boolean {
  const normalizedFile = normalizeFsPath(filePath);
  const normalizedRoot = normalizeFsPath(rootPath).replace(/\\$/, '');
  // 兼容 win/linux 分隔符
  const rootSlash = normalizedRoot.replace(/\\/g, '/');
  const fileSlash = normalizedFile.replace(/\\/g, '/');
  return fileSlash === rootSlash || fileSlash.startsWith(`${rootSlash}/`);
}

function syncPathContext(): void {
  setLogPathContext({ workspaceRoot: current?.rootPath });
}

async function watchAndIndexCurrent(): Promise<void> {
  if (!current) return;
  if (current.kind === 'file') {
    const filePath = current.path;
    void invoke('watch_path', { path: filePath }).catch((e: unknown) => {
      log.warn('Failed to watch file', { path: filePath, ...errorFields(e) });
    });
    searchIndexReady = true;
    return;
  }
  const watchRoot = current.rootPath;
  void invoke('watch_path', { path: watchRoot }).catch((e: unknown) => {
    log.warn('Failed to watch directory', { path: watchRoot, ...errorFields(e) });
  });
  searchIndexReady = false;
  const scheduleIndex = () => {
    invoke('build_index', { root: watchRoot })
      .then(() => {
        if (current && current.rootPath === watchRoot) searchIndexReady = true;
        log.info('Search index ready', { root: watchRoot });
        journalInfo('search.index.ready', { root: watchRoot });
      })
      .catch((e: unknown) => {
        if (current && current.rootPath === watchRoot) searchIndexReady = false;
        log.warn('Failed to build search index', { root: watchRoot, ...errorFields(e) });
        journalWarn('search.index.failed', { root: watchRoot, ...errorFields(e) });
      });
  };
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => scheduleIndex(), { timeout: 2000 });
  } else {
    setTimeout(scheduleIndex, 300);
  }
}

async function loadFolderRoot(dirPath: string): Promise<void> {
  isLoading = true;
  try {
    const entries: DirEntry[] = await invoke('read_dir', { path: dirPath });
    rootFiles = entries;
    expandedDirs = {};
    isLoading = false;
    log.debug('Directory read successfully', { path: dirPath, fileCount: entries.length });
    await watchAndIndexCurrent();
  } catch (e) {
    isLoading = false;
    log.error('Failed to read directory', {
      path: dirPath,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    journalError('fs.read_dir.failed', { path: dirPath, ...errorFields(e) });
  }
}

async function openDocumentByPath(filePath: string): Promise<void> {
  const mod = await import('./doc-model.svelte');
  await mod.tryOpenDocumentPath(filePath);
}

// ── New single-workspace API ─────────────────────────────────────

export function getCurrentWorkspace(): Workspace | null {
  return current;
}

export function getRecentWorkspaces(): RecentWorkspace[] {
  return recent;
}

export function isFolderWorkspace(): boolean {
  return current?.kind === 'folder';
}

export function isFileWorkspace(): boolean {
  return current?.kind === 'file';
}

/** 恢复持久化的 recent + current（应用启动时调用一次，不做脏守卫）。 */
export async function initWorkspaceFromStorage(): Promise<void> {
  recent = loadRecentFromStorage();
  // 启动参数 / 拖入已打开工作区时不再覆盖（单工作区唯一）
  if (current) return;
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as { kind?: WorkspaceKind; path?: string };
    if (!saved?.path) return;
    const kind: WorkspaceKind = saved.kind === 'file' ? 'file' : 'folder';
    current = {
      id: SINGLE_ID,
      kind,
      path: saved.path,
      label: workspaceLabel(saved.path),
      rootPath: kind === 'folder' ? saved.path : parentDirOf(saved.path),
    };
    syncPathContext();
    if (kind === 'folder') {
      await loadFolderRoot(saved.path);
    } else {
      rootFiles = [];
      expandedDirs = {};
      isLoading = false;
      await watchAndIndexCurrent();
      await openDocumentByPath(saved.path);
    }
    addRecent(kind, saved.path);
    journalInfo('workspace.restore', { kind, path: saved.path });
    await triggerHistoryLoad();
  } catch (e) {
    log.warn('Failed to restore workspace', { ...errorFields(e) });
  }
}

/**
 * 统一入口：打开新工作区（文件夹或文件），全面关闭旧工作区。
 * 脏 Tab 需用户确认；返回 false 表示用户取消，本次切换中止。
 */
export async function openWorkspace(path: string, kind: WorkspaceKind): Promise<boolean> {
  const trimmed = path.trim();
  if (!trimmed) return false;
  if (
    current &&
    normalizeFsPath(current.path) === normalizeFsPath(trimmed) &&
    current.kind === kind
  ) {
    if (kind === 'file') {
      await openDocumentByPath(trimmed);
    }
    return true;
  }

  // 1) 脏守卫：有未保存先提醒
  try {
    const docModel = await import('./doc-model.svelte');
    const canClose = await docModel.prepareCloseAllTabs();
    if (!canClose) {
      journalInfo('workspace.switch.cancelled', { path: trimmed, kind });
      return false;
    }
  } catch (e) {
    log.warn('prepareCloseAllTabs unavailable, abort switch', { ...errorFields(e) });
    return false;
  }

  // 2) unwatch 旧 root / file
  const prevWatchTarget = current
    ? current.kind === 'folder'
      ? current.rootPath
      : current.path
    : null;
  if (prevWatchTarget) {
    try {
      await invoke('unwatch_path', { path: prevWatchTarget });
    } catch {
      /* ignore */
    }
  }

  // 3) 关闭全部 Tab + 清空 AI 会话（彻底关闭旧工作区）
  try {
    const docModel = await import('./doc-model.svelte');
    if (typeof (docModel as Record<string, unknown>).closeAllWorkspaceTabs === 'function') {
      await (docModel as unknown as { closeAllWorkspaceTabs: () => void }).closeAllWorkspaceTabs();
    } else {
      docModel.setTabList([], 'workspace.switch', { allowDrop: true });
    }
  } catch (e) {
    log.warn('Failed to close tabs on workspace switch', { ...errorFields(e) });
  }
  try {
    const aiChat = await import('./ai-chat.svelte');
    // 先 await 落盘旧工作区，再清空内存，避免 fire-and-forget 竞态丢数据
    const flush = (aiChat as Record<string, unknown>).flushChatHistoryBeforeSwitch;
    if (typeof flush === 'function') {
      await (flush as () => Promise<void>)().catch((e) => { log.debug('flush chat history failed', { ...errorFields(e) }); });
    }
    const fn = (aiChat as Record<string, unknown>).clearChatSessionsForWorkspaceSwitch;
    if (typeof fn === 'function') (fn as () => void)();
  } catch {
    /* ai 面板未加载则跳过 */
  }

  // 4) 载入新工作区
  await adoptCurrentWorkspace(trimmed, kind, { openFileTab: true });
  return true;
}

/**
 * 直接接管 current 并载入内容（不触碰 Tab）。
 * openWorkspace 在“关旧 → 开新”后调用；inferWorkspaceFromOpenTabs 在首启恢复时调用。
 */
/** 与 Rust/历史层一致的工作区规范 key：kind:/归一化小写路径 */
export function workspaceKeyFor(kind: WorkspaceKind, path: string): string {
  const norm = path.replace(/\\/g, '/').trim().replace(/\/+$/, '');
  return `${kind}:${norm.toLowerCase()}`;
}

export function getCurrentWorkspaceKey(): string | null {
  if (!current) return null;
  return workspaceKeyFor(current.kind, current.path);
}

async function triggerHistoryLoad(): Promise<void> {
  try {
    const aiChat = await import('./ai-chat.svelte');
    if (typeof aiChat.ensureHistoryForCurrentWorkspace === 'function') {
      await (
        aiChat as unknown as { ensureHistoryForCurrentWorkspace: () => Promise<void> }
      ).ensureHistoryForCurrentWorkspace();
    }
    const sync = await import('./chat-history-sync');
    sync.pruneOnStartupFireAndForget();
  } catch {
    /* AI 面板未加载则跳过，打开面板时再懒加载 */
  }
}

async function adoptCurrentWorkspace(
  path: string,
  kind: WorkspaceKind,
  opts?: { openFileTab?: boolean },
): Promise<void> {
  const label = workspaceLabel(path);
  const rootPath = kind === 'folder' ? path : parentDirOf(path);
  current = { id: SINGLE_ID, kind, path, label, rootPath };
  rootFiles = [];
  expandedDirs = {};
  isLoading = kind === 'folder';
  searchIndexReady = false;
  syncPathContext();
  addRecent(kind, path);
  persistCurrent();
  journalInfo('workspace.open', { kind, path });

  if (kind === 'folder') {
    await loadFolderRoot(path);
    await triggerHistoryLoad();
    return;
  }
  isLoading = false;
  await watchAndIndexCurrent();
  if (opts?.openFileTab !== false) await openDocumentByPath(path);
  await triggerHistoryLoad();
}

/**
 * 首启/升级兜底：没有保存的 current 时，从已恢复的 Tab 推断工作区。
 * 否则会出现「Tab 已恢复、顶栏与侧边栏却显示未打开工作区」的空态不一致。
 * 已有保存的 current 时跳过，交由 initWorkspaceFromStorage 处理，避免与文件工作区打架。
 */
export async function inferWorkspaceFromOpenTabs(): Promise<void> {
  if (current) return;
  try {
    if (localStorage.getItem(CURRENT_KEY)) return;
  } catch {
    /* ignore */
  }
  try {
    const docModel = await import('./doc-model.svelte');
    const tab = docModel.getActiveTab() ?? docModel.getTabs()[0] ?? null;
    const path = tab?.path;
    if (!path) return;
    const dir = parentDirOf(path);
    if (!dir || dir === path) return;
    log.info('Inferring workspace from restored tabs', { dir, from: path });
    await adoptCurrentWorkspace(dir, 'folder', { openFileTab: false });
  } catch (e) {
    log.warn('Failed to infer workspace from open tabs', { ...errorFields(e) });
  }
}

export async function switchToRecent(path: string): Promise<boolean> {
  const hit = recent.find((r) => normalizeFsPath(r.path) === normalizeFsPath(path));
  if (!hit) return false;
  return openWorkspace(hit.path, hit.kind);
}

export function removeRecentWorkspace(path: string): void {
  const norm = normalizeFsPath(path);
  recent = recent.filter((r) => normalizeFsPath(r.path) !== norm);
  persistRecent();
}

export function clearRecentWorkspaces(): void {
  recent = [];
  persistRecent();
}

/** 是否允许在当前工作区打开该路径（文件区仅允许单文件本身；文件夹区要求落在其下） */
export function isPathAllowedInCurrentWorkspace(filePath: string): boolean {
  if (!current) return false;
  if (current.kind === 'file') {
    return normalizeFsPath(filePath) === normalizeFsPath(current.path);
  }
  return (
    normalizeFsPath(filePath) === normalizeFsPath(current.path) ||
    isPathUnderRoot(filePath, current.path)
  );
}

// ── Accessors (single-source) ────────────────────────────────────

function currentAsFolder(): WorkspaceFolder {
  return {
    id: SINGLE_ID,
    rootPath: current?.rootPath ?? '',
    rootFiles,
    expandedDirs,
    isLoading,
    sidebarExpanded: true,
    searchIndexReady,
  };
}

/** @deprecated 单工作区：返回最多含 1 个元素的数组 */
export function getWorkspaces(): WorkspaceFolder[] {
  if (!current) return [];
  return [currentAsFolder()];
}

export function getActiveWorkspaceId(): string | null {
  return current ? SINGLE_ID : null;
}

export function getActiveWorkspace(): WorkspaceFolder | null {
  if (!current) return null;
  return currentAsFolder();
}

export function getRootPath(): string | null {
  return current?.rootPath ?? null;
}

export function getFileTree(_workspaceId?: string): FileTreeNode[] {
  if (!current || current.kind !== 'folder') return [];
  return buildFileTree(rootFiles, expandedDirs);
}

export function getWorkspaceFileTree(_workspaceId: string): FileTreeNode[] {
  return getFileTree();
}

export function getIsLoading(_workspaceId?: string): boolean {
  return isLoading;
}

export function getSearchIndexProgress() {
  return searchIndexProgress;
}

export function isSearchIndexReady(): boolean {
  return searchIndexReady;
}

/** @deprecated 单工作区下无散文件，返回 [] */
export function getStandaloneOpenPaths(): string[] {
  return [];
}

export function findWorkspaceForPath(filePath: string): WorkspaceFolder | null {
  if (!current) return null;
  if (current.kind === 'file') {
    return normalizeFsPath(filePath) === normalizeFsPath(current.path) ? currentAsFolder() : null;
  }
  return isPathUnderRoot(filePath, current.path) ||
    normalizeFsPath(filePath) === normalizeFsPath(current.path)
    ? currentAsFolder()
    : null;
}

export function isPathInWorkspace(filePath: string): boolean {
  return findWorkspaceForPath(filePath) !== null;
}

/** @deprecated LLM 不再做项目选择；仅返回当前工作区的单 target 供兼容 */
export function getChatTargets(): ChatTarget[] {
  if (!current) return [];
  if (current.kind === 'folder') {
    return [
      {
        type: 'workspace',
        workspaceId: SINGLE_ID,
        rootPath: current.path,
        label: current.label,
      },
    ];
  }
  return [{ type: 'file', path: current.path, label: current.label }];
}

/** @deprecated 无散文件概念，保留为空操作以兼容旧调用 */
export function registerStandaloneFile(_filePath: string): void {}

export function unregisterStandaloneFile(_filePath: string): void {}

export function clearPendingOpenPath() {}

export function getPendingOpenPath(): string | null {
  return null;
}

// ── Workspace management (compat shims over single current) ─────

/** @deprecated 用 openWorkspace 代替；此处仅做兼容跳转 */
export function setActiveWorkspace(_workspaceId: string): void {}

export function toggleWorkspaceSidebar(_workspaceId: string): void {}

/** @deprecated 单工作区不再“移除某个区”；关闭即回到空态 */
export function removeWorkspace(_workspaceId: string): void {
  void closeCurrentWorkspace();
}

export async function closeCurrentWorkspace(): Promise<boolean> {
  if (!current) return true;
  try {
    const docModel = await import('./doc-model.svelte');
    const canClose = await docModel.prepareCloseAllTabs();
    if (!canClose) return false;
    if (typeof (docModel as Record<string, unknown>).closeAllWorkspaceTabs === 'function') {
      await (docModel as unknown as { closeAllWorkspaceTabs: () => void }).closeAllWorkspaceTabs();
    } else {
      docModel.setTabList([], 'workspace.close', { allowDrop: true });
    }
  } catch (e) {
    log.warn('Failed to close workspace tabs', { ...errorFields(e) });
    return false;
  }
  const watchTarget = current
    ? current.kind === 'folder'
      ? current.rootPath
      : current.path
    : null;
  if (watchTarget) {
    try {
      await invoke('unwatch_path', { path: watchTarget });
    } catch {
      /* ignore */
    }
  }
  try {
    const aiChat = await import('./ai-chat.svelte');
    const flush = (aiChat as Record<string, unknown>).flushChatHistoryBeforeSwitch;
    if (typeof flush === 'function') {
      await (flush as () => Promise<void>)().catch((e) => { log.debug('flush chat history failed', { ...errorFields(e) }); });
    }
    const fn = (aiChat as Record<string, unknown>).clearChatSessionsForWorkspaceSwitch;
    if (typeof fn === 'function') (fn as () => void)();
  } catch {
    /* ignore */
  }
  journalInfo('workspace.close', { path: current.path, kind: current.kind });
  current = null;
  rootFiles = [];
  expandedDirs = {};
  isLoading = false;
  searchIndexReady = false;
  syncPathContext();
  persistCurrent();
  return true;
}

export async function openDirectory(dirPath: string): Promise<void> {
  await openWorkspace(dirPath, 'folder');
}

// ── File / Directory opening ─────────────────────────────────────

export async function openFileDialog(): Promise<string | null> {
  try {
    const selected = await tauriOpen({
      multiple: false,
      filters: documentDialogFilters(getDocumentDialogFilterLabels()),
    });
    if (selected && typeof selected === 'string') {
      log.info('File dialog selected file', { path: selected });
      const ok = await openWorkspace(selected, 'file');
      return ok ? selected : null;
    }
    log.debug('File dialog canceled');
  } catch (e) {
    log.error('Failed to open file dialog', {
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
  }
  return null;
}

export async function openFolderDialog(): Promise<string | null> {
  try {
    const selected = await tauriOpen({
      directory: true,
      multiple: false,
    });
    if (selected && typeof selected === 'string') {
      log.info('Folder dialog selected directory', { path: selected });
      const ok = await openWorkspace(selected, 'folder');
      return ok ? selected : null;
    }
    log.debug('Folder dialog canceled');
  } catch (e) {
    log.debug('Folder dialog error (non-Tauri environment or canceled)', { ...errorFields(e) });
  }
  return null;
}

export async function refreshDirectory(_workspaceId?: string): Promise<void> {
  if (current?.kind === 'folder') await loadFolderRoot(current.path);
}

export function selectFile(filePath: string): void {
  // 侧边栏内打开：不切换工作区，仅当路径被允许时打开 Tab
  if (!isPathAllowedInCurrentWorkspace(filePath)) {
    log.warn('selectFile blocked: outside current workspace', { path: filePath });
    return;
  }
  void openDocumentByPath(filePath);
}

/** 启动参数 / 关联打开 / 二次实例：统一视为“打开文件工作区”（串行，无竞态） */
export async function queueOpenDocument(filePath: string): Promise<void> {
  log.info('Queued document to open', { path: filePath });
  await openWorkspace(filePath, 'file');
}

/** @deprecated Use queueOpenDocument */
export const queueOpenMarkdownFile = queueOpenDocument;

// ── Directory expand / collapse (current only) ───────────────────

export async function toggleDirectory(dirPath: string, _workspaceId?: string): Promise<void> {
  if (!current || current.kind !== 'folder') return;
  const cur = expandedDirs[dirPath];
  if (cur?.expanded) {
    expandedDirs = { ...expandedDirs, [dirPath]: { ...cur, expanded: false } };
    log.debug('Collapsed directory', { path: dirPath });
    return;
  }
  if (cur && !cur.expanded) {
    expandedDirs = { ...expandedDirs, [dirPath]: { ...cur, expanded: true } };
    log.debug('Expanded directory (cached)', { path: dirPath });
    return;
  }
  try {
    const entries = await invoke<DirEntry[]>('read_dir', { path: dirPath });
    expandedDirs = { ...expandedDirs, [dirPath]: { entries, expanded: true } };
    log.debug('Expanded directory (newly loaded)', { path: dirPath, childCount: entries.length });
  } catch (e) {
    log.error('Failed to read subdirectory', {
      path: dirPath,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    journalError('fs.read_dir.failed', { path: dirPath, ...errorFields(e) });
  }
}

// ── External file change listener (current only) ─────────────────

let fileChangeListenerStarted = false;
let lastFocusReconcile = 0;
let windowFocusListenerAdded = false;

export async function reconcileWatchedFilesOnFocus(): Promise<void> {
  const now = Date.now();
  if (now - lastFocusReconcile < 1500) return;
  lastFocusReconcile = now;

  try {
    const { getWatchedFilesInput, handleExternalFileChanged } = await import('./doc-model.svelte');
    const filesToCheck = getWatchedFilesInput();
    if (filesToCheck.length === 0) return;

    type WatchedFileStatus = import('@nexus-note/ipc').WatchedFileStatus;
    const statuses = await invoke<WatchedFileStatus[]>('check_watched_files', { files: filesToCheck });
    for (const status of statuses) {
      if (status.changed) {
        await handleExternalFileChanged(status.path, status.externalHash, status.externalMtimeMs);
      }
    }
  } catch (e) {
    log.debug('reconcileWatchedFilesOnFocus error', { ...errorFields(e) });
  }
}

export function setupWindowFocusReconciliation(): void {
  if (windowFocusListenerAdded || typeof window === 'undefined') return;
  windowFocusListenerAdded = true;
  const onFocus = () => {
    void reconcileWatchedFilesOnFocus();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      onFocus();
    }
  });
}

async function refreshExpandedParentDir(filePath: string): Promise<void> {
  if (!current || current.kind !== 'folder') return;
  const parentPath = parentDirOf(filePath);
  if (!parentPath || parentPath === filePath) {
    await loadFolderRoot(current.path);
    return;
  }
  const parentState = expandedDirs[parentPath];
  if (!parentState?.expanded) {
    await loadFolderRoot(current.path);
    return;
  }
  try {
    const entries = await invoke<DirEntry[]>('read_dir', { path: parentPath });
    expandedDirs = { ...expandedDirs, [parentPath]: { ...parentState, entries } };
  } catch (e) {
    log.warn('Failed to refresh parent directory after file change', {
      path: parentPath,
      ...errorFields(e),
    });
    await loadFolderRoot(current.path);
  }
}

/** Listen for backend file-changed events and refresh current workspace / open tabs. */
export async function initFileChangeListener(): Promise<void> {
  if (fileChangeListenerStarted) return;
  fileChangeListenerStarted = true;

  try {
    setupWindowFocusReconciliation();
    const { listen } = await import('@tauri-apps/api/event');
    type FileChangedPayload = import('@nexus-note/ipc').FileChangedPayload;

    await listen<FileChangedPayload>('file-changed', async (event) => {
      const { path, externalHash, externalMtime } = event.payload;
      const normalizedChanged = normalizeFsPath(path);

      if (current && current.kind === 'folder' && isPathUnderRoot(path, current.path)) {
        await refreshExpandedParentDir(path);
      }

      const { invalidateWikiLinkCache } = await import('./wiki-link-navigator.svelte');
      invalidateWikiLinkCache();

      const { handleExternalFileChanged } = await import('./doc-model.svelte');
      await handleExternalFileChanged(path, externalHash, externalMtime);

      log.debug('Handled external file change', { path: normalizedChanged });
    });
  } catch (e) {
    fileChangeListenerStarted = false;
    log.warn('Failed to register file-changed listener', { ...errorFields(e) });
  }
}
