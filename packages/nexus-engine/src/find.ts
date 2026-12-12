/**
 * ProseMirror plain-text search with position mapping.
 *
 * Markdown string indices are NOT ProseMirror positions (markup tokens such
 * as `#`, `**`, `> ` do not exist in the PM document). Find/replace UX must
 * therefore match against the rendered text and map hits back to PM ranges.
 */

import type { Node as ProseNode } from '@milkdown/kit/prose/model';

export interface TextMatch {
  pmFrom: number;
  pmTo: number;
  text: string;
}

interface TextIndex {
  text: string;
  /** Per-character ProseMirror position of the character (block separators map to block start). */
  posAt: number[];
}

export function buildPlainTextIndex(doc: ProseNode): TextIndex {
  let text = '';
  const posAt: number[] = [];
  let prevEnd = -1;

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    // New block/branch since the previous text node → insert a separator.
    if (prevEnd >= 0 && pos > prevEnd) {
      posAt.push(pos);
      text += '\n';
    }
    for (let i = 0; i < node.text.length; i++) {
      posAt.push(pos + 1 + i);
    }
    text += node.text;
    prevEnd = pos + node.nodeSize;
    return;
  });

  return { text, posAt };
}

export function collectTextMatches(doc: ProseNode, query: RegExp): TextMatch[] {
  const flags = query.flags.includes('g') ? query.flags : `${query.flags}g`;
  const re = new RegExp(query.source, flags);
  const { text, posAt } = buildPlainTextIndex(doc);
  const matches: TextMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const start = m.index;
    const end = start + m[0].length;
    // posAt[i] is the PM position *after* character i (nodePos + 1 + i), so
    // the selection covering [start, end) is [posAt[start] - 1, posAt[end-1]].
    const from = Math.max(0, (posAt[start] ?? 1) - 1);
    const to = Math.min(doc.content.size, (posAt[end - 1] ?? 1));
    matches.push({ pmFrom: from, pmTo: to, text: m[0] });
    if (matches.length >= 1000) break; // safety cap
  }
  return matches;
}

/** Slugify heading text the way outline ids are typically generated. */
export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}