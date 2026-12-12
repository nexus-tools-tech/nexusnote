/**
 * Selection helpers for Milkdown EditorHandle (PM positions).
 */

import type { EditorHandle, MdSelection } from '@nexus-note/nexus-engine';

export type EditorSelectionInfo = MdSelection;

export function getEditorSelectionInfo(handle: EditorHandle): EditorSelectionInfo | null {
  const sel = handle.getSelection();
  if (!sel || (!sel.text.trim() && sel.pmFrom === sel.pmTo)) return null;
  return sel;
}

/** Expand selection to full lines using serialized Markdown (best-effort). */
export function expandSelectionToFullLines(
  fullMarkdown: string,
  fromChar: number,
  toChar: number,
): { from: number; to: number; text: string } {
  const start = fullMarkdown.lastIndexOf('\n', Math.max(0, fromChar - 1)) + 1;
  let end = fullMarkdown.indexOf('\n', toChar);
  if (end < 0) end = fullMarkdown.length;
  return {
    from: start,
    to: end,
    text: fullMarkdown.slice(start, end),
  };
}

export function selectionLineRange(
  fullMarkdown: string,
  fromChar: number,
  toChar: number,
): { startLine: number; endLine: number } {
  const startLine = fullMarkdown.slice(0, fromChar).split('\n').length;
  const endPos = Math.max(fromChar, toChar);
  const endLine = fullMarkdown.slice(0, endPos).split('\n').length;
  return { startLine, endLine: Math.max(startLine, endLine) };
}
