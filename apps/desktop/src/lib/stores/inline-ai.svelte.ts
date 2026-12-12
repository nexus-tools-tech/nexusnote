/**
 * Reactive UI state for the inline AI prompt overlay and review bar.
 */

export type InlinePromptKind = 'infill' | 'rewrite';

export interface InlinePromptState {
  kind: InlinePromptKind;
  x: number;
  y: number;
  /** Caret top edge (viewport px) — used to flip the box above the cursor. */
  anchorTop?: number;
  from: number;
  to: number;
  selectionText: string;
  /** 1-based line range of the selection (for exact markdown offsets). */
  startLine?: number;
  endLine?: number;
}

let prompt = $state<InlinePromptState | null>(null);
let pending = $state(false);
let reviewOpen = $state(false);

export function getInlinePrompt(): InlinePromptState | null {
  return prompt;
}

export function openInlinePromptState(next: InlinePromptState): void {
  prompt = next;
}

export function closeInlinePrompt(): void {
  prompt = null;
}

export function getInlinePending(): boolean {
  return pending;
}

export function setInlinePending(value: boolean): void {
  pending = value;
}

export function getInlineReviewOpen(): boolean {
  return reviewOpen;
}

export function setInlineReviewOpen(value: boolean): void {
  reviewOpen = value;
}
