import type { DocumentKind, DocumentMeta, ViewerState } from './kinds.js';

/** Internal filename token for tabs without a saved path. */
export const UNTITLED_TAB_FILENAME = 'Untitled';

/** Multi-format tab state shared across the document center. */
export interface TabState {
  id: string;
  path: string | null;
  fileName: string;
  kind: DocumentKind;
  editable: boolean;
  dirty: boolean;
  baseHash: string;
  /** True after disk content has been applied to this tab. */
  contentLoaded?: boolean;
  /** Text documents (markdown / plain / code). */
  text?: string;
  loadedByteOffset?: number;
  /** Binary documents (pdf / image). */
  meta?: DocumentMeta;
  viewerState?: ViewerState;
}

export function tabDisplayName(tab: TabState, untitledLabel = UNTITLED_TAB_FILENAME): string {
  return tab.fileName || untitledLabel;
}

export function isTextTab(tab: TabState): boolean {
  return tab.kind.family === 'text';
}

export function getTabText(tab: TabState): string {
  return tab.text ?? '';
}
