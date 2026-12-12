/**
 * Per-tab editor hosts: Milkdown EditorHandle or CM6 TextViewer.
 */

import type { TabState, ViewerState } from '@nexus-note/document-core';
import type { EditorHandle } from '@nexus-note/nexus-engine';
import { isEditorHandle, type HandlerEditorView } from '@nexus-note/handlers';
import { setEditorHandle, getEditorHandle } from './editor-view.svelte';

export { isEditorHandle };

const handles = new Map<string, HandlerEditorView>();

export function setHandlerEditorView(tabId: string, view: HandlerEditorView | null): void {
  if (view) {
    const prev = handles.get(tabId);
    handles.set(tabId, view);
    if (isEditorHandle(view)) setEditorHandle(view);
    if (prev && prev !== view) {
      try {
        prev.destroy();
      } catch {
        /* already destroyed */
      }
    }
  } else {
    const prev = handles.get(tabId);
    handles.delete(tabId);
    if (prev && isEditorHandle(prev) && getEditorHandle() === prev) {
      setEditorHandle(null);
    }
  }
}

export function getHandlerEditorView(tabId: string): HandlerEditorView | null {
  return handles.get(tabId) ?? null;
}

export function getHandlerMarkdownHandle(tabId: string): EditorHandle | null {
  const view = handles.get(tabId);
  return isEditorHandle(view) ? view : null;
}

export function saveEditorStateForTab(tab: TabState, view: HandlerEditorView): void {
  if (isEditorHandle(view)) {
    const sel = view.getPmSelection ? view.getPmSelection() : null;
    const root = view.getRoot();
    updateViewerStateInternal(tab.id, {
      selectionAnchor: sel?.from,
      selectionHead: sel?.to,
      scrollTop: root.scrollTop,
    });
    return;
  }
  updateViewerStateInternal(tab.id, {
    selectionAnchor: view.state.selection.main.anchor,
    selectionHead: view.state.selection.main.head,
    scrollTop: view.scrollDOM?.scrollTop,
  });
}

export function restoreEditorStateForTab(tab: TabState, view: HandlerEditorView): void {
  const vs = tab.viewerState;
  if (isEditorHandle(view)) {
    if (vs?.selectionAnchor != null && vs.selectionHead != null) {
      try {
        view.setSelection(vs.selectionAnchor, vs.selectionHead, { focus: false });
      } catch {
        // Stale viewerState — safe to ignore.
      }
    }
    if (vs?.scrollTop != null) {
      view.getRoot().scrollTop = vs.scrollTop;
    }
    return;
  }
  if (vs?.selectionAnchor != null && vs.selectionHead != null) {
    try {
      view.dispatch({
        selection: { anchor: vs.selectionAnchor, head: vs.selectionHead },
      });
    } catch {
      // Stale viewerState — safe to ignore.
    }
  }
  if (vs?.scrollTop != null && view.scrollDOM) {
    view.scrollDOM.scrollTop = vs.scrollTop;
  }
}

let updateViewerStateInternal: (tabId: string, patch: Partial<ViewerState>) => void = () => {};

export function wireEditorHandles(
  updateFn: (tabId: string, patch: Partial<ViewerState>) => void,
): void {
  updateViewerStateInternal = updateFn;
}

export function activateHandlerEditorView(tabId: string): void {
  const view = handles.get(tabId);
  if (isEditorHandle(view)) setEditorHandle(view);
  else setEditorHandle(null);
}
