/**
 * Cursor-style ghost text: StateField + widget after the caret.
 *
 * Tab accepts, Esc dismisses. Ctrl+Space / Ctrl+K are app-level commands.
 * Tab is swallowed (not accepted) while the request is still pending.
 */

import { EditorSelection, Prec, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
} from '@codemirror/view';
import { compositionState } from './ime-guard';

export interface GhostState {
  text: string;
  from: number;
  pending: boolean;
  requestId: string;
}

export const setGhostEffect = StateEffect.define<GhostState | null>();

export const ghostField = StateField.define<GhostState | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setGhostEffect)) return e.value;
    }
    if (!value) return null;
    if (tr.docChanged) return null;
    if (tr.selection) {
      const head = tr.state.selection.main.head;
      if (head !== value.from) {
        // Preview blank-line filters / geometry syncs rewrite selection without
        // a select.* userEvent. Dropping the ghost there is the flash-and-vanish.
        const userMoved =
          tr.isUserEvent('select') ||
          tr.isUserEvent('select.pointer') ||
          tr.isUserEvent('select.keyboard');
        if (!userMoved) return value;
        return null;
      }
    }
    return value;
  },
});

class GhostWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly pending: boolean,
  ) {
    super();
  }

  eq(other: GhostWidget): boolean {
    return other.text === this.text && other.pending === this.pending;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.pending && !this.text ? 'cm-ghostText cm-ghostText-pending' : 'cm-ghostText';
    span.textContent = this.text || '···';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function ghostDecorations(state: EditorView['state']): DecorationSet {
  const ghost = state.field(ghostField, false);
  if (!ghost) return Decoration.none;
  if (!ghost.text && !ghost.pending) return Decoration.none;
  const pos = Math.max(0, Math.min(ghost.from, state.doc.length));
  const widget = Decoration.widget({
    widget: new GhostWidget(ghost.text, ghost.pending),
    side: 1,
  });
  return Decoration.set([widget.range(pos)]);
}

const ghostDecorationsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = ghostDecorations(view.state);
    }
    update(update: { state: EditorView['state'] }): void {
      this.decorations = ghostDecorations(update.state);
    }
  },
  { decorations: (v) => v.decorations },
);

export function getGhost(view: EditorView): GhostState | null {
  return view.state.field(ghostField, false) ?? null;
}

export function setGhost(view: EditorView, ghost: GhostState | null): void {
  view.dispatch({ effects: setGhostEffect.of(ghost) });
}

export function clearGhost(view: EditorView): void {
  if (!getGhost(view)) return;
  view.dispatch({ effects: setGhostEffect.of(null) });
}

/** Esc / host dismiss: abort, remember reject (if text), clear the widget. */
export function dismissGhost(view: EditorView): boolean {
  return dismissGhostCommand(view);
}

export function acceptGhost(view: EditorView): boolean {
  const ghost = getGhost(view);
  if (!ghost?.text) return !!ghost?.pending;
  if (ghost.pending) return true;
  const from = Math.max(0, Math.min(ghost.from, view.state.doc.length));
  view.dispatch({
    changes: { from, insert: ghost.text },
    selection: EditorSelection.cursor(from + ghost.text.length),
    effects: setGhostEffect.of(null),
    userEvent: 'input.ai.complete',
    scrollIntoView: true,
  });
  return true;
}

export function isEditorComposing(view: EditorView): boolean {
  return view.composing || (view.state.field(compositionState, false) ?? false);
}

let onGhostDismiss: ((ghost: GhostState) => void) | null = null;
let onGhostAccept: ((text: string) => void) | null = null;
let onInlineComplete: (() => void) | null = null;

/** Desktop registers abort/reject hooks here. */
export function configureGhostDismissHandler(handler: ((ghost: GhostState) => void) | null): void {
  onGhostDismiss = handler;
}

export function configureGhostAcceptHandler(handler: ((text: string) => void) | null): void {
  onGhostAccept = handler;
}

/** Desktop registers Ctrl+Space / Ctrl+. → requestInlineComplete. */
export function configureInlineCompleteHandler(handler: (() => void) | null): void {
  onInlineComplete = handler;
}

function dismissGhostCommand(view: EditorView): boolean {
  const ghost = getGhost(view);
  if (!ghost) return false;
  clearGhost(view);
  onGhostDismiss?.(ghost);
  return true;
}

function acceptGhostCommand(view: EditorView): boolean {
  const ghost = getGhost(view);
  if (!ghost) return false;
  if (ghost.pending || !ghost.text) return true;
  const text = ghost.text;
  const ok = acceptGhost(view);
  if (ok) onGhostAccept?.(text);
  return ok;
}

function requestInlineCompleteCommand(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  if (!onInlineComplete) return false;
  onInlineComplete();
  return true;
}

const ghostKeymap = Prec.highest(
  keymap.of([
    {
      key: 'Tab',
      run: (view) => {
        if (!getGhost(view)) return false;
        return acceptGhostCommand(view);
      },
    },
    { key: 'Escape', run: dismissGhostCommand },
    { key: 'Ctrl-Space', run: requestInlineCompleteCommand },
    { key: 'Ctrl-Shift-Space', run: requestInlineCompleteCommand },
    { key: 'Ctrl-.', run: requestInlineCompleteCommand },
    { key: 'Ctrl-j', run: requestInlineCompleteCommand },
  ]),
);

export function ghostTextExtension() {
  return [ghostField, ghostDecorationsPlugin, ghostKeymap];
}
