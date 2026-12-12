/**
 * Pure block-format rules shared by `EditorHandle` and the block action menu.
 *
 * This is a 1:1 translation of MarkText's `canTurnInto`
 * (Muya `blockTransforms.ts:321`)
 * onto the Milkdown/ProseMirror node model:
 *
 * - empty paragraph → every target is convertible (MarkText: `label !== 'frontmatter'`;
 *   we have no frontmatter target because frontmatter never enters the PM doc).
 * - non-empty paragraph → paragraph / headings / quote / lists only. Whole-block
 *   targets (table / code / math / image / divider) are inserted *below* instead
 *   of replacing (mirrors `insertBlockBelowByLabel`).
 * - heading → paragraph + headings only.
 * - lists → only list-to-list; clicking the active kind unwraps to paragraph
 *   (mirrors `_turnIntoList` + `resetToParagraph`).
 * - everything else (blockquote, code, math, table, image, html, hr) → no
 *   Turn-Into submenu (mirrors `default: return false`), only meta actions
 *   (duplicate / new / delete) plus type-specific tools.
 *
 * Pure (no editor instance) so it is unit-testable and reusable by UI layers.
 */

/** Outmost block kinds the menu cares about (Milkdown node names in parens). */
export type BlockKind =
  | 'paragraph'
  | 'heading'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'
  | 'mathBlock'
  | 'table'
  | 'imageBlock'
  | 'htmlBlock'
  | 'hr'
  | 'unknown';

/** Turn-Into targets offered by the block menu. */
export type BlockTarget =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'quote'
  | 'divider'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'code'
  | 'table'
  | 'math'
  | 'image'
  | 'mermaid';

export interface BlockInfo {
  kind: BlockKind;
  /** Heading level 1-6 (kind === 'heading'). */
  level?: number;
  /** True when a paragraph carries no text (kind === 'paragraph'). */
  empty?: boolean;
  /** Code fence language, '' when unset (kind === 'codeBlock' | 'mathBlock'). */
  lang?: string;
  /** Task item state (kind === 'taskList'). */
  checked?: boolean | null;
  /** Caret is inside a table cell / code fence (nested context). */
  inTable?: boolean;
  inCode?: boolean;
}

export const HEADING_TARGETS: BlockTarget[] = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/** Targets valid for a non-empty paragraph / leaf (MarkText LEAF regex). */
export const LEAF_TARGETS: BlockTarget[] = [
  'paragraph',
  ...HEADING_TARGETS,
  'quote',
  'bullet',
  'ordered',
  'task',
];

/** Every target (empty-paragraph menu, mirrors MarkText minus frontmatter). */
export const ALL_TARGETS: BlockTarget[] = [
  'paragraph',
  ...HEADING_TARGETS,
  'quote',
  'divider',
  'bullet',
  'ordered',
  'task',
  'code',
  'table',
  'math',
  'image',
  // MarkText lists five diagram kinds; this kernel renders mermaid only,
  // mapped to a mermaid-fenced code block (see turnInto).
  'mermaid',
];

const LIST_TARGETS: BlockTarget[] = ['bullet', 'ordered', 'task'];

/** Whether `info` can be turned into `target` in place. */
export function canTurnInto(info: BlockInfo | null | undefined, target: BlockTarget): boolean {
  if (!info) return false;
  switch (info.kind) {
    case 'paragraph':
      if (info.empty) return true;
      return (LEAF_TARGETS as string[]).includes(target);
    case 'heading':
      return target === 'paragraph' || (HEADING_TARGETS as string[]).includes(target);
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return (LIST_TARGETS as string[]).includes(target);
    default:
      return false;
  }
}

/** Ordered Turn-Into submenu for a block ([] = no submenu, MarkText parity). */
export function turnIntoTargets(info: BlockInfo | null | undefined): BlockTarget[] {
  if (!info) return [];
  switch (info.kind) {
    case 'paragraph':
      return info.empty ? [...ALL_TARGETS] : [...LEAF_TARGETS];
    case 'heading':
      return ['paragraph', ...HEADING_TARGETS];
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return [...LIST_TARGETS];
    default:
      return [];
  }
}

/** Heading level for a target (h1..h6 → 1..6). */
export function headingLevelOf(target: BlockTarget): number | null {
  const m = /^h([1-6])$/.exec(target);
  return m ? Number(m[1]) : null;
}

/**
 * Cycle a heading level the MarkText way (`_changeHeadingLevel`):
 * upgrade: paragraph(0) → 6, else level-1 (h1 stays); degrade: 6 → paragraph(0),
 * paragraph stays, else level+1. Level 0 = paragraph.
 */
export function cycleHeadingLevel(current: number, dir: 'upgrade' | 'degrade'): number | null {
  if (dir === 'upgrade') {
    if (current === 1) return null;
    return current === 0 ? 6 : current - 1;
  }
  if (current === 0) return null;
  return current === 6 ? 0 : current + 1;
}
