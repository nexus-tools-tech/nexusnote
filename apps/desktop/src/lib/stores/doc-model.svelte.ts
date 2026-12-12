/**
 * Multi-tab document state �?wraps the single-document DocModel
 * into a multi-tab workspace with tab management.
 *
 * Phase 4 groundwork: the data structure supports multiple open tabs.
 * Phase 1-2: single tab focus, but the API is multi-tab ready.
 */

import { invoke } from '@nexus-note/ipc';
import type {
  DocumentOpenResult,
  SaveResult,
  ConflictInfo,
  FileChunkText,
} from '@nexus-note/ipc';
import type { DocumentKind, TabState, ViewerState } from '@nexus-note/document-core';
import type { EditorHandle } from '@nexus-note/nexus-engine';import {
  isEditableKind,
  extensionFromPath,
  kindFromExtension,
  kindEquals,
  UNTITLED_TAB_FILENAME,
} from '@nexus-note/document-core';
import { t } from '@nexus-note/i18n';
import { getMarkdownSaveDialogFilters } from '../i18n/dialog-labels';
import {
  extractFrontmatter,
  normalizeDocumentText,
} from '@nexus-note/nexus-utils';
import {
  getLogger,
  errorFields,
  serializeError,
  journalInfo,
  journalError,
  journalWarn,
  beginJournalAction,
} from '@nexus-note/logger';
import {
  wireEditorHandles,
  getHandlerEditorView,
  getHandlerMarkdownHandle,
  isEditorHandle,
} from './editor-handles.svelte';
import { getEditorHandle } from './editor-view.svelte';
import { isSearchIndexReady } from './file-system.svelte';
import { clearOutline } from './outline.svelte';
import { supportsOutline } from '@nexus-note/document-core';
import { AGENT_REVIEW_PATH } from '../agent/review-tab';
import { showUserError } from './ui.svelte';
import { mergeAppendTab, commitTabList } from './tab-rebase';
import { getSettings } from './settings.svelte';

const log = getLogger('DocModel');

export type { TabState };

const DEFAULT_MARKDOWN_KIND: DocumentKind = { family: 'text', subtype: 'markdown' };

// ── Runes state ──────────────────────────────────────────────────
//
// tabs / activeTabId MUST be top-level $state (same pattern as workspaces[]).
// Nesting them in `export const docUi = $state({...})` is not reliably tracked
// across modules in Svelte 5 �?first open can paint, later explorer clicks
// then leave the editor stuck on the previous file.

const workspace = {
  tabs: [] as TabState[],
  activeTabId: null as string | null,
  revision: 0,
  activationEpoch: 0,
};

let uiTick = $state(0);

function notifyUi(): void {
  workspace.revision += 1;
  uiTick = workspace.revision;
}

/** Reactive workspace state �?import `docUi` in Svelte components for live updates. */
export const docUi = {
  get tabs(): TabState[] {
    return workspace.tabs;
  },
  set tabs(next: TabState[]) {
    workspace.tabs = next;
  },
  get activeTabId(): string | null {
    return workspace.activeTabId;
  },
  set activeTabId(id: string | null) {
    workspace.activeTabId = id;
  },
  get revision(): number {
    return uiTick;
  },
  get activationEpoch(): number {
    return workspace.activationEpoch;
  },
};

export function getDocRevision(): number {
  return workspace.revision;
}

function bumpRevision(reason: string, extra?: Record<string, unknown>): void {
  notifyUi();
  journalInfo('tab.commit', {
    reason,
    revision: workspace.revision,
    epoch: workspace.activationEpoch,
    tabCount: workspace.tabs.length,
    activeTabId: workspace.activeTabId,
    ids: workspace.tabs.map((t) => t.id),
    files: workspace.tabs.map((t) => t.fileName),
    ...extra,
  });
}

export function setTabList(
  next: TabState[],
  reason: string,
  opts?: { allowDrop?: boolean; silent?: boolean },
): void {
  const prev = workspace.tabs;
  const { committed, rebased, droppedIds } = commitTabList(prev, next, opts);
  if (rebased) {
    journalWarn('tab.stale_replace_rebased', {
      reason,
      prevCount: prev.length,
      nextCount: next.length,
      prevIds: prev.map((t) => t.id),
      nextIds: next.map((t) => t.id),
      droppedIds,
      prevFiles: prev.map((t) => t.fileName),
      nextFiles: next.map((t) => t.fileName),
    });
  }
  workspace.tabs = committed;
  scheduleSyncOpenFileWatches();
  const sameIds =
    prev.length === committed.length && prev.every((t, i) => t.id === committed[i]?.id);
  if (!opts?.silent || !sameIds || rebased) {
    bumpRevision(reason, rebased ? { rebased: true, droppedIds } : undefined);
  }
}

let _syncWatchesTimer: ReturnType<typeof setTimeout> | null = null;
export function scheduleSyncOpenFileWatches(): void {
  if (_syncWatchesTimer) return;
  _syncWatchesTimer = setTimeout(() => {
    _syncWatchesTimer = null;
    const paths = workspace.tabs
      .map((t) => t.path)
      .filter((p): p is string => Boolean(p));
    invoke('sync_open_file_watches', { paths })?.catch?.((e: unknown) => {
      log.debug('Failed to sync open file watches', { ...errorFields(e) });
    });
  }, 100);
}

export function getWatchedFilesInput(): Array<{
  path: string;
  knownHash: string;
  knownMtimeMs?: number;
  knownSize?: number;
}> {
  return workspace.tabs
    .filter((t): t is TabState & { path: string } => Boolean(t.path))
    .map((t) => ({
      path: t.path,
      knownHash: t.baseHash,
      knownSize: t.text ? utf8ByteLength(t.text) : undefined,
    }));
}

export function patchTabById(
  tabId: string,
  updater: (tab: TabState) => TabState,
  reason: string,
  opts?: { silent?: boolean },
): boolean {
  const live = workspace.tabs;
  const target = live.find((t) => t.id === tabId);
  if (!target) {
    log.debug('patchTabById skipped, tab gone', {
      tabId,
      reason,
      tabCount: live.length,
      revision: workspace.revision,
    });
    return false;
  }
  // An updater that returns the same reference means "no change" — skip the
  // commit so `docUi.revision` isn't bumped for nothing. Two callers can
  // legitimately apply the same disk payload (open + lazy load), and every
  // spurious bump re-runs the whole derived fan-out on the switch path.
  const next = updater(target);
  if (next === target) return true;
  setTabList(
    live.map((t) => (t.id === tabId ? next : t)),
    reason,
    opts,
  );
  return true;
}

export function appendTab(tab: TabState, reason: string): void {
  setTabList(mergeAppendTab(workspace.tabs, tab), reason);
}

export function setActiveTabId(id: string | null, reason: string): void {
  if (workspace.activeTabId === id) return;
  const from = workspace.activeTabId;
  workspace.activeTabId = id;
  workspace.activationEpoch += 1;
  notifyUi();
  journalInfo('tab.activate', {
    from,
    to: id,
    reason,
    revision: workspace.revision,
    epoch: workspace.activationEpoch,
    tabCount: workspace.tabs.length,
  });
}

function syncActiveTabAfterMutation(preferredId?: string | null): void {
  if (docUi.tabs.length === 0) {
    setActiveTabId(null, 'empty');
    return;
  }
  if (preferredId && docUi.tabs.some((t) => t.id === preferredId)) {
    setActiveTabId(preferredId, 'preferred');
    return;
  }
  if (docUi.activeTabId && docUi.tabs.some((t) => t.id === docUi.activeTabId)) {
    return;
  }
  setActiveTabId(docUi.tabs[docUi.tabs.length - 1]?.id ?? null, 'fallback_last');
  log.debug('Synced active tab after mutation', {
    activeTabId: docUi.activeTabId,
    tabCount: docUi.tabs.length,
  });
}

// ── Derived ──────────────────────────────────────────────────────

const activeTab = $derived(docUi.tabs.find((t) => t.id === docUi.activeTabId) ?? null);

const path = $derived(activeTab?.path ?? null);
const text = $derived(activeTab?.text ?? '');
const baseHash = $derived(activeTab?.baseHash ?? '');
const dirty = $derived(activeTab?.dirty ?? false);
const isOpen = $derived(activeTab !== null);
const fileName = $derived(
  !activeTab?.fileName || activeTab.fileName === UNTITLED_TAB_FILENAME
    ? t('file.untitled')
    : activeTab.fileName,
);

// Frontmatter extraction �?debounced on keystrokes, immediate on tab/file changes.
// ($effect cannot run at module scope in .svelte.ts stores.)
let frontmatter = $state<ReturnType<typeof extractFrontmatter>>(null);
const tags = $derived(frontmatter?.tags ?? []);
let _fmTimer: ReturnType<typeof setTimeout> | null = null;
const FM_DEBOUNCE_MS = 250;

function applyFrontmatterForText(currentText: string, debounce: boolean): void {
  if (_fmTimer) {
    clearTimeout(_fmTimer);
    _fmTimer = null;
  }
  if (!currentText.startsWith('---')) {
    frontmatter = null;
    return;
  }
  if (debounce) {
    _fmTimer = setTimeout(() => {
      _fmTimer = null;
      frontmatter = extractFrontmatter(currentText);
    }, FM_DEBOUNCE_MS);
    return;
  }
  frontmatter = extractFrontmatter(currentText);
}

function syncFrontmatterFromActiveTab(debounce = false): void {
  const tab = docUi.tabs.find((t) => t.id === docUi.activeTabId);
  if (!tab || tab.kind.family !== 'text' || tab.kind.subtype !== 'markdown') {
    frontmatter = null;
    return;
  }
  applyFrontmatterForText(tab.text ?? '', debounce);
}

let conflictsByPath = $state<Record<string, ConflictInfo>>({});

const pendingEditorRevealByTabId = new Map<string, number>();

export interface OpenDocumentOptions {
  /** 1-based line to scroll to after the editor mounts. */
  line?: number;
}

function conflictStorageKey(filePath: string): string {
  return normalizeDocPath(filePath);
}

function getConflictForPath(filePath: string | null | undefined): ConflictInfo | null {
  if (!filePath) return null;
  return conflictsByPath[conflictStorageKey(filePath)] ?? null;
}

export function setConflictForPath(filePath: string, info: ConflictInfo | null): void {
  const key = conflictStorageKey(filePath);
  if (info) {
    conflictsByPath = { ...conflictsByPath, [key]: info };
  } else {
    const { [key]: _removed, ...rest } = conflictsByPath;
    conflictsByPath = rest;
  }
}

export function clearConflictForPath(filePath: string | null | undefined): void {
  if (!filePath) return;
  setConflictForPath(filePath, null);
}

/** Rust IPC uses unix seconds; tolerate ms fallbacks from legacy callers. */
export function normalizeExternalMtime(mtime: number | undefined): number {
  if (mtime == null || mtime <= 0) return Math.floor(Date.now() / 1000);
  return mtime > 1_000_000_000_000 ? Math.floor(mtime / 1000) : mtime;
}

export function getTabConflict(tab: TabState): ConflictInfo | null {
  return getConflictForPath(tab.path ?? null);
}

export function hasAnyConflict(): boolean {
  return Object.keys(conflictsByPath).length > 0;
}

/** Reactive snapshot for UI components (tab conflict badges). */
export function getConflictsSnapshot(): Readonly<Record<string, ConflictInfo>> {
  return conflictsByPath;
}

