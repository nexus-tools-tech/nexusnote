/**
 * Builds WorkbenchSnapshot for Doc Intel from editor + document stores.
 * 单工作区：恒以 getCurrentWorkspace() 为 Agent 根，不再接受“选择项目”。
 */

import { extractOutlineFromMarkdown, type WorkbenchSnapshot, type AttachedContextItem } from '@nexus-note/ai';
import { invoke } from '@nexus-note/ipc';
import type { DocumentOpenResult } from '@nexus-note/ipc';
import { getLogger, errorFields } from '@nexus-note/logger'
import { resolveHandler } from '@nexus-note/document-core';
import {
  getActiveTab,
  getCachedFileTotalBytes,
  getPath,
  getText,
  docUi,
} from '../stores/doc-model.svelte';
import { getEditorHandle } from '../stores/editor-view.svelte';
import { getPinnedChatSelection } from '../stores/ai-chat.svelte';
import type { ChatTarget } from '../stores/file-system.svelte';
import { getCurrentWorkspace } from '../stores/file-system.svelte';

const log = getLogger('DocIntelBridge');

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\//g, '\\').toLowerCase();
}

function isPathUnderRoot(filePath: string, rootPath: string): boolean {
  const normalizedFile = normalizePath(filePath);
  const normalizedRoot = normalizePath(rootPath).replace(/\\$/, '');
  return normalizedFile === normalizedRoot || normalizedFile.startsWith(`${normalizedRoot}\\`);
}

async function bindWorkspaceRoot(
  snapshot: WorkbenchSnapshot,
  rootPath: string,
  label: string,
): Promise<void> {
  snapshot.workspaceRoot = rootPath;
  snapshot.workspace = { rootPath, label };
  try {
    const { invoke } = await import('@nexus-note/ipc');
    await invoke('agent_set_workspace_root', { root: rootPath });
  } catch (e) {
    log.warn('agent_set_workspace_root failed', { root: rootPath, ...errorFields(e) });
  }
}

