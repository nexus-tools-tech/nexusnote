import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMdEditor, type EditorHandle } from '@nexus-note/nexus-engine';

let parent: HTMLDivElement;
let handle: EditorHandle;

beforeEach(async () => {
  parent = document.createElement('div');
  document.body.appendChild(parent);
  handle = await createMdEditor({ parent, doc: 'A\n' });
});

afterEach(() => {
  handle?.destroy();
  parent?.remove();
});

function acceptAtEndOfA(text: string): void {
  const end = handle.findMatchesInText(/A/)?.[0]?.pmTo ?? 1;
  handle.setGhost({ text, from: end, pending: false, requestId: 'g-br' });
  expect(handle.acceptGhost()).toBe(true);
  expect(handle.getGhost()).toBeNull();
}

describe('ghost accept preserves line breaks (parity with preview)', () => {
  it('single-newline lyrics keep visible breaks instead of flowing together', () => {
    acceptAtEndOfA('L1\nL2\nL3');
    // Real <br> nodes in the view (what the user saw in the ghost widget).
    const brs = parent.querySelectorAll('.ProseMirror br');
    expect(brs.length).toBeGreaterThanOrEqual(2);
    // Breaks survive serialization round-trips.
    const md = handle.getMarkdown();
    expect(md).toContain('L1');
    expect(md).toContain('L3');
    const l1 = md.indexOf('L1');
    const l3 = md.indexOf('L3');
    expect(md.slice(l1, l3)).toMatch(/\n/);
  });

  it('trailing unclosed fence opener is dropped (no empty gray box)', () => {
    acceptAtEndOfA('L1\n```');
    const md = handle.getMarkdown();
    expect(md).toContain('L1');
    expect(md).not.toContain('```');
  });

  it('balanced fences pass through untouched', () => {
    acceptAtEndOfA('L1\n```text\ncode\n```');
    const md = handle.getMarkdown();
    expect(md).toContain('```text');
    expect(md).toContain('code');
  });

  it('multi-block ghosts still land as blocks', () => {
    acceptAtEndOfA('P1\n\nP2');
    expect(handle.getMarkdown()).toContain('P1');
    expect(handle.getMarkdown()).toContain('P2');
  });

  it('inline marks still parse (real <strong>, not literal asterisks)', () => {
    acceptAtEndOfA('plain **bold** tail');
    expect(handle.getMarkdown()).toContain('bold');
    const strongs = parent.querySelectorAll('.ProseMirror strong');
    expect(strongs.length).toBeGreaterThanOrEqual(1);
    expect(strongs[0]?.textContent).toBe('bold');
  });
});
