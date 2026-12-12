/**
 * Panel resize geometry — pure helpers for the draggable panel divider.
 * A right-edge panel (left sidebar) widens when dragged right;
 * a left-edge panel (right-side AI panel) widens when dragged left.
 */

export type PanelResizeEdge = 'right' | 'left';

export function applyPanelDelta(
  edge: PanelResizeEdge,
  startWidth: number,
  deltaX: number,
  minWidth: number,
  maxWidth: number,
): number {
  const next = startWidth + (edge === 'left' ? -deltaX : deltaX);
  return Math.min(maxWidth, Math.max(minWidth, next));
}
