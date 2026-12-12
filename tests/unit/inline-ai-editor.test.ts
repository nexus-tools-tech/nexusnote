/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  acceptGhost,
  ghostTextExtension,
  getGhost,
  setGhost,
  acceptInlineDiff,
  getInlineDiff,
  inlineDiffExtension,
  setInlineDiff,
  computeInlineDiffMarks,
} from '@nexus-note/cm-ghost';

const views: EditorView[] = [];

function createView(doc: string): EditorView {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [...ghostTextExtension(), ...inlineDiffExtension()],
    }),
  });
  views.push(view);
  return view;
}

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
    view.dom.parentElement?.remove();
  }
});

describe('ghost text', () => {
  it('accepts ghost insertion at caret', () => {
    const view = createView('hello ');
    setGhost(view, { text: 'world', from: 6, pending: false, requestId: 'r1' });
    expect(getGhost(view)?.text).toBe('world');
    expect(acceptGhost(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('hello world');
    expect(getGhost(view)).toBeNull();
  });

  it('clears ghost when the caret moves', () => {
    const view = createView('hello ');
    setGhost(view, { text: 'world', from: 6, pending: false, requestId: 'r1' });
    view.dispatch({ selection: { anchor: 0 }, userEvent: 'select' });
    expect(getGhost(view)).toBeNull();
  });

  it('does not insert while pending even if partial text exists', () => {
    const view = createView('hello ');
    setGhost(view, { text: 'wor', from: 6, pending: true, requestId: 'r1' });
    expect(acceptGhost(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('hello ');
    expect(getGhost(view)?.text).toBe('wor');
  });
});

describe('inline diff', () => {
  it('replaces the original range on accept', () => {
    const view = createView('aaa BBB ccc');
    setInlineDiff(view, {
      from: 4,
      to: 7,
      original: 'BBB',
      proposed: 'XYZ',
      pending: false,
    });
    expect(getInlineDiff(view)?.proposed).toBe('XYZ');
    expect(acceptInlineDiff(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('aaa XYZ ccc');
    expect(getInlineDiff(view)).toBeNull();
  });
});

describe('line/word diff marks', () => {
  it('marks only the changed line in a multi-line rewrite', () => {
    const original = 'aaa\nbbb\nccc';
    const proposed = 'aaa\nXXX\nccc';
    const marks = computeInlineDiffMarks(original, proposed, 0);
    expect(marks.some((m) => m.type === 'del' && m.from === 4 && m.to >= 7)).toBe(true);
    expect(marks.some((m) => m.type === 'add' && m.text.includes('XXX'))).toBe(true);
    expect(marks.some((m) => m.type === 'del' && m.from === 0)).toBe(false);
  });

  it('uses word-level marks for a single-line phrase', () => {
    const marks = computeInlineDiffMarks('hello world', 'hello there', 0);
    const dels = marks.filter((m) => m.type === 'del');
    const adds = marks.filter((m) => m.type === 'add');
    expect(dels).toHaveLength(1);
    expect(adds).toHaveLength(1);
    expect(adds[0]?.text).toBe('there');
  });
});
