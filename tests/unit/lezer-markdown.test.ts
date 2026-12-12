/**
 * Lezer sanity: @codemirror/lang-markdown (used by TextViewer for
 * plain-text/code tabs) parses real Markdown fixtures.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { markdown } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

describe('Lezer Debug', () => {
  it('should parse simple.md with expected node counts', () => {
    const content = readFileSync(resolve(__dirname, '..', 'golden', 'simple.md'), 'utf-8');
    expect(content.length).toBeGreaterThan(0);

    const state = EditorState.create({
      doc: content,
      extensions: [markdown()],
    });
    // EditorState normalizes CRLF → LF, so compare against the normalized
    // length (the old bench copy asserted raw length and could never pass
    // on CRLF fixtures).
    expect(state.doc.length).toBe(content.replace(/\r\n/g, '\n').length);

    const tree = syntaxTree(state);

    const counts: Record<string, number> = {};
    tree.iterate({
      enter: (nodeRef) => {
        const name = nodeRef.type.name;
        counts[name] = (counts[name] || 0) + 1;
      },
    });

    // simple.md is a small document — should have some known node types
    expect(counts['Document']).toBe(1);

    // All node names should be non-empty strings
    for (const [name, count] of Object.entries(counts)) {
      expect(name).toBeTruthy();
      expect(count).toBeGreaterThan(0);
    }
  });

  it('should produce valid syntax tree with proper parent-child relationships', () => {
    const content = readFileSync(resolve(__dirname, '..', 'golden', 'all-features.md'), 'utf-8');
    const state = EditorState.create({
      doc: content,
      extensions: [markdown()],
    });

    const tree = syntaxTree(state);
    // The tree should have a top-level Document node
    expect(tree.topNode.type.name).toBe('Document');
    // The cursor should iterate the full tree without error
    let nodeCount = 0;
    tree.iterate({
      enter: () => {
        nodeCount++;
      },
    });
    expect(nodeCount).toBeGreaterThan(10);
  });
});
