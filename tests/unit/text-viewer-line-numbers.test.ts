/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from 'vitest';
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';

const views: EditorView[] = [];
const lineNumbersCompartment = new Compartment();

function lineNumberExtensions(enabled: boolean) {
  return enabled ? lineNumbers() : [];
}

afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  document.body.innerHTML = '';
});

describe('TextViewer line numbers', () => {
  function mountTextViewer(showLn: boolean, parent = document.createElement('div')) {
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'line one\nline two',
        extensions: [lineNumbersCompartment.of(lineNumberExtensions(showLn))],
      }),
      parent,
    });
    views.push(view);
    return { view, parent };
  }

  it('shows line numbers when showLineNumbers is enabled', () => {
    const { parent } = mountTextViewer(true);
    const gutter = parent.querySelector('.cm-lineNumbers');
    expect(gutter).not.toBeNull();
    expect(gutter?.textContent).toContain('1');
    expect(gutter?.textContent).toContain('2');
  });

  it('hides line numbers when showLineNumbers is disabled', () => {
    const { parent, view } = mountTextViewer(false);
    expect(parent.querySelector('.cm-lineNumbers')).toBeNull();
    view.dispatch({
      effects: lineNumbersCompartment.reconfigure(lineNumberExtensions(true)),
    });
    expect(parent.querySelector('.cm-lineNumbers')?.textContent).toContain('1');
  });
});
