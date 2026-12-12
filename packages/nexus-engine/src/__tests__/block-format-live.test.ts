import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMdEditor, type EditorHandle } from '@nexus-note/nexus-engine';

let parent: HTMLDivElement;
let handle: EditorHandle;

function selectText(text: string): void {
  const matches = handle.findMatchesInText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  expect(matches.length).toBeGreaterThan(0);
  const m = matches[0]!;
  handle.setSelection(m.pmFrom, m.pmTo);
}

beforeEach(async () => {
  parent = document.createElement('div');
  document.body.appendChild(parent);
  handle = await createMdEditor({ parent, doc: '# Hello\n\nWorld\n' });
});

afterEach(() => {
  handle?.destroy();
  parent?.remove();
});

describe('EditorHandle block format (live Crepe)', () => {
  it('reports heading then paragraph block info', () => {
    const head = handle.getBlockInfo();
    expect(head?.kind).toBe('heading');
    expect(head?.level).toBe(1);

    selectText('World');
    const para = handle.getBlockInfo();
    expect(para?.kind).toBe('paragraph');
    expect(para?.empty).toBe(false);
  });

  it('turnInto paragraph→h2 preserves text and back', () => {
    selectText('World');
    expect(handle.canTurnInto('h2')).toBe(true);
    expect(handle.canTurnInto('table')).toBe(false);
    expect(handle.turnInto('h2')).toBe(true);
    expect(handle.getMarkdown()).toContain('## World');
    expect(handle.getBlockInfo()).toMatchObject({ kind: 'heading', level: 2 });

    expect(handle.turnInto('paragraph')).toBe(true);
    expect(handle.getMarkdown()).toContain('World');
    expect(handle.getMarkdown()).not.toContain('## World');
  });

  it('upgrade/degrade cycles heading level (MarkText semantics)', () => {
    selectText('World');
    // paragraph upgrade → h6
    expect(handle.upgradeHeading()).toBe(true);
    expect(handle.getMarkdown()).toContain('###### World');
    // h6 upgrade → h5
    expect(handle.upgradeHeading()).toBe(true);
    expect(handle.getMarkdown()).toContain('##### World');
    // degrade h5 → h6, then h6 → paragraph
    expect(handle.degradeHeading()).toBe(true);
    expect(handle.getMarkdown()).toContain('###### World');
    expect(handle.degradeHeading()).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('paragraph');
    // degrade on paragraph → no-op
    expect(handle.degradeHeading()).toBe(false);
  });

  it('off-document coordinates resolve nothing without throwing', () => {
    expect(handle.getBlockInfoAtCoords(-9999, -9999)).toBeNull();
    expect(handle.selectBlockAtCoords(-9999, -9999)).toBe(false);
    // failed probes never move the caret
    expect(handle.getBlockInfo()?.kind).toBe('heading');
  });

  it('duplicateBlock copies and deleteBlock removes with caret fallback', () => {
    selectText('World');
    expect(handle.duplicateBlock()).toBe(true);
    const occurrences = handle.getMarkdown().split('World').length - 1;
    expect(occurrences).toBe(2);

    expect(handle.deleteBlock()).toBe(true);
    expect(handle.getMarkdown().split('World').length - 1).toBe(1);
    expect(handle.getMarkdown()).toContain('# Hello');
  });

  it('toggleStrikethrough wraps selection in ~~ ~~', () => {
    selectText('World');
    expect(handle.toggleStrikethrough()).toBe(true);
    expect(handle.getMarkdown()).toContain('~~World~~');
    expect(handle.toggleStrikethrough()).toBe(true);
    expect(handle.getMarkdown()).not.toContain('~~World~~');
  });

  it('table row insert/delete round-trips', () => {
    handle.setMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n', { programmatic: true });
    selectText('1');
    expect(handle.getBlockInfo()?.kind).toBe('table');
    // Body rows = pipe lines minus header + delimiter (serializer pads cells).
    const bodyRowCount = () =>
      handle
        .getMarkdown()
        .split('\n')
        .filter((line) => line.startsWith('|')).length - 2;
    expect(bodyRowCount()).toBe(1);
    expect(handle.insertTableRowBelow()).toBe(true);
    expect(bodyRowCount()).toBe(2);
    expect(handle.deleteTableRow()).toBe(true);
    expect(bodyRowCount()).toBe(1);
  });

  it('insertTable(rows, cols) sizes the table', () => {
    handle.setMarkdown('\n', { programmatic: true });
    expect(handle.insertTable(2, 4)).toBe(true);
    const lines = handle.getMarkdown().split('\n').filter((line) => line.startsWith('|'));
    // header + delimiter + 1 body row for a 2-row table
    expect(lines.length).toBe(3);
    expect(lines[0]!.split('|').length - 2).toBe(4);
    // inside tables the op is refused
    expect(handle.insertTable(2, 2)).toBe(false);
    // non-empty paragraph keeps text with the table below
    handle.setMarkdown('Hello again\n', { programmatic: true });
    selectText('Hello');
    expect(handle.insertTable(2, 2)).toBe(true);
    expect(handle.getMarkdown()).toContain('Hello again');
    expect(handle.getMarkdown()).toContain('|');
  });

  it('table column insert/delete/align round-trips', () => {
    handle.setMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n', { programmatic: true });
    selectText('1');
    const colCount = () => {
      const lines = handle
        .getMarkdown()
        .split('\n')
        .filter((line) => line.startsWith('|'));
      return lines.length > 0 ? lines[0]!.split('|').length - 2 : 0;
    };
    expect(colCount()).toBe(2);
    expect(handle.insertTableColRight()).toBe(true);
    expect(colCount()).toBe(3);
    expect(handle.alignTableCol('center')).toBe(true);
    expect(handle.deleteTableCol()).toBe(true);
    expect(colCount()).toBe(2);
    // outside tables the ops refuse
    handle.setMarkdown('Hello again\n', { programmatic: true });
    selectText('Hello');
    expect(handle.insertTableRowBelow()).toBe(false);
    expect(handle.deleteTableCol()).toBe(false);
  });

  it('math fence edit/remove round-trips', () => {
    handle.setMarkdown('$$\nx + 1\n$$\n', { programmatic: true });
    const matches = handle.findMatchesInText(/x \+ 1/);
    expect(matches.length).toBeGreaterThan(0);
    handle.setSelection(matches[0]!.pmFrom, matches[0]!.pmTo);
    expect(handle.getBlockInfo()?.kind).toBe('mathBlock');
    expect(handle.editFencedBlock()).toBe(true);
    expect(handle.removeFencedBlock()).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('paragraph');
  });

  it('task checkbox toggles', () => {
    handle.setMarkdown('- [ ] todo\n', { programmatic: true });
    selectText('todo');
    expect(handle.getBlockInfo()?.kind).toBe('taskList');
    expect(handle.toggleTaskChecked()).toBe(true);
    expect(handle.getMarkdown()).toContain('[x]');
    expect(handle.toggleTaskChecked()).toBe(true);
    expect(handle.getMarkdown()).not.toContain('[x]');
  });

  it('insertLink and clearInlineFormat round-trip', () => {
    selectText('World');
    expect(handle.insertLink('https://example.com')).toBe(true);
    expect(handle.getMarkdown()).toContain('[World](https://example.com)');
    selectText('World');
    expect(handle.clearInlineFormat()).toBe(true);
    expect(handle.getMarkdown()).not.toContain('](https://example.com)');
    expect(handle.getMarkdown()).toContain('World');
  });

  it('mermaid turnInto inserts a preview fenced block', () => {
    handle.setMarkdown('diagram here\n\n', { programmatic: true });
    selectText('diagram');
    // Menu-bar path (MarkText _convertOrInsertBelow): the submenu hides
    // mermaid for non-empty paragraphs, but the command inserts below.
    expect(handle.canTurnInto('mermaid')).toBe(false);
    expect(handle.turnInto('mermaid')).toBe(true);
    expect(handle.getMarkdown()).toContain('diagram here');
    expect(handle.getMarkdown()).toContain('```mermaid');
    handle.setMarkdown('\n', { programmatic: true });
    const info = handle.getBlockInfo();
    expect(info?.kind).toBe('paragraph');
    expect(handle.turnInto('mermaid')).toBe(true);
    expect(handle.getMarkdown()).toContain('```mermaid');
    expect(handle.getBlockInfo()).toMatchObject({ kind: 'codeBlock', lang: 'mermaid' });
  });

  it('code block language switch round-trips', () => {
    handle.setMarkdown('```ts\nconst a = 1;\n```\n', { programmatic: true });
    selectText('const');
    expect(handle.getBlockInfo()).toMatchObject({ kind: 'codeBlock', lang: 'ts' });
    expect(handle.setCodeBlockLanguage('js')).toBe(true);
    expect(handle.getMarkdown()).toContain('```js');
    expect(handle.getBlockInfo()).toMatchObject({ kind: 'codeBlock', lang: 'js' });
  });

  it('quote wrap and unwrap preserve text', () => {
    selectText('World');
    expect(handle.turnInto('quote')).toBe(true);
    expect(handle.getMarkdown()).toContain('> World');
    expect(handle.getBlockInfo()?.kind).toBe('blockquote');
    expect(handle.unwrapToParagraph()).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('paragraph');
    expect(handle.getMarkdown()).toContain('World');
  });

  it('list wrap, convert and toggle-off', () => {
    selectText('World');
    expect(handle.toggleList('bullet')).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('bulletList');
    // remark normalizes the bullet marker (`-` → `*`); accept either.
    expect(handle.getMarkdown()).toMatch(/^[*-] World/m);
    // convert bullet → ordered
    expect(handle.turnInto('ordered')).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('orderedList');
    // toggle off → paragraph
    expect(handle.toggleList('ordered')).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('paragraph');
  });

  it('toggleLooseList flips spread and back', () => {
    handle.setMarkdown('- a\n- b\n', { programmatic: true });
    selectText('a');
    expect(handle.getBlockInfo()?.kind).toBe('bulletList');
    expect(handle.toggleLooseList()).toBe(true);
    // loose serializes with a blank line between items (marker normalized)
    expect(handle.getMarkdown()).toMatch(/^[*-] a\n\n/m);
    expect(handle.toggleLooseList()).toBe(true);
    expect(handle.getMarkdown()).toMatch(/^[*-] a\n[*-] b/m);
    // outside lists the op refuses
    handle.setMarkdown('plain\n', { programmatic: true });
    selectText('plain');
    expect(handle.toggleLooseList()).toBe(false);
  });

  it('toggleList wraps a cross-block range into one list', () => {
    handle.setMarkdown('One\n\nTwo\n', { programmatic: true });
    const from = handle.findMatchesInText(/One/)[0]!;
    const to = handle.findMatchesInText(/Two/)[0]!;
    handle.setSelection(from.pmFrom, to.pmTo);
    expect(handle.toggleList('bullet')).toBe(true);
    expect(handle.getBlockInfo()?.kind).toBe('bulletList');
    const md = handle.getMarkdown();
    expect(md).toMatch(/^[*-] One/m);
    expect(md).toMatch(/^[*-] Two/m);
  });
});
