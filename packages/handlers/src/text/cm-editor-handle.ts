import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import { StateEffect, StateField } from '@codemirror/state';
import { undo, redo } from '@codemirror/commands';
import type {
  EditorHandle,
  MdSelection,
  GhostState,
  MdTextMatch,
  BlockInfo,
  BlockTarget,
  OutlineHeading,
} from '@nexus-note/nexus-engine';
import {
  getGhost,
  setGhost,
  clearGhost,
  acceptGhost,
  dismissGhost,
  isEditorComposing,
} from '@nexus-note/cm-ghost';

export interface CmSearchMatchState {
  matches: MdTextMatch[];
  activeIndex: number;
}

export const setSearchMatchesEffect = StateEffect.define<CmSearchMatchState | null>();

const searchMatchDeco = Decoration.mark({ class: 'search-match' });
const searchMatchActiveDeco = Decoration.mark({ class: 'search-match search-match-active' });

export const searchMatchesField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSearchMatchesEffect)) {
        const val = effect.value;
        if (!val || !val.matches || val.matches.length === 0) {
          return Decoration.none;
        }
        const docLen = tr.newDoc.length;
        const decos = [];
        for (let i = 0; i < val.matches.length; i++) {
          const m = val.matches[i];
          const from = Math.max(0, Math.min(m.pmFrom, docLen));
          const to = Math.max(from, Math.min(m.pmTo, docLen));
          if (from >= to) continue;
          const isActive = i === val.activeIndex;
          decos.push(
            (isActive ? searchMatchActiveDeco : searchMatchDeco).range(from, to),
          );
        }
        return Decoration.set(decos, true);
      }
    }
    return decorations.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * Adapter implementing EditorHandle for CodeMirror 6 EditorView.
 * Allows plain text / code tabs (TextViewer) to participate in the unified
 * editor interface: Ctrl+K inline prompt, Ctrl+Space AI completion,
 * selections, formatting, and undo/redo.
 */