function parentDir(filePath: string): string {
  const normalized = filePath.replace(/\//g, '\\');
  const idx = normalized.lastIndexOf('\\');
  return idx > 0 ? normalized.slice(0, idx) : normalized;
}

async function resolveDocumentText(
  tab: ReturnType<typeof getActiveTab>,
  path: string,
  inMemoryText: string,
): Promise<string> {
  if (inMemoryText.length > 0) return inMemoryText;
  if (tab?.text && tab.text.length > 0) return tab.text;
  if (!tab || tab.editable) return inMemoryText;
  try {
    return await invoke<string>('extract_document_text', { path });
  } catch (e) {
    log.warn('extract_document_text failed', { path, ...errorFields(e) });
    return '';
  }
}

async function loadDocumentSnapshot(path: string): Promise<WorkbenchSnapshot['document'] | undefined> {
  const openTab = docUi.tabs.find(
    (t) => t.path && normalizePath(t.path) === normalizePath(path),
  );
  if (openTab) {
    const text = openTab.text ?? '';
    if (text.length > 0) {
      const loadedBytes = openTab.loadedByteOffset ?? utf8ByteLength(text);
      const totalBytes = getCachedFileTotalBytes(path) ?? loadedBytes;
      return {
        path,
        fileName: openTab.fileName,
        text,
        loadedBytes,
        totalBytes,
        truncated: loadedBytes < totalBytes,
      };
    }
  }

  try {
    const payload: DocumentOpenResult = await invoke('open_document', { path });
    const text = payload.content ?? '';
    if (!text) return undefined;
    const loadedBytes = payload.loadedBytes ?? utf8ByteLength(text);
    const totalBytes = payload.totalSize ?? loadedBytes;
    return {
      path,
      fileName: path.split(/[/\\]/).pop() ?? 'Untitled',
      text,
      loadedBytes,
      totalBytes,
      truncated: !!payload.isLargeFile && loadedBytes < totalBytes,
    };
  } catch (e) {
    log.warn('open_document failed', { path, ...errorFields(e) });
    return undefined;
  }
}

function applySelectionToSnapshot(
  snapshot: WorkbenchSnapshot,
  explicitSelection?: {
    text: string;
    from: number;
    to: number;
    startLine: number;
    endLine: number;
  } | null,
): void {
  if (explicitSelection?.text.trim()) {
    snapshot.selection = {
      text: explicitSelection.text,
      from: explicitSelection.from,
      to: explicitSelection.to,
      startLine: explicitSelection.startLine,
      endLine: explicitSelection.endLine,
    };
    return;
  }

  const pinned = getPinnedChatSelection();
  if (pinned?.text.trim()) {
    snapshot.selection = {
      text: pinned.text,
      from: pinned.from,
      to: pinned.to,
      startLine: pinned.startLine,
      endLine: pinned.endLine,
    };
    return;
  }

  const handle = getEditorHandle();
  const sel = handle?.getSelection();
  if (sel?.text.trim()) {
    snapshot.selection = {
      text: sel.text,
      from: sel.pmFrom,
      to: sel.pmTo,
      startLine: sel.startLine,
      endLine: sel.endLine,
    };
  }
}

async function buildDocumentFromActiveTab(): Promise<WorkbenchSnapshot['document'] | undefined> {
  const tab = getActiveTab();
  const path = getPath();
  const inMemoryText = getText();
  if (!path) return undefined;

  const text = await resolveDocumentText(tab, path, inMemoryText);
  if (text.length === 0) return undefined;

  const loadedBytes = tab?.loadedByteOffset ?? utf8ByteLength(text);
  const totalBytes = getCachedFileTotalBytes(path) ?? loadedBytes;

  return {
    path,
    fileName: tab?.fileName ?? path.split(/[/\\]/).pop() ?? 'Untitled',
    text,
    loadedBytes,
    totalBytes,
    truncated: loadedBytes < totalBytes,
  };
}

/** 单工作区快照：_target 仅为兼容旧调用而保留，一律以 current 为准。 */
export async function buildWorkbenchSnapshot(
  _target?: ChatTarget | null,
  explicitSelection?: {
    text: string;
    from: number;
    to: number;
    startLine: number;
    endLine: number;
  } | null,
  attachedContexts?: AttachedContextItem[],
): Promise<WorkbenchSnapshot> {
  const snapshot: WorkbenchSnapshot = {};
  const ws = getCurrentWorkspace();
  if (!ws) {
    const activeDoc = await buildDocumentFromActiveTab();
    if (activeDoc) {
      snapshot.document = activeDoc;
      const parent = parentDir(activeDoc.path);
      await bindWorkspaceRoot(snapshot, parent, parent);
    }
  } else if (ws.kind === 'folder') {
    await bindWorkspaceRoot(snapshot, ws.path, ws.label);
    const activeDoc = await buildDocumentFromActiveTab();
    if (activeDoc) {
      snapshot.document = activeDoc;
    } else {
      const tabInWorkspace = docUi.tabs.find(
        (t) => t.path && isPathUnderRoot(t.path, ws.path),
      );
      if (tabInWorkspace?.path) {
        snapshot.document = await loadDocumentSnapshot(tabInWorkspace.path);
      }
    }
  } else {
    // 文件工作区：document 恒为该单文件；Agent cwd 取 parent，仅作执行上下文
    snapshot.document = await loadDocumentSnapshot(ws.path);
    if (!snapshot.document) {
      snapshot.document = await buildDocumentFromActiveTab();
    }
    const parent = parentDir(ws.path);
    await bindWorkspaceRoot(snapshot, parent, ws.label);
  }

  if (snapshot.document && !snapshot.outline) {
    const tab = getActiveTab();
    if (tab) {
      const handler = resolveHandler(tab.kind);
      if (handler?.getOutline) {
        const items = handler.getOutline(tab);
        snapshot.outline = items.map((item) => `- ${item.title}`).join('\n');
      } else if (tab.kind.family === 'text' && tab.kind.subtype === 'markdown') {
        snapshot.outline = extractOutlineFromMarkdown(snapshot.document.text);
      }
    }
  }

  applySelectionToSnapshot(snapshot, explicitSelection);

  if (attachedContexts && attachedContexts.length > 0) {
    const resolvedContexts: AttachedContextItem[] = [];
    for (const ctx of attachedContexts) {
      if (ctx.type === 'file') {
        let content = ctx.content;
        if (!content) {
          try {
            const fileRes = await invoke<{ content: string }>('open_file', { path: ctx.path });
            if (fileRes && typeof fileRes.content === 'string') {
              content = fileRes.content.slice(0, 40000);
            }
          } catch (e) {
            log.warn('Failed to read attached file content', { path: ctx.path, ...errorFields(e) });
          }
        }
        resolvedContexts.push({ ...ctx, content });
      } else if (ctx.type === 'folder') {
        let content = ctx.content;
        if (!content) {
          try {
            const entries = await invoke<Array<{ name: string; isDir: boolean }>>('read_dir', { path: ctx.path });
            if (entries && Array.isArray(entries)) {
              content = entries.slice(0, 50).map((e) => `${e.isDir ? '📁' : '📄'} ${e.name}`).join('\n');
            }
          } catch (e) {
            log.warn('Failed to read attached folder entries', { path: ctx.path, ...errorFields(e) });
          }
        }
        resolvedContexts.push({ ...ctx, content });
      } else {
        resolvedContexts.push(ctx);
      }
    }
    snapshot.attachedContexts = resolvedContexts;
  }

  return snapshot;
}

function pathsMatch(changedPath: string, activePath: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  const c = norm(changedPath);
  const a = norm(activePath);
  if (c === a) return true;
  if (a.endsWith('/' + c) || a.endsWith(c)) return true;
  const activeBase = a.split('/').pop() ?? '';
  const changedBase = c.split('/').pop() ?? '';
  return activeBase.length > 0 && activeBase === changedBase;
}

/** Listen for agent write events and reload the active tab if it matches. */
export async function initAgentFileListener(): Promise<void> {
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const { invoke } = await import('@nexus-note/ipc');
    const { getPath, updateText } = await import('../stores/doc-model.svelte');
    await listen<{ path: string; relativePath?: string }>('agent-file-changed', async (event) => {
      const changedPath = event.payload?.path ?? event.payload?.relativePath;
      const activePath = getPath();
      if (!changedPath || !activePath) return;
      if (!pathsMatch(changedPath, activePath)) return;
      try {
        const payload = await invoke<{ content?: string }>('open_file', { path: activePath });
        if (payload.content != null) {
          updateText(payload.content, { userEdit: false, reason: 'agent-reload', source: 'agent' });
        }
      } catch (e) {
        log.warn('open_file failed during agent reload', { path: activePath, ...errorFields(e) });
      }
    });
  } catch {
    // non-tauri
  }
}
