/** Re-exported from apps/desktop — wired at init time. */
export type EditorBridgeView = import('./runtime.js').HandlerEditorView;

let activateFn: (tabId: string) => void = () => {};
let getViewFn: (tabId: string) => EditorBridgeView | null = () => null;
let saveFn: (tab: import('@nexus-note/document-core').TabState, view: EditorBridgeView) => void =
  () => {};
let restoreFn: (tab: import('@nexus-note/document-core').TabState, view: EditorBridgeView) => void =
  () => {};

export function wireEditorBridge(hooks: {
  activateHandlerEditorView: (tabId: string) => void;
  getHandlerEditorView: (tabId: string) => EditorBridgeView | null;
  saveEditorStateForTab: (
    tab: import('@nexus-note/document-core').TabState,
    view: EditorBridgeView,
  ) => void;
  restoreEditorStateForTab: (
    tab: import('@nexus-note/document-core').TabState,
    view: EditorBridgeView,
  ) => void;
}): void {
  activateFn = hooks.activateHandlerEditorView;
  getViewFn = hooks.getHandlerEditorView;
  saveFn = hooks.saveEditorStateForTab;
  restoreFn = hooks.restoreEditorStateForTab;
}

export function activateHandlerEditorView(tabId: string): void {
  activateFn(tabId);
}

export function getHandlerEditorView(tabId: string): EditorBridgeView | null {
  return getViewFn(tabId);
}

export function saveEditorStateForTab(
  tab: import('@nexus-note/document-core').TabState,
  view: EditorBridgeView,
): void {
  saveFn(tab, view);
}

export function restoreEditorStateForTab(
  tab: import('@nexus-note/document-core').TabState,
  view: EditorBridgeView,
): void {
  restoreFn(tab, view);
}
