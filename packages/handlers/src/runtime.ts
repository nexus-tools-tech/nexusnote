/**
 * Handler runtime — injected by apps/desktop on startup.
 * Keeps packages/handlers free of apps/desktop imports.
 */

import type { Component } from 'svelte';
import type { TabState, ViewerState } from '@nexus-note/document-core';
import type { EditorHandle } from '@nexus-note/nexus-engine';

/** CodeMirror 6 view used by TextViewer (plain text / code). */
export interface CmHandlerView {
  state: {
    doc: { toString(): string; length: number };
    selection: { main: { anchor: number; head: number; empty: boolean } };
  };
  dispatch(spec: unknown): void;
  hasFocus: boolean;
  destroy(): void;
  scrollDOM?: HTMLElement;
}

/** Markdown Crepe handle or CM6 text view. */
export type HandlerEditorView = EditorHandle | CmHandlerView;

export function isEditorHandle(view: HandlerEditorView | null | undefined): view is EditorHandle {
  return !!view && typeof (view as EditorHandle).getMarkdown === 'function';
}

export interface HandlerRuntime {
  updateText(
    text: string,
    opts?: { userEdit?: boolean; reason?: string; source?: string; tabId?: string },
  ): void;
  updateViewerState(tabId: string, patch: Partial<ViewerState>): void;
  loadMoreContent(tabId: string, amount?: number): Promise<boolean>;
  hasMoreContent(path: string | null, tab: TabState | null): boolean;
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  setHandlerEditorView(tabId: string, view: HandlerEditorView | null): void;
  getHandlerEditorView(tabId: string): HandlerEditorView | null;
  saveEditorStateForTab(tab: TabState, view: HandlerEditorView): void;
  restoreEditorStateForTab(tab: TabState, view: HandlerEditorView): void;
}

let runtime: HandlerRuntime | null = null;

export function initHandlerRuntime(r: HandlerRuntime): void {
  runtime = r;
}

export function getHandlerRuntime(): HandlerRuntime {
  if (!runtime) {
    throw new Error('Handler runtime not initialized — call initHandlerRuntime() from apps/desktop');
  }
  return runtime;
}

export type MarkdownViewerComponent = Component<{ tab: TabState }>;
