/**
 * Desktop shell bridge for MarkdownViewer — keeps handlers package free of apps/desktop imports.
 */

import type { Component } from 'svelte';
import type { TabState } from '@nexus-note/document-core';
import type { EditorHandle, MdSelection, CreateMdEditorOptions } from '@nexus-note/nexus-engine';

export type EditorSelectionInfo = MdSelection;

export interface MarkdownEditorSettings {
  typewriterMode: boolean;
  focusMode: boolean;
  fontSize: number;
  lineHeight: number;
  fontFamily: 'sans' | 'serif' | 'mono';
  editorWidth: 'compact' | 'standard' | 'spacious' | 'expanded';
  autoSave: boolean;
  showLineNumbers: boolean;
  wordWrap?: boolean;
  mathJaxCompatMode: boolean;
  mathMacros: Record<string, string>;
  /** Enable KaTeX / math feature. */
  renderMath: boolean;
  /** Enable Mermaid preview. */
  renderMermaid: boolean;
}

export interface MarkdownDesktopBridge {
  updateText(
    text: string,
    opts?: { userEdit?: boolean; reason?: string; source?: string; tabId?: string },
  ): void;
  saveDocument(opts?: {
    skipSnapshot?: boolean;
    skipIndex?: boolean;
    tabId?: string;
  }): Promise<unknown>;
  getText(): string;
  openFile(path: string, opts?: { line?: number }): Promise<void>;
  openExternalUrl(url: string): Promise<void>;
  getActiveTab(): TabState | null;
  getActiveTabId(): string | null;
  getTabs(): TabState[];
  ensureInitialized(): Promise<void>;
  ensureDocumentContentReady(): Promise<boolean>;
  /** Load a single tab's content (fast path for editor mount — avoids reloading all tabs). */
  ensureTabContentLoaded(tabId: string): Promise<boolean>;
  reconcileActiveTabId(preferredPath?: string | null): void;
  flushSessionBackup(): void;
  getPath(): string | null;
  scheduleFtsUpdate(): void;
  loadMoreContent(tabId: string, amount?: number): Promise<boolean>;
  hasMoreContent(path: string | null, tab: TabState | null): boolean;
  getI18nTick(): number;
  rebuildOutline(text: string): void;
  getSettings(): MarkdownEditorSettings;
  editorWidthMap: Record<string, string>;
  getRootPath(): string | null;
  getEditorHandle(): EditorHandle | null;
  setEditorHandle(handle: EditorHandle | null): void;
  setHandlerEditorView(tabId: string, handle: EditorHandle | null): void;
  consumePendingEditorReveal(tabId: string): number | undefined;
  navigateWikiLink(target: string, workspaceRoot: string | null): Promise<void>;
  consumeFindReplaceRequest(): boolean;
  requestFindReplace?(): void;
  getFindReplaceTick?(): number;
  showUserError(message: string): void;
  promptSaveDocumentAs(): Promise<string | null>;
  getEffectiveScheme(): 'light' | 'dark';
  clearE2eEditorHook(): void;
  registerE2eEditorHook(hook: unknown): void;
  getEditorSelectionInfo(handle: EditorHandle): EditorSelectionInfo | null;
  handleCopy(): void;
  addSelectionToChat(args: {
    text: string;
    from: number;
    to: number;
    startLine: number;
    endLine: number;
    fileName: string;
    markdown?: string;
  }): void;
  openInlineRewrite(selection: EditorSelectionInfo): void;
  triggerInlinePrompt?: () => void;
  triggerInlineComplete?: () => void;
  /** Optional Crepe AI provider factory (desktop wires @nexus-note/ai). */
  createAiProvider?: () => CreateMdEditorOptions['aiProvider'];
  Codicon: Component<{ name: string; size?: number; class?: string }>;
  FindReplaceBar: Component<{ editorHandle: EditorHandle | null; onClose: () => void }>;
  EditorSelectionContextMenu: Component<{
    x: number;
    y: number;
    onCopy: () => void;
    onAddToChat: () => void;
    onAiRewrite: () => void;
    onClose: () => void;
  }>;
}

let bridge: MarkdownDesktopBridge | null = null;

export function wireMarkdownDesktopBridge(b: MarkdownDesktopBridge): void {
  bridge = b;
}

export function getMarkdownDesktopBridge(): MarkdownDesktopBridge {
  if (!bridge) throw new Error('MarkdownDesktopBridge not wired');
  return bridge;
}
