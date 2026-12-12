/**
 * In-editor selection rewrite preview: line/word diff of original vs proposal.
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
import { computeInlineDiffMarks } from './inline-line-diff';

export interface InlineDiffState {
  from: number;
  to: number;
  original: string;
  proposed: string;
  pending: boolean;
}

export const setInlineDiffEffect = StateEffect.define<InlineDiffState | null>();

export const inlineDiffField = StateField.define<InlineDiffState | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setInlineDiffEffect)) return e.value;
    }
    if (!value) return null;
    if (tr.docChanged) return null;
    return value;
  },
});

class DiffAddWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly pending: boolean,
  ) {
    super();
  }

  eq(other: DiffAddWidget): boolean {
    return other.text === this.text && other.pending === this.pending;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = this.pending && !this.text ? 'cm-aiDiffAdd cm-aiDiffAdd-pending' : 'cm-aiDiffAdd';
    span.textContent = this.text || '···';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function diffDecorations(state: EditorView['state']): DecorationSet {
  const diff = state.field(inlineDiffField, false);
  if (!diff) return Decoration.none;
  const from = Math.max(0, Math.min(diff.from, state.doc.length));
  const to = Math.max(from, Math.min(diff.to, state.doc.length));
  const marks = [];
  if (diff.pending && !diff.proposed) {
    if (to > from) {
      marks.push(Decoration.mark({ class: 'cm-aiDiffDel' }).range(from, to));
    }
    marks.push(
      Decoration.widget({
        widget: new DiffAddWidget('', true),
        side: 1,
      }).range(to),
    );
    return Decoration.set(marks, true);
  }

  const specs = computeInlineDiffMarks(diff.original, diff.proposed, from);
  if (specs.length === 0 && to > from) {
    marks.push(Decoration.mark({ class: 'cm-aiDiffDel' }).range(from, to));
  }
  for (const spec of specs) {
    if (spec.type === 'del' && spec.to > spec.from) {
      const a = Math.max(from, Math.min(spec.from, state.doc.length));
      const b = Math.max(a, Math.min(spec.to, state.doc.length));
      if (b > a) marks.push(Decoration.mark({ class: 'cm-aiDiffDel' }).range(a, b));
    } else if (spec.type === 'add') {
      const at = Math.max(from, Math.min(spec.at, state.doc.length));
      marks.push(
        Decoration.widget({
          widget: new DiffAddWidget(spec.text, diff.pending),
          side: 1,
        }).range(at),
      );
    }
  }
  return Decoration.set(marks, true);
}

const diffDecorationsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = diffDecorations(view.state);
    }
    update(update: { state: EditorView['state'] }): void {
      this.decorations = diffDecorations(update.state);
    }
  },
  { decorations: (v) => v.decorations },
);

export function getInlineDiff(view: EditorView): InlineDiffState | null {
  return view.state.field(inlineDiffField, false) ?? null;
}

export function setInlineDiff(view: EditorView, diff: InlineDiffState | null): void {
  view.dispatch({ effects: setInlineDiffEffect.of(diff) });
}

export function clearInlineDiff(view: EditorView): void {
  if (!getInlineDiff(view)) return;
  view.dispatch({ effects: setInlineDiffEffect.of(null) });
}

export function acceptInlineDiff(view: EditorView): boolean {
  const diff = getInlineDiff(view);
  if (!diff || diff.pending) return !!diff;
  if (!diff.proposed) return false;
  const from = Math.max(0, Math.min(diff.from, view.state.doc.length));
  const to = Math.max(from, Math.min(diff.to, view.state.doc.length));
  view.dispatch({
    changes: { from, to, insert: diff.proposed },
    selection: EditorSelection.cursor(from + diff.proposed.length),
    effects: setInlineDiffEffect.of(null),
    userEvent: 'input.ai.rewrite',
    scrollIntoView: true,
  });
  return true;
}

let onDiffReject: (() => void) | null = null;

export function configureDiffRejectHandler(handler: (() => void) | null): void {
  onDiffReject = handler;
}

function rejectDiffCommand(view: EditorView): boolean {
  const diff = getInlineDiff(view);
  if (!diff) return false;
  clearInlineDiff(view);
  onDiffReject?.();
  return true;
}

function acceptDiffCommand(view: EditorView): boolean {
  return acceptInlineDiff(view);
}

const diffKeymap = Prec.high(
  keymap.of([
    { key: 'Mod-Enter', run: acceptDiffCommand },
    { key: 'Escape', run: rejectDiffCommand },
  ]),
);

export function inlineDiffExtension() {
  return [inlineDiffField, diffDecorationsPlugin, diffKeymap];
}
