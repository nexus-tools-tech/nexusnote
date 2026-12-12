/**
 * Active Markdown editor handle (Milkdown Crepe).
 */

import type { EditorHandle } from '@nexus-note/nexus-engine';

let handle = $state<EditorHandle | null>(null);

export function setEditorHandle(h: EditorHandle | null): void {
  handle = h;
}

export function getEditorHandle(): EditorHandle | null {
  return handle;
}