export interface ExternalNotice {
  kind: 'modified' | 'deleted' | 'conflict';
  path: string;
  externalHash: string;
  externalMtime?: number;
  ignoredHash?: string;
}

let externalNoticesByPath = $state<Record<string, ExternalNotice>>({});
let ignoredHashesByPath = $state<Record<string, string>>({});

export function getExternalNoticesSnapshot(): Readonly<Record<string, ExternalNotice>> {
  return externalNoticesByPath;
}

export function getTabExternalNotice(tab: TabState | null | undefined): ExternalNotice | null {
  if (!tab?.path) return null;
  return externalNoticesByPath[conflictStorageKey(tab.path)] ?? null;
}

export function getActiveTabExternalNotice(): ExternalNotice | null {
  return getTabExternalNotice(getActiveTab());
}

export function setExternalNoticeForPath(filePath: string, notice: ExternalNotice | null): void {
  const key = conflictStorageKey(filePath);
  if (notice) {
    externalNoticesByPath = { ...externalNoticesByPath, [key]: notice };
  } else {
    const { [key]: _removed, ...rest } = externalNoticesByPath;
    externalNoticesByPath = rest;
  }
}

export function clearExternalNoticeForPath(filePath: string | null | undefined): void {
  if (!filePath) return;
  setExternalNoticeForPath(filePath, null);
}

export function ignoreExternalNoticeForPath(filePath: string): void {
  const notice = getExternalNoticeForPath(filePath);
  if (notice) {
    ignoredHashesByPath[conflictStorageKey(filePath)] = notice.externalHash;
    clearExternalNoticeForPath(filePath);
  }
}

export function dismissExternalNoticeForPath(filePath: string): void {
  clearExternalNoticeForPath(filePath);
}

export function getExternalNoticeForPath(filePath: string | null | undefined): ExternalNotice | null {
  if (!filePath) return null;
  return externalNoticesByPath[conflictStorageKey(filePath)] ?? null;
}

function scheduleEditorReveal(tabId: string, line: number): void {
  if (line > 0) pendingEditorRevealByTabId.set(tabId, line);
}

/**
 * Resolve a 1-based markdown line to a ProseMirror position and select it
 * (selection scrolls into view + focuses the editor — the desired UX for a
 * file-open/search jump). Returns false when the line is blank, out of
 * range, or has no match in the rendered text, so callers can fall back to
 * approximate scrolling.
 */
