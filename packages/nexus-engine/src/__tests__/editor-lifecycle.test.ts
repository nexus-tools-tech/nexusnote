import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMdEditor, type EditorHandle } from '@nexus-note/nexus-engine';

const DOC = '---\ntitle: Roundtrip\n---\n\n# Hello\n\nWorld [[Some Page]] again\n';

let parent: HTMLDivElement;
let handle: EditorHandle;
let changes: Array<{ markdown: string; userEdit: boolean }>;

beforeEach(async () => {
  vi.resetModules();
  parent = document.createElement('div');
  document.body.appendChild(parent);
  changes = [];
  handle = await createMdEditor({
    parent,
    doc: DOC,
    onDocChange: (markdown, meta) => {
      changes.push({ markdown, userEdit: meta.userEdit });
    },
  });
});

afterEach(() => {
  handle?.destroy();
  parent?.remove();
});

describe('EditorHandle lifecycle (Milkdown Crepe in jsdom)', () => {
  it('preserves YAML frontmatter byte-for-byte across mount and readback', () => {
    const md = handle.getMarkdown();
    expect(md.startsWith('---\ntitle: Roundtrip\n---')).toBe(true);
    expect(md).toContain('# Hello');
    expect(md).toContain('World [[Some Page]] again');
  });

  it('setMarkdown is suppressed for programmatic updates and skips no-op writes', () => {
    const baseline = changes.length;
    handle.setMarkdown('# Hello\n\nWorld [[Some Page]] again replaced\n', {
      programmatic: true,
    });
    expect(changes.length).toBe(baseline);

    // Non-programmatic set → single change event with userEdit: false.
    handle.setMarkdown('# Hello\n\nWorld [[Some Page]] again replaced\n');
    expect(changes.length).toBe(baseline + 1);
    expect(changes[changes.length - 1]).toMatchObject({ userEdit: false });

    // Equal write → no event (loop guard).
    handle.setMarkdown('# Hello\n\nWorld [[Some Page]] again replaced\n');
    expect(changes.length).toBe(baseline + 1);
  });

  it('insertMarkdown surfaces a user edit and undo/redo round-trips it', async () => {
    handle.setMarkdown('# Hello\n\nWorld\n', { programmatic: true });
    changes.length = 0;
    const before = handle.getMarkdown();

    handle.insertMarkdown('inserted ');
    // Milkdown's listener debounces markdownUpdated by 200ms.
    await new Promise((r) => setTimeout(r, 350));
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[changes.length - 1].userEdit).toBe(true);
    expect(handle.getMarkdown()).not.toBe(before);

    expect(handle.undo()).toBe(true);
    expect(handle.getMarkdown()).toBe(before);
    expect(handle.redo()).toBe(true);
    // Serializer trims the trailing space (`inserted ` → `inserted`).
    expect(handle.getMarkdown()).toContain('inserted');
  });

  it('ghost text set / accept / clear works over PM decorations', () => {
    handle.setMarkdown('# Hello\n\nWorld\n', { programmatic: true });
    // Resolve a real PM position inside the paragraph (string length is NOT
    // a PM offset). Inserting at doc end would spill into a new paragraph
    // where a leading space serializes as `&#x20;`.
    const anchor = handle.findMatchesInText(/World/)[0]?.pmTo ?? 1;
    handle.setGhost({ text: ' and friends', from: anchor, pending: false, requestId: 'g1' });
    expect(handle.getGhost()?.text).toBe(' and friends');

    expect(handle.acceptGhost()).toBe(true);
    expect(handle.getMarkdown()).toContain('and friends');
    expect(handle.getGhost()).toBeNull();

    handle.setGhost({ text: '', from: 1, pending: true, requestId: 'g2' });
    expect(handle.getGhost()?.pending).toBe(true);
    handle.clearGhost();
    expect(handle.getGhost()).toBeNull();
  });

  it('collapsed caret reports its exact Markdown line (not line 1)', () => {
    handle.setMarkdown('# Hello\n\nalpha beta\n', { programmatic: true });
    const betaTo = handle.findMatchesInText(/beta/)[0]?.pmTo ?? 1;
    handle.setSelection(betaTo, betaTo);
    const sel = handle.getSelection();
    // Lines: 1 '# Hello', 2 '', 3 'alpha beta'.
    expect(sel?.startLine).toBe(3);
    expect(sel?.endLine).toBe(3);

    handle.setSelection(0, 0);
    expect(handle.getSelection()?.startLine).toBe(1);
  });

  it('collapsed caret lines shift by frontmatter like full-doc space', () => {
    // DOC frontmatter occupies lines 1-3; body 'World ... again' is body
    // line 3 → full-doc line 6.
    const anchor = handle.findMatchesInText(/again/)[0]?.pmTo ?? 1;
    handle.setSelection(anchor, anchor);
    const sel = handle.getSelection();
    expect(sel?.startLine).toBe(6);
    expect(sel?.endLine).toBe(6);
  });

  it('findMatchesInText returns PM ranges and setSelection scrolls without errors', () => {
    handle.setMarkdown('# Hello\n\nalpha beta alpha\n', { programmatic: true });
    const matches = handle.findMatchesInText(/alpha/g);
    expect(matches.length).toBe(2);
    for (const m of matches) {
      expect(m.pmTo).toBeGreaterThan(m.pmFrom);
      expect(m.text).toBe('alpha');
    }
    handle.setSelection(matches[0].pmFrom, matches[0].pmTo);
    const sel = handle.getSelection();
    expect(sel?.text).toBe('alpha');
  });

  it('outline reports headings and scrolls by id or slugified text', () => {
    const outline = handle.getOutline();
    expect(outline.some((h) => h.text === 'Hello' && h.level === 1)).toBe(true);
    const id = outline.find((h) => h.text === 'Hello')!.id;
    expect(handle.scrollToHeading(id)).toBe(true);
    expect(handle.scrollToHeading('hello')).toBe(true);
  });

  it('wiki links survive a full parse/serialize round-trip', () => {
    const md = handle.getMarkdown();
    expect(md).toContain('[[Some Page]]');
  });

  it('replaceRange applies a Markdown fragment at PM coordinates', () => {
    handle.setMarkdown('# Hello\n\nalpha beta\n', { programmatic: true });
    const matches = handle.findMatchesInText(/beta/);
    expect(matches.length).toBe(1);
    handle.replaceRange(matches[0].pmFrom, matches[0].pmTo, '**gamma**');
    expect(handle.getMarkdown()).toContain('**gamma**');
  });

  it('destroy cleans up without throwing', () => {
    expect(() => handle.destroy()).not.toThrow();
    expect(parent.classList.contains('md-crepe-host')).toBe(false);
  });

  it('auto-closes a dangling fenced block so later content is not swallowed', async () => {
    const dangling = '# Keep\n\n```js\nconst x = 1;\n';
    const host = document.createElement('div');
    document.body.appendChild(host);
    const h = await createMdEditor({ parent: host, doc: dangling });
    try {
      const md = h.getMarkdown();
      expect(md).toContain('# Keep');
      // Closer appended (append-only repair) and heading survives as heading.
      expect(md.trimEnd().endsWith('```')).toBe(true);
      expect(h.getOutline().some((o) => o.text === 'Keep')).toBe(true);
    } finally {
      h.destroy();
      host.remove();
    }
  });

  it('IME composition hides ghost acceptance until compositionend', () => {
    handle.setMarkdown('# Hello\n\nWorld\n', { programmatic: true });
    const anchor = handle.findMatchesInText(/World/)[0]?.pmTo ?? 1;
    handle.setGhost({ text: ' and friends', from: anchor, pending: false, requestId: 'g-ime' });

    handle.getRoot().dispatchEvent(new Event('compositionstart', { bubbles: true }));
    expect(handle.isComposing()).toBe(true);
    expect(handle.acceptGhost()).toBe(false);
    expect(handle.getGhost()?.text).toBe(' and friends');

    handle.getRoot().dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(handle.isComposing()).toBe(false);
    expect(handle.acceptGhost()).toBe(true);
    expect(handle.getMarkdown()).toContain('and friends');
  });

  it('selection notifications are throttled (leading + trailing edge)', async () => {
    const seen: number[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const h = await createMdEditor({
      parent: host,
      doc: '# Hello\n\nalpha beta gamma\n',
      onSelectionChange: (sel) => {
        if (sel) seen.push(sel.pmFrom);
      },
    });
    try {
      // Let the mount-time selection burst (and its throttle window) settle.
      await new Promise((r) => setTimeout(r, 250));
      seen.length = 0;
      h.setSelection(1, 2);
      await new Promise((r) => setTimeout(r, 80));
      h.setSelection(3, 4);
      h.setSelection(5, 6);
      // Leading edge fired for the first change; the rest coalesce…
      expect(seen.length).toBe(1);
      // …into a single trailing emission.
      await new Promise((r) => setTimeout(r, 250));
      expect(seen.length).toBe(2);
      expect(seen[1]).toBe(5);
    } finally {
      h.destroy();
      host.remove();
    }
  });

  it('repositionBlockHandle is a best-effort no-throw nudge', () => {
    expect(() => handle.repositionBlockHandle()).not.toThrow();
    handle.destroy();
    // Post-destroy the view is gone — still must not throw.
    expect(() => handle.repositionBlockHandle()).not.toThrow();
  });

  it('AI handle reports no provider and aborts safely when idle', () => {
    // Default lifecycle handle is created without an aiProvider.
    expect(handle.hasAiProvider()).toBe(false);
    expect(handle.runAiRewrite('rewrite')).toBe(false);
    expect(handle.abortAi()).toBe(false);
  });
});
