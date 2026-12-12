/**
 * ProseMirror search-matches decoration plugin.
 * Displays all search hits with .search-match and active hit with .search-match-active
 * without requiring editor focus.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { MdTextMatch } from './types';

export const searchMatchPluginKey = new PluginKey('nexus-search-matches');

export interface SearchMatchState {
  matches: MdTextMatch[];
  activeIndex: number;
}

export function createSearchMatchPlugin(
  getSearchMatches: () => SearchMatchState | null,
): Plugin {
  return new Plugin({
    key: searchMatchPluginKey,
    props: {
      decorations(state) {
        const search = getSearchMatches();
        if (!search || !search.matches || search.matches.length === 0) {
          return DecorationSet.empty;
        }
        const docSize = state.doc.content.size;
        const decos: Decoration[] = [];
        for (let i = 0; i < search.matches.length; i++) {
          const m = search.matches[i];
          const from = Math.max(0, Math.min(m.pmFrom, docSize));
          const to = Math.max(from, Math.min(m.pmTo, docSize));
          if (from >= to) continue;
          const isActive = i === search.activeIndex;
          decos.push(
            Decoration.inline(from, to, {
              class: isActive ? 'search-match search-match-active' : 'search-match',
            }),
          );
        }
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}
