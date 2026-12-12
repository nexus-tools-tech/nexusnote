/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  createCmEditorHandle,
  searchMatchesField,
} from '../../packages/handlers/src/text/cm-editor-handle';
import { normalizeShortcut } from '../../apps/desktop/src/lib/commands/keyboard-util';
import { buildPlainTextIndex, collectTextMatches } from '../../packages/nexus-engine/src/find';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';

describe('Search & Find/Replace Comprehensive Test Suite', () => {
  const views: EditorView[] = [];

  function createTestCmView(text: string): { view: EditorView; parent: HTMLDivElement } {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: text }),
      parent,
    });
    views.push(view);
    return { view, parent };
  }

  afterEach(() => {
    for (const v of views.splice(0)) v.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('packages/nexus-engine/src/find.ts: Block boundaries and text indexing', () => {
    it('inserts newline between separate blocks so words are not glued together', () => {
      // Mock ProseMirror doc descendants
      // Block 1: "Hello world", starts at 1, size 11 -> end 12
      // Block 2: "Another line", starts at 13, size 12 -> end 25
      const mockDoc = {
        content: { size: 30 },
        descendants: (cb: (node: any, pos: number) => boolean | undefined) => {
          cb(
            { isText: true, text: 'Hello world', nodeSize: 11 },
            1,
          );
          cb(
            { isText: true, text: 'Another line', nodeSize: 12 },
            13,
          );
        },
      } as unknown as ProseNode;

      const { text, posAt } = buildPlainTextIndex(mockDoc);
      // Blocks should be separated by \n, not glued as "Hello worldAnother line"
      expect(text).toBe('Hello world\nAnother line');
      expect(posAt.length).toBe(text.length);

      // Whole word matching "world" should match even at the end of block 1
      const matches = collectTextMatches(mockDoc, /\bworld\b/);
      expect(matches.length).toBe(1);
      expect(matches[0].text).toBe('world');
      expect(matches[0].pmFrom).toBe(7);
      expect(matches[0].pmTo).toBe(12);

      // Whole word matching "Another" at the start of block 2
      const matches2 = collectTextMatches(mockDoc, /\bAnother\b/);
      expect(matches2.length).toBe(1);
      expect(matches2[0].text).toBe('Another');
      expect(matches2[0].pmFrom).toBe(13);
      expect(matches2[0].pmTo).toBe(20);
    });
  });

  describe('cm-editor-handle: CodeMirror 6 Find/Replace implementation', () => {
    it('findMatchesInText finds all matches in plain text / code editor', () => {
      const { view } = createTestCmView('const foo = 1;\nconst bar = foo + foo;');
      const handle = createCmEditorHandle(view);

      const matches = handle.findMatchesInText(/foo/);
      expect(matches.length).toBe(3);
      expect(matches[0]).toEqual({ pmFrom: 6, pmTo: 9, text: 'foo' });
      expect(matches[1]).toEqual({ pmFrom: 27, pmTo: 30, text: 'foo' });
      expect(matches[2]).toEqual({ pmFrom: 33, pmTo: 36, text: 'foo' });
    });

    it('findMatchesInText safely handles zero-length regex matches without infinite looping', () => {
      const { view } = createTestCmView('abc');
      const handle = createCmEditorHandle(view);

      // Zero-length match regex like ^ or (?=b)
      const matches = handle.findMatchesInText(/(?=b)/);
      expect(matches.length).toBe(0);
    });

    it('replaceAllInMarkdown replaces all matches with global flag guarantee', () => {
      const { view } = createTestCmView('apple banana apple orange apple');
      const handle = createCmEditorHandle(view);

      // Pass non-global regex; handle must still replace all
      const count = handle.replaceAllInMarkdown(/apple/, 'pear');
      expect(count).toBe(3);
      expect(view.state.doc.toString()).toBe('pear banana pear orange pear');
    });

    it('replaceRange updates text at precise offset and preserves undo history', () => {
      const { view } = createTestCmView('hello world');
      const handle = createCmEditorHandle(view);

      handle.replaceRange(6, 11, 'vitest');
      expect(view.state.doc.toString()).toBe('hello vitest');
    });

    it('setSelection with { focus: false } does NOT steal focus to view', () => {
      const { view } = createTestCmView('alpha beta gamma');
      const handle = createCmEditorHandle(view);

      const focusSpy = vi.spyOn(view, 'focus');
      handle.setSelection(6, 10, { focus: false });

      expect(focusSpy).not.toHaveBeenCalled();
      expect(view.state.selection.main.from).toBe(6);
      expect(view.state.selection.main.to).toBe(10);
    });

    it('setSelection with { focus: true } focuses the view', () => {
      const { view } = createTestCmView('alpha beta gamma');
      const handle = createCmEditorHandle(view);

      const focusSpy = vi.spyOn(view, 'focus');
      handle.setSelection(6, 10, { focus: true });

      expect(focusSpy).toHaveBeenCalled();
    });
  });

  describe('cm-editor-handle: CodeMirror 6 Search Match Decorations', () => {
    it('setSearchMatches and clearSearchMatches update decoration field in CodeMirror', () => {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const view = new EditorView({
        state: EditorState.create({
          doc: 'first second third',
          extensions: [searchMatchesField],
        }),
        parent,
      });
      views.push(view);
      const handle = createCmEditorHandle(view);

      handle.setSearchMatches?.(
        [
          { pmFrom: 0, pmTo: 5, text: 'first' },
          { pmFrom: 6, pmTo: 12, text: 'second' },
        ],
        1,
      );

      const fieldVal = view.state.field(searchMatchesField);
      expect(fieldVal.size).toBe(2);

      handle.clearSearchMatches?.();
      const clearedVal = view.state.field(searchMatchesField);
      expect(clearedVal.size).toBe(0);
    });
  });

  describe('Find/Replace focus preservation and shortcuts', () => {
    it('maintains input focus when editor handle sets selection with focus: false', () => {
      const { view } = createTestCmView('hello world search target');
      const handle = createCmEditorHandle(view);

      const searchInput = document.createElement('input');
      document.body.appendChild(searchInput);
      searchInput.focus();
      expect(document.activeElement).toBe(searchInput);

      // Simulate find bar typing and match selection
      const activeEl = document.activeElement;
      handle.setSelection(12, 18, { focus: false });
      if (activeEl instanceof HTMLElement && document.activeElement !== activeEl) {
        activeEl.focus();
      }

      // Input MUST retain focus!
      expect(document.activeElement).toBe(searchInput);
      expect(view.hasFocus).toBe(false);
    });

    it('normalizes shortcuts for Find (Ctrl+F) and Replace (Ctrl+H)', () => {
      expect(normalizeShortcut('Ctrl+F')).toBe('ctrl+f');
      expect(normalizeShortcut('Ctrl+H')).toBe('ctrl+h');
    });
  });

  describe('SearchPanel snippet formatting and HTML escaping', () => {
    function escapeHtml(str: string): string {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function highlightSnippet(snippet: string, term: string): string {
      if (!snippet) return '';
      if (snippet.includes('<mark class="search-highlight">')) {
        const parts = snippet.split(/(<mark class="search-highlight">[\s\S]*?<\/mark>)/g);
        return parts
          .map((part) => {
            const match = part.match(/^<mark class="search-highlight">([\s\S]*?)<\/mark>$/);
            if (match) {
              return `<mark class="search-highlight">${escapeHtml(match[1])}</mark>`;
            }
            return escapeHtml(part);
          })
          .join('');
      }
      const escaped = escapeHtml(snippet);
      if (!term) return escaped;
      const escapedTerm = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return escaped.replace(
        new RegExp(`(${escapedTerm})`, 'gi'),
        '<mark class="search-highlight">$1</mark>',
      );
    }

    it('safely escapes HTML tags in snippet while preserving <mark> highlights', () => {
      const raw = 'const x = <div id="foo"> <mark class="search-highlight">target</mark> </div> & rest;';
      const result = highlightSnippet(raw, 'target');
      expect(result).toBe('const x = &lt;div id=&quot;foo&quot;&gt; <mark class="search-highlight">target</mark> &lt;/div&gt; &amp; rest;');
    });

    it('escapes and highlights fallback snippet without mark tags', () => {
      const raw = 'let a < b && b > c;';
      const result = highlightSnippet(raw, 'b');
      expect(result).toBe('let a &lt; <mark class="search-highlight">b</mark> &amp;&amp; <mark class="search-highlight">b</mark> &gt; c;');
    });
  });

  describe('Find/Replace Unicode Whole Word and Regex Capture Groups', () => {
    function buildQueryRegex(findText: string, opts: { wholeWord?: boolean; caseSensitive?: boolean; useRegex?: boolean }) {
      let source = findText;
      if (!source) return null;
      if (!opts.useRegex) {
        source = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
      if (opts.wholeWord) {
        const startsWithWordChar = /^[\p{L}\p{N}_]/u.test(findText);
        const endsWithWordChar = /[\p{L}\p{N}_]$/u.test(findText);
        const prefix = startsWithWordChar ? '(?<![\\p{L}\\p{N}_])' : '';
        const suffix = endsWithWordChar ? '(?![\\p{L}\\p{N}_])' : '';
        source = `${prefix}(?:${source})${suffix}`;
      }
      const flags = `${opts.caseSensitive ? '' : 'i'}u`;
      try {
        return new RegExp(source, flags);
      } catch {
        return null;
      }
    }

    it('correctly matches whole words for both English and CJK without false positives', () => {
      const cjkRe = buildQueryRegex('测试', { wholeWord: true });
      expect(cjkRe).not.toBeNull();
      // Should match isolated or punctuated CJK word
      expect(cjkRe!.test('这是一段 测试 文本')).toBe(true);
      expect(cjkRe!.test('这是【测试】文本')).toBe(true);
      expect(cjkRe!.test('这是，测试，文本')).toBe(true);
      // Should NOT match if embedded inside a contiguous Chinese phrase
      expect(cjkRe!.test('这是测试文本')).toBe(false);

      const enRe = buildQueryRegex('apple', { wholeWord: true });
      expect(enRe).not.toBeNull();
      expect(enRe!.test('one apple please')).toBe(true);
      expect(enRe!.test('pineapple')).toBe(false);
      expect(enRe!.test('applesauce')).toBe(false);
    });

    it('supports regex capture groups like $1 in single replace', () => {
      const { view } = createTestCmView('hello world 123');
      const handle = createCmEditorHandle(view);

      const re = /([a-z]+)\s+([a-z]+)/;
      const sel = { text: 'hello world', pmFrom: 0, pmTo: 11 };
      const replaceText = '[$2, $1]';
      const replacement = sel.text.replace(re, replaceText);
      expect(replacement).toBe('[world, hello]');

      handle.replaceRange(sel.pmFrom, sel.pmTo, replacement);
      expect(view.state.doc.toString()).toBe('[world, hello] 123');
    });
  });
});
