/**
 * ProseMirror ghost-text decoration for caret inline completion.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { GhostState } from './types';

export const ghostPluginKey = new PluginKey('nexus-ghost');

export function createGhostPlugin(
  getGhost: () => GhostState | null,
  isComposing?: () => boolean,
): Plugin {
  return new Plugin({
    key: ghostPluginKey,
    props: {
      decorations(state) {
        // Never overlay ghost text during IME composition: the widget would
        // fight the candidate window for caret geometry. Transactions
        // produced by the composition itself re-run this and stay hidden
        // until compositionend refreshes.
        if (isComposing?.()) return DecorationSet.empty;
        const ghost = getGhost();
        if (!ghost || (!ghost.text && !ghost.pending)) return DecorationSet.empty;
        const pos = Math.max(0, Math.min(ghost.from, state.doc.content.size));
        const widget = document.createElement('span');
        widget.className =
          ghost.pending && !ghost.text
            ? 'md-ghost-text md-ghost-text-pending'
            : 'md-ghost-text';
        widget.textContent = ghost.text || '···';
        widget.setAttribute('aria-hidden', 'true');
        return DecorationSet.create(state.doc, [
          Decoration.widget(pos, widget, { side: 1 }),
        ]);
      },
    },
  });
}