export function createCmEditorHandle(view: EditorView): EditorHandle {
  return {
    getMarkdown(): string {
      return view.state.doc.toString();
    },

    setMarkdown(markdown: string): void {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: markdown },
      });
    },

    replaceRange(pmFrom: number, pmTo: number, markdown: string): void {
      const len = view.state.doc.length;
      const safeFrom = Math.max(0, Math.min(pmFrom, len));
      const safeTo = Math.max(safeFrom, Math.min(pmTo, len));
      view.dispatch({
        changes: { from: safeFrom, to: safeTo, insert: markdown },
        userEvent: 'input.ai.rewrite',
        scrollIntoView: true,
      });
    },

    undo(): boolean {
      return undo(view);
    },

    redo(): boolean {
      return redo(view);
    },

    focus(): void {
      view.focus();
    },

    blur(): void {
      view.contentDOM.blur();
    },

    destroy(): void {
      view.destroy();
    },

    getSelection(): MdSelection | null {
      const main = view.state.selection.main;
      const text = view.state.sliceDoc(main.from, main.to);
      let startLine = 1;
      let endLine = 1;
      try {
        startLine = view.state.doc.lineAt(main.from).number;
        endLine = view.state.doc.lineAt(main.to).number;
      } catch {
        // Fallback for empty/unmounted docs
      }
      return {
        pmFrom: main.from,
        pmTo: main.to,
        text,
        markdown: text,
        startLine,
        endLine,
      };
    },

    getCaretCoords(): { x: number; top: number; bottom: number } | null {
      const pos = view.state.selection.main.head;
      const coords = view.coordsAtPos(pos);
      if (!coords) return null;
      return {
        x: coords.left,
        top: coords.top,
        bottom: coords.bottom,
      };
    },

    setSelection(pmFrom: number, pmTo: number, opts?: { focus?: boolean }): void {
      const len = view.state.doc.length;
      const anchor = Math.max(0, Math.min(pmFrom, len));
      const head = Math.max(0, Math.min(pmTo, len));
      view.dispatch({
        selection: { anchor, head },
        scrollIntoView: true,
      });
      if (opts?.focus) {
        view.focus();
      }
    },

    selectAll(): void {
      view.dispatch({
        selection: { anchor: 0, head: view.state.doc.length },
      });
    },

    insertMarkdown(markdown: string): void {
      const sel = view.state.selection.main;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: markdown },
        selection: { anchor: sel.from + markdown.length },
        userEvent: 'input',
        scrollIntoView: true,
      });
    },

    toggleStrong(): boolean {
      const sel = view.state.selection.main;
      if (sel.empty) return false;
      const text = view.state.sliceDoc(sel.from, sel.to);
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: `**${text}**` },
        userEvent: 'format.toggleStrong',
      });
      return true;
    },

    toggleEmphasis(): boolean {
      const sel = view.state.selection.main;
      if (sel.empty) return false;
      const text = view.state.sliceDoc(sel.from, sel.to);
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: `*${text}*` },
        userEvent: 'format.toggleEmphasis',
      });
      return true;
    },

    toggleInlineCode(): boolean {
      const sel = view.state.selection.main;
      if (sel.empty) return false;
      const text = view.state.sliceDoc(sel.from, sel.to);
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: `\`${text}\`` },
        userEvent: 'format.toggleInlineCode',
      });
      return true;
    },

    toggleStrikethrough(): boolean {
      const sel = view.state.selection.main;
      if (sel.empty) return false;
      const text = view.state.sliceDoc(sel.from, sel.to);
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: `~~${text}~~` },
        userEvent: 'format.toggleStrikethrough',
      });
      return true;
    },

    clearInlineFormat(): boolean {
      return false;
    },

    insertLink(href: string): boolean {
      const sel = view.state.selection.main;
      const text = sel.empty ? href : view.state.sliceDoc(sel.from, sel.to);
      const inserted = `[${text}](${href})`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: inserted },
        selection: { anchor: sel.from + inserted.length },
        userEvent: 'input.link',
      });
      return true;
    },

    insertImage(src: string, alt?: string): boolean {
      const sel = view.state.selection.main;
      const inserted = `![${alt ?? ''}](${src})`;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: inserted },
        selection: { anchor: sel.from + inserted.length },
        userEvent: 'input.image',
      });
      return true;
    },

    getBlockInfo(): BlockInfo | null {
      return null;
    },

    getBlockInfoAtCoords(): BlockInfo | null {
      return null;
    },

    selectBlockAtCoords(): boolean {
      return false;
    },

    canTurnInto(): boolean {
      return false;
    },

    turnInto(): boolean {
      return false;
    },

    duplicateBlock(): boolean {
      return false;
    },

    insertParagraphAfter(): boolean {
      return false;
    },

    deleteBlock(): boolean {
      return false;
    },

    upgradeHeading(): boolean {
      return false;
    },

    degradeHeading(): boolean {
      return false;
    },

    toggleList(): boolean {
      return false;
    },

    unwrapToParagraph(): boolean {
      return false;
    },

    toggleLooseList(): boolean {
      return false;
    },

    toggleTaskChecked(): boolean {
      return false;
    },

    setCodeBlockLanguage(): boolean {
      return false;
    },

    editFencedBlock(): boolean {
      return false;
    },

    removeFencedBlock(): boolean {
      return false;
    },

    insertTableRowAbove(): boolean {
      return false;
    },

    insertTableRowBelow(): boolean {
      return false;
    },

    deleteTableRow(): boolean {
      return false;
    },

    insertTableColLeft(): boolean {
      return false;
    },

    insertTableColRight(): boolean {
      return false;
    },

    deleteTableCol(): boolean {
      return false;
    },

    alignTableCol(): boolean {
      return false;
    },

    exitTableBlock(): boolean {
      return false;
    },

    insertTable(): boolean {
      return false;
    },

    getOutline(): OutlineHeading[] {
      return [];
    },

    scrollToHeading(): boolean {
      return false;
    },

    findInMarkdown(query: RegExp) {
      const md = view.state.doc.toString();
      const matches = md.match(query);
      return { count: matches?.length ?? 0, firstIndex: md.search(query) };
    },

    replaceAllInMarkdown(query: RegExp, replacement: string) {
      const cur = view.state.doc.toString();
      const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
      const re = new RegExp(query.source, flags);
      const matches = cur.match(re);
      if (!matches) return 0;
      const next = cur.replace(re, replacement);
      if (next !== cur) {
        view.dispatch({
          changes: { from: 0, to: cur.length, insert: next },
          userEvent: 'input.replace',
        });
      }
      return matches.length;
    },

    findMatchesInText(query: RegExp): MdTextMatch[] {
      const text = view.state.doc.toString();
      const matches: MdTextMatch[] = [];
      let match: RegExpExecArray | null;
      const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
      const re = new RegExp(query.source, flags);
      while ((match = re.exec(text)) !== null) {
        if (match[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        matches.push({
          pmFrom: match.index,
          pmTo: match.index + match[0].length,
          text: match[0],
        });
        if (matches.length >= 1000) break;
      }
      return matches;
    },

    setSearchMatches(matches: MdTextMatch[], activeIndex: number): void {
      view.dispatch({
        effects: setSearchMatchesEffect.of({ matches, activeIndex }),
      });
    },

    clearSearchMatches(): void {
      view.dispatch({
        effects: setSearchMatchesEffect.of(null),
      });
    },

    setGhost(ghost: GhostState | null): void {
      setGhost(view, ghost);
    },

    getGhost(): GhostState | null {
      return getGhost(view);
    },

    clearGhost(): void {
      clearGhost(view);
    },

    acceptGhost(): boolean {
      return acceptGhost(view);
    },

    runAiRewrite(): boolean {
      return false;
    },

    abortAi(): boolean {
      return dismissGhost(view);
    },

    hasAiProvider(): boolean {
      return false;
    },

    isComposing(): boolean {
      return isEditorComposing(view);
    },

    repositionBlockHandle(): void {},

    getRoot(): HTMLElement {
      return view.dom;
    },

    isProgrammatic(): boolean {
      return false;
    },
  };
}
