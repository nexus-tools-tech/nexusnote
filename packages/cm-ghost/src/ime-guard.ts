/**
 * IME Composition Guard — CRITICAL for Chinese/Japanese/Korean input stability.
 *
 * During IME composition (compositionstart → compositionend), we MUST NOT:
 * 1. Rebuild decorations (causes flicker and dropped characters)
 * 2. Trigger state changes that read/write the composition range
 *
 * This ViewPlugin tracks the composition state and provides a flag
 * that editors must check before rebuilding decorations or accepting
 * ghost text (used by TextViewer and, via an equivalent host-side guard,
 * the Milkdown Markdown editor).
 */

import { StateField, StateEffect } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/**
 * StateEffect to set the composition flag.
 */
export const setComposing = StateEffect.define<boolean>();

/**
 * StateField tracking whether an IME composition is in progress.
 * Other extensions read this field to decide whether to rebuild decorations.
 */
export const compositionState = StateField.define<boolean>({
  create() {
    return false;
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setComposing)) {
        return effect.value;
      }
    }
    return value;
  },
});

/**
 * Check if the editor is currently in an IME composition session.
 */
export function isComposing(view: EditorView): boolean {
  return view.state.field(compositionState, false) ?? false;
}

/**
 * IME Composition Guard plugin.
 *
 * Listens to compositionstart/compositionend/compositioncancel DOM events on
 * the editor and updates the compositionState field accordingly.
 */
export const imeCompositionGuard = () => [
  compositionState,
  ViewPlugin.fromClass(
    class {
      private onStart: () => void;
      private onEnd: () => void;
      private onCancel: () => void;

      constructor(private view: EditorView) {
        this.onStart = () => {
          view.dispatch({ effects: setComposing.of(true) });
        };
        this.onEnd = () => {
          view.dispatch({ effects: setComposing.of(false) });
        };
        this.onCancel = () => {
          view.dispatch({ effects: setComposing.of(false) });
        };

        const dom = view.dom;
        dom.addEventListener('compositionstart', this.onStart, { capture: true });
        dom.addEventListener('compositionend', this.onEnd, { capture: true });
        dom.addEventListener('compositioncancel', this.onCancel, { capture: true });
      }

      destroy() {
        const dom = this.view.dom;
        dom.removeEventListener('compositionstart', this.onStart, { capture: true });
        dom.removeEventListener('compositionend', this.onEnd, { capture: true });
        dom.removeEventListener('compositioncancel', this.onCancel, { capture: true });
      }
    },
  ),
];