function revealMarkdownLine(handle: EditorHandle, line: number): boolean {
  try {
    const lines = handle.getMarkdown().split('\n');
    if (line < 1 || line > lines.length) return false;
    const raw = (lines[line - 1] ?? '').trim();
    if (!raw) return false;
    // Strip list/heading markup so the probe matches rendered PM text.
    const probe = raw
      .replace(/^#{1,6}\s+/, '')
      .replace(/^([-*+]|\d+[.)])\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/[*_`~#[\]()!|<>]/g, '')
      .trim()
      .slice(0, 48);
    if (!probe) return false;
    const escaped = probe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = handle.findMatchesInText(new RegExp(escaped));
    if (matches.length === 0) return false;
    const m = matches[0]!;
    handle.setSelection(m.pmFrom, m.pmTo);
    return true;
  } catch {
    return false;
  }
}

/** Scroll an open editor to a line, or defer until the handler mounts. */
export function revealEditorLineForTab(tabId: string, line: number): void {
  if (line <= 0) return;

  const tryReveal = (attemptsLeft: number): void => {
    const handle =
      getHandlerEditorView(tabId) ??
      (tabId === docUi.activeTabId ? getEditorHandle() : null);
    if (handle) {
      if (isEditorHandle(handle)) {
        // Precise first: resolve the line's text to a PM position and
        // select it (setSelection scrolls into view). Falls back to the
        // approximate line-height scroll for blank/unmatchable lines.
        if (!revealMarkdownLine(handle, line)) {
          handle.getRoot().scrollTop = Math.max(0, (line - 1) * 24);
        }
      } else if (handle.scrollDOM) {
        handle.scrollDOM.scrollTop = Math.max(0, (line - 1) * 24);
      }
      return;
    }
    if (attemptsLeft > 0 && tabId === docUi.activeTabId) {
      requestAnimationFrame(() => tryReveal(attemptsLeft - 1));
      return;
    }
    scheduleEditorReveal(tabId, line);
  };

  tryReveal(12);
}

export function consumePendingEditorReveal(tabId: string): number | undefined {
  const line = pendingEditorRevealByTabId.get(tabId);
  if (line !== undefined) pendingEditorRevealByTabId.delete(tabId);
  return line;
}

/** Pull the latest Milkdown document text into tab state (e.g. before tab-switch save). */
function syncEditorTextToTab(tab: TabState | undefined | null): void {
  if (!tab || tab.kind.family !== 'text' || tab.kind.subtype !== 'markdown') return;
  const handle =
    getHandlerMarkdownHandle(tab.id) ??
    (tab.id === docUi.activeTabId ? getEditorHandle() : null);
  if (!handle) return;
  const doc = handle.getMarkdown();
  const idx = docUi.tabs.findIndex((t) => t.id === tab.id);
  if (idx === -1 || doc === docUi.tabs[idx]!.text) return;
  patchTabById(
    tab.id,
    (t) => ({ ...t, text: doc, dirty: true }),
    'editor.sync_to_tab',
  );
}

// ── Helpers ──────────────────────────────────────────────────────

/** Normalize Windows CRLF �?LF and strip invisible chars that break GFM parsing. */
export function normalizeLineEndings(text: string): string {
  // Large payloads: avoid full normalize scan �?CRLF fix only.
  if (text.length > 256_000) {
    if (!text.includes('\r')) return text;
    return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }
  return normalizeDocumentText(text);
}

let tabCounter = 0;
function nextTabId(): string {
  return `tab-${++tabCounter}-${Date.now()}`;
}

function computeSimpleHash(content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    hash ^= content.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    hash = hash >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function formatInvokeError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const record = e as Record<string, unknown>;
    if (typeof record.message === 'string') return record.message;
    try {
      return JSON.stringify(e);
    } catch {
      /* fall through */
    }
  }
  return serializeError(e).message;
}

function initialLoadedByteOffset(payload: DocumentOpenResult): number | undefined {
  if (!payload.isLargeFile) return undefined;
  return payload.loadedBytes;
}

/** Infer document kind from file path (fixes stale workspace tab metadata). */
function inferKindFromPath(filePath: string): DocumentKind {
  const ext = extensionFromPath(filePath);
  return kindFromExtension(ext) ?? DEFAULT_MARKDOWN_KIND;
}

function normalizeDocPath(filePath?: string | null): string {
  if (!filePath) return '';
  const isWin =
    typeof navigator !== 'undefined' && (navigator.platform?.toLowerCase().includes('win') ?? false);
  const normalized = isWin ? filePath.replace(/\//g, '\\') : filePath;
  return normalized.toLowerCase();
}

function findTabByPath(filePath: string): TabState | undefined {
  const normalized = normalizeDocPath(filePath);
  return docUi.tabs.find((t) => t.path && normalizeDocPath(t.path) === normalized);
}

function activateTab(tabId: string): void {
  syncActiveTabAfterMutation(tabId);
}

function reconcileTabKindFromPath(tab: TabState): TabState {
  if (!tab.path) return tab;
  const inferred = inferKindFromPath(tab.path);
  if (kindEquals(tab.kind, inferred)) return tab;
  log.warn('Corrected tab kind from path extension', {
    path: tab.path,
    from: tab.kind,
    to: inferred,
  });
  return { ...tab, kind: inferred, editable: isEditableKind(inferred) };
}

function fileNameFromPath(filePath: string): string {
  return filePath.split(/[/\\]/).pop() || UNTITLED_TAB_FILENAME;
}

function applyDocumentPayloadToTab(tab: TabState, payload: DocumentOpenResult): TabState {
  const editable = isEditableKind(payload.kind);
  const base: TabState = {
    ...tab,
    path: payload.path,
    // Always prefer canonical disk path �?never keep a stale label from a prior tab reuse.
    fileName: fileNameFromPath(payload.path),
    kind: payload.kind,
    editable,
    baseHash: payload.hash,
    dirty: false,
    contentLoaded: true,
  };
  if (payload.kind.family === 'text') {
    return {
      ...base,
      text: normalizeLineEndings(payload.content ?? ''),
      loadedByteOffset: initialLoadedByteOffset(payload),
      meta: undefined,
      viewerState: undefined,
    };
  }
  return {
    ...base,
    text: undefined,
    loadedByteOffset: undefined,
    meta: payload.meta,
    viewerState:
      payload.kind.subtype === 'pdf'
        ? { page: tab.viewerState?.page ?? 0, zoom: tab.viewerState?.zoom ?? 1 }
        : { zoom: tab.viewerState?.zoom ?? 1 },
  };
}

/**
 * Apply a disk payload, returning the *same* tab object when the store already
 * holds it — lets `patchTabById` skip the commit (and the revision bump that
 * re-runs every derived consumer) on redundant re-applies.
 */
function applyPayloadToTab(tab: TabState, payload: DocumentOpenResult): TabState {
  const next = applyDocumentPayloadToTab(tab, payload);
  const same =
    tab.path === next.path &&
    tab.fileName === next.fileName &&
    tab.baseHash === next.baseHash &&
    tab.dirty === next.dirty &&
    tab.contentLoaded === next.contentLoaded &&
    tab.text === next.text &&
    tab.loadedByteOffset === next.loadedByteOffset &&
    kindEquals(tab.kind, next.kind);
  return same ? tab : next;
}

/** Reactive so DocumentPane $derived re-runs when load/open state changes. */
let loadingTabIdsState = $state<string[]>([]);
let openingPathsState = $state<string[]>([]);
/** Coalesce duplicate opens for the same path (sidebar double-click / init races). */
const openingPathPromises = new Map<string, Promise<void>>();
const loadingTabPromises = new Map<string, Promise<boolean>>();
/** Shared `open_document` in-flight map, keyed by normalized path. */
const openDocumentPromises = new Map<string, Promise<DocumentOpenResult>>();

const OPEN_DOCUMENT_LOAD_TIMEOUT_MS = 90_000;

export function isTabLoading(tabId: string): boolean {
  return loadingTabIdsState.includes(tabId);
}

function markTabLoading(tabId: string): void {
  if (!loadingTabIdsState.includes(tabId)) {
    loadingTabIdsState = [...loadingTabIdsState, tabId];
  }
}

function unmarkTabLoading(tabId: string): void {
  loadingTabIdsState = loadingTabIdsState.filter((id) => id !== tabId);
}

function markPathOpening(normalized: string): void {
  if (!openingPathsState.includes(normalized)) {
    openingPathsState = [...openingPathsState, normalized];
  }
}

function unmarkPathOpening(normalized: string): void {
  openingPathsState = openingPathsState.filter((p) => p !== normalized);
}

export function isTabContentLoading(tabId: string): boolean {
  return loadingTabIdsState.includes(tabId);
}

export function isPathOpening(filePath: string | null | undefined): boolean {
  if (!filePath) return false;
  return openingPathsState.includes(normalizeDocPath(filePath));
}

function invokeOpenDocument(path: string): Promise<DocumentOpenResult> {
  const normalized = normalizeDocPath(path);
  // One read per path, shared by every caller. Opening a new file races two
  // consumers — openDocumentImpl (tab creation) and loadTabContentFromDisk
  // (the pool's mount path) — which used to read and hash the same file
  // twice, serially, before anything could paint.
  const inFlight = openDocumentPromises.get(normalized);
  if (inFlight) return inFlight;

  const request = Promise.race([
    invoke<DocumentOpenResult>('open_document', { path }),
    sleep(OPEN_DOCUMENT_LOAD_TIMEOUT_MS).then(() => {
      throw new Error(`open_document timed out after ${OPEN_DOCUMENT_LOAD_TIMEOUT_MS}ms: ${path}`);
    }),
  ]).finally(() => {
    if (openDocumentPromises.get(normalized) === request) {
      openDocumentPromises.delete(normalized);
    }
  });
  openDocumentPromises.set(normalized, request);
  return request;
}

/** Structured tab-strip snapshot for log diagnosis (UserJournal tab.workspace). */
function journalTabWorkspace(reason: string, extra?: Record<string, unknown>): void {
  journalInfo('tab.workspace', {
    reason,
    tabCount: docUi.tabs.length,
    activeTabId: docUi.activeTabId,
    openingCount: openingPathsState.length,
    loadingCount: loadingTabIdsState.length,
    revision: docUi.revision,
    tabs: docUi.tabs.map((t) => ({
      id: t.id,
      file: t.fileName,
      textLen: t.text?.length ?? 0,
      needsLoad: tabNeedsContentLoad(t),
      loading: loadingTabIdsState.includes(t.id),
      kind: `${t.kind.family}/${t.kind.subtype}`,
    })),
    ...extra,
  });
}

export function tabNeedsContentLoad(tab: TabState | null | undefined): boolean {
  if (!tab?.path) return false;
  if (tab.editable) return !tab.contentLoaded && !tab.dirty;
  if (tab.kind.family === 'binary') return !tab.meta;
  return false;
}

async function loadTabContentFromDisk(tabId: string): Promise<boolean> {
  const inFlight = loadingTabPromises.get(tabId);
  if (inFlight) return inFlight;

  const tab = docUi.tabs.find((t) => t.id === tabId);
  if (!tab?.path || !tabNeedsContentLoad(tab)) return false;

  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((res) => {
    resolve = res;
  });
  loadingTabPromises.set(tabId, promise);
  markTabLoading(tabId);

  const path = tab.path;
  const action = beginJournalAction('file.load_tab', { path, tabId });
  void (async () => {
    try {
      const payload = await invokeOpenDocument(path);
      // Re-read after await �?never activate this tab (would steal focus from a
      // newly opened file; that was the intermittent "can't open" bug).
      const stillExists = docUi.tabs.some((t) => t.id === tabId);
      if (!stillExists) {
        action.warn('tab_gone', { path, tabId });
        journalWarn('file.load_tab.tab_gone', { path, tabId });
        resolve(false);
        return;
      }
      patchTabById(tabId, (t) => applyPayloadToTab(t, payload), 'file.load_tab');
      cacheDocumentPayload(path, payload);
      if (docUi.activeTabId === tabId) {
        syncFrontmatterFromActiveTab();
      }
      scheduleSessionBackup();
      action.end('done', {
        path,
        totalSize: payload.totalSize,
        loadedBytes: payload.loadedBytes,
        isLargeFile: payload.isLargeFile,
        docLength: payload.content?.length ?? 0,
        kind: `${payload.kind.family}/${payload.kind.subtype}`,
        activeUnchanged: docUi.activeTabId,
      });
      journalTabWorkspace('load_tab.done', {
        tabId,
        path,
        activeTabId: docUi.activeTabId,
        stoleFocus: false,
      });
      resolve(true);
    } catch (e) {
      action.warn('failed', { path, ...errorFields(e) });
      log.warn('Failed to load tab content from disk', { path, ...errorFields(e) });
      journalError('file.load_tab.failed', { path, tabId, ...errorFields(e) });
      journalTabWorkspace('load_tab.failed', { tabId, path });
      showUserError(t('editor.error.load_failed', { path }) || `Failed to load ${path}`);
      patchTabById(tabId, (t) => ({ ...t, contentLoaded: true, text: t.text ?? '' }), 'file.load_tab.failed');
      resolve(false);
    } finally {
      unmarkTabLoading(tabId);
      loadingTabPromises.delete(tabId);
    }
  })();

  return promise;
}

/** Lazy-load tab payload when user switches to an unloaded workspace tab. */
export async function ensureTabContentLoaded(tabId: string): Promise<boolean> {
  return loadTabContentFromDisk(tabId);
}

function tabFromOpenResult(payload: DocumentOpenResult, id: string, fileName: string): TabState {
  const shell: TabState = {
    id,
    path: payload.path,
    fileName,
    kind: payload.kind,
    editable: isEditableKind(payload.kind),
    dirty: false,
    baseHash: payload.hash,
    text: '',
  };
  return applyDocumentPayloadToTab(shell, payload);
}

// ── Tab management ───────────────────────────────────────────────

export function createTab(tabPath?: string | null): string {
  const id = nextTabId();
  const tab: TabState = {
    id,
    path: tabPath ?? null,
    text: '',
    baseHash: '',
    dirty: false,
    fileName: tabPath
      ? (tabPath.split(/[/\\]/).pop() ?? UNTITLED_TAB_FILENAME)
      : UNTITLED_TAB_FILENAME,
    kind: DEFAULT_MARKDOWN_KIND,
    editable: true,
    contentLoaded: !tabPath,
  };
  appendTab(tab, 'tab.create');
  syncActiveTabAfterMutation(id);
  syncFrontmatterFromActiveTab();
  log.info('Created tab', { id, fileName: tab.fileName, path: tab.path });
  persistWorkspaceState();
  return id;
}

export function closeTab(tabId: string): void {
  const idx = docUi.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return;

  const closingTab = docUi.tabs.find((t) => t.id === tabId);
  flushFtsUpdateForTab(closingTab);
  cancelFtsDebounce();

  const nextTabs = docUi.tabs.filter((t) => t.id !== tabId);
  let nextActiveId = docUi.activeTabId;

  if (docUi.activeTabId === tabId) {
    if (nextTabs.length > 0) {
      const newIdx = Math.min(idx, nextTabs.length - 1);
      nextActiveId = nextTabs[newIdx].id;
    } else {
      nextActiveId = null;
    }
  }

  setTabList(nextTabs, 'tab.close', { allowDrop: true });
  syncActiveTabAfterMutation(nextActiveId);

  log.debug('Closed tab', { tabId, remaining: docUi.tabs.length });
  journalTabWorkspace('tab.close', { closedTabId: tabId });

  if (docUi.activeTabId === null && docUi.tabs.length === 0) {
    createTab(null);
  } else if (docUi.activeTabId) {
    syncFrontmatterFromActiveTab();
  }
  persistWorkspaceState();

}

type UnsavedCloseAction = 'save' | 'discard' | 'cancel';

async function promptUnsavedTabClose(tab: TabState): Promise<UnsavedCloseAction> {
  const message = t('file.unsavedCloseMessage', { name: tab.fileName });
  try {
    const { ask } = await import('@tauri-apps/plugin-dialog');
    const shouldSave = await ask(message, {
      title: t('file.unsavedCloseTitle'),
      kind: 'warning',
      okLabel: t('file.save'),
      cancelLabel: t('file.discardChanges'),
    });
    return shouldSave ? 'save' : 'discard';
  } catch {
    if (typeof window !== 'undefined' && window.confirm(message)) {
      return 'save';
    }
    if (typeof window !== 'undefined' && window.confirm(t('file.discardChangesConfirm'))) {
      return 'discard';
    }
    return 'cancel';
  }
}

/** Close a tab, prompting to save when it has unsaved changes. Returns false if cancelled. */
export async function closeTabWithConfirm(tabId: string): Promise<boolean> {
  const tab = docUi.tabs.find((t) => t.id === tabId);
  if (!tab) return true;

  if (tab.dirty) {
    const action = await promptUnsavedTabClose(tab);
    if (action === 'cancel') return false;
    if (action === 'save') {
      const prevActiveId = docUi.activeTabId;
      if (docUi.activeTabId !== tabId) {
        docUi.activeTabId = tabId;
        syncFrontmatterFromActiveTab();
      }
      const result = await saveDocument({ tabId });
      if (docUi.activeTabId !== prevActiveId && prevActiveId) {
        docUi.activeTabId = prevActiveId;
        syncFrontmatterFromActiveTab();
      }
      if (!result.ok) return false;
    }
  }

  closeTab(tabId);
  return true;
}

export function handleFileRenamed(oldPath: string, newPath: string): void {
  const normOld = normalizeDocPath(oldPath);
  const newName = fileNameFromPath(newPath);
  for (const tab of docUi.tabs) {
    if (tab.path && normalizeDocPath(tab.path) === normOld) {
      patchTabById(
        tab.id,
        (t) => ({
          ...t,
          path: newPath,
          fileName: newName,
        }),
        'file.rename',
      );
    }
  }
  persistWorkspaceState();
}

export function handleFileDeleted(deletedPath: string): void {
  const normDeleted = normalizeDocPath(deletedPath);
  const toClose = docUi.tabs.filter((t) => {
    if (!t.path) return false;
    const norm = normalizeDocPath(t.path);
    return (
      norm === normDeleted ||
      norm.startsWith(`${normDeleted}\\`) ||
      norm.startsWith(`${normDeleted}/`)
    );
  });
  for (const tab of toClose) {
    closeTab(tab.id);
  }
}

/** Close all tabs to the left of the specified tab. */
export async function closeTabsToLeftWithConfirm(tabId: string): Promise<boolean> {
  const index = docUi.tabs.findIndex((t) => t.id === tabId);
  if (index <= 0) return true;
  const targetTabs = docUi.tabs.slice(0, index);
  for (const t of targetTabs) {
    const ok = await closeTabWithConfirm(t.id);
    if (!ok) return false;
  }
  return true;
}

/** Close all tabs to the right of the specified tab. */
export async function closeTabsToRightWithConfirm(tabId: string): Promise<boolean> {
  const index = docUi.tabs.findIndex((t) => t.id === tabId);
  if (index === -1 || index >= docUi.tabs.length - 1) return true;
  const targetTabs = docUi.tabs.slice(index + 1);
  for (const t of targetTabs) {
    const ok = await closeTabWithConfirm(t.id);
    if (!ok) return false;
  }
  return true;
}

/** Close all tabs except the specified tab. */
export async function closeOtherTabsWithConfirm(tabId: string): Promise<boolean> {
  const targetTabs = docUi.tabs.filter((t) => t.id !== tabId);
  for (const t of targetTabs) {
    const ok = await closeTabWithConfirm(t.id);
    if (!ok) return false;
  }
  return true;
}

/** Close all tabs with unsaved confirmation. */
export async function closeAllTabsWithConfirm(): Promise<boolean> {
  const targetTabs = [...docUi.tabs];
  for (const t of targetTabs) {
    const ok = await closeTabWithConfirm(t.id);
    if (!ok) return false;
  }
  return true;
}

export function getDirtyTabs(): TabState[] {
  return docUi.tabs.filter((t) => t.dirty);
}

/**
 * 全面关闭当前工作区的所有 Tab（切换工作区时调用）。
 * 调用前必须先经过 prepareCloseAllTabs() 脏守卫。
 */
export function closeAllWorkspaceTabs(): void {
  flushSessionBackup();
  flushFtsUpdate();
  cancelFtsDebounce();
  setTabList([], 'workspace.switch.closeAll', { allowDrop: true });
  setActiveTabId(null, 'workspace.switch.closeAll');
  persistWorkspaceState();
  journalInfo('tab.closeAll.workspace', {});
}

/** Flush pending edits and confirm/discard all dirty tabs before app close. */
export async function prepareCloseAllTabs(): Promise<boolean> {
  flushSessionBackup();
  flushFtsUpdate();

  for (const tab of [...getDirtyTabs()]) {
    const action = await promptUnsavedTabClose(tab);
    if (action === 'cancel') return false;
    if (action === 'save') {
      const prevActiveId = docUi.activeTabId;
      if (docUi.activeTabId !== tab.id) {
        docUi.activeTabId = tab.id;
        syncFrontmatterFromActiveTab();
      }
      const result = await saveDocument({ tabId: tab.id });
      if (docUi.activeTabId !== prevActiveId && prevActiveId) {
        docUi.activeTabId = prevActiveId;
        syncFrontmatterFromActiveTab();
      }
      if (!result.ok) return false;
    } else {
      patchTabById(tab.id, (t) => ({ ...t, dirty: false }), 'file.save.clean');
    }
  }
  return true;
}

/**
 * Run `fn` after the current switch paint (idle when available). Tab-switch
 * follow-ups (background save, full-text reindex) must never block first
 * paint of the incoming tab.
 */
function deferIdle(fn: () => void): void {
  try {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => fn(), { timeout: 800 });
      return;
    }
  } catch {
    /* fall through to setTimeout */
  }
  setTimeout(fn, 0);
}

let persistWorkspaceTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced workspace persist — switchTab calls this instead of the sync write. */
function schedulePersistWorkspaceState(): void {
  if (persistWorkspaceTimer) clearTimeout(persistWorkspaceTimer);
  persistWorkspaceTimer = setTimeout(() => {
    persistWorkspaceTimer = null;
    persistWorkspaceState();
  }, 300);
}

/**
 * Idle-deferred FTS flush for the tab being switched away from. Re-reads the
 * tab at idle time so the indexed body includes the switch-time editor sync.
 */
function deferFtsFlushForTab(tab: TabState | null | undefined): void {
  if (!isFtsIndexableTab(tab)) return;
  if (!isSearchIndexReady()) return;
  const tabId = tab!.id;
  const fallback = tab;
  deferIdle(() => {
    const current = docUi.tabs.find((t) => t.id === tabId);
    flushFtsUpdateForTab(current ?? fallback);
  });
}

export function switchTab(tabId: string, opts?: { load?: boolean }): void {
  if (docUi.tabs.some((t) => t.id === tabId)) {
    // Same-tab re-switch (e.g. openDocument → openDocumentImpl both switch
    // to the shell): skip the full fan-out, just ensure content is loading.
    if (tabId === docUi.activeTabId) {
      if (opts?.load === false) return;
      const current = docUi.tabs.find((t) => t.id === tabId);
      if (current?.path !== AGENT_REVIEW_PATH) {
        void loadTabContentFromDisk(tabId);
      }
      return;
    }
    const prevTab = docUi.tabs.find((t) => t.id === docUi.activeTabId);
    cancelFtsDebounce();

    // Everything the outgoing tab owes the store — a full remark serialization
    // of the document being left behind, its FTS flush, its background save —
    // is only consumed by idle-time work, so none of it belongs in front of
    // the incoming tab's first paint. A clean tab is already in sync, so its
    // serialization is skipped outright rather than merely deferred.
    const prevId = docUi.activeTabId;
    if (prevId && prevId !== tabId && prevTab) {
      const prevIdForIdle = prevId;
      if (prevTab.dirty) {
        deferIdle(() => {
          // Order matters: sync first, then the consumers of tab.text.
          const current = docUi.tabs.find((t) => t.id === prevIdForIdle) ?? prevTab;
          syncEditorTextToTab(current);
          flushFtsUpdateForTab(current);
          void saveDocument({ tabId: prevIdForIdle, skipSnapshot: true, skipIndex: true });
        });
      } else {
        deferFtsFlushForTab(prevTab);
      }
    }
    setActiveTabId(tabId, 'tab.switch');
    syncFrontmatterFromActiveTab();
    const switched = docUi.tabs.find((t) => t.id === tabId);
    if (switched && !supportsOutline(switched.kind)) {
      clearOutline();
    }
    journalInfo('tab.switch', {
      from: prevId,
      to: tabId,
      path: switched?.path,
      revision: docUi.revision,
      epoch: workspace.activationEpoch,
      load: opts?.load !== false,
    });
    log.debug('Switched tab', { from: prevId, to: tabId, revision: docUi.revision });
    // localStorage JSON on every switch blocks the paint — debounce it.
    schedulePersistWorkspaceState();
    if (opts?.load === false) return;
    if (switched?.path !== AGENT_REVIEW_PATH) {
      void loadTabContentFromDisk(tabId);
    }
  }
}

function findTabById(tabId: string): TabState | undefined {
  return docUi.tabs.find((t) => t.id === tabId);
}

export function isPristineUntitledTab(tab: TabState | null | undefined): boolean {
  if (!tab) return false;
  return (
    tab.path === null &&
    !tab.dirty &&
    (!tab.text || tab.text.trim().length === 0)
  );
}

/** Create (or reuse) a tab shell so the editor can switch before IPC returns. */
function ensureShellTab(filePath: string): TabState {
  const existing = findTabByPath(filePath);
  if (existing) {
    if (workspace.tabs.some(isPristineUntitledTab)) {
      const filtered = workspace.tabs.filter((t) => !isPristineUntitledTab(t));
      setTabList(filtered, 'file.open.drop_pristine_untitled', { allowDrop: true });
      syncActiveTabAfterMutation(existing.id);
    }
    return existing;
  }
  const kind = inferKindFromPath(filePath);
  const tab: TabState = {
    id: nextTabId(),
    path: filePath,
    text: '',
    baseHash: '',
    dirty: false,
    fileName: fileNameFromPath(filePath),
    kind,
    editable: isEditableKind(kind),
    contentLoaded: false,
  };

  const hasPristine = workspace.tabs.some(isPristineUntitledTab);
  if (hasPristine) {
    const filtered = workspace.tabs.filter((t) => !isPristineUntitledTab(t));
    setTabList([...filtered, tab], 'file.open.replace_pristine_untitled', { allowDrop: true });
    syncActiveTabAfterMutation(tab.id);
  } else {
    appendTab(tab, 'file.open.shell');
  }

  log.info('Created tab shell before open_document', {
    path: filePath,
    tabId: tab.id,
    revision: docUi.revision,
    tabCount: docUi.tabs.length,
  });
  return tab;
}

function shouldStealActivation(shellId: string, tabId: string): boolean {
  const active = workspace.activeTabId;
  return active === null || active === shellId || active === tabId;
}

// ── File operations ──────────────────────────────────────────────

async function openDocumentImpl(filePath: string, opts?: OpenDocumentOptions): Promise<void> {
  const normalizedOpenPath = normalizeDocPath(filePath);

  const inFlight = openingPathPromises.get(normalizedOpenPath);
  if (inFlight) {
    await inFlight;
    const existing = findTabByPath(filePath);
    if (existing && shouldStealActivation(existing.id, existing.id)) {
      switchTab(existing.id, { load: false });
    }
    return;
  }

  let canonicalNormalized: string | null = null;
  const run = async (): Promise<void> => {
    markPathOpening(normalizedOpenPath);

    const action = beginJournalAction('file.open', { path: filePath });
    cancelFtsDebounce();
    const shell = findTabByPath(filePath) ?? ensureShellTab(filePath);
    if (!opts?.line && workspace.activeTabId !== shell.id) {
      switchTab(shell.id, { load: false });
    }
    const epochAtOpen = workspace.activationEpoch;

    try {
    const ipcStart = performance.now();
    log.info('open_document IPC start', { path: filePath, epoch: epochAtOpen });
    const payload = await invokeOpenDocument(filePath);
    const ipcMs = Math.round(performance.now() - ipcStart);

    log.info('open_document IPC done', {
      path: filePath,
      ipcMs,
      totalSize: payload.totalSize,
      loadedBytes: payload.loadedBytes,
      isLargeFile: payload.isLargeFile,
      contentLen: payload.content?.length ?? 0,
      kind: payload.kind,
      epoch: workspace.activationEpoch,
      epochAtOpen,
    });

    journalInfo('file.open.ipc', {
      path: filePath,
      corrId: action.corrId,
      ipcMs,
      totalSize: payload.totalSize,
      loadedBytes: payload.loadedBytes,
      isLargeFile: payload.isLargeFile,
      docLength: payload.content?.length ?? 0,
      kind: `${payload.kind.family}/${payload.kind.subtype}`,
    });

    cacheDocumentPayload(filePath, payload);
    // 单工作区：Tab 即工作区内容，不再登记散文件。

    const tabStart = performance.now();
    const canonicalPath = payload.path;
    canonicalNormalized = normalizeDocPath(canonicalPath);
    if (canonicalNormalized !== normalizedOpenPath) {
      journalWarn('file.open.path_mismatch', {
        requested: filePath,
        returned: canonicalPath,
      });
      log.warn('open_document path mismatch (slash/case normalized differ)', {
        requested: filePath,
        returned: canonicalPath,
      });
    }
    // Re-resolve after await �?another open may have added this path meanwhile.
    const existing =
      findTabById(shell.id) ?? findTabByPath(canonicalPath) ?? findTabByPath(filePath);
    if (existing) {
      const revealLine = opts?.line != null && opts.line > 0 ? opts.line : 0;

      const finishExistingOpen = (reason: string) => {
        if (shouldStealActivation(shell.id, existing.id)) {
          switchTab(existing.id, { load: false });
        } else {
          log.info('Skipped activate after open; user already on another tab', {
            path: canonicalPath,
            tabId: existing.id,
            activeTabId: docUi.activeTabId,
            epoch: workspace.activationEpoch,
            epochAtOpen,
            reason,
          });
        }
        if (revealLine > 0) {
          revealEditorLineForTab(existing.id, revealLine);
        }
        journalInfo('tab.open', { tabId: existing.id, path: canonicalPath, existing: true, reason });
        journalInfo('tab.activate', {
          from: null,
          to: existing.id,
          reason: `file.open.existing.${reason}`,
          tabCount: docUi.tabs.length,
        });
        syncFrontmatterFromActiveTab();
        scheduleSessionBackup();
        if (payload.kind.family === 'binary' && payload.kind.subtype === 'pdf') {
          void schedulePdfSearchIndex(filePath);
        }
        if (payload.kind.family === 'binary' && payload.kind.subtype === 'image') {
          void prefetchImageThumbnail(filePath);
        }
        const tabMs = Math.round(performance.now() - tabStart);
        action.end('existing', {
          path: filePath,
          ipcMs,
          tabMs,
          totalSize: payload.totalSize,
          loadedBytes: payload.loadedBytes,
          isLargeFile: payload.isLargeFile,
          docLength: payload.content?.length ?? 0,
          kind: `${payload.kind.family}/${payload.kind.subtype}`,
          revealLine,
        });
        journalTabWorkspace('file.open.existing', { tabId: existing.id, path: canonicalPath });
      };

      // Dirty buffer or search jump �?never clobber in-memory edits with IPC payload.
      if (existing.dirty || revealLine > 0) {
        finishExistingOpen(existing.dirty ? 'dirty' : 'reveal');
        return;
      }

      const label = fileNameFromPath(canonicalPath);
      const updated = tabFromOpenResult(payload, existing.id, label);
      patchTabById(existing.id, () => ({ ...updated, id: existing.id }), 'file.open.existing.refresh');
      clearConflictForPath(canonicalPath);
      finishExistingOpen('refresh');
      return;
    }

    const id = nextTabId();
    const tab = tabFromOpenResult(
      payload,
      id,
      fileNameFromPath(canonicalPath),
    );
    // Latest-array append after await �?avoids lost updates from stale spreads.
    appendTab(tab, 'file.open.new');
    if (shouldStealActivation(shell.id, id)) {
      switchTab(id, { load: false });
    }
    if (opts?.line != null && opts.line > 0) {
      revealEditorLineForTab(id, opts.line);
    }
    journalInfo('tab.open', { tabId: id, path: canonicalPath });
    journalInfo('tab.activate', {
      from: null,
      to: id,
      reason: 'file.open.new',
      tabCount: docUi.tabs.length,
    });
    clearConflictForPath(canonicalPath);
    syncFrontmatterFromActiveTab();
    schedulePersistWorkspaceState();
    scheduleSessionBackup();
    if (payload.kind.family === 'binary' && payload.kind.subtype === 'pdf') {
      void schedulePdfSearchIndex(filePath);
    }
    if (payload.kind.family === 'binary' && payload.kind.subtype === 'image') {
      void prefetchImageThumbnail(filePath);
    }
    const tabMs = Math.round(performance.now() - tabStart);
    action.end('done', {
      path: filePath,
      ipcMs,
      tabMs,
      totalSize: payload.totalSize,
      loadedBytes: payload.loadedBytes,
      isLargeFile: payload.isLargeFile,
      docLength: payload.content?.length ?? 0,
      kind: `${payload.kind.family}/${payload.kind.subtype}`,
    });
    journalTabWorkspace('file.open.new', { tabId: id, path: canonicalPath });
  } catch (e) {
    action.warn('failed', { path: filePath, ...errorFields(e) });
    journalError('file.open.failed', { path: filePath, ...errorFields(e), corrId: action.corrId });
    journalTabWorkspace('file.open.failed', { path: filePath, ...errorFields(e) });
    log.error('Failed to open document', {
      path: filePath,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    throw e;
    } finally {
      unmarkPathOpening(normalizedOpenPath);
      if (canonicalNormalized && canonicalNormalized !== normalizedOpenPath) {
        unmarkPathOpening(canonicalNormalized);
      }
    }
  };

  const promise = run();
  openingPathPromises.set(normalizedOpenPath, promise);
  try {
    await promise;
  } finally {
    openingPathPromises.delete(normalizedOpenPath);
  }
}

/** Open a document after the workspace model has finished initializing. */
export async function openDocument(
  filePath: string,
  opts?: OpenDocumentOptions,
): Promise<void> {
  await ensureInitialized({ skipDefaultUntitled: true });
  const shell = ensureShellTab(filePath);
  if (!opts?.line) {
    switchTab(shell.id, { load: false });
  }
  log.info('openDocument queued', {
    path: filePath,
    tabId: shell.id,
    revision: docUi.revision,
    epoch: workspace.activationEpoch,
    tabCount: docUi.tabs.length,
    activeTabId: docUi.activeTabId,
  });
  return openDocumentImpl(filePath, opts);
}

/** @deprecated Use openDocument */
export const openFile = openDocument;

async function prefetchImageThumbnail(path: string): Promise<void> {
  try {
    await invoke('get_image_thumbnail', { path, maxEdge: 2048 });
  } catch (e) {
    log.warn('Failed to prefetch image thumbnail', { path, ...errorFields(e) });
  }
}

function schedulePdfSearchIndex(path: string): void {
  const run = () => void indexBinaryDocument(path);
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(run, { timeout: 5000 });
  } else {
    setTimeout(run, 2000);
  }
}

async function indexBinaryDocument(path: string): Promise<void> {
  try {
    const extracted = await invoke<string>('extract_document_text', { path });
    if (extracted.trim()) {
      await invoke('upsert_index', { path, content: extracted });
    }
  } catch (e) {
    log.warn('Failed to index binary document', { path, ...errorFields(e) });
  }
}

export function updateViewerState(tabId: string, patch: Partial<ViewerState>): void {
  patchTabById(
    tabId,
    (t) => ({ ...t, viewerState: { ...t.viewerState, ...patch } }),
    'viewer_state',
    { silent: true },
  );
  persistWorkspaceState();
}

export function newDocument(): void {
  createTab(null);
}

export function updateText(
  newText: string,
  opts?: { userEdit?: boolean; reason?: string; source?: string; tabId?: string },
): void {
  // Prefer explicit tabId from the owning editor �?never let a stale/dying editor
  // write into whichever tab happens to be active after a sidebar open.
  const tab = opts?.tabId
    ? (docUi.tabs.find((t) => t.id === opts.tabId) ?? null)
    : getActiveTab();
  if (!tab || !tab.editable) return;
  if (opts?.tabId && tab.id !== opts.tabId) return;
  const markDirty = opts?.userEdit !== false;
  const prevLen = tab.text?.length ?? 0;
  const newLen = newText.length;
  const delta = newLen - prevLen;

  if (prevLen > 0 && newLen < prevLen && prevLen - newLen > 80 && newLen < prevLen * 0.85) {
    const payload = {
      path: tab.path,
      tabId: tab.id,
      prevLen,
      newLen,
      delta,
      reason: opts?.reason ?? 'unknown',
      source: opts?.source ?? 'updateText',
      userEdit: markDirty,
    };
    journalWarn('doc.truncation', payload);
    log.warn('Document content shrank significantly', payload);
  } else if (Math.abs(delta) > 500 || (prevLen === 0 && newLen > 0)) {
    journalInfo('doc.text_update', {
      path: tab.path,
      tabId: tab.id,
      prevLen,
      newLen,
      delta,
      reason: opts?.reason ?? 'unknown',
      source: opts?.source ?? 'updateText',
      userEdit: markDirty,
    });
  }

  const tabId = tab.id;
  patchTabById(
    tabId,
    (t) => ({ ...t, text: newText, dirty: markDirty ? true : t.dirty }),
    opts?.source ? `doc.text_update.${opts.source}` : 'doc.text_update',
  );
  if (markDirty && tabId === docUi.activeTabId) {
    applyFrontmatterForText(newText, true);
  }
  scheduleSessionBackup();
}

/**
 * Progressively load more content from a very large file (>10MB).
 * Reads the next chunk from disk and appends it to the tab's text buffer.
 * Returns true when more content was loaded, false when the file is fully loaded.
 */
export async function loadMoreContent(
  tabId: string,
  amount: number = 100 * 1024,
): Promise<boolean> {
  const tab = docUi.tabs.find((t) => t.id === tabId);
  if (!tab?.path) return false;

  try {
    const byteOffset = tab.loadedByteOffset;
    if (byteOffset === undefined) return false;

    const chunk: FileChunkText = await invoke('read_document_chunk', {
      path: tab.path,
      byteOffset: byteOffset,
      maxBytes: amount,
    });

    if (!chunk.content) return false;

    const normalized = normalizeLineEndings(chunk.content);
    const nextOffset = byteOffset + chunk.bytesRead;
    const meta = tab.path ? _filePayloadCache.get(tab.path) : undefined;
    const fullyLoaded = meta ? nextOffset >= meta.totalSize : false;
    patchTabById(
      tabId,
      (t) => ({
        ...t,
        text: (t.text ?? '') + normalized,
        loadedByteOffset: fullyLoaded ? undefined : nextOffset,
      }),
      'file.load_chunk',
    );
    log.info('Loaded large file chunk', {
      path: tab.path,
      byteOffset,
      bytesRead: chunk.bytesRead,
      totalBytes: nextOffset,
      fullyLoaded,
    });
    return true;
  } catch (e) {
    log.error('Failed to load large file chunk', { path: tab.path, error: formatInvokeError(e) });
    return false;
  }
}

/**
 * Map from file paths to their open_file payloads (cached metadata).
 * Used by viewer components to determine if a tab's file has more content to load.
 */
const _filePayloadCache = new Map<string, { totalSize: number; encoding?: string }>();

export function cacheDocumentPayload(path: string, payload: DocumentOpenResult): void {
  _filePayloadCache.set(path, {
    totalSize: payload.totalSize,
    encoding: payload.encoding ?? undefined,
  });
}

export function getCachedDocumentEncoding(path: string | null): string | undefined {
  if (!path) return undefined;
  return _filePayloadCache.get(path)?.encoding;
}

/** @deprecated */
export const cacheFilePayload = cacheDocumentPayload;

export function getCachedFileTotalBytes(path: string | null): number | undefined {
  if (!path) return undefined;
  return _filePayloadCache.get(path)?.totalSize;
}

/** Check whether a file path has more content to load (> 0 remaining bytes). */
export function hasMoreContent(path: string | null, tab: TabState | null): boolean {
  if (!path || !tab) return false;
  const meta = _filePayloadCache.get(path);
  if (!meta) return false;
  const loaded = tab.loadedByteOffset;
  if (loaded === undefined) return false;
  return loaded < meta.totalSize;
}

/**
 * Progressively load all remaining content from disk until the document is fully loaded.
 * Returns true if fully loaded, false if an error occurred.
 */
export async function loadAllRemainingContent(tabId: string): Promise<boolean> {
  let tab = docUi.tabs.find((t) => t.id === tabId) ?? null;
  if (!tab?.path || !hasMoreContent(tab.path, tab)) return true;

  while (tab && hasMoreContent(tab.path, tab)) {
    const loaded = await loadMoreContent(tabId, 1024 * 1024);
    if (!loaded) {
      return false;
    }
    tab = docUi.tabs.find((t) => t.id === tabId) ?? null;
  }
  return true;
}

export interface SaveOptions {
  /** Skip creating a version snapshot (e.g., on autosave). */
  skipSnapshot?: boolean;
  /** Skip updating the FTS search index (handled separately by debounced upsert). */
  skipIndex?: boolean;
  /** Save to this path instead of the tab's current path (Save As). */
  targetPath?: string;
  /** Save a specific tab instead of the active tab. */
  tabId?: string;
}

async function promptSavePath(defaultName: string): Promise<string | null> {
  try {
    const { save: tauriSave } = await import('@tauri-apps/plugin-dialog');
    const filePath = await tauriSave({
      title: t('file.saveAs'),
      defaultPath: defaultName === UNTITLED_TAB_FILENAME ? 'untitled.md' : defaultName,
      filters: getMarkdownSaveDialogFilters(),
    });
    return filePath ?? null;
  } catch (e) {
    log.warn('Failed to open save dialog', { ...errorFields(e) });
    return null;
  }
}

export async function saveDocument(opts: SaveOptions = {}): Promise<SaveResult> {
  let tab = opts.tabId
    ? (docUi.tabs.find((t) => t.id === opts.tabId) ?? null)
    : getActiveTab();
  if (!tab) {
    return { ok: false, newHash: '' };
  }
  if (!tab.editable) {
    return { ok: false, newHash: tab.baseHash };
  }

  const tabId = tab.id;
  // Sync latest Crepe markdown into tab state before persist.
  syncEditorTextToTab(tab);

  tab = docUi.tabs.find((t) => t.id === tabId) ?? null;
  if (!tab) {
    return { ok: false, newHash: '' };
  }

  if (hasMoreContent(tab.path, tab)) {
    log.info('Document has unloaded content before save; loading remaining content', {
      path: tab.path,
      tabId: tab.id,
      loadedByteOffset: tab.loadedByteOffset,
    });
    const loadedAll = await loadAllRemainingContent(tab.id);
    if (!loadedAll) {
      log.warn('Skipping save: document still has unloaded content after loading attempt', {
        path: tab.path,
        tabId: tab.id,
        loadedByteOffset: tab.loadedByteOffset,
      });
      showUserError(t('error.savePartialContent'));
      return { ok: false, newHash: tab.baseHash };
    }
    tab = docUi.tabs.find((t) => t.id === tabId) ?? null;
    if (!tab) {
      return { ok: false, newHash: '' };
    }
  }

  const idx = docUi.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return { ok: false, newHash: '' };

  let currentPath = opts.targetPath ?? tab.path;
  let currentFileName = currentPath
    ? (currentPath.split(/[/\\]/).pop() ?? tab.fileName)
    : tab.fileName;

  const isManualSave = !opts.skipSnapshot;
  const savingToNewPath = Boolean(opts.targetPath);

  // Untitled manual save always prompts for a path (even when not dirty).
  if (!currentPath) {
    if (!isManualSave) {
      return { ok: true, newHash: tab.baseHash };
    }
    const chosen = await promptSavePath(tab.fileName);
    if (!chosen) return { ok: false, newHash: '' };
    currentPath = chosen;
    currentFileName = chosen.split(/[/\\]/).pop() ?? UNTITLED_TAB_FILENAME;
  }

  const content = tab.text ?? '';

  if (!tab.dirty && !savingToNewPath && tab.path === currentPath) {
    return { ok: true, newHash: tab.baseHash };
  }

  const baseHashForSave = currentPath === tab.path ? tab.baseHash : '';

  if (!opts.skipSnapshot) {
    try {
      await invoke('save_snapshot', {
        path: currentPath,
        contentHash: computeSimpleHash(content),
        content,
        label: 'manual save',
      });
    } catch (e) {
      log.warn('Failed to create snapshot (save unaffected)', { ...errorFields(e) });
    }
  }

  try {
    const meta = tab.path ? _filePayloadCache.get(tab.path) : undefined;
    const result: SaveResult = await invoke('save_document', {
      path: currentPath,
      content,
      baseHash: baseHashForSave,
      contentHash: baseHashForSave,
      totalSize: meta?.totalSize,
      loadedBytes: tab.loadedByteOffset,
    });

    if (result.ok) {
      patchTabById(
        tabId,
        (t) => ({
          ...t,
          path: currentPath,
          fileName: currentFileName,
          baseHash: result.newHash,
          dirty: false,
        }),
        'file.save',
      );
      clearConflictForPath(currentPath);
      journalInfo('file.save', { path: currentPath, size: content.length, manual: isManualSave });
      log.info('Saved file successfully', { path: currentPath });
      if (currentPath && !opts.skipIndex && isFtsIndexableTab(docUi.tabs[idx])) {
        if (isSearchIndexReady()) {
          invoke('upsert_index', { path: currentPath, content }).catch((e2: unknown) => {
            log.warn('Failed to update search index', { ...errorFields(e2) });
          });
        }
      }
    } else if (result.conflict && tab.dirty) {
      setConflictForPath(currentPath, result.conflict);
      journalWarn('file.save.conflict', { path: currentPath });
      log.warn('File conflict', { path: currentPath });
    }

    return result;
  } catch (e) {
    journalError('file.save.failed', { path: currentPath, ...errorFields(e) });
    log.error('Failed to save file', {
      path: currentPath,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
    throw e;
  }
}

export async function acceptExternal(): Promise<void> {
  const tab = activeTab;
  if (!tab?.path) return;
  try {
    const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path });
    const idx = docUi.tabs.findIndex((t) => t.id === tab.id);
    if (idx !== -1) {
      patchTabById(
        tab.id,
        (t) => applyPayloadToTab(t, payload),
        'file.accept_external',
      );
      cacheDocumentPayload(tab.path, payload);
    }
    clearConflictForPath(tab.path);
    syncFrontmatterFromActiveTab();
    scheduleSessionBackup();
    log.info('Accepted external changes', { path: tab.path });
  } catch (e) {
    log.error('Failed to accept external changes', {
      path: tab.path,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
  }
}

export async function keepLocal(): Promise<void> {
  const tab = activeTab;
  if (!tab?.path) return;
  try {
    const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path });
    const contentToSave = tab.text || payload.content || '';

    // Phase 4: Create a version snapshot before saving
    try {
      await invoke('save_snapshot', {
        path: tab.path,
        contentHash: computeSimpleHash(contentToSave),
        content: contentToSave,
        label: 'manual save (conflict resolution)',
      });
    } catch (e) {
      log.warn('Failed to create snapshot (keepLocal, save unaffected)', { ...errorFields(e) });
    }

    const result: SaveResult = await invoke('save_document', {
      path: tab.path,
      content: contentToSave,
      baseHash: payload.hash,
      contentHash: payload.hash,
    });
    if (result.ok) {
      const idx = docUi.tabs.findIndex((t) => t.id === tab.id);
      if (idx !== -1) {
        patchTabById(
          tab.id,
          (t) =>
            applyDocumentPayloadToTab(
              { ...t, text: contentToSave },
              { ...payload, content: contentToSave, hash: result.newHash },
            ),
          'file.keep_local',
        );
      }
      clearConflictForPath(tab.path);
      log.info('Kept local changes', { path: tab.path, bytes: contentToSave.length });
    } else {
      log.warn('Failed to keep local changes (conflict)', { path: tab.path });
    }
  } catch (e) {
    log.error('Failed to keep local changes', {
      path: tab.path,
      ...errorFields(e),
      stack: (e as Error)?.stack ?? 'no stack',
    });
  }
}

export function dismissConflict(): void {
  const tab = getActiveTab();
  if (tab?.path) clearConflictForPath(tab.path);
}

// ── Debounced FTS index update (independent of autosave) ───────────

let ftsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const FTS_DEBOUNCE_MS_BASE = 8000; // 8s �?decoupled from 1.5s autosave to reduce IPC chatter
const FTS_DEBOUNCE_MS_LARGE = 15000; // 15s �?for docs > 500KB (Sprint 2.2)
const FTS_MAX_INDEX_CHARS = 512_000;

function cancelFtsDebounce(): void {
  if (ftsDebounceTimer) {
    clearTimeout(ftsDebounceTimer);
    ftsDebounceTimer = null;
  }
}

function isFtsIndexableTab(tab: TabState | null | undefined): boolean {
  if (!tab?.path) return false;
  if (tab.kind.family !== 'text' || tab.kind.subtype !== 'markdown') return false;
  if (tab.loadedByteOffset !== undefined) return false;
  const len = tab.text?.length ?? 0;
  if (len > FTS_MAX_INDEX_CHARS) return false;
  return true;
}

function flushFtsUpdateForTab(tab: TabState | null | undefined): void {
  if (!isFtsIndexableTab(tab)) return;
  if (!isSearchIndexReady()) {
    log.debug('FTS update skipped (index not ready)', { path: tab!.path });
    return;
  }
  const body = tab!.text ?? '';
  invoke('upsert_index', { path: tab!.path!, content: body }).catch((e: unknown) => {
    log.warn('Failed to update search index (flush)', { ...errorFields(e) });
  });
}

/**
 * Get the appropriate FTS debounce delay based on document size.
 * Larger documents use a longer debounce to reduce IPC overhead.
 */
function getFtsDebounceMs(textLength: number): number {
  return textLength > 500_000 ? FTS_DEBOUNCE_MS_LARGE : FTS_DEBOUNCE_MS_BASE;
}

/**
 * Schedule a debounced FTS index update for the current document.
 * Multiple rapid edits are coalesced into a single upsert_index call.
 * Uses adaptive delay: larger documents get longer debounce (Sprint 2.2).
 */
export function scheduleFtsUpdate(): void {
  const tab = activeTab;
  if (!isFtsIndexableTab(tab)) return;

  const tabId = tab!.id;
  cancelFtsDebounce();

  const delay = getFtsDebounceMs(tab!.text?.length ?? 0);

  ftsDebounceTimer = setTimeout(() => {
    ftsDebounceTimer = null;
    const current = docUi.tabs.find((t) => t.id === tabId);
    flushFtsUpdateForTab(current);
  }, delay);
}

/** Flush any pending FTS update immediately (e.g., on manual save). */
export function flushFtsUpdate(): void {
  cancelFtsDebounce();
  flushFtsUpdateForTab(activeTab);
}

// ── Word metrics ─────────────────────────────────────────────────

// StatusBar reads this from a `$derived`, so it re-runs on every revision
// bump — every keystroke and every tab switch. Counting words is O(n) with a
// large constant (trim allocates a full copy, `split(/\s+/)` allocates one
// string per word), so memoize on the text it was computed from.
let wordMetricsSource: string | null = null;
let wordMetricsCache: { words: number; chars: number; readTime: number } | null = null;

function countWordsFast(s: string): number {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const isSpace = code <= 32 || code === 0x3000 || code === 0x00a0;
    if (isSpace) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count++;
    }
  }
  return count;
}

export function getWordMetrics(): { words: number; chars: number; readTime: number } {
  const txt = getActiveTab()?.text ?? text ?? '';
  if (wordMetricsCache !== null && wordMetricsSource === txt) return wordMetricsCache;
  const chars = txt.length;
  let words: number;
  if (chars > 200_000) {
    words = Math.max(1, Math.ceil(chars / 5));
  } else {
    words = countWordsFast(txt);
  }
  wordMetricsSource = txt;
  wordMetricsCache = { words, chars, readTime: Math.max(1, Math.ceil(words / 220)) };
  return wordMetricsCache;
}

// ── Tab list accessors ───────────────────────────────────────────

export function getTabs(): TabState[] {
  return docUi.tabs;
}
export function getActiveTabId(): string | null {
  return docUi.activeTabId;
}
export function getActiveTab(): TabState | null {
  return docUi.tabs.find((t) => t.id === docUi.activeTabId) ?? null;
}

/** Open (or reveal) a file from the explorer tree. Switch the tab first, then load. */
export async function openTreeFile(filePath: string): Promise<void> {
  // Single-workspace guard: the sidebar may only open files inside current.
  try {
    const fs = await import('./file-system.svelte');
    if (fs.getCurrentWorkspace() && !fs.isPathAllowedInCurrentWorkspace(filePath)) {
      const { showUserError } = await import('./ui.svelte');
      log.warn('openTreeFile blocked: outside current workspace', { path: filePath });
      showUserError(new Error(t('error.workspaceOutsideFile', { path: filePath })));
      return;
    }
  } catch {
    /* If the guard itself fails, let it through and rely on IPC errors. */
  }
  log.info('Explorer requested open', {
    path: filePath,
    revision: docUi.revision,
    tabCount: docUi.tabs.length,
    activeTabId: docUi.activeTabId,
  });
  journalInfo('file.tree_open', {
    path: filePath,
    revision: docUi.revision,
    tabCount: docUi.tabs.length,
    activeTabId: docUi.activeTabId,
  });

  const existing = findTabByPath(filePath);
  if (existing && !tabNeedsContentLoad(existing)) {
    switchTab(existing.id, { load: false });
    log.info('Explorer revealed existing tab', {
      path: filePath,
      tabId: existing.id,
      revision: docUi.revision,
    });
    return;
  }

  // No pre-switch to the shell here: openDocument() switches to the shell
  // itself before its IPC. Pre-switching would run the full switch fan-out
  // twice for the same tab (instant shell flash, then the real content).
  const shell = ensureShellTab(filePath);
  await openDocument(filePath);
  const opened = findTabByPath(filePath) ?? findTabById(shell.id);
  if (opened && docUi.activeTabId !== opened.id && shouldStealActivation(shell.id, opened.id)) {
    switchTab(opened.id, { load: false });
  }
  if (!opened) {
    log.error('Explorer open produced no tab', {
      path: filePath,
      tabCount: docUi.tabs.length,
      activeTabId: docUi.activeTabId,
      revision: docUi.revision,
      tabIds: docUi.tabs.map((t) => t.id),
      files: docUi.tabs.map((t) => t.fileName),
    });
  }
}

// ── Single-doc compatible accessors ──────────────────────────────

/**
 * Imperative accessors MUST read docUi directly.
 * Module-level $derived can return stale values when read after `await`
 * or outside a reactive ownership context (Svelte 5).
 */
export function getPath() {
  return getActiveTab()?.path ?? null;
}
export function getText() {
  return getActiveTab()?.text ?? '';
}
export function getBaseHash() {
  return getActiveTab()?.baseHash ?? '';
}
export function isDirty() {
  return getActiveTab()?.dirty ?? false;
}
export function isDocumentOpen() {
  return getActiveTab() !== null;
}
export function getConflict() {
  return getConflictForPath(getActiveTab()?.path ?? null);
}
export function getFileName() {
  return fileName;
}
export function getTags() {
  return tags;
}
export function getFrontmatter() {
  return frontmatter;
}

// ── Workspace persistence (Phase 4) ─────────────────────────────

const WORKSPACE_KEY = 'nexus-note-workspace';
const LEGACY_WORKSPACE_KEY = 'md-editor-workspace';
const SESSION_BACKUP_KEY = 'nexusnote-session-backup';
const SESSION_BACKUP_MAX_TEXT_CHARS = 256 * 1024;

interface SessionBackup {
  activeTabId: string | null;
  tabs: Array<{
    id: string;
    path: string | null;
    text: string;
    baseHash: string;
    fileName: string;
    textOmitted?: boolean;
  }>;
  ts: number;
}

let sessionBackupTimer: ReturnType<typeof setTimeout> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Debounced backup of tab text to sessionStorage (survives WebView suspend). */
export function scheduleSessionBackup(): void {
  if (sessionBackupTimer) clearTimeout(sessionBackupTimer);
  sessionBackupTimer = setTimeout(() => {
    sessionBackupTimer = null;
    persistSessionBackup();
  }, 800);
}

/** Flush session backup immediately (e.g. before WebView suspend). */
export function flushSessionBackup(): void {
  if (sessionBackupTimer) {
    clearTimeout(sessionBackupTimer);
    sessionBackupTimer = null;
  }
  persistSessionBackup();
}

function shouldBackupTabText(tab: TabState): boolean {
  if (tab.loadedByteOffset !== undefined) return false;
  const len = tab.text?.length ?? 0;
  if (len > SESSION_BACKUP_MAX_TEXT_CHARS) return false;
  // Only persist text for the active tab and dirty tabs �?avoids sessionStorage
  // quota exhaustion when many files are open (no tab-count cap).
  return tab.id === docUi.activeTabId || tab.dirty;
}

function persistSessionBackup(): void {
  try {
    const backup: SessionBackup = {
      activeTabId: docUi.activeTabId,
      tabs: docUi.tabs.map((t) => {
        const includeText = shouldBackupTabText(t);
        return {
          id: t.id,
          path: t.path,
          text: includeText ? (t.text ?? '') : '',
          baseHash: t.baseHash,
          fileName: t.fileName,
          ...(includeText ? {} : { textOmitted: true }),
        };
      }),
      ts: Date.now(),
    };
    sessionStorage.setItem(SESSION_BACKUP_KEY, JSON.stringify(backup));
  } catch (e) {
    log.warn('Session backup failed (storage quota exceeded)', { ...errorFields(e) });
  }
}

/** Restore tab text from sessionStorage when in-memory content was lost. */
export function restoreSessionBackupIfNeeded(): boolean {
  let restored = false;
  try {
    const raw = sessionStorage.getItem(SESSION_BACKUP_KEY);
    if (!raw) return false;
    const backup: SessionBackup = JSON.parse(raw);

    for (const bt of backup.tabs) {
      if (!bt.text || bt.textOmitted) continue;
      if (bt.text.length > SESSION_BACKUP_MAX_TEXT_CHARS) continue;
      // Prefer path identity. Never restore by id alone when paths disagree �?that is how
      // content from file A ends up under file B's tab after workspace restore.
      const match = bt.path
        ? docUi.tabs.find(
            (t) => t.path != null && normalizeDocPath(t.path) === normalizeDocPath(bt.path!),
          )
        : docUi.tabs.find((t) => bt.id && t.id === bt.id && !t.path);
      if (!match) continue;

      const currentLen = match.text?.length ?? 0;
      const backupLen = bt.text.length;
      const backupLonger =
        backupLen > currentLen + 50 && (currentLen === 0 || backupLen > currentLen * 1.05);
      const shouldRestore = !match.text || (backupLonger && !match.dirty);

      if (shouldRestore) {
        patchTabById(
          match.id,
          (t) => ({ ...t, text: bt.text, baseHash: bt.baseHash || t.baseHash }),
          'doc.session_backup_restore',
        );
        journalInfo('doc.session_backup_restore', {
          path: match.path,
          prevLen: currentLen,
          restoredLen: backupLen,
          wasEmpty: currentLen === 0,
        });
        log.info('Restored tab text from session backup', {
          path: match.path,
          prevLen: currentLen,
          restoredLen: backupLen,
        });
        restored = true;
      }
    }
    if (restored) syncFrontmatterFromActiveTab();
  } catch (e) {
    log.warn('Failed to restore session backup', { ...errorFields(e) });
  }
  return restored;
}

export function persistWorkspaceState(): void {
  const active = docUi.tabs.find((t) => t.id === docUi.activeTabId);
  const state = {
    tabs: docUi.tabs
      .filter((t) => t.path && t.path !== AGENT_REVIEW_PATH)
      .map((t) => ({
        path: t.path,
        fileName: t.fileName,
        kind: t.kind,
        viewerState: t.viewerState,
      })),
    activeTabPath:
      active?.path && active.path !== AGENT_REVIEW_PATH ? active.path : null,
  };
  try {
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify(state));
  } catch (e) {
    log.warn('Failed to save workspace state (storage quota exceeded)', { ...errorFields(e) });
  }
}

/** Ensure activeTabId points at a real tab (fixes stale IDs after workspace restore). */
export function reconcileActiveTabId(preferredPath?: string | null): void {
  if (docUi.tabs.length === 0) {
    setActiveTabId(null, 'reconcile.empty');
    return;
  }
  if (preferredPath) {
    const byPath = findTabByPath(preferredPath);
    if (byPath) {
      setActiveTabId(byPath.id, 'reconcile.path');
      return;
    }
  }
  if (docUi.activeTabId && docUi.tabs.some((t) => t.id === docUi.activeTabId)) {
    return;
  }
  journalWarn('tab.reconcile.fallback', {
    from: docUi.activeTabId,
    tabCount: docUi.tabs.length,
    ids: docUi.tabs.map((t) => t.id),
    files: docUi.tabs.map((t) => t.fileName),
    epoch: workspace.activationEpoch,
  });
  setActiveTabId(docUi.tabs[docUi.tabs.length - 1]?.id ?? docUi.tabs[0].id, 'reconcile.fallback');
  log.debug('Corrected active tab', {
    activeTabId: docUi.activeTabId,
    tabCount: docUi.tabs.length,
  });
}

function readSavedWorkspaceFilter(): { kind: string; path: string } | null {
  try {
    const raw = localStorage.getItem('nexus.workspace.current.v1');
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (saved?.path) return { kind: saved.kind === 'file' ? 'file' : 'folder', path: saved.path };
  } catch {
    /* ignore */
  }
  return null;
}

function isTabAllowedByWorkspace(tabPath: string): boolean {
  const ws = readSavedWorkspaceFilter();
  if (!ws) return true;   // No saved workspace (upgrade from older version): restore everything.
  const norm = (p: string) => p.replace(/\//g, '\\').toLowerCase();
  if (ws.kind === 'file') return norm(tabPath) === norm(ws.path);
  const file = norm(tabPath);
  const root = norm(ws.path).replace(/\\$/, '');
  return file === root || file.startsWith(`${root}/`) || file.startsWith(`${root}\\`);
}

function restoreWorkspaceTabs(): void {
  try {
    const stored = localStorage.getItem(WORKSPACE_KEY) ?? localStorage.getItem(LEGACY_WORKSPACE_KEY);
    if (!stored) return;
    const state = JSON.parse(stored);
    if (state.tabs && Array.isArray(state.tabs)) {
      const restoredTabs: TabState[] = [];
      for (const tab of state.tabs) {
        if (tab.path && tab.path !== AGENT_REVIEW_PATH && isTabAllowedByWorkspace(tab.path)) {
          const id = nextTabId();
          const inferredKind = tab.kind ?? inferKindFromPath(tab.path);
          const restored: TabState = {
            id,
            path: tab.path,
            text: '',
            baseHash: '',
            dirty: false,
            fileName: tab.fileName,
            kind: inferredKind,
            editable: isEditableKind(inferredKind),
            viewerState: tab.viewerState,
            contentLoaded: false,
          };
          restoredTabs.push(reconcileTabKindFromPath(restored));
        }
      }
      setTabList(restoredTabs, 'workspace.restore', { allowDrop: true });
      if (docUi.tabs.length > 0) {
        reconcileActiveTabId(state.activeTabPath ?? null);
      }
    }
  } catch (e) {
    log.warn('Failed to restore workspace state (corrupted state data)', { ...errorFields(e) });
  }
}

const CONTENT_RELOAD_DELAYS_MS = [150, 300, 600, 1200, 2000, 3000, 4000, 5000];
const CONTENT_RELOAD_MAX_ROUNDS = 12;

function tabsNeedingContentLoad(): TabState[] {
  return docUi.tabs.filter((t) => tabNeedsContentLoad(t));
}

function orderTabsForContentLoad(tabs: TabState[]): TabState[] {
  const activeId = docUi.activeTabId;
  return [
    ...tabs.filter((t) => t.id === activeId),
    ...tabs.filter((t) => t.id !== activeId),
  ];
}

/** Reload every tab that still needs disk content (no tab-count limit). */
export async function reloadAllEmptyTabsFromDisk(
  maxRounds = CONTENT_RELOAD_MAX_ROUNDS,
): Promise<boolean> {
  restoreSessionBackupIfNeeded();
  setTabList(
    docUi.tabs.map((t) => (t.path ? reconcileTabKindFromPath(t) : t)),
    'tab.reconcile_kind.reload',
  );

  for (let round = 0; round < maxRounds; round++) {
    const pending = tabsNeedingContentLoad();
    if (pending.length === 0) return true;

    await Promise.all(orderTabsForContentLoad(pending).map((t) => loadTabContentFromDisk(t.id)));

    if (tabsNeedingContentLoad().length === 0) return true;

    if (round < maxRounds - 1) {
      await sleep(CONTENT_RELOAD_DELAYS_MS[round] ?? CONTENT_RELOAD_DELAYS_MS.at(-1)!);
    }
  }

  const remaining = tabsNeedingContentLoad().length;
  if (remaining > 0) {
    log.warn('Some tabs still need content after reload rounds', {
      remaining,
      tabCount: docUi.tabs.length,
    });
    journalTabWorkspace('reload.incomplete', { remaining, maxRounds });
  }
  return remaining === 0;
}

/** Reload active tab from disk when path is known but in-memory text was lost. */
export async function reloadActiveTabFromDisk(maxRounds = CONTENT_RELOAD_MAX_ROUNDS): Promise<boolean> {
  for (let round = 0; round < maxRounds; round++) {
    const tab = getActiveTab();
    if (!tab?.path) return false;
    if (!tabNeedsContentLoad(tab)) return true;

    const loaded = await loadTabContentFromDisk(tab.id);
    if (loaded) {
      log.debug('Restored active tab content from disk', {
        path: tab.path,
        round,
      });
      return true;
    }
    if (round < maxRounds - 1) {
      await sleep(CONTENT_RELOAD_DELAYS_MS[round] ?? CONTENT_RELOAD_DELAYS_MS.at(-1)!);
    }
  }
  return false;
}

/** Reload open tabs from disk for the given paths (e.g. after agent revert). */
export async function reloadDocumentsFromDisk(paths: string[]): Promise<void> {
  // Exact path identity only �?never match by basename (same-name files in different folders).
  const normalized = new Set(paths.map((p) => normalizeDocPath(p)));

  for (const tab of docUi.tabs) {
    if (!tab.path) continue;
    if (!normalized.has(normalizeDocPath(tab.path))) continue;
    if (tab.dirty) {
      log.info('Skipping disk reload for dirty tab', { path: tab.path, tabId: tab.id });
      try {
        const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path });
        if (payload.hash !== tab.baseHash) {
          setConflictForPath(tab.path, {
            externalHash: payload.hash,
            externalMtime: normalizeExternalMtime(payload.mtime),
          });
          journalWarn('file.agent_revert.conflict', { path: tab.path, tabId: tab.id });
        }
      } catch (e) {
        log.warn('Failed to check disk state for dirty tab during reload', {
          path: tab.path,
          ...errorFields(e),
        });
      }
      continue;
    }
    try {
      const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path });
      if (!docUi.tabs.some((t) => t.id === tab.id)) continue;
      patchTabById(tab.id, (t) => applyPayloadToTab(t, payload), 'file.reload_disk');
      cacheDocumentPayload(tab.path, payload);
      // Do not activate �?background reload must never steal the user's tab.
    } catch (e) {
      log.warn('Failed to reload document after agent revert', { path: tab.path, ...errorFields(e) });
    }
  }
  syncFrontmatterFromActiveTab();
  scheduleSessionBackup();
}

/** Handle external file change from the workspace watcher or check_watched_files. */
export async function handleExternalFileChanged(
  filePath: string,
  externalHash: string,
  externalMtime?: number,
): Promise<void> {
  const normalized = normalizeDocPath(filePath);
  const tab = docUi.tabs.find((t) => t.path && normalizeDocPath(t.path) === normalized);
  if (!tab) return;

  if (!externalHash) {
    log.info('External file deleted', { path: filePath });
    setExternalNoticeForPath(filePath, {
      kind: 'deleted',
      path: filePath,
      externalHash: '',
      externalMtime: 0,
    });
    patchTabById(tab.id, (t) => ({ ...t, dirty: true }), 'file.external_deleted');
    journalWarn('file.external_change.deleted', { path: filePath, tabId: tab.id });
    return;
  }

  if (externalHash === tab.baseHash) {
    clearExternalNoticeForPath(filePath);
    clearConflictForPath(filePath);
    return;
  }

  if (ignoredHashesByPath[conflictStorageKey(filePath)] === externalHash) {
    return;
  }

  if (tab.dirty) {
    setConflictForPath(filePath, {
      externalHash,
      externalMtime: normalizeExternalMtime(externalMtime),
    });
    setExternalNoticeForPath(filePath, {
      kind: 'conflict',
      path: filePath,
      externalHash,
      externalMtime: normalizeExternalMtime(externalMtime),
    });
    journalWarn('file.external_change.conflict', { path: filePath, tabId: tab.id });
    return;
  }

  const behavior = getSettings().externalChangeBehavior ?? 'ask';
  if (behavior === 'autoReload') {
    try {
      const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path! });
      if (!docUi.tabs.some((t) => t.id === tab.id)) return;
      patchTabById(tab.id, (t) => applyPayloadToTab(t, payload), 'file.external_reload');
      cacheDocumentPayload(tab.path!, payload);
      clearExternalNoticeForPath(filePath);
      clearConflictForPath(filePath);
      const handle =
        getHandlerMarkdownHandle(tab.id) ?? (tab.id === docUi.activeTabId ? getEditorHandle() : null);
      if (handle && payload.content != null) {
        handle.setMarkdown(payload.content, { programmatic: true });
      }
      if (docUi.activeTabId === tab.id) {
        syncFrontmatterFromActiveTab();
      }
      scheduleSessionBackup();
      log.info('Reloaded tab after external file change', { path: filePath });
    } catch (e) {
      log.warn('Failed to reload tab after external file change', {
        path: filePath,
        ...errorFields(e),
      });
    }
  } else {
    setExternalNoticeForPath(filePath, {
      kind: 'modified',
      path: filePath,
      externalHash,
      externalMtime: normalizeExternalMtime(externalMtime),
    });
    log.info('External file modified (banner displayed)', { path: filePath });
  }
}

export async function acceptExternalForPath(filePath: string): Promise<void> {
  const normalized = normalizeDocPath(filePath);
  const tab = docUi.tabs.find((t) => t.path && normalizeDocPath(t.path) === normalized);
  if (!tab || !tab.path) return;

  try {
    const payload: DocumentOpenResult = await invoke('open_document', { path: tab.path });
    patchTabById(tab.id, (t) => applyPayloadToTab(t, payload), 'file.accept_external');
    cacheDocumentPayload(tab.path, payload);
    clearExternalNoticeForPath(filePath);
    clearConflictForPath(filePath);

    const handle =
      getHandlerMarkdownHandle(tab.id) ?? (tab.id === docUi.activeTabId ? getEditorHandle() : null);
    if (handle && payload.content != null) {
      handle.setMarkdown(payload.content, { programmatic: true });
    }

    if (docUi.activeTabId === tab.id) {
      syncFrontmatterFromActiveTab();
    }
    scheduleSessionBackup();
    log.info('Accepted external changes', { path: filePath });
  } catch (e) {
    log.error('Failed to accept external changes', { path: filePath, ...errorFields(e) });
  }
}

export async function saveDocumentAs(tabId?: string): Promise<boolean> {
  const targetId = tabId ?? docUi.activeTabId;
  const tab = docUi.tabs.find((t) => t.id === targetId);
  if (!tab) return false;
  const chosen = await promptSavePath(tab.fileName);
  if (!chosen) return false;
  const res = await saveDocument({ tabId: tab.id, targetPath: chosen });
  if (res.ok && tab.path) {
    clearExternalNoticeForPath(tab.path);
  }
  return res.ok;
}

/** @deprecated alias �?use reloadActiveTabFromDisk */
export async function ensureActiveTabContentLoaded(): Promise<boolean> {
  return reloadActiveTabFromDisk(1);
}

/**
 * Unified content recovery for cold start and WebView resume.
 * Fixes active tab selection, restores session backup, reloads from disk.
 */
export async function ensureDocumentContentReady(): Promise<boolean> {
  reconcileActiveTabId();
  setTabList(
    docUi.tabs.map((t) => (t.path ? reconcileTabKindFromPath(t) : t)),
    'tab.reconcile_kind.ready',
  );
  restoreSessionBackupIfNeeded();
  await reloadAllEmptyTabsFromDisk();

  const tab = getActiveTab();
  flushSessionBackup();

  if (!tab) return docUi.tabs.length === 0;
  if (!tab.path) return true;
  return !tabNeedsContentLoad(tab);
}

/** Restore document state after window / WebView resume. */
export async function recoverActiveDocumentState(): Promise<boolean> {
  return ensureDocumentContentReady();
}

// ── Lazy init ─────────────────────────────────────────────────
// Module-level init is deferred: ensureInitialized() is called from
// DocumentPane.svelte's onMount, avoiding sync localStorage/JSON during import

let initPromise: Promise<void> | null = null;

export function isDocumentModelInitialized(): boolean {
  return initPromise !== null;
}

/** Open a document path (always waits for workspace init). */
export async function tryOpenDocumentPath(filePath: string): Promise<void> {
  await openDocument(filePath);
}

async function flushPendingDocumentOpens(): Promise<void> {
  const { getPendingOpenPath, clearPendingOpenPath } = await import('./file-system.svelte');
  const fromFs = getPendingOpenPath();
  if (fromFs) {
    clearPendingOpenPath();
    await openDocumentImpl(fromFs);
  }
}

async function performDocumentModelInit(opts?: { skipDefaultUntitled?: boolean }): Promise<void> {
  log.debug('Lazy-initializing document model');
  restoreWorkspaceTabs();
  await ensureDocumentContentReady();

  let isFileWorkspace = false;
  try {
    const fs = await import('./file-system.svelte');
    isFileWorkspace = fs.getCurrentWorkspace()?.kind === 'file';
  } catch {
    /* ignore */
  }

  const shouldSkipUntitled = Boolean(opts?.skipDefaultUntitled || isFileWorkspace);

  if (docUi.tabs.length === 0) {
    if (!shouldSkipUntitled) {
      createTab(null);
    }
  } else {
    reconcileActiveTabId();
    syncFrontmatterFromActiveTab();
  }
  log.info('Document model initialized', {
    tabCount: docUi.tabs.length,
    activeTabId: docUi.activeTabId,
    activeHasContent: (getActiveTab()?.text?.length ?? 0) > 0,
  });
  journalTabWorkspace('model.init');
  await flushPendingDocumentOpens();
  // 无保存的 current 时，从已恢复的 Tab 推断工作区，避免顶栏/侧边栏空态
  try {
    const fs = await import('./file-system.svelte');
    await fs.inferWorkspaceFromOpenTabs();
  } catch {
    /* 工作区推断失败不影响文档恢复 */
  }
}

export async function ensureInitialized(opts?: { skipDefaultUntitled?: boolean }): Promise<void> {
  if (!initPromise) {
    initPromise = performDocumentModelInit(opts);
  }
  return initPromise;
}

wireEditorHandles(updateViewerState);
